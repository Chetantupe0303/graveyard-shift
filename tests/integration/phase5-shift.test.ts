import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GitHubQuotaError, source } from '../../packages/shared/src/phase2/sonar.js';
import { foundation, identify, type Schedule } from '../../packages/shared/src/phase5/policy.js';
import { runShift, type Worker } from '../../packages/shared/src/phase5/shift.js';
import { initialize, ShiftStore } from '../../packages/shared/src/phase5/store.js';
import { snapshot } from '../../packages/shared/src/phase6/journal.js';
import { observations } from '../../packages/shared/src/phase6/observations.js';

const home = process.cwd();
const epoch = Date.parse('2026-12-18T20:00:00Z');
const row = { key: 'first', line: 5, rule: 'typescript:S1854', severity: 'MINOR', path: source };
const quote = { requests: 3, tokens: 500, costMicros: 40 };
const policy: Schedule = { ...foundation, mode: 'once', runtimeMs: 300000, pollMs: 5000, maxPolls: 3,
  concurrency: 1, maxTasks: 4, maxAttempts: 2, maxFailures: 3, budget: { requests: 12, tokens: 2000, costMicros: 160 } };
let dir: string;
let id: string;
const start = (patch: Partial<Schedule> = {}) => ({ action: 'start' as const, id, policy: { ...policy, ...patch } });
const resume = () => ({ action: 'resume' as const, id });
const decision = (key: string) => Promise.resolve({ taskId: identify(key), state: 'approval' });
function fixture() {
  return { quote, poll: vi.fn<Worker['poll']>().mockResolvedValue([row]),
    work: vi.fn<Worker['work']>(decision), inspect: vi.fn<Worker['inspect']>(decision) };
}
function events() {
  const store = new ShiftStore();
  try { return store.events(id).map(event => event['event']); } finally { store.close(); }
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'nightguard-shift-'));
  process.chdir(dir);
  id = randomUUID();
  vi.useFakeTimers({ now: epoch });
  initialize();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  process.chdir(home);
  rmSync(dir, { recursive: true, force: true });
});

it('honors an overnight UTC window, renews the lease and emits honest empty polls', async () => {
  const io = fixture();
  io.poll.mockResolvedValue([]);
  const run = runShift(start({ mode: 'scheduled', startUtc: new Date(epoch + 3600000).toISOString(),
    runtimeMs: 8 * 3600000, pollMs: 3600000, maxPolls: 10 }), io);
  await vi.advanceTimersByTimeAsync(3599999);
  expect(io.poll).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(8 * 3600000 + 1);
  expect(await run).toMatchObject({ status: 'deadline', polls: 8, jobs: [] });
  expect(events().filter(event => event === 'idle')).toHaveLength(8);
  const data = snapshot(id, 'simulated');
  expect(observations(data)).toEqual({ completed: 8, unconfirmed: 0, longestObservedSpanMs: 7 * 3600000, cleanExit: false });
  expect(() => observations({ ...data, mode: 'live' })).toThrow('foreign observation');
  expect(() => observations({ ...data, events: data.events.filter(event => event.type !== 'poll') })).toThrow('invalid observation');
  expect(io.work).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
}, 100000); // Nine virtual hours still require 1,620 real fenced SQLite heartbeats.

it('observes seven simulated hours after handoff without admitting or reserving another task', async () => {
  const io = fixture();
  const taskId = identify(row.key);
  const runId = randomUUID();
  io.work.mockResolvedValue({ taskId, runId, state: 'publication_required' });
  const observeAfterRepair = vi.fn().mockResolvedValue([row, { ...row, key: 'unapproved' }]);
  const run = runShift(start({ mode: 'scheduled', startUtc: new Date(epoch).toISOString(), maxTasks: 1,
    maxAttempts: 1, runtimeMs: 25200000, pollMs: 300000, maxPolls: 90, budget: quote }), { ...io, observeAfterRepair });
  await vi.advanceTimersByTimeAsync(25200000);
  expect(await run).toMatchObject({ status: 'deadline', polls: 84, jobs: [{ taskId, runId, attempts: 1, state: 'publication_required' }] });
  expect(io.poll).toHaveBeenCalledOnce();
  expect(io.work).toHaveBeenCalledOnce();
  expect(io.inspect).not.toHaveBeenCalled();
  expect(observeAfterRepair).toHaveBeenCalledTimes(83);
  const data = snapshot(id, 'simulated');
  expect(data.events.filter(event => event.type === 'reserved')).toHaveLength(1);
  expect(data.events.filter(event => event.type === 'idle').every(event => event.poll?.skipped === 1)).toBe(true);
  expect(observations(data)).toEqual({ completed: 84, unconfirmed: 0, longestObservedSpanMs: 83 * 300000, cleanExit: false });
}, 100000);

