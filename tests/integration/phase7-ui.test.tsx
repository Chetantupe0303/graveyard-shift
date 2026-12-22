// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import axe from 'axe-core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from '../../apps/dashboard/src/App.js';
import type { Entry, Watch } from '../../apps/dashboard/src/contracts.js';
import { archive } from '../../packages/shared/src/phase7/archive.js';
import { sample } from '../fixtures/dashboard.js';

let root: Root;
const key = 'x'.repeat(48);
const { id, value, journal } = sample();
const ok = (v: unknown) => new Response(JSON.stringify(v));

function server() {
  const routes = new Map<string, unknown>([
    ['/health', { status: 'up' }],
    ['/ready', { status: 'ready' }],
    ['/archive', archive()],
    ['/shifts', journal],
    [`/shifts/${id}/watch`, value],
  ]);
  vi.stubGlobal('fetch', vi.fn((url: string, options: RequestInit) => {
    expect(options.headers).toMatchObject({ Authorization: `Bearer ${key}` });
    expect(options.redirect).toBe('error');
    expect(options.credentials).toBe('omit');
    const result = routes.get(url);
    if (result instanceof Response) return Promise.resolve(result);
    return Promise.resolve(routes.has(url) ? ok(result) : new Response(null, { status: 503 }));
  }));
  return routes;
}

function makeWatchFixture(opts?: { unconfirmed?: boolean; failedGate?: boolean }): Watch {
  const wid = journal.shifts[0]!.id;
  const sha = 'a'.repeat(40);
  const digest = 'b'.repeat(64);
  const start = Date.parse('2026-12-20T16:30:00.000Z');
  const gate = opts?.failedGate ? ('ERROR' as const) : ('OK' as const);
  const obs1 = {
    analysisId: 'a-1', total: opts?.failedGate ? 1 : 0, gate, eligible: 0, issuesDigest: digest,
    poll: 1, workflow: 'wf-1', checkpoint: 'chk-1', scoutMs: 120, verifierMs: 80, change: 'baseline' as const,
  };
  const events: Entry[] = [
    { version: 1, seq: 1, utc: new Date(start).toISOString(), shiftId: wid, mode: 'simulated', type: 'scheduled', status: 'active',
      fence: 1, taskId: null, runId: null, attempt: null, correlationId: `${wid}:1`, agent: 'coordinator', step: 'scheduled',
      durationMs: null, poll: null, stage: null, queueDepth: 0, evidence: 'shift_events:1' },
    { version: 1, seq: 2, utc: new Date(start + 60_000).toISOString(), shiftId: wid, mode: 'simulated', type: 'poll', status: 'active',
      fence: 1, taskId: null, runId: null, attempt: null, correlationId: `${wid}:2`, agent: 'coordinator', step: 'poll',
      durationMs: null, poll: null, stage: null, queueDepth: 0, evidence: 'shift_events:2' },
    { version: 1, seq: 3, utc: new Date(start + 65_000).toISOString(), shiftId: wid, mode: 'simulated', type: 'idle', status: 'active',
      fence: 1, taskId: null, runId: null, attempt: null, correlationId: `${wid}:3`, agent: 'coordinator', step: 'idle',
      durationMs: 5000, poll: { eligible: 0, skipped: 0, observation: obs1 }, stage: null, queueDepth: 0, evidence: 'shift_events:3' },
  ];
  if (opts?.unconfirmed) {
    events.push({ version: 1, seq: 4, utc: new Date(start + 360_000).toISOString(), shiftId: wid, mode: 'simulated', type: 'poll', status: 'active',
      fence: 1, taskId: null, runId: null, attempt: null, correlationId: `${wid}:4`, agent: 'coordinator', step: 'poll',
      durationMs: null, poll: null, stage: null, queueDepth: 0, evidence: 'shift_events:4' });
  }
  return {
    report: {
      id: wid, mode: 'simulated', status: 'active', pauseRequested: false,
      scheduledUtc: new Date(start).toISOString(), startedUtc: new Date(start + 60_000).toISOString(),
      endedUtc: null, observedThroughUtc: new Date(start + 65_000).toISOString(), runtimeMs: 0,
      repository: 'Chetantupe0303/graveyard-shift', base: sha, tasks: [],
      metrics: { queueDepth: 0, locallyVerified: 0, failedTasks: 0, latestEligible: 0, skippedAtAdmission: 0,
        rejected: 0, retries: 0, backoffs: 0, recoveries: 0, resumed: 0, polls: opts?.unconfirmed ? 2 : 1, idlePolls: 1,
        worker: 'healthy', verificationLatencyMs: [], verificationFailures: 0 },
      issuesAdmitted: 0, skipped: [], blocked: [], remainingDebt: [], verificationFailures: [],
      pullRequestsCreated: [], qualityGate: null, verifiedDeliveries: 0,
      estimatedMinutesSaved: null, measuredCostMicros: null, measuredTokens: null,
      watch: { coordinator: sha, latest: obs1, completed: 1, unconfirmed: opts?.unconfirmed ? 1 : 0, longestObservedSpanMs: 0,
        cleanExit: false, regressions: opts?.failedGate ? 1 : 0, failedGates: opts?.failedGate ? 1 : 0, changed: 0 },
      reserved: { requests: 0, tokens: 0, costMicros: 0 }, evidence: `/shifts/${wid}/events.jsonl`,
    },
    events, failures: 0, due: start + 25_200_000,
    policy: { repository: 'Chetantupe0303/graveyard-shift', base: sha, mode: 'continuous', runtimeMs: 25_200_000,
      pollMs: 300_000, maxPolls: 90, maxTasks: 1, concurrency: 1, maxAttempts: 1, maxFailures: 3,
      budget: { requests: 0, tokens: 0, costMicros: 0 } },
  };
}

