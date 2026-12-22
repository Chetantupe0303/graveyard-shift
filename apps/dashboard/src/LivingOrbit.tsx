import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { FileCheck2, GitPullRequest, Pause, Play, Radar, RotateCcw, ShieldCheck, Wrench } from 'lucide-react';
import { ARC_END_DEG, ARC_START_DEG, type EvidenceDestination, type OrbitPoint, type OrbitTimeline } from './orbitMath.js';
import { clock, stamp } from './clock.js';
import { DockedShip, position, Spacecraft, type FlightMemory } from './Spacecraft.js';
import { Singularity } from './Singularity.js';

// Only the time axis is projected. The artwork never changes a marker's position.
function track(start: number, end: number, offset = 0) {
  const a = position(start, offset);
  const b = position(end, offset);
  return `M${a.x} ${a.y} A${306 + offset} ${168 + offset} 0 ${end - start > 180 ? 1 : 0} 1 ${b.x} ${b.y}`;
}

export function segments(points: OrbitPoint[]) {
  let previous: OrbitPoint | undefined;
  const paths: string[] = [];
  for (const p of points) {
    if (p.kind === 'failure') { previous = undefined; continue; }
    if (previous && !p.startsSegment && previous.angleDeg < p.angleDeg) {
      paths.push(track(previous.angleDeg, p.angleDeg));
    }
    previous = p;
  }
  return paths.join(' ');
}

// The departure point is exactly the SVG marker. Bend tangentially into
// the near edge of the tilted plasma belt without crossing the shadow.
function trajectory(p: OrbitPoint) {
  const { x, y } = position(p.angleDeg);
  const side = x < 380 ? -1 : 1;
  const arc = y < 206 ? -1 : 1;
  const endX = 380 + side * 103;
  const endY = 219 - side * 16;
  return `M${x} ${y} C${x + side * (380 - Math.abs(x - 380)) * 0.34} ${y + 58 * arc}, ${380 + side * 94} ${206 + 74 * arc}, ${endX} ${endY}`;
}

function explain(p: OrbitPoint) {
  if (p.outcome === 'Awaiting receipt') return 'Check in progress. Waiting for a receipt.';
  if (p.unconfirmed) return p.backoff ? 'No receipt. The next check was delayed.' : 'No receipt. Continuous observation was interrupted.';
  if (!p.workflow) return `${p.agent} · ${p.step.replaceAll('_', ' ')} · ${p.outcome}`;
  const change = p.change === 'stable' ? 'No change' : p.change === 'baseline' ? 'First reading' : p.outcome;
  return `${change} · Gate ${p.gate} · ${p.unresolved} unresolved · ${p.durationMs} ms`;
}

const watchRoles = [['Scout', Radar], ['Verifier', ShieldCheck], ['Checkpoint', FileCheck2]] as const;
const repairRoles = [['Scout', Radar], ['Risk', ShieldCheck], ['Tirion', Wrench], ['Verifier', FileCheck2], ['Delivery', GitPullRequest]] as const;

