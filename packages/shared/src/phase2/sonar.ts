import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { z } from 'zod';

// One pinned public repository, not an arbitrary URL or a caller-supplied branch.
export const target = {
  owner: 'Chetantupe0303', repo: 'graveyard-shift', organization: 'chetantupe0303',
  project: 'Chetantupe0303_graveyard-shift', base: '84ab1985dc0027eb4093b7570fbb49863b00c1a1',
} as const;
export const demo = {
  owner: target.owner, organization: target.organization, repo: 'nightguard-demo',
  project: 'Chetantupe0303_nightguard-demo', base: '6a5c9dcac4f188cd5692337a8c8efd83dd784aff',
  branch: 'demo/s7773', rule: 'typescript:S7773', profile: 'AaKDPN71q-svyiwRMfen',
} as const;
export type Repository = typeof target | typeof demo;
export const identifier = z.string().regex(/^[\w-]{1,100}$/);
export const revision = z.string().regex(/^[0-9a-f]{40}$/);
export const source = 'packages/shared/src/index.ts';
const api = 'https://sonarcloud.io/api/';
const project = target.project;
const analysis = z.object({ key: identifier, revision: z.literal(target.base) });
const issue = z.object({
  key: identifier, project: z.literal(project), component: z.string(), rule: z.string(),
  status: z.string(), severity: z.string(), type: z.string(), line: z.int().positive().optional(),
});
const page = z.object({
  paging: z.object({ pageIndex: z.int(), pageSize: z.literal(100), total: z.int().min(0).max(1000) }),
  issues: z.array(issue).max(100),
});
export type Finding = { key: string; rule: 'typescript:S1854'; line: number; path: typeof source };

export class GitHubQuotaError extends Error {
  readonly resetUtc?: string;
  constructor(reset: string | null | undefined) {
    super('insufficient GitHub read quota');
    if (reset && /^\d{10}$/.test(reset)) this.resetUtc = new Date(Number(reset) * 1000).toISOString();
  }
}

// Carry cancellation through nested Octokit and Omega reads, without replacing
// the shorter per-request timeout or sharing a mutable signal across workers.
const readContext = new AsyncLocalStorage<AbortSignal>();
export function withReadSignal<T>(signal: AbortSignal, read: () => Promise<T>) {
  return readContext.run(signal, read);
}

// One observation can span several GitHub and Sonar reads. Recheck its
// authority at each dispatch without replacing the enclosing shift signal.
const readGuard = new AsyncLocalStorage<() => void>();
export function withReadGuard<T>(check: () => void, read: () => Promise<T>) {
  return readGuard.run(check, read);
}

// Fixed hosts, no credentials, no redirects. Bound the decoded body even for chunked responses.
export async function boundedFetch(url: string | URL | Request, init?: RequestInit): Promise<Response> {
  const href = new URL(url instanceof Request ? url.url : url);
  const path = href.origin + href.pathname;
  const github = [target, demo].some(({ owner, repo }) => {
    const root = `https://api.github.com/repos/${owner}/${repo}`;
    return path === root || path.startsWith(`${root}/`);
  });
  if ((!href.href.startsWith(api) && !github)
    || href.username || href.password || (init?.method ?? 'GET') !== 'GET' || url instanceof Request) {
    throw new Error('network policy');
  }
  // Never forward arbitrary headers, cookies or bodies, even from a configured client.
  const outer = readContext.getStore();
  outer?.throwIfAborted();
  readGuard.getStore()?.();
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch(href, { redirect: 'error', signal: outer ? AbortSignal.any([outer, timeout]) : timeout,
    headers: { 'user-agent': 'NightGuard-Phase2', accept: 'application/json' } });
  const headers = new Headers({ 'content-type': 'application/json' });
  if (github) {
    const remaining = response.headers.get('x-ratelimit-remaining');
    const reset = response.headers.get('x-ratelimit-reset');
    if (response.status === 429 || (response.status === 403 && remaining === '0')) {
      throw new GitHubQuotaError(reset);
    }
    if (remaining && /^(0|[1-9]\d{0,8})$/.test(remaining)) headers.set('x-ratelimit-remaining', remaining);
    if (reset && /^\d{10}$/.test(reset)) headers.set('x-ratelimit-reset', reset);
  }
  if (!response.ok || !response.body) throw new Error(`read failed: ${response.status}`);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    const bytes: unknown = chunk.value;
    if (!(bytes instanceof Uint8Array)) throw new Error('invalid chunk');
    size += bytes.byteLength;
    if (size > 2_000_000) {
      await reader.cancel();
      throw new Error('response limit');
    }
    chunks.push(bytes);
  }
  return new Response(Buffer.concat(chunks), { headers });
}

export async function read(route: string, params: Record<string, string>): Promise<unknown> {
  return (await boundedFetch(`${api}${route}?${new URLSearchParams(params).toString()}`)).json();
}

async function latest() {
  const result = await read('project_analyses/search', { project, branch: 'main', ps: '1' });
  return z.object({ analyses: z.tuple([analysis]) }).parse(result).analyses[0].key;
}

export async function requireGate(analysisId: string) {
  z.object({ projectStatus: z.object({ status: z.literal('OK') }) })
    .parse(await read('qualitygates/project_status', { analysisId }));
}

