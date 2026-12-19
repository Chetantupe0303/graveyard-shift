import { useEffect, useRef, useState } from 'react';
import { ArrowRight, LockKeyhole, LogOut, Menu, RefreshCw, X } from 'lucide-react';
import { connect, monitor, Unauthorized, type Connection, type Index } from './client.js';
import type { Watch } from './contracts.js';
import { Brand, Hint, Horizon, short } from './ui.js';
import { pages, Views, type Page } from './Views.js';

type Session = { token: string; index: Index; selected: string };
export function App() {
  const [session, set] = useState<Session>();
  const [error, warn] = useState('');
  const [busy, loading] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    const forget = () => { request.current?.abort(); set(undefined); loading(false); };
    window.addEventListener('pagehide', forget);
    return () => { window.removeEventListener('pagehide', forget); request.current?.abort(); };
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
      const selected = previous ?? index.journal?.shifts[0]?.id ?? '';
      set({ index, token, selected });
    } catch (reason) {
      if (!controller.signal.aborted) {
        set(undefined);
        warn(reason instanceof Unauthorized ? 'Read access denied. Check the read key, not the control key.' : 'Disconnected. Check the loopback API and reconnect.');
      }
    } finally { if (!controller.signal.aborted) loading(false); }
  }
  if (!session) return <main className="welcome"><section className="hero"><Horizon/><div><Brand/>
    <small>The Autonomous Night Watch</small><h1>Code sleeps<br/>with one <em>eye open.</em></h1>
    <p>Trace SonarQube findings through Omega and Tirion to independently checked repairs. Review the evidence before anything ships.</p>
    <form onSubmit={e => {
      e.preventDefault();
      const input = e.currentTarget.querySelector('input')!;
      const key = input.value;
      input.value = '';
      void load(key);
    }}>
      <label><LockKeyhole/> Local read key<input type="password" required minLength={43} maxLength={128} pattern="[A-Za-z0-9_\-]{43,128}" autoComplete="off" spellCheck={false} disabled={busy}/></label>
      <button type="submit" className="primary" disabled={busy}>{busy ? 'Connecting…' : 'Enter command center'}<ArrowRight/></button>
    </form><p role="status">{error || 'Read only · Held in memory until you lock or reload.'}</p>
  </div></section></main>;
  return <Console session={session} busy={busy} select={selected => set({ ...session, selected })}
    refresh={() => { void load(session.token, session.selected || (session.index.journal?.shifts.length ? '' : undefined)); }}
    lock={() => { request.current?.abort(); loading(false); set(undefined); }}/>;
}
function Console({ session, busy, select, refresh, lock }: { session: Session; busy: boolean; select: (id: string) => void; refresh: () => void; lock: () => void }) {
  const [page, view] = useState<Page>('mission');
  const [menu, toggle] = useState(false);
  const [last, show] = useState<Watch>();
  const [state, status] = useState<Connection>('Loading');
  const title = useRef<HTMLHeadingElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menu) return;
    function dismiss(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      toggle(false);
      menuButton.current?.focus();
    }
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [menu]);
  const { token, selected, index: { journal, archive } } = session;
  const valid = journal?.shifts.some(s => s.id === selected);
  const data = valid && last?.report.id === selected && last.report.mode === journal?.mode ? last : undefined;
  useEffect(() => {
    if (!selected || !journal || !valid) return;
    status('Loading');
    return monitor(token, selected, journal.mode, (connection, value) => {
      status(connection);
      if (value) show(value);
    }, lock);
  }, [session, valid]);
  function go(next: Page) {
    toggle(false);
    view(next);
    title.current?.focus();
    window.scrollTo(0, 0);
  }
  const offline = state === 'Reconnecting' || state === 'Disconnected';
  const live = data?.report.status === 'active' && data.report.metrics.worker === 'healthy' && journal?.mode === 'live' && state === 'Connected';
  return <div className="shell">
    <a className="skip" href="#content">Skip to workspace</a>
    <aside><div className="mast"><Brand/><button ref={menuButton} type="button" id="toggle" aria-label="Navigation" aria-expanded={menu} aria-controls="pages" onClick={() => toggle(!menu)}>{menu ? <X/> : <Menu/>}</button></div>
      <nav aria-label="Workspace" id="pages" className={menu ? 'open' : ''}>
        {(Object.keys(pages) as Page[]).map(key => {
          const [label, Icon] = pages[key];
          const sections: Partial<Record<Page, string>> = { mission: 'Observatory', replay: 'Investigation', report: 'Operations' };
          const section = sections[key];
          return <div key={key}>{section && <small className="nav-label">{section}</small>}<button className={key} aria-current={page === key ? 'page' : undefined} onClick={() => go(key)}><Icon/>{label}</button></div>;
        })}
      </nav><small className="foot"><LockKeyhole/>Local · Read only</small></aside>
    <main id="content"><header><h1 ref={title} tabIndex={-1}>{pages[page][0]}</h1><div className="controls">
      <select aria-label="Shift or historical archive" value={selected} disabled={busy} onChange={e => { show(undefined); status('Loading'); select(e.target.value); }}>
        <option value="">Historical archive</option>
        {selected && !valid && <option value={selected}>Shift unavailable</option>}
        {journal?.shifts.map(s => <option key={s.id} value={s.id}>{s.scheduledUtc.slice(0, 16)}Z · {short(s.id)}</option>)}
      </select>
      <button aria-label="Refresh records" title="Refresh records" onClick={refresh} disabled={busy}><RefreshCw/></button>
      <button aria-label="Lock console" title="Lock console" onClick={lock}><LogOut/></button></div></header>
      <div role="status" className="status">
        <span className={live ? 'tag' : 'tag amber'}>{selected ? journal?.mode === 'simulated' ? 'SIMULATED · not live evidence' : live ? 'Live shift' : 'Recorded snapshot' : 'Historical · not live'}</span>
        {busy ? 'Refreshing…' : !journal ? 'SQLite unavailable · check private storage' : selected ? valid ? state : 'Not in recent shifts' : journal.shifts.length ? 'No shift selected' : 'No instrumented shifts'}
        {!archive && ' · Archive unavailable'}
      </div>
      {!journal && !selected && page !== 'safety' && <Hint>Shift history and monitoring need a readable instrumented ledger. {archive ? 'Historical repair records are available.' : 'Historical receipts are also unavailable.'} Check Settings &amp; health before refreshing.</Hint>}
      {selected && (!valid || offline) && <Hint alert>Shift unavailable or disconnected. {data && valid ? 'Last snapshot only. ' : ''}Use Refresh to reconnect.</Hint>}
      {selected && valid && !data && state === 'Loading' ? <div className="loading">Reading the SQLite journal…</div> :
        selected && !data ? <section className="panel"><h2>Selected shift unavailable</h2>
          <p>No snapshot for {short(selected)}. {journal ? 'The selected record could not be confirmed.' : 'SQLite readiness or listing failed.'} Check storage and refresh. Do not reinitialize an existing ledger.</p>
          {archive && <button onClick={() => { select(''); go('mission'); }}>View historical archive</button>}
        </section> :
        <div className="workspace" key={`${selected}-${page}`}><Views page={page} data={data} history={archive} ready={!!journal} go={go}/></div>}
    </main>
  </div>;
}
