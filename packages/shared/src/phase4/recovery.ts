import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { createWorkflowCheckpointer, defineTool, defineWorkflow, OmegaApp, SqliteOmegaDurableTaskJournalStore,
  SqliteWorkflowRunStore, toolStep, workflowStateHistory } from '@future-agi/omega-core';
import { z } from 'zod';
import { checkPrefix, Ledger, receipts, steps, Stop, type Reason, type State, type Step } from './state.js';

// Adapters must reconcile the actual worktree, immutable commit, verification, branch and all PRs.
// Never infer absence from a timeout. 'retryable' requires positive proof the previous attempt is inert.
export const observation = z.strictObject({ done: receipts, pending: z.enum(['clear', 'retryable', 'unknown']) });
export type Operation = { task: Readonly<State>; step: Step; key: string; fence: number;
  signal: AbortSignal; assertOwnership: () => void };
export interface Effects {
  // Validate a command's scope under the lease, before any task or workflow write.
  assertScope?(tasks: readonly Readonly<State>[]): void;
  inspect(task: Readonly<State>, signal: AbortSignal): Promise<z.infer<typeof observation>>;
  authorize(operation: Operation): boolean;
  apply(operation: Operation): Promise<void>;
}
export const operationKey = (task: State, step: Step) => createHash('sha256')
  .update(JSON.stringify(['recovery-v1', task.taskId, task.parent, step, step === 'repair' ? null : task.done.repair,
    steps.indexOf(step) > 1 ? task.done.commit : null])).digest('hex');

async function reconcile(ledger: Ledger, task: State, io: Effects, signal: AbortSignal) {
  signal.throwIfAborted();
  ledger.heartbeat();
  const seen = observation.parse(await io.inspect(structuredClone(task), signal));
  const count = checkPrefix(seen.done, task);
  const known = Object.keys(task.done).length;
  for (const step of steps.slice(0, known)) {
    if (!isDeepStrictEqual(task.done[step], seen.done[step])) throw new Stop('conflict');
  }
  if (seen.pending === 'unknown') throw new Stop('ambiguous');
  if (count === known) {
    if (task.pending && seen.pending !== 'retryable') throw new Stop('ambiguous');
    return;
  }
  // Updating a pre-existing demo draft advances both its ref and its head in one external operation.
  const fastForward = task.input.route === 'demo' && task.pending === 'push' && count === known + 2;
  if ((!fastForward && count !== known + 1) || task.pending !== steps[known]) throw new Stop('conflict');
  const step = task.pending;
  task.done = seen.done;
  task.pending = null;
  ledger.save(task, 'adopt', step);
}

async function perform(ledger: Ledger, task: State, step: Step, io: Effects, signal: AbortSignal) {
  await reconcile(ledger, task, io, signal);
  if (task.done[step]) return;
  if (steps[Object.keys(task.done).length] !== step) throw new Stop('checkpoint');
  if (task.attempts[step] >= 3) throw new Stop('attempts');
  const assertOwnership = () => { signal.throwIfAborted(); ledger.heartbeat(); };
  const op = { task: structuredClone(task), step, signal, key: operationKey(task, step), fence: ledger.heartbeat(), assertOwnership };
  if (io.authorize(op) !== true) throw new Stop('approval');
  assertOwnership();
  task.attempts[step]++;
  task.pending = step;
  ledger.save(task, 'intent', `${step}:${op.key}`);
  await io.apply(op);
  assertOwnership();
  await reconcile(ledger, task, io, signal);
  if (!task.done[step]) throw new Stop('ambiguous');
  ledger.save(task, 'ack', step);
}

function failure(error: unknown, signal: AbortSignal): Reason {
  if (signal.aborted) return 'shutdown';
  if (error instanceof Stop) return error.reason;
  return error instanceof z.ZodError ? 'invalid' : 'unavailable';
}

