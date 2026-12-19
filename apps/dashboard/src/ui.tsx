import { useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { ArrowRight, CircleAlert } from 'lucide-react';

export const human = (s: string) => s.replaceAll('_', ' ').toLowerCase();
export const short = (s: string) => s.slice(0, 8);
export const stamp = (s: string | null) => s ? s.slice(0, 19).replace('T', ' ') + ' UTC' : 'Not observed';
export function elapsed(ms: number) {
  return [ms / 3600000, ms / 60000 % 60, ms / 1000 % 60].map(n => String(Math.floor(n)).padStart(2, '0')).join(':');
}
export function Brand() {
  return <div className="brand"><svg viewBox="0 0 38 40" width="34" aria-hidden="true">
    <path fill="#56F2C4" d="M2 5 18 0l18 5v15L19 40 2 20Zm5 6v8l12 14 12-14v-8l-12 6Z" />
    <path fill="#080D19" d="M7 6 19 9 31 6 19 13Z"/><circle fill="#56F2C4" cx="19" cy="22" r="4"/>
  </svg>NightGuard <span>AI</span></div>;
}
// A decorative lunar engraving. Nothing in this illustration encodes telemetry.
export function Horizon() {
  return <svg className="horizon" viewBox="0 0 640 300" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
    <defs>
      <radialGradient id="sky"><stop stopColor="#425682"/><stop offset="1" stopColor="#101b30" stopOpacity="0"/></radialGradient>
      <linearGradient id="moon" x2="0.25" y2="1"><stop stopColor="#cbfff4"/><stop offset="1" stopColor="#56f2c4"/></linearGradient>
      <mask id="phase"><circle cx="427" cy="133" r="74" fill="white"/><circle cx="451" cy="110" r="65"/></mask>
    </defs>
    <ellipse fill="url(#sky)" cx="424" cy="150" rx="310" ry="300"/>
    {Array.from({ length: 60 }, (_, i) => <circle key={i} cx={80 + i * 179 % 560} cy={i * i * 23 % 200} r={i % 7 ? .65 : 1.4} fill="#adcced"/>)}
    <g stroke="#abbbec" fill="none" opacity=".34"><circle cx="427" cy="133" r="95" strokeDasharray="1 5"/>
      <circle cx="427" cy="133" r="115"/><circle cx="427" cy="133" r="151" strokeDasharray="54 6 1 6"/>
      <path d="M194 133h440M427 0v258" strokeDasharray="2 8"/></g>
    <path d="M282 69h16m-8-8v16m221 5h22m-11-11v22" stroke="#ccfff3"/>
    <circle cx="427" cy="133" r="74" fill="#121e38"/><circle cx="427" cy="133" r="74" mask="url(#phase)" fill="url(#moon)"/>
    <path d="m0 245 165-46 82 20 91-51 45 25 51-17 24 7 84-41 98 38v120H0" fill="#1e3450"/>
    {Array.from({ length: 25 }, (_, i) => <path key={i} d={`M0 ${210+i*4} Q90 ${135+i*6} 216 ${205+i*3} T420 ${202+i*4} T680 ${159+i*6}`} stroke="#73b9c9" strokeOpacity=".36" fill="none"/>)}
    <path d="M0 230q119-68 260 2t380-43v111H0Z" fill="#101d31"/>
    {Array.from({ length: 20 }, (_, i) => <path key={i} d={`M0 ${230+i*4}q119 -68 260 2t380 ${-43+i*2}`} stroke="#75ddd2" strokeOpacity=".32" fill="none"/>)}
  </svg>;
}
export function Hint({ children, alert = false }: { children: ReactNode; alert?: boolean }) {
  return <div className={alert ? 'hint error' : 'hint'}>{alert && <CircleAlert size={18}/>}{children}</div>;
}
export function Identifier({ value, label }: { value: string; label: string }) {
  const [result, feedback] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      feedback('Copied');
    } catch { feedback('Select the full ID to copy'); }
  }
  return <div className="identifier"><details><summary title={`Show full ${label}`}>{short(value.replace(/^(agent_process_|workflow_checkpoint_|workflow_run_)/, ''))}…{value.slice(-4)}</summary><code>{value}</code></details>
    <button title={`Copy ${label}`} aria-label={`Copy ${label}`} onClick={() => { void copy(); }}>{result === 'Copied' ? <Check/> : <Copy/>}</button>
    <small role="status">{result}</small></div>;
}
export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return <dl>{rows.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{typeof value === 'string' && /^[a-f0-9-]{36,64}$/.test(value) ? <Identifier label={key} value={value}/> : value ?? 'Unavailable'}</dd></div>)}</dl>;
}
export function Jump({ children, action }: { children: ReactNode; action: () => void }) {
  return <button className="jump" onClick={action}>{children}<ArrowRight size={16}/></button>;
}
export function Stats({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="stats">{rows.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value ?? '—'}</dd></div>)}</dl>;
}
