import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FlightMemory } from './Spacecraft.js';
import { ArrowRight, CirclePlay, LockKeyhole, LogOut, Menu, RefreshCw, SlidersHorizontal, X } from 'lucide-react';
import { connect, defaultShift, monitor, Unauthorized, type Connection, type Index } from './client.js';
import type { Watch } from './contracts.js';
import { JudgeOverlay } from './JudgeOverlay.js';
import { Morning } from './Morning.js';
import { clock, localDate } from './clock.js';
import { isLiveShift, type EvidenceDestination } from './orbitMath.js';
import { Proof } from './Proof.js';
import { SettingsDrawer } from './SettingsDrawer.js';
import { Tonight } from './Tonight.js';
import { Brand, Hint, Horizon, short } from './ui.js';

type Session = { token: string; index: Index; selected: string; offline?: boolean };
type PrimaryTab = 'tonight' | 'proof' | 'morning';
type ProofMode = 'repair' | 'recovery' | 'vault';

const primaryNav: [PrimaryTab, string][] = [
  ['tonight', 'Tonight'],
  ['proof', 'Proof'],
  ['morning', 'Morning'],
];

export function App() {
  const [session, set] = useState<Session>();
  const [error, warn] = useState('');
  const [busy, loading] = useState(false);
  const request = useRef<AbortController | null>(null);
  const lock = useCallback(() => {
    request.current?.abort();
    loading(false);
    set(undefined);
  }, []);

  useEffect(() => {
    const forget = () => {
      request.current?.abort();
      set(undefined);
      loading(false);
    };
    window.addEventListener('pagehide', forget);
    return () => {
      window.removeEventListener('pagehide', forget);
      request.current?.abort();
    };
  }, []);

  async function load(token: string, previous?: string) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    loading(true);
    warn('');
    try {
      const index = await connect(token, controller.signal);
      if (controller.signal.aborted) return;
      if (previous && !index.journal) throw new Error('Listing unavailable');
      const selected = previous ?? defaultShift(index);
      set({ index, token, selected });
    } catch (reason) {
      if (!controller.signal.aborted) {
        if (session && !(reason instanceof Unauthorized)) {
          set({ ...session, offline: true });
          return;
        }
        set(undefined);
        warn(
          reason instanceof Unauthorized
            ? 'Read access denied. Check the read key, not the control key.'
            : 'Disconnected. Check the loopback API and reconnect.',
        );
      }
    } finally {
      if (!controller.signal.aborted) loading(false);
    }
  }

  if (!session) {
    return (
      <main className="welcome">
        <section className="hero welcome-hero">
          <Horizon />
          <div>
            <Brand />
            <small className="kicker">Autonomous Engineering Observatory</small>
            <h1>
              Code sleeps
              <br />
              with one <em>eye open.</em>
            </h1>
            <p>
              Trace SonarQube findings through Future AGI Omega and Tirion to independently verified repairs.
              Review the orbit and receipts before anything ships.
            </p>
            <form
              onSubmit={e => {
                e.preventDefault();
                const input = e.currentTarget.querySelector('input')!;
                const key = input.value;
                input.value = '';
                void load(key);
              }}
            >
              <label>
                <LockKeyhole /> Local read key
                <input
                  type="password"
                  required
                  minLength={43}
                  maxLength={128}
                  pattern="[A-Za-z0-9_\-]{43,128}"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={busy}
                />
              </label>
              <button type="submit" className="primary" disabled={busy}>
                {busy ? 'Connecting…' : 'Enter observatory'}
                <ArrowRight />
              </button>
            </form>
            <p role="status" className="welcome-note">
              {error || 'Read only · Held in memory until you lock or reload.'}
            </p>
          </div>
        </section>
      </main>
    );
  }

  return (
    <Console
      session={session}
      busy={busy}
      select={selected => set({ ...session, selected })}
      refresh={() => {
        void load(session.token, session.selected || (session.index.journal?.shifts.length ? '' : undefined));
      }}
      lock={lock}
    />
  );
}

