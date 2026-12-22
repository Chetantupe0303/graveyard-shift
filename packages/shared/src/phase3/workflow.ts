import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createWorkflowCheckpointer, defineTool, defineWorkflow, OmegaApp, SqliteOmegaDurableTaskJournalStore, SqliteWorkflowRunStore,
  toolStep, workflowStateHistory, type JsonObject } from '@future-agi/omega-core';
import { defineHarness } from '@future-agi/omega-sdk';
import { z } from 'zod';
import { coordinatorWorkspace } from '../phase2/flow.js';
import { reserveProbeRetry, type ProbeApproval, type ProbeParent } from './probe-retry.js';
import { activity, activitySink } from '../phase6/events.js';
import type { RepairGuard } from '../phase2/worker.js';
import { GitHubQuotaError } from '../phase2/sonar.js';
import { admit, makePlan, publication, request, scope, transition, validate,
  type Frame, type Request, type Role, type Stage } from './contracts.js';
import { assess, authorized, independentReview, reconcile, report, runRepair, scout, verifyPublished,
  type Approve } from './roles.js';

export type Options = { approve?: Approve; signal?: AbortSignal };
type Context = { signal: AbortSignal; worker: string; role: Role };
type Step = { name: string; role: Role; from: Stage; run: (item: Frame, ctx: Context) => Frame | Promise<Frame> };
const stamp = (ctx: Context, state: Stage) => ({ role: ctx.role, worker: ctx.worker, utc: new Date().toISOString(), state });
function advance(item: Frame, ctx: Context, state: Stage, patch: Partial<Frame> = {}): Frame {
  transition(item.state, state);
  return { ...item, ...patch, state, history: [...item.history, stamp(ctx, state)] };
}

function localSteps(options: Options, guard?: RepairGuard, checkRetry?: (item: Frame) => void): Step[] {
  return [
    { name: 'discover', role: 'scout', from: 'DISCOVERED', async run(item, ctx) {
      const row = await scout(item.request);
      if (!row) return advance(item, ctx, 'REJECTED', { reason: 'not_open_or_ineligible' });
      return { ...item, finding: admit(item.request, row) };
    } },
    { name: 'triage', role: 'risk', from: 'DISCOVERED', run(item, ctx) {
      return advance(item, ctx, 'TRIAGED', { plan: makePlan(admit(item.request, item.finding)) });
    } },
    { name: 'plan', role: 'risk', from: 'TRIAGED', run(item, ctx) {
      if (!options.approve || !authorized(item, options.approve)) {
        return advance(item, ctx, 'NEEDS_APPROVAL', { reason: 'operator_required' });
      }
      return advance(item, ctx, 'PLANNED');
    } },
    { name: 'assess', role: 'risk', from: 'PLANNED', async run(item, ctx) {
      const verdict = await assess(item, events(item), ctx.signal, guard, checkRetry);
      if (verdict === 'DENY') return advance(item, ctx, 'REJECTED', { reason: 'policy' });
      if (verdict !== 'LOW' || item.calls.length !== 1 || item.calls[0]?.status !== 'succeeded' || item.calls[0].exit !== 0) {
        return advance(item, ctx, 'NEEDS_APPROVAL', { reason: 'risk_review' });
      }
      return advance(item, ctx, 'REPAIRING', { attempts: 1 });
    } },
    { name: 'repair', role: 'tirion', from: 'REPAIRING', async run(item, ctx) {
      await runRepair(item, events(item), ctx.signal, guard, checkRetry);
      return advance(item, ctx, 'REPAIRED');
    } },
    { name: 'review', role: 'verifier', from: 'REPAIRED', async run(item, ctx) {
      return advance(item, ctx, 'VERIFYING', { digest: await independentReview(item) });
    } },
    { name: 'handoff', role: 'delivery', from: 'VERIFYING', run(item, ctx) {
      return advance(item, ctx, 'NEEDS_APPROVAL', { reason: 'publication_required', report: report(item) });
    } },
  ];
}

// No publication capability. A separate, approved operation must already have created the exact draft.
const remoteSteps: Step[] = [
  { name: 'verify', role: 'verifier', from: 'VERIFYING', async run(item, ctx) {
    return advance(item, ctx, 'VERIFIED', { proof: await verifyPublished(item) });
  } },
  { name: 'deliver', role: 'delivery', from: 'VERIFIED', run: (item, ctx) => advance(item, ctx, 'PUBLISHING') },
  { name: 'reconcile', role: 'delivery', from: 'PUBLISHING', async run(item, ctx) {
    await reconcile(item);
    return advance(item, ctx, 'PR_CREATED');
  } },
  { name: 'complete', role: 'delivery', from: 'PR_CREATED', run(item, ctx) {
    return advance(item, ctx, 'COMPLETED', { report: report(item) });
  } },
];

