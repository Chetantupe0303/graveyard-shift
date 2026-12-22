// The journal and exports stay in UTC. Format only at the presentation boundary.
const zone = 'Asia/Kolkata';
const date = new Intl.DateTimeFormat('en-GB', { timeZone: zone, day: 'numeric', month: 'short' });
const time = (detail: 'minute' | 'second' | 'ms') => new Intl.DateTimeFormat('en-US', {
  timeZone: zone, hour: 'numeric', minute: '2-digit', hour12: true,
  ...(detail !== 'minute' && { second: '2-digit' }),
  ...(detail === 'ms' && { fractionalSecondDigits: 3 }),
});
const minute = time('minute');
const second = time('second');
const precise = time('ms');
export const clock = (ms: number, detail: 'minute' | 'second' | 'ms' = 'minute') =>
  (detail === 'minute' ? minute : detail === 'second' ? second : precise).format(ms).replace(/\s+/g, ' ');
export const localDate = (ms: number) => date.format(ms);
export const stamp = (iso: string | null) => iso
  ? `${localDate(Date.parse(iso))}, ${clock(Date.parse(iso), 'ms')} IST` : 'Not observed';
export function shiftWindow(iso: string, runtime: number) {
  const start = Date.parse(iso);
  const end = start + runtime;
  return `${localDate(start)}, ${clock(start)} – ${localDate(end)}, ${clock(end)} IST`;
}
export function archiveTime(value: string) {
  const ms = Date.parse(`2026-12-18T${value}Z`);
  return Number.isFinite(ms) ? `${clock(ms, value.includes('.') ? 'ms' : 'second')} IST` : value;
}
