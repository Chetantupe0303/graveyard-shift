import { useEffect, useState } from 'react';
import { GitBranch, LockKeyhole, Orbit, Route } from 'lucide-react';
import { Activity, ArrowLeft, ArrowRight, BookOpen, CirclePlay, CodeXml, FileCheck2, GitPullRequest, History, ListChecks, Network, ShieldCheck, Sunrise, Telescope } from 'lucide-react';
import { Flow, Log } from './Activity.js';
import { Recovery, Replay } from './Evidence.js';
import { Evidence, GateChange } from './Records.js';
import { Briefing, Pressure, Queue, Safety, Summary } from './Shift.js';
import { Hint, Horizon, human, Jump, short } from './ui.js';
import type { Archive, Watch } from './contracts.js';

export const pages = {
  mission: ['Mission Control', Telescope], monitor: ['Shift monitor', Activity], agents: ['Agent activity', Network],
  queue: ['Repair queue', ListChecks], replay: ['Repair replay', CodeXml], gates: ['Quality gates', ShieldCheck],
  recovery: ['Crash recovery', History], pulls: ['Pull requests', GitPullRequest], vault: ['Evidence vault', FileCheck2],
  report: ['Morning reports', Sunrise], safety: ['Settings & health', BookOpen], judge: ['Judge mode', CirclePlay],
} as const;
export type Page = keyof typeof pages;
export type ViewProps = { page: Page; go: (page: Page) => void; history: Archive | undefined; data: Watch | undefined; ready: boolean };

