import { lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { inspectDemoSeed } from '../phase2/demo-local.js';
import { supervisedSeed } from '../phase2/demo.js';
import { scope, type Frame } from './contracts.js';
import type { Approve } from './roles.js';
import type { inspectTask } from './workflow.js';

type Saved = Awaited<ReturnType<typeof inspectTask>>;
export type ProbeParent = Readonly<{ runId: string; taskId: string; omegaRunId: string; checkpointId: string }>;
export type ProbeApproval = (operation: Parameters<Approve>[0] & ProbeParent &
  Readonly<{ pr: 5; previousCalls: 2; action: 'retry_failed_probe' }>) => boolean;

function requireFailedProbe(pending: Frame, failed: Frame) {
  const [risk, probe] = failed.calls;
  const states = failed.history.map(entry => entry.state);
  if (failed.state !== 'FAILED' || failed.reason !== 'operation_failed' || failed.attempts !== 1 ||
      failed.calls.length !== 2 || risk?.status !== 'succeeded' || risk.exit !== 0 ||
      probe?.status !== 'failed' || probe.exit !== 1 || failed.history.at(-1)?.role !== 'tirion' ||
      !isDeepStrictEqual(states, ['DISCOVERED', 'TRIAGED', 'NEEDS_APPROVAL', 'TRIAGED', 'PLANNED', 'REPAIRING', 'FAILED'])) {
    throw new Error('not a failed probe');
  }
  if (pending.state !== 'NEEDS_APPROVAL' || pending.reason !== 'operator_required' || pending.attempts || pending.calls.length ||
      pending.runId !== failed.runId || !pending.plan || !pending.finding || !isDeepStrictEqual(pending.plan, failed.plan) ||
      !isDeepStrictEqual(pending.finding, failed.finding) || !isDeepStrictEqual(pending.history, failed.history.slice(0, 3)) ||
      [pending, failed].some(item => item.digest || item.publication || item.proof || item.report !== undefined)) {
    throw new Error('ambiguous retry plan');
  }
}

function requireMarker(path: string, expected: string) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size !== Buffer.byteLength(expected) ||
      realpathSync(path) !== path || readFileSync(path, 'utf8') !== expected) throw new Error('reservation mismatch');
}

// Internal supervised capability only. No CLI, scheduler grant or workflow input
// can supply the approval. A crash after exclusive creation consumes this retry.
export function reserveProbeRetry(pending: Frame, saved: Saved, parent: ProbeParent, approve: ProbeApproval) {
  const { item, omegaRunId, checkpoints: [latest] } = saved;
  const { taskId, runId, request } = item;
  if (request.route !== 'demo' || request.pr !== 5 || request.sha !== supervisedSeed ||
      latest?.status !== 'succeeded' || latest.nextNodeIds.length ||
      !isDeepStrictEqual(parent, { runId, taskId, omegaRunId, checkpointId: latest.checkpointId })) {
    throw new Error('retry identity drift');
  }
  requireFailedProbe(pending, item);
  const file = (suffix: string) => resolve('runs', `${taskId}.${suffix}`);
  const marker = file('probe-retry.attempt');
  const operation = Object.freeze({ runId, taskId, omegaRunId, checkpointId: latest.checkpointId,
    action: 'retry_failed_probe' as const, previousCalls: 2 as const, maxRequests: 3 as const, pr: 5 as const,
    issue: request.issue, parent: request.sha, base: item.base, branch: scope(request).local });
  const link = JSON.stringify(operation);
  const reconcile = () => {
    requireMarker(file('attempt'), runId);
    for (const suffix of ['sha256', 'initializer.sha256', 'retry.attempt', 'recover.attempt']) {
      if (lstatSync(file(suffix), { throwIfNoEntry: false })) throw new Error('conflicting repair evidence');
    }
    inspectDemoSeed(request);
  };
  reconcile();
  if (lstatSync(marker, { throwIfNoEntry: false })) throw new Error('retry already reserved');
  if (approve(operation) !== true) throw new Error('retry not authorized');
  writeFileSync(marker, link, { flag: 'wx', mode: 0o600 });
  return (current: Frame) => {
    if (current.runId !== runId || current.taskId !== taskId || !isDeepStrictEqual(current.plan, pending.plan) ||
        !isDeepStrictEqual(current.finding, pending.finding)) throw new Error('retry plan drift');
    requireMarker(marker, link);
    reconcile();
  };
}
