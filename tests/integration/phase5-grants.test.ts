import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { boundedFetch, source, target, type Finding } from '../../packages/shared/src/phase2/sonar.js';
import { identity } from '../../packages/shared/src/phase2/local.js';
import { propose, workerFingerprint, type Event, type RepairGuard } from '../../packages/shared/src/phase2/worker.js';
import { inspectTask, start } from '../../packages/shared/src/phase3/workflow.js';
import { preauthorize, revoke } from '../../packages/shared/src/phase5/grants.js';
import { monitor, runMonitor as monitorShift } from '../../packages/shared/src/phase5/monitor.js';
import { foundation, identify, type Schedule } from '../../packages/shared/src/phase5/policy.js';
import { snapshot } from '../../packages/shared/src/phase6/journal.js';
import { morning } from '../../packages/shared/src/phase6/report.js';
import { initialize, ShiftStore } from '../../packages/shared/src/phase5/store.js';

// Actual Omega plan/approval threads, SQLite, Phase 3 roles, Phase 5 monitor and
// CommandSubagentRunner. No network, real subprocess, grant or repository write.
const io = vi.hoisted(() => ({ discover: vi.fn(), git: vi.fn(), spawn: vi.fn(), prepare: vi.fn(), coordinator: vi.fn(),
  review: vi.fn(), repair: vi.fn(), verifyDraft: vi.fn(), unpublished: vi.fn() }));
vi.mock(import('node:child_process'), async original => ({ ...await original(), spawnSync: io.spawn }));
vi.mock(import('../../packages/shared/src/phase2/github.js'), async original => ({ ...await original(),
  verifyBase: vi.fn(), requireUnpublished: io.unpublished, verifyDraft: io.verifyDraft }));
vi.mock(import('../../packages/shared/src/phase2/sonar.js'), async original => ({ ...await original(), discover: io.discover }));
vi.mock(import('../../packages/shared/src/phase2/local.js'), async original => ({ ...await original(),
  git: io.git, checkCoordinator: io.coordinator, prepare: io.prepare, reviewWorktree: io.review, repair: io.repair }));
const home = process.cwd();
const before = 'let count = 0;\ncount = items.length;';
const finding = { key: 'issue', rule: 'typescript:S1854', path: source, severity: 'MINOR', line: 1 } as const;
const selected = { route: 'foundation', issue: finding.key } as const;
const budget = { requests: 3, tokens: 6000000, costMicros: 9000000 };
const policy: Schedule = { ...foundation, mode: 'once', pollMs: 10000, runtimeMs: 3600000, maxTasks: 1,
  maxPolls: 1, maxAttempts: 1, maxFailures: 1, concurrency: 1, budget };
const approve = (_scope: unknown, fingerprint: string) => fingerprint;
let dir: string;
let id: string;
let profile: string;
let calls: number;
let runId: string;
let verdict: string;
const command = () => ({ action: 'start', id, policy }) as const;
const runMonitor = (input: Parameters<typeof monitorShift>[0], signal?: AbortSignal) => monitorShift(input, signal, 'simulated');
const due = () => new Date(Date.now() + 1800000).toISOString();
const receipt = 'f'.repeat(64);
const request = () => ({ id, policy, runId, issue: finding.key, expiresUtc: due(), route: 'chatgpt/gpt-6.3-astra',
  coordinator: 'a'.repeat(40), worker: profile, evidence: '4'.repeat(64), perRequest: { tokens: 2000000, costMicros: 3000000 } });
