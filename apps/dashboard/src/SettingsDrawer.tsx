import { LockKeyhole, RefreshCw, ShieldCheck } from 'lucide-react';
import type { Connection } from './client.js';
import type { Watch } from './contracts.js';
import { Drawer } from './Drawers.js';
import { elapsed, Facts, Hint, stamp } from './ui.js';
import { shiftState } from './orbitMath.js';

export function SettingsDrawer({
  data,
  ready,
  connection,
  lightweight,
  setLightweight,
  stale,
  onRefresh,
  onLock,
  onClose,
}: {
  data: Watch | undefined;
  ready: boolean;
  connection: Connection;
  lightweight: boolean;
  setLightweight: (enabled: boolean) => void;
  stale: boolean;
  onRefresh: () => void;
  onLock: () => void;
  onClose: () => void;
}) {
  const r = data?.report;
  const p = data?.policy;

  return (
    <Drawer kicker="Runtime & safety controls" title="Settings" onClose={onClose}>
      <div className="drawer-status-row">
        <span className={ready ? 'pill mint' : 'pill amber'}>SQLite · {ready ? 'ready' : 'unavailable'}</span>
        <span className={stale ? 'pill coral' : 'pill outline'}>
          {stale ? `Stale · ${connection}` : connection}
        </span>
      </div>

      <label className="visual-toggle"><input type="checkbox" checked={lightweight} onChange={e => setLightweight(e.target.checked)} /> Lightweight visuals · static, low detail</label>
      {!ready && (
        <Hint alert>
          Readiness or shift listing failed. Check private local storage and refresh. Never replace or reinitialize an existing ledger.
        </Hint>
      )}

      <section className="settings-section">
        <h3>Runtime health &amp; circuit</h3>
        {data && r && p ? (
          <>
            <Facts
              rows={[
                ['Status', shiftState(r, stale)],
                ['Worker lease', stale ? 'Unverified' : r.mode === 'simulated' ? 'Simulated' : r.endedUtc || r.status !== 'active' ? 'Inactive' : r.metrics.worker === 'healthy' ? 'Lease current' : r.metrics.worker],
                ['Source', `${r.mode === 'simulated' ? 'Simulated' : 'Genuine'} · ${p.mode}`],
                ['Shift', r.id], ['Repository', r.repository], ['Base', r.base],
                ['Failure circuit', `${r.status === 'circuit_open' ? 'Open' : 'Closed'} (${data.failures} / ${p.maxFailures})`],
                ['Polls / limit', `${r.metrics.polls} / ${p.maxPolls}`],
                ['Runtime ceiling', elapsed(p.runtimeMs)],
                ['Observed through', stamp(r.observedThroughUtc)],
              ]}
            />
            <details className="settings-details">
              <summary>Schedule, retry &amp; measured usage</summary>
              <Facts
                rows={[
                  ['Poll interval', `${p.pollMs} ms`],
                  ['Due marker', stamp(new Date(data.due).toISOString())],
                  ['Task ceiling', p.maxTasks],
                  ['Attempts / task', p.maxAttempts],
                  ['Concurrency', p.concurrency],
                  ['Retries / backoffs', `${r.metrics.retries} / ${r.metrics.backoffs}`],
                  ['Measured cost (µu)', r.measuredCostMicros ?? 'Unavailable'],
                  ['Measured tokens', r.measuredTokens ?? 'Unavailable'],
                ]}
              />
            </details>
          </>
        ) : (
          <p className="settings-note">No shift selected. Select an instrumented shift to inspect worker leases, limits, and budget reservations.</p>
        )}
      </section>

      <section className="settings-section">
        <h3>Budget reservations</h3>
        <p className="settings-note">Reservations against configured ceilings, not measured usage.</p>
        {p && r ? (
          <div className="meter-list">
            {(['requests', 'tokens', 'costMicros'] as const).map(key => (
              <label key={key} className="meter-row">
                <span>{key} · {r.reserved[key]} / {p.budget[key]}</span>
                {p.budget[key] > 0 && <meter value={r.reserved[key]} max={p.budget[key]} />}
              </label>
            ))}
          </div>
        ) : (
          <Hint>Budget meters require a selected shift.</Hint>
        )}
      </section>

      <section className="settings-section">
        <h3>Operator boundaries &amp; scopes</h3>
        <ul className="drawer-list">
          <li>Read-only console. No grants, execution, publication, or merges.</li>
          <li><strong>S1854</strong> scheduler accepts only eligible dead assignments in the pinned foundation base.</li>
          <li><strong>S7773</strong> historical guard was a controlled demo repair in <code>nightguard-demo</code>, outside scheduler scope.</li>
          <li>Conflicts stop work; unknown or stale candidate checks stay blocked.</li>
        </ul>
      </section>

      <div className="drawer-actions">
        <button type="button" onClick={onRefresh}>
          <RefreshCw size={15} />
          Refresh connection
        </button>
        <button type="button" className="btn-quiet-coral" onClick={onLock}>
          <LockKeyhole size={15} />
          Lock observatory
        </button>
      </div>
      <div className="settings-foot">
        <ShieldCheck size={14} aria-hidden="true" />
        <span>Key held in memory only · zero browser storage</span>
      </div>
    </Drawer>
  );
}