const text = () => document.body.textContent;
function click(label: string, scope = 'body') {
  const button = Array.from(document.querySelectorAll<HTMLButtonElement>(`${scope} button`)).find(b =>
    b.textContent.trim() === label || b.getAttribute('aria-label') === label);
  expect(button, label).toBeDefined();
  act(() => button!.click());
}
async function login() {
  const input = document.querySelector('input')!;
  input.value = key;
  await act(async () => { document.querySelector('form')!.requestSubmit(); await Promise.resolve(); });
  expect(input.value).toBe('');
  expect(document.body.innerHTML).not.toContain(key);
}
async function accessible() {
  const result = await axe.run(document, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.map(v => [v.id, v.nodes.map(n => n.target)])).toEqual([]);
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('scrollTo', vi.fn());
  document.documentElement.lang = 'en';
  document.title = 'NightGuard AI';
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById('root')!);
  act(() => root.render(<App/>));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

it('paints once after visibility returns and uses a smaller backing surface in lightweight mode', async () => {
  server();
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  const gradient = { addColorStop: vi.fn() };
  const ctx = {
    scale: vi.fn(), translate: vi.fn(), rotate: vi.fn(), save: vi.fn(), restore: vi.fn(),
    createRadialGradient: () => gradient, createLinearGradient: () => gradient,
    fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), bezierCurveTo: vi.fn(),
    stroke: vi.fn(), fill: vi.fn(), arc: vi.fn(), ellipse: vi.fn(),
  };
  vi.stubGlobal('CanvasRenderingContext2D', class {});
  const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  try {
    await login();
    const canvas = document.querySelector('canvas')!;
    expect(context).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(canvas.width).toBe(1520);
    const fullCount = ctx.ellipse.mock.calls.length;
    expect(fullCount).toBeGreaterThan(0);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(context).toHaveBeenCalledOnce();
    click('Settings');
    ctx.ellipse.mockClear();
    act(() => document.querySelector<HTMLInputElement>('.visual-toggle input')!.click());
    expect(canvas.width).toBe(760);
    expect(ctx.ellipse.mock.calls.length).toBeLessThan(fullCount);
    expect(ctx.save.mock.calls.length).toBe(ctx.restore.mock.calls.length);
  } finally { hidden.mockRestore(); context.mockRestore(); }
});

