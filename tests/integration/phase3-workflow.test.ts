import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { monitor } from '../../packages/shared/src/phase5/monitor.js';
import { foundation } from '../../packages/shared/src/phase5/policy.js';
import { runShift } from '../../packages/shared/src/phase5/shift.js';
import { initialize } from '../../packages/shared/src/phase5/store.js';
import { approvePlan, inspectTask, retryFailedProbe, start, verifyDelivery } from '../../packages/shared/src/phase3/workflow.js';
import { scope, type Request } from '../../packages/shared/src/phase3/contracts.js';
import { demo, GitHubQuotaError, source, type Finding } from '../../packages/shared/src/phase2/sonar.js';
import type { Event } from '../../packages/shared/src/phase2/worker.js';

// The harness, agent processes, role code, workflow graph, journal and SQLite store are real.
// Substitute only the external operation boundaries. No credential, hosted model, Git or network use.
const io = vi.hoisted(() => ({ demo: vi.fn(), discover: vi.fn(), prepare: vi.fn(), assess: vi.fn(), seed: vi.fn(),
  repair: vi.fn(), review: vi.fn(), commit: vi.fn(), verify: vi.fn(), current: vi.fn(), unused: vi.fn() }));
vi.mock(import('../../packages/shared/src/phase2/demo.js'), async original => ({ ...await original(), scoutDemo: io.demo }));
vi.mock(import('../../packages/shared/src/phase2/sonar.js'), async original => ({ ...await original(), discover: io.discover }));
vi.mock(import('../../packages/shared/src/phase2/worker.js'), async original => ({ ...await original(), tirion: io.assess }));
vi.mock(import('../../packages/shared/src/phase2/demo-local.js'), async original => ({ ...await original(),
  inspectDemoSeed: io.seed, prepareDemo: io.prepare, repairDemo: io.repair, reviewDemoWorktree: io.review, verifyDemoCommit: io.commit }));
vi.mock(import('../../packages/shared/src/phase2/local.js'), async original => ({ ...await original(),
  prepare: io.prepare, repair: io.repair, reviewWorktree: io.review, verifyCommit: io.commit }));
vi.mock(import('../../packages/shared/src/phase2/github.js'), async original => ({ ...await original(), verifyBase: vi.fn(),
  requireUnpublished: io.unused, current: io.current, verifyDraft: io.verify }));
const selected = { route: 'demo', issue: 'test-issue', pr: 2, sha: '1'.repeat(40) } as const;
const other = { route: 'foundation', issue: 'test-issue' } as const;
const candidate = { pr: 2, sha: '2'.repeat(40), task: 'test-ce' };
const row = { key: selected.issue, path: source, line: 10, rule: demo.rule, severity: 'MINOR' };
const receipt = 'f'.repeat(64);
const approve = () => true;
const home = process.cwd();
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'nightguard-p3-'));
  process.chdir(dir);
  io.prepare.mockImplementation((_input: unknown, reserve?: () => void) => { reserve?.(); });
  io.demo.mockResolvedValue(row);
  io.discover.mockResolvedValue({ eligible: [{ ...row, rule: 'typescript:S1854' }] });
  const record = (emit: Event) => emit('tirion', { status: 'succeeded', exit: 0, durationMs: 7 });
  io.assess.mockImplementation((_cwd: string, _prompt: string, emit: Event) => {
    record(emit);
    return Promise.resolve('LOW');
  });
  io.repair.mockImplementation((input: Request | Finding, emit: Event, claim?: (id: string) => void) => {
    if ('route' in input) claim?.(scope(input).taskId);
    record(emit);
    record(emit);
    emit('local_checks_passed', { digest: 'do-not-trust' });
    return Promise.resolve();
  });
  io.review.mockReturnValue(receipt);
  io.commit.mockReturnValue(receipt);
  io.verify.mockResolvedValue({ analysisId: 'test-analysis', foundation: 1, gate: 2, sonar: 3,
    started: '2026-12-18T02:00:00Z', date: '2026-12-18T02:00:01Z', finished: '2026-12-18T02:00:02Z' });
});
afterEach(() => {
  process.chdir(home);
  rmSync(dir, { recursive: true, force: true });
  vi.resetAllMocks();
});

