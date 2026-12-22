import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SqliteWorkflowRunStore, workflowStateHistory } from '@future-agi/omega-core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { watch } from '../../apps/dashboard/src/contracts.js';
import { source, target } from '../../packages/shared/src/phase2/sonar.js';
import { runMonitor } from '../../packages/shared/src/phase5/monitor.js';
import { foundation, type Schedule } from '../../packages/shared/src/phase5/policy.js';
import { directory, initialize, ShiftStore } from '../../packages/shared/src/phase5/store.js';
import { runWatch } from '../../packages/shared/src/phase5/watch.js';
import { requestPause, snapshot } from '../../packages/shared/src/phase6/journal.js';
import { markdown, morning } from '../../packages/shared/src/phase6/report.js';

// Actual Omega agents, workflow, durable stores, bounded adapters and report.
// Only Git, the model/process boundary and HTTP transport are replaced.
const io = vi.hoisted(() => ({ coordinator: vi.fn(), spawn: vi.fn(), model: vi.fn() }));
vi.mock(import('../../packages/shared/src/phase2/local.js'), async original => ({ ...await original(), checkCoordinator: io.coordinator }));
vi.mock(import('../../packages/shared/src/phase2/worker.js'), async original => ({ ...await original(), tirion: io.model }));
vi.mock(import('node:child_process'), async original => ({ ...await original(), spawnSync: io.spawn }));
const home = process.cwd();
const head = 'a'.repeat(40);
const policy: Schedule = { ...foundation, mode: 'continuous', runtimeMs: 60000, pollMs: 1000, maxPolls: 2,
  maxTasks: 1, concurrency: 1, maxAttempts: 1, maxFailures: 1, budget: { requests: 0, tokens: 0, costMicros: 0 } };
let dir: string;
let id: string;
const start = () => ({ action: 'start' as const, policy, id });
const resume = () => ({ action: 'resume' as const, id });
let scan: number;
let fail: boolean;
const reads = vi.fn((url: URL, init: RequestInit) => {
  expect(init.redirect).toBe('error');
  expect(init.method ?? 'GET').toBe('GET');
  expect(new Headers(init.headers).has('authorization')).toBe(false);
  const json = (data: unknown) => Promise.resolve(Response.json(data));
  const root = `/repos/${target.owner}/${target.repo}`;
  switch (url.pathname) {
    case root: return json({ full_name: foundation.repository, private: false, default_branch: 'main' });
    case `${root}/branches/main`: return json({ name: 'main', protected: true, commit: { sha: target.base } });
    case '/api/components/show':
      scan++;
      return json({ component: { key: target.project, organization: target.organization, qualifier: 'TRK', visibility: 'public' } });
    case '/api/project_branches/list': return json({ branches: [{ name: 'main', isMain: true }] });
    case '/api/project_analyses/search': return json({ analyses: [{ key: `scan-${scan}`, revision: target.base }] });
    case '/api/qualitygates/project_status': return json({ projectStatus: { status: fail ? 'UNKNOWN' : scan === 2 ? 'ERROR' : 'OK' } });
    case '/api/issues/search': {
      const issues = scan === 1 ? [] : [{ key: 'private-finding', project: target.project, component: `${target.project}:${source}`,
        status: 'OPEN', type: 'CODE_SMELL', rule: 'typescript:S1854', severity: 'MINOR', line: 5 }];
      return json({ paging: { pageIndex: 1, pageSize: 100, total: issues.length }, issues });
    }
    default: throw new Error('unexpected network');
  }
});
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ng-watch-'));
  process.chdir(dir);
  initialize();
  id = randomUUID();
  scan = 0;
  fail = false;
  vi.stubGlobal('fetch', reads);
});
afterEach(() => {
  process.chdir(home);
  rmSync(dir, { recursive: true, force: true });
  vi.unstubAllGlobals();
  expect(io.model).not.toHaveBeenCalled();
  expect(io.spawn).not.toHaveBeenCalled();
  vi.clearAllMocks();
});