export function LivingOrbit({ timeline, onSelectPoint, onJump, stale, lightweight, inspecting, flight }: {
  flight: FlightMemory;
  timeline: OrbitTimeline;
  onSelectPoint: (point: OrbitPoint) => void;
  onJump: (dest: EvidenceDestination) => void;
  stale: boolean;
  lightweight: boolean;
  inspecting: boolean;
}) {
  const { points, isWatch, isLive, isSimulated, sixHourMarker } = timeline;
  const [focused, focus] = useState('');
  const [playing, play] = useState(false);
  const [drifting, drift] = useState(() => Boolean(flight.body));
  const [reduced, reduce] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const orbit = useRef<SVGSVGElement>(null);
  const [speed, setSpeed] = useState(flight.speed);
  const [cursor, seek] = useState(flight.cursor);
  useEffect(() => {
    flight.cursor = cursor;
    flight.speed = speed;
    if (!drifting) flight.body = null;
  }, [flight, cursor, speed, drifting]);
  const [hidden, hide] = useState(document.hidden);
  const [arrival, arrive] = useState<number>();
  const lastSeq = points.at(-1)?.seq ?? 0;
  const previous = useRef(lastSeq);
  const replay = cursor !== null && !isLive;
  const motion = !hidden && !stale && !lightweight && !inspecting;
  // Never shift an evidence bead. A spoke gives closely spaced timestamps
  // separate pointer targets even when their on-track footprints overlap.
  const handles = useMemo(() => points.map((p, i) => {
    const a = position(p.angleDeg);
    const close = (other?: OrbitPoint) => {
      if (!other) return false;
      const b = position(other.angleDeg);
      return Math.hypot(a.x - b.x, a.y - b.y) < 7;
    };
    if (!close(points[i - 1]) && !close(points[i + 1])) return null;
    const b = position(p.angleDeg, i % 2 ? 16 : -16);
    // A pair of polls needs enough room for the entire interruption diamond.
    if (p.pollNumber !== null) return { x: b.x - a.x, y: b.y - a.y };
    // Fan a cluster along its tangent too (several handoffs can be seconds apart).
    let start = i;
    let end = i;
    while (start > 0 && close(points[start - 1])) start--;
    while (end + 1 < points.length && close(points[end + 1])) end++;
    const spread = (i - (start + end) / 2) * 9;
    const tangent = position(p.angleDeg + 0.1);
    const length = Math.hypot(tangent.x - a.x, tangent.y - a.y);
    return { x: b.x - a.x + spread * (tangent.x - a.x) / length, y: b.y - a.y + spread * (tangent.y - a.y) / length };
  }), [points]);
  const max = Math.max(0, points.length - 1);
  const index = Math.min(cursor ?? max, max);
  const visible = useMemo(() => replay ? points.slice(0, index + 1) : points, [index, points, replay]);
  const current = points.find(p => p.id === focused) ?? (replay ? points[index] : points.find(p => p.unconfirmed) ?? points.find(p => p.kind === 'failure')) ?? visible.at(-1);
  const canFly = replay && !lightweight && !reduced && !stale;
  const pulse = motion && isWatch ? (replay && playing ? visible.at(-1)?.seq : isLive ? arrival : undefined) : undefined;
  const event = pulse && visible.find(p => p.seq === pulse && p.kind !== 'checkpoint');
  const failure = event && event.kind === 'failure' && event.outcome !== 'Awaiting receipt' ? event : undefined;
  const captured = event && event.workflow && !failure ? event : undefined;
  const last = visible.at(-1);

  useEffect(() => {
    const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!preference) return;
    const update = () => reduce(preference.matches);
    preference.addEventListener('change', update);
    return () => preference.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    const update = () => hide(document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  useEffect(() => {
    if (lastSeq > previous.current && isLive && motion) arrive(lastSeq);
    else arrive(undefined);
    previous.current = lastSeq;
  }, [lastSeq, isLive, motion]);
  useEffect(() => {
    if (stale || inspecting || isLive || hidden) play(false);
    if (!canFly) drift(false);
  }, [stale, inspecting, isLive, hidden, canFly]);

  function key(e: KeyboardEvent<SVGGElement>, i: number, p: OrbitPoint) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelectPoint(p);
      return;
    }
    const next = new Map([['ArrowRight', i + 1], ['ArrowLeft', i - 1], ['Home', 0], ['End', points.length - 1]]).get(e.key);
    if (next === undefined) return;
    e.preventDefault();
    const target = points[next];
    if (target) document.getElementById(`orbit-pt-${target.id}`)?.focus();
  }
  function scrub(value: number | null) {
    play(false);
    focus('');
    drift(false);
    seek(value);
  }
  const roles = isWatch ? watchRoles : repairRoles;
  return (
    <section className="orbit-stage" data-speed={replay ? speed : 1} aria-label="The Singularity · evidence timeline">
      {!isLive && points.length > 1 && <div className="transport" role="group" aria-label="Timeline playback">
        <button type="button" disabled={stale} onClick={() => {
          focus('');
          drift(false);
          if (!replay || (index >= max && !playing)) { seek(0); play(true); }
          else play(!playing);
        }}>
          {playing ? <Pause size={16} /> : <Play size={16} />}
          {playing ? 'Pause replay' : replay && index < max ? 'Resume replay' : 'Replay timeline'}
        </button>
        <div className="replay-scrubber">
          <input type="range" min="0" max={max} value={index} aria-label="Scrub orbital timeline"
            aria-valuetext={last && stamp(last.utc)} onChange={e => scrub(e.target.valueAsNumber)} />
          <small>{replay ? `${index + 1} / ${points.length} · ${last && clock(last.ms)} IST` : `${points.length} ${isWatch ? 'checks' : 'events'}`}</small>
        </div>
        <select aria-label="Orbit replay speed" className="replay-speed" value={speed} onChange={e => setSpeed(Number(e.target.value))}>
          {[0.5, 1, 1.5, 2, 4].map(s => <option key={s} value={s}>{s}×</option>)}
        </select>
        <button type="button" aria-label="Reset replay" title="Reset replay" onClick={() => scrub(null)}><RotateCcw size={16} /></button>
      </div>}
      <div className="sky">
        <Singularity light={lightweight} paused={inspecting} />
        <svg ref={orbit} viewBox="0 0 760 370" className="chronograph" role="group" aria-label={`${points.length} markers · use arrow keys, Home, End and Enter`}>
          <path className="axes" d={track(ARC_START_DEG, ARC_END_DEG, 9)} />
          <path className="thread" d={segments(visible)} />
          {captured && visible.length > 1 && <path key={captured.id} className="thread join" pathLength="1"
            d={segments(visible.slice(-2))} />}
          {timeline.timeTicks.map(t => {
            const a = position(t.angleDeg, 6);
            const b = position(t.angleDeg, 14);
            const label = position(t.angleDeg, 28);
            return <g key={t.fraction} className="orbit-tick">
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
              <text {...label} textAnchor="middle" dominantBaseline="middle">{t.label}</text>
            </g>;
          })}
          {sixHourMarker && <g className="threshold">
            <circle cx={position(sixHourMarker.angleDeg).x} cy={position(sixHourMarker.angleDeg).y} r="8" />
          </g>}
          {focused && current && <path className={`sightline ${current.kind}`} d={trajectory(current)} aria-hidden="true" />}
          {captured && <g className="plunge" key={`plunge-${captured.id}`} aria-hidden="true">
            <path className="wake" d={trajectory(captured)} pathLength="1" />
            <path className="spark" d={trajectory(captured)} pathLength="1" />
          </g>}
          {failure && <path className="disturbance" key={failure.id} d={trajectory(failure)} pathLength="1" aria-hidden="true" />}
          <g className={focused ? 'lens' : ''}>
            {points.map((p, i) => {
              const { x, y } = position(p.angleDeg);
              const active = current?.id === p.id;
              const handle = handles[i];
              return <g key={p.id} id={`orbit-pt-${p.id}`} transform={`translate(${x} ${y})`}
                role="button" tabIndex={active ? 0 : -1} className={`orbit-hit-group ${p.kind}${active ? ' selected' : ''}${i > index ? ' upcoming' : ''}`}
                aria-label={`${p.label}, ${stamp(p.utc)}, ${explain(p)}`}
                onMouseEnter={() => focus(p.id)} onMouseLeave={() => focus('')}
                onFocus={() => focus(p.id)} onBlur={() => focus('')}
                onClick={event => { event.currentTarget.focus(); onSelectPoint(p); }} onKeyDown={event => key(event, i, p)}>
                {handle ? <>
                  <line className="spoke" x2={handle.x} y2={handle.y} />
                  <circle cx={handle.x} cy={handle.y} r="3.6" className="grip" />
                  <circle className="orbit-hit-area" cx={handle.x * .72} cy={handle.y * .72} r={p.pollNumber === null ? 7 : 10} />
                  <circle className="orbit-hit-area" r="3.5" />
                </> : <circle r="7" className="orbit-hit-area" />}
                {p.kind === 'failure' ? <path className="fracture" d="M-9 -11 L-3 -6 -6 -3 0 0 4 4 3 7 9 12 M-5 0 0 -5 5 0 0 5Z" />
                  : p.kind === 'handoff' ? <rect x="-5" y="-2.5" width="10" height="5" rx="2" />
                    : <circle className="bead" r={p.kind === 'checkpoint' ? 3 : 4} />}
                {p.kind === 'recovery' && <circle r="6" className="target" />}
                {active && <circle cx={handle?.x} cy={handle?.y} r="9" className="target" />}
                {captured?.seq === p.seq && <g className="capture" aria-hidden="true">
                  <circle r="3.2" /><circle className="echo" r="8" />
                </g>}
                {failure === p && <circle className="shock" r="8" aria-hidden="true" />}
              </g>;
            })}
          </g>
        </svg>
        {!canFly && <DockedShip />}
        {replay && last && <Spacecraft memory={flight} orbit={orbit} at={last.angleDeg} next={points[index + 1]?.angleDeg}
          index={index} active={playing && !hidden && !inspecting && !stale} speed={speed} enabled={canFly}
          drifting={drifting} suspended={hidden || inspecting}
          advance={() => { if (index < max) seek(index + 1); else { play(false); drift(canFly); } }} />}
        {focused && current && !inspecting && <div className={`flight-tip${current.kind === 'failure' ? ' alert' : ''}`} role="tooltip">
          <strong>{current.label}</strong><time dateTime={current.utc}>{stamp(current.utc)}</time>
          <span>{explain(current)}</span>
          {current.checkpoint && <small>Checkpoint saved · Click for receipt</small>}
        </div>}
        <div className="sky-caption">
          <span>{drifting ? 'Replay complete' : replay ? isSimulated ? 'Replay · simulated' : 'Replay · recorded' : isSimulated ? 'Simulated fixture' : isWatch ? 'Omega watch' : timeline.source === 'archive' ? 'No active overnight shift selected' : 'Shift journal'}</span>
          <b>IST</b>
        </div>
      </div>
      <div className="telemetry">
        <div className="orbit-legend">
          <span><i className="leg-dot" />{isWatch ? 'Observation' : 'Event'}</span>
          {!isWatch && <span><i className="leg-ring" />Checkpoint</span>}
          {!isWatch && <span><i className="leg-pill" />Handoff</span>}
          {points.some(p => p.kind === 'recovery') && <span><i className="leg-double" />Recovery</span>}
          <span><i className="leg-diamond" />Interruption</span>
          {sixHourMarker && <span><i className="minimum-key" />6h minimum</span>}
          {drifting ? <button className="dock-ship" type="button" onClick={() => scrub(null)}>Dock ship</button> : <span>Hover or tap a point</span>}
        </div>
        {current ? <div className="lens-bar">
          <select aria-label="Choose an event to inspect" value={current.id} onChange={e => { play(false); focus(e.target.value); }}>
            {points.map(p => <option key={p.id} value={p.id}>{p.label} · {clock(p.ms,'second')}</option>)}
          </select>
          <button type="button" onClick={() => onSelectPoint(current)}>
            <span className={current.kind === 'failure' ? 'text-coral' : 'text-mint'}>{current.outcome}</span>
            <time>{clock(current.ms,'second')} IST</time>
            {current.gate && <span>Gate {current.gate}</span>}<b>Inspect ↗</b>
          </button>
        </div> : <p>Waiting for the first recorded event.</p>}
        <div className="workflow-strip" aria-label={isWatch ? 'Read-only watch workflow' : 'Historical five-agent repair workflow'}>
          {roles.map(([name, Icon], i) => <div key={name} className="role-step">
            {i > 0 && <span className="conduit" aria-hidden="true">{captured && <i key={captured.id} />}</span>}
            <button type="button" className="wf-node" onClick={() => {
              if (isWatch) {
                const point = visible.findLast(p => p.workflow && (i !== 2 || p.checkpoint));
                if (point) onSelectPoint(point);
                else onJump({ tab: 'morning' });
              } else onJump({ tab: 'proof', section: 'repair' });
            }}><Icon size={16} /><strong>{name}</strong></button>
          </div>)}
        </div>
        <small className="workflow-source">{drifting ? 'Engines off · Move your cursor near the ship, tap to redirect or drag to throw' : isWatch ? 'Each check scans the repository, verifies the result and saves a receipt.' : 'Historical repair roles · open Proof'}</small>
      </div>
    </section>
  );
}
