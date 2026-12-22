import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { source } from '../../packages/shared/src/phase2/sonar.js';
import { foundation, identify, type Schedule } from '../../packages/shared/src/phase5/policy.js';
import { runShift, type Worker } from '../../packages/shared/src/phase5/shift.js';
import { initialize, ShiftStore } from '../../packages/shared/src/phase5/store.js';
import { createApi } from '../../packages/shared/src/phase6/api.js';
import { activitySink, line } from '../../packages/shared/src/phase6/events.js';
import { page, snapshot } from '../../packages/shared/src/phase6/journal.js';
import { morning } from '../../packages/shared/src/phase6/report.js';

const home = process.cwd();
const keys = { read: randomBytes(32).toString('hex'), control: randomBytes(32).toString('hex') };
const budget = { requests: 3, tokens: 2000, costMicros: 90 };
const policy: Schedule = { ...foundation, mode: 'once', pollMs: 60000, runtimeMs: 3600000,
  maxPolls: 3, maxTasks: 2, maxAttempts: 2, maxFailures: 2, concurrency: 1, budget };
const row = { key: 'issue-a', severity: 'MINOR', line: 3, path: source, rule: 'typescript:S1854' };
const taskId = identify(row.key);
const runId = randomUUID();
let dir: string;
let id: string;
let api: ReturnType<typeof createApi>;
const command = () => ({ action: 'start', id, policy }) as const;
const get = (route: string, cursor?: string) => api.inject({ method: 'GET', url: `/shifts/${id}/${route}`,
  headers: { authorization: `Bearer ${keys.read}`, ...(cursor === undefined ? {} : { 'last-event-id': cursor }) } });
const pause = () => api.inject({ method: 'POST', url: `/shifts/${id}/pause`, headers: { authorization: `Bearer ${keys.control}` } });
const worker: Worker = {
  quote: budget, poll: () => Promise.resolve([row]), inspect: () => Promise.reject(new Error('unexpected replay')),
  work() {
    activitySink.getStore()!({ role: 'verifier', step: 'review', state: 'VERIFYING', taskId, runId, durationMs: 37 });
    return Promise.resolve({ taskId, runId, state: 'publication_required' });
  },
};
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ng-phase6-'));
  process.chdir(dir);
  id = randomUUID();
  api = createApi(keys, 'simulated');
});
afterEach(async () => {
  vi.restoreAllMocks();
  await api.close();
  process.chdir(home);
  rmSync(dir, { recursive: true, force: true });
});

it('distinguishes liveness, missing storage and readiness without exposing paths or credentials', async () => {
  expect(() => createApi({ ...keys, control: keys.read })).toThrow('distinct');
  const headers = { authorization: `Bearer ${keys.read}` };
  expect((await api.inject({ url: '/health', headers })).statusCode).toBe(200);
  const missing = await api.inject({ url: '/ready', headers });
  expect(missing.statusCode).toBe(503);
  expect(missing.body).toBe('{"error":"unavailable"}');
  initialize();
  expect((await api.inject({ url: '/ready', headers })).statusCode).toBe(200);
  expect((await get('report')).statusCode).toBe(404);
  expect((await get('unknown')).statusCode).toBe(404);
  expect((await api.inject({ url: '/shifts/not-a-uuid/report', headers })).statusCode).toBe(400);
  expect((await api.inject({ url: '/health?token=private-test', headers })).statusCode).toBe(400);
  expect((await api.inject({ url: '/health', headers: { ...headers, origin: 'https://other.invalid' } })).statusCode).toBe(400);
  expect((await api.inject({ url: '/health' })).statusCode).toBe(401);
  expect((await api.inject({ url: '/health', headers: { authorization: `Bearer ${keys.control}` } })).statusCode).toBe(401);
  expect((await api.inject({ method: 'POST', url: `/shifts/${id}/pause`, headers })).statusCode).toBe(401);
});

