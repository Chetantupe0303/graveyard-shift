import type * as fs from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { recoveryDraft } from '../../packages/shared/src/phase2/github.js';
import { checkFailedProbe, observe, recoveryBranch, recoverySeed, scoutDemo } from '../../packages/shared/src/phase2/demo.js';
import { execute, runOnce } from '../../packages/shared/src/phase2/flow.js';
import { location, prepareDemo, repairDemo, verifyDemoCommit } from '../../packages/shared/src/phase2/demo-local.js';
import { demo, source, target } from '../../packages/shared/src/phase2/sonar.js';

const evidence = vi.hoisted(() => ({ read: vi.fn(), stat: vi.fn() }));
vi.mock('node:fs', async original => ({
  ...await original<typeof fs>(), lstatSync: evidence.stat, readFileSync: evidence.read,
}));
vi.mock(import('../../packages/shared/src/phase2/demo-local.js'), async original => ({
  ...await original(), prepareDemo: vi.fn(), repairDemo: vi.fn(), verifyDemoCommit: vi.fn(() => 'reviewed'),
}));
const { owner, repo, project, branch, profile, rule, base, organization } = demo;
const seed = '1'.repeat(40);
const corrected = 'e654fdf2f80f4d9ffd2faa789300d57229980f64';
const candidate = '2'.repeat(40);
const head = ['2', seed];
const finding = { key: 'finding', component: `${project}:${source}`, type: 'CODE_SMELL', project, rule,
  severity: 'MINOR', status: 'OPEN', line: 10 };
