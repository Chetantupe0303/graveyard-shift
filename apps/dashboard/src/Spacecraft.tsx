import { useEffectEvent, useLayoutEffect, useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { polar } from './orbitMath.js';

export function position(angle: number, offset = 0) {
  const unit = polar(0, 0, 1, angle);
  return { x: 380 + (306 + offset) * unit.x, y: 210 + (168 + offset) * unit.y };
}

// Tangent to the *ellipse*, not the angle of its polar parameter.
function heading(angle: number) {
  const v = polar(0, 0, 1, angle);
  return Math.atan2(168 * v.x, -306 * v.y) * 180 / Math.PI;
}

function Hull({ thrust }: { thrust: boolean }) {
  return <g className="craft">
    <defs>
      <linearGradient id="titanium" x2="0" y2="1">
        <stop stopColor="#577386"/><stop offset=".32" stopColor="#e3f7ff"/>
        <stop offset=".53" stopColor="#fff"/><stop offset=".59" stopColor="#aac6d7"/>
        <stop offset="1" stopColor="#314559"/>
      </linearGradient>
      <linearGradient id="plume">
        <stop stopColor="#41cfc8" stopOpacity="0"/><stop offset=".54" stopColor="#5dddeb" stopOpacity=".42"/>
        <stop offset=".85" stopColor="#affff9"/><stop offset="1" stopColor="#fff"/>
      </linearGradient>
      <radialGradient id="engine-light"><stop stopColor="#eaffff"/><stop offset="1" stopColor="#69eaff" stopOpacity="0"/></radialGradient>
    </defs>
    {[-1,1].map(side => <g key={side} transform={`scale(1 ${side})`}>
      <path fill="#223748" stroke="#bddbeb" strokeWidth=".7" d="M10 2 -13 15 -19 14 -11 3Z"/>
      <path fill="url(#titanium)" d="M8 3 -14 13 -10 7 -12 4Z"/>
      <path fill="#081621" d="M0 5 -13 12 -8 6Z"/>
      <path fill="#82fce2" d="M-13 14 -17 14 -16 12Z"/>
      <rect x="-16" y="4" width="17" height="4.8" rx="2.4" fill="url(#titanium)"/>
      <path fill="#172939" stroke="#7c9eae" strokeWidth=".6" d="M-13 5 -19 4 -19 9 -13 8Z"/>
      {thrust && <g className="exhaust">
        <ellipse fill="url(#engine-light)" cx="-20" cy="6.5" rx="8" ry="5"/>
        <path className="jet" fill="url(#plume)" d="M-19 4.4 C-24 3 -27 5 -33 4.6 Q-46 6 -61 6.5 Q-42 8 -34 8.7 C-28 8 -23 10 -19 8.6Z"/>
        <path fill="url(#plume)" d="M-19 5 Q-22 4.5 -25 6.5 Q-28 4.9 -32 6.5 Q-35 5.5 -43 6.5 Q-35 7.5 -32 6.5 Q-28 8.1 -25 6.5 Q-22 8.5 -19 8Z"/>
        <path className="jet-core" fill="#f5ffff" d="M-19 5.2 -27 6.5 -19 7.8Z"/>
        <path className="ion" stroke="#b8fff9" strokeWidth=".6" d="M-24 6.5 H-29"/>
      </g>}
    </g>)}
    <path fill="url(#titanium)" stroke="#162e40" strokeWidth=".8" d="M24 0 Q10 -5 -2 -5 L-15 -4 -12 0 -15 4 -2 5 Q10 5 24 0Z"/>
    <path fill="#092e40" d="M13 0 Q6 -4 1 -3 L-1 0 1 3 Q6 4 13 0"/>
    <path fill="#67e8ea" d="M10 -.6 2 -2.5 1 -.8Z"/>
    <path fill="#344858" d="M-5 -3 -10 -2 -13 0 -10 2 -5 3Z"/>
    <path fill="#fcffff" d="M-7 0 -21 -1 -18 1Z"/>
  </g>;
}

// Park in the open arc ahead of the first marker, outside the event hit areas.
export function DockedShip() {
  return <svg aria-hidden="true" className="flight-layer docked-ship" viewBox="0 0 760 370">
    <g transform="translate(175 337) rotate(-142) scale(1.25)"><Hull thrust={false} /></g>
  </svg>;
}

export type FlightMemory = { cursor: number | null; speed: number; body: Body | null };

type Flight = {
  memory: FlightMemory;
  orbit: RefObject<SVGSVGElement | null>;
  at: number;
  next: number | undefined;
  index: number;
  active: boolean;
  speed: number;
  enabled: boolean;
  drifting: boolean;
  suspended: boolean;
  advance: () => void;
};

export function Spacecraft({ memory, orbit, at, next, index, active, speed, enabled, drifting, suspended, advance }: Flight) {
  const ship = useRef<SVGGElement>(null);
  const clock = useRef({ index, part: 0 });
  const arrived = useEffectEvent(advance);
  // One deadline per leg, no React state changes between recorded events.
  useLayoutEffect(() => {
    if (clock.current.index !== index) clock.current = { index, part: 0 };
    const leg = clock.current;
    const start = performance.now();
    const duration = 1050 / speed;
    const progress = () => Math.min(1, leg.part + (performance.now() - start) / duration);
    let frame = 0;
    function draw(part: number) {
      // Hold the center over the receipt briefly before continuing along its track.
      const t = Math.max(0, (part - .16) / .84);
      const angle = at + ((next ?? at) - at) * t;
      const { x, y } = position(angle);
      ship.current?.setAttribute('transform', `translate(${x} ${y}) rotate(${heading(angle)})`);
    }
    function fly() {
      const t = progress();
      draw(t);
      if (t < 1) frame = requestAnimationFrame(fly);
    }
    draw(leg.part);
    if (!active) return;
    if (enabled && next !== undefined) frame = requestAnimationFrame(fly);
    const timer = window.setTimeout(() => { draw(1); arrived(); }, duration * (1 - leg.part));
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      leg.part = progress();
    };
  }, [at, next, active, enabled, index, speed]);

  if (!enabled) return null;
  if (drifting) return <FreeFlight memory={memory} orbit={orbit} at={at} suspended={suspended} />;
  return <svg aria-hidden="true" className="flight-layer" viewBox="0 0 760 370">
    <g ref={ship} className="orbital-ship"><Hull thrust={active && next !== undefined} /></g>
  </svg>;
}

