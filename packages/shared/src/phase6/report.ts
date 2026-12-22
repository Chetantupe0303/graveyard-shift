import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { observations } from './observations.js';
import type { snapshot } from './journal.js';

const utc = (ms: number) => new Date(ms).toISOString();
function surveillance(data: ReturnType<typeof snapshot>) {
  const { state, events } = data;
  const readings = events.flatMap(e => e.poll?.observation ? [e.poll.observation] : []);
  if (!isDeepStrictEqual(readings.at(-1), state.lastWatch)) throw new Error('watch receipt mismatch');
  if (!state.watchHead) return {};
  return { watch: { coordinator: state.watchHead, ...observations(data), latest: state.lastWatch ?? null,
    regressions: readings.filter(r => r.change === 'regression').length,
    failedGates: readings.filter(r => r.gate === 'ERROR').length,
    changed: readings.filter(r => r.change === 'changed').length } };
}
export function morning(data: ReturnType<typeof snapshot>) {
  const { state, events, mode, healthy, heartbeat, pauseRequested } = data;
  const { id, jobs, policy, status } = state;
  const terminal = status !== 'active' && status !== 'paused';
  const end = terminal ? state.last : null;
  const started = events.find(event => event.type === 'poll');
  let runtimeMs = 0;
  let recoveries = 0;
  let resumed = 0;
  let since = started ? Date.parse(started.utc) : null;
  let previous = events[0]!;
  for (const event of events) {
    const time = Date.parse(event.utc);
    if (event.type === 'resumed') {
      if (previous.type === 'paused') resumed++;
      else recoveries++;
      if (since !== null && since <= time) {
        runtimeMs += Math.max(0, Date.parse(previous.utc) - since);
        since = time;
      }
    }
    previous = event;
  }
  // Report observed spans only. Exclude time before the first actual poll and
  // all unobserved pause/crash gaps. A stale worker does not accrue wall time.
  const lastObserved = Math.max(state.last, heartbeat ?? 0);
  if (since !== null) runtimeMs += Math.max(0, lastObserved - since);
  const verified = events.filter(event => event.agent === 'verifier');
  const verificationFailures = verified.filter(event => event.stage === 'BLOCKED' || event.stage === 'FAILED');
  const count = (type: string) => events.filter(event => event.type === type).length;
  const attempts = jobs.reduce((total, job) => total + job.attempts, 0);
  const repaired = jobs.filter(job => job.state === 'publication_required');
  const blocked = jobs.filter(job => job.state === 'blocked');
  const pending = jobs.filter(job => ['queued', 'inflight'].includes(job.state));
  const skipped = jobs.filter(job => job.state === 'rejected' || (terminal && !job.attempts));
  const latestPoll = events.findLast(event => event.poll)?.poll;
  const metrics = { queueDepth: pending.length, locallyVerified: repaired.length, failedTasks: blocked.length,
    latestEligible: latestPoll?.eligible ?? null, skippedAtAdmission: latestPoll?.skipped ?? null,
    rejected: count('rejected'), retries: jobs.reduce((n, j) => n + Math.max(0, j.attempts - 1), 0),
    backoffs: count('backoff'), recoveries, resumed, polls: state.polls, idlePolls: count('idle'),
    worker: status !== 'active' ? 'inactive' : healthy ? 'healthy' : 'stale',
    verificationLatencyMs: verified.map(event => event.durationMs), verificationFailures: verificationFailures.length };
  // External identifiers are not trusted log text. Keep a deterministic reference
  // that operators can join to the private job without disclosing the raw key.
  const tasks = jobs.map(job => ({ taskId: job.taskId, issue: createHash('sha256').update(job.key).digest('hex'),
    state: job.state, attempts: job.attempts,
    runId: job.runId ?? null, decision: job.state === 'approval' ? 'review plan or risk' :
      job.state === 'publication_required' ? 'review local repair; publication requires separate approval' :
      job.state === 'blocked' ? 'investigate; do not replay' : null }));
  const summary = surveillance(data);
  // A watch earns only its longest uninterrupted span between confirmed receipts.
  // Scheduler activity, including the final wait until the deadline, is not evidence.
  const observedThroughUtc = summary.watch ? events.findLast(event => event.poll?.observation)?.utc ?? null : utc(lastObserved);
  return { ...summary, id, mode, status, pauseRequested, scheduledUtc: utc(state.start), startedUtc: started?.utc ?? null,
    endedUtc: end === null ? null : utc(end), observedThroughUtc, runtimeMs: summary.watch?.longestObservedSpanMs ?? runtimeMs,
    repository: policy.repository, base: policy.base, tasks, metrics,
    issuesAdmitted: tasks.length, skipped: skipped.map(job => job.taskId), blocked: blocked.map(job => job.taskId),
    remainingDebt: tasks.map(task => task.issue), verificationFailures: verificationFailures.map(event => event.evidence),
    // Phase 5 has no delivery capability. Never join unrelated historical PR evidence by issue alone.
    pullRequestsCreated: [], qualityGate: null, verifiedDeliveries: 0,
    estimatedMinutesSaved: null, measuredCostMicros: null, measuredTokens: null,
    reserved: { requests: attempts * state.quote.requests, tokens: attempts * state.quote.tokens,
      costMicros: attempts * state.quote.costMicros },
    evidence: `/shifts/${id}/events.jsonl` };
}
export type Report = ReturnType<typeof morning>;
export function markdown(report: Report) {
  const m = report.metrics;
  const label = report.mode === 'simulated' ? 'SIMULATED — not live evidence' : 'Live journal';
  return [`# NightGuard morning report · ${report.status}`, '', `**${label}** · \`${report.id}\``, '',
    `Repository: \`${report.repository}\` at \`${report.base}\``,
    `- UTC: ${report.startedUtc ?? 'not started'} → ${report.endedUtc ?? 'not ended'} (scheduled ${report.scheduledUtc})`,
    `- Observed runtime: ${report.runtimeMs} ms excluding gaps; through ${report.observedThroughUtc ?? 'not observed'}`,
    `- Worker: ${m.worker}; pause requested: ${report.pauseRequested ? 'yes' : 'no'}`,
    `- Polls: ${m.polls} (${m.idlePolls} idle); retries: ${m.retries}; backoffs: ${m.backoffs}`,
    `- Interrupted runs resumed: ${m.recoveries}; planned resumes: ${m.resumed}`,
    `- Latest eligible findings: ${m.latestEligible ?? 'unknown'}; skipped at admission: ${m.skippedAtAdmission ?? 'unknown'}`,
    `- Admitted: ${report.issuesAdmitted}; queue: ${m.queueDepth}; blocked: ${m.failedTasks}; skipped: ${report.skipped.length}`,
    `- Locally repaired and verified: ${m.locallyVerified}; verification failures: ${m.verificationFailures}`,
    `- Verifier latency (ms): ${m.verificationLatencyMs.join(', ') || 'not observed'}`,
    ...(report.watch ? [
      `- Read-only Omega watch at \`${report.watch.coordinator}\`: scout → verifier. No model calls, repairs or remote writes.`,
      `- Completed: ${report.watch.completed}; unconfirmed: ${report.watch.unconfirmed}; longest continuous observation: ${report.watch.longestObservedSpanMs} ms.`,
      `- Last confirmed main gate: ${report.watch.latest?.gate ?? 'unknown'}; unresolved: ${report.watch.latest?.total ?? 'unknown'}.`,
      `- Regressions: ${report.watch.regressions}; changed snapshots: ${report.watch.changed}; failed gate observations: ${report.watch.failedGates}.`,
      '- Review changes, failed gates and any unconfirmed intervals in the journal. No repair or qualification inferred.',
    ] : ['- PRs created: 0; hosted quality gate: not observed; verified deliveries: 0.']),
    '- Measured cost and tokens: unavailable. Estimated effort saved: unavailable.',
    `- Reserved (not spent): ${report.reserved.requests} requests, ${report.reserved.tokens} tokens, ${report.reserved.costMicros} cost microunits.`,
    '', '## Remaining debt and decisions', '',
    ...report.tasks.map(task => `- Issue SHA-256 \`${task.issue}\` · ${task.state} · ${task.attempts} attempt(s) · \`${task.taskId}\` — ${task.decision ?? 'unresolved'}`),
    ...(report.tasks.length ? [] : ['No tasks admitted. This does not establish zero repository debt.']),
    '', `[Sanitized event evidence](${report.evidence})`, ''].join('\n');
}