const emit = vi.fn();
const reserve = vi.fn();
const run = (...args: string[]) => execute(['demo', ...args], emit, reserve);
function install(repaired = false, branch: string = demo.branch, number = 2, sha = repaired ? candidate : seed) {
  const repository = { full_name: `${owner}/${repo}` };
  const pr = { number, draft: true, state: 'open', commits: repaired ? 2 : 1,
    head: { ref: branch, sha, repo: repository }, base: { ref: 'main', sha: base, repo: repository } };
  const workflow = `https://github.com/${owner}/${repo}/actions/runs/27`;
  const success = { status: 'completed', conclusion: 'success', head_sha: sha };
  const checks = ['Foundation checks', 'SonarQube quality gate', 'SonarCloud Code Analysis'].map((name, i) => ({
    name, ...success, id: i + 1, app: { id: i === 2 ? 12526 : 15368 }, check_suite: { id: 22 },
    started_at: '2026-12-18T06:00:00Z', completed_at: '2026-12-18T06:02:00Z',
    details_url: i < 2 ? `${workflow}/job/${i + 1}` : `https://sonarcloud.io/dashboard?id=${project}&pullRequest=${number}`,
  }));
  const scan = { key: String(number), branch, base: 'main', commit: { sha }, analysisDate: '2026-12-18T06:01:00Z',
    status: { qualityGateStatus: repaired ? 'OK' : 'ERROR' } };
  const data = { pr, scan, checks, issue: { ...finding, status: repaired ? 'RESOLVED' : 'OPEN', resolution: repaired ? 'FIXED' : '' },
    profile: String(profile), severity: 'MINOR', issueCount: 1, drift: false, taskRevision: sha, published: true, total: 1, remaining: '8' };
  let reads = 0;
  vi.stubGlobal('fetch', vi.fn((url: URL) => {
    const path = decodeURIComponent(url.pathname.replace(`/repos/${owner}/${repo}`, ''));
    const routes: Record<string, unknown> = {
      '': { ...repository, private: false, default_branch: 'main' },
      '/branches/main': { name: 'main', protected: true, commit: { sha: base } },
      '/api/components/show': { component: { key: project, organization, visibility: 'public', qualifier: 'TRK' } },
      '/api/project_analyses/search': { analyses: [{ key: 'main', revision: base }] },
      '/api/qualitygates/project_status': { projectStatus: { status: 'OK' } },
      '/api/qualityprofiles/search': { profiles: [{ key: data.profile, language: 'ts', name: 'Sonar way core' }] },
      '/api/rules/show': { rule: { key: rule, status: 'READY', type: 'CODE_SMELL', severity: 'MINOR', requiredEntitlements: [] },
        actives: [{ qProfile: profile, severity: data.severity }] },
      '/pulls': data.published ? [pr] : [], [`/pulls/${number}`]: pr,
      [`/git/matching-refs/heads/${branch}`]: [],
      [`/commits/${sha}/check-runs`]: { total_count: 3, check_runs: checks },
      '/actions/runs/27': { ...success, id: 27, event: 'pull_request', path: '.github/workflows/ci.yml',
        check_suite_id: 22, head_branch: branch, head_repository: repository, repository },
      '/api/ce/task': { task: { id: 'ce', componentKey: project, type: 'REPORT', status: 'SUCCESS', pullRequest: '2',
        revision: data.taskRevision, analysisId: 'fixed' } },
    };
    if (path === '/api/project_pull_requests/list') {
      reads++;
      routes[path] = { pullRequests: [reads > 1 && data.drift ? { ...scan, analysisDate: 'changed' } : scan] };
    }
    if (path === '/api/issues/search') {
      expect(url.searchParams.get('pullRequest')).toBe(String(number));
      expect(url.searchParams.get('componentKeys')).toBe(project);
      if (!repaired) expect(url.searchParams.get('rules')).toBe(rule);
      routes[path] = { paging: { pageIndex: 1, pageSize: 100, total: data.total },
        issues: Array.from({ length: data.issueCount }, () => data.issue) };
    }
    if (!(path in routes)) throw new Error(`unexpected route: ${path}`);
    const headers = new Headers();
    if (path === `/pulls/${number}` && data.remaining) headers.set('x-ratelimit-remaining', data.remaining);
    return Promise.resolve(Response.json(routes[path], { headers }));
  }));
  return data;
}
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it('checks the real SDK path without converting a diagnostic finding into green evidence', async () => {
  const f = install();
  f.published = false;
  expect(await run('preflight')).toBe('awaiting_seed_approval');
  f.published = true;
  expect(await runOnce(['demo', 'discover', ...head], emit, reserve)).toBe('found');
  expect(emit).toHaveBeenCalledWith('demo_discovery', { pr: 2, branch, sha: seed, count: 1, gate: 'ERROR' });
  expect(await run('prepare', ...head, 'finding')).toBe('prepared');
  expect(prepareDemo).toHaveBeenCalledWith({ pr: 2, sha: seed, issue: 'finding' });
  expect(await run('repair', ...head, 'finding')).toBe('approval_required');
  expect(repairDemo).toHaveBeenCalledOnce();
  expect(verifyDemoCommit).not.toHaveBeenCalled();
}, 30000);

it('scouts only the open demo issue for the exact selected seed', async () => {
  const input = { pr: 5, sha: corrected, issue: 'finding' };
  for (const oldBranch of ['demo/phase3-s7773', 'demo/phase8-s7773']) {
    install(false, oldBranch, 5, corrected);
    await expect(scoutDemo(input)).rejects.toThrow();
  }
  const f = install(false, 'demo/phase8-s7773-v2', 5, corrected);
  expect(await scoutDemo(input)).toEqual({ key: 'finding', rule, path: source, line: 10, severity: 'MINOR' });
  f.issue.key = 'other';
  expect(await scoutDemo(input)).toBeUndefined();
});

it('isolates the recovery draft from accepted branches and rejects closed, missing and stale results', async () => {
  install(false, 'demo/phase4-s7773', 5);
  await expect(recoverySeed(5, seed, emit)).rejects.toThrow();
  const f = install(false, 'demo/phase8-recovery-s7773', 5);
  expect(await recoverySeed(5, seed, emit)).toBe('finding');
  expect(await recoveryDraft(recoveryBranch, 5)).toBe(seed);
  f.pr.state = 'closed';
  await expect(recoveryDraft(recoveryBranch, 5)).rejects.toThrow();
  f.published = false;
  await expect(recoveryDraft(recoveryBranch, 5)).rejects.toThrow();
  const repaired = install(true, recoveryBranch, 5);
  const input = { pr: 5, sha: seed, issue: 'finding' };
  expect(await observe(input, candidate, emit, recoveryBranch)).toBe('awaiting_ce_task');
  repaired.pr.head.sha = seed;
  await expect(observe(input, candidate, emit, recoveryBranch)).rejects.toThrow();
});