it.each([selected, other])('checkpoints all five roles, then verifies only the published candidate ($route)', async input => {
  const local = await start(input, { approve });
  if (input.route === 'demo') expect(local.item.branch).toBe('demo/phase3-s7773');
  expect(local.item.state).toBe('NEEDS_APPROVAL');
  expect(local.item.history.map(entry => entry.role)).toEqual(['scout', 'risk', 'risk', 'risk', 'tirion', 'verifier', 'delivery']);
  expect(local.item.history.every(entry => entry.worker !== 'intake')).toBe(true);
  expect(local.item.calls).toHaveLength(3);
  expect(local.item.digest).toBe(receipt);
  expect(local.item.report).toContain('unverified');
  expect(io.verify).not.toHaveBeenCalled();
  const saved = await inspectTask(input);
  expect(saved.item).toEqual(local.item);
  expect(saved.checkpoints[0]?.checkpointId).toBe(local.checkpointId);
  expect(saved.checkpoints.some(snapshot => snapshot.nextNodeIds.includes('repair'))).toBe(true);
  await expect(start(input, { approve })).rejects.toThrow('EEXIST');
  const remote = await verifyDelivery(input, candidate);
  expect(remote.item.state).toBe('COMPLETED');
  expect(remote.item.history.slice(-5).map(entry => entry.state)).toEqual(['VERIFYING', 'VERIFIED', 'PUBLISHING', 'PR_CREATED', 'COMPLETED']);
  expect(remote.item.runId).toBe(local.item.runId);
  expect(remote.item.taskId).toBe(local.item.taskId);
  expect(remote.omegaRunId).not.toBe(local.omegaRunId);
  expect(remote.item.report).toContain('issue FIXED');
  if (input.route === 'demo') {
    console.info('Omega local integration trace (external boundaries simulated)', {
      run: local.item.runId, task: local.item.taskId, workflow: local.omegaRunId, checkpoint: local.checkpointId,
      roles: local.item.history.map(entry => entry.role), delivery: remote.omegaRunId, final: remote.checkpointId,
    });
  }
  expect((await inspectTask(input)).item).toEqual(remote.item);
  await expect(verifyDelivery(input, candidate)).rejects.toThrow('no reviewed');
  expect(io.repair).toHaveBeenCalledOnce();
  expect(io.current).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ branch: local.item.branch,
    sha: candidate.sha, pr: candidate.pr }), scope(input).repo, input.route === 'demo' ? 2 : 1);
}, 30000);

it('runs the shift through the real Omega planner and reuses the pending run across shifts without approval', async () => {
  initialize();
  const once = (id: string) => runShift({ action: 'start', id, policy: { ...foundation, mode: 'once', runtimeMs: 60000,
    pollMs: 1000, maxPolls: 1, maxTasks: 1, concurrency: 1, maxAttempts: 1, maxFailures: 1, budget: monitor.quote } }, monitor);
  const first = await once('440bbbc4-aa77-4bf8-a809-0a6502fce134');
  expect(first).toMatchObject({ status: 'drained', jobs: [{ taskId: scope(other).taskId, state: 'approval' }] });
  const saved = await inspectTask(other);
  expect(saved.item.reason).toBe('operator_required');
  expect(first.jobs[0]?.runId).toBe(saved.item.runId);
  const second = await once('f17fcd2e-e3eb-402b-9383-e1c8f732913a');
  expect(second.jobs).toEqual(first.jobs);
  expect(io.assess).not.toHaveBeenCalled();
  expect(io.repair).not.toHaveBeenCalled();
  expect(io.prepare).not.toHaveBeenCalled();
}, 30000);

it('binds the secondary receipt to the first without replacing the original handoff', async () => {
  await start(selected, { approve });
  await expect(verifyDelivery(selected, { ...candidate, initializerDigest: receipt })).rejects.toThrow('supplemental');
  const initializerDigest = 'a'.repeat(64);
  io.commit.mockReturnValue(initializerDigest);
  const { item } = await verifyDelivery(selected, { ...candidate, initializerDigest });
  expect(io.commit).toHaveBeenCalledWith(selected, candidate.sha, receipt);
  expect(item.digest).toBe(receipt);
  expect(item.publication?.initializerDigest).toBe(initializerDigest);
  expect(item.report).toContain('unused total initializer');
  expect(item.state).toBe('COMPLETED');
}, 30000);

it('requires the exact pending run and a trusted approval before assessment; denies replay', async () => {
  const { item } = await start(selected);
  expect(io.prepare).not.toHaveBeenCalled();
  expect(io.assess).not.toHaveBeenCalled();
  await expect(approvePlan(selected, 'other', approve)).rejects.toThrow('no pending plan');
  const authorize = vi.fn(approve);
  const next = await approvePlan(selected, item.runId, authorize);
  expect(authorize).toHaveBeenCalledWith(expect.objectContaining({ taskId: item.taskId, runId: item.runId,
    branch: scope(selected).local, parent: selected.sha, maxRequests: 3 }));
  expect(next.item.reason).toBe('publication_required');
  await expect(approvePlan(selected, item.runId, authorize)).rejects.toThrow('no pending plan');
  expect(io.repair).toHaveBeenCalledOnce();
}, 30000);

