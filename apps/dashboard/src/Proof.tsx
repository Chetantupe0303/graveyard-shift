import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ExternalLink, Pause, Play, RotateCcw, ScanSearch } from 'lucide-react';
import { archiveTime } from './clock.js';
import type { Archive, Watch } from './contracts.js';
import { Inspector } from './Evidence.js';
import { Facts, Hint, Identifier } from './ui.js';
import './proof.css';

type ProofMode = 'repair' | 'recovery' | 'vault';

// The archive contract fixes the eight process handoffs in evidence order.
const handoffs = [
  ['SonarQube finding detected', 'A global finite check could convert its input before testing it.'],
  ['Risk triage & scoping', 'Risk limited the change to one file and a low-risk maintainability rule.'],
  ['Approval boundary stop', 'The workflow stopped for human approval before editing.'],
  ['Planning resumed', 'Approval let planning continue with the same task identity.'],
  ['Admission granted', 'Risk admitted a restricted Tirion proposal.'],
  ['Tirion replaced the global check', 'Number.isFinite avoids coercion while preserving the numeric overflow check.'],
  ['Independent verifier review', 'The verifier checked the finding and the repair receipt independently.'],
  ['Delivery approval hold', 'Publication required approval and another round of checks.'],
] as const;

function RepairLog({ archive: a, stale }: { archive: Archive; stale: boolean }) {
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const moments = [
    ...a.handoffs.map((h, i) => ({ time: h.time, role: h.role, result: h.stage, receipt: `agent_process_${h.process}`,
      title: handoffs[i]![0], story: handoffs[i]![1] })),
    { time: '10:09:54', role: 'tirion', result: 'Separate approval', receipt: a.digest,
      title: 'Lint correction', story: 'A second proposal removed the unused initializer.' },
    { time: a.team.scan, role: 'sonarqube', result: a.team.gate, receipt: a.team.sha,
      title: 'Candidate scan', story: 'The pull request passed at the recorded head commit.' },
    { time: '10:19:39', role: 'verification', result: 'Merge blocked', receipt: a.team.task,
      title: 'Final review', story: 'The head and base stayed unchanged, but the Compute Engine task lookup returned 404.' },
  ];
  const last = moments.length - 1;
  const current = moments[step]!;
  function seek(value: number) {
    setPlaying(false);
    setStep(value);
  }
  useEffect(() => {
    if (!playing) return;
    if (stale || step === last) { setPlaying(false); return; }
    const timer = window.setTimeout(() => setStep(step + 1), 2800 / speed);
    return () => window.clearTimeout(timer);
  }, [playing, step, speed, last, stale]);

  return <div className="repair-log">
    <div className="proof-transport">
      <button type="button" disabled={stale} onClick={() => { if (step === last) setStep(0); setPlaying(!playing); }}>
        {playing ? <Pause size={14} /> : <Play size={14} />}{playing ? 'Pause' : 'Play'}
      </button>
      <button type="button" aria-label="Restart" onClick={() => seek(0)}><RotateCcw size={15}/></button>
      <button type="button" aria-label="Previous step" disabled={!step} onClick={() => seek(step - 1)}><ArrowLeft size={15}/></button>
      <button type="button" aria-label="Next step" disabled={step === last} onClick={() => seek(step + 1)}><ArrowRight size={15}/></button>
      <select aria-label="Playback speed" value={speed} onChange={e => setSpeed(Number(e.target.value))}>
        {[0.5, 1, 1.5, 2].map(s => <option key={s} value={s}>{s}×</option>)}
      </select>
      <span>{step + 1} / {moments.length}</span>
      <input type="range" className="proof-scrub" min={0} max={last} value={step} aria-label="Recorded repair step"
        aria-valuetext={`${current.title}, ${archiveTime(current.time)}`} onChange={e => seek(e.target.valueAsNumber)} />
    </div>
    <div className="log-caption" aria-live="polite">
      <select aria-label="Jump to a repair event" value={step} onChange={e => seek(Number(e.target.value))}>
        {moments.map((m, i) => <option value={i} key={m.receipt}>{m.title}</option>)}
      </select>
      <time>{archiveTime(current.time)} · {current.role}</time>
      <strong>{current.result.replaceAll('_', ' ')}</strong>
      <Identifier label="Execution receipt" value={current.receipt} />
      <p>{current.story}</p>
    </div>
    <Inspector history={a} step={step} compact />
  </div>;
}

function Recovery({ archive: a }: { archive: Archive }) {
  const stops = [
    { time: '15:17:52.143', title: 'After the edit', loss: 'The edit existed, but its acknowledgement was lost.',
      resumed: '15:21:51', outcome: 'Fence 3 reused the reviewed edit without dispatching a second repair.' },
    { time: '15:23:02.922', title: 'After the push', loss: 'Git returned before acknowledgement. Conflicting PR details stopped a blind retry.',
      resumed: '15:34:53', outcome: 'After human review, fence 7 adopted the existing branch and draft. No duplicate PR.' },
  ];
  return <>
    <p className="recovery-note">Two controlled interruptions. Omega resumed the same workflow with operator assistance.</p>
    <ol className="breaks">
      {stops.map(s => <li key={s.time}>
        <div><h4>{s.title}</h4><time>{archiveTime(s.time)}</time></div>
        <p>{s.loss}</p>
        <div><strong>Resumed</strong><time>{archiveTime(s.resumed)}</time></div>
        <p>{s.outcome}</p>
      </li>)}
    </ol>
    <details className="checkpoint-log">
      <summary>Workflow &amp; {a.checkpoints.length} checkpoints</summary>
      <p>One repair admitted at {archiveTime('15:16:52.874')}. Reconciliation blocked at {archiveTime('15:25:11')}. Fence 6 recorded the operator’s candidate review before resume.</p>
      <Facts rows={[
        ['Workflow', <Identifier label="Omega workflow" value={`workflow_run_${a.workflow}`}/>],
        ...a.checkpoints.map((id, i): [string, React.ReactNode] => [ ['Edit', 'Push', 'Resume'][i]!, <Identifier label={`Checkpoint ${i + 1}`} value={`workflow_checkpoint_${id}`}/> ]),
      ]}/>
      <p>This demonstration does not establish exactly-once delivery or unattended qualification.</p>
    </details>
  </>;
}

