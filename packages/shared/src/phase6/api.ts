import { timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import Fastify, { type FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Mode } from './events.js';
import { Inactive, InvalidCursor, Missing, page, ready, recent, requestPause, snapshot, type JournalSource } from './journal.js';
import { markdown, morning } from './report.js';
import { archive, operatorWindow } from '../phase7/archive.js';
import { mountShell } from '../phase7/assets.js';

const secret = z.string().regex(/^[A-Za-z0-9_-]{43,128}$/);
const keys = z.strictObject({ read: secret, control: secret }).refine(pair => pair.read !== pair.control);
function matches(value: string | undefined, key: string) {
  const given = Buffer.from(value ?? '');
  const expected = Buffer.from(`Bearer ${key}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
class BadRequest extends Error {}
function shiftId(req: FastifyRequest) {
  const parsed = z.strictObject({ id: z.uuidv4() }).safeParse(req.params);
  if (!parsed.success) throw new BadRequest();
  return parsed.data.id;
}
function cursor(req: FastifyRequest) {
  const value = req.headers['last-event-id'] ?? '0';
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,15})$/.test(value)) throw new BadRequest();
  return Number(value);
}
const jsonl = (events: ReturnType<typeof page>['events']) => events.map(event => JSON.stringify(event) + '\n').join('');

// Backend and consumer share the SQLite sequence, not a process-local offset.
// Bounded connections reconnect with Last-Event-ID. Readable applies backpressure.
async function* stream(id: string, mode: Mode, source: JournalSource, first: ReturnType<typeof page>, signal: AbortSignal) {
  let batch = first;
  try {
    for (let i = 0; i < 30 && !signal.aborted; i++) {
      if (i) batch = page(id, batch.cursor, mode, source);
      for (const event of batch.events) {
        yield `id: ${event.seq}\nevent: shift\ndata: ${JSON.stringify(event)}\n\n`;
      }
      if (batch.more) continue;
      if (batch.status !== 'active') {
        yield `event: end\ndata: ${JSON.stringify({ status: batch.status })}\n\n`;
        return;
      }
      if (!batch.events.length) yield ': heartbeat\n\n';
      await delay(1000, undefined, { signal });
    }
  } catch {
    if (!signal.aborted) yield 'event: unavailable\ndata: {}\n\n';
  }
}

export function createApi(credentials: unknown, mode: Mode = 'live', dashboard = false, source: JournalSource = 'local') {
  const parsed = keys.safeParse(credentials);
  if (!parsed.success) throw new Error('two distinct API credentials required');
  const { read, control } = parsed.data;
  const api = Fastify({ logger: false, bodyLimit: 1024, requestTimeout: 10000, connectionTimeout: 35000,
    exposeHeadRoutes: false, trustProxy: false });
  const streams = new Set<AbortController>();
  api.addHook('preClose', done => { for (const stop of streams) stop.abort(); done(); });
  let assets: Set<string> | undefined;
  // Never reflect malformed paths, query strings or input details in errors.
  api.addHook('onRequest', (req, reply, done) => {
    reply.header('cache-control', 'no-store').header('x-content-type-options', 'nosniff');
    const credential = req.headers.authorization;
    if (dashboard && req.headers.host !== '127.0.0.1:4316') return done(new BadRequest());
    const shell = req.method === 'GET' && assets?.has(req.url);
    if (!shell && !matches(credential, req.method === 'POST' ? control : read)) {
      void reply.code(401).header('www-authenticate', 'Bearer').send({ error: 'unauthorized' });
      return;
    }
    if (req.url.includes('?') || (req.headers.origin && !(shell && req.headers.origin === 'http://127.0.0.1:4316')) || req.headers['transfer-encoding'] ||
        Number(req.headers['content-length'] ?? 0) !== 0) return done(new BadRequest());
    done();
  });
  api.setErrorHandler((error, _req, reply) => {
    if (error instanceof BadRequest || error instanceof InvalidCursor) return reply.code(400).send({ error: 'invalid request' });
    if (error instanceof Missing) return reply.code(404).send({ error: 'not found' });
    if (error instanceof Inactive) return reply.code(409).send({ error: 'inactive' });
    return reply.code(503).send({ error: 'unavailable' });
  });
  api.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: 'not found' }));
  if (dashboard) assets = mountShell(api);
  api.get('/archive', () => archive());
  api.get('/shifts/:id/watch', req => {
    const data = snapshot(shiftId(req), mode, source);
    const { policy, failures, due } = data.state;
    const report = morning(data);
    return { report, events: data.events, policy, failures, due, attestation: operatorWindow(report, data.events) };
  });
  api.get('/health', () => ({ status: 'up' }));
  api.get('/ready', (_req, reply) => ready(source) ? { status: 'ready' } : reply.code(503).send({ error: 'unavailable' }));
  api.get('/shifts', () => ({ mode, shifts: recent(mode, source) }));
  api.get('/shifts/:id/report', req => morning(snapshot(shiftId(req), mode, source)));
  api.get('/shifts/:id/report.md', (req, reply) => reply.type('text/markdown; charset=utf-8')
    .send(markdown(morning(snapshot(shiftId(req), mode, source)))));
  api.get('/shifts/:id/metrics', req => {
    const report = morning(snapshot(shiftId(req), mode, source));
    return { id: report.id, mode, status: report.status, runtimeMs: report.runtimeMs, ...report.metrics };
  });
  api.get('/shifts/:id/events.jsonl', (req, reply) => reply.type('application/x-ndjson')
    .send(jsonl(snapshot(shiftId(req), mode, source).events)));
  api.get('/shifts/:id/events', req => page(shiftId(req), cursor(req), mode, source));
  if (source === 'local') {
    api.post('/shifts/:id/pause', (req, reply) => reply.code(202).send(requestPause(shiftId(req), mode)));
  }
  api.get('/shifts/:id/stream', (req, reply) => {
    if (streams.size >= 8) return reply.code(429).send({ error: 'stream limit' });
    const id = shiftId(req);
    const first = page(id, cursor(req), mode, source);
    const stop = new AbortController();
    streams.add(stop);
    reply.raw.once('close', () => { stop.abort(); streams.delete(stop); });
    return reply.type('text/event-stream; charset=utf-8').header('cache-control', 'no-store, no-transform')
      .send(Readable.from(stream(id, mode, source, first, stop.signal), { objectMode: false }));
  });
  return api;
}