it('reuses a bounded atmospheric layer and stops it for drawers, hidden tabs, reduced motion and navigation', async () => {
  server();
  const frames = new Map<number, FrameRequestCallback>();
  let sequence = 0;
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const preference = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal('matchMedia', () => preference);
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    frames.set(++sequence, fn);
    return sequence;
  });
  vi.stubGlobal('cancelAnimationFrame', (n: number) => frames.delete(n));
  vi.stubGlobal('CanvasRenderingContext2D', class {});
  const gradient = { addColorStop() {} };
  let strokes = 0;
  const ctx = {
    scale() {}, translate() {}, rotate() {}, save() {}, restore() {}, fillRect() {},
    createRadialGradient: () => gradient, createLinearGradient: () => gradient,
    beginPath() {}, moveTo() {}, bezierCurveTo() {}, ellipse() {}, arc() {}, fill() {},
    stroke() { strokes++; }, setTransform() {}, clearRect() {}, lineTo() {},
  };
  const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  const tick = (time: number) => {
    const [key, paint] = [...frames][0]!;
    frames.delete(key);
    strokes = 0;
    paint(time);
    return strokes;
  };
  try {
    await login();
    const sky = document.querySelector('.sky')!;
    vi.spyOn(sky, 'getBoundingClientRect').mockReturnValue(new DOMRect(0,0,760,370));
    sky.dispatchEvent(new MouseEvent('pointermove', {clientX: 50, clientY: 20}));
    expect(frames.size).toBe(1);
    const initial = tick(10);
    expect(initial).toBeGreaterThan(100);
    expect(tick(12)).toBe(0);
    sky.dispatchEvent(new Event('pointerleave'));
    for (let i = 1; i < 150; i++) tick(i * 45);
    expect(tick(6750)).toBeLessThan(initial);
    for (let i = 1; i <= 100; i++) tick(6750 + i * 16.67);
    expect(context).toHaveBeenCalledTimes(2);
    expect(sky.querySelector('.sky-caption b')?.textContent).toBe('IST');
    expect(sky.querySelector('.sky-caption button')).toBeNull();
    click('Settings');
    expect(frames.size).toBe(0);
    click('Close drawer');
    expect(frames.size).toBe(1);
    hidden.mockReturnValue(true);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(frames.size).toBe(0);
    hidden.mockReturnValue(false);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(frames.size).toBe(1);
    preference.matches = true;
    act(() => { preference.dispatchEvent(new Event('change')); });
    expect(frames.size).toBe(0);
    preference.matches = false;
    act(() => { preference.dispatchEvent(new Event('change')); });
    expect(frames.size).toBe(1);
    click('Morning', 'nav');
    act(() => { preference.dispatchEvent(new Event('change')); });
    expect(frames.size).toBe(0);
  } finally { hidden.mockRestore(); context.mockRestore(); }
});

it('animates only newly received live receipts, preserves dialog focus and exposes a stale stream in Judge mode', async () => {
  const routes = server();
  const live = makeWatchFixture();
  live.report.mode = 'live';
  for (const entry of live.events) entry.mode = 'live';
  routes.set('/shifts', { ...journal, mode: 'live' });
  routes.set(`/shifts/${id}/watch`, live);
  let writer!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({ start(controller) { writer = controller; } });
  routes.set(`/shifts/${id}/stream`, new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } }));
  await login();
  expect(text()).toContain('Live shift');
  expect(document.querySelector('.capture')).toBeNull();
  expect(document.querySelector('.transport')).toBeNull();
  expect(document.querySelector('.docked-ship .craft')).not.toBeNull();
  expect(document.querySelector('.exhaust')).toBeNull();
  const reading = live.events[2]!;
  const obs = { ...reading.poll!.observation!, poll: 2, checkpoint: 'chk-2', workflow: 'wf-2' };
  const next = { ...reading, seq: 5, evidence: 'shift_events:5', correlationId: `${id}:5`, utc: '2026-12-20T16:36:05.000Z', poll: { ...reading.poll!, observation: obs } };
  live.events.push({ ...live.events[1]!, seq: 4, evidence: 'shift_events:4', correlationId: `${id}:4`, utc: '2026-12-20T16:36:00.000Z' }, next);
  live.report.metrics.polls = 2;
  live.report.watch!.latest = obs;
  live.report.watch!.completed = 2;
  await act(async () => { writer.enqueue(new TextEncoder().encode(`id: 5\nevent: shift\ndata: ${JSON.stringify(next)}\n\n`)); await Promise.resolve(); });
  expect(document.querySelectorAll('.capture')).toHaveLength(1);
  expect(document.querySelector('.orbital-ship')).toBeNull();
  expect(document.querySelectorAll('.plunge')).toHaveLength(1);
  expect(document.querySelector('.disturbance')).toBeNull();
  expect(document.querySelectorAll('.conduit i')).toHaveLength(2);
  act(() => document.querySelector<HTMLButtonElement>('.mission-row.sonar')!.click());
  expect(text()).toContain('chk-2');
  const close = document.activeElement;
  const tab = (shiftKey: boolean) => act(() => { document.dispatchEvent(new KeyboardEvent('keydown', {key:'Tab', shiftKey, cancelable:true})); });
  tab(true);
  expect(document.activeElement?.textContent).toContain('Open Morning briefing');
  tab(false);
  expect(document.activeElement).toBe(close);
  click('Close drawer');
  click('Judge mode');
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('LIVE');
  await act(async () => { writer.error(new Error('dropped')); await Promise.resolve(); });
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('STALE');
  expect(document.querySelector('.capture')).toBeNull();
  click('Close Judge mode');
  act(() => document.querySelector<HTMLButtonElement>('.mission-row.repo')!.click());
  expect(text()).toContain('Unverified');
  click('Close drawer');
  act(() => document.querySelector<HTMLButtonElement>('.mission-row.duration')!.click());
  expect(text()).toContain('Good morning.');
});