it('rejects seed drift and prevents reuse of the supervised seed for recovery before any read', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  await expect(scoutDemo({ pr: 5, sha: seed, issue: 'finding' })).rejects.toThrow('unexpected supervised seed');
  await expect(recoverySeed(6, corrected, emit)).rejects.toThrow('separate recovery seed');
  expect(fetch).not.toHaveBeenCalled();
});

it.each([[2, seed], [3, seed], [4, corrected], [5, 'e1e423725a50f33e903fb2df3fdb42ab83a033e7'],
  [5, 'd7753f7ceeb7484c2bca38e449be7bd7e0e1c2f0'],
  [5, 'fe6f65a66e6f9c6c083f03d13ed62eaa8ae6c29b']] as const)('refuses historical draft or seed reuse %s', async (pr, sha) => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  await expect(scoutDemo({ pr, sha, issue: 'finding' })).rejects.toThrow('fresh diagnostic');
  await expect(recoverySeed(pr, sha, emit)).rejects.toThrow('fresh diagnostic');
  expect(fetch).not.toHaveBeenCalled();
});

it('stops at no work or changed identity without invoking a worker', async () => {
  const f = install();
  f.issueCount = f.total = 0;
  expect(await run('discover', ...head)).toBe('no_work');
  await expect(run('repair', ...head, 'finding')).rejects.toThrow('finding changed');
  await expect(run('discover', '2', base)).rejects.toThrow('differ');
  expect(repairDemo).not.toHaveBeenCalled();
});

it.each([{ rule: 'typescript:S1854' }, { status: 'CLOSED' }, { project: target.project }, { severity: 'MAJOR' },
  { severity: 'INFO' }, { line: 9 }, { component: `${project}:../index.ts` }, { type: 'BUG' }])(
  'rejects an out-of-scope issue %#', async change => {
    Object.assign(install().issue, change);
    await expect(run('repair', ...head, 'finding')).rejects.toThrow();
    expect(repairDemo).not.toHaveBeenCalled();
  });

it.each([{ profile: 'other' }, { severity: 'MAJOR' }, { issueCount: 2 }, { total: 2 }, { drift: true }])(
  'rejects profile drift and incomplete results %#', async patch => {
    Object.assign(install(), patch);
    await expect(run('prepare', ...head, 'finding')).rejects.toThrow();
    expect(prepareDemo).not.toHaveBeenCalled();
  });

it.each(['7', '0', '', '8e2', '-1', '9.5'])('requires a valid post-worker GitHub read budget before reservation: %j', async remaining => {
  install().remaining = remaining;
  await expect(run('repair', ...head, 'finding')).rejects.toThrow('GitHub read quota');
  expect(reserve).not.toHaveBeenCalled();
  expect(repairDemo).not.toHaveBeenCalled();
});

it('records only sanitized quota information from a failed Octokit read through Omega', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response('private-test', { status: 403, headers: {
    'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000', 'set-cookie': 'private-test',
  } }));
  vi.stubGlobal('fetch', fetch);
  await expect(runOnce(['demo', 'repair', ...head, 'finding'], emit, reserve)).rejects.toThrow('blocked');
  expect(emit).toHaveBeenCalledWith('rejected', { reason: 'github_read_quota', resetUtc: new Date(1800000000000).toISOString() });
  expect(JSON.stringify(emit.mock.calls)).not.toContain('private-test');
  expect(fetch).toHaveBeenCalledOnce();
  expect(reserve).not.toHaveBeenCalled();
  expect(repairDemo).not.toHaveBeenCalled();
}, 30000);