function record() {
  const store = new ShiftStore();
  try { return store.db.prepare('SELECT claimed,revoked,requests FROM repair_grants WHERE shift=?').get(id); }
  finally { store.close(); }
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ng-grant-'));
  process.chdir(dir);
  vi.stubEnv('LOCALAPPDATA', 'fixture');
  initialize();
  id = randomUUID();
  calls = 0;
  verdict = 'LOW';
  io.discover.mockResolvedValue({ eligible: [finding] });
  io.git.mockReturnValue(before);
  io.prepare.mockImplementation((_finding: Finding, reserve: () => void) => { reserve(); });
  io.review.mockReturnValue(receipt);
  io.spawn.mockImplementation((_program: string, args: string[]) => {
    if (args[0] === '--version') return { status: 0, stdout: 'test-version' };
    if (args[0] === 'config') return { status: 0, stdout: 'controlled-test-profile' };
    const result = [verdict, 'NIGHTGUARD_OK', JSON.stringify({ replacement: 'const count = items.length;' })][calls++];
    return { status: 0, stdout: JSON.stringify({ outcome: { status: 'completed' }, final_text: result }) };
  });
  io.repair.mockImplementation(async (input: Finding, emit: Event, guard: RepairGuard) => {
    const line = await propose(identity(input).cwd, before, input, emit, guard);
    if (line !== 'const count = items.length;') throw new Error('unexpected proposal');
    guard.check(0);
  });
  profile = workerFingerprint('.');
  runId = (await start(selected)).item.runId;
});
afterEach(() => {
  process.chdir(home);
  rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it('reopens one reviewed plan, charges three guarded calls, independently verifies, and stops before publication', async () => {
  expect(() => monitorShift(command())).toThrow('test environment');
  const fingerprint = await preauthorize(request(), approve);
  const result = await runMonitor(command());
  expect(result).toMatchObject({ status: 'drained', quote: budget, jobs: [{ runId, attempts: 1,
    taskId: identify(finding.key), state: 'publication_required' }] });
  expect(record()?.['claimed']).toBeTypeOf('number');
  expect(record()?.['requests']).toBe(3);
  expect(calls).toBe(3);
  expect(io.review).toHaveBeenCalledOnce();
  expect(io.prepare).toHaveBeenCalledWith(finding, expect.any(Function), request().coordinator);
  expect(io.coordinator.mock.calls).toEqual(Array(5).fill([request().coordinator]));
  const telemetry = snapshot(id, 'simulated');
  expect(telemetry.events.filter(e => e.type === 'role').map(e => e.step))
    .toEqual(['plan', 'assess', 'repair', 'review', 'handoff']);
  expect(morning(telemetry).metrics.verificationLatencyMs).toHaveLength(1);
  expect(io.verifyDraft).not.toHaveBeenCalled();
  const { item } = await inspectTask(selected);
  expect(item).toMatchObject({ state: 'NEEDS_APPROVAL', reason: 'publication_required', digest: receipt, runId });
  expect(item.publication).toBeUndefined();
  await expect(runMonitor({ action: 'resume', id })).rejects.toThrow();
  await expect(preauthorize(request(), approve)).rejects.toThrow();
  revoke(id, fingerprint);
  expect(record()?.['revoked']).toBeTypeOf('number');
  expect(record()?.['requests']).toBe(3);
  expect(calls).toBe(3);
}, 30000);

it.each(['complete', 'revoked', 'changed'])('restricts observation after a %s handoff to the original grant', async scenario => {
  const continuous = { ...policy, mode: 'continuous' as const, maxPolls: 2, pollMs: 1000 };
  const fingerprint = await preauthorize({ ...request(), policy: continuous }, approve);
  const polls = vi.spyOn(monitor, 'poll').mockResolvedValueOnce([finding]).mockImplementationOnce(() => {
    if (scenario === 'revoked') revoke(id, fingerprint);
    const line = scenario === 'changed' ? 2 : 1;
    return Promise.resolve([{ ...finding, line }, { ...finding, key: 'unapproved' }]);
  });
  try {
    const state = await runMonitor({ ...command(), policy: continuous });
    expect(state).toMatchObject({ status: scenario === 'complete' ? 'poll_limit' : 'blocked', polls: 2,
      jobs: [{ runId, attempts: 1, state: 'publication_required' }] });
    expect(polls).toHaveBeenCalledTimes(2);
    expect(calls).toBe(3);
    expect(record()?.['requests']).toBe(3);
    expect(io.prepare).toHaveBeenCalledOnce();
    expect(io.repair).toHaveBeenCalledOnce();
    expect(io.verifyDraft).not.toHaveBeenCalled();
  } finally { polls.mockRestore(); }
}, 30000);

it.each(['revoked', 'expired'])('stops before the next GET when a grant is %s mid-observation', async scenario => {
  const continuous = { ...policy, mode: 'continuous' as const, maxPolls: 2, pollMs: 1000 };
  const expiresUtc = due();
  const fingerprint = await preauthorize({ ...request(), expiresUtc, policy: continuous }, approve);
  const fetch = vi.fn(() => Promise.resolve(Response.json({})));
  vi.stubGlobal('fetch', fetch);
  const clock = vi.spyOn(Date, 'now');
  const polls = vi.spyOn(monitor, 'poll').mockResolvedValueOnce([finding]).mockImplementationOnce(async () => {
    await boundedFetch(`https://api.github.com/repos/${target.owner}/${target.repo}`);
    if (scenario === 'revoked') revoke(id, fingerprint);
    else clock.mockReturnValue(Date.parse(expiresUtc));
    try {
      await boundedFetch('https://sonarcloud.io/api/components/show');
    } finally {
      // Advance only the request boundary, not the separate SQLite lease clock.
      clock.mockRestore();
    }
    return [];
  });
  try {
    const state = await runMonitor({ ...command(), policy: continuous });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(state).toMatchObject({ status: 'blocked', polls: 2, polled: false,
      jobs: [{ runId, attempts: 1, state: 'publication_required' }] });
    expect(calls).toBe(3);
    expect(record()?.['requests']).toBe(3);
    expect(io.verifyDraft).not.toHaveBeenCalled();
  } finally {
    clock.mockRestore();
    polls.mockRestore();
    vi.unstubAllGlobals();
  }
}, 30000);

it('does not observe or redispatch a handed-off job when resuming after grant expiry', async () => {
  const continuous = { ...policy, mode: 'continuous' as const, maxPolls: 3, pollMs: 1000 };
  await preauthorize({ ...request(), policy: continuous }, approve);
  const ctrl = new AbortController();
  const polls = vi.spyOn(monitor, 'poll').mockResolvedValueOnce([finding]).mockImplementationOnce(() => {
    ctrl.abort();
    return Promise.resolve([]);
  });
  try {
    expect((await runMonitor({ ...command(), policy: continuous }, ctrl.signal)).status).toBe('paused');
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1900000);
    try {
      expect(await runMonitor({ action: 'resume', id })).toMatchObject({ status: 'blocked', polls: 3,
        jobs: [{ runId, attempts: 1, state: 'publication_required' }] });
      expect(polls).toHaveBeenCalledTimes(2);
      expect(calls).toBe(3);
    } finally { clock.mockRestore(); }
  } finally { polls.mockRestore(); }
}, 30000);

it('requires an exact coordinator at enrollment and blocks drift before shift admission', async () => {
  await expect(preauthorize({ ...request(), coordinator: undefined }, approve)).rejects.toThrow();
  await expect(preauthorize({ ...request(), coordinator: 'feature/phase-2' }, approve)).rejects.toThrow();
  await preauthorize(request(), approve);
  io.coordinator.mockImplementationOnce(() => { throw new Error('checkout drift'); });
  await expect(runMonitor(command())).rejects.toThrow('checkout drift');
  expect(record()).toMatchObject({ requests: 0, claimed: null });
  expect(calls).toBe(0);
});

it('does not confer authority from a schedule, budget, different shift, revocation or duplicate enrollment', async () => {
  const fingerprint = await preauthorize(request(), approve);
  await expect(preauthorize(request(), approve)).rejects.toThrow();
  const unrelated = await runMonitor({ ...command(), id: randomUUID() });
  expect(unrelated.jobs[0]?.state).toBe('approval');
  await expect(runMonitor({ ...command(), policy: { ...policy, maxPolls: 2 } })).rejects.toThrow('denied');
  expect(() => revoke(id, '0'.repeat(64))).toThrow('denied');
  revoke(id, fingerprint);
  expect((await runMonitor(command())).status).toBe('blocked');
  expect(record()).toMatchObject({ requests: 0, claimed: null });
  expect(calls).toBe(0);
}, 30000);

it('denies unsupported scope, unknown cost, over-budget, stale, mismatched and unconfirmed grants', async () => {
  for (const change of [{ route: 'api' }, { publish: true }, { runId: randomUUID() }, { worker: receipt },
    { evidence: undefined }, { expiresUtc: new Date().toISOString() }, { perRequest: { tokens: 1, costMicros: 0 } },
    { policy: { ...policy, maxTasks: 2 } }, { policy: { ...policy, maxAttempts: 2 } },
    ...Object.keys(budget).map(key => ({ policy: { ...policy, budget: { ...budget, [key]: 0 } } }))]) {
    await expect(preauthorize({ ...request(), ...change }, approve)).rejects.toThrow();
  }
  await expect(preauthorize(request(), () => receipt)).rejects.toThrow('denied');
  io.git.mockReturnValue('arbitrary source');
  await expect(preauthorize(request(), approve)).rejects.toThrow();
  expect(calls).toBe(0);
}, 30000);

it('automatically reconciles an interrupted reservation without spending its unclaimed grant', async () => {
  await preauthorize(request(), approve);
  const store = new ShiftStore();
  try {
    store.acquire();
    const state = store.open(command(), budget);
    state.polled = true;
    state.polls = 1;
    state.jobs = [{ key: finding.key, taskId: identify(finding.key), attempts: 1, state: 'inflight' }];
    store.record(state, 'reserved', identify(finding.key));
  } finally { store.close(); }
  expect(await runMonitor(command())).toMatchObject({ status: 'drained', jobs: [{ runId, state: 'approval' }] });
  expect(record()).toMatchObject({ claimed: null, requests: 0 });
  expect(calls).toBe(0);
}, 30000);

it('will not auto-resume a pause, accept budget drift or dispatch after expiry', async () => {
  await preauthorize(request(), approve);
  expect((await runMonitor(command(), AbortSignal.abort())).status).toBe('paused');
  await expect(runMonitor(command())).rejects.toThrow('explicit resume');
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 1900000);
  try {
    expect((await runMonitor({ action: 'resume', id })).status).toBe('blocked');
    expect(record()).toMatchObject({ claimed: null, requests: 0 });
    expect(calls).toBe(0);
  } finally { clock.mockRestore(); }
}, 30000);