it('resumes a paused handoff as read-only and honors the original poll cap and failed-read verdict', async () => {
  const io = fixture();
  const ctrl = new AbortController();
  io.work.mockResolvedValue({ taskId: identify(row.key), runId: randomUUID(), state: 'publication_required' });
  const observeAfterRepair = vi.fn().mockImplementationOnce(() => {
    ctrl.abort();
    return Promise.resolve([]);
  }).mockRejectedValueOnce(new Error('fetch failed'));
  const worker = { ...io, observeAfterRepair };
  const run = runShift(start({ mode: 'continuous', maxTasks: 1, maxAttempts: 1 }), worker, ctrl.signal);
  await vi.advanceTimersByTimeAsync(5000);
  expect((await run).status).toBe('paused');
  const recovery = runShift(resume(), worker);
  await vi.advanceTimersByTimeAsync(5000);
  expect(await recovery).toMatchObject({ status: 'poll_limit', polls: 3, failures: 1, polled: false });
  expect(io.work).toHaveBeenCalledOnce();
  expect(observeAfterRepair).toHaveBeenCalledTimes(2);
  expect(observations(snapshot(id, 'simulated'))).toMatchObject({ completed: 1, unconfirmed: 2 });
});

it('admits each scheduled epoch once even when a second caller supplies a fresh UUID', async () => {
  const io = fixture();
  const command = start({ mode: 'scheduled', startUtc: new Date(epoch).toISOString(), maxPolls: 1 });
  expect((await runShift(command, io)).status).toBe('poll_limit');
  await expect(runShift({ ...command, id: randomUUID() }, io)).rejects.toThrow('UNIQUE');
  expect(io.work).toHaveBeenCalledOnce();
});

it('orders by risk, deduplicates across polls, caps work, and never admits a second active shift', async () => {
  const io = fixture();
  io.poll.mockResolvedValue([{ ...row, key: 'lower', severity: 'INFO' }, row, row]);
  const run = runShift(start({ mode: 'continuous' }), io);
  await expect(runShift(start(), io)).rejects.toThrow('busy');
  await vi.advanceTimersByTimeAsync(15000);
  expect(await run).toMatchObject({ status: 'poll_limit', polls: 3 });
  expect(io.work.mock.calls.map(([key]) => key)).toEqual(['first', 'lower']);
  expect(events().filter(event => event === 'idle')).toHaveLength(2);
  await expect(runShift(start(), io)).rejects.toThrow('UNIQUE');
  await expect(runShift(resume(), io)).rejects.toThrow('no active shift');
  id = randomUUID();
  expect(await runShift(start({ mode: 'continuous', maxTasks: 1 }), io)).toMatchObject({ status: 'task_limit', jobs: [{ key: 'first' }] });
});

it.each(['tokens', 'requests', 'costMicros'] as const)('reserves worst-case %s before dispatch and refuses overdraft', async limit => {
  const io = fixture();
  io.poll.mockResolvedValue([row, { ...row, key: 'second' }]);
  const result = await runShift(start({ budget: { ...policy.budget, [limit]: quote[limit] } }), io);
  expect(result.status).toBe(limit);
  expect(result.jobs.map(item => item.attempts)).toEqual([1, 0]);
  expect(io.work).toHaveBeenCalledOnce();
  expect(events()).toEqual(['scheduled', 'poll', 'queued', 'reserved', 'approval', limit]);
});

it('honors rate-limit reset and jitter, then opens a persistent circuit instead of polling forever', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const io = fixture();
  io.poll.mockRejectedValueOnce(new GitHubQuotaError(String(epoch / 1000 + 90))).mockRejectedValue(new Error('fetch failed'));
  const run = runShift(start(), io);
  await vi.advanceTimersByTimeAsync(89999);
  expect(io.poll).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(2500);
  expect(io.poll).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(await run).toMatchObject({ status: 'circuit_open', failures: 3, polls: 3 });
  expect(events()).toEqual(['scheduled', 'poll', 'backoff', 'poll', 'backoff', 'poll', 'circuit_open']);
});

it.each([1, 2])('does not certify the final failed read at poll cap %i', async maxPolls => {
  const io = fixture();
  if (maxPolls === 2) io.poll.mockResolvedValueOnce([]);
  io.poll.mockRejectedValue(new Error('fetch failed'));
  const run = runShift(start({ mode: 'continuous', maxPolls }), io);
  await vi.advanceTimersByTimeAsync(5000);
  expect(await run).toMatchObject({ status: 'poll_limit', polled: false, failures: 1 });
  const data = snapshot(id, 'simulated');
  expect(observations(data)).toMatchObject({ completed: maxPolls - 1, unconfirmed: 1, cleanExit: false });
  expect(() => observations({ ...data, state: { ...data.state, polls: 0 } })).toThrow('poll count');
});