const corrected = { ...selected, pr: 5, sha: 'e654fdf2f80f4d9ffd2faa789300d57229980f64' };
async function failProbe(proposal = false) {
  const { item: plan } = await start(corrected);
  io.repair.mockImplementationOnce((_input: Request, emit: Event) => {
    if (proposal) emit('tirion', { status: 'succeeded', exit: 0, durationMs: 1 });
    emit('tirion', { status: 'failed', exit: 1, durationMs: 2 });
    throw new Error('private-test');
  });
  const { item, omegaRunId, checkpointId } = await approvePlan(corrected, plan.runId, approve);
  expect(item.state).toBe('FAILED');
  return { runId: item.runId, taskId: item.taskId, omegaRunId, checkpointId };
}

it('links one supervised retry to the failed probe, reuses the checkout and stops at independent review', async () => {
  const parent = await failProbe();
  const authorize = vi.fn(approve);
  const retry = await retryFailedProbe(corrected, parent, authorize);
  const operation = { ...parent, action: 'retry_failed_probe', previousCalls: 2, maxRequests: 3, pr: 5,
    parent: corrected.sha, base: demo.base, issue: corrected.issue, branch: scope(corrected).local };
  expect(authorize).toHaveBeenCalledExactlyOnceWith(operation);
  expect(JSON.parse(readFileSync(join('runs', `${parent.taskId}.probe-retry.attempt`), 'utf8'))).toEqual(operation);
  expect(readFileSync(join('runs', `${parent.taskId}.attempt`), 'utf8')).toBe(parent.runId);
  expect(retry.item).toMatchObject({ taskId: parent.taskId, runId: parent.runId, digest: receipt,
    state: 'NEEDS_APPROVAL', reason: 'publication_required', attempts: 1 });
  expect(retry.item.calls).toHaveLength(3);
  expect(retry.omegaRunId).not.toBe(parent.omegaRunId);
  expect((await inspectTask(corrected)).item).toEqual(retry.item);
  await expect(retryFailedProbe(corrected, parent, authorize)).rejects.toThrow('history');
  expect(io.prepare).toHaveBeenCalledOnce();
  expect(io.seed).toHaveBeenCalledTimes(3);
  expect(io.assess).toHaveBeenCalledTimes(2);
  expect(io.repair).toHaveBeenCalledTimes(2);
  expect(io.review).toHaveBeenCalledOnce();
  expect(io.verify).not.toHaveBeenCalled();
}, 30000);

it('denies mismatched approvals, partial work, conflicting receipts and a spent retry before dispatch', async () => {
  const parent = await failProbe();
  const marker = (suffix: string) => join('runs', `${parent.taskId}.${suffix}`);
  const retry = () => retryFailedProbe(corrected, parent, approve);
  for (const field of Object.keys(parent)) {
    await expect(retryFailedProbe(corrected, { ...parent, [field]: 'other' }, approve)).rejects.toThrow('identity');
  }
  await expect(retryFailedProbe(corrected, parent, () => false)).rejects.toThrow('not authorized');
  io.seed.mockImplementationOnce(() => { throw new Error('dirty checkout'); });
  await expect(retry()).rejects.toThrow('dirty checkout');
  expect(existsSync(marker('probe-retry.attempt'))).toBe(false);
  for (const suffix of ['sha256', 'initializer.sha256', 'recover.attempt', 'retry.attempt', 'probe-retry.attempt']) {
    writeFileSync(marker(suffix), receipt);
    await expect(retry()).rejects.toThrow(/conflicting|already reserved/);
    rmSync(marker(suffix));
  }
  writeFileSync(marker('attempt'), 'unrelated');
  await expect(retry()).rejects.toThrow('reservation mismatch');
  expect(io.assess).toHaveBeenCalledOnce();
  expect(io.repair).toHaveBeenCalledOnce();
}, 30000);

it('does not retry a proposal failure or consume another provider request', async () => {
  const parent = await failProbe(true);
  await expect(retryFailedProbe(corrected, parent, approve)).rejects.toThrow('not a failed probe');
  expect(io.assess).toHaveBeenCalledOnce();
});

it('stops before another probe if the one-use reservation changes during assessment', async () => {
  const parent = await failProbe();
  io.assess.mockImplementationOnce((_cwd: string, _prompt: string, emit: Event) => {
    emit('tirion', { status: 'succeeded', exit: 0, durationMs: 7 });
    writeFileSync(join('runs', `${parent.taskId}.probe-retry.attempt`), 'different');
    return Promise.resolve('LOW');
  });
  const retry = await retryFailedProbe(corrected, parent, approve);
  expect(retry.item.calls).toHaveLength(1);
  expect(retry.item.state).toBe('FAILED');
  expect(io.review).not.toHaveBeenCalled();
});

