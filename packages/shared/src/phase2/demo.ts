import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { location, prepareDemo, repairDemo, verifyDemoCommit, type Seed } from './demo-local.js';
import { checks, current, requireUnpublished, verifyBase, verifyDraft } from './github.js';
import { demo, GitHubQuotaError, identifier, pullAnalysis, read, requireGate, requireResolution, revision, source } from './sonar.js';
import type { Event } from './worker.js';

const { project, organization, branch, rule, profile } = demo;
const prNumber = z.string().regex(/^[1-9]\d{0,8}$/).transform(Number);
const argsSchema = z.union([
  z.tuple([z.literal('preflight')]),
  z.tuple([z.literal('discover'), prNumber, revision]),
  z.tuple([z.enum(['prepare', 'repair']), prNumber, revision, identifier]),
  z.tuple([z.literal('observe'), prNumber, revision, identifier, revision]),
  z.tuple([z.literal('verify'), prNumber, revision, identifier, revision, identifier]),
  z.tuple([z.enum(['retry', 'recover']), prNumber, revision, identifier, z.uuidv4()]),
]);

function evidence(name: string) {
  const file = join('runs', name);
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16384) throw new Error('invalid retry evidence');
  return readFileSync(file, 'utf8');
}

export function checkFailedProbe(id: string, runId: string, attempt: string, log: string, first?: string) {
  if (attempt !== runId || first === runId) throw new Error('wrong attempt');
  const event = z.object({ runId: z.literal(runId), step: z.string() });
  const events = log.trimEnd().split('\n').map((line): unknown => JSON.parse(line));
  if (first !== undefined) {
    event.extend({ step: z.literal('retry'), taskId: z.literal(id), prior: z.literal(first) }).parse(events.splice(4, 1)[0]);
  }
  z.tuple([
    event.extend({ step: z.literal('started') }), event.extend({ step: z.literal('demo_baseline') }),
    event.extend({ step: z.literal('demo_discovery') }), event.extend({ step: z.literal('selected'), taskId: z.literal(id) }),
    event.extend({ step: z.literal('tirion'), status: z.literal('failed') }),
    event.extend({ step: z.literal('worker_failure'), reason: z.literal(first === undefined ? 'access_denied' : 'worker_exit') }),
    event.extend({ step: z.literal('rejected') }), event.extend({ step: z.literal('blocked') }),
  ]).parse(events);
}

function requireFailedAttempts(id: string, action: 'retry' | 'recover', prior: string) {
  const first = z.uuidv4().parse(evidence(`${id}.attempt`));
  checkFailedProbe(id, action === 'retry' ? prior : first, first, evidence(`${first}.jsonl`));
  if (action === 'recover') {
    checkFailedProbe(id, prior, evidence(`${id}.retry.attempt`), evidence(`${prior}.jsonl`), first);
  }
}

async function baseline(emit: Event) {
  await verifyBase(demo);
  z.object({ component: z.object({ key: z.literal(project), organization: z.literal(organization),
    visibility: z.literal('public'), qualifier: z.literal('TRK') }) })
    .parse(await read('components/show', { component: project, branch: 'main' }));
  const { analyses: [main] } = z.object({ analyses: z.tuple([z.object({ key: identifier, revision: z.literal(demo.base) })]) })
    .parse(await read('project_analyses/search', { project, branch: 'main', ps: '1' }));
  await requireGate(main.key);
  z.object({ profiles: z.tuple([z.object({ key: z.literal(profile), language: z.literal('ts'),
    name: z.literal('Sonar way core') })]) }).parse(await read('qualityprofiles/search', { organization, project, language: 'ts' }));
  const metadata = z.object({ rule: z.object({ key: z.literal(rule), status: z.literal('READY'),
    type: z.literal('CODE_SMELL'), severity: z.literal('MINOR'), requiredEntitlements: z.tuple([]) }),
  actives: z.array(z.object({ qProfile: z.string(), severity: z.string() })) })
    .parse(await read('rules/show', { organization, key: rule, actives: 'true' }));
  z.tuple([z.object({ severity: z.literal('MINOR') })]).parse(metadata.actives.filter(item => item.qProfile === profile));
  emit('demo_baseline', { project, base: demo.base, analysisId: main.key, gate: 'OK', profile, rule, severity: 'MINOR' });
}

