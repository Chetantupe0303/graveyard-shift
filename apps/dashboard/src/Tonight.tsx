import { useMemo, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Clock,
  Layers,
  Network,
  RefreshCw,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import type { Entry, Watch } from './contracts.js';
import type { Archive } from './contracts.js';
import { archiveTime, clock, shiftWindow } from './clock.js';
import type { FlightMemory } from './Spacecraft.js';
import { EventDrawer } from './Drawers.js';
import { LivingOrbit } from './LivingOrbit.js';
import {
  analyzeArchiveTimeline,
  analyzeWatchTimeline,
  buildMissionStatus,
  formatCostDisplay,
  groupEvents,
  shiftState,
  type EvidenceDestination,
  type MissionStatusRow,
  type OrbitPoint,
} from './orbitMath.js';
import { elapsed, Facts, Hint, human, short, stamp } from './ui.js';

const missionIcons: Record<MissionStatusRow['id'], typeof Shield> = {
  repo: Layers,
  omega: Network,
  sonar: Shield,
  duration: Clock,
  recovery: RefreshCw,
};

function EntryDetailRow({ entry }: { entry: Entry }) {
  return (
    <details className="ops-event-row">
      <summary>
        <ChevronRight size={13} aria-hidden="true" />
        <time dateTime={entry.utc}>{clock(Date.parse(entry.utc), 'second')}</time>
        <strong>{entry.agent} / {human(entry.step)}</strong>
        <small>#{entry.seq}</small>
      </summary>
      <Facts
        rows={[
          ['Local time', stamp(entry.utc)],
          ['State at event', entry.stage ?? entry.status],
          ['Fence', entry.fence],
          ['Queue', entry.queueDepth],
          ['Duration (ms)', entry.durationMs],
          ['Correlation', entry.correlationId],
          ['Receipt', entry.evidence],
        ]}
      />
    </details>
  );
}

export function Tonight({
  data,
  history,
  ready,
  stale,
  lightweight,
  flight,
  obscured,
  onJump,
}: {
  data: Watch | undefined;
  history: Archive | undefined;
  ready: boolean;
  stale: boolean;
  lightweight: boolean;
  flight: FlightMemory;
  obscured: boolean;
  onJump: (dest: EvidenceDestination) => void;
}) {
  const [selectedPoint, setSelectedPoint] = useState<OrbitPoint | null>(null);
  const [queueFilter, setQueueFilter] = useState('');

  const timeline = useMemo(() => {
    if (data) return analyzeWatchTimeline(data);
    if (history) return analyzeArchiveTimeline(history);
    return null;
  }, [data, history]);

  const missionRows = useMemo(() => buildMissionStatus(data, history, ready), [data, history, ready]);
  const eventGroups = useMemo(() => (data ? groupEvents(data.events) : []), [data]);

  const r = data?.report;
  const watch = r?.watch;
  const cost = formatCostDisplay(r?.measuredCostMicros ?? null, data?.policy.budget.costMicros);

  const gap = timeline?.points.find(p => p.unconfirmed);
  const nextReceipt = gap && timeline?.points.find(p => p.seq > gap.seq && p.workflow);
  const identityLeft = r
    ? `${r.repository} / ${short(r.id)}`
    : history
      ? `${history.repository} · historical archive`
      : 'NightGuard AI';
  const identityRight = r
    ? shiftWindow(r.scheduledUtc, data.policy.runtimeMs)
    : history
      ? '18 Dec 2026 · IST'
      : 'No active shift';

  const visibleTasks = r
    ? r.tasks.filter(t => !queueFilter || t.state.includes(queueFilter) || t.taskId.includes(queueFilter) || t.issue.includes(queueFilter))
    : [];

  return (
    <div className="tonight-shell">
      <div className="tonight-context">
        <button type="button" className="context-repo" onClick={() => onJump({tab:'settings'})}>{identityLeft} ↗</button>
        <div className="context-right">
          {stale && <span className="pill coral">Stale snapshot</span>}
          <span className="context-date">{r && 'Scheduled · '}{identityRight}</span>
        </div>
      </div>

      {watch && r && <button type="button" className="night-summary" onClick={() => onJump({tab: 'morning'})}>
        <strong>{watch.completed} of {r.metrics.polls} checks confirmed</strong>
        <span>{watch.unconfirmed ? `${watch.unconfirmed} without a receipt` : 'All checks accounted for'}</span>
        <span>Latest gate: {watch.latest?.gate ?? 'Unknown'}</span>
        <span>{watch.regressions} regressions</span>
        <span>{r.issuesAdmitted} repair tasks</span>
        <b>See briefing ↗</b>
      </button>}
      <div className="tonight-grid">
        {/* Left rail: concise hero metrics + 5-row clickable Mission Status */}
        <aside className="tonight-left" aria-label="Mission status">
          <button type="button" className="hero-kpis" onClick={() => onJump({tab: r ? 'morning' : 'proof'})}>
            {watch ? (
              <>
                <div className="kpi-item">
                  <span className="kpi-val mint">{watch.completed}<span className="kpi-denom"> / {r.metrics.polls}</span></span>
                  <span className="kpi-lbl">Confirmed</span>
                </div>
                <div className="kpi-item">
                  <span className={watch.regressions > 0 ? 'kpi-val coral' : 'kpi-val'}>{watch.regressions}</span>
                  <span className="kpi-lbl">Regressions</span>
                </div>
                <div className="kpi-item">
                  <span className="kpi-val subtle">{cost.value}</span>
                  <span className="kpi-lbl">{cost.note}</span>
                </div>
              </>
            ) : r ? (
              <>
                <div className="kpi-item">
                  <span className="kpi-val mint">{r.metrics.locallyVerified}<span className="kpi-denom"> / {r.issuesAdmitted}</span></span>
                  <span className="kpi-lbl">Verified</span>
                </div>
                <div className="kpi-item">
                  <span className={r.metrics.failedTasks > 0 ? 'kpi-val coral' : 'kpi-val'}>{r.metrics.failedTasks}</span>
                  <span className="kpi-lbl">Blocked</span>
                </div>
                <div className="kpi-item">
                  <span className="kpi-val subtle">{cost.value}</span>
                  <span className="kpi-lbl">{cost.note}</span>
                </div>
              </>
            ) : history ? (
              <>
                <div className="kpi-item">
                  <span className="kpi-val mint">{history.handoffs.length}</span>
                  <span className="kpi-lbl">Handoffs</span>
                </div>
                <div className="kpi-item">
                  <span className="kpi-val">{history.checkpoints.length}</span>
                  <span className="kpi-lbl">Checkpoints</span>
                </div>
                <div className="kpi-item">
                  <span className="kpi-val amber">{history.team.gate}</span>
                  <span className="kpi-lbl">Draft #{history.team.pr}</span>
                </div>
              </>
            ) : (
              <div className="kpi-item">
                <span className="kpi-val subtle">—</span>
                <span className="kpi-lbl">Unavailable</span>
              </div>
            )}
          </button>

          <section className="mission-panel">
            <div className="panel-cap">
              <h2>Mission status</h2>
              <small>{stale ? 'Stale' : timeline?.isSimulated ? 'Simulated' : timeline?.isLive ? 'Live' : r ? 'Recorded' : 'Archive'}</small>
            </div>
            <ul className="mission-list">
              {missionRows.map(row => {
                const Icon = missionIcons[row.id];
                return (
                  <li key={row.id}>
                    <button
                      type="button"
                      className={`mission-row ${row.id}`}
                      onClick={() => {
                        const reading = row.id === 'sonar' && timeline?.points.findLast(p => p.gate);
                        if (reading) setSelectedPoint(reading);
                        else onJump(row.destination);
                      }}
                    >
                      <span className={`mission-dot ${row.tone}`} aria-hidden="true" />
                      <Icon size={15} className="mission-icon" aria-hidden="true" />
                      <span className="mission-copy">
                        <strong>{row.title}</strong>
                        <small>{row.detail}</small>
                      </span>
                      <span className={`mission-val ${row.tone}`}>{row.value}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </aside>

        {/* Center stage: The Enhanced Living Orbit */}
        <div className="tonight-center">
          {timeline ? (
            <LivingOrbit
              timeline={timeline}
              onSelectPoint={setSelectedPoint}
              onJump={onJump}
              lightweight={lightweight}
              flight={flight}
              inspecting={Boolean(selectedPoint) || obscured}
              stale={stale}
            />
          ) : (
            <section className="panel orbit-empty-panel">
              <h2>No shift or archive available</h2>
              <p>Connect a readable local SQLite ledger or restore reviewed historical receipts to populate the Living Orbit.</p>
              <Hint alert>Missing storage or archive files are never replaced with synthetic metrics.</Hint>
            </section>
          )}
        </div>

        {/* Right rail: Unified Operations (Monitor + Agent log + Compact Queue) */}
        <aside className="tonight-right" aria-label="Unified operations">
          {/* Compact status bar replacing flat charts */}
          <section className="ops-card">
            <div className="panel-cap">
              <h2><Activity size={14} aria-hidden="true" /> {watch ? 'Key moments' : 'Operations'}</h2>
              <small>{r ? shiftState(r, stale) : 'Historical'}</small>
            </div>

            {watch && r ? <div className="watch-notes">
              <button type="button" onClick={() => onJump({tab:'morning'})}>
                <small>Longest continuous watch</small>
                <strong>{elapsed(watch.longestObservedSpanMs)}<span>.{String(watch.longestObservedSpanMs % 1000).padStart(3,'0')}</span></strong>
              </button>
              {gap && <button type="button" onClick={() => setSelectedPoint(gap)}>
                <time>{clock(gap.ms,'second')} IST</time><b className="text-coral">{gap.label} ↗</b>
              </button>}
              {nextReceipt && <button type="button" onClick={() => setSelectedPoint(nextReceipt)}>
                <time>{clock(nextReceipt.ms,'second')} IST</time><b>Next confirmed · #{nextReceipt.pollNumber} ↗</b>
              </button>}
            </div> : data && r ? (
              <div className="ops-meters">
                <div className="ops-meter"><div><span>Runtime</span><strong>{elapsed(r.runtimeMs)}</strong></div></div>
                <div className="ops-meter">
                  <div><span>Queue depth</span><strong>{r.metrics.queueDepth}</strong></div>
                  <progress value={r.metrics.queueDepth} max={Math.max(1, data.policy.maxTasks)} />
                </div>
                <div className="ops-meter">
                  <div><span>Polls used</span><strong>{r.metrics.polls} / {data.policy.maxPolls}</strong></div>
                  <progress value={r.metrics.polls} max={Math.max(1, data.policy.maxPolls)} />
                </div>
              </div>
            ) : (
              <p className="ops-muted">
                No instrumented shift active. Showing reviewed historical workflow records below.
              </p>
            )}

            {/* Compact Repair Queue */}
            <div className="ops-queue">
              <div className="queue-head">
                <span>Repair queue</span>
                <small>{r ? `${r.tasks.length} admitted` : '0 tasks'}</small>
              </div>
              {r && r.tasks.length > 0 ? (
                <>
                  <input
                    type="search"
                    className="queue-filter"
                    aria-label="Filter repair queue"
                    placeholder="Filter state or hash…"
                    value={queueFilter}
                    onChange={e => setQueueFilter(e.target.value.trim().toLowerCase())}
                  />
                  <div className="queue-list">
                    {visibleTasks.map(t => (
                      <details key={t.taskId} className="queue-item">
                        <summary>
                          <code>{short(t.taskId)}</code>
                          <span>{human(t.state)}</span>
                          <small>{t.attempts}×</small>
                        </summary>
                        <Facts rows={[['Task', t.taskId], ['Issue', t.issue], ['Decision', t.decision ?? 'Unresolved']]} />
                      </details>
                    ))}
                    {!visibleTasks.length && <p className="ops-muted">No matching tasks.</p>}
                  </div>
                </>
              ) : (
                <button type="button" className="queue-empty" onClick={() => onJump({tab:r ? 'morning' : 'proof'})}>
                  <ShieldCheck size={14} aria-hidden="true" />
                  <span>{watch ? 'Read-only watch · 0 repair tasks' : r ? 'No repair tasks admitted' : 'Historical repairs only'}</span>
                </button>
              )}
            </div>
          </section>

          {/* Compressed Event Log (routine polls grouped, significant events prominent) */}
          <section className="ops-card ops-stream">
            <div className="panel-cap">
              <h2>Event log · IST</h2>
              <small>{data ? `${data.events.length} total` : history ? `${history.handoffs.length} handoffs` : 'Empty'}</small>
            </div>

            {data ? (
              <div className="ops-groups" role="region" aria-label="Recorded events" tabIndex={0}>
                {eventGroups.slice().reverse().slice(0, 12).map(item =>
                  item.kind === 'single' ? (
                    <EntryDetailRow key={item.key} entry={item.entry} />
                  ) : (
                    <details key={item.key} className="ops-group">
                      <summary>
                        <ChevronDown size={13} className="group-caret" aria-hidden="true" />
                        <span className="group-label">{item.label}</span>
                        <time>{item.from}–{item.to}</time>
                      </summary>
                      <div className="ops-group-inner">
                        {item.entries.slice().reverse().slice(0, 20).map(e => (
                          <EntryDetailRow key={e.seq} entry={e} />
                        ))}
                        {item.entries.length > 20 && (
                          <small className="ops-more">Showing latest 20 of {item.entries.length} · full log in Morning export</small>
                        )}
                      </div>
                    </details>
                  ),
                )}
              </div>
            ) : history ? (
              <div className="ops-groups" role="region" aria-label="Recorded events" tabIndex={0}>
                {history.handoffs.slice().reverse().slice(0, 6).map(h => (
                  <div key={h.process} className="ops-arch-row">
                    <time>{archiveTime(h.time)}</time>
                    <strong>{h.role}</strong>
                    <span>{human(h.stage)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="ops-muted">No recorded events available.</p>
            )}

            <button type="button" className="ops-footer-btn" onClick={() => onJump({ tab: 'morning' })}>
              Open Morning briefing
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          </section>
        </aside>
      </div>

      {selectedPoint && (
        <EventDrawer
          point={selectedPoint}
          onClose={() => setSelectedPoint(null)}
          onJump={onJump}
        />
      )}
    </div>
  );
}
