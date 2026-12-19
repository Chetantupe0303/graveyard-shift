import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { SqliteWorkflowRunStore, workflowStateHistory } from '@future-agi/omega-core';
import { isDeepStrictEqual } from 'node:util';
import { observe, recoveryBranch, recoverySeed } from '../packages/shared/dist/phase2/demo.js';
import { demo, GitHubQuotaError } from '../packages/shared/dist/phase2/sonar.js';
import { current } from '../packages/shared/dist/phase2/github.js';
import { initial, Ledger, Stop } from '../packages/shared/dist/phase4/state.js';
import { liveCommand, liveDirectory, liveEffects, reviewPublication, withReviewLease } from '../packages/shared/dist/phase4/live.js';
import { recover } from '../packages/shared/dist/phase4/recovery.js';

if (process.cwd() !== resolve(import.meta.dirname, '..')) throw new Error('Run from feature root');
const parsed = liveCommand.safeParse(process.argv.slice(2));
if (!parsed.success) throw new Error('Invalid Phase 4 command');
const command = parsed.data;
const [mode] = command;
const runId = mode === 'repair' ? randomUUID() : command[2];
let directory;
function emit(step, data) {
  const line = JSON.stringify({ utc: new Date().toISOString(), runId, step, ...data }) + '\n';
  if (directory) appendFileSync(join(directory, 'events.jsonl'), line, { mode: 0o600, flush: true });
  process.stdout.write(line);
}
function interrupt(point) {
  emit('kill_before_ack', { point, pid: process.pid });
  process.kill(process.pid, 'SIGKILL');
  throw new Error('termination not delivered');
}
async function trace(taskId) {
  const ledger = new Ledger(directory);
  try {
    const lease = ledger.db.prepare('SELECT fence, expires FROM lease').get();
    const audit = ledger.db.prepare('SELECT utc,fence,event,detail FROM audit ORDER BY seq LIMIT 64').all();
    const store = await SqliteWorkflowRunStore.open(ledger.path);
    try {
      const [workflow] = await store.listByThread(`recovery:${taskId}`, { limit: 1 });
      if (workflow?.input.input.runId !== runId) throw new Stop('conflict');
      const [last] = await workflowStateHistory(store, workflow.id, { limit: 1 });
      emit('trace', { taskId, lease, audit, workflow: workflow.id, status: workflow.status,
        checkpoint: last.checkpointId, next: last.nextNodeIds });
    } finally { store.close(); }
  } finally { ledger.close(); }
}
async function main() {
  let taskId = command[1];
  if (mode === 'repair') {
    const [, pr, sha] = command;
    if (sha === demo.base) throw new Stop('invalid');
    const issue = await recoverySeed(pr, sha, emit);
    const input = { route: 'demo', pr, sha, issue };
    taskId = initial(input, runId, true).taskId;
    directory = liveDirectory(taskId);
    mkdirSync(directory, { mode: 0o700 });
    const ledger = new Ledger(directory, true);
    try {
      ledger.acquire();
      ledger.enqueue(input, runId, true);
      emit('admitted', { taskId, pr, sha, issue, branch: recoveryBranch });
    } finally { ledger.close(); }
  } else directory = liveDirectory(taskId);
  if (mode === 'trace') return trace(taskId);
  if (mode === 'review-push') await reviewPublication(directory, taskId, runId, command[3]);
  const permission = mode === 'publish' ? { mode, reviewed: command[3] } : { mode: mode === 'repair' ? mode : 'reconcile' };
  const io = liveEffects(runId, taskId, permission, emit, interrupt);
  if (mode === 'observe') {
    const result = await withReviewLease(directory, async ledger => {
      const [task] = ledger.list();
      if (task?.status !== 'draft_reconciled' || task.runId !== runId) throw new Stop('conflict');
      const seen = await io.inspect(task, new globalThis.AbortController().signal);
      if (!isDeepStrictEqual(seen.done, task.done)) throw new Stop('conflict');
      const status = await observe(task.input, task.done.commit, emit, recoveryBranch);
      return { status, sha: task.done.commit };
    });
    emit(result.status, { taskId, sha: result.sha });
    return;
  }
  const [task] = await recover(directory, io, { ttl: 120000 });
  if (!task || task.runId !== runId || task.taskId !== taskId) throw new Stop('conflict');
  emit('result', { taskId, status: task.status, error: task.error, attempts: task.attempts,
    done: task.done, workflow: task.workflow, checkpoint: task.checkpoint });
  if (task.status !== 'draft_reconciled') process.exitCode = 1;
  else await current({ pr: task.input.pr, branch: recoveryBranch, sha: task.done.commit }, demo, 2);
}
try { await main(); } catch (error) {
  emit('stopped', { reason: error instanceof Stop ? error.reason : error instanceof GitHubQuotaError ? 'quota'
    : error.name === 'ZodError' ? 'invalid' : error.message === 'lease busy' ? 'lease_busy' : 'unavailable' });
  process.exitCode = 1;
}