it('rejects unread settings and modified durable grants before any model operation', async () => {
  io.spawn.mockReturnValueOnce({ status: 0, stdout: '# unread fixture' });
  await expect(preauthorize(request(), approve)).rejects.toThrow('worker profile');
  await preauthorize(request(), approve);
  const store = new ShiftStore();
  try {
    store.db.prepare('UPDATE repair_grants SET fingerprint=? WHERE shift=?').run(receipt, id);
  } finally { store.close(); }
  await expect(runMonitor(command())).rejects.toThrow('denied');
  expect(calls).toBe(0);
}, 30000);

it.each(['review', 'deny', 'stale', 'branch', 'profile', 'verification', 'revoked'])('honors the %s boundary', async failure => {
  const fingerprint = await preauthorize(request(), approve);
  if (failure === 'review') verdict = 'REVIEW';
  if (failure === 'deny') verdict = 'DENY';
  if (failure === 'stale') io.discover.mockResolvedValue({ eligible: [{ ...finding, line: 2 }] });
  if (failure === 'branch') io.unpublished.mockRejectedValue(new Error('already published'));
  if (failure === 'profile') io.spawn.mockReturnValue({ status: 0, stdout: 'changed' });
  if (failure === 'verification') io.review.mockImplementation(() => { throw new Error('bad digest'); });
  if (failure === 'revoked') io.prepare.mockImplementation(() => revoke(id, fingerprint));
  const result = await runMonitor(command());
  expect(result.status).toBe(['review', 'deny'].includes(failure) ? 'drained' : 'blocked');
  expect(calls).toBe(failure === 'verification' ? 3 : ['review', 'deny'].includes(failure) ? 1 : 0);
  expect(result.jobs[0]?.state).not.toBe('publication_required');
  expect(io.verifyDraft).not.toHaveBeenCalled();
}, 30000);