const chapters = [
  ['Problem', 'A finding is not a fix.', 'Software issues accumulate while developers are away. Even a small warning needs a safe edit, independent checks and a trustworthy handoff.'],
  ['Solution', 'The autonomous night watch.', 'NightGuard plans by default. With explicit authorization, Tirion proposes a bounded fix. You wake up to the decision and the evidence, not an automatic merge.'],
  ['Architecture', 'Five roles. One durable trail.', 'Future AGI Omega coordinates sequential handoffs. SQLite records leases and receipts. SonarQube identifies issues and checks GitHub candidates.'],
  ['Proof', 'Follow the actual repair.', 'Tirion helped build NightGuard and made these restricted proposals. Replay the work from discovery through independent checks, including the lint stop.'],
  ['Reliability', 'Recover without guessing.', 'Checkpoints tell Omega where to resume. Reconciliation checks what already happened. Budgets cap dispatch, and conflicting evidence stops delivery for human review.'],
  ['Impact', 'What the records prove.', 'The controlled demonstrations show how a team can review repairs and failures in the morning. They do not establish unattended hours or measured savings. Six-hour qualification remains separate.'],
] as const;
function Tour({ history, data, go }: ViewProps) {
  const [i, set] = useState(0);
  const [label, title, description] = chapters[i]!;
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.altKey || e.metaKey || e.ctrlKey || (e.target instanceof Element && e.target.closest('input, select, textarea, nav, [contenteditable]'))) return;
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      set(n => Math.min(chapters.length-1, Math.max(0, n + (e.key === 'ArrowRight' ? 1 : -1))));
      window.scrollTo(0,0);
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return <div className="tour">
    <div className="chapters" role="group" aria-label="Chapters · use left and right arrows">{chapters.map(([chapter], n) => <button key={chapter} aria-current={i === n ? 'step' : undefined} onClick={() => set(n)}><small>0{n+1}</small>{chapter}</button>)}</div>
    <section className="hero"><Horizon/><div><div aria-live="polite" key={i}><small>{i+1} / {chapters.length} · {label} · ← → navigate</small><h2>{title}</h2><p>{description}</p></div>
    <div className="actions"><button disabled={!i} onClick={() => set(i-1)}><ArrowLeft/>Back</button>
      <button className="primary" onClick={() => i === chapters.length-1 ? go('vault') : set(i+1)}>{i === chapters.length-1 ? 'Open evidence' : 'Next chapter'}<ArrowRight/></button></div></div></section>
    {i === 0 && <section className="panel"><h2>The case · a maintainability warning</h2><p>The value was already numeric. Tirion removed an unnecessary coercing check without changing overflow behavior. Independent lint still stopped publication until a second approved edit removed an unused assignment.</p>{history && <small>Historical · draft #2 · {history.rule} · {history.team.issue}</small>}</section>}
    {i === 1 && <><div className="principles">{([[Orbit,'Discover','Read eligible issues from SonarQube.'],[Route,'Repair','Delegate one isolated proposal to Tirion.'],[GitBranch,'Verify','Match checks to the exact GitHub head.'],[LockKeyhole,'Decide','Keep publication behind human approval.']] as const).map(([Icon, heading, note]) => <section key={heading}><Icon/><h3>{heading}</h3><p>{note}</p></section>)}</div><Integrations go={go}/></>}
    {i === 2 && <Flow history={history} expanded/>}
    {i === 3 && history && <Replay history={history}/>}
    {i === 4 && <><Jump action={() => go('safety')}>Inspect safety limits and approval boundaries</Jump>{history && <Recovery history={history}/>}</>}
    {i === 5 && <><section className="panel"><h2>Evidence checklist</h2>
      {history && <p>Draft #2 · {history.tests} demo tests passed · gate {history.team.gate} · {history.team.resolution}. Draft #3 · two interruptions reconciled after operator review. Both remain blocked for automated delivery.</p>}
      <p>Still pending: current product CI and main gate, six consecutive unattended hours, a sanitized log, public repository and Sonar links, feedback on both tools and a ≤3-minute demo. Draft scans do not establish a passing product gate.</p>
      <details><summary>Judging criteria · where to verify</summary><ul>
        <li>Tirion and SonarQube · Replay and Quality gates show the exact change and head. Product main still needs rechecking.</li>
        <li>Omega · Agent activity and Crash recovery show the supervised handoffs, checkpoints and operator boundary.</li>
        <li>Working together · Draft #2 links the finding, restricted edit and direct verification. The publication decision was separate.</li>
        <li>Operational trust · Settings, Repair queue and Morning reports distinguish reservations, failures and unresolved debt.</li>
        <li>Demo · This walkthrough is a guide to the evidence, not the submission video.</li>
      </ul></details>
      <Jump action={() => go('report')}>Inspect the selected morning report</Jump></section>
      {data ? <Summary data={data}/> : <Hint>No shift selected. Historical demonstrations are not overnight evidence.</Hint>}</>}
    {!history && <Hint alert>Historical receipts unavailable. This walkthrough describes the design, not a verified run.</Hint>}
  </div>;
}
function Integrations({ go }: Pick<ViewProps, 'go'>) {
  return <div className="integrations"><Jump action={() => go('agents')}>Omega · orchestration</Jump>
    <Jump action={() => go('replay')}>Tirion · repair</Jump><Jump action={() => go('gates')}>SonarQube · analysis</Jump>
    <Jump action={() => go('pulls')}>GitHub · drafts</Jump></div>;
}
function FieldNotes({ history: a, go }: Pick<ViewProps, 'history' | 'go'>) {
  if (!a) return <Hint>No execution receipts available. Verify the reviewed archive files and refresh.</Hint>;
  return <div className="notes">
    <section className="panel result"><div className="heading"><h2>Quality gate</h2><span className="tag amber">Merge blocked</span></div>
      <p>SonarQube · draft #{a.team.pr} · {short(a.team.sha)}</p>
      <GateChange item={a.team}/>
      <div className="proof-line"><span>{a.rule}</span><b>{a.team.resolution}</b><span>{a.tests} tests passed</span></div>
      <Jump action={() => go('gates')}>Missing automated task proof · details</Jump>
    </section>
    <section className="panel recent"><div className="heading"><h2>Execution log</h2><small>Draft #2 · UTC</small></div>
      {[...a.handoffs.slice(-3).map(h => [h.time, h.role, human(h.stage)]), [a.team.scan, 'SonarQube', 'scan ' + a.team.gate]].map(([time, role, stage]) =>
        <div key={role} className="entry"><time>{time}</time><strong>{role}</strong><span>{stage}</span></div>)}
      <Jump action={() => go('recovery')}>Draft #3 · two interruptions recovered</Jump>
    </section>
  </div>;
}
function Mission({ data, history, go }: ViewProps) {
  const r = data?.report;
  return <div className="mission"><section className="hero panorama"><Horizon/><div>
    <small>{r ? `${r.repository} / ${short(r.id)}` : history ? 'Historical field notes   /   18 Dec 2026' : 'NightGuard AI'}</small>
    <h2>The autonomous night <em>watch.</em></h2>
    <p>Omega finds issues through SonarQube, coordinates Tirion repairs and checks each change independently. <strong>You decide what ships.</strong></p>
    <div className="actions">{r && <button className="primary" onClick={() => go('monitor')}><Activity/>Inspect shift</button>}
      {history && <button className={r ? '' : 'primary'} onClick={() => go('replay')}><CirclePlay/>Replay recorded repair</button>}
      <button onClick={() => go('judge')}>Judge mode <ArrowRight/></button></div>
  </div></section>
    {data && <Summary data={data}/>}
    <div className="columns main-grid"><Flow history={history} data={data}/>
      {data ? <div className="notes"><Log title="Latest events" events={data.events.slice(-4)}/>
        <Jump action={() => go('safety')}>Safety · {data.failures} / {data.policy.maxFailures} consecutive failures</Jump></div> : <FieldNotes history={history} go={go}/>}
    </div><Integrations go={go}/>
  </div>;
}
export function Views(props: ViewProps) {
  const { page, data, history: a, ready } = props;
  const missing = <section className="panel"><h2>No shift selected</h2><p>Select an instrumented shift above to inspect its journal. Historical repairs are not shift results.</p><Jump action={() => props.go('vault')}>Explore historical evidence</Jump></section>;
  const absent = <Hint alert>Historical archive unavailable. Check the reviewed Phase 3 and 4 receipts.</Hint>;
  switch (page) {
    case 'mission': return <Mission {...props}/>;
    case 'monitor': return data ? <><Pressure data={data}/><Summary data={data}/><Log events={data.events}/></> : missing;
    case 'agents': return <><Flow history={a} data={data} expanded/>{data && <Log events={data.events.filter(e => e.type === 'role')}/>}</>;
    case 'queue': return data ? <Queue data={data}/> : missing;
    case 'report': return data ? <Briefing data={data}/> : missing;
    case 'safety': return <Safety data={data} ready={ready}/>;
    case 'replay': return a ? <Replay history={a}/> : absent;
    case 'recovery': return <>{data && <><Hint>{data.report.metrics.recoveries} interrupted runs resumed · {data.report.metrics.resumed} planned resumes. Lease fences are not Omega checkpoint IDs.</Hint>
      <Log title="Recovery markers" events={data.events.filter(e => ['scheduled', 'paused', 'resumed', 'inspect', 'blocked'].includes(e.type))}/></>}{a ? <Recovery history={a}/> : absent}</>;
    case 'judge': return <Tour {...props}/>;
    case 'vault': case 'gates': case 'pulls': return <Evidence {...props}/>;
  }
}
