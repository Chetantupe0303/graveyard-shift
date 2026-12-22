import { z } from 'zod';
import { GitHubQuotaError, identifier, revision, source, target } from '../phase2/sonar.js';
import { digest, scope } from '../phase3/contracts.js';

// The schedule cannot supply a worker, command, model, URL, credentials or approval.
const positive = z.int().positive();
const units = z.int().nonnegative().max(1_000_000_000);
export const allowance = z.strictObject({ requests: units, tokens: units, costMicros: units });
export type Allowance = z.infer<typeof allowance>;
export const schedule = z.strictObject({
  repository: z.literal(`${target.owner}/${target.repo}`), base: z.literal(target.base),
  mode: z.enum(['once', 'continuous', 'scheduled']), startUtc: z.iso.datetime().optional(),
  runtimeMs: positive.max(86_400_000), pollMs: positive.min(1000).max(3_600_000),
  maxPolls: positive.max(10000), maxTasks: positive.max(100), concurrency: z.literal(1),
  maxAttempts: positive.max(3), maxFailures: positive.max(10), budget: allowance,
}).refine(value => (value.mode === 'scheduled') === (value.startUtc !== undefined), 'scheduled UTC start required');
export type Schedule = z.infer<typeof schedule>;
export const foundation = { repository: `${target.owner}/${target.repo}`, base: target.base } as const;
export const candidate = z.strictObject({ key: identifier, path: z.literal(source), rule: z.literal('typescript:S1854'),
  severity: z.enum(['MINOR', 'INFO']), line: positive.max(1_000_000) });
export const batch = z.array(candidate).max(1000);
export function identify(key: string) {
  return scope({ route: 'foundation', issue: identifier.parse(key) }).taskId;
}
export const outcome = z.strictObject({ taskId: digest, state: z.enum(['approval', 'publication_required', 'rejected', 'blocked', 'deferred']),
  runId: z.uuidv4().optional() });
export const job = z.strictObject({ key: identifier, taskId: digest, attempts: z.int().min(0).max(3),
  state: z.enum(['queued', 'inflight', 'approval', 'publication_required', 'rejected', 'blocked']), runId: z.uuidv4().optional() });
export type Job = z.infer<typeof job>;
export const status = z.enum(['active', 'paused', 'drained', 'deadline', 'poll_limit', 'task_limit', 'attempt_limit',
  'requests', 'tokens', 'costMicros', 'circuit_open', 'blocked']);
// A safe integer alone can exceed the ECMAScript Date time-value range.
const epochMs = z.int().nonnegative().max(8_640_000_000_000_000);
const count = z.int().min(0).max(1000);
export const reading = z.strictObject({ analysisId: identifier, total: count, gate: z.enum(['OK', 'ERROR']),
  eligible: count, issuesDigest: digest });
const receipt = z.string().regex(/^[\w-]{1,160}$/);
export const observation = reading.extend({ poll: positive, workflow: receipt, checkpoint: receipt,
  scoutMs: units, verifierMs: units, change: z.enum(['baseline', 'stable', 'changed', 'regression', 'recovered']) });
export type Observation = z.infer<typeof observation>;
export function zero(value: Allowance) {
  return value.requests === 0 && value.tokens === 0 && value.costMicros === 0;
}
export const shiftState = z.strictObject({ id: z.uuidv4(), policy: schedule, quote: allowance, status,
  watchHead: revision.optional(), lastWatch: observation.optional(),
  start: epochMs, last: epochMs, due: epochMs, polls: units, failures: units,
  polled: z.boolean(), jobs: z.array(job).max(100) });
export type Shift = z.infer<typeof shiftState>;

// Charge the full trusted ceiling before dispatch, even if interrupted. A resume
// derives totals from durable attempts; it cannot reset a counter or change rates.
export function exhausted(shift: Shift, extra = 0) {
  const count = shift.jobs.reduce((n, item) => n + item.attempts, extra);
  return (['requests', 'tokens', 'costMicros'] as const).find(key => count * shift.quote[key] > shift.policy.budget[key]);
}
export function validateState(input: unknown) {
  const shift = shiftState.parse(input);
  const { jobs, policy, watchHead, lastWatch } = shift;
  if ((watchHead && (jobs.length || !zero(policy.budget) || !zero(shift.quote))) ||
      (lastWatch && (!watchHead || lastWatch.poll > shift.polls || lastWatch.eligible > lastWatch.total))) {
    throw new Error('invalid observation state');
  }
  if (new Set(jobs.map(item => item.taskId)).size !== jobs.length || jobs.length > policy.maxTasks ||
      jobs.filter(item => item.state === 'inflight').length > 1 || shift.polls > policy.maxPolls || exhausted(shift) ||
      jobs.some(item => item.taskId !== identify(item.key) || item.attempts > policy.maxAttempts ||
        (item.state !== 'queued' && !item.attempts))) throw new Error('invalid shift state');
  return shift;
}

// Only known transient reads may retry. Never persist the provider's error message.
export function cooldown(error: unknown, failures: number, now: number, random: number) {
  const cause = error instanceof Error && error.cause instanceof GitHubQuotaError ? error.cause : error;
  const quota = cause instanceof GitHubQuotaError;
  if (cause !== 'deferred' && !quota && !(cause instanceof Error && (cause.name === 'TimeoutError' || cause.message === 'fetch failed' ||
      /^read failed: (429|50[0234])$/.test(cause.message)))) return undefined;
  const reset = quota && cause.resetUtc ? Date.parse(cause.resetUtc) : 0;
  const base = Math.min(300000, 1000 * 2 ** (failures - 1));
  const jitter = Math.floor(base * z.number().min(0).max(1).parse(random) / 2);
  const rateLimited = quota || (cause instanceof Error && cause.message === 'read failed: 429');
  return Math.max(reset, now + (rateLimited ? Math.max(base, 60000) : base) + jitter);
}
