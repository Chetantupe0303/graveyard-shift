import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { checkCoordinator, git } from '../phase2/local.js';
import { identifier, source, target } from '../phase2/sonar.js';
import { review, workerFingerprint, type RepairGuard } from '../phase2/worker.js';
import { digest, makePlan, scope } from '../phase3/contracts.js';
import { inspectTask } from '../phase3/workflow.js';
import { candidate, schedule, validateState } from './policy.js';
import { ShiftStore, type Instruction } from './store.js';

// The operator, not a schedule, supplies a separately verified upper bound for
// the entire subscription route (including input, reasoning and output). No
// inference of free/unlimited usage from a CLI flag or from a successful probe.
const enrollment = z.strictObject({
  id: z.uuidv4(), policy: schedule, issue: identifier, runId: z.uuidv4(), expiresUtc: z.iso.datetime(),
  route: z.literal('chatgpt/gpt-6.3-astra'), worker: digest, evidence: digest,
  coordinator: z.string().regex(/^[a-f0-9]{40}$/),
  perRequest: z.strictObject({ tokens: z.int().positive().max(333333333), costMicros: z.int().positive().max(333333333) }),
});
const binding = z.strictObject({ version: z.literal(1), taskId: digest, branch: z.string(), finding: candidate,
  checkpoint: z.string().min(1).max(160), planHash: digest, sourceHash: digest });
const grant = z.strictObject({ enrollment, binding });
type Grant = z.infer<typeof grant>;
type Saved = Awaited<ReturnType<typeof inspectTask>>;
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
// Three 30 s route checks, three 95 s workers, worktree preparation and local checks.
const minimumWindow = 3 * (30000 + 95000) + 45000 + 315000;
const deny = (): never => { throw new Error('repair authorization denied'); };
const input = (issue: string) => ({ route: 'foundation', issue }) as const;

function bind(saved: Saved) {
  const { item, checkpoints } = saved;
  const finding = candidate.parse(item.finding);
  const { local, cwd } = scope(item.request);
  if (item.request.route !== 'foundation' || item.state !== 'NEEDS_APPROVAL' || item.reason !== 'operator_required' ||
      item.attempts || item.calls.length || item.digest || item.publication || item.proof ||
      !isDeepStrictEqual(item.plan, makePlan(finding)) || existsSync(cwd) || existsSync(join('runs', `${item.taskId}.attempt`))) deny();
  const before = git('.', 'show', `${target.base}:${source}`);
  const rhs = before.split('\n')[finding.line];
  if (!rhs || rhs.length > 200) return deny();
  // Check the pinned source shape before spending even an assessment request.
  review(before, finding.line, `${/^ */.exec(rhs)?.[0] ?? ''}const ${rhs.trimStart()}`);
  return binding.parse({ version: 1, taskId: item.taskId, branch: local, finding,
    checkpoint: checkpoints[0]?.checkpointId, planHash: hash(saved), sourceHash: hash(before) });
}
function reservation(entry: Grant) {
  const { policy, perRequest } = entry.enrollment;
  const quote = { requests: 3, tokens: 3 * perRequest.tokens, costMicros: 3 * perRequest.costMicros };
  if (policy.maxTasks !== 1 || policy.maxAttempts !== 1 || policy.budget.requests < quote.requests ||
      policy.budget.tokens < quote.tokens || policy.budget.costMicros < quote.costMicros) deny();
  return quote;
}

// Trusted local control-plane API, intentionally absent from the shift CLI.
// The callback must attest this exact digest after independent provider review.
export async function preauthorize(data: unknown, approve: (scope: Readonly<Grant>, fingerprint: string) => string) {
  const request = enrollment.parse(data);
  checkCoordinator(request.coordinator);
  const saved = await inspectTask(input(request.issue));
  if (saved.item.runId !== request.runId || workerFingerprint('.') !== request.worker) deny();
  const entry = grant.parse({ enrollment: request, binding: bind(saved) });
  reservation(entry);
  const fingerprint = hash(entry);
  if (approve(structuredClone(entry), fingerprint) !== fingerprint) deny();
  const store = new ShiftStore();
  try {
    store.acquire();
    store.prepareGrants();
    const now = Date.now();
    const expiry = Date.parse(request.expiresUtc);
    const start = request.policy.startUtc ? Date.parse(request.policy.startUtc) : now;
    if (Math.min(expiry, start + request.policy.runtimeMs) <= Math.max(start, now) + minimumWindow ||
        expiry > now + 86400000) deny();
    const inserted = store.db.prepare(`INSERT INTO repair_grants(shift,task,run,payload,fingerprint,issued)
      SELECT ?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM shifts WHERE id=?)`).run(request.id, entry.binding.taskId,
      request.runId, JSON.stringify(entry), fingerprint, now, request.id);
    if (inserted.changes !== 1) deny();
    return fingerprint;
  } finally { store.close(); }
}