// Historical bindings remain readable for checkpoint inspection. Fresh admissions
// use separate, fixed branches; neither a request nor a worker can specify a ref.
export const supervisedBranch = 'demo/phase8-s7773-v2';
export const supervisedSeed = 'e654fdf2f80f4d9ffd2faa789300d57229980f64';
export const recoveryBranch = 'demo/phase8-recovery-s7773';
export const supervisedRef = (pr: number) => pr === 2 ? 'demo/phase3-s7773' : supervisedBranch;
export const recoveryRef = (pr: number) => pr === 3 ? 'demo/phase4-s7773' : recoveryBranch;
const priorSeeds = new Set([
  '1262e69cd1d91eb08bed37e933631ddc290c3cf0',
  'fe6f65a66e6f9c6c083f03d13ed62eaa8ae6c29b',
  'd7753f7ceeb7484c2bca38e449be7bd7e0e1c2f0',
  'e1e423725a50f33e903fb2df3fdb42ab83a033e7', // Excluded draft #4.
]);
function requireFreshDraft(pr: number, sha: string) {
  if (!Number.isSafeInteger(pr) || pr <= 4 || sha === demo.base || priorSeeds.has(sha)) throw new Error('fresh diagnostic draft required');
}
async function findSeed(pr: number, sha: string, emit: Event, beforeWorker = false,
  expectedBranch: typeof branch | typeof supervisedBranch | typeof recoveryBranch = branch) {
  const head = { pr, sha, branch: expectedBranch };
  await current(head, demo, 1);
  // The intentionally diagnostic PR may be red. This does not authorize publication or pass a candidate gate.
  const scan = await pullAnalysis(head, demo, true);
  const result = await read('issues/search', { organization, componentKeys: project, pullRequest: String(pr),
    rules: rule, resolved: 'false', p: '1', ps: '100' });
  const page = z.object({ paging: z.object({ pageIndex: z.literal(1), pageSize: z.literal(100), total: z.int() }),
    issues: z.array(z.object({ key: identifier, project: z.literal(project), rule: z.literal(rule),
      component: z.literal(`${project}:${source}`), status: z.literal('OPEN'), line: z.literal(10),
      severity: z.literal('MINOR'), type: z.literal('CODE_SMELL') })).max(1) }).parse(result);
  if (page.paging.total !== page.issues.length) throw new Error('incomplete result');
  const latest = await pullAnalysis(head, demo, true);
  if (latest.date !== scan.date || latest.gate !== scan.gate) throw new Error('analysis drift');
  const quota = await current(head, demo, 1);
  // Post-repair discovery must run current() twice: repo, base, drafts and PR each time.
  // This is a minimum, not a reservation; other clients can still consume the shared quota.
  if (beforeWorker && page.issues.length && (!quota.remaining || Number(quota.remaining) < 8)) {
    throw new GitHubQuotaError(quota.reset);
  }
  emit('demo_discovery', { ...head, gate: scan.gate, count: page.issues.length });
  return page.issues[0]?.key;
}

// Read-only admission used by the supervised Scout. Never trusts a caller-provided issue alone.
export async function scoutDemo(seed: Seed) {
  requireFreshDraft(seed.pr, seed.sha);
  if (seed.sha !== supervisedSeed) throw new Error('unexpected supervised seed');
  const quiet: Event = () => undefined;
  await baseline(quiet);
  if (await findSeed(seed.pr, seed.sha, quiet, true, supervisedBranch) !== seed.issue) return undefined;
  return { key: seed.issue, rule, path: source, line: 10, severity: 'MINOR' } as const;
}