async function runTask(ledger: Ledger, store: SqliteWorkflowRunStore, journal: SqliteOmegaDurableTaskJournalStore,
  task: State, io: Effects, signal: AbortSignal) {
  const threadId = `recovery:${task.taskId}`;
  let reason: Reason | undefined;
  try {
    const [head] = await store.listByThread(threadId, { limit: 1 });
    if (head) {
      const [checkpoint] = await workflowStateHistory(store, head.id, { limit: 1 });
      const identity = z.strictObject({ runId: z.literal(task.runId), taskId: z.literal(task.taskId) });
      if (!checkpoint || !identity.safeParse(head.input.input).success) {
        throw new Stop('checkpoint');
      }
      task.checkpoint = checkpoint.checkpointId;
      task.workflow = head.id;
    } else if (task.workflow || task.pending || Object.keys(task.done).length) throw new Stop('checkpoint');
    const restart = task.status !== 'ready';
    task.status = 'running';
    task.error = null;
    ledger.save(task, restart ? 'resume' : 'start', task.checkpoint ?? 'new');
    await reconcile(ledger, task, io, signal);
    const nodes = steps.map(step => toolStep(step, defineTool({ name: step, description: `Reconcile ${step}`,
      inputSchema: { type: 'object' },
      async execute() {
        try {
          await perform(ledger, task, step, io, signal);
          return { step, key: operationKey(task, step) };
        } catch (error) {
          reason = failure(error, signal);
          throw new Stop(reason);
        }
      },
    }), { failOnError: true }));
    const app = new OmegaApp({ journal: { store: journal, runId: task.runId, epochId: ledger.worker } });
    // Omega takes over a stopped synchronous thread. Fresh journal epochs never authorize replay:
    // every node first consults the cross-epoch intent ledger and the independent effect adapter.
    const checkpointer = createWorkflowCheckpointer({ store, durability: 'sync', maxCheckpoints: 32 });
    const workflow = defineWorkflow({ name: 'NightGuard recovery', version: '1', steps: nodes });
    const run = await app.runWorkflow(workflow, { runId: task.runId, taskId: task.taskId },
      { threadId, checkpointer, maxConcurrency: 1, signal });
    if (run.status !== 'succeeded' || !task.done.draft) throw new Stop(reason ?? 'checkpoint');
    const [saved] = await store.listByThread(threadId, { limit: 1 });
    if (!saved || saved.status !== 'succeeded') throw new Stop('checkpoint');
    const [final] = await workflowStateHistory(store, saved.id, { limit: 1 });
    if (final?.status !== 'succeeded') throw new Stop('checkpoint');
    task.workflow = saved.id;
    task.checkpoint = final.checkpointId;
    await reconcile(ledger, task, io, signal);
    task.status = task.liveDemo ? 'draft_reconciled' : 'completed';
    ledger.save(task, task.liveDemo ? 'draft_reconciled' : 'complete', final.checkpointId);
  } catch (error) {
    task.error = reason ?? failure(error, signal);
    task.status = task.error === 'approval' ? 'approval' : ['network', 'timeout', 'quota', 'shutdown'].includes(task.error)
      ? 'retry' : 'blocked';
    ledger.save(task, 'stop', task.error);
  }
}

// One lease covers the local coordinator. Explicit initialization is separate from every restart.
export async function recover(directory: string, io: Effects, options: { ttl?: number; signal?: AbortSignal } = {}) {
  const ttl = options.ttl ?? 60000;
  const ledger = new Ledger(directory, false, ttl);
  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  const signal = options.signal ? AbortSignal.any([shutdown.signal, options.signal]) : shutdown.signal;
  let timer: NodeJS.Timeout | undefined;
  let store: SqliteWorkflowRunStore | undefined;
  let journal: SqliteOmegaDurableTaskJournalStore | undefined;
  try {
    ledger.acquire();
    process.once('SIGTERM', stop);
    timer = setInterval(() => {
      try { ledger.heartbeat(); } catch { stop(); }
    }, Math.floor(ttl / 3));
    const tasks = ledger.list();
    io.assertScope?.(structuredClone(tasks));
    store = await SqliteWorkflowRunStore.open(ledger.path);
    journal = await SqliteOmegaDurableTaskJournalStore.open(ledger.path);
    for (const task of tasks) {
      if (signal.aborted) break;
      if (task.status === 'completed' || task.status === 'draft_reconciled' || task.status === 'blocked') continue;
      await runTask(ledger, store, journal, task, io, signal);
    }
    return ledger.list();
  } finally {
    process.off('SIGTERM', stop);
    clearInterval(timer);
    journal?.close();
    store?.close();
    ledger.close();
  }
}
