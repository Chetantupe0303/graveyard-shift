import { randomUUID } from 'node:crypto';
import { foundation, identify, type Shift } from '../../packages/shared/src/phase5/policy.js';
import type { Line } from '../../packages/shared/src/phase6/events.js';
import { morning } from '../../packages/shared/src/phase6/report.js';
import { watch } from '../../apps/dashboard/src/contracts.js';

// Synthetic browser contract only. Never loaded by the production bundle or API.
export function sample(status: 'active' | 'paused' | 'blocked' = 'blocked') {
  const id = randomUUID();
  const runId = randomUUID();
  const key = 'private-fixture-issue';
  const taskId = identify(key);
  const start = Date.parse('2026-01-01T01:00:00Z');
  const quote = { requests: 3, tokens: 1500, costMicros: 90 };
  const state: Shift = { id, status, start, last: start + 20000, polls: 1, polled: true, due: start + 30000,
    failures: 0, quote, jobs: [{ key, taskId, attempts: 1, runId, state: status === 'blocked' ? 'blocked' : 'inflight' }],
    policy: { ...foundation, mode: 'continuous', runtimeMs: 3600000, pollMs: 30000, maxPolls: 10, maxTasks: 1,
      maxAttempts: 1, maxFailures: 2, concurrency: 1, budget: quote } };
  const events: Line[] = Array.from({ length: 21 }, (_, i) => {
    const seq = i + 1;
    const role = i === 19;
    const type = i === 0 ? 'scheduled' : i === 1 ? 'poll' : role ? 'role' : i === 20 ? status : 'idle';
    return { version: 1, seq, utc: new Date(start+i*1000).toISOString(), shiftId: id, mode: 'simulated', type,
      status: i === 20 ? status : 'active', fence: 1, taskId: role ? taskId : null, runId: role ? runId : null,
      attempt: role ? 1 : null, correlationId: `${id}:${seq}`, agent: role ? 'verifier' : 'coordinator',
      step: role ? 'review' : type, durationMs: role ? 15 : null, poll: null, stage: role ? 'BLOCKED' : null,
      queueDepth: role ? 1 : 0, evidence: `shift_events:${seq}` };
  });
  const report = morning({ events, state, mode: 'simulated', healthy: status === 'active', heartbeat: null, pauseRequested: false });
  const value = watch.parse({ events, report, policy: state.policy, failures: state.failures, due: state.due });
  const journal = { mode: report.mode, shifts: [{ id, status, updatedUtc: report.observedThroughUtc, scheduledUtc: report.scheduledUtc }] };
  return { id, value, journal };
}
