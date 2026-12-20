import { isDeepStrictEqual } from 'node:util';
import { verifyBase } from '../phase2/github.js';
import { discover, identifier, withReadGuard } from '../phase2/sonar.js';
import { approvePlan, inspectTask, start } from '../phase3/workflow.js';
import { independentReview } from '../phase3/roles.js';
import type { Frame } from '../phase3/contracts.js';
import { authorization } from './grants.js';
import { batch } from './policy.js';
import { runShift, type Worker } from './shift.js';
import { instruction, type Instruction } from './store.js';

// Without an independent grant scheduling permits only reading and planning.
function decision(item: Frame) {
  const { taskId, runId } = item;
  if (!item.calls.length && !item.attempts) {
    if (item.state === 'NEEDS_APPROVAL' && item.reason === 'operator_required' && item.plan) {
      return { taskId, runId, state: 'approval' };
    }
    if (item.state === 'REJECTED') return { taskId, runId, state: 'rejected' };
  }
  return { taskId, runId, state: 'blocked' };
}
const request = (key: string) => ({ route: 'foundation', issue: identifier.parse(key) }) as const;
async function inspect(key: string, signal: AbortSignal) {
  signal.throwIfAborted();
  return decision((await inspectTask(request(key))).item);
}
export const monitor: Worker = {
  quote: { requests: 0, tokens: 0, costMicros: 0 },
  async poll(signal) {
    signal.throwIfAborted();
    await verifyBase();
    signal.throwIfAborted();
    return (await discover()).eligible;
  },
  async work(key, signal) {
    signal.throwIfAborted();
    try {
      return decision((await start(request(key), { signal })).item);
    } catch (error) {
      // A prior shift might already have planned this exact base and issue.
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      return inspect(key, signal);
    }
  },
  inspect,
};

export function runMonitor(input: Instruction, external?: AbortSignal, mode: 'live' | 'simulated' = 'live') {
  if (mode === 'live' && (process.env['VITEST'] !== undefined || process.env['NODE_ENV'] === 'test')) {
    throw new Error('test environment cannot produce live evidence');
  }
  const command = instruction.parse(input);
  return runShift(command, store => {
    const grant = authorization(store, command);
    if (!grant) return monitor;
    const { selected, plan, runId, quote, completed } = grant;
    function handoff(item: Frame) {
      if (item.runId !== runId || item.taskId !== plan.taskId || !isDeepStrictEqual(item.finding, plan.finding)) {
        throw new Error('plan drift');
      }
      if (item.state === 'NEEDS_APPROVAL' && item.reason === 'publication_required' && item.digest &&
          item.report && completed()) return { taskId: item.taskId, runId, state: 'publication_required' };
      if (item.state === 'REJECTED' || item.reason === 'risk_review') {
        return { taskId: item.taskId, runId, state: item.state === 'REJECTED' ? 'rejected' : 'approval' };
      }
      return decision(item);
    }
    async function pollSelected(signal: AbortSignal) {
      const rows = batch.parse(await monitor.poll(signal)).filter(item => item.key === selected.issue);
      if (rows.length > 1 || (rows.length && !isDeepStrictEqual(rows[0], plan.finding))) throw new Error('finding drift');
      return rows;
    }
    return {
      quote, poll: pollSelected,
      async observeAfterRepair(job, signal) {
        if (job.taskId !== plan.taskId || job.key !== selected.issue || job.runId !== runId ||
            job.attempts !== 1 || job.state !== 'publication_required') {
          throw new Error('handoff drift');
        }
        const check = () => {
          if (Date.now() >= grant.expires || !completed()) throw new Error('grant drift');
        };
        check();
        const rows = await withReadGuard(check, () => pollSelected(signal));
        check();
        return rows;
      },
      async work(key, signal) {
        if (key !== selected.issue || !grant.available()) throw new Error('unavailable authorization');
        const bound = grant.claim(signal);
        const result = await approvePlan(selected, runId, bound.approve, bound);
        return handoff(result.item);
      },
      async inspect(key, signal) {
        signal.throwIfAborted();
        if (key !== selected.issue) throw new Error('task drift');
        const { item } = await inspectTask(selected);
        const result = handoff(item);
        if (result.state === 'publication_required' && await independentReview(item) !== item.digest) {
          throw new Error('review drift');
        }
        return result;
      },
    };
  }, external, mode);
}
