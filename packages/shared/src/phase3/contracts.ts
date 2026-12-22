import { z } from 'zod';
import { demo, identifier, revision, source, target } from '../phase2/sonar.js';
import { location } from '../phase2/demo-local.js';
import { supervisedRef } from '../phase2/demo.js';
import { identity } from '../phase2/local.js';

const pr = z.int().min(1).max(999999999);
export const request = z.discriminatedUnion('route', [
  z.strictObject({ route: z.literal('foundation'), issue: identifier }),
  z.strictObject({ route: z.literal('demo'), issue: identifier, pr, sha: revision.refine(sha => sha !== demo.base) }),
]);
export type Request = z.infer<typeof request>;
export const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const publication = z.strictObject({ sha: revision, pr, task: identifier, initializerDigest: digest.optional() });
export type Publication = z.infer<typeof publication>;
export const finding = z.strictObject({ key: identifier, path: z.literal(source), line: z.int().positive(),
  rule: z.enum(['typescript:S1854', demo.rule]), severity: z.enum(['MINOR', 'INFO']) });
export type Finding = z.infer<typeof finding>;
export const roles = ['scout', 'risk', 'tirion', 'verifier', 'delivery'] as const;
export type Role = typeof roles[number];

// Preserve Phase 2 identities and exclusive attempt markers across orchestration versions.
export function scope(input: Request) {
  if (input.route === 'demo') {
    const { id, local, cwd } = location(input);
    return { repo: demo, taskId: id, branch: supervisedRef(input.pr), local, cwd, parent: input.sha };
  }
  const { taskId, branch, cwd } = identity({ key: input.issue, path: source, rule: 'typescript:S1854', line: 1 });
  return { repo: target, taskId, branch, local: branch, cwd, parent: target.base };
}

export function admit(input: Request, data: unknown) {
  const item = finding.parse(data);
  if (item.key !== input.issue || (input.route === 'demo'
    ? item.rule !== demo.rule || item.severity !== 'MINOR' || item.line !== 10
    : item.rule !== 'typescript:S1854')) throw new Error('out of scope');
  return item;
}

const stages = ['DISCOVERED', 'TRIAGED', 'PLANNED', 'REPAIRING', 'REPAIRED', 'VERIFYING', 'VERIFIED',
  'PUBLISHING', 'PR_CREATED', 'COMPLETED', 'RETRY_PENDING', 'BLOCKED', 'REJECTED', 'NEEDS_APPROVAL',
  'FAILED', 'CANCELLED'] as const;
export type Stage = typeof stages[number];
const next: Record<Stage, readonly Stage[]> = {
  DISCOVERED: ['TRIAGED', 'REJECTED'], TRIAGED: ['PLANNED', 'NEEDS_APPROVAL', 'REJECTED'],
  PLANNED: ['REPAIRING', 'NEEDS_APPROVAL', 'REJECTED'], REPAIRING: ['REPAIRED', 'NEEDS_APPROVAL', 'REJECTED'],
  REPAIRED: ['VERIFYING'], VERIFYING: ['VERIFIED', 'NEEDS_APPROVAL'], NEEDS_APPROVAL: ['TRIAGED', 'VERIFYING'],
  VERIFIED: ['PUBLISHING'], PUBLISHING: ['PR_CREATED'], PR_CREATED: ['COMPLETED'],
  RETRY_PENDING: [], BLOCKED: [], REJECTED: [], FAILED: [], CANCELLED: [], COMPLETED: [],
};
export function transition(from: Stage, to: Stage) {
  if (next[from].length && (next[from].includes(to) || ['BLOCKED', 'FAILED', 'RETRY_PENDING', 'CANCELLED'].includes(to))) return to;
  throw new Error('illegal lifecycle transition');
}

const owners: Partial<Record<Stage, Role>> = {
  DISCOVERED: 'scout', TRIAGED: 'risk', PLANNED: 'risk', REPAIRING: 'risk', REPAIRED: 'tirion',
  VERIFYING: 'verifier', VERIFIED: 'verifier', PUBLISHING: 'delivery', PR_CREATED: 'delivery', COMPLETED: 'delivery',
};
const plan = z.strictObject({ risk: z.literal('low'), priority: z.enum(['normal', 'high']), path: z.literal(source),
  change: z.enum(['qualify-finite', 'fold-initializer']), maxFiles: z.literal(1), maxLines: z.literal(2) });