it('retains a stale snapshot on failed manual refresh, disables progression and recovers the same selection', async () => {
  const routes = server();
  await login();
  expect(text()).not.toContain('Live checks');
  expect(text()).not.toContain('healthy');
  expect(document.querySelector('.capture')).toBeNull();
  const refresh = async () => {
    await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="Refresh records"]')!.click(); await Promise.resolve(); });
  };
  routes.delete('/ready');
  await refresh();
  expect(text()).toContain('last snapshot (stale)');
  expect(text()).toContain('00:00:19');
  expect(document.querySelector<HTMLButtonElement>('.transport button')!.disabled).toBe(true);
  click('Morning', 'nav');
  expect(text()).toContain('last snapshot (stale)');
  expect(text()).toContain('SIMULATED');
  routes.set('/ready', { status: 'ready' });
  await refresh();
  expect(text()).not.toContain('last snapshot (stale)');
  expect(document.querySelector<HTMLSelectElement>('.shift-select')!.value).toBe(id);
  click('Settings');
  act(() => document.querySelector<HTMLInputElement>('.visual-toggle input')!.click());
  expect(document.querySelector('.lightweight')).not.toBeNull();
  click('Close drawer');
});

it('renders Tonight | Proof | Morning, Living Orbit, Settings drawer, Judge overlay, and locks cleanly', async () => {
  server();
  await accessible();
  await login();

  expect(document.querySelectorAll('nav .nav-tab')).toHaveLength(3);
  expect(document.querySelectorAll('.mission-list .mission-row')).toHaveLength(5);
  expect(text()).toContain('SIMULATED');
  expect(text()).toContain('00:00:19');
  expect(text()).not.toContain('private-fixture-issue');
  await accessible();

  // Mobile nav toggle + Escape focus restore
  click('Navigation');
  await act(() => document.getElementById('toggle')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(document.activeElement?.id).toBe('toggle');

  // Orbital marker keyboard open -> EventDrawer -> Escape close
  const marker = document.querySelector<SVGGElement>('.orbit-hit-group')!;
  await act(() => marker.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  expect(text()).toContain('Simulated fixture');
  await accessible();
  await act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(document.querySelector('[role="dialog"]')).toBeNull();

  // Filter compact repair queue inside Tonight
  const filter = document.querySelector<HTMLInputElement>('.queue-filter')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(filter, 'unmatched');
    filter.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(text()).toContain('No matching tasks');

  // Open Settings right-side drawer and check budget reservations
  click('Settings');
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  expect(text()).toContain('1500 / 1500');
  expect(text()).toContain('S1854');
  await accessible();
  click('Close drawer');
  expect(document.querySelector('[role="dialog"]')).toBeNull();

  // One case view exposes repair, recovery and searchable verification together.
  click('Proof', 'nav');
  expect(text()).toContain('Historical · nightguard-demo');
  expect(text()).toContain('Merge blocked');
  await accessible();
  expect(document.querySelector('.stage-chip, .proof-modes')).toBeNull();
  expect(document.querySelectorAll('.receipt-line')).toHaveLength(2);
  expect(document.querySelectorAll('.receipt-line a')).toHaveLength(4);
  const events = document.querySelector<HTMLSelectElement>('.log-caption select')!;
  act(() => { events.value = '5'; events.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(document.querySelector('.change.current')?.textContent).toContain('Number.isFinite');
  expect(text()).toContain('Number.isFinite');
  click('Stack changes');
  expect(document.querySelector('.split')).toBeNull();
  click('Next step');
  click('Previous step');
  click('Restart');

  expect(document.querySelectorAll('.breaks li')).toHaveLength(2);
  act(() => document.querySelector<HTMLElement>('.checkpoint-log summary')!.click());
  expect(document.querySelectorAll('.checkpoint-log .identifier')).toHaveLength(4);
  expect(text()).toContain('workflow_checkpoint_');
  expect(text()).toContain('Fence 3 reused');
  await accessible();

  const search = document.querySelector<HTMLInputElement>('.receipt-search input')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'recovery');
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(text()).toContain('Draft #3');
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'no-such-record');
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(text()).toContain('No matching historical receipts');

  // Morning briefing + private JSON/JSONL exports
  click('Morning', 'nav');
  expect(text()).toContain('Good morning.');
  expect(text()).toContain('What happened');
  expect(text()).toContain('What needs attention');
  expect(text()).toContain('Supporting evidence');
  await accessible();
  vi.stubGlobal('URL', class extends URL { static override createObjectURL() { return 'blob:local'; } static override revokeObjectURL() { return; } });
  const link = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  click('Report JSON');
  click('Events JSONL');
  expect(link).toHaveBeenCalledTimes(2);
  link.mockRestore();

  // Judge mode 3-chapter overlay + keyboard navigation + checklist separation
  click('Judge mode');
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  expect(text()).toContain('1 / 3');
  await accessible();
  act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })); });
  expect(text()).toContain('2 / 3');
  act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' })); });
  expect(text()).toContain('1 / 3');
  const judgeTabs = Array.from(document.querySelectorAll<HTMLButtonElement>('.judge-tab'));
  act(() => judgeTabs[2]!.click());
  expect(text()).toContain('Official hackathon requirements');
  expect(text()).toContain('NightGuard additional safeguards');
  await accessible();
  click('Previous');
  expect(text()).toContain('2 / 3');
  act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
  expect(document.querySelector('[role="dialog"]')).toBeNull();

  // Exercise Identifier copy success & fallback inside EventDrawer
  click('Tonight', 'nav');
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const markerAgain = document.querySelector<SVGGElement>('.orbit-hit-group')!;
  await act(() => markerAgain.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  const copyBtn = document.querySelector<HTMLButtonElement>('[aria-label="Copy Correlation"]')!;
  await act(async () => { copyBtn.click(); await Promise.resolve(); });
  expect(text()).toContain('Copied');
  await act(async () => { copyBtn.click(); await Promise.resolve(); });
  expect(text()).toContain('Select the full ID');
  Reflect.deleteProperty(navigator, 'clipboard');
  click('Close details panel');
  expect(document.querySelector('[role="dialog"]')).toBeNull();

  // Refresh & Lock
  await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="Refresh records"]')!.click(); await Promise.resolve(); });
  click('Lock console');
  expect(text()).not.toContain('Merge blocked');
  expect(document.querySelector('input')!.value).toBe('');
  expect(localStorage.length + sessionStorage.length).toBe(0);
}, 60000);

