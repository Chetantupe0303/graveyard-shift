import { Octokit } from '@octokit/rest';
import { z } from 'zod';
import { boundedFetch, checkSonar, demo, revision, target, type Candidate, type Repository } from './sonar.js';

function scope({ owner, repo, base }: Repository) {
  const fullName = `${owner}/${repo}`;
  return { repository: { owner, repo }, base, fullName, sameRepo: z.object({ full_name: z.literal(fullName) }) };
}
const client = new Octokit({ request: { fetch: boundedFetch }, log: {
  debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined,
} }).rest;
const success = z.object({ id: z.int().positive(), status: z.literal('completed'), conclusion: z.literal('success') });

export async function verifyBase(repo: Repository = target) {
  const { sameRepo, repository, base } = scope(repo);
  sameRepo.extend({ private: z.literal(false), default_branch: z.literal('main') })
    .parse((await client.repos.get(repository)).data);
  z.object({ name: z.literal('main'), protected: z.literal(true), commit: z.object({ sha: z.literal(base) }) })
    .parse((await client.repos.getBranch({ ...repository, branch: 'main' })).data);
}

// Include closed drafts: a retry must not open another PR on the same repair branch.
async function matching(branch: string, repo: Repository) {
  const { repository } = scope(repo);
  return (await client.pulls.list({ ...repository, state: 'all', head: `${repo.owner}:${branch}`, per_page: 2 })).data;
}
export async function drafts(branch: string, repo: Repository = target) {
  return z.array(z.object({ number: z.int().positive() })).max(1).parse(await matching(branch, repo));
}

// One complete list read per recovery observation, including closed matches. Local Git
// separately checks main, the published branch and refs/pull/<number>/head.
export async function recoveryDraft(branch: string, pr: number) {
  const { sameRepo, base } = scope(demo);
  const [pull] = z.tuple([z.object({ number: z.literal(pr), state: z.literal('open'), draft: z.literal(true),
    base: z.object({ ref: z.literal('main'), sha: z.literal(base), repo: sameRepo }),
    head: z.object({ ref: z.literal(branch), sha: revision, repo: sameRepo }),
  })]).parse(await matching(branch, demo));
  return pull.head.sha;
}

export async function requireUnpublished(branch: string, repo: Repository = target) {
  const { repository } = scope(repo);
  z.tuple([]).parse(await drafts(branch, repo));
  z.tuple([]).parse((await client.git.listMatchingRefs({ ...repository, ref: `heads/${branch}` })).data);
}

export async function current({ pr, branch, sha }: Pick<Candidate, 'pr' | 'branch' | 'sha'>, repo: Repository, commits: 1 | 2) {
  const { repository, sameRepo, base } = scope(repo);
  await verifyBase(repo);
  z.tuple([z.object({ number: z.literal(pr) })]).parse(await drafts(branch, repo));
  const draft = await client.pulls.get({ ...repository, pull_number: pr });
  z.object({ number: z.literal(pr), state: z.literal('open'), draft: z.literal(true), commits: z.literal(commits),
    base: z.object({ ref: z.literal('main'), sha: z.literal(base), repo: sameRepo }),
    head: z.object({ ref: z.literal(branch), sha: z.literal(sha), repo: sameRepo }),
  }).parse(draft.data);
  return { remaining: draft.headers['x-ratelimit-remaining'], reset: draft.headers['x-ratelimit-reset'] };
}

export async function checks({ sha, pr, branch }: Pick<Candidate, 'sha' | 'pr' | 'branch'>, repo: Repository) {
  const { repository, sameRepo, fullName } = scope(repo);
  const { data } = await client.checks.listForRef({ ...repository, ref: sha, filter: 'all', per_page: 100 });
  const rows = z.object({ total_count: z.int().max(100),
    check_runs: z.array(z.object({ name: z.string() }).passthrough()) }).parse(data);
  if (rows.check_runs.length !== rows.total_count) throw new Error('incomplete checks');
  function one(name: string, app: number) {
    return z.tuple([success.extend({ head_sha: z.literal(sha), app: z.object({ id: z.literal(app) }),
      check_suite: z.object({ id: z.int().positive() }), details_url: z.string(),
      started_at: z.iso.datetime(), completed_at: z.iso.datetime(),
    })]).parse(rows.check_runs.filter(row => row.name === name))[0];
  }
  const foundation = one('Foundation checks', 15368);
  const gate = one('SonarQube quality gate', 15368);
  const sonar = one('SonarCloud Code Analysis', 12526);
  const dashboard = `https://sonarcloud.io/dashboard?id=${repo.project}&pullRequest=${pr}`;
  if (sonar.details_url !== dashboard) throw new Error('wrong analysis');
  const runId = z.coerce.number().int().positive().parse(/\/actions\/runs\/(\d+)\/job\//.exec(gate.details_url)?.[1]);
  const url = `https://github.com/${fullName}/actions/runs/${runId}`;
  for (const job of [foundation, gate]) {
    if (job.details_url !== `${url}/job/${job.id}` || job.check_suite.id !== gate.check_suite.id) {
      throw new Error('unrelated workflow');
    }
  }
  success.extend({ id: z.literal(runId), event: z.literal('pull_request'), path: z.literal('.github/workflows/ci.yml'),
    check_suite_id: z.literal(gate.check_suite.id), head_sha: z.literal(sha), head_branch: z.literal(branch),
    head_repository: sameRepo, repository: sameRepo,
  }).parse((await client.actions.getWorkflowRun({ ...repository, run_id: runId })).data);
  return { url, dashboard, foundation: foundation.id, gate: gate.id, sonar: sonar.id,
    started: gate.started_at, finished: gate.completed_at };
}

export async function verifyDraft(candidate: Candidate, repo: Repository = target) {
  if (revision.parse(candidate.sha) === repo.base) throw new Error('not a candidate');
  const commits = repo === demo ? 2 : 1;
  await current(candidate, repo, commits);
  const jobs = await checks(candidate, repo);
  const analysis = await checkSonar(candidate, repo);
  const time = Date.parse(analysis.date);
  if (!(Date.parse(jobs.started) <= time && time <= Date.parse(jobs.finished))) throw new Error('stale analysis');
  await current(candidate, repo, commits);
  return { ...jobs, ...analysis };
}