type Body = { x: number; y: number; vx: number; vy: number; bearing: number; turn: number };
const margin = 29;
const clamp = (n: number, size: number) => Math.max(margin, Math.min(size - margin, n));

export function coast(body: Body, dt: number, width: number, height: number) {
  // Preserve momentum after a throw, then gradually settle to coasting speed.
  const angle = Math.atan2(body.vy, body.vx) + body.turn * dt;
  const speed = 58 + (Math.hypot(body.vx, body.vy) - 58) * Math.exp(-dt * 0.84);
  body.vx = Math.cos(angle) * speed;
  body.vy = Math.sin(angle) * speed;
  body.x += dt * body.vx;
  body.y += dt * body.vy;
  if (body.x < margin || body.x > width - margin) body.vx = (body.x < margin ? 1 : -1) * Math.abs(body.vx);
  if (body.y < margin || body.y > height - margin) body.vy = (body.y < margin ? 1 : -1) * Math.abs(body.vy);
  body.x = clamp(body.x, width);
  body.y = clamp(body.y, height);
  const delta = Math.atan2(body.vy, body.vx) - body.bearing;
  body.bearing += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-dt * 4));
}

function FreeFlight({ orbit, at, suspended, memory }: Pick<Flight, 'orbit' | 'at' | 'suspended' | 'memory'>) {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const rect = orbit.current!.getBoundingClientRect();
    const origin = position(at);
    const bearing = heading(at) * Math.PI / 180;
    const body = memory.body ??= {
      x: rect.left + origin.x * rect.width / 760, y: rect.top + origin.y * rect.height / 370,
      vx: Math.cos(bearing) * 96, vy: Math.sin(bearing) * 96, turn: 0, bearing,
    };
    function paint() {
      el.style.transform = `translate3d(${body.x - margin}px,${body.y - margin}px,0) rotate(${body.bearing}rad)`;
    }
    paint();
    if (suspended) return;
    let last = performance.now();
    let nextTurn = last + 950;
    let drag: { id: number; x: number; y: number; time: number; moved: boolean } | undefined;
    let frame = 0;
    let pointer: { x: number; y: number } | null = null;
    let impact = -Infinity;
    let impulseX = 0, impulseY = 0;
    const field = el.querySelector<SVGGElement>('.gravity-wave')!;
    function wave(now: number) {
      impact = now;
      // Freeze the pressure wave at the point of contact, not on the moving ship.
      impulseX = body.x;
      impulseY = body.y;
    }
    function approach(e: PointerEvent) {
      if (e.pointerType === 'mouse' && !e.buttons) pointer = { x: e.clientX, y: e.clientY };
    }
    function leave() { pointer = null; }
    function glide(now: number) {
      if (!drag) {
        if (now >= nextTurn) {
          body.turn = (Math.random() - .5) * .86;
          nextTurn = now + 900 + Math.random() * 2300;
        }
        const dt = Math.min(.05, (now - last) / 1000);
        if (pointer && now - impact > 650) {
          const dx = pointer.x - body.x, dy = pointer.y - body.y;
          const distance = Math.hypot(dx, dy);
          if (distance < 24) {
            wave(now);
            const a = distance < 1 ? body.bearing + Math.PI : Math.atan2(-dy, -dx);
            body.vx = 195 * Math.cos(a);
            body.vy = 195 * Math.sin(a);
          } else if (distance < 128) {
            const attraction = 310 * dt * (1 - distance / 128) / distance;
            body.vx += dx * attraction;
            body.vy += dy * attraction;
          }
        }
        coast(body, dt, innerWidth, innerHeight);
        paint();
      }
      const age = Math.min(1, (now - impact) / 650);
      if (age < 1) {
        const radius = 12 + 64 * (1 - (1 - age) ** 3);
        field.setAttribute('transform', `rotate(${-body.bearing * 180 / Math.PI}) translate(${impulseX - body.x} ${impulseY - body.y}) scale(${radius})`);
        field.setAttribute('opacity', String(.9 * (1 - age) ** 2));
      } else if (impact !== -Infinity) {
        field.setAttribute('opacity', '0');
        impact = -Infinity;
      }
      last = now;
      frame = requestAnimationFrame(glide);
    }
    function kick() {
      wave(performance.now());
      const direction = Math.atan2(body.vy, body.vx) + Math.PI * (0.62 + Math.random() * 0.76);
      body.vx = Math.cos(direction) * 235;
      body.vy = Math.sin(direction) * 235;
    }
    function grab(e: PointerEvent) {
      if (!e.isPrimary || e.button !== 0) return;
      pointer = null;
      wave(performance.now());
      el.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, moved: false };
    }
    function move(e: PointerEvent) {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      const factor = Math.min(1000 / Math.max(8, e.timeStamp - drag.time), 480 / Math.hypot(dx, dy));
      body.vx = dx * factor;
      body.vy = dy * factor;
      body.x = clamp(body.x + dx, innerWidth);
      body.y = clamp(body.y + dy, innerHeight);
      drag = { ...drag, x: e.clientX, y: e.clientY, time: e.timeStamp, moved: true };
      paint();
    }
    function release(e: PointerEvent) {
      if (e.pointerId !== drag?.id) return;
      if (!drag.moved) kick();
      drag = undefined;
    }
    function redirect(e: MouseEvent) { if (e.detail === 0) kick(); }
    window.addEventListener('pointermove', approach);
    document.documentElement.addEventListener('pointerleave', leave);
    window.addEventListener('blur', leave);
    el.addEventListener('pointerdown', grab);
    el.addEventListener('pointermove', move);
    el.addEventListener('lostpointercapture', release);
    el.addEventListener('click', redirect);
    frame = requestAnimationFrame(glide);
    return () => {
      cancelAnimationFrame(frame);
      field.setAttribute('opacity', '0');
      window.removeEventListener('pointermove', approach);
      document.documentElement.removeEventListener('pointerleave', leave);
      window.removeEventListener('blur', leave);
      el.removeEventListener('pointerdown', grab);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('lostpointercapture', release);
      el.removeEventListener('click', redirect);
    };
  }, [orbit, at, suspended, memory]);
  return createPortal(<button ref={ref} className="free-ship" type="button" disabled={suspended}
    aria-label="Redirect drifting ship" title="Tap to redirect · Drag and release to throw">
    <svg viewBox="-29 -29 58 58" aria-hidden="true">
      <g className="gravity-wave" opacity="0" fill="none" stroke="#93ffe5">
        <circle r="1" strokeWidth="1.3" vectorEffect="non-scaling-stroke" />
        <circle r=".76" strokeWidth="3" strokeOpacity=".38" vectorEffect="non-scaling-stroke" />
      </g>
      <Hull thrust={false} />
    </svg>
  </button>, document.body);
}