it('keeps a deadline reservation active for inspection only, even if the first inspection is inconclusive', async () => {
  const io = fixture();
  io.work.mockImplementationOnce((_key, signal) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('deadline')), { once: true });
  }));
  const run = runShift(start({ runtimeMs: 1000 }), io);
  await vi.advanceTimersByTimeAsync(1000);
  expect(await run).toMatchObject({ status: 'paused', jobs: [{ state: 'inflight', attempts: 1 }] });
  await expect(runShift({ ...start(), id: randomUUID() }, io)).rejects.toThrow('UNIQUE');
  io.inspect.mockResolvedValueOnce({ taskId: identify(row.key), state: 'deferred' });
  expect(await runShift(resume(), io)).toMatchObject({ status: 'paused', jobs: [{ state: 'inflight' }] });
  expect(await runShift(resume(), io)).toMatchObject({ status: 'deadline', jobs: [{ state: 'approval', attempts: 1 }] });
  expect(io.poll).toHaveBeenCalledOnce();
  expect(io.work).toHaveBeenCalledOnce();
  expect(io.inspect).toHaveBeenCalledTimes(2);
  expect(events().slice(-4)).toEqual(['resumed', 'inspect', 'approval', 'deadline']);
});

it('retries only a certified deferral within both attempt and budget ceilings', async () => {
  const io = fixture();
  io.work.mockResolvedValue({ taskId: identify(row.key), state: 'deferred' });
  const run = runShift(start(), io);
  await vi.advanceTimersByTimeAsync(1500);
  expect(await run).toMatchObject({ status: 'attempt_limit', jobs: [{ attempts: 2 }] });
  expect(io.work).toHaveBeenCalledTimes(2);
});

it.each(['worker', 'identity', 'blocked', 'input', 'permanent'])('fails closed without leaking or retrying %s', async fault => {
  const io = fixture();
  if (fault === 'worker') io.work.mockRejectedValue(new Error('private-test'));
  if (fault === 'identity') io.work.mockResolvedValue({ taskId: identify('other'), state: 'approval' });
  if (fault === 'blocked') io.work.mockResolvedValue({ taskId: identify(row.key), state: 'blocked' });
  if (fault === 'input') io.poll.mockResolvedValue([row, { ...row, path: '../secret' }]);
  if (fault === 'permanent') io.poll.mockRejectedValue(new Error('read failed: 403'));
  const result = await runShift(start(), io);
  expect(result.status).toBe('blocked');
  expect(JSON.stringify([events(), result])).not.toMatch(/private-test|secret/);
  expect(io.work).toHaveBeenCalledTimes(['input', 'permanent'].includes(fault) ? 0 : 1);
});

it('pauses at SIGTERM, preserves budget and reconciles interrupted work instead of dispatching twice', async () => {
  const io = fixture();
  const count = process.listenerCount('SIGTERM');
  io.work.mockImplementationOnce((_key, signal) => {
    process.listeners('SIGTERM').at(-1)!('SIGTERM');
    expect(signal.aborted).toBe(true);
    return Promise.reject(new Error('interrupted'));
  });
  const first = await runShift(start({ budget: quote }), io);
  expect(first).toMatchObject({ status: 'paused', jobs: [{ attempts: 1, state: 'inflight' }] });
  expect(process.listenerCount('SIGTERM')).toBe(count);
  await expect(runShift({ ...start(), id: randomUUID() }, io)).rejects.toThrow('UNIQUE');
  await expect(runShift(resume(), { ...io, quote: { ...quote, tokens: 0 } })).rejects.toThrow('drift');
  expect(await runShift(resume(), io)).toMatchObject({ status: 'drained', jobs: [{ attempts: 1, state: 'approval' }] });
  expect(io.work).toHaveBeenCalledOnce();
  expect(io.inspect).toHaveBeenCalledOnce();
  expect(events().slice(-4)).toEqual(['resumed', 'inspect', 'approval', 'drained']);
});

it('cancels a scheduled wait and an in-progress poll without turning either into idle evidence', async () => {
  const io = fixture();
  const ctrl = new AbortController();
  const run = runShift(start({ mode: 'scheduled', startUtc: new Date(epoch + 30000).toISOString() }), io, ctrl.signal);
  ctrl.abort();
  expect((await run).status).toBe('paused');
  expect(io.poll).not.toHaveBeenCalled();
  const again = new AbortController();
  io.poll.mockImplementationOnce(() => { again.abort(); return Promise.resolve([]); });
  const resumed = runShift(resume(), io, again.signal);
  await vi.advanceTimersByTimeAsync(30001);
  expect((await resumed).status).toBe('paused');
  expect(events()).not.toContain('idle');
  expect(vi.getTimerCount()).toBe(0);
});

it('preserves the original deadline, rejects replacement state and prevents a clock rollback', async () => {
  expect(() => initialize()).toThrow('EEXIST');
  const io = fixture();
  const scheduled = (delta: number) => start({ mode: 'scheduled', startUtc: new Date(epoch + delta).toISOString() });
  await expect(runShift(scheduled(-300001), io)).rejects.toThrow('window');
  await expect(runShift(scheduled(86400001), io)).rejects.toThrow('window');
  await runShift(start(), io, AbortSignal.abort());
  vi.setSystemTime(epoch - 1);
  await expect(runShift(resume(), io)).rejects.toThrow('backwards');
  vi.setSystemTime(epoch + policy.runtimeMs);
  expect((await runShift(resume(), io)).status).toBe('deadline');
  expect(io.poll).not.toHaveBeenCalled();
});
