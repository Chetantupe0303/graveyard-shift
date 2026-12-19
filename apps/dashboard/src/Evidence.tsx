import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Pause, Play, RotateCcw } from 'lucide-react';
import { roles } from './Activity.js';
import type { Archive } from './contracts.js';
import { Dossier } from './Records.js';
import { Hint, Identifier } from './ui.js';

function Code({ text, added }: { text: string; added: boolean }) {
  const parts = text.split(/(Number\.isFinite|const total|let total = 0;\n {2}total|isFinite|if|throw|new|RangeError|'overflow'|reduce)/);
  return <pre><span>{added ? '+ After' : '− Before'}</span>{parts.map((part, i) => {
    if (!(i % 2)) return part;
    return /^(Number\.isFinite|isFinite|const total|let total)/.test(part) ? <mark key={i}>{part}</mark> : <i key={i}>{part}</i>;
  })}</pre>;
}
export function Inspector({ history: a, step }: { history: Archive; step: number }) {
  const [split, setSplit] = useState(true);
  return <section className="panel inspector"><div className="heading"><h2>Before / After</h2>
    <button className="layout-switch" onClick={() => setSplit(!split)}>{split ? 'Stack changes' : 'Compare side by side'}</button></div>
    <p>{a.source} · final reviewed diff · draft #2</p>
    {[1, 0].map(i => {
      const change = a.changes[i]!;
      return <div key={i} className={step === (i ? 5 : 8) ? 'change current' : 'change'}>
        <h3>{i ? 'L10 · Check the number without converting it' : 'L5–6 · Remove an unused starting value'}</h3>
        <div className={split ? 'diff split' : 'diff'}><Code text={change.before} added={false}/><Code text={change.after} added/></div>
        <p>{i ? 'The intermediate is already numeric. Number.isFinite avoids coercion and preserves the overflow check.' : 'Lint stopped publication. A second approved Tirion proposal assigns the sum once instead of immediately overwriting zero.'}</p>
      </div>;
    })}
  </section>;
}
const stages = [
  ['Discovery', 'SonarQube flagged a global finite check on a number.'],
  ['Risk assessment', 'Risk scoped the edit to one file and a low-risk rule.'],
  ['Approval boundary', 'The plan stopped before any edit. A person had to approve it.'],
  ['Planning', 'Approved intake resumed planning for the same task.'],
  ['Admission', 'The low-risk assessment allowed the restricted repair request.'],
  ['Tirion repair', 'Tirion replaced the global guard with Number.isFinite.'],
  ['Independent review', 'Verifier checked the receipt and finding independently of Tirion.'],
  ['Delivery hold', 'The workflow stopped for publication approval. Later checks were separate.'],
  ['Lint correction', 'A separately authorized proposal removed the dead initializer.'],
  ['Quality gate', 'The updated draft passed the SonarQube scan at the recorded head.'],
  ['Delivery decision', 'Direct reads confirmed FIXED. Automated Compute Engine proof was missing. Merge blocked.'],
] as const;
export function Replay({ history: a }: { history: Archive }) {
  const [step, select] = useState(0);
  const [playing, play] = useState(false);
  const [speed, setSpeed] = useState(1);
  const last = stages.length - 1;
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      select(step + 1);
      if (step + 1 === last) play(false);
    }, 3400 / speed);
    return () => window.clearTimeout(timer);
  }, [playing, step, speed, last]);
  function seek(n: number) { play(false); select(n); }
  const moments = [...a.handoffs.map(h => ({ time: h.time, name: h.role, result: h.stage, receipt: `agent_process_${h.process}` })),
    { time: '10:09:54', name: 'Tirion', result: 'Initializer correction approved separately', receipt: a.digest },
    { time: a.team.scan, name: 'SonarQube', result: `Gate ${a.team.gate} · ${a.team.resolution}`, receipt: a.team.sha },
    { time: '10:19:39', name: 'Direct verification', result: 'Stable head and base · automated CE proof unavailable', receipt: a.team.task }];
  const current = moments[step]!;
  const [title, narrative] = stages[step]!;
  return <><section className="panel replay"><div className="heading"><h2>Repair replay</h2><span className="tag iris">Historical · draft #2 · playback only</span></div>
    <p>18 Dec 2026 · {a.rule} · Recorded sequence, not real-time intervals. Nothing runs or ships.</p>
    <div className="transport">
      <button className="primary" onClick={() => { if (step === last) select(0); play(!playing); }}>{playing ? <Pause/> : <Play/>}{playing ? 'Pause' : 'Play'}</button>
      <button title="Restart from discovery" aria-label="Restart" onClick={() => seek(0)}><RotateCcw/></button>
      <button disabled={!step} onClick={() => seek(step - 1)}><ArrowLeft/> Previous</button>
      <button disabled={step === last} onClick={() => seek(step + 1)}>Next receipt <ArrowRight/></button>
      <select aria-label="Playback speed" value={speed} onChange={e => setSpeed(Number(e.target.value))}>{[.5, 1, 1.5, 2].map(s => <option key={s} value={s}>{s}×</option>)}</select>
    </div>
    <input type="range" min={0} max={last} aria-label="Recorded step" aria-valuetext={`${title}, ${current.time} UTC`} value={step} onChange={e => seek(e.target.valueAsNumber)}/>
    <div className="journey">{moments.map((m, i) => <button key={m.receipt} title={`${stages[i]![0]} · ${m.time} UTC`} aria-label={`Step ${i + 1}: ${m.name} · ${stages[i]![0]}`} aria-pressed={step === i} onClick={() => seek(i)}>{stages[i]![0]}</button>)}</div>
    <div className="now" aria-live="polite"><div key={step}><small>{step + 1} / {moments.length} · {current.time} UTC · {current.name}</small><h3>{title}</h3><p>{narrative}</p>
      <strong>{current.result}</strong><Identifier value={current.receipt} label="Execution receipt"/></div>
      <ol aria-label="Recorded role sequence">{(Object.keys(roles) as (keyof typeof roles)[]).map(role => {
        const [name, Icon] = roles[role];
        return <li key={role} aria-current={name.toLowerCase() === current.name.toLowerCase() ? 'step' : undefined}><Icon/>{name}</li>;
      })}</ol>
    </div>
    <div className="proof-line"><span>Final evidence · {a.tests} tests passed</span><b>Gate {a.team.gate} · {a.team.resolution}</b><span className="pending">Merge blocked</span></div>
  </section><Inspector history={a} step={step}/><Dossier history={a} item={a.team}/></>;
}
export function Recovery({ history: a }: { history: Archive }) {
  const moments = [
    ['15:16:52.874', 'Execution', 'The coordinator admitted one repair on the isolated demo branch.', null],
    ['15:17:52.143', 'Interrupted', 'The edit existed, but its acknowledgement did not. Omega retained the repair checkpoint.', a.checkpoints[0]],
    ['15:21:51', 'Recovered', 'Fence 3 resumed the same checkpoint. The coordinator adopted the reviewed edit instead of dispatching a duplicate.', a.checkpoints[0]],
    ['15:23:02.922', 'Interrupted', 'Git returned before the push was acknowledged. The next step was to inspect the remote state.', a.checkpoints[1]],
    ['15:25:11', 'Reconciliation blocked', 'Conflicting PR details stopped the run. No push retry.', a.checkpoints[1]],
    ['Before resume', 'Human review', 'An operator investigated the conflict. Fence 6 recorded a review of the exact candidate.', null],
    ['15:34:53', 'Resumed', 'Fence 7 adopted the existing branch and draft. One repair commit, no duplicate draft.', a.checkpoints[2]],
    ['15:47:35', 'Final verification', 'Gate OK and issue FIXED, but automated Compute Engine task proof was still missing.', null],
  ] as const;
  return <section className="panel recovery"><div className="heading"><h2>Two interruptions. One repair.</h2><span className="tag iris">Historical · draft #3</span></div>
    <p>18 Dec 2026 UTC · controlled coordinator kills, not an unattended run. No model call was killed.</p>
    <Identifier label="Omega workflow" value={`workflow_run_${a.workflow}`}/>
    <ol className="timeline">{moments.map(([time, name, story, checkpoint]) => <li key={time} data-state={name}><time>{time}</time><div><strong>{name}</strong><p>{story}</p>
      {checkpoint && <div className="receipt">Durable checkpoint <Identifier label="Checkpoint" value={`workflow_checkpoint_${checkpoint}`}/></div>}</div></li>)}</ol>
    <Hint>One dispatch each for repair, commit, verification and push. The draft already existed. Reconciliation does not guarantee exactly-once delivery.</Hint>
  </section>;
}
