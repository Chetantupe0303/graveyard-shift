import { afterEach, expect, it, vi } from 'vitest';
import { defaultShift, frames, monitor, type Connection } from '../../apps/dashboard/src/client.js';
import { watch } from '../../apps/dashboard/src/contracts.js';
import { sample } from '../fixtures/dashboard.js';

it('prefers an active shift, otherwise the newest completed record in the authenticated journal', () => {
  const old = { ...sample('blocked').journal.shifts[0]!, updatedUtc: '2026-01-01T01:00:20Z' };
  const recent = { ...old, id: 'recent', scheduledUtc: '2026-12-01T00:00:00Z' };
  const active = { ...old, id: 'active', status: 'active' as const };
  expect(defaultShift({ journal: { mode: 'live', shifts: [old, recent, active] } })).toBe('active');
  expect(defaultShift({ journal: { mode: 'live', shifts: [old, recent] } })).toBe('recent');
  expect(defaultShift({})).toBe('');
});

const { value, id } = sample('active');
const last = value.events.at(-1)!;
const next = { ...last, seq: 22, evidence: 'shift_events:22', correlationId: `${id}:22` };
const frame = `id: 22\nevent: shift\ndata: ${JSON.stringify(next)}\n\n`;
const stream = (body: string) => new Response(body, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });
const json = (data: unknown) => new Response(JSON.stringify(data));
const tick = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); };
function setup() {
  vi.stubGlobal('window', globalThis);
  vi.useFakeTimers();
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal('fetch', fetch);
  const update = vi.fn<(state: Connection, record?: typeof value) => void>();
  const expired = vi.fn();
  const start = () => monitor('x'.repeat(48), id, 'simulated', update, expired);
  return { fetch, update, expired, start };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('decodes split SSE frames and discards a partial tail without advancing the cursor', async () => {
  const body = new ReadableStream<Uint8Array>({ start(controller) {
    for (const text of [': heart', 'beat\n\n', frame.slice(0, 22), frame.slice(22), 'id: 23']) controller.enqueue(new TextEncoder().encode(text));
    controller.close();
  } });
  const decoded = [];
  for await (const item of frames(body)) decoded.push(item);
  expect(decoded).toEqual(['heartbeat', next]);
});
it.each(['event: unavailable\ndata: {}', 'event: shift\ndata: {}', 'a'.repeat(4097), frame.replace('id: 22', 'id: 23').trim()])('rejects malformed or unavailable stream %#', async text => {
  await expect(frames(stream(text + '\n\n').body!).next()).rejects.toThrow();
});
it('reconnects after expiry with the last committed cursor, deduplicates and stops on pause', async () => {
  const { fetch, update, start } = setup();
  const refreshed = { ...value, events: [...value.events, next] };
  const paused = { ...value, report: { ...value.report, status: 'paused' }, events: [...value.events, { ...next, status: 'paused' }] };
  fetch.mockResolvedValueOnce(json(value)).mockResolvedValueOnce(stream(frame + frame)).mockResolvedValueOnce(json(refreshed))
    .mockResolvedValueOnce(stream('event: end\ndata: {"status":"paused"}\n\n')).mockResolvedValueOnce(json(paused));
  const close = start();
  await tick(2000);
  expect(fetch).toHaveBeenCalledTimes(5);
  expect(fetch.mock.calls[3]?.[1]?.headers).toMatchObject({ 'Last-Event-ID': '22' });
  expect(update).toHaveBeenLastCalledWith('Recorded', paused);
  close();
});
it('bounds retry after network loss and never presents a different shift as current', async () => {
  const { fetch, update, start } = setup();
  fetch.mockResolvedValueOnce(json(sample('active').value)).mockRejectedValue(new Error('network'));
  const stop = start();
  await tick(20000);
  expect(fetch).toHaveBeenCalledTimes(5);
  expect(update.mock.calls.flat()).toEqual(['Reconnecting', 'Reconnecting', 'Reconnecting', 'Reconnecting', 'Disconnected']);
  stop();
});
it('retries after an unavailable frame, refreshes from heartbeat and cancels on shift change', async () => {
  const { fetch, update, start } = setup();
  fetch.mockResolvedValueOnce(json(value)).mockResolvedValueOnce(stream('event: unavailable\ndata: {}\n\n'))
    .mockResolvedValueOnce(stream(': heartbeat\n\n')).mockResolvedValueOnce(json(value));
  const stop = start();
  await tick(1100);
  expect(update.mock.calls.map(call => call[0])).toEqual(['Connected', 'Reconnecting', 'Connected']);
  expect(fetch.mock.calls[2]?.[1]?.headers).toMatchObject({ 'Last-Event-ID': '21' });
  stop();
  await tick(12000);
  expect(fetch).toHaveBeenCalledTimes(4);
});

it.each(['', 'id: 22\\nevent: shift\\ndata: {'])('downgrades an active snapshot when repeated EOF has no usable frame %#', async body => {
  const { fetch, update, start } = setup();
  fetch.mockResolvedValueOnce(json(value)).mockImplementation(() => Promise.resolve(stream(body)));
  const stop = start();
  await tick(16000);
  expect(update.mock.calls.map(call => call[0])).toEqual(['Connected', 'Reconnecting', 'Reconnecting', 'Reconnecting', 'Reconnecting', 'Disconnected']);
  expect(fetch).toHaveBeenCalledTimes(6);
  stop();
});

it('rejects invalid scheduler dates at the wire boundary', () => {
  for (const due of [-1, 2.5, 8_640_000_000_000_001, Number.MAX_SAFE_INTEGER]) {
    expect(watch.safeParse({ ...value, due }).success).toBe(false);
  }
});

it('locks on a revoked read key and rejects unbound events, mixed modes and evidence paths', async () => {
  const { fetch, expired, start } = setup();
  fetch.mockResolvedValueOnce(json(value)).mockResolvedValueOnce(new Response(null, { status: 401 }));
  const stop = start();
  await tick(100);
  expect(expired).toHaveBeenCalledOnce();
  stop();
  for (const change of [{ mode: 'live' }, { correlationId: 'untrusted' }, { evidence: 'shift_events:9' }]) {
    expect(watch.safeParse({ ...value, events: [{ ...last, ...change }] }).success).toBe(false);
  }
  expect(watch.safeParse({ ...value, report: { ...value.report, evidence: 'https://other.invalid/' } }).success).toBe(false);
});
