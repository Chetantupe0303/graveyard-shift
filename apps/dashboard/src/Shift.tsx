import { useState } from 'react';
import { Download } from 'lucide-react';
import { Log } from './Activity.js';
import type { Watch } from './contracts.js';
import { elapsed, Facts, Hint, human, short, stamp, Stats } from './ui.js';

export function Queue({ data }: { data: Watch }) {
  const { tasks, metrics } = data.report;
  const [filter, setFilter] = useState('');
  const visible = tasks.filter(t => t.state.includes(filter) || t.taskId.includes(filter) || t.issue.includes(filter));
  return <section className="panel"><div className="heading"><h2>Repair queue</h2><small>{metrics.queueDepth} pending</small></div>
    <label>Filter by state, task or issue hash<input type="search" value={filter} onChange={e => setFilter(e.target.value.trim().toLowerCase())}/></label>
    {visible.map(t => <details key={t.taskId}><summary><code>{short(t.taskId)}</code><strong>{human(t.state)}</strong><small>{t.attempts} attempts</small></summary>
      <Facts rows={[[ 'Task', t.taskId], ['Issue SHA-256', t.issue], ['Run', t.runId], ['Action', t.decision ?? 'Unresolved']]}/>
      <Log title="Task replay" events={data.events.filter(e => e.taskId === t.taskId)}/></details>)}
    {!visible.length && <Hint>{tasks.length ? 'No matching records.' : 'No tasks admitted. This does not mean zero repository debt.'}</Hint>}
    <p>Issue keys and source are private. Only reviewed historical edits are available in the code inspector.</p>
  </section>;
}
export function Pressure({ data }: { data: Watch }) {
  const samples = data.events.slice(-60);
  const peak = Math.max(...samples.map(e => e.queueDepth));
  const [seq, select] = useState<number>();
  const chosen = samples.find(e => e.seq === seq) ?? samples.at(-1)!;
  const x = (i: number) => 8 + i * 784 / Math.max(1, samples.length - 1);
  const y = (n: number) => 92 - n * 82 / Math.max(1, peak);
  const path = samples.map((e, i) => `${i ? 'H' : 'M'}${x(i)}${i ? 'V' : ' '}${y(e.queueDepth)}`).join(' ');
  return <section className="panel"><div className="heading"><h2>Queue depth</h2><small>Last {samples.length} events · peak {peak}</small></div>
    <svg viewBox="0 0 800 105" className="trace" aria-hidden="true">
      <path d="M8 10H792 M8 51H792 M8 92H792" stroke="#3c5067" strokeDasharray="4 6"/>
      <path d={path} stroke="#56F2C4" strokeWidth="2" fill="none"/>
      <circle cx={x(samples.indexOf(chosen))} cy={y(chosen.queueDepth)} r="6" fill="#FFBF69"/>
    </svg>
    <label>Inspect event · sequence order, not wall time
      <input type="range" min={0} max={samples.length - 1} disabled={samples.length < 2} value={samples.indexOf(chosen)}
        aria-valuetext={`Event ${chosen.seq}, queue ${chosen.queueDepth}`} onChange={e => select(samples[e.target.valueAsNumber]!.seq)}/></label>
    <div className="step" aria-live="polite">#{chosen.seq} · {stamp(chosen.utc)} · {chosen.agent} / {chosen.step} · {chosen.queueDepth} pending</div>
  </section>;
}
export function Summary({ data }: { data: Watch }) {
  const { report: r, policy } = data;
  const m = r.metrics;
  const distribution = [
    ['Pending', m.queueDepth], ['Awaiting review', r.tasks.filter(t => t.state === 'approval').length],
    ['Locally verified', m.locallyVerified], ['Blocked', m.failedTasks], ['Rejected', r.tasks.filter(t => t.state === 'rejected').length],
  ] as const;
  return <section className="panel intelligence"><div className="heading"><h2>Shift outcomes</h2><small>{stamp(r.observedThroughUtc)} · SQLite</small></div>
    <div className="budget-line">
      <label>Observed · {elapsed(r.runtimeMs)} / {elapsed(policy.runtimeMs)}<progress value={r.runtimeMs} max={policy.runtimeMs}/></label>
      <label>Polls · {m.polls} / {policy.maxPolls} · {m.idlePolls} idle<progress value={m.polls} max={policy.maxPolls}/></label>
      <div><small>Latest eligible / total admitted</small><strong>{m.latestEligible ?? 'Unknown'} / {r.issuesAdmitted}</strong></div>
    </div>
    {r.tasks.length > 0 && <div className="distribution"><svg viewBox={`0 0 ${r.tasks.length} 1`} preserveAspectRatio="none" aria-hidden="true">
      {distribution.map(([label, count], i) => <rect key={label} x={distribution.slice(0,i).reduce((sum, n) => sum + n[1], 0)} width={count} height="1"/>)}
    </svg>{distribution.map(([label, count]) => <small key={label}>{label} · {count}</small>)}</div>}
    <Stats rows={[[ 'Pending', m.queueDepth], ['Tasks returned', r.tasks.filter(t => !['queued', 'inflight'].includes(t.state)).length],
      ['Local checks passed', m.locallyVerified], ['Rejected', m.rejected], ['Blocked tasks', m.failedTasks], ['Recoveries', m.recoveries]]}/>
    <div className="safety-strip"><strong>{policy.mode} · {human(r.status)}{r.pauseRequested ? ' · pause requested' : ''}</strong><span>Lease · {m.worker}</span><span>Hosted gate · {r.qualityGate ?? 'Not recorded'}</span><span>Measured cost · {r.measuredCostMicros ?? 'Unknown'}</span></div>
    <details><summary>Metric definitions &amp; scheduler details</summary><Facts rows={[[ 'Scheduled UTC', stamp(r.scheduledUtc)], ['Verified deliveries', r.verifiedDeliveries],
      ['Measured cost (µunits)', r.measuredCostMicros], ['Observed through', stamp(r.observedThroughUtc)]]}/>
    <p>Observed time excludes pause and restart gaps. For a watch, only the longest continuous span between confirmed readings counts. Bars compare recorded runtime and polls to configured limits, not expected completion. Latest eligible is the last worker intake, not all Sonar issues. Admitted is the number of distinct tasks. Pending includes queued and in-flight work. Returned tasks include approval, blocked and rejected outcomes. Recoveries count resumes after interruption, not planned pauses.</p></details>
  </section>;
}
function download(data: Watch, journal: boolean) {
  const file = journal ? data.events.map(e => JSON.stringify(e) + '\n').join('') : JSON.stringify(data.report, null, 2);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([file], { type: 'application/octet-stream' }));
  link.download = `${data.report.mode}-${data.report.id}.${journal ? 'jsonl' : 'json'}`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