// Monitoring may report a failing gate; repair discovery still requires OK
// before reading any issues. Never turn an unknown gate into an observation.
async function scan(observe: boolean) {
  z.object({ component: z.object({ key: z.literal(project), organization: z.literal(target.organization),
    qualifier: z.literal('TRK'), visibility: z.literal('public') }) })
    .parse(await read('components/show', { component: project, branch: 'main' }));
  const branches = z.object({ branches: z.array(z.object({ name: z.string(), isMain: z.boolean() })) })
    .parse(await read('project_branches/list', { project })).branches.filter(b => b.isMain);
  if (branches.length !== 1 || branches[0]?.name !== 'main') throw new Error('wrong default branch');
  const analysisId = await latest();
  const gate = z.object({ projectStatus: z.object({ status: z.enum(['OK', 'ERROR']) }) })
    .parse(await read('qualitygates/project_status', { analysisId })).projectStatus.status;
  if (!observe && gate !== 'OK') throw new Error('failed baseline gate');
  const seen = new Set<string>();
  const fingerprints: string[] = [];
  const eligible: (Finding & { severity: 'MINOR' | 'INFO' })[] = [];
  let total: number | undefined;
  for (let p = 1; ; p++) {
    const { issues, paging } = page.parse(await read('issues/search', {
      componentKeys: project, organization: target.organization, branch: 'main', resolved: 'false', ps: '100', p: String(p),
    }));
    total ??= paging.total;
    if (paging.pageIndex !== p || paging.total !== total || issues.length !== Math.min(100, total - seen.size)) {
      throw new Error('inconsistent pagination');
    }
    for (const row of issues) {
      if (seen.has(row.key)) throw new Error('duplicate finding');
      seen.add(row.key);
      if (observe) fingerprints.push(createHash('sha256').update(JSON.stringify(row)).digest('hex'));
      if (row.component === `${project}:${source}` && row.status === 'OPEN' && row.type === 'CODE_SMELL'
        && row.rule === 'typescript:S1854' && (row.severity === 'MINOR' || row.severity === 'INFO') && row.line) {
        eligible.push({ path: source, key: row.key, rule: row.rule, line: row.line, severity: row.severity });
      }
    }
    if (seen.size === total) break;
  }
  if (await latest() !== analysisId) throw new Error('analysis changed');
  return { analysisId, total, eligible, gate, fingerprints };
}

export async function discover() {
  const { analysisId, total, eligible } = await scan(false);
  return { analysisId, total, eligible };
}

export async function observeFoundation() {
  const { analysisId, total, eligible, gate, fingerprints } = await scan(true);
  return { analysisId, total, gate, eligible: eligible.length,
    issuesDigest: createHash('sha256').update(fingerprints.sort((a, b) => a.localeCompare(b, 'en-US')).join('')).digest('hex') };
}

export type Candidate = { pr: number; sha: string; branch: string; task: string; issue: string };

export async function pullAnalysis(candidate: Pick<Candidate, 'pr' | 'branch' | 'sha'>, repo: Repository = target, diagnostic = false) {
  const project = repo.project;
  const { pullRequests } = z.object({ pullRequests: z.array(z.object({ key: z.string() }).passthrough()) })
    .parse(await read('project_pull_requests/list', { project }));
  const [pr] = z.tuple([z.object({ branch: z.literal(candidate.branch), base: z.literal('main'),
    commit: z.object({ sha: z.literal(candidate.sha) }), analysisDate: z.string().min(1),
    status: z.object({ qualityGateStatus: diagnostic ? z.enum(['OK', 'ERROR']) : z.literal('OK') }),
  })]).parse(pullRequests.filter(row => row.key === String(candidate.pr)));
  return { date: pr.analysisDate, gate: pr.status.qualityGateStatus };
}

export async function checkSonar(candidate: Candidate, repo: Repository = target) {
  const project = repo.project;
  const { date } = await pullAnalysis(candidate, repo);
  const pullRequest = String(candidate.pr);
  const { task } = z.object({ task: z.object({ id: z.literal(identifier.parse(candidate.task)),
    componentKey: z.literal(project), type: z.literal('REPORT'), status: z.literal('SUCCESS'),
    // Required proof, not an assumption that the public API supplies it. A PR can have
    // many successful tasks. A task ID and PR number alone cannot identify a head.
    pullRequest: z.literal(pullRequest), revision: z.literal(candidate.sha), analysisId: identifier,
  }) }).parse(await read('ce/task', { id: candidate.task }));
  await requireGate(task.analysisId);
  await requireResolution(candidate, repo);
  if ((await pullAnalysis(candidate, repo)).date !== date) throw new Error('PR analysis changed');
  return { analysisId: task.analysisId, date };
}

export async function requireResolution(candidate: Pick<Candidate, 'pr' | 'issue'>, repo: Repository) {
  const { project } = repo;
  // An empty PR search alone does NOT prove resolution.
  const result = await read('issues/search', { componentKeys: project, pullRequest: String(candidate.pr),
    issues: identifier.parse(candidate.issue), ps: '100', p: '1' });
  z.object({ paging: z.object({ total: z.literal(1) }), issues: z.tuple([issue.extend({
    key: z.literal(candidate.issue), project: z.literal(project), component: z.literal(`${project}:${source}`),
    rule: z.literal(repo === demo ? demo.rule : 'typescript:S1854'),
    status: z.enum(['RESOLVED', 'CLOSED']), resolution: z.literal('FIXED'),
  })]) }).parse(result);
}
