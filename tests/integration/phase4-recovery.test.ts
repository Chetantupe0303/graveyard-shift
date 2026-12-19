import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Ledger, Stop, steps, type Receipts, type State } from '../../packages/shared/src/phase4/state.js';
import { recover, type Effects, type Operation } from '../../packages/shared/src/phase4/recovery.js';

let dir: string;
let task: State;
const input = { route: 'foundation', issue: 'local-test' } as const;
const commit = 'a'.repeat(40);
const evidence: Receipts = { repair: 'b'.repeat(64), commit,
  verify: { sha: commit, analysis: 'local', checks: 'passed', gate: 'OK', resolution: 'FIXED' },
  push: commit, draft: { number: 42, sha: commit, draft: true } };
function fixture() {
  const done: Receipts = {};
  const io = {
    inspect: vi.fn(() => Promise.resolve({ done: structuredClone(done), pending: 'retryable' as const })),
    authorize: vi.fn((op: Operation) => op.fence > 0),
    apply: vi.fn((op: Operation) => {
      op.assertOwnership();
      Object.assign(done, { [op.step]: evidence[op.step] });
      return Promise.resolve();
    }),
  } satisfies Effects;
  return { io, done };
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ng-ledger-'));
  const db = new Ledger(dir, true);
  db.acquire();
  task = db.enqueue(input, randomUUID());
  db.close();
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

it('fences competing workers, stale heartbeat, stale acknowledgements and stale release', () => {
  const a = new Ledger(dir, false, 1000);
  const b = new Ledger(dir, false, 1000);
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  a.acquire();
  expect(() => b.acquire()).toThrow('busy');
  const first = a.heartbeat();
  clock.mockReturnValue(now + 900);
  expect(a.heartbeat()).toBe(first);
  clock.mockReturnValue(now + 1200);
  expect(() => b.acquire()).toThrow('busy');
  clock.mockReturnValue(now + 2000);
  b.acquire();
  expect(b.heartbeat()).toBeGreaterThan(first);
  expect(() => a.save(task, 'stop')).toThrow('lost');
  a.close();
  expect(b.list()[0]?.taskId).toBe(task.taskId);
  expect(() => b.enqueue(input, randomUUID())).toThrow('UNIQUE');
  expect(b.db.prepare("SELECT count(*) AS n FROM audit WHERE event='enqueued'").get()?.['n']).toBe(1);
  b.close();
});

it('does not create missing state, replace a corrupt store or accept a future schema', () => {
  expect(() => new Ledger(dir, true)).toThrow('EEXIST');
  const db = new Ledger(dir);
  db.db.exec('PRAGMA user_version=2');
  db.close();
  expect(() => new Ledger(dir)).toThrow('invalid');
  const file = join(dir, 'recovery.sqlite');
  writeFileSync(file, 'not a database');
  expect(() => new Ledger(dir)).toThrow();
  rmSync(file);
  expect(() => new Ledger(dir)).toThrow('ENOENT');
});

it('blocks corrupt task bindings before any external call', async () => {
  const db = new Ledger(dir);
  db.db.prepare('UPDATE tasks SET data=?').run(JSON.stringify({ ...task, branch: 'main' }));
  db.close();
  const { io } = fixture();
  await expect(recover(dir, io)).rejects.toThrow('invalid');
  expect(io.inspect).not.toHaveBeenCalled();
});

it('stops for approval, then resumes safely and skips completed tasks', async () => {
  const { io } = fixture();
  io.authorize.mockReturnValueOnce(false);
  expect((await recover(dir, io))[0]).toMatchObject({ status: 'approval', error: 'approval', done: {} });
  expect(io.apply).not.toHaveBeenCalled();
  const [result] = await recover(dir, io);
  expect(result).toMatchObject({ runId: task.runId, status: 'completed', done: evidence });
  expect(await recover(dir, io)).toEqual([result]);
  expect(io.apply.mock.calls.map(([op]) => op.step)).toEqual(steps);
});

it.each(['network', 'quota', 'timeout'] as const)('reconciles a lost response after %s without repeating the effect', async reason => {
  const { io, done } = fixture();
  io.apply.mockImplementationOnce(() => {
    done.repair = 'b'.repeat(64);
    return Promise.reject(new Stop(reason));
  });
  expect((await recover(dir, io))[0]).toMatchObject({ status: 'retry', error: reason, pending: 'repair' });
  const [result] = await recover(dir, io);
  expect(result).toMatchObject({ status: 'completed', done: evidence, attempts: { repair: 1 } });
  expect(io.apply).toHaveBeenCalledTimes(5);
});

it('handles SIGTERM during a dispatched operation and cleans up the listener', async () => {
  const { io } = fixture();
  const count = process.listenerCount('SIGTERM');
  io.apply.mockImplementationOnce(op => {
    const listener = process.listeners('SIGTERM').at(-1)!;
    listener('SIGTERM');
    op.assertOwnership();
    return Promise.resolve();
  });
  expect((await recover(dir, io))[0]).toMatchObject({ status: 'retry', error: 'shutdown' });
  expect(process.listenerCount('SIGTERM')).toBe(count);
  expect((await recover(dir, io))[0]?.status).toBe('completed');
});

it('bounds retries even after clean absence and never retries ambiguous operations', async () => {
  const { io } = fixture();
  io.apply.mockRejectedValue(new Stop('timeout'));
  for (let i = 0; i < 3; i++) expect((await recover(dir, io))[0]?.status).toBe('retry');
  expect((await recover(dir, io))[0]).toMatchObject({ status: 'blocked', error: 'attempts' });
  expect(io.apply).toHaveBeenCalledTimes(3);
});

it.each(['credentials', 'ambiguous', 'conflict', 'unavailable'] as const)('never hides or retries %s', async reason => {
  const { io } = fixture();
  io.inspect.mockRejectedValue(reason === 'unavailable' ? new Error('private-test') : new Stop(reason));
  const [result] = await recover(dir, io);
  expect(result).toMatchObject({ status: 'blocked', error: reason });
  expect(JSON.stringify(result)).not.toContain('private-test');
  await recover(dir, io);
  expect(io.inspect).toHaveBeenCalledOnce();
  expect(io.apply).not.toHaveBeenCalled();
});

it('does not reissue an uncertain write after a failed transport or accept unsolicited evidence', async () => {
  const { io } = fixture();
  io.apply.mockRejectedValueOnce(new Stop('network'));
  await recover(dir, io);
  const unconfirmed: Effects = { ...io, inspect: () => Promise.resolve({ done: {}, pending: 'clear' }) };
  expect((await recover(dir, unconfirmed))[0]).toMatchObject({ status: 'blocked', error: 'ambiguous' });
  expect(io.apply).toHaveBeenCalledOnce();
});

it('rejects a pre-existing unrelated operation and keeps its original run identity', async () => {
  const { io, done } = fixture();
  Object.assign(done, evidence);
  expect((await recover(dir, io))[0]).toMatchObject({ runId: task.runId, status: 'blocked', error: 'conflict' });
  expect(io.apply).not.toHaveBeenCalled();
});