it('reads only the explicitly selected execution ledger, including streams, without exposing controls', async () => {
  mkdirSync('dashboard-v2');
  mkdirSync('phase9-execution');
  process.chdir('dashboard-v2');
  initialize();
  await runShift(command(), worker);
  const localId = id;
  await api.close();
  api = createApi(keys, 'simulated', false, 'execution');
  const headers = { authorization: `Bearer ${keys.read}` };
  const ready = () => api.inject({ url: '/ready', headers });
  expect((await ready()).statusCode).toBe(503);
  expect(existsSync('../phase9-execution/runs')).toBe(false);
  process.chdir('../phase9-execution');
  initialize();
  id = randomUUID();
  await runShift(command(), worker);
  const { events } = snapshot(id, 'simulated');
  process.chdir('../dashboard-v2');
  expect((await ready()).statusCode).toBe(200);
  expect((await api.inject({ url: '/shifts', headers })).json()).toMatchObject({ shifts: [{ id }] });
  expect((await api.inject({ url: `/shifts/${localId}/watch`, headers })).statusCode).toBe(404);
  expect((await get('watch')).json()).toMatchObject({ report: { id }, events });
  expect((await get('events')).json()).toMatchObject({ events });
  expect((await get('stream')).body).toContain('event: end');
  for (const route of ['report', 'report.md', 'metrics', 'events.jsonl']) expect((await get(route)).statusCode).toBe(200);
  expect((await pause()).statusCode).toBe(404);
});

it('matches the committed timeline, JSONL, JSON, metrics, Markdown and resumable SSE', async () => {
  initialize();
  await runShift(command(), worker);
  const data = snapshot(id, 'simulated');
  const report = morning(data);
  expect(report).toMatchObject({ status: 'drained', mode: 'simulated', measuredCostMicros: null, reserved: budget,
    tasks: [{ taskId, runId, state: 'publication_required' }], qualityGate: null, pullRequestsCreated: [],
    metrics: { locallyVerified: 1, queueDepth: 0, verificationLatencyMs: [37] } });
  expect((await get('report')).json()).toEqual(report);
  expect((await get('metrics')).json()).toMatchObject(report.metrics);
  const list = await api.inject({ url: '/shifts', headers: { authorization: `Bearer ${keys.read}` } });
  expect(list.json()).toMatchObject({ mode: 'simulated', shifts: [{ id, status: 'drained' }] });
  const md = (await get('report.md')).body;
  expect(md).toContain('SIMULATED');
  expect(md).toContain('publication requires separate approval');
  const raw = await get('events.jsonl');
  expect(raw.body.trim().split('\n').map(text => line.parse(JSON.parse(text)))).toEqual(data.events);
  const seq = data.events[3]!.seq;
  const sse = await get('stream', String(seq));
  expect(sse.headers['content-type']).toContain('text/event-stream');
  expect(sse.body).not.toContain(`id: ${seq}\n`);
  expect(sse.body).toContain(`id: ${seq + 1}\n`);
  expect(sse.body).toContain('event: end');
  expect((await get('events', String(seq))).json()).toMatchObject({ events: data.events.slice(4), more: false });
  for (const cursor of ['-1', '1.5', '999999']) expect((await get('stream', cursor)).statusCode).toBe(400);
  expect((await pause()).statusCode).toBe(409);
  expect(() => snapshot(id)).toThrow('integrity');
  expect(raw.body + md).not.toContain(keys.read);
  expect(raw.body + md).not.toContain(keys.control);
  expect(raw.body + md + JSON.stringify(report)).not.toContain(row.key);
});

it('paginates without gaps, rejects a cursor from another run and requests an idempotent pause only for the current lease', async () => {
  initialize();
  const store = new ShiftStore();
  try {
    store.acquire();
    const state = store.open(command(), budget);
    for (let i = 0; i < 101; i++) store.record(state, 'idle');
    const first = page(id, 0, 'simulated');
    expect(first.events).toHaveLength(100);
    expect(first.more).toBe(true);
    expect(page(id, first.cursor, 'simulated').events).toHaveLength(2);
    expect((await pause()).statusCode).toBe(202);
    expect((await pause()).statusCode).toBe(202);
    expect(store.pauseRequested(id)).toBe(true);
    expect(morning(snapshot(id, 'simulated')).metrics.worker).toBe('healthy');
    state.status = 'paused';
    store.record(state, 'paused');
    expect(store.pauseRequested(id)).toBe(false);
    state.status = 'deadline';
    store.record(state, 'deadline');
    id = randomUUID();
    store.open(command(), budget);
    expect((await get('events', String(first.cursor))).statusCode).toBe(400);
  } finally { store.close(); }
  expect((await pause()).statusCode).toBe(409);
  expect(morning(snapshot(id, 'simulated')).metrics.worker).toBe('stale');
});