// A revoke may race a running shift. It may only remove authority, never
// clear a claim, release a lease or make a spent operation retryable.
export function revoke(id: string, fingerprint: string) {
  const store = new ShiftStore();
  try {
    const changed = store.db.prepare(`UPDATE repair_grants SET revoked=?
      WHERE shift=? AND fingerprint=? AND revoked IS NULL`).run(Date.now(), z.uuidv4().parse(id), digest.parse(fingerprint));
    if (changed.changes !== 1) deny();
  } finally { store.close(); }
}

export function authorization(store: ShiftStore, command: Instruction) {
  const { id } = command;
  store.prepareGrants();
  const row = store.db.prepare('SELECT * FROM repair_grants WHERE shift=?').get(z.uuidv4().parse(id));
  if (!row) return undefined;
  const entry = grant.parse(JSON.parse(String(row['payload'])));
  const { enrollment: request, binding: plan } = entry;
  const fingerprint = hash(entry);
  const selected = input(request.issue);
  const { taskId, local, cwd } = scope(selected);
  if (row['fingerprint'] !== fingerprint || request.id !== id || row['task'] !== taskId || row['run'] !== request.runId ||
      plan.taskId !== taskId || plan.branch !== local || plan.finding.key !== request.issue) deny();
  checkCoordinator(request.coordinator);
  const quote = reservation(entry);
  const policy = command.action === 'start' ? command.policy : validateState(JSON.parse(String(
    store.db.prepare('SELECT data FROM shifts WHERE id=? AND active=1').get(id)?.['data']))).policy;
  if (!isDeepStrictEqual(policy, request.policy)) deny();
  function checkState(reserveMs: number) {
    store.heartbeat();
    if (store.pauseRequested(id)) deny();
    const shift = store.db.prepare('SELECT data FROM shifts WHERE id=? AND active=1').get(id);
    const state = validateState(JSON.parse(String(shift?.['data'])));
    const [job] = state.jobs;
    if (state.id !== id || state.status !== 'active' || !isDeepStrictEqual(state.policy, request.policy) ||
        !isDeepStrictEqual(state.quote, quote) || job?.taskId !== taskId || job.state !== 'inflight' || job.attempts !== 1 ||
        Date.now() < state.last || Date.now() + reserveMs >= Math.min(Date.parse(request.expiresUtc), state.start + state.policy.runtimeMs)) deny();
  }
  function valid() {
    const live = store.db.prepare('SELECT * FROM repair_grants WHERE shift=? AND fingerprint=? AND revoked IS NULL')
      .get(id, fingerprint);
    if (!live || live['payload'] !== row?.['payload'] || Number(live['issued']) > Date.now()) return deny();
    return live;
  }
  function claim(signal: AbortSignal) {
    let calls = 0;
    const guard: RepairGuard = {
      coordinator: request.coordinator,
      check(reserveMs) {
        signal.throwIfAborted();
        checkState(reserveMs);
        const current = valid();
        if (current['claimed'] === null || current['requests'] !== calls) deny();
      },
      beforeRequest(path) {
        guard.check(125000);
        checkCoordinator(request.coordinator);
        if (path !== cwd || workerFingerprint(path) !== request.worker) deny();
        guard.check(95000);
        const updated = store.db.prepare(`UPDATE repair_grants SET requests=requests+1
          WHERE shift=? AND fingerprint=? AND claimed IS NOT NULL AND revoked IS NULL AND requests=? AND requests<3`)
          .run(id, fingerprint, calls);
        if (updated.changes !== 1) deny();
        calls++;
      },
    };
    return {
      signal, guard,
      validatePlan(saved: Saved) {
        if (saved.item.runId !== request.runId || !isDeepStrictEqual(bind(saved), plan)) deny();
      },
      approve(this: void, operation: { taskId: string; runId: string; base: string; parent: string; issue: string; branch: string; maxRequests: 3 }) {
        if (!isDeepStrictEqual(operation, { taskId, runId: request.runId, base: target.base, parent: target.base,
          issue: request.issue, branch: local, maxRequests: 3 })) return false;
        signal.throwIfAborted();
        checkState(minimumWindow);
        valid();
        return store.db.prepare(`UPDATE repair_grants SET claimed=? WHERE shift=? AND fingerprint=?
          AND claimed IS NULL AND revoked IS NULL AND requests=0`).run(Date.now(), id, fingerprint).changes === 1;
      },
    };
  }
  return { quote, selected, plan, runId: request.runId, claim,
    available: () => {
      checkState(minimumWindow);
      return valid()['claimed'] === null;
    },
    expires: Date.parse(request.expiresUtc),
    completed: () => {
      const current = valid();
      return current['requests'] === 3 && current['claimed'] !== null;
    } };
}