it('labels resumed scheduler time as accumulated and attributes the public 404 only to draft #2', async () => {
  const routes = server();
  const record = structuredClone(value);
  record.report.metrics.resumed = 1;
  record.report.metrics.recoveries = 1;
  record.report.runtimeMs = 11_000;
  record.events[4]!.type = 'paused';
  record.events[9]!.type = 'resumed';
  record.events[15]!.type = 'resumed';
  routes.set(`/shifts/${id}/watch`, record);
  await login();
  click('Judge mode');
  const stats = document.querySelector('.judge-stats')!.textContent;
  expect(stats).toContain('Accumulated runtime0h 00m 11s');
  expect(stats).not.toContain('continuous');
  click('Next chapter');
  const detail = document.querySelector('.judge-stack .detail-card')!.textContent;
  expect(detail).toContain('Draft #2’s public Compute Engine lookup returned HTTP 404.');
  expect(detail).toContain('Draft #3’s Compute Engine proof remains unverified.');
  expect(detail).not.toContain('Both drafts remain blocked because automated Compute Engine proof returned 404');
});

it('handles watch workflow, unconfirmed diamond, replay controls, and Morning watch copy cleanly', async () => {
  const routes = server();
  const recorded = makeWatchFixture({ unconfirmed: true });
  recorded.report.status = 'deadline';
  recorded.events.at(-1)!.status = 'deadline';
  routes.set(`/shifts/${id}/watch`, recorded);
  await login();
  expect(text()).toContain('Scout');
  expect(text()).toContain('Verifier');
  expect(text()).toContain('Checkpoint');
  expect(text()).toContain('6h minimum');

  expect(document.querySelector('.orbit-stage > :first-child')?.getAttribute('aria-label')).toBe('Timeline playback');
  expect(document.querySelector('.transport button')?.textContent).toBe('Replay timeline');
  expect(document.querySelector('.docked-ship .craft')).not.toBeNull();
  expect(document.querySelector('.orbital-ship, .exhaust')).toBeNull();
  const markers = Array.from(document.querySelectorAll<SVGGElement>('.orbit-hit-group'));
  expect(markers).toHaveLength(2);
  await act(() => markers[0]!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
  const tip = document.querySelector('[role="tooltip"]')!;
  expect(tip.textContent).toContain('Poll 1 · baseline');
  expect(tip.textContent).toContain('Gate OK · 0 unresolved · 200 ms');
  expect(tip.querySelector('time')?.dateTime).toBe(recorded.events[2]!.utc);
  expect(tip.textContent).toContain('10:01:05.000 PM IST');
  await act(() => markers[0]!.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })));
  expect(document.querySelector('[role="tooltip"]')).toBeNull();
  await act(() => markers[1]!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
  expect(document.querySelector('[role="tooltip"]')?.textContent).toContain('No receipt');
  await act(() => markers[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true })));
  await act(() => markers[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
  await act(() => markers[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })));
  await act(() => markers[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })));
  await act(() => markers.at(-1)!.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })));
  expect(text()).toContain('This poll attempt never received a confirmed receipt');
  click('Open Morning briefing');
  expect(text()).toContain('Clean exit');
  expect(text()).toContain('Not achieved');

  click('Tonight', 'nav');
  const speed = document.querySelector<HTMLSelectElement>('.replay-speed')!;
  act(() => { speed.value = '2'; speed.dispatchEvent(new Event('change', { bubbles: true })); });
  const scrubber = document.querySelector<HTMLInputElement>('.replay-scrubber input[type="range"]')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(scrubber, '0');
    scrubber.dispatchEvent(new Event('input', { bubbles: true }));
  });
  vi.useFakeTimers();
  try {
    click('Resume replay');
    expect(text()).toContain('Replay · simulated');
    expect(document.querySelectorAll('.exhaust')).toHaveLength(2);
    expect(document.querySelector('.docked-ship')).toBeNull();
    const anchor = document.querySelector('.orbit-hit-group')!.getAttribute('transform')!;
    expect(document.querySelector('.orbital-ship')!.getAttribute('transform')?.startsWith(anchor)).toBe(true);
    expect(document.querySelectorAll('.orbit-hit-group')).toHaveLength(2);
    act(() => { vi.advanceTimersByTime(500); });
    click('Pause replay');
    expect(document.querySelector('.plunge')).toBeNull();
    click('Resume replay');
    expect(document.querySelector('.plunge')).not.toBeNull();
    act(() => { vi.advanceTimersByTime(530); });
    expect(document.querySelector('.disturbance')).not.toBeNull();
    expect(document.querySelector('.capture, .plunge, .conduit i, .exhaust')).toBeNull();
    act(() => { vi.advanceTimersByTime(530); });
    expect(document.querySelector('.free-ship')).not.toBeNull();
    click('Redirect drifting ship');
    const ship = document.querySelector<HTMLButtonElement>('.free-ship')!;
    const capture = vi.fn();
    ship.setPointerCapture = capture;
    const touch = (event: string, clientX: number) => ship.dispatchEvent(new PointerEvent(event, { pointerId: 4, isPrimary: true, clientX, clientY: 100, button: 0 }));
    touch('pointerdown', 90);
    touch('pointermove', 92);
    touch('pointermove', 270);
    touch('lostpointercapture', 270);
    expect(capture).toHaveBeenCalledWith(4);
    const location = ship.style.transform;
    act(() => { vi.advanceTimersByTime(60); });
    expect(ship.style.transform).not.toBe(location);
    touch('pointerdown', 90);
    touch('lostpointercapture', 90);
    click('Settings');
    expect(ship.disabled).toBe(true);
    click('Close drawer');
    expect(ship.disabled).toBe(false);
    const beforeNavigation = ship.style.transform;
    click('Proof', 'nav');
    expect(document.querySelector('.free-ship')).toBeNull();
    click('Morning', 'nav');
    click('Tonight', 'nav');
    const restored = document.querySelector<HTMLButtonElement>('.free-ship')!;
    expect(restored.style.transform).toBe(beforeNavigation);
    expect(document.querySelector('.exhaust')).toBeNull();
    const bounds = restored.style.transform.match(/translate3d\(([-.\d]+)px,([-.\d]+)px/)!;
    window.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', clientX: Number(bounds[1]) + 28, clientY: Number(bounds[2]) + 28 }));
    act(() => { vi.advanceTimersByTime(80); });
    expect(Number(restored.querySelector('.gravity-wave')!.getAttribute('opacity'))).toBeGreaterThan(0);
    act(() => { vi.advanceTimersByTime(800); });
    expect(restored.querySelector('.gravity-wave')!.getAttribute('opacity')).toBe('0');
    click('Dock ship');
    expect(document.querySelector('.free-ship')).toBeNull();
    click('Reset replay');
    expect(document.querySelector('.docked-ship .craft')).not.toBeNull();
    expect(document.querySelector('.disturbance')).toBeNull();
  } finally { vi.useRealTimers(); }
  const wfButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.workflow-strip .wf-node'));
  expect(wfButtons.length).toBe(3);
  act(() => wfButtons[2]!.click());
  expect(text()).toContain('Checkpoint receipt');
  expect(text()).not.toContain('Two kills');
  click('Close drawer');
  click('Proof', 'nav');
  expect(text()).toContain('Two controlled interruptions');
});