it('refuses changed evidence after a local repair', async () => {
  const f = install();
  vi.mocked(repairDemo).mockImplementationOnce(() => {
    f.issue.key = 'different';
    return Promise.resolve();
  });
  await expect(run('repair', ...head, 'finding')).rejects.toThrow('during repair');
  expect(emit).not.toHaveBeenCalledWith('draft_plan', expect.anything());
});

function failedProbe(runId: string, taskId: string) {
  return ['started', 'demo_baseline', 'demo_discovery', 'selected', 'tirion', 'worker_failure', 'rejected', 'blocked']
    .map(step => JSON.stringify({ step, runId, taskId, status: 'failed', reason: 'access_denied' })).join('\n');
}

const prior = '7d79a7ed-3133-4110-820e-701834d24d66';
it('binds a retry to the selected task and a separate exclusive reservation', async () => {
  install();
  const { id } = location({ pr: 2, sha: seed, issue: 'finding' });
  evidence.stat.mockReturnValue({ isFile: () => true, nlink: 1, size: 100 });
  evidence.read.mockReturnValueOnce(prior).mockReturnValueOnce(failedProbe(prior, id));
  vi.mocked(repairDemo).mockImplementationOnce((_seed, _emit, claim) => {
    claim(id);
    return Promise.resolve();
  });
  expect(await run('retry', ...head, 'finding', prior)).toBe('approval_required');
  expect(evidence.read).toHaveBeenNthCalledWith(1, expect.stringContaining(`${id}.attempt`), 'utf8');
  expect(evidence.read).toHaveBeenNthCalledWith(2, expect.stringContaining(`${prior}.jsonl`), 'utf8');
  expect(reserve).toHaveBeenCalledExactlyOnceWith(`${id}.retry`);
  expect(emit).toHaveBeenCalledWith('retry', { prior, taskId: id });
});

it.each([{ file: false, nlink: 1, size: 1 }, { file: true, nlink: 2, size: 1 }, { file: true, nlink: 1, size: 16385 }])(
  'rejects redirected or oversized retry evidence before reading it %#', async stat => {
    install();
    evidence.stat.mockReturnValueOnce({ ...stat, isFile: () => stat.file });
    await expect(run('retry', ...head, 'finding', prior)).rejects.toThrow('invalid retry evidence');
    expect(evidence.read).not.toHaveBeenCalled();
    expect(repairDemo).not.toHaveBeenCalled();
  });

const second = '7d79a7ed-3133-4110-820e-701834d24d67';
function recoveryEvidence(link = prior) {
  const { id } = location({ pr: 2, sha: seed, issue: 'finding' });
  const history = failedProbe(second, id).replaceAll('access_denied', 'worker_exit').split('\n');
  history.splice(4, 0, JSON.stringify({ runId: second, step: 'retry', prior: link, taskId: id }));
  evidence.stat.mockReturnValue({ isFile: () => true, nlink: 1, size: 2048 });
  evidence.read.mockReturnValueOnce(prior).mockReturnValueOnce(failedProbe(prior, id))
    .mockReturnValueOnce(second).mockReturnValueOnce(history.join('\n'));
  return id;
}

it('requires both failed probes and refuses to replay the final reservation', async () => {
  install();
  const id = recoveryEvidence();
  const claimOnly: typeof repairDemo = (_seed, _emit, claim) => {
    claim(id);
    return Promise.resolve();
  };
  vi.mocked(repairDemo).mockImplementationOnce(claimOnly).mockImplementationOnce(claimOnly);
  const recover = () => run('recover', ...head, 'finding', second);
  expect(await recover()).toBe('approval_required');
  expect(reserve).toHaveBeenCalledExactlyOnceWith(`${id}.recover`);
  expect(evidence.read).toHaveBeenNthCalledWith(3, expect.stringContaining(`${id}.retry.attempt`), 'utf8');
  expect(emit).toHaveBeenCalledWith('recover', { prior: second, taskId: id });
  recoveryEvidence();
  reserve.mockImplementationOnce(() => { throw new Error('already reserved'); });
  await expect(recover()).rejects.toThrow('already reserved');
  expect(emit.mock.calls.filter(([step]) => step === 'draft_plan')).toHaveLength(1);
});

