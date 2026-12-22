import { afterEach, expect, it, vi } from 'vitest';
import { coordinatorWorkspace, execute, runOnce } from '../../packages/shared/src/phase2/flow.js';
import { identity, prepare, repair, verifyCommit } from '../../packages/shared/src/phase2/local.js';
import { source, target, type Finding } from '../../packages/shared/src/phase2/sonar.js';

vi.mock(import('../../packages/shared/src/phase2/local.js'), async original => ({
  ...await original(),
  prepare: vi.fn(), repair: vi.fn(), verifyCommit: vi.fn(() => 'digest'),
}));
const finding: Finding = { key: 'issue', path: source, line: 1, rule: 'typescript:S1854' };
const { branch, taskId } = identity(finding);
const { owner, repo, project, organization, base } = target;
const repository = { full_name: `${owner}/${repo}` };
const sha = 'a'.repeat(40);
const args = ['verify', finding.key, sha, '2', 'task'];
const issue = { ...finding, project, component: `${project}:${source}`, severity: 'MINOR', status: 'OPEN', type: 'CODE_SMELL' };
const date = '2026-12-17T16:40:00Z';
const workflow = `https://github.com/${owner}/${repo}/actions/runs/42`;
const dashboard = `https://sonarcloud.io/dashboard?id=${project}&pullRequest=2`;
const success = { status: 'completed', conclusion: 'success' };
const emit = vi.fn();
const reserve = vi.fn();
function fixture() {
  const checks = ['Foundation checks', 'SonarQube quality gate', 'SonarCloud Code Analysis'].map((name, i) => ({
    name, id: 10 + i, ...success, head_sha: sha, app: { id: i === 2 ? 12526 : 15368 }, check_suite: { id: 5 },
    started_at: '2026-12-17T16:39:00Z', completed_at: '2026-12-17T16:41:00Z',
    details_url: i === 2 ? dashboard : `${workflow}/job/${10 + i}`,
  }));
  const pr = { number: 2, state: 'open', draft: true, commits: 1,
    head: { sha, ref: branch, repo: repository }, base: { sha: base, ref: 'main', repo: repository } };
  const task = { id: 'task', componentKey: project, type: 'REPORT', status: 'SUCCESS', pullRequest: '2', revision: sha, analysisId: 'pr' };
  return { checks, pr, task, date, finalDate: date, finalHead: sha, count: 3, found: true, published: true,
    resolution: 'FIXED', branchExists: false, workflow: '.github/workflows/ci.yml' };
}
function install(change: Partial<ReturnType<typeof fixture>> = {}) {
  const f = Object.assign(fixture(), change);
  let reads = 0;
  let analyses = 0;
  const fetch = vi.fn((url: URL) => {
    const path = decodeURIComponent(url.pathname.replace(`/repos/${owner}/${repo}`, ''));
    const pull = url.searchParams.has('pullRequest');
    const data: Record<string, unknown> = {
      '': { ...repository, private: false, default_branch: 'main' },
      '/branches/main': { name: 'main', protected: true, commit: { sha: base } },
      '/api/components/show': { component: { key: project, organization, qualifier: 'TRK', visibility: 'public' } },
      '/api/project_branches/list': { branches: [{ name: 'main', isMain: true }] },
      '/api/project_analyses/search': { analyses: [{ key: 'baseline', revision: base }] },
      '/api/qualitygates/project_status': { projectStatus: { status: 'OK' } },
      '/api/issues/search': { paging: { pageIndex: 1, pageSize: 100, total: Number(f.found) },
        issues: f.found ? [pull ? { ...issue, status: 'RESOLVED', resolution: f.resolution } : issue] : [] },
      '/pulls': f.published ? [f.pr] : [],
      [`/git/matching-refs/heads/${branch}`]: f.branchExists ? [{}] : [],
      [`/commits/${sha}/check-runs`]: { total_count: f.count, check_runs: f.checks },
      '/actions/runs/42': { ...success, id: 42, event: 'pull_request', path: f.workflow, head_sha: sha,
        head_branch: branch, check_suite_id: 5, repository, head_repository: repository },
      '/api/ce/task': { task: f.task },
    };
    if (path === '/pulls/2') data[path] = reads++ ? { ...f.pr, head: { ...f.pr.head, sha: f.finalHead } } : f.pr;
    if (path === '/api/project_pull_requests/list') data[path] = { pullRequests: [{ key: '2', branch, base: 'main',
      commit: { sha }, analysisDate: analyses++ ? f.finalDate : f.date, status: { qualityGateStatus: 'OK' } }] };
    if (!(path in data)) throw new Error(`unexpected route ${path}`);
    return Promise.resolve(Response.json(data[path]));
  });
  vi.stubGlobal('fetch', fetch);
  return f;
}
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it('denies coordinator execution, seeding and disposal of unowned directories', async () => {
  const provider = coordinatorWorkspace();
  await expect(provider.createWorkspace({ files: { 'script.js': 'example' } })).rejects.toThrow('unsupported');
  const workspace = await provider.createWorkspace();
  try {
    await expect(provider.exec(workspace, { command: 'git' })).rejects.toThrow('denied');
    await expect(provider.destroyWorkspace({ ...workspace })).rejects.toThrow('unowned');
  } finally {
    await provider.destroyWorkspace(workspace);
  }
});

