import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { containTab } from './Drawers.js';
import { ArrowLeft, ArrowRight, CheckCircle2, Clock, ShieldCheck, X } from 'lucide-react';
import type { Archive, Watch } from './contracts.js';
import { Inspector } from './Evidence.js';
import { buildHackathonChecklist, formatDurationCompact, formatRuntime, type ChecklistRow } from './orbitMath.js';
import { short } from './ui.js';
import { isLiveShift, shiftState } from './orbitMath.js';

const chapterMeta = [
  ['01', 'Mission & Omega', 'The recurring problem, NightGuard architecture, and genuine Omega execution.'],
  ['02', 'Tirion & SonarQube', 'Restricted S7773 repair proposal, independent checks, and candidate verification limits.'],
  ['03', 'Recovery & Readiness', 'Crash recovery proof, morning briefing, and complete hackathon compliance checklist.'],
] as const;

function ChecklistBadge({ row }: { row: ChecklistRow }) {
  const cls = row.status === 'verified' ? 'pill mint' : row.status === 'demonstrated' ? 'pill mint-soft' : row.status === 'pending' ? 'pill amber' : 'pill subtle';
  const label = row.status === 'verified' ? 'Verified' : row.status === 'demonstrated' ? 'Demonstrated' : row.status === 'pending' ? 'Pending' : 'Unavailable';
  return (
    <li className="chk-row">
      <span className="chk-ico" aria-hidden="true">
        {row.status === 'verified' || row.status === 'demonstrated' ? <CheckCircle2 size={14} className="text-mint" /> : <Clock size={14} className="text-amber" />}
      </span>
      <span className="chk-copy">
        <strong>{row.label}</strong>
        <small>{row.note}</small>
      </span>
      <span className={cls}>{label}</span>
    </li>
  );
}