it('rejects a broken chain and a forged attempt path before reserving another request', async () => {
  install();
  recoveryEvidence('unrelated');
  await expect(run('recover', ...head, 'finding', second)).rejects.toThrow();
  evidence.read.mockReturnValueOnce('../outside');
  await expect(run('recover', ...head, 'finding', second)).rejects.toThrow();
  expect(evidence.read).toHaveBeenCalledTimes(5);
  expect(repairDemo).not.toHaveBeenCalled();
  expect(reserve).not.toHaveBeenCalled();
});

it('rejects a retry for another run, another task, an incomplete log or a completed probe', () => {
  const log = failedProbe('run', 'task');
  expect(() => checkFailedProbe('task', 'run', 'run', log)).not.toThrow();
  expect(() => checkFailedProbe('task', 'run', 'different', log)).toThrow('wrong attempt');
  expect(() => checkFailedProbe('other', 'run', 'run', log)).toThrow();
  expect(() => checkFailedProbe('task', 'run', 'run', log.replaceAll('failed', 'succeeded'))).toThrow();
  expect(() => checkFailedProbe('task', 'run', 'run', log.split('\n')[0]!)).toThrow();
});

it('keeps matching public candidate observations pending until CE evidence is supplied', async () => {
  const f = install(true);
  f.scan.analysisDate = '2026-12-18T06:01:00+0000';
  expect(await run('observe', ...head, 'finding', candidate)).toBe('awaiting_ce_task');
  expect(emit).toHaveBeenCalledWith('candidate_checks', expect.objectContaining({ sha: candidate, foundation: 1, gate: 2 }));
  expect(emit).toHaveBeenCalledWith('candidate_resolution', { sha: candidate, issue: 'finding', resolution: 'FIXED' });
  expect(emit).not.toHaveBeenCalledWith('verified_draft', expect.anything());
  expect(reserve).not.toHaveBeenCalled();
  expect(repairDemo).not.toHaveBeenCalled();
});

it.each(['stale', 'badDate', 'drift', 'missing', 'red', 'wrongHead', 'skipped'])('blocks partial candidate observation for %s', async reason => {
  const f = install(true);
  if (reason === 'stale') f.scan.analysisDate = '2026-12-18T05:00:00Z';
  if (reason === 'badDate') f.scan.analysisDate = 'private-test';
  if (reason === 'drift') f.drift = true;
  if (reason === 'missing') f.issueCount = f.total = 0;
  if (reason === 'red') f.scan.status.qualityGateStatus = 'ERROR';
  if (reason === 'wrongHead') f.pr.head.sha = seed;
  if (reason === 'skipped') f.checks[0]!.conclusion = 'skipped';
  await expect(run('observe', ...head, 'finding', candidate)).rejects.toThrow();
  expect(emit).not.toHaveBeenCalledWith('candidate_resolution', expect.anything());
  expect(emit).not.toHaveBeenCalledWith('verified_draft', expect.anything());
  expect(JSON.stringify(emit.mock.calls)).not.toContain('private-test');
});

it('only accepts evidence for the second commit on the same demo draft', async () => {
  const verify = () => run('verify', ...head, 'finding', candidate, 'ce');
  expect(install(true).pr.commits).toBe(2);
  expect(await verify()).toBe('verified_draft');
  for (const change of ['head', 'task', 'gate', 'count', 'check', 'resolution', 'absent']) {
    const f = install(true);
    if (change === 'head') f.pr.head.sha = seed;
    if (change === 'task') f.taskRevision = seed;
    if (change === 'gate') f.scan.status.qualityGateStatus = 'ERROR';
    if (change === 'count') f.pr.commits = 1;
    if (change === 'check') f.checks[1]!.conclusion = 'skipped';
    if (change === 'resolution') f.issue.resolution = 'WONTFIX';
    if (change === 'absent') f.issueCount = f.total = 0;
    await expect(verify()).rejects.toThrow();
  }
});