it('consumes the exclusive retry but does not assess a changed remote finding', async () => {
  const parent = await failProbe();
  io.demo.mockResolvedValue(undefined);
  const retry = await retryFailedProbe(corrected, parent, approve);
  expect(retry.item.calls).toEqual([]);
  expect(retry.item.state).toBe('BLOCKED');
  await expect(retryFailedProbe(corrected, parent, approve)).rejects.toThrow('history');
  expect(io.assess).toHaveBeenCalledOnce();
  expect(io.repair).toHaveBeenCalledOnce();
});

it.each([selected, other])('does not reserve or invoke Tirion on an invalid $route checkout', async input => {
  io.prepare.mockImplementationOnce(() => { throw new Error('invalid checkout'); });
  const { item } = await start(input, { approve });
  expect(['FAILED', 'BLOCKED']).toContain(item.state);
  expect(existsSync(join('runs', `${item.taskId}.attempt`))).toBe(false);
  expect(io.assess).not.toHaveBeenCalled();
});

it.each(['stale plan', 'stale issue', 'process failure', 'forged output', 'diff mismatch', 'stale review'])(
  'persists sanitized rejection after %s', async failure => {
    if (failure === 'stale plan') io.demo.mockResolvedValueOnce(row).mockResolvedValue(undefined);
    if (failure === 'stale issue') io.demo.mockResolvedValueOnce(row).mockResolvedValueOnce(row).mockResolvedValue(undefined);
    if (failure === 'process failure') io.repair.mockRejectedValue(new Error('private-test'));
    if (failure === 'forged output') io.repair.mockResolvedValue(undefined);
    if (failure === 'diff mismatch') io.review.mockReturnValue('private-test');
    if (failure === 'stale review') io.demo.mockResolvedValueOnce(row).mockResolvedValueOnce(row).mockResolvedValueOnce(row)
      .mockResolvedValue({ ...row, line: 11 });
    const { item } = await start(selected, { approve });
    expect(['FAILED', 'BLOCKED']).toContain(item.state);
    expect(item.report).toBeUndefined();
    expect(JSON.stringify(await inspectTask(selected))).not.toContain('private-test');
    expect(io.verify).not.toHaveBeenCalled();
  }, 30000);

it.each(['receipt', 'unavailable', 'stale', 'missing', 'final head'])(
  'blocks delivery on %s evidence', async failure => {
    await start(selected, { approve });
    if (failure === 'receipt') io.commit.mockReturnValue('0'.repeat(64));
    if (failure === 'unavailable') io.verify.mockRejectedValue(new Error('private-test'));
    if (failure === 'missing') io.verify.mockResolvedValue({});
    if (failure === 'stale') io.verify.mockResolvedValue({ analysisId: 'test', foundation: 1, gate: 2, sonar: 3,
      started: '2026-12-18T02:00:00Z', date: '2026-12-17T02:00:01Z', finished: '2026-12-18T02:00:02Z' });
    if (failure === 'final head') io.current.mockRejectedValue(new Error('head changed'));
    const { item } = await verifyDelivery(selected, candidate);
    expect(item.state).toBe('BLOCKED');
    expect(item.report).toBeUndefined();
    expect(item.history.some(e => e.state === 'PR_CREATED')).toBe(false);
    expect(io.repair).toHaveBeenCalledOnce();
  }, 30000);

it.each(['closed', 'sensitive', 'quota', 'denied', 'ambiguous', 'cancelled', 'approval'])(
  'prevents repair on %s', async reason => {
    const controller = new AbortController();
    if (reason === 'closed') io.demo.mockResolvedValue(undefined);
    if (reason === 'sensitive') io.demo.mockResolvedValue({ ...row, path: '.github/workflows/ci.yml' });
    if (reason === 'quota') io.demo.mockRejectedValue(new GitHubQuotaError(null));
    if (reason === 'denied') io.assess.mockResolvedValue('DENY');
    if (reason === 'ambiguous') io.assess.mockResolvedValue('untrusted');
    if (reason === 'cancelled') controller.abort();
    const options = reason === 'approval' ? {} : { approve, signal: controller.signal };
    const { item } = await start(selected, options);
    const expected: Record<string, string> = { closed: 'REJECTED', sensitive: 'BLOCKED', quota: 'RETRY_PENDING',
      denied: 'REJECTED', ambiguous: 'NEEDS_APPROVAL', cancelled: 'CANCELLED', approval: 'NEEDS_APPROVAL' };
    expect(item.state).toBe(expected[reason]);
    expect(io.repair).not.toHaveBeenCalled();
    expect(io.verify).not.toHaveBeenCalled();
    await expect(verifyDelivery(selected, candidate)).rejects.toThrow('no reviewed');
  }, 30000);
