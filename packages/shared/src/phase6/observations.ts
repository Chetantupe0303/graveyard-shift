import type { snapshot } from './journal.js';

// Summarize only completed, validated reads. A start, heartbeat, deadline or
// post-deadline reconciliation never contributes time. This is not certification
// of unattended operation: that also needs independent host/operator evidence.
export function observations({ state, events, mode }: ReturnType<typeof snapshot>) {
  let attempts = 0;
  let completed = 0;
  let pending = false;
  let first: number | undefined;
  let last: number | undefined;
  let longestMs = 0;
  let previous = events[0];
  const end = state.start + state.policy.runtimeMs;
  for (const event of events) {
    if (event.mode !== mode || event.shiftId !== state.id) throw new Error('foreign observation');
    if (event.type === 'poll') {
      attempts++;
      pending = true;
    }
    if (event.type === 'resumed' || event.type === 'paused' || event.type === 'backoff' || previous?.fence !== event.fence) {
      pending = false;
      first = undefined;
    }
    if (event.type === 'idle' || event.type === 'queued') {
      const time = Date.parse(event.utc);
      if (!pending || !event.poll || previous?.type !== 'poll' || time < state.start || time >= end) {
        throw new Error('invalid observation');
      }
      // Do not bridge a missed interval, even if a suspended host kept its PID.
      if (first === undefined || last === undefined || time - last > state.policy.pollMs * 2) first = time;
      last = time;
      longestMs = Math.max(longestMs, time - first);
      completed++;
      pending = false;
    }
    previous = event;
  }
  if (attempts !== state.polls) throw new Error('poll count mismatch');
  const cleanExit = mode === 'live' && completed > 0 && !pending && state.polled && !state.failures &&
    ['drained', 'deadline', 'poll_limit', 'task_limit'].includes(state.status) &&
    !state.jobs.some(job => ['inflight', 'queued', 'blocked'].includes(job.state));
  return { completed, unconfirmed: attempts - completed, longestObservedSpanMs: longestMs, cleanExit };
}