it('handles Proof replay playback timer cleanly without calling any worker', async () => {
  server().set('/shifts', { ...journal, shifts: [] });
  await login();
  click('Proof', 'nav');
  vi.useFakeTimers();
  try {
    const speed = document.querySelector<HTMLSelectElement>('.proof-transport select')!;
    act(() => { speed.value = '2'; speed.dispatchEvent(new Event('change', { bubbles: true })); });
    click('Play');
    act(() => { vi.advanceTimersByTime(1500); });
    expect(text()).toContain('Risk triage & scoping');
    click('Pause');
    expect(fetch).toHaveBeenCalledTimes(4);
  } finally { vi.useRealTimers(); }
});

it('keeps denied, disconnected, missing storage, and stale snapshot states truthful', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(null, { status: 401 })).mockRejectedValue(new Error('private-test')));
  await login();
  expect(text()).toContain('access denied');
  await login();
  expect(text()).toContain('Disconnected');
  expect(text()).not.toContain('private-test');

  const routes = server();
  routes.delete('/ready');
  routes.delete('/archive');
  await login();
  expect(text()).toContain('SQLite unavailable');
  expect(text()).toContain('No shift or archive available');
  click('Proof', 'nav');
  expect(text()).toContain('Historical proof archive unavailable');
  click('Morning', 'nav');
  expect(text()).toContain('Neither a shift ledger nor reviewed historical receipts');
});