function Console({
  session,
  busy,
  select,
  refresh,
  lock,
}: {
  session: Session;
  busy: boolean;
  select: (id: string) => void;
  refresh: () => void;
  lock: () => void;
}) {
  const [tab, setTab] = useState<PrimaryTab>('tonight');
  const [proofSection, setProofSection] = useState<ProofMode>('repair');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [judgeOpen, setJudgeOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [lightweight, setLightweight] = useState(false);
  const [last, setLast] = useState<Watch>();
  const [state, setState] = useState<Connection>('Loading');
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menu) return;
    function dismiss(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setMenu(false);
      menuButton.current?.focus();
    }
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [menu]);

  const { token, selected, index: { journal, archive } } = session;
  const valid = Boolean(journal?.shifts.some(s => s.id === selected));
  // Keep navigation local to the signed-in selection. Never restore a replay
  // into another shift, or keep an animation loop running behind another page.
  const flight = useMemo<FlightMemory>(() => ({ cursor: null, speed: 1, body: null }), [selected, journal?.mode]);
  // Preserve last valid snapshot across temporary disconnects, strictly scoped to the selected shift.
  const data = valid && last?.report.id === selected && last.report.mode === journal?.mode ? last : undefined;

  useEffect(() => {
    if (session.offline) { setState('Disconnected'); return; }
    if (!selected || !journal || !valid) return;
    let cancelled = false;
    setState('Loading');
    const stop = monitor(
      token,
      selected,
      journal.mode,
      (connection, value) => {
        if (cancelled) return;
        setState(connection);
        if (value) setLast(value);
      },
      () => {
        if (!cancelled) lock();
      },
    );
    return () => {
      cancelled = true;
      stop();
    };
  }, [token, selected, journal, valid, session.offline, lock]);

  function onJump(dest: EvidenceDestination) {
    setMenu(false);
    if (dest.tab === 'settings') {
      setSettingsOpen(true);
      return;
    }
    if (dest.tab === 'judge') {
      setJudgeOpen(true);
      return;
    }
    if (dest.tab === 'proof') {
      setProofSection(dest.section ?? 'repair');
    }
    setTab(dest.tab);
    window.scrollTo(0, 0);
  }

  const offline = session.offline || state === 'Reconnecting' || state === 'Disconnected';
  const stale = Boolean(selected && data && (offline || state === 'Loading' || data.report.metrics.worker === 'stale'));
  const live = Boolean(
    !stale && data && isLiveShift(data.report) &&
    state === 'Connected',
  );

  const modeBadge = !selected
    ? 'Historical · not live'
    : journal?.mode === 'simulated'
      ? stale ? 'SIMULATED · stale' : 'SIMULATED · not live'
      : live
        ? 'Live shift'
        : stale
          ? 'Stale snapshot'
          : !valid ? 'Shift unavailable' : !data ? state : 'Recorded shift';

  const syncText = busy
    ? 'Refreshing…'
    : !journal
      ? 'SQLite unavailable'
      : selected
        ? valid
          ? stale
            ? `Stale · ${state}`
            : state
          : 'Unavailable'
        : journal.shifts.length
          ? 'No shift selected'
          : 'Archive only';

  return (
    <div className={lightweight ? 'observatory-shell lightweight' : 'observatory-shell'}>
      <a className="skip" href="#content">Skip to observatory</a>

      <header className="topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="brand-btn"
            onClick={() => onJump({ tab: 'tonight' })}
            aria-label="NightGuard Tonight"
          >
            <Brand />
          </button>
          <button
            ref={menuButton}
            type="button"
            id="toggle"
            className="icon-btn mobile-toggle"
            aria-label="Navigation"
            aria-expanded={menu}
            aria-controls="primary-nav"
            onClick={() => setMenu(!menu)}
          >
            {menu ? <X /> : <Menu />}
          </button>
        </div>

        <nav id="primary-nav" aria-label="Workspace" className={menu ? 'primary-nav open' : 'primary-nav'}>
          {primaryNav.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={tab === key ? 'nav-tab active' : 'nav-tab'}
              aria-current={tab === key ? 'page' : undefined}
              onClick={() => {
                setMenu(false);
                setTab(key);
                window.scrollTo(0, 0);
              }}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="topbar-right">
          <select
            aria-label="Shift or historical archive"
            className="shift-select"
            value={selected}
            disabled={busy || session.offline}
            onChange={e => {
              setLast(undefined);
              setState('Loading');
              select(e.target.value);
            }}
          >
            <option value="">Historical archive</option>
            {selected && !valid && <option value={selected}>Shift unavailable</option>}
            {journal?.shifts.map(s => (
              <option key={s.id} value={s.id}>
                {localDate(Date.parse(s.scheduledUtc))} · {clock(Date.parse(s.scheduledUtc))} IST · {short(s.id)} · {s.status === 'active' ? (journal.mode === 'simulated' ? 'simulated' : live && selected === s.id ? 'live' : 'open record') : s.status}
              </option>
            ))}
          </select>

          <span className={live ? 'status-chip mint' : stale ? 'status-chip stale' : 'status-chip'} role="status">
            <i className={live ? 'chip-dot mint' : stale ? 'chip-dot coral' : 'chip-dot amber'} aria-hidden="true" />
            <span>{modeBadge}</span>
          </span>

          <button type="button" className="icon-btn" aria-label="Refresh records" title="Refresh records" onClick={refresh} disabled={busy}>
            <RefreshCw />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Settings"
            title="Settings"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen(true)}
          >
            <SlidersHorizontal />
          </button>
          <button type="button" className="icon-btn" aria-label="Lock console" title="Lock console" onClick={lock}>
            <LogOut />
          </button>
          <button
            type="button"
            className="judge-btn"
            aria-expanded={judgeOpen}
            onClick={() => setJudgeOpen(true)}
          >
            <CirclePlay size={15} aria-hidden="true" />
            Judge mode
          </button>
        </div>
      </header>

      <main id="content" className={`observatory-main tab-${tab}`}>
        <h1 className="sr-only">NightGuard AI · {tab}</h1>
        {!journal && !selected && (
          <Hint>
            SQLite unavailable · check private storage.{' '}
            {archive ? 'Historical repair records remain available in Proof.' : 'Historical receipts are also unavailable.'}
          </Hint>
        )}
        {(stale || session.offline) && (
          <div role="status"><Hint alert>
            {session.offline ? 'Refresh failed.' : data?.report.metrics.worker === 'stale' ? 'Worker lease expired.' : state}
            {' '}Showing the last snapshot (stale). Refresh to check again.
          </Hint></div>
        )}
        {!archive && tab === 'tonight' && (
          <div className="subtle-banner" role="status">Archive receipts unavailable · {syncText}</div>
        )}

        {selected && valid && !data && (state === 'Loading' || state === 'Reconnecting') ? (
          <div className="loading" role="status">{state === 'Loading' ? 'Reading the SQLite journal…' : 'Reconnecting to the selected journal…'}</div>
        ) : selected && !data ? (
          <section className="panel">
            <h2>Selected shift unavailable</h2>
            <p>
              No snapshot for {short(selected)}.{' '}
              {journal ? 'The selected record could not be confirmed.' : 'SQLite readiness or listing failed.'}{' '}
              Check storage and refresh. Do not reinitialize an existing ledger.
            </p>
            {archive && (
              <button type="button" onClick={() => { select(''); onJump({ tab: 'tonight' }); }}>
                View historical archive
              </button>
            )}
          </section>
        ) : (
          <div className="workspace" key={`${journal?.mode}-${selected}-${tab}`}>
            {tab === 'tonight' && (
              <Tonight flight={flight} data={data} history={archive} ready={Boolean(journal)} stale={stale} lightweight={lightweight}
                obscured={judgeOpen || settingsOpen} onJump={onJump} />
            )}
            {tab === 'proof' && (
              <Proof history={archive} data={data} stale={stale} initialSection={proofSection} />
            )}
            {tab === 'morning' && (
              <Morning data={data} history={archive} stale={stale} />
            )}
          </div>
        )}
      </main>

      {settingsOpen && (
        <SettingsDrawer
          data={data}
          ready={Boolean(journal) && !session.offline}
          lightweight={lightweight}
          setLightweight={setLightweight}
          connection={state}
          stale={stale}
          onRefresh={refresh}
          onLock={() => { setSettingsOpen(false); lock(); }}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {judgeOpen && (
        <JudgeOverlay
          stale={stale}
          data={data}
          history={archive}
          onClose={() => setJudgeOpen(false)}
          onFinish={() => { setJudgeOpen(false); onJump({ tab: 'tonight' }); }}
        />
      )}
    </div>
  );
}