function events(item: Frame) {
  return (step: string, data: Record<string, string | number>) => {
    if (step !== 'tirion') return;
    const event = z.object({ status: z.enum(['succeeded', 'failed', 'timed_out']), exit: z.int(), durationMs: z.int().nonnegative() });
    const entry = { ...event.parse(data), utc: new Date().toISOString() };
    item.calls = [...item.calls, entry];
  };
}

function failed(item: Frame, ctx: Context, error: unknown) {
  if (ctx.signal.aborted) return advance(item, ctx, 'CANCELLED', { reason: 'cancelled' });
  if (error instanceof GitHubQuotaError || (error instanceof Error && error.cause instanceof GitHubQuotaError)) {
    return advance(item, ctx, 'RETRY_PENDING', { reason: 'read_quota' });
  }
  if (ctx.role === 'verifier' || ctx.role === 'delivery' || error instanceof z.ZodError) {
    return advance(item, ctx, 'BLOCKED', { reason: 'invalid_evidence' });
  }
  return advance(item, ctx, 'FAILED', { reason: 'operation_failed' });
}

const encode = (item: Frame) => z.record(z.string(), z.json()).parse(item);
const envelope = z.object({ ok: z.literal(true), name: z.string(), content: z.unknown() });
async function execute(store: SqliteWorkflowRunStore, initial: Frame, steps: Step[], options: Options) {
  const harness = await defineHarness({ name: 'nightguard-phase3', sandbox: coordinatorWorkspace() }).start();
  let journal: SqliteOmegaDurableTaskJournalStore | undefined;
  try {
    if (!store.databasePath) throw new Error('durable store required');
    journal = await SqliteOmegaDurableTaskJournalStore.open(store.databasePath);
    const checkpointer = createWorkflowCheckpointer({ store, durability: 'sync', maxCheckpoints: 32 });
    const nodes = steps.map((step, index) => toolStep(step.name, defineTool({
      name: step.name, description: `Supervised NightGuard ${step.role}: ${step.name}`,
      inputSchema: { type: 'object' },
      async execute(input): Promise<JsonObject> {
        const prev = index ? envelope.parse(input) : undefined;
        if (prev && prev.name !== steps[index - 1]!.name) throw new Error('unexpected predecessor');
        const item = validate(prev ? prev.content : input['frame'], initial.request);
        if (item.runId !== initial.runId) throw new Error('wrong run');
        if (item.state !== step.from) {
          if (!item.reason) throw new Error('unexpected handoff');
          return encode(item);
        }
        const process = harness.defineAgentProcess({ name: step.role, duty: step.name, budget: { maxWallMs: 600000 },
          async main(agent) {
            const signal = options.signal ? AbortSignal.any([agent.signal, options.signal]) : agent.signal;
            const ctx = { signal, worker: agent.processId, role: step.role };
            try {
              signal.throwIfAborted();
              if (step.name === 'discover') item.history[0] = stamp(ctx, 'DISCOVERED');
              const output = await step.run(item, ctx);
              signal.throwIfAborted();
              return validate(output, initial.request);
            } catch (error) {
              return failed(item, ctx, error);
            }
          },
        });
        const started = performance.now();
        const result = await process.start();
        if (result.record.status !== 'stopped' || result.error || !result.value) throw new Error('role stopped');
        const frame = validate(result.value, initial.request);
        activitySink.getStore()?.(activity.parse({ role: step.role, step: step.name, state: frame.state,
          taskId: frame.taskId, runId: frame.runId, durationMs: Math.round(performance.now() - started) }));
        return encode(frame);
      },
    }), { failOnError: true }));
    const workflow = defineWorkflow({ name: 'NightGuard repair', version: '1', steps: nodes });
    const app = new OmegaApp({ journal: { store: journal, runId: initial.runId } });
    const run = await app.runWorkflow(workflow, { frame: encode(initial) }, { checkpointer, threadId: initial.taskId, maxConcurrency: 1 });
    if (run.status !== 'succeeded') throw new Error('workflow failed');
    const saved = await store.get(run.id);
    const checkpoint = (await workflowStateHistory(store, run.id, { limit: 1 }))[0];
    if (saved?.status !== 'succeeded' || checkpoint?.status !== 'succeeded') throw new Error('checkpoint missing');
    const item = validate(saved.run.output, initial.request);
    if (item.runId !== initial.runId) throw new Error('checkpoint drift');
    return { item, omegaRunId: run.id, checkpointId: checkpoint.checkpointId };
  } finally {
    try { await harness.stop(); } finally { journal?.close(); }
  }
}

function stateDirectory() {
  const root = resolve('runs');
  mkdirSync(root, { recursive: true, mode: 0o700 });
  if (realpathSync(root) !== root) throw new Error('unsafe root');
  const dir = join(root, 'phase3');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (realpathSync(dir) !== dir) throw new Error('unsafe directory');
  return dir;
}