it('checkpoints two real Omega cycles, reports regressions and never dispatches an eligible finding', async () => {
  const result = await runWatch(start(), head, undefined, 'simulated');
  expect(result).toMatchObject({ status: 'poll_limit', jobs: [], polls: 2, quote: policy.budget,
    lastWatch: { poll: 2, eligible: 1, total: 1, gate: 'ERROR', change: 'regression' } });
  expect(reads).toHaveBeenCalledTimes(16);
  expect(io.coordinator).toHaveBeenCalledTimes(1 + 2 * 2 + reads.mock.calls.length);
  expect(io.coordinator.mock.calls.every(([pin]) => pin === head)).toBe(true);
  const data = snapshot(id, 'simulated');
  const report = morning(data);
  expect(report.watch).toMatchObject({ completed: 2, unconfirmed: 0, cleanExit: false, regressions: 1, failedGates: 1 });
  expect(markdown(report)).toContain('Last confirmed main gate: ERROR');
  expect(report.observedThroughUtc).toBe(data.events.findLast(event => event.poll?.observation)?.utc);
  expect(JSON.stringify(data)).not.toContain('private-finding');
  expect(watch.parse({ report, events: data.events, failures: 0, due: result.due, policy }).report).toEqual(report);
  for (const event of data.events.filter(e => e.poll)) {
    const receipt = event.poll!.observation!;
    const store = await SqliteWorkflowRunStore.open(join(directory(), `watch-${id}-${receipt.poll}.sqlite`));
    try {
      const [last] = await workflowStateHistory(store, receipt.workflow, { limit: 1 });
      expect(last).toMatchObject({ status: 'succeeded', checkpointId: receipt.checkpoint });
    } finally { store.close(); }
  }
}, 30000);

it.each([1999, 2000, 2001])('counts only the longest confirmed span across a %i ms gap, not the heartbeat or deadline', gap => {
  const store = new ShiftStore();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now());
  try {
    store.acquire();
    store.prepareGrants();
    const state = store.open({ ...start(), policy: { ...policy, maxPolls: 5 } }, policy.budget, head);
    const last = 2300 + gap;
    for (const offset of [0, 1100, 1100 + gap, last]) {
      clock.mockReturnValue(state.start + offset);
      state.polls++;
      state.polled = false;
      store.record(state, 'poll');
      state.polled = true;
      state.lastWatch = { poll: state.polls, workflow: randomUUID(), checkpoint: randomUUID(), scoutMs: 0, verifierMs: 0,
        analysisId: 'simulated', gate: 'OK', total: 0, eligible: 0, issuesDigest: 'a'.repeat(64), change: 'stable' };
      store.record(state, 'idle', undefined, undefined, { eligible: 0, skipped: 0, observation: state.lastWatch });
    }
    const expected = { runtimeMs: gap < 2000 ? last : 1200, observedThroughUtc: new Date(state.start + last).toISOString() };
    clock.mockReturnValue(state.start + 30000);
    store.heartbeat();
    expect(morning(snapshot(id, 'simulated'))).toMatchObject(expected);
    clock.mockReturnValue(state.start + policy.runtimeMs);
    state.status = 'deadline';
    store.record(state, 'deadline');
    expect(morning(snapshot(id, 'simulated'))).toMatchObject(expected);
  } finally { clock.mockRestore(); store.close(); }
});

it('preserves interrupted poll evidence and resumes the same shift at the next observation without replay', async () => {
  const store = new ShiftStore();
  const old = join(directory(), `watch-${id}-1.sqlite`);
  try {
    store.acquire();
    const state = store.open(start(), policy.budget, head);
    state.polls++;
    store.record(state, 'poll');
    writeFileSync(old, 'interrupted', { flag: 'wx' });
  } finally { store.close(); }
  const state = await runWatch(start(), head, undefined, 'simulated');
  expect(state).toMatchObject({ id, polls: 2, status: 'poll_limit', lastWatch: { poll: 2, change: 'baseline' } });
  expect(readFileSync(old, 'utf8')).toBe('interrupted');
  const data = snapshot(id, 'simulated');
  expect(morning(data)).toMatchObject({ metrics: { recoveries: 1 }, watch: { completed: 1, unconfirmed: 1, longestObservedSpanMs: 0 } });
  expect(() => morning({ ...data, state: { ...state, lastWatch: undefined } })).toThrow('receipt mismatch');
  expect(scan).toBe(1);
}, 30000);

it('honors the read failure circuit without issuing an observation or leaking the remote error', async () => {
  reads.mockResolvedValueOnce(new Response('private-failure', { status: 503 }));
  const state = await runWatch(start(), head, undefined, 'simulated');
  expect(state.status).toBe('circuit_open');
  const data = snapshot(id, 'simulated');
  expect(morning(data)).toMatchObject({ runtimeMs: 0, observedThroughUtc: null, watch: { completed: 0, unconfirmed: 1 } });
  expect(JSON.stringify(data)).not.toContain('private-failure');
}, 30000);

