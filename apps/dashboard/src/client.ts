import { z } from 'zod';
import { archive, end, event, shifts, watch, type Archive, type Watch } from './contracts.js';

export class Unauthorized extends Error {}
async function read(path: string, token: string, signal: AbortSignal, cursor?: number) {
  const response = await fetch(path, { credentials: 'omit', mode: 'same-origin', cache: 'no-store', redirect: 'error',
    referrerPolicy: 'no-referrer', signal: AbortSignal.any([signal, AbortSignal.timeout(cursor === undefined ? 15000 : 40000)]),
    headers: { Authorization: `Bearer ${token}`, ...(cursor === undefined ? {} : { 'Last-Event-ID': String(cursor) }) } });
  if (response.status === 401) throw new Unauthorized();
  if (!response.ok || !response.body) throw new Error('unavailable');
  return response;
}
async function get<T>(schema: z.ZodType<T>, path: string, token: string, signal: AbortSignal) {
  const response = await read(path, token, signal);
  return schema.parse(await response.json());
}
export type Index = { archive?: Archive; journal?: z.infer<typeof shifts> };
export function defaultShift(index: Index) {
  // A journal has a single provenance. Never search another source on failure.
  const ordered = [...(index.journal?.shifts ?? [])].sort((a, b) => Date.parse(b.scheduledUtc) - Date.parse(a.scheduledUtc));
  return (ordered.find(s => s.status === 'active') ?? ordered.find(s => s.status !== 'paused') ?? ordered[0])?.id ?? '';
}
export async function connect(token: string, signal: AbortSignal): Promise<Index> {
  await get(z.strictObject({ status: z.literal('up') }), '/health', token, signal);
  const [history, journal] = await Promise.allSettled([get(archive, '/archive', token, signal),
    get(z.strictObject({ status: z.literal('ready') }), '/ready', token, signal)
      .then(() => get(shifts, '/shifts', token, signal))]);
  for (const item of [history, journal]) if (item.status === 'rejected' && item.reason instanceof Unauthorized) throw item.reason;
  return { ...(history.status === 'fulfilled' && { archive: history.value }),
    ...(journal.status === 'fulfilled' && { journal: journal.value }) };
}
export async function* frames(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let buffer = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return;
      buffer += decoder.decode(chunk.value, { stream: true });
      let boundary;
      while ((boundary = buffer.indexOf('\n\n')) >= 0) {
        if (boundary > 4096) throw new Error('oversize');
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        if (frame === ': heartbeat') { yield 'heartbeat'; continue; }
        const match = /^(?:id: (\d+)\n)?event: (shift|end)\ndata: (.+)$/.exec(frame);
        if (!match) throw new Error('stream unavailable');
        const data: unknown = JSON.parse(match[3]!);
        if (match[2] === 'end') { end.parse(data); yield 'end'; return; }
        const entry = event.parse(data);
        if (String(entry.seq) !== match[1]) throw new Error('sequence mismatch');
        yield entry;
      }
      if (buffer.length > 4096) throw new Error('oversize');
    }
  } finally { await reader.cancel(); }
}
export type Connection = 'Loading' | 'Connected' | 'Recorded' | 'Reconnecting' | 'Disconnected';
export function monitor(token: string, id: string, mode: Watch['report']['mode'],
  update: (state: Connection, value?: Watch) => void, expired: () => void) {
  const controller = new AbortController();
  const { signal } = controller;
  const path = `/shifts/${z.uuidv4().parse(id)}`;
  let timer: number | undefined;
  let cursor = 0;
  let failures = 0;
  let refreshed = 0;
  let inFlight: Promise<boolean> | null = null;
  function refresh(minimum: number): Promise<boolean> {
    if (inFlight) return inFlight;
    const task = (async () => {
      const value = await get(watch, `${path}/watch`, token, signal);
      const last = value.events.at(-1)!.seq;
      if (value.report.id !== id || value.report.mode !== mode || last < minimum) throw new Error('snapshot mismatch');
      signal.throwIfAborted();
      cursor = last;
      refreshed = Date.now();
      failures = 0;
      const active = value.report.status === 'active';
      update(active ? 'Connected' : 'Recorded', value);
      return active;
    })();
    inFlight = task;
    void task.catch(() => undefined).finally(() => { if (inFlight === task) inFlight = null; });
    return task;
  }
  async function follow() {
    try {
      if (!cursor && !await refresh(0)) return;
      const response = await read(`${path}/stream`, token, signal, cursor);
      if (!response.headers.get('content-type')?.startsWith('text/event-stream')) throw new Error('invalid stream');
      let received = false;
      for await (const entry of frames(response.body!)) {
        signal.throwIfAborted();
        received = true;
        if (entry === 'end') { if (!await refresh(cursor)) return; break; }
        if (entry !== 'heartbeat' && (entry.shiftId !== id || entry.mode !== mode)) throw new Error('shift mismatch');
        const next = entry === 'heartbeat' ? cursor : entry.seq;
        if (next > cursor || Date.now() - refreshed >= 10000 || failures) {
          if (!await refresh(Math.max(cursor, next))) return;
        }
        failures = 0;
      }
      // A bounded Phase 6 stream always emits at least a heartbeat, event or end.
      // Empty or truncated responses cannot sustain the previous live observation.
      if (!received) throw new Error('incomplete stream');
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof Unauthorized) { expired(); return; }
      failures++;
      update(failures >= 5 ? 'Disconnected' : 'Reconnecting');
      if (failures >= 5) return;
    }
    if (!signal.aborted) timer = window.setTimeout(() => { void follow(); }, failures ? 500 * 2 ** failures : 500);
  }
  void follow();
  return () => { controller.abort(); window.clearTimeout(timer); };
}