async function open(input: Request, create: boolean) {
  const file = join(stateDirectory(), `${scope(input).taskId}.sqlite`);
  // Atomic admission across processes. Never recreate or clear an interrupted task automatically.
  if (create) writeFileSync(file, '', { flag: 'wx', mode: 0o600 });
  const stat = lstatSync(file);
  if (realpathSync(file) !== file || !stat.isFile() || stat.nlink !== 1) throw new Error('unsafe store');
  return SqliteWorkflowRunStore.open(file);
}

export async function start(input: Request, options: Options = {}) {
  const selected = request.parse(input);
  const { taskId, repo, branch } = scope(selected);
  const initial: Frame = { request: selected, version: 1, runId: randomUUID(), taskId, state: 'DISCOVERED',
    base: repo.base, repository: `${repo.owner}/${repo.repo}`, branch, attempts: 0, calls: [],
    history: [{ role: 'scout', worker: 'intake', state: 'DISCOVERED', utc: new Date().toISOString() }] };
  const store = await open(selected, true);
  try {
    return await execute(store, initial, localSteps(options), options);
  } finally { store.close(); }
}

export async function inspectTask(input: Request) {
  const selected = request.parse(input);
  const store = await open(selected, false);
  try {
    const [saved] = await store.listByThread(scope(selected).taskId, { limit: 1 });
    if (saved?.status !== 'succeeded') throw new Error('unfinished workflow');
    const history = await workflowStateHistory(store, saved.id);
    if (history[0]?.status !== 'succeeded') throw new Error('missing checkpoint');
    return { item: validate(saved.run.output, selected), omegaRunId: saved.id,
      checkpoints: history.map(({ checkpointId, nextNodeIds, status }) => ({ checkpointId, nextNodeIds, status })) };
  } finally { store.close(); }
}

// An unattended start stops before assessment. Only the same pending, effect-free run can be approved.
export async function approvePlan(input: Request, runId: string, approve: Approve,
  bound?: { signal: AbortSignal; guard: RepairGuard; validatePlan: (saved: Awaited<ReturnType<typeof inspectTask>>) => void }) {
  const selected = request.parse(input);
  const saved = await inspectTask(selected);
  bound?.validatePlan(saved);
  const { item } = saved;
  if (item.runId !== runId || item.state !== 'NEEDS_APPROVAL' || item.reason !== 'operator_required' ||
      item.attempts !== 0 || !item.plan || !item.finding) throw new Error('no pending plan');
  const ctx = { worker: 'intake', role: 'risk' as const, signal: new AbortController().signal };
  const initial = advance(item, ctx, 'TRIAGED');
  delete initial.reason;
  const store = await open(selected, false);
  try {
    return await execute(store, initial, localSteps({ approve }, bound?.guard).slice(2), bound ? { signal: bound.signal } : {});
  } finally { store.close(); }
}

// Fork only the original pending plan, never transition FAILED back to active.
// Keep the failed workflow, its two calls and original reservation unchanged.
export async function retryFailedProbe(input: Request, parent: ProbeParent, approve: ProbeApproval) {
  const selected = request.parse(input);
  const saved = await inspectTask(selected);
  const store = await open(selected, false);
  try {
    const [latest, intake, extra] = await store.listByThread(saved.item.taskId, { limit: 3 });
    if (latest?.id !== saved.omegaRunId || intake?.status !== 'succeeded' || extra) throw new Error('unexpected retry history');
    const pending = validate(intake.run.output, selected);
    const checkRetry = reserveProbeRetry(pending, saved, parent, approve);
    const initial = advance(pending, { worker: 'intake', role: 'risk', signal: new AbortController().signal }, 'TRIAGED');
    delete initial.reason;
    const steps = localSteps({ approve: op => op.runId === pending.runId && op.taskId === pending.taskId }, undefined, checkRetry);
    return await execute(store, initial, steps.slice(2), {});
  } finally { store.close(); }
}

export async function verifyDelivery(input: Request, published: unknown) {
  const selected = request.parse(input);
  const candidate = publication.parse(published);
  const { item } = await inspectTask(selected);
  if (item.state !== 'NEEDS_APPROVAL' || item.reason !== 'publication_required' || !item.digest || !item.plan) {
    throw new Error('no reviewed handoff');
  }
  const ctx = { worker: 'intake', role: 'verifier' as const, signal: new AbortController().signal };
  const initial = advance(item, ctx, 'VERIFYING', { publication: candidate });
  delete initial.reason;
  delete initial.report;
  validate(initial, selected);
  const store = await open(selected, false);
  try {
    return await execute(store, initial, remoteSteps, {});
  } finally { store.close(); }
}