export function Briefing({ data }: { data: Watch }) {
  const { report: r } = data;
  const m = r.metrics;
  return <><section className="panel briefing"><small>{r.endedUtc ? 'SHIFT CLOSED' : 'INTERIM REPORT'} · {r.mode} journal</small>
    <h2>Good morning.</h2><p>{r.repository} · {r.base}</p>
    {r.watch ? <><h3>Read-only Omega watch · {r.watch.completed} completed · {r.watch.unconfirmed} unconfirmed</h3>
      <p>Last confirmed main gate: {r.watch.latest?.gate ?? 'Unknown'} · {r.watch.latest?.total ?? 'Unknown'} unresolved.
        {' '}{r.watch.regressions} regressions · {r.watch.failedGates} failed gate observations.</p>
      <p>Longest observed interval: {elapsed(r.watch.longestObservedSpanMs)}. No model calls, repairs or remote writes.</p></> :
      <h3>{r.issuesAdmitted} admitted · {m.locallyVerified} locally verified · {r.remainingDebt.length} unresolved</h3>}
    <p>{m.verificationFailures} failed verifications. {m.failedTasks} blocked tasks. {r.skipped.length} skipped. {m.recoveries} interrupted runs resumed.</p>
    {!r.watch && <Hint>{r.pullRequestsCreated.length} pull requests created. No hosted gate recorded. A local repair still needs human review.</Hint>}
    <Facts rows={[[ 'Shift', r.id], ['Scheduled', stamp(r.scheduledUtc)], ['Started', stamp(r.startedUtc)], ['Ended', stamp(r.endedUtc)],
      ['Observed runtime', elapsed(r.runtimeMs)], ['Latest eligible / skipped at admission', `${m.latestEligible ?? 'Unknown'} / ${m.skippedAtAdmission ?? 'Unknown'}`],
      ['Polls / idle', `${m.polls} / ${m.idlePolls}`], ['Verifier failures', r.verificationFailures.join(', ') || 'None recorded'],
      ['Measured cost (µunits)', r.measuredCostMicros], ['Measured tokens', r.measuredTokens], ['Estimated minutes saved', r.estimatedMinutesSaved]]}/>
    <h3>Decisions & remaining debt</h3>
    {r.tasks.map(t => <p key={t.taskId}><code>{short(t.issue)}</code> · {human(t.state)} · {t.decision ?? 'Unresolved'}</p>)}
    {r.watch ? <p>Review changes and gaps in the journal. Monitoring never admits repair tasks.</p> :
      !r.tasks.length && <p>No admitted tasks. Repository-wide debt is unknown.</p>}
    <div className="actions"><button onClick={() => download(data, false)}><Download/>Report JSON</button><button onClick={() => download(data, true)}><Download/>Events JSONL</button></div>
    <small>Private exports · review before sharing</small>
  </section><Log events={data.events}/></>;
}
export function Safety({ data, ready }: { data: Watch | undefined; ready: boolean }) {
  const r = data?.report;
  const p = data?.policy;
  return <div className="columns"><section className="panel"><h2>Runtime health</h2>
    <div className="health"><strong>API · up at connection</strong><span>SQLite · {ready ? 'ready at connection' : 'unavailable'}</span></div>
    {!ready && <Hint alert>Readiness or shift listing failed. Missing storage, permissions or schema mismatch can prevent access. Check the private ledger and refresh. Never replace or reinitialize existing records.</Hint>}
    {!data && <p>No shift selected. Check the selector for instrumented shifts. Without a journal there are no worker, timing or budget readings. Reviewed historical receipts are separate.</p>}
    {data && <><h3>{human(data.report.status)} · {data.report.metrics.worker} lease</h3>
      <p>Failure circuit · {data.report.status === 'circuit_open' ? 'Open' : 'Not tripped'} · {data.failures} / {data.policy.maxFailures} consecutive failures</p>
      <details><summary>Schedule, retry and execution limits</summary><Facts rows={[[ 'Worker', r?.metrics.worker],
      ['Mode', p?.mode], ['Interval', p && `${p.pollMs} ms`], ['Due marker', data && stamp(new Date(data.due).toISOString())],
      ['Polls / limit', p && r && `${r.metrics.polls} / ${p.maxPolls}`], ['Runtime limit', p && elapsed(p.runtimeMs)],
      ['Task ceiling', p?.maxTasks], ['Attempts per task', p?.maxAttempts], ['Concurrency', p?.concurrency],
      ['Retry / backoff', r && `${r.metrics.retries} / ${r.metrics.backoffs}`], ['Consecutive failures / trip', data && `${data.failures} / ${data.policy.maxFailures}`],
      ['Measured cost (µunits)', r?.measuredCostMicros], ['Measured tokens', r?.measuredTokens]]}/></details></>}
    <h3>Two different repair scopes</h3><p><b>S1854</b> · The scheduler accepts only eligible dead assignments in the pinned foundation file. A grant is a separate decision.</p>
    <p><code>S7773</code> · The historical numeric guard was a controlled repair in nightguard-demo. It is not eligible for the scheduler.</p>
  </section><section className="panel"><h2>Safety control center</h2><p>Reservations against configured ceilings, not measured usage.</p>
    {p && r ? (['requests', 'tokens', 'costMicros'] as const).map(key => <label key={key}>{key} · {r.reserved[key]} / {p.budget[key]}
      {p.budget[key] > 0 && <meter value={r.reserved[key]} max={p.budget[key]}/>}</label>) : <Hint>Budgets require a selected shift.</Hint>}
    <h3>Operator boundaries</h3><ul><li>Read-only console. No grants, execution, publication or merges.</li>
      <li>Shift scope: pinned foundation base, TypeScript S1854 only. Protected paths are off limits.</li>
      <li>Plan by default. One preauthorized repair requires an exact plan, a valid lease and bounded Tirion calls.</li>
      <li>Conflicts stop work. Unknown or stale candidate checks block delivery.</li></ul>
    <small>Phase 5 policy · a higher budget grants no authority</small>
  </section></div>;
}