it('does not retain a receipt when a concurrent pause wins the final ledger write', async () => {
  // Install the one-shot interceptor only when the final GitHub response arrives.
  vi.stubGlobal('fetch', (url: URL, init: RequestInit) => {
    const response = reads(url, init);
    if (url.pathname.endsWith('/branches/main')) {
      const spy = vi.spyOn(ShiftStore.prototype, 'record').mockImplementationOnce(function (this: ShiftStore, ...args) {
        spy.mockRestore();
        requestPause(id, 'simulated');
        this.record(...args);
      });
    }
    return response;
  });
  try {
    const result = await runWatch(start(), head, undefined, 'simulated');
    expect(result).toMatchObject({ status: 'paused', polled: false });
    expect(reads).toHaveBeenCalledTimes(8);
    expect(morning(snapshot(id, 'simulated')).watch).toMatchObject({ completed: 0, latest: null, unconfirmed: 1 });
  } finally { vi.restoreAllMocks(); }
}, 30000);

it.each(['pause', 'coordinator', 'grant', 'deadline', 'final response', 'lease'])('stops on mid-poll %s without certifying the poll', async reason => {
  const limit = reason === 'final response' ? 8 : 1;
  vi.stubGlobal('fetch', (url: URL, init: RequestInit) => {
    const response = reads(url, init);
    if (reads.mock.calls.length === limit) {
      if (reason === 'pause') requestPause(id, 'simulated');
      else if (reason === 'deadline') vi.spyOn(Date, 'now').mockReturnValue(Date.now() + policy.runtimeMs);
      else if (reason === 'grant' || reason === 'lease') {
        const other = new ShiftStore();
        try {
          if (reason === 'lease') other.db.exec('UPDATE lease SET fence=fence+1');
          else other.db.prepare('INSERT INTO repair_grants(shift,task,run,payload,fingerprint,issued) VALUES(?,?,?,?,?,?)')
            .run(id, 'task', 'run', '{}', 'fingerprint', Date.now());
        } finally { other.close(); }
      } else io.coordinator.mockImplementationOnce(() => { throw new Error('checkout drift'); });
    }
    return response;
  });
  try {
    const run = runWatch(start(), head, undefined, 'simulated');
    if (reason === 'lease') await expect(run).rejects.toThrow('lease lost');
    else expect(await run).toMatchObject({ polls: 1, polled: false,
      status: reason === 'pause' ? 'paused' : reason === 'deadline' ? 'deadline' : 'blocked' });
    expect(reads).toHaveBeenCalledTimes(limit);
    expect(morning(snapshot(id, 'simulated')).watch).toMatchObject({ completed: 0, unconfirmed: 1, latest: null });
  } finally { vi.restoreAllMocks(); }
}, 30000);

it('denies live test evidence, nonzero budgets, grant collisions and invalid coordinator pins', async () => {
  expect(() => runWatch(start(), head)).toThrow('test environment');
  expect(() => runWatch(start(), 'main', undefined, 'simulated')).toThrow();
  for (const key of Object.keys(policy.budget)) {
    expect(() => runWatch({ ...start(), policy: { ...policy, budget: { ...policy.budget, [key]: 1 } } }, head, undefined, 'simulated')).toThrow('zero');
  }
  const store = new ShiftStore();
  try {
    store.acquire();
    store.prepareGrants();
    store.db.prepare('INSERT INTO repair_grants(shift,task,run,payload,fingerprint,issued) VALUES(?,?,?,?,?,?)')
      .run(id, 'task', 'run', '{}', 'fingerprint', Date.now());
  } finally { store.close(); }
  await expect(runWatch(start(), head, undefined, 'simulated')).rejects.toThrow('grant conflict');
  expect(reads).not.toHaveBeenCalled();
});

it('requires the same observer pin on resume and never certifies a failed read', async () => {
  expect((await runWatch(start(), head, AbortSignal.abort(), 'simulated')).status).toBe('paused');
  await expect(runMonitor(resume(), undefined, 'simulated')).rejects.toThrow('identity drift');
  await expect(runWatch(resume(), 'b'.repeat(40), undefined, 'simulated')).rejects.toThrow('identity drift');
  fail = true;
  const result = await runWatch(resume(), head, undefined, 'simulated');
  expect(result).toMatchObject({ status: 'blocked', polled: false, jobs: [] });
  expect(morning(snapshot(id, 'simulated')).watch).toMatchObject({ completed: 0, unconfirmed: 1, latest: null });
}, 30000);