it('does not count pause or crash gaps and retains failed verification and unresolved work', async () => {
  initialize();
  const clock = vi.spyOn(Date, 'now');
  const time = Date.now();
  const store = new ShiftStore();
  try {
    store.acquire();
    const state = store.open(command(), { ...budget, tokens: 1000, costMicros: 45, requests: 1 });
    clock.mockReturnValue(time + 100);
    state.polls++;
    store.record(state, 'poll');
    clock.mockReturnValue(time + 400);
    state.status = 'paused';
    store.record(state, 'paused');
    clock.mockReturnValue(time + 5000);
    state.status = 'active';
    store.record(state, 'resumed');
    clock.mockReturnValue(time + 5500);
    store.record(state, 'backoff');
    clock.mockReturnValue(time + 9000);
    store.record(state, 'resumed');
    state.jobs = [{ taskId, runId, key: row.key, attempts: 2, state: 'inflight' }];
    store.record(state, 'role', taskId, { taskId, runId, durationMs: 51, role: 'verifier', step: 'review', state: 'BLOCKED' });
    clock.mockReturnValue(time + 9200);
    state.jobs[0]!.state = 'blocked';
    state.status = 'blocked';
    store.record(state, 'blocked', taskId);
  } finally { store.close(); clock.mockRestore(); }
  const result = await get('report');
  expect(result.json()).toMatchObject({ runtimeMs: 1000, blocked: [taskId], status: 'blocked',
    metrics: { verificationFailures: 1, verificationLatencyMs: [51], recoveries: 1, resumed: 1, retries: 1, backoffs: 1 } });
});

it('fails closed on invalid event data, rolls back the associated state and never echoes raw errors', async () => {
  initialize();
  const store = new ShiftStore();
  try {
    store.acquire();
    const state = store.open(command(), budget);
    state.polls = 1;
    expect(() => store.record(state, 'role', taskId)).toThrow('mismatch');
    expect(snapshot(id, 'simulated').state.polls).toBe(0);
    store.db.prepare('UPDATE shift_lines SET line=?').run('private-test');
  } finally { store.close(); }
  for (const endpoint of ['metrics', 'report', 'report.md', 'events.jsonl', 'stream']) {
    const response = await get(endpoint);
    expect(response.statusCode).toBe(503);
    expect(response.body).toBe('{"error":"unavailable"}');
  }
});

it('streams a new terminal event after connecting and reconnects at the last delivered sequence', async () => {
  initialize();
  const store = new ShiftStore();
  try {
    store.acquire();
    const state = store.open(command(), budget);
    const connected = new Promise<void>(resolve => {
      api.addHook('onSend', (_request, _reply, payload, done) => { resolve(); done(null, payload); });
    });
    const response = get('stream', '1').then(value => value);
    await connected;
    state.status = 'paused';
    store.record(state, 'paused');
    const { body } = await response;
    expect(body).toContain(': heartbeat');
    expect(body).toContain('id: 2');
    expect(body).not.toContain('id: 1');
    expect((await get('stream', '2')).body).toBe('event: end\ndata: {"status":"paused"}\n\n');
  } finally { store.close(); }
}, 15000);

it('applies a pause to the active coordinator without authorizing work or losing its queue', async () => {
  initialize();
  const result = await runShift(command(), { ...worker, async poll() {
    expect((await pause()).statusCode).toBe(202);
    return [row];
  } });
  expect(result).toMatchObject({ status: 'paused', jobs: [{ state: 'queued', attempts: 0 }] });
  expect(morning(snapshot(id, 'simulated')).metrics.queueDepth).toBe(1);
});

it('records an empty poll without fabricating successes or effort, and separates excess eligible findings', async () => {
  initialize();
  await runShift(command(), { ...worker, poll: () => Promise.resolve([]) });
  expect((await get('report.md')).body).toContain('No tasks admitted');
  expect(morning(snapshot(id, 'simulated')).metrics).toMatchObject({ latestEligible: 0, idlePolls: 1, locallyVerified: 0 });
  id = randomUUID();
  await runShift({ ...command(), policy: { ...policy, maxTasks: 1 } },
    { ...worker, poll: () => Promise.resolve([row, row, { ...row, key: 'other' }]) });
  expect(morning(snapshot(id, 'simulated')).metrics).toMatchObject({ latestEligible: 2, skippedAtAdmission: 1 });
});
