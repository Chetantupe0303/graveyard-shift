import { z } from 'zod';

const id = z.uuidv4();
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const utc = z.iso.datetime();
const count = z.int().nonnegative();
const label = z.string().regex(/^[a-zA-Z_]{1,32}$/);
const mode = z.enum(['live', 'simulated']);
const status = z.enum(['active', 'paused', 'drained', 'deadline', 'poll_limit', 'task_limit', 'attempt_limit',
  'requests', 'tokens', 'costMicros', 'circuit_open', 'blocked']);
const role = z.enum(['scout', 'risk', 'tirion', 'verifier', 'delivery']);
export type Role = z.infer<typeof role>;
const allowance = z.strictObject({ requests: count, tokens: count, costMicros: count });
const ref = z.string().regex(/^shift_events:\d+$/);
const receipt = z.string().regex(/^[\w-]{1,160}$/);
const observation = z.strictObject({ analysisId: receipt, total: count, gate: z.enum(['OK', 'ERROR']), eligible: count,
  issuesDigest: digest, poll: count, workflow: receipt, checkpoint: receipt, scoutMs: count, verifierMs: count,
  change: z.enum(['baseline', 'stable', 'changed', 'regression', 'recovered']) });
export const shifts = z.strictObject({ mode, shifts: z.array(z.strictObject({ id, status, scheduledUtc: utc, updatedUtc: utc })).max(100) });
export const event = z.strictObject({ version: z.literal(1), seq: z.int().positive(), utc, shiftId: id, mode,
  type: label, status, fence: count, taskId: digest.nullable(), runId: id.nullable(), attempt: count.nullable(),
  correlationId: z.string().regex(/^[a-f0-9-]{36}:\d+$/), agent: z.union([role, z.literal('coordinator')]),
  step: label, durationMs: count.nullable(), poll: z.strictObject({ eligible: count, skipped: count, observation: observation.optional() }).nullable(),
  stage: label.nullable(), queueDepth: count, evidence: ref,
}).refine(e => e.correlationId === `${e.shiftId}:${e.seq}` && e.evidence === `shift_events:${e.seq}`);
export type Entry = z.infer<typeof event>;
const task = z.strictObject({ taskId: digest, issue: digest, attempts: count, runId: id.nullable(),
  decision: z.string().max(120).nullable(), state: z.enum(['queued', 'inflight', 'approval', 'publication_required', 'rejected', 'blocked']) });
const metrics = z.strictObject({ queueDepth: count, locallyVerified: count, failedTasks: count, latestEligible: count.nullable(),
  skippedAtAdmission: count.nullable(), rejected: count, retries: count, backoffs: count, recoveries: count, resumed: count,
  polls: count, idlePolls: count, worker: z.enum(['inactive', 'healthy', 'stale']),
  verificationLatencyMs: z.array(count.nullable()), verificationFailures: count });
const repository = z.string().regex(/^[\w-]+\/[\w.-]+$/);
const report = z.strictObject({ id, mode, status, pauseRequested: z.boolean(), scheduledUtc: utc, startedUtc: utc.nullable(),
  endedUtc: utc.nullable(), observedThroughUtc: utc.nullable(), runtimeMs: count, repository, base: sha, tasks: z.array(task).max(100),
  metrics, issuesAdmitted: count, skipped: z.array(digest), blocked: z.array(digest), remainingDebt: z.array(digest),
  verificationFailures: z.array(ref), pullRequestsCreated: z.array(z.never()), qualityGate: z.null(), verifiedDeliveries: z.literal(0),
  estimatedMinutesSaved: count.nullable(), measuredCostMicros: count.nullable(), measuredTokens: count.nullable(),
  watch: z.strictObject({ coordinator: sha, latest: observation.nullable(), completed: count, unconfirmed: count,
    longestObservedSpanMs: count, cleanExit: z.boolean(), regressions: count, failedGates: count, changed: count }).optional(),
  reserved: allowance, evidence: z.string() });
export const watch = z.strictObject({ report,
  attestation: z.strictObject({ shiftId: id, fromUtc: utc, throughUtc: utc }).optional(),
  events: z.array(event).min(1).max(25000), failures: count, due: count.max(8_640_000_000_000_000),
  policy: z.strictObject({ repository, base: sha, mode: z.enum(['once', 'continuous', 'scheduled']), startUtc: utc.optional(),
    runtimeMs: count, pollMs: count, maxPolls: count, maxTasks: count, concurrency: z.literal(1), maxAttempts: count,
    maxFailures: count, budget: allowance }),
}).refine(({ report: r, policy, events }) => r.repository === policy.repository && r.base === policy.base &&
  r.evidence === `/shifts/${r.id}/events.jsonl` && r.status === events.at(-1)?.status &&
  events.every((e, i) => e.mode === r.mode && e.shiftId === r.id && (!i || e.seq > events[i - 1]!.seq)));
export type Watch = z.infer<typeof watch>;

const clock = z.string().regex(/^\d\d:\d\d:\d\d$/);
const candidate = z.strictObject({ run: id, task: digest, issue: z.string().regex(/^[\w-]{1,100}$/),
  actions: z.string().regex(/^\d+$/), pr: z.int().positive(), sha, scan: clock, gate: z.literal('OK'), resolution: z.literal('FIXED') });
export const archive = z.strictObject({ repository: z.literal('Chetantupe0303/nightguard-demo'), base: sha,
  rule: z.literal('typescript:S7773'), source: z.literal('packages/shared/src/index.ts'),
  changes: z.array(z.strictObject({ before: z.string().max(200), after: z.string().max(200) })).length(2),
  handoffs: z.array(z.strictObject({ time: clock, role, stage: label, process: id })).length(8),
  checkpoints: z.array(id).length(3), workflow: id, digest, tests: z.string().regex(/^\d+\/\d+$/), team: candidate, recovery: candidate });
export type Archive = z.infer<typeof archive>;
export const end = z.strictObject({ status: status.exclude(['active']) });