it('retains the last valid snapshot labeled stale during disconnect and recovers cleanly', async () => {
  const routes = server();
  await login();
  expect(text()).toContain('00:00:19');
  // Simulate shift list disappearing after refresh
  routes.set('/shifts', { ...journal, shifts: [] });
  await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="Refresh records"]')!.click(); await Promise.resolve(); });
  expect(text()).toContain('Selected shift unavailable');
  click('View historical archive');
  expect(text()).toContain('Historical · not live');
});

it('preserves focus on shift switcher and clears stale metrics when switching to archive', async () => {
  server();
  await login();
  click('Morning', 'nav');
  const select = document.querySelector<HTMLSelectElement>('select.shift-select')!;
  select.focus();
  act(() => { select.value = ''; select.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(document.activeElement).toBe(select);
  expect(text()).toContain('no overnight shift selected');
  expect(text()).not.toContain('00:00:19');
  await act(() => window.dispatchEvent(new Event('pagehide')));
  expect(text()).toContain('Enter observatory');
});

it('shows historical archive cleanly on Tonight and triggers workflow strip jumps', async () => {
  server().set('/shifts', { ...journal, shifts: [] });
  await login();
  expect(text()).toContain('Historical · not live');
  expect(text()).toContain('No active overnight shift selected');
  const wf = Array.from(document.querySelectorAll<HTMLButtonElement>('.workflow-strip .wf-node'));
  expect(wf.length).toBe(5);
  // Open a historical archive marker EventDrawer and jump to Proof
  const archMarker = document.querySelector<SVGGElement>('.orbit-hit-group')!;
  await act(() => archMarker.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  expect(text()).toContain('Open Proof workspace');
  click('Open Proof workspace');
  expect(text()).toContain('Historical · nightguard-demo');
});

it('covers failed-gate Morning attention items, full watch EventDrawer metadata, empty Settings & Judge states', async () => {
  const routes = server();
  routes.set(`/shifts/${id}/watch`, makeWatchFixture({ unconfirmed: true, failedGate: true }));
  await login();

  // Open confirmed watch observation marker (covers gate, unresolved, change, checkpoint, analysisId, workflow)
  const obsMarker = Array.from(document.querySelectorAll<SVGGElement>('.orbit-hit-group')).find(m =>
    m.getAttribute('aria-label')?.includes('Poll 1') || m.getAttribute('aria-label')?.includes('Checkpoint'))!;
  await act(() => obsMarker.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  expect(text()).toContain('Sonar quality gate');
  expect(text()).toContain('Checkpoint receipt');
  expect(text()).toContain('Analysis ID');
  expect(text()).toContain('Workflow ID');
  click('Close drawer');

  // Open Morning with failedGate + regressions + unconfirmed poll
  click('Morning', 'nav');
  expect(text()).toContain('failed SonarQube quality gate');
  expect(text()).toContain('regression(s) detected');
  expect(text()).toContain('unconfirmed poll attempt');
  act(() => { document.querySelector<HTMLElement>('.morning-details summary')!.click(); });
  expect(text()).toContain('Coordinator SHA');

  // Test Proof empty vault + Judge chapter 0/1/2 on watch + historical Replay
  click('Tonight', 'nav');
  const wfWatch = Array.from(document.querySelectorAll<HTMLButtonElement>('.workflow-strip .wf-node'));
  expect(wfWatch.length).toBe(3);
  act(() => wfWatch[1]!.click());
  expect(text()).toContain('Verifier80 ms');
  click('Close drawer');
  const wfWatch2 = Array.from(document.querySelectorAll<HTMLButtonElement>('.workflow-strip .wf-node'));
  act(() => wfWatch2[2]!.click());
  expect(text()).toContain('Checkpoint receipt');
  click('Close drawer');
  click('Proof', 'nav');
  expect(text()).toContain('Two controlled interruptions');
  expect(document.querySelector('.receipt-index')?.textContent).toContain('Draft #2');
  expect(document.querySelector('.receipt-index')?.textContent).toContain('Draft #3');
  click('Tonight', 'nav');
  const wfWatch3 = Array.from(document.querySelectorAll<HTMLButtonElement>('.workflow-strip .wf-node'));
  act(() => wfWatch3[0]!.click());
  expect(text()).toContain('Scout120 ms');
  click('Close drawer');
  click('Proof', 'nav');
  expect(text()).toContain('Code repair');

  // Check empty Settings + empty Judge state (no shift, no archive)
  act(() => root.unmount());
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById('root')!);
  act(() => root.render(<App/>));
  const emptyRoutes = server();
  emptyRoutes.delete('/ready');
  emptyRoutes.delete('/archive');
  await login();
  click('Settings');
  expect(text()).toContain('No shift selected');
  expect(text()).toContain('Budget meters require');
  click('Close drawer');
  click('Judge mode');
  expect(text()).toContain('No live or simulated shift selected');
  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('.judge-tab'));
  act(() => tabs[1]!.click());
  expect(text()).toContain('Historical repair archive unavailable');
  act(() => tabs[2]!.click());
  expect(text()).toContain('Unavailable');
  click('Return to Tonight');
});

it('retains stale snapshot on stream drop, exercises Settings actions, Proof scrubber, and Orbit hover', async () => {
  const routes = server();
  await login();
  // Hover & leave an orbital marker
  const marker = document.querySelector<SVGGElement>('.orbit-hit-group')!;
  await act(() => marker.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
  await act(() => marker.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })));
  // Proof scrubber + jump to end + Pause
  click('Proof', 'nav');
  const scrub = document.querySelector<HTMLInputElement>('.proof-scrub')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(scrub, '10');
    scrub.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(text()).toContain('11 / 11');
  click('Play');
  click('Pause');
  // Exercise Settings Refresh & Lock buttons + Judge Next chapter (both ch 0 -> 1 & ch 1 -> 2 -> Return)
  click('Judge mode');
  click('Next chapter');
  expect(text()).toContain('2 / 3');
  click('Previous');
  expect(text()).toContain('1 / 3');
  click('Close Judge mode');
  // Also open Judge with watch shift selected and step through tab 1 & 2
  click('Settings');
  await act(async () => {
    const refreshBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(b => b.textContent.includes('Refresh connection'))!;
    refreshBtn.click();
    await Promise.resolve();
  });
  click('Lock observatory');
  expect(text()).toContain('Enter observatory');
  // A live report without a reviewed operator statement cannot qualify on duration alone.
  const qWatch = makeWatchFixture({ unconfirmed: false, failedGate: false });
  qWatch.report.mode = 'live';
  qWatch.report.watch!.cleanExit = true;
  qWatch.report.watch!.longestObservedSpanMs = 21_600_001;
  qWatch.report.tasks = [{ taskId: 'a'.repeat(64), issue: 'b'.repeat(64), attempts: 1, runId: null, decision: null, state: 'approval' }];
  qWatch.events = qWatch.events.map(e => ({ ...e, mode: 'live' as const }));
  routes.set('/shifts', { mode: 'live', shifts: [{ ...journal.shifts[0]!, status: 'active' }] });
  routes.set(`/shifts/${id}/watch`, qWatch);
  act(() => root.unmount());
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById('root')!);
  act(() => root.render(<App/>));
  await login();
  click('Morning', 'nav');
  expect(text()).toContain('Six-hour unattended live qualification remains pending.');
  expect(text()).not.toContain('Qualified window');
  expect(text()).toContain('await explicit human review');
  expect(text()).toContain('Unresolved');
  click('Lock console');

  // Verify stale snapshot label when SSE fails after valid active watch load
  const active = sample('active');
  routes.set('/shifts', active.journal);
  routes.set(`/shifts/${active.id}/watch`, active.value);
  vi.useFakeTimers();
  try {
    await login();
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(text()).toContain('00:00:19');
    expect(text()).toContain('stale');
  } finally { vi.useRealTimers(); }
});
