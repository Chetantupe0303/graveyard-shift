import { useState } from 'react';
import { ChevronRight, FileCheck2, GitPullRequest, Radar, ShieldCheck, Wrench } from 'lucide-react';
import type { Archive, Entry, Role, Watch } from './contracts.js';
import { Facts, Hint, Identifier, human, stamp } from './ui.js';

export const roles = {
  scout: ['Scout', Radar, 'Discovers allowlisted SonarQube findings and assigns stable task identities.'],
  risk: ['Risk', ShieldCheck, 'Triages scope, creates a plan and stops for approval when required.'],
  tirion: ['Tirion', Wrench, 'Proposes the permitted source change in isolation under Omega supervision.'],
  verifier: ['Verifier', FileCheck2, 'Independently checks the edit, receipts and candidate-specific evidence.'],
  delivery: ['Delivery', GitPullRequest, 'Prepares the handoff and reconciles separately approved drafts. Never merges.'],
} as const;
export function Flow({ history, data, expanded = false }: { history: Archive | undefined; data?: Watch | undefined; expanded?: boolean }) {
  const [selected, select] = useState<Role>('scout');
  const records = data ? data.events.filter(e => e.type === 'role').map(e => ({ role: e.agent, stage: e.stage,
    time: e.utc.slice(11, 19), detail: `${e.step} · ${e.durationMs ?? '—'} ms · ${e.evidence}` })) :
    history?.handoffs.map(h => ({ ...h, detail: `agent_process_${h.process}` })) ?? [];
  const filtered = records.filter(h => h.role === selected);
  const [name, Icon, description] = roles[selected];
  const [linear, setLinear] = useState(false);
  const measurements = data?.events.filter(e => e.agent === selected && e.durationMs !== null) ?? [];
  const latest = filtered.at(-1);
  return <section className="panel flow">
    <div className="heading"><h2>Omega Constellation</h2><button className="switch-map" onClick={() => setLinear(!linear)}>{linear ? 'Orbit view' : 'List view'}</button></div>
    <p>{data ? 'Shift journal · completed steps, not worker presence.' : history ? 'Draft #2 · Five supervised roles · sequential handoffs' : 'Role map only · no activity available.'}</p>
    <div className={linear ? 'nodes linear' : 'nodes'} role="group" aria-label="Inspect a supervised role">
      <svg className="orbits" aria-hidden="true" viewBox="0 0 600 300" preserveAspectRatio="none">
        <g fill="none" stroke="#354667"><ellipse cx="300" cy="150" rx="212" ry="112"/><ellipse cx="300" cy="150" rx="246" ry="130" strokeDasharray="1 7"/>
          <path d="M300 150 300 39M300 150 502 114M300 150 425 240M300 150 175 240M300 150 98 114" strokeDasharray="3 5"/>
          {!data && history && <path stroke="#9085ce" d="M300 38 A212 112 0 1 1 98 114"/>}
        </g>
        {!data && history && <path d="m400 47 8 7-12 1 M511 162l-5 7-3-8 M307 258l-10 4 10 4 M117 182l-9-7 1 10" fill="#c7bdff"/>}
      </svg>
      <div className="hub" aria-hidden="true"><strong>Ω</strong><small>OMEGA</small></div>
      {(Object.keys(roles) as Role[]).map(role => {
        const [title, RoleIcon] = roles[role];
        const latest = records.findLast(h => h.role === role);
        return <button key={role} onClick={() => select(role)} aria-pressed={selected === role}>
          <span className="node"><RoleIcon size={23}/></span><span>{title}<small>{latest?.time ?? 'No steps'}</small></span>
          <span className="node-state">{latest?.stage ? human(latest.stage) : 'Not observed'}</span>
        </button>;
      })}
    </div>
    <div className="focus-role" aria-live="polite"><Icon size={21}/><div key={selected}><strong>{name}</strong> <span className="step">{latest ? `${latest.time} UTC · ${latest.stage}` : 'No steps observed'}</span><p>{description}</p>
      {measurements.length > 0 && <small>{measurements.length} timed steps · {measurements.reduce((sum, e) => sum + e.durationMs!, 0)} ms total</small>}
      {latest && <details open={expanded}><summary>{filtered.length} recorded {filtered.length === 1 ? 'step' : 'steps'} · inspect receipts</summary>
        {filtered.slice(-6).map((h, i) => <div className="step" key={i}>{h.time} UTC · {h.stage}
          {data ? <code>{h.detail}</code> : <Identifier label={`${name} receipt ${i+1}`} value={h.detail}/>}</div>)}
        {filtered.length > 6 && <small>Latest six shown · all steps in Agent activity</small>}
      </details>}</div></div>
    {expanded && !data && history && <><h3>Handoffs · UTC</h3><Identifier label="Run" value={history.team.run}/><ol className="timeline">{records.map(h =>
      <li key={h.detail}><time>{h.time}</time><div>{h.role} · {h.stage}<Identifier label={`${h.role} process`} value={h.detail}/></div></li>)}</ol>
      <Hint>Delivery stopped for approval. Publication and the candidate checks were separate actions.</Hint></>}
  </section>;
}

export function Log({ events, title = 'Execution history' }: { events: Entry[]; title?: string }) {
  const [size, more] = useState(15);
  return <section className="panel"><div className="heading"><h2>{title}</h2><small>{events.length} events · UTC</small></div>
    {!events.length && <Hint>No matching events recorded.</Hint>}
    {events.slice(-size).reverse().map(e => <details key={e.seq}><summary><ChevronRight size={16}/>
      <time>{e.utc.slice(11, 19)}</time><strong>{e.agent} / {human(e.step)}</strong><small>#{e.seq}</small></summary>
      <Facts rows={[[ 'UTC', stamp(e.utc)], ['State', e.stage ?? e.status], ['Fence', e.fence], ['Queue', e.queueDepth],
        ['Attempt', e.attempt], ['Duration (ms)', e.durationMs], ['Task', e.taskId], ['Run', e.runId],
        ['Correlation', e.correlationId], ['Receipt', e.evidence]]}/></details>)}
    {events.length > size && <button onClick={() => more(size + 25)}>Show earlier events</button>}
  </section>;
}
