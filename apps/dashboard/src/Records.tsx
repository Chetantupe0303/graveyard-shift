import { useState } from 'react';
import { ArrowRight, ExternalLink, GitBranch, ScanSearch } from 'lucide-react';
import { Log } from './Activity.js';
import type { Archive } from './contracts.js';
import { Facts, Hint, Identifier, Jump, short } from './ui.js';
import type { ViewProps } from './Views.js';

type RecordProps = { history: Archive; item: Archive['team'] };
export function GateChange({ item }: Pick<RecordProps, 'item'>) {
  return <div className="gate-change"><div><small>Seed scan</small><strong>ERROR</strong></div><ArrowRight aria-label="changed to"/>
    <div><small>Candidate · {item.scan} UTC</small><strong>{item.gate}</strong></div></div>;
}
function Links({ history: a, item }: RecordProps) {
  return <div className="actions links"><a href={`https://github.com/${a.repository}/actions/runs/${item.actions}`} target="_blank" rel="noreferrer">GitHub Actions <ExternalLink/></a>
    <a href={`https://sonarcloud.io/dashboard?id=Chetantupe0303_nightguard-demo&pullRequest=${item.pr}`} target="_blank" rel="noreferrer">Sonar PR #{item.pr} <ExternalLink/></a></div>;
}
export function Dossier({ history: a, item, section = 'vault' }: RecordProps & { section?: 'vault' | 'pulls' | 'gates' }) {
  const team = item.pr === a.team.pr;
  const phase = team ? 3 : 4;
  const branch = `demo/phase${phase}-s7773`;
  const ce = team ? 'Owner inspected · API returned 404' : 'Awaiting task proof';
  return <section className={`panel dossier ${section}`}>
    <div className="heading"><h2>Draft #{item.pr} · {team ? 'Handoffs' : 'Recovery'}</h2><span className="tag amber">Merge blocked</span></div>
    {section === 'gates' && <><GateChange item={item}/><p>{a.rule} · MINOR · {a.source}:10</p>
      <Facts rows={[[ 'Candidate', item.sha], ['Foundation checks', <b>Passed</b>], ['Sonar app & gate', <b>Passed</b>], ['Finding', <b>{item.resolution}</b>],
        ['Automated CE proof', <span className="pending">Unverified</span>]]}/></>}
    {section === 'pulls' && <><p><GitBranch size={16}/> {branch} → main</p>
      <p>{team ? 'Delivery paused for approval. A separate approved update followed the lint correction.' : 'The coordinator adopted the existing draft after an interruption and human conflict review.'}</p>
      <Facts rows={[[ 'Head', item.sha], ['Protected base', a.base], ['Scan', `${item.gate} · ${item.resolution}`], ['Delivery', 'Human review required']]}/></>}
    {section === 'vault' && <div className="proof-line"><span>{a.rule} · {short(item.sha)}</span><b>{item.resolution}</b><span>{item.scan} UTC</span></div>}
    <p>Compute Engine · {ce}</p>
    <details><summary>Execution receipts &amp; limitations</summary>
      <Facts rows={[[ 'Finding', item.issue], ['Head', item.sha], ['Base', a.base], ['Run', item.run], ['Task', item.task], ['Actions', item.actions],
        ['Foundation / gate / Sonar app', 'Succeeded at this head'], ['Demo tests', team ? `${a.tests} passed` : 'Local verification acknowledged'],
        ['Combined source SHA-256', a.digest]]}/>
      <p>{team ? 'The supplemental Omega observation failed. Separate direct reads confirmed the checks.' : 'Operator review resolved a conflict. A later read exceeded its lease; the final observation still lacked task proof.'}</p>
      {team ? a.handoffs.map(h => <div className="receipt" key={h.process}><span>{h.time} · {h.role} / {h.stage}</span><Identifier value={`agent_process_${h.process}`} label={`${h.role} process`}/></div>) :
        <Facts rows={[[ 'Workflow', a.workflow], ...a.checkpoints.map((id, i): [string, string] => [`Checkpoint ${i+1}`, id])]}/>}
      <small>Historical · docs/evidence/phase-{phase}-live.md</small>
    </details><Links history={a} item={item}/>
  </section>;
}
export function Evidence({ page, history: a, data, go }: ViewProps) {
  const [query, search] = useState('');
  const r = data?.report;
  const section = page === 'gates' || page === 'pulls' ? page : 'vault';
  const matches = a ? [a.team, a.recovery].filter(item => {
    const scope = item === a.team ? ['handoffs', a.tests, ...a.handoffs.map(h => h.process)] : ['recovery', a.workflow, ...a.checkpoints];
    return [a.rule, `#${item.pr}`, ...Object.values(item), ...scope].join(' ').toLowerCase().includes(query.trim().toLowerCase());
  }) : [];
  return <>
    {r && <section className="panel"><h2>Selected shift · {short(r.id)}</h2><Facts rows={[[ 'Drafts created', r.pullRequestsCreated.length], ['Hosted quality gate', r.qualityGate],
      ['Verifier latency (ms)', r.metrics.verificationLatencyMs.join(', ') || 'Not observed'], ['Verification failures', r.metrics.verificationFailures]]}/>
      <Jump action={() => go('report')}>Open report and receipts</Jump></section>}
    {section === 'gates' && <><section className="panel"><h2>Candidate verification</h2><p>A green scan is necessary, not sufficient. The exact head, base and successful Compute Engine task must agree. Missing automated task evidence keeps both drafts blocked.</p></section>
      {data && <Log title="Verifier receipts" events={data.events.filter(e => e.agent === 'verifier')}/>}</>}
    {section === 'pulls' && <section className="panel"><h2>Publication boundary</h2><p>People own release decisions. The scheduler cannot open pull requests. Local repairs need separate publication approval, and approval cannot override incomplete checks.</p>
      {r ? r.tasks.filter(t => t.state === 'publication_required').map(t => <Identifier key={t.taskId} label="Task" value={t.taskId}/>) : <small>No shift selected</small>}
      {r && !r.metrics.locallyVerified && <small>No locally verified repairs</small>}</section>}
    {section === 'vault' && a && <label className="search"><ScanSearch/> Search historical records<input type="search" placeholder="Draft #, rule, issue, SHA, run or workflow ID" value={query} onChange={e => search(e.target.value)}/></label>}
    <Hint>Historical · 18 Dec 2026 · {a?.repository}. Controlled demonstrations updated existing drafts. Links may now show newer results.</Hint>
    {a ? matches.length ? <div className={section === 'gates' ? 'columns' : 'register'}>{matches.map(item => <Dossier key={item.pr} history={a} item={item} section={section}/>)}</div> :
      <Hint>No matching historical receipts. Clear the search to see both drafts.</Hint> : <Hint alert>Historical archive unavailable. Check the reviewed Phase 3 and 4 receipts.</Hint>}
    {section === 'vault' && data && <Log events={data.events}/>}
  </>;
}