function Receipts({ archive: a }: { archive: Archive }) {
  const [query, search] = useState('');
  const rows = [
    { item: a.team, label: 'Repair', branch: 'demo/phase3-s7773', scope: ['handoffs', a.digest, a.tests, ...a.handoffs.map(h => h.process)] },
    { item: a.recovery, label: 'Recovery', branch: 'demo/phase4-s7773', scope: [a.workflow, ...a.checkpoints] },
  ].filter(({ item, label, branch, scope }) => [a.rule, a.base, `Draft #${item.pr}`, label, branch, ...Object.values(item), ...scope]
    .join(' ').toLowerCase().includes(query.trim().toLowerCase().replace(/^(workflow_checkpoint_|workflow_run_|agent_process_)/, '')));
  return <>
    <div className="receipt-toolbar">
      <h3>Verification receipts</h3>
      <label className="receipt-search">
        <ScanSearch size={16} aria-hidden="true"/>
        <input aria-label="Search historical receipts" type="search" placeholder="Search draft, SHA, checkpoint…" value={query} onChange={e => search(e.target.value)} />
      </label>
    </div>
    {rows.map(({ item, label, branch }) => <div className="receipt-line" key={item.pr}>
      <details>
        <summary>Draft #{item.pr} · {label}</summary>
        <Facts rows={[
          ['Branch', `${branch} → main`], ['Finding', item.issue], ['Head SHA', item.sha], ['Base SHA', a.base],
          ['Run', item.run], ['Task', item.task], ['Actions run', item.actions],
        ]}/>
      </details>
      <span>Gate {item.gate} · {item.resolution}</span>
      <time>{archiveTime(item.scan)}</time>
      <div>
        <a href={`https://github.com/${a.repository}/actions/runs/${item.actions}`} target="_blank" rel="noreferrer">GitHub Actions <ExternalLink size={13}/></a>
        <a href={`https://sonarcloud.io/dashboard?id=Chetantupe0303_nightguard-demo&pullRequest=${item.pr}`} target="_blank" rel="noreferrer">Sonar PR #{item.pr} <ExternalLink size={13}/></a>
      </div>
    </div>)}
    {!rows.length && <Hint>No matching historical receipts. Clear the search to see both drafts.</Hint>}
  </>;
}

export function Proof({ history: a, data, stale, initialSection = 'repair' }: {
  history: Archive | undefined;
  data: Watch | undefined;
  stale: boolean;
  initialSection?: ProofMode;
}) {
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    if (initialSection !== 'repair') section.current?.focus();
  }, [initialSection]);
  if (!a) return <section className="panel">
    <h2>Historical proof archive unavailable</h2>
    <p>Check the reviewed Phase 3 and Phase 4 receipt files. NightGuard never substitutes synthetic data for missing historical evidence.</p>
    <Hint alert>Archive receipts unavailable.</Hint>
  </section>;
  return <article className="casebook">
    <header className="case-intro">
      <div className="proof-source">
        <span>Historical · nightguard-demo</span><span>18 Dec 2026</span>
        <span>{data ? `Separate from ${data.report.repository} · ${data.report.id.slice(0,8)} (${data.report.mode === 'simulated' ? 'simulated' : 'genuine'})` : 'Historical archive only'}</span>
      </div>
      <div className="verdict">
        <div>
          <h2>Issue fixed. <em>Merge blocked.</em></h2>
          <p>Both drafts passed their SonarQube scans. NightGuard couldn’t independently verify the Compute Engine tasks, so neither draft was cleared to merge.</p>
        </div>
        <div className="scan-result"><span>PR gate</span><b>ERROR</b><ArrowRight size={18}/><strong>{a.team.gate}</strong><small>Both drafts · not the main branch</small></div>
      </div>
    </header>
    <div className="case-columns">
      <section aria-labelledby="repair-title">
        <div className="case-heading"><h3 id="repair-title">Code repair</h3><span>Draft #{a.team.pr} · {a.rule}</span><strong>{a.tests} tests passed</strong></div>
        <RepairLog archive={a} stale={stale}/>
      </section>
      <section aria-labelledby="recovery-title" tabIndex={-1} ref={initialSection === 'recovery' ? section : null}>
        <div className="case-heading"><h3 id="recovery-title">Crash recovery</h3><span>Draft #{a.recovery.pr}</span></div>
        <Recovery archive={a}/>
      </section>
    </div>
    <section className="receipt-index" aria-label="Draft receipts" tabIndex={-1} ref={initialSection === 'vault' ? section : null}>
      <Receipts archive={a}/>
    </section>
  </article>;
}