export async function recoverySeed(pr: number, sha: string, emit: Event) {
  requireFreshDraft(pr, sha);
  if (sha === supervisedSeed) throw new Error('separate recovery seed required');
  await baseline(emit);
  return identifier.parse(await findSeed(pr, sha, emit, true, recoveryBranch));
}

// Partial evidence only: a public PR observation can never substitute for the CE task.
export async function observe(seed: Seed, sha: string, emit: Event,
  expectedBranch: typeof branch | typeof recoveryBranch = branch) {
  const head = { pr: seed.pr, branch: expectedBranch, sha, issue: seed.issue };
  await current(head, demo, 2);
  emit('draft_head', head);
  const scan = await pullAnalysis(head, demo, true);
  const date = z.iso.datetime({ offset: true, local: false }).parse(scan.date.replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
  emit('candidate_scan', { sha, date, gate: scan.gate });
  const jobs = await checks(head, demo);
  emit('candidate_checks', { sha, ...jobs });
  if (scan.gate !== 'OK' || !(Date.parse(jobs.started) <= Date.parse(date) && Date.parse(date) <= Date.parse(jobs.finished))) {
    throw new Error('stale or failed candidate scan');
  }
  await requireResolution(head, demo);
  if ((await pullAnalysis(head, demo)).date !== scan.date) throw new Error('analysis drift');
  await current(head, demo, 2);
  emit('candidate_resolution', { sha, issue: seed.issue, resolution: 'FIXED' });
  return 'awaiting_ce_task';
}

export async function executeDemo(args: string[], emit: Event, reserve: (id: string) => void) {
  const command = argsSchema.parse(args);
  await baseline(emit);
  if (command[0] === 'preflight') {
    await requireUnpublished(branch, demo);
    return 'awaiting_seed_approval';
  }
  const [, pr, sha] = command;
  if (sha === demo.base) throw new Error('seed must differ from main');
  if (command[0] === 'verify' || command[0] === 'observe') {
    const seed: Seed = { pr, sha, issue: command[3] };
    const candidate = { pr, branch, issue: seed.issue, sha: command[4] };
    const digest = verifyDemoCommit(seed, candidate.sha);
    emit('candidate', { ...candidate, seed: sha, digest, taskId: location(seed).id });
    if (command[0] === 'observe') return observe(seed, candidate.sha, emit);
    emit('verified_draft', { ...await verifyDraft({ ...candidate, task: command[5] }, demo), task: command[5] });
    return 'verified_draft';
  }
  const issue = await findSeed(pr, sha, emit, command[0] !== 'discover' && command[0] !== 'prepare');
  if (!issue && command[0] === 'discover') return 'no_work';
  if (!issue || (command[0] !== 'discover' && issue !== command[3])) throw new Error('finding changed');
  const seed = { pr, sha, issue };
  const { id, local } = location(seed);
  emit('selected', { taskId: id, local, issue, rule, path: source, line: 10 });
  if (command[0] === 'discover') return 'found';
  if (command[0] === 'prepare') {
    prepareDemo(seed);
    return 'prepared';
  }
  if (command[0] === 'retry' || command[0] === 'recover') {
    const [action, , , , prior] = command;
    requireFailedAttempts(id, action, prior);
    emit(action, { prior, taskId: id });
    await repairDemo(seed, emit, () => reserve(`${id}.${action}`));
  } else {
    await repairDemo(seed, emit, reserve);
  }
  if (await findSeed(pr, sha, emit) !== issue) throw new Error('finding changed during repair');
  emit('draft_plan', { taskId: id, issue, rule, path: source, branch, pr, seed: sha, risk: 'low',
    rationale: 'Qualify isFinite on a numeric intermediate. Preserve safe-integer and overflow checks.',
    checks: 'Restricted diff and demo tests passed. Candidate CI and Sonar pending; keep draft blocked.' });
  return 'approval_required';
}