const proof = z.strictObject({ analysisId: identifier, gate: z.literal('OK'), resolution: z.literal('FIXED'),
  foundation: z.int().positive(), gateJob: z.int().positive(), sonar: z.int().positive(),
  scan: z.string().max(40), started: z.iso.datetime(), finished: z.iso.datetime() });
export const frame = z.strictObject({
  version: z.literal(1), runId: z.uuidv4(), taskId: digest, request, repository: z.string(), base: revision,
  branch: z.string(), attempts: z.int().min(0).max(1), state: z.enum(stages),
  calls: z.array(z.strictObject({ status: z.enum(['succeeded', 'failed', 'timed_out']), exit: z.int(),
    durationMs: z.int().nonnegative(), utc: z.iso.datetime() })).max(3),
  history: z.array(z.strictObject({ role: z.enum(roles), state: z.enum(stages), worker: z.string().min(1).max(160),
    utc: z.iso.datetime() })).min(1).max(24),
  reason: z.enum(['not_open_or_ineligible', 'policy', 'operator_required', 'risk_review', 'publication_required',
    'read_quota', 'invalid_evidence', 'operation_failed', 'cancelled']).optional(),
  finding: finding.optional(), plan: plan.optional(), digest: digest.optional(), publication: publication.optional(),
  proof: proof.optional(), report: z.string().max(2000).optional(),
});
export type Frame = z.infer<typeof frame>;

export function validate(data: unknown, expected: Request) {
  const item = frame.parse(data);
  const { repo, branch, taskId } = scope(expected);
  if (item.taskId !== taskId || scope(item.request).taskId !== taskId || item.branch !== branch ||
      item.repository !== `${repo.owner}/${repo.repo}` || item.base !== repo.base ||
      item.history.at(-1)?.state !== item.state || item.history[0]?.state !== 'DISCOVERED') throw new Error('identity drift');
  for (const [i, entry] of item.history.entries()) {
    if (owners[entry.state] && owners[entry.state] !== entry.role) throw new Error('role drift');
    if (i > 0) transition(item.history[i - 1]!.state, entry.state);
    if (i > 0 && item.history[i - 1]?.state === 'NEEDS_APPROVAL') {
      const prior = item.history[i - 2]?.state;
      if (entry.state !== prior) throw new Error('approval drift');
    }
  }
  if (item.finding) admit(expected, item.finding);
  if (item.plan && (!item.finding || JSON.stringify(item.plan) !== JSON.stringify(makePlan(item.finding)))) {
    throw new Error('policy drift');
  }
  if (item.publication) {
    if (item.publication.initializerDigest && (expected.route !== 'demo' || !item.digest ||
        item.digest === item.publication.initializerDigest)) throw new Error('invalid supplemental receipt');
    if ([repo.base, scope(expected).parent].includes(item.publication.sha) ||
      (expected.route === 'demo' && item.publication.pr !== expected.pr)) throw new Error('candidate drift');
  }
  const attempted = item.history.some(entry => entry.state === 'REPAIRING');
  if (attempted && (!item.plan || item.attempts !== 1)) throw new Error('missing plan');
  if (item.reason === 'publication_required' && (item.state !== 'NEEDS_APPROVAL' || !attempted ||
      item.history.at(-2)?.state !== 'VERIFYING' || !item.digest || item.publication || item.proof)) {
    throw new Error('missing local review');
  }
  if (item.state === 'NEEDS_APPROVAL' && item.reason === 'operator_required' &&
      (item.history.at(-2)?.state !== 'TRIAGED' || item.calls.length !== 0)) throw new Error('ambiguous approval');
  if (item.history.some(entry => entry.state === 'VERIFIED')) {
    if (!item.digest || !item.publication || !item.proof) throw new Error('missing candidate evidence');
    const { started, scan, finished } = item.proof;
    if (!(Date.parse(started) <= Date.parse(scan) && Date.parse(scan) <= Date.parse(finished))) {
      throw new Error('stale analysis');
    }
  }
  if (item.history.some(entry => entry.state === 'REPAIRED') && (item.calls.length !== 3 ||
      item.calls.some(call => call.status !== 'succeeded' || call.exit !== 0))) throw new Error('incomplete worker evidence');
  return item;
}

export function makePlan(item: Finding): NonNullable<Frame['plan']> {
  return { risk: 'low', priority: item.severity === 'MINOR' ? 'high' : 'normal', path: source,
    change: item.rule === demo.rule ? 'qualify-finite' : 'fold-initializer', maxFiles: 1, maxLines: 2 };
}