export function JudgeOverlay({
  data,
  stale,
  onFinish,
  history,
  onClose,
}: {
  data: Watch | undefined;
  stale: boolean;
  onFinish: () => void;
  history: Archive | undefined;
  onClose: () => void;
}) {
  const [chapter, setChapter] = useState(0);
  const closeRef = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<Element | null>(null);

  const dismiss = useEffectEvent(onClose);
  useEffect(() => {
    previousFocus.current = document.activeElement;
    closeRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      containTab(e, closeRef.current);
      if (e.key === 'Escape') {
        e.preventDefault();
        dismiss();
        return;
      }
      if (e.altKey || e.metaKey || e.ctrlKey) return;
      if (e.key === 'ArrowRight') setChapter(c => Math.min(2, c + 1));
      if (e.key === 'ArrowLeft') setChapter(c => Math.max(0, c - 1));
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (previousFocus.current instanceof HTMLElement && previousFocus.current.isConnected) {
        previousFocus.current.focus();
      }
    };
  }, []);

  const checklist = buildHackathonChecklist(data, history);
  const r = data?.report;
  const w = r?.watch;

  return (
    <div className="judge-layer" role="presentation">
      <button type="button" className="drawer-scrim" aria-label="Close Judge mode" onClick={onClose} />
      <div className="judge-dialog" role="dialog" aria-modal="true" aria-labelledby="judge-title">
        <div className="judge-top">
          <div>
            <small className="kicker">Guided 3-minute demonstration · ← → chapters · Esc to exit</small>
            <h2 id="judge-title">NightGuard AI · Judge Mode</h2>
          </div>
          <div className="judge-tabs" role="tablist" aria-label="Judge mode chapters">
            {chapterMeta.map(([num, label], idx) => (
              <button
                key={num}
                type="button"
                role="tab"
                aria-selected={chapter === idx}
                className={chapter === idx ? 'judge-tab active' : 'judge-tab'}
                onClick={() => setChapter(idx)}
              >
                <small>{num}</small>
                <span>{label}</span>
              </button>
            ))}
          </div>
          <button ref={closeRef} type="button" className="icon-btn" aria-label="Close Judge mode" onClick={onClose}>
            <X />
          </button>
        </div>

        <div className="judge-body" key={chapter}>
          {r && <p className="chapter-source">{stale && 'STALE · '}{r.mode === 'simulated' && 'SIMULATED · '}{r.repository} / {short(r.id)} · {w ? `${w.completed} confirmed · ${w.unconfirmed} unconfirmed · shift gate ${w.latest?.gate ?? 'unknown'}` : shiftState(r, stale)}</p>}
          {chapter === 0 && (
            <div className="judge-grid">
              <section className="detail-card">
                <span className="pill mint">Chapter 1 · Mission &amp; Omega</span>
                <h3>Code sleeps with one eye open.</h3>
                <p>Maintainability debt accumulates overnight. NightGuard pairs real <strong>Future AGI Omega</strong> orchestration with <strong>SonarQube</strong> discovery and isolated <strong>Tirion</strong> repairs — while keeping humans in charge of every merge.</p>
                <div className="judge-pillars">
                  <div><strong>Discover</strong><small>Read allowlisted SonarQube findings.</small></div>
                  <div><strong>Coordinate</strong><small>Omega checkpoints typed handoffs in SQLite.</small></div>
                  <div><strong>Repair</strong><small>Tirion edits inside isolated worktrees.</small></div>
                  <div><strong>Verify</strong><small>Human gate; zero auto-merge.</small></div>
                </div>
              </section>
              <section className="detail-card">
                <span className="pill outline">{r ? `${r.mode === 'simulated' ? 'SIMULATED' : !stale && isLiveShift(r) ? 'LIVE' : 'RECORDED'} · ${short(r.id)}${stale ? ' · STALE' : ''}` : 'Historical archive'}</span>
                <h3>{w ? 'Read-only Omega Watch' : 'Recorded Shift Telemetry'}</h3>
                {r ? (
                  <div className="judge-stats">
                    <div><small>{w ? 'Longest continuous observation' : 'Accumulated runtime'}</small><strong>{formatRuntime(w ? w.longestObservedSpanMs : r.runtimeMs)}</strong></div>
                    <div><small>Scheduled window</small><strong>{formatDurationCompact(data.policy.runtimeMs)}</strong></div>
                    <div><small>Omega cycles</small><strong>{w ? `${w.completed} ok · ${w.unconfirmed} unconfirmed` : `${r.metrics.polls} polls`}</strong></div>
                    <div><small>Clean exit</small><strong>{w ? (w.cleanExit ? 'Yes' : 'Not achieved') : shiftState(r, stale)}</strong></div>
                  </div>
                ) : (
                  <p className="ops-muted">No live or simulated shift selected. Historical Draft #2 and Draft #3 receipts are separate from overnight qualification.</p>
                )}
              </section>
            </div>
          )}

          {chapter === 1 && (
            <div className="judge-stack">
              {history && <div className="detail-card">
                <div className="drawer-status-row">
                  <span className="pill amber">Historical · nightguard-demo · Draft #{history?.team.pr ?? 2}</span>
                  <span className="pill mint">{history.team.gate} · {history.team.resolution}</span>
                  <span className="pill amber">Merge blocked · CE proof missing</span>
                </div>
                <h3>Tirion-generated, Sonar-verified repair</h3>
                <p>Tirion replaced an unnecessary global <code>isFinite()</code> check with <code>Number.isFinite()</code> (<code>{history?.rule ?? 'typescript:S7773'}</code>), then removed an unused initializer after lint stopped publication. Both drafts remain blocked. Draft #2’s public Compute Engine lookup returned HTTP 404. Draft #3’s Compute Engine proof remains unverified.</p>
              </div>}
              {history ? <Inspector history={history} step={5} /> : <p className="ops-muted">Historical repair archive unavailable.</p>}
            </div>
          )}

          {chapter === 2 && (
            <div className="judge-grid checklist-grid">
              <section className="detail-card">
                <div className="panel-cap">
                  <h3>Official hackathon requirements</h3>
                  <small>WeMakeDevs Night Shift</small>
                </div>
                <ul className="chk-list">
                  {checklist.official.map(row => <ChecklistBadge key={row.id} row={row} />)}
                </ul>
              </section>
              <section className="detail-card">
                <div className="panel-cap">
                  <h3><ShieldCheck size={15} aria-hidden="true" /> NightGuard additional safeguards</h3>
                  <small>Stricter internal bar</small>
                </div>
                <ul className="chk-list">
                  {checklist.safeguards.map(row => <ChecklistBadge key={row.id} row={row} />)}
                </ul>
                {history && (
                  <p className="ops-muted judge-note">
                    Draft #3 crash recovery resumed workflow <code>{short(history.workflow)}</code> after two controlled kills using {history.checkpoints.length} checkpoints (operator-assisted, not unattended qualification).
                  </p>
                )}
              </section>
            </div>
          )}
        </div>

        <div className="judge-foot">
          <button type="button" disabled={chapter === 0} onClick={() => setChapter(c => Math.max(0, c - 1))}>
            <ArrowLeft size={15} />
            Previous
          </button>
          <span className="judge-progress">{chapter + 1} / 3 · {chapterMeta[chapter]![2]}</span>
          <button type="button" className="primary" onClick={() => (chapter === 2 ? onFinish() : setChapter(c => Math.min(2, c + 1)))}>
            {chapter === 2 ? 'Return to Tonight' : 'Next chapter'}
            <ArrowRight size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}
