import { AlertTriangle, CheckCircle2, Clock, Download, FileText, ShieldCheck, XCircle } from 'lucide-react';
import type { Archive, Watch } from './contracts.js';
import { shiftWindow } from './clock.js';
import { attestationLimit, attestedRuntime, formatCostDisplay, formatDurationCompact, formatRuntime, shiftState } from './orbitMath.js';
import { Facts, Hint, human, short, stamp } from './ui.js';

function download(data: Watch, journal: boolean) {
  const file = journal ? data.events.map(e => JSON.stringify(e) + '\n').join('') : JSON.stringify(data.report, null, 2);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([file], { type: 'application/octet-stream' }));
  link.download = `${data.report.mode}-${data.report.id}.${journal ? 'jsonl' : 'json'}`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function Morning({
  data,
  history,
  stale,
}: {
  stale: boolean;
  data: Watch | undefined;
  history: Archive | undefined;
}) {
  if (!data) {
    return (
      <div className="morning-shell">
        <header className="morning-hero">
          <div className="morning-meta">
            <span className="pill amber">Historical archive · no overnight shift selected</span>
            <span>{history ? '18 Dec 2026 · IST' : 'No data'}</span>
          </div>
          <h2>Morning briefing.</h2>
          <p className="morning-lead">
            No instrumented overnight shift is selected. Historical controlled demonstrations are shown below for reference only — they do not establish unattended qualification.
          </p>
        </header>
        {history ? (
          <div className="morning-columns">
            <section className="morning-col">
              <h3><CheckCircle2 size={16} aria-hidden="true" /> What happened</h3>
              <ul className="morning-list">
                <li><strong>Draft #{history.team.pr} (Handoffs):</strong> {history.handoffs.length} sequential Omega role handoffs completed on <code>{history.rule}</code> ({history.tests} demo tests passed).</li>
                <li><strong>Draft #{history.recovery.pr} (Recovery):</strong> Two controlled coordinator kills reconciled on one Omega workflow using {history.checkpoints.length} checkpoints.</li>
              </ul>
            </section>
            <section className="morning-col attention">
              <h3><AlertTriangle size={16} aria-hidden="true" /> What needs attention</h3>
              <ul className="morning-list">
                <li>Both historical drafts remain <strong>merge blocked</strong> due to missing automated Compute Engine task proof.</li>
                <li>No qualifying six-hour unattended live shift is attached to this view.</li>
              </ul>
            </section>
            <section className="morning-col">
              <h3><FileText size={16} aria-hidden="true" /> Supporting evidence</h3>
              <Facts rows={[['Demo repo', history.repository], ['Rule', history.rule], ['Draft #2 gate', `${history.team.gate} · ${history.team.resolution}`], ['Draft #3 gate', `${history.recovery.gate} · ${history.recovery.resolution}`]]} />
            </section>
          </div>
        ) : (
          <Hint alert>Neither a shift ledger nor reviewed historical receipts are currently available.</Hint>
        )}
      </div>
    );
  }

  const { report: r, policy } = data;
  const w = r.watch;
  const m = r.metrics;
  const cost = formatCostDisplay(r.measuredCostMicros, policy.budget.costMicros);
  const spanMs = w ? w.longestObservedSpanMs : r.runtimeMs;
  const unattended = attestedRuntime(data);

  const attentionItems: string[] = [];
  if (r.mode === 'simulated') attentionItems.push('Simulated fixture — does not count as live evidence or qualification.');
  if (w && !w.cleanExit) attentionItems.push('Clean exit was not achieved; review interrupted or pending polls before relying on this run.');
  if (w && w.unconfirmed > 0) attentionItems.push(`${w.unconfirmed} unconfirmed poll attempt(s) broke observation continuity.`);
  if (w && w.failedGates > 0) attentionItems.push(`${w.failedGates} failed SonarQube quality gate observation(s) recorded.`);
  if (w && w.regressions > 0) attentionItems.push(`${w.regressions} regression(s) detected relative to prior snapshots.`);
  if (m.verificationFailures > 0) attentionItems.push(`${m.verificationFailures} failed verification(s) recorded.`);
  if (m.failedTasks > 0) attentionItems.push(`${m.failedTasks} blocked task(s) require manual investigation.`);
  attentionItems.push(unattended === null ? 'Six-hour unattended live qualification remains pending.' : attestationLimit);
  if (r.tasks.some(t => t.state === 'approval' || t.state === 'publication_required')) {
    attentionItems.push('One or more tasks await explicit human review outside this read-only console.');
  }

  return (
    <div className="morning-shell">
      <header className="morning-hero">
        <div className="morning-meta">
          <span className={r.mode === 'simulated' ? 'pill amber' : unattended !== null ? 'pill mint' : 'pill outline'}>
            {r.mode === 'simulated' ? 'SIMULATED · not live evidence' : r.endedUtc ? 'Shift closed' : 'Interim report'}
          </span>
          <span className="mono">{r.repository} · {short(r.base)}</span>
          <span>{shiftWindow(r.scheduledUtc, policy.runtimeMs)}</span>
        </div>
        <div className="morning-head-row">
          <div>
            <small className="kicker">Morning intelligence / {short(r.id)}</small>
            <h2>Good morning.</h2>
            <p className="morning-lead">
              {w
                ? `${w.completed} of ${m.polls} observations confirmed. ${w.unconfirmed ? `${w.unconfirmed} unconfirmed. ` : ''}${w.cleanExit ? 'Clean exit recorded.' : 'No clean exit recorded.'} This read-only watch ran no repairs.`
                : `Shift admitted ${r.issuesAdmitted} task(s), locally verified ${m.locallyVerified}, and tracked ${r.remainingDebt.length} remaining item(s). Read-only report; no merge or approval actions available.`}
            </p>
          </div>
          <div className="morning-exports">
            <button type="button" className="primary" onClick={() => download(data, false)}>
              <Download size={15} />
              Report JSON
            </button>
            <button type="button" onClick={() => download(data, true)}>
              <Download size={15} />
              Events JSONL
            </button>
          </div>
        </div>

        <div className="morning-strip">
          <div><small>{w ? 'Longest continuous observation' : 'Accumulated runtime'}</small><strong>{formatRuntime(spanMs)}</strong></div>
          <div><small>Scheduled window</small><strong>{formatDurationCompact(policy.runtimeMs)}</strong></div>
          <div><small>Observations</small><strong>{w ? `${w.completed} / ${w.completed + w.unconfirmed}` : `${m.polls} polls`}</strong></div>
          <div><small>Shift gate</small><strong className={w?.latest?.gate === 'ERROR' ? 'text-coral' : w?.latest?.gate === 'OK' ? 'text-mint' : ''}>{w?.latest?.gate ?? r.qualityGate ?? 'Not recorded'}</strong></div>
          <div><small>{w ? 'Clean exit' : 'Shift status'}</small><strong className={w?.cleanExit ? 'text-mint' : 'text-coral'}>{w ? (w.cleanExit ? 'Achieved' : 'Not achieved') : shiftState(r, stale)}</strong></div>
          <div><small>Unattended (operator-attested)</small><strong className={unattended !== null ? 'text-mint' : 'text-amber'}>{unattended !== null ? formatRuntime(unattended) : r.mode === 'simulated' ? 'Simulated' : 'Pending'}</strong></div>
        </div>
      </header>

      <div className="morning-columns">
        {/* Column 1: What happened */}
        <section className="morning-col">
          <h3><CheckCircle2 size={16} aria-hidden="true" /> What happened</h3>
          <ul className="morning-list">
            {w ? (
              <>
                <li><strong>Omega watch:</strong> {w.completed} deterministic Scout → Verifier → Checkpoint cycles confirmed.</li>
                <li><strong>Latest reading:</strong> {w.latest ? `Gate ${w.latest.gate}, ${w.latest.total} unresolved finding(s).` : 'No confirmed reading.'}</li>
                <li><strong>Stability:</strong> {w.regressions} regressions, {w.changed} changed snapshots, {w.failedGates} failed gate observations.</li>
                <li><strong>Interruptions:</strong> {m.recoveries} interrupted resume(s), {m.resumed} planned resume(s), {w.unconfirmed} unconfirmed poll(s).</li>
              </>
            ) : (
              <>
                <li><strong>Intake:</strong> {r.issuesAdmitted} admitted, {r.skipped.length} skipped, {m.failedTasks} blocked.</li>
                <li><strong>Verification:</strong> {m.locallyVerified} locally verified, {m.verificationFailures} failed verifications.</li>
                <li><strong>Recovery:</strong> {m.recoveries} interrupted resume(s), {m.resumed} planned resume(s).</li>
                <li><strong>Delivery:</strong> {r.pullRequestsCreated.length} pull requests created (scheduler cannot open or merge PRs).</li>
              </>
            )}
          </ul>
          {r.tasks.length > 0 && (
            <div className="morning-tasks">
              <h4>Decisions &amp; debt</h4>
              {r.tasks.map(t => (
                <div key={t.taskId} className="morning-task-row">
                  <code>{short(t.issue)}</code>
                  <span>{human(t.state)}</span>
                  <small>{t.decision ?? 'Unresolved'}</small>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Column 2: What needs attention */}
        <section className="morning-col attention">
          <h3><AlertTriangle size={16} aria-hidden="true" /> What needs attention</h3>
          <ul className="morning-list">
            {attentionItems.map(note => (
              <li key={note}>
                {note.includes('not achieved') || note.includes('unconfirmed') || note.includes('failed') || note.includes('regression')
                  ? <XCircle size={14} className="text-coral inline-ico" aria-hidden="true" />
                  : note.includes('pending') || note.includes('Simulated')
                    ? <Clock size={14} className="text-amber inline-ico" aria-hidden="true" />
                    : <ShieldCheck size={14} className="text-mint inline-ico" aria-hidden="true" />}
                <span>{note}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Column 3: Supporting evidence */}
        <section className="morning-col">
          <h3><FileText size={16} aria-hidden="true" /> Supporting evidence</h3>
          <Facts
            rows={[
              ['Shift ID', r.id],
              ['Repair tasks', r.issuesAdmitted],
              ['Gate scope', w ? 'Monitored repository · latest confirmed reading only' : 'No hosted gate observed'],
              ['Scheduled', stamp(r.scheduledUtc)],
              ['Started', stamp(r.startedUtc)],
              ['Observed through', stamp(r.observedThroughUtc)],
              ['Ended', stamp(r.endedUtc)],
              ['Measured cost', `${cost.value} (${cost.note})`],
              ['Measured tokens', r.measuredTokens ?? 'Unavailable'],
              ['Reserved ceiling', `${r.reserved.requests} req / ${r.reserved.tokens} tok / ${r.reserved.costMicros} µu`],
            ]}
          />
          <details className="morning-details">
            <summary>Expand full technical receipt</summary>
            <Facts
              rows={[
                ['Base SHA', r.base],
                ['Evidence path', r.evidence],
                ['Polls / idle', `${m.polls} / ${m.idlePolls}`],
                ['Latest eligible / skipped', `${m.latestEligible ?? 'Unknown'} / ${m.skippedAtAdmission ?? 'Unknown'}`],
                ['Verifier failures', r.verificationFailures.join(', ') || 'None recorded'],
                ['Estimated saved (min)', r.estimatedMinutesSaved ?? 'Unavailable'],
                ...(w ? [['Coordinator SHA', w.coordinator] as [string, string]] : []),
              ]}
            />
          </details>
          <p className="ops-muted">Private exports — review and redact before sharing publicly.</p>
        </section>
      </div>
    </div>
  );
}