it('executes no-work through the installed Omega SDK and Octokit without invoking a repair', async () => {
  install({ found: false });
  expect(await runOnce(['discover'], emit, reserve)).toBe('no_work');
  await expect(execute(['repair', 'issue'], emit, reserve)).rejects.toThrow('no eligible issue');
  expect(repair).not.toHaveBeenCalled();
  expect(reserve).not.toHaveBeenCalled();
}, 30000);

it('keeps isolated preparation, a single repair attempt and approval separate', async () => {
  install({ published: false });
  expect(await execute(['discover'], emit, reserve)).toBe('found');
  expect(await execute(['prepare', 'issue'], emit, reserve)).toBe('prepared');
  expect(prepare).toHaveBeenCalledWith({ ...finding, severity: 'MINOR' });
  expect(await runOnce(['repair', 'issue'], emit, reserve)).toBe('approval_required');
  expect(reserve).toHaveBeenCalledWith(taskId);
  expect(emit).toHaveBeenCalledWith('draft_plan', expect.objectContaining({ branch, taskId, issue: 'issue' }));
  expect(repair).toHaveBeenCalledOnce();
  expect(verifyCommit).not.toHaveBeenCalled();
}, 30000);

it('blocks published branches, previous PRs, changed findings and regressions', async () => {
  const f = install();
  await expect(runOnce(['publish'], emit, reserve)).rejects.toThrow('blocked');
  expect(emit).toHaveBeenCalledWith('rejected', { reason: 'invalid_evidence' });
  await expect(execute(['repair', 'wrong'], emit, reserve)).rejects.toThrow('changed');
  await expect(execute(['repair', 'issue'], emit, reserve)).rejects.toThrow();
  f.published = false;
  f.branchExists = true;
  await expect(execute(['prepare', 'issue'], emit, reserve)).rejects.toThrow();
  expect(reserve).not.toHaveBeenCalled();
  f.branchExists = false;
  vi.mocked(repair).mockRejectedValueOnce(new Error('regression'));
  await expect(runOnce(['repair', 'issue'], emit, reserve)).rejects.toThrow('blocked');
  expect(verifyCommit).not.toHaveBeenCalled();
}, 30000);

it('binds both jobs, the App, CE task and fixed finding to a stable draft', async () => {
  install();
  expect(await execute(args, emit, reserve)).toBe('verified_draft');
  expect(emit).toHaveBeenCalledWith('verified_draft', expect.objectContaining({ url: workflow, dashboard, analysisId: 'pr' }));
});

it.each([
  { count: 4 }, { finalHead: base }, { finalDate: 'later' }, { resolution: 'WONTFIX' },
  { date: '2026-12-17T15:00:00Z', finalDate: '2026-12-17T15:00:00Z' }, { workflow: '.github/workflows/wrong.yml' },
  { task: { ...fixture().task, revision: base } },
  { task: { ...fixture().task, status: 'FAILED' } }, { task: { ...fixture().task, pullRequest: '9' } },
  { pr: { ...fixture().pr, draft: false } }, { pr: { ...fixture().pr, head: { sha, ref: branch, repo: { full_name: 'fork' } } } },
])('blocks ambiguous, stale or mismatched evidence %#', async changes => {
  install(changes);
  await expect(execute(args, emit, reserve)).rejects.toThrow();
  expect(emit).not.toHaveBeenCalledWith('verified_draft', expect.anything());
});

it.each([{ conclusion: 'skipped' }, { status: 'pending' }, { head_sha: base }, { app: { id: 1 } },
  { details_url: 'unrelated' }, { check_suite: { id: 4 } }])('blocks invalid CI job %#', async changes => {
  const f = install();
  Object.assign(f.checks[0]!, changes);
  await expect(execute(args, emit, reserve)).rejects.toThrow();
});

it('rejects wrong dashboards, duplicate checks, and using main as the candidate', async () => {
  const f = install();
  await expect(execute(['verify', 'issue', base, '2', 'task'], emit, reserve)).rejects.toThrow('candidate');
  f.checks[2]!.details_url = `${dashboard}0`;
  await expect(execute(args, emit, reserve)).rejects.toThrow('wrong analysis');
  f.checks.push(f.checks[0]!);
  f.count++;
  await expect(execute(args, emit, reserve)).rejects.toThrow();
});
