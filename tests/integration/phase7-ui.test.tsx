// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import axe from 'axe-core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from '../../apps/dashboard/src/App.js';
import { archive } from '../../packages/shared/src/phase7/archive.js';
import { sample } from '../fixtures/dashboard.js';

let root: Root;
const key = 'x'.repeat(48);
const { id, value, journal } = sample();
const ok = (v: unknown) => new Response(JSON.stringify(v));
function server() {
  const routes = new Map<string, unknown>([['/health', { status: 'up' }], ['/ready', { status: 'ready' }],
    ['/archive', archive()], ['/shifts', journal], [`/shifts/${id}/watch`, value]]);
  vi.stubGlobal('fetch', vi.fn((url: string, options: RequestInit) => {
    expect(options.headers).toMatchObject({ Authorization: `Bearer ${key}` });
    expect(options.redirect).toBe('error');
    expect(options.credentials).toBe('omit');
    return Promise.resolve(routes.has(url) ? ok(routes.get(url)) : new Response(null, { status: 503 }));
  }));
  return routes;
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
  // jsdom has no canvas/layout. Contrast and layout are a separate rendered check.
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

it('renders the protected shift, filters tasks, follows evidence and locks without retaining credentials', async () => {
  server();
  await accessible();
  await login();
  expect(text()).toContain('SIMULATED');
  expect(text()).toContain('00:00:19');
  expect(text()).not.toContain('private-fixture-issue');
  await accessible();
  click('Navigation');
  await act(() => document.getElementById('toggle')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(document.activeElement?.id).toBe('toggle');
  click('Shift monitor');
  const range = document.querySelector<HTMLInputElement>('input[type=range]')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(range, '1');
    range.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(range.getAttribute('aria-valuetext')).toBe('Event 2, queue 0');
  click('Show earlier events');
  expect(text()).toContain('shift_events:1');
  click('Agent activity');
  act(() => document.querySelectorAll<HTMLButtonElement>('.nodes button')[3]!.click());
  expect(text()).toContain('review · 15 ms');
  click('Repair queue');
  expect(text()).toContain('investigate; do not replay');
  const input = document.querySelector('input')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'unmatched');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(text()).toContain('No matching records');
  for (const page of ['Quality gates', 'Pull requests', 'Evidence vault']) {
    click(page);
    expect(text()).toContain('Merge blocked');
    expect(text()).toContain('Awaiting task proof');
    expect(document.querySelectorAll('a[rel=noreferrer]')).toHaveLength(4);
  }
  click('Open report and receipts');
  expect(text()).toContain('1 failed verifications');
  vi.stubGlobal('URL', class extends URL { static override createObjectURL() { return 'blob:local'; } static override revokeObjectURL() { return; } });
  const link = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  click('Report JSON');
  click('Events JSONL');
  expect(link).toHaveBeenCalledTimes(2);
  link.mockRestore();
  click('Crash recovery');
  expect(text()).toContain('workflow_checkpoint_');
  click('Settings & health');
  expect(text()).toContain('1500 / 1500');
  await accessible();
  await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="Refresh records"]')!.click(); await Promise.resolve(); });
  click('Lock console');
  expect(text()).not.toContain('Merge blocked');
  expect(document.querySelector('input')!.value).toBe('');
  expect(localStorage.length + sessionStorage.length).toBe(0);
}, 30000);

it('keeps historical replay and all six judge chapters distinct from an empty journal', async () => {
  server().set('/shifts', { ...journal, shifts: [] });
  await login();
  expect(text()).toContain('No instrumented shifts');
  expect(text()).toContain('Five supervised roles');
  click('Omega · orchestration');
  expect(text()).toContain('agent_process_');
  click('Repair replay');
  click('Next receipt');
  expect(text()).toContain('TRIAGED');
  click('Previous');
  click('Step 11: Direct verification · Delivery decision');
  expect(text()).toContain('automated CE proof unavailable');
  click('Stack changes');
  expect(document.querySelector('.split')).toBeNull();
  expect(text()).toContain('Number.isFinite(next)');
  await accessible();
  click('Judge mode', 'nav');
  click('Next chapter');
  click('Back');
  for (let i = 1; i <= 5; i++) click('Next chapter');
  expect(text()).toContain('Six-hour qualification remains separate');
  click('Open evidence');
  click('Morning reports');
  expect(text()).toContain('No shift selected');
  click('Settings & health');
  expect(text()).toContain('Budgets require');
  await act(() => window.dispatchEvent(new Event('pagehide')));
  expect(text()).toContain('Enter command center');
}, 20000);

it('shows denied, disconnected and missing storage states without fabricating data', async () => {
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
  expect(text()).not.toContain('00:00:00');
  click('Repair replay');
  expect(text()).toContain('Historical archive unavailable');
});

it('keeps zero-task evidence distinct from a missing shift, including in the tour and report', async () => {
  const routes = server();
  routes.set(`/shifts/${id}/watch`, { ...value, events: [value.events.at(-1)], report: { ...value.report,
    tasks: [], issuesAdmitted: 0, remainingDebt: [], blocked: [], verificationFailures: [], endedUtc: null,
    metrics: { ...value.report.metrics, verificationLatencyMs: [], verificationFailures: 0, failedTasks: 0 } } });
  await login();
  click('Inspect shift');
  expect(document.querySelector<HTMLInputElement>('input[type=range]')?.disabled).toBe(true);
  click('Repair queue');
  expect(text()).toContain('No tasks admitted');
  click('Morning reports');
  expect(text()).toContain('Repository-wide debt is unknown');
  click('Mission Control');
  click('Judge mode', 'main');
  for (let i = 1; i <= 5; i++) click('Next chapter');
  expect(text()).toContain('Shift outcomes');
  click('Mission Control');
  click('SonarQube · analysis');
  expect(text()).toContain('No matching events');
  click('Mission Control');
  click('GitHub · drafts');
  expect(text()).toContain('Publication boundary');
  click('Mission Control');
  click('Tirion · repair');
  expect(text()).toContain('Repair replay');
});

it('does not substitute archive activity for a failed watch and recovers after a refresh', async () => {
  const routes = server();
  routes.delete(`/shifts/${id}/watch`);
  await login();
  expect(text()).toContain('Reconnecting');
  expect(text()).not.toContain('Draft #2');
  routes.set(`/shifts/${id}/watch`, value);
  await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="Refresh records"]')!.click(); await Promise.resolve(); });
  expect(text()).toContain('Shift outcomes');
  expect(text()).not.toContain('Reconnecting');
});

it('scrubs recorded stages and advances once per playback interval without invoking a worker', async () => {
  server().set('/shifts', { ...journal, shifts: [] });
  await login();
  click('Replay recorded repair');
  vi.useFakeTimers();
  try {
    const speed = document.querySelector<HTMLSelectElement>('.transport select')!;
    act(() => { speed.value = '2'; speed.dispatchEvent(new Event('change', { bubbles: true })); });
    click('Play');
    act(() => { vi.advanceTimersByTime(1700); });
    expect(text()).toContain('TRIAGED');
    click('Pause');
    act(() => { vi.advanceTimersByTime(4000); });
    expect(text()).toContain('TRIAGED');
    const range = document.querySelector<HTMLInputElement>('.replay input')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(range, '9');
      range.dispatchEvent(new Event('input', { bubbles: true }));
    });
    click('Play');
    act(() => { vi.advanceTimersByTime(1700); });
    expect(text()).toContain('automated CE proof unavailable');
    click('Play');
    expect(text()).toContain('DISCOVERED');
    click('Restart');
    expect(range.value).toBe('0');
    expect(fetch).toHaveBeenCalledTimes(4);
  } finally { vi.useRealTimers(); }
});

it('filters records and copies only an expanded public ID, with manual fallback', async () => {
  server().set('/shifts', { ...journal, shifts: [] });
  await login();
  click('List view');
  expect(document.querySelector('.nodes.linear')).not.toBeNull();
  click('Orbit view');
  click('Evidence vault');
  const field = document.querySelector<HTMLInputElement>('.search input')!;
  function filter(q: string) {
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, q);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  filter('no-receipts');
  expect(text()).toContain('No matching historical receipts');
  filter('recovery');
  expect(document.querySelectorAll('.dossier')).toHaveLength(1);
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const copy = document.querySelector<HTMLButtonElement>('[aria-label="Copy Head"]')!;
  await act(async () => { copy.click(); await Promise.resolve(); });
  expect(writeText).toHaveBeenCalledWith(archive().recovery.sha);
  expect(text()).toContain('Copied');
  await act(async () => { copy.click(); await Promise.resolve(); });
  expect(text()).toContain('Select the full ID');
  Reflect.deleteProperty(navigator, 'clipboard');
  click('Judge mode', 'nav');
  const press = (code: string) => { act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: code })); }); };
  press('ArrowRight');
  expect(text()).toContain('2 / 6');
  press('ArrowLeft');
  expect(text()).toContain('1 / 6');
  click('05Reliability');
  click('Inspect safety limits and approval boundaries');
  expect(text()).toContain('S1854');
});

it('never silently substitutes a historical account when a selected shift disappears', async () => {
  const routes = server();
  await login();
  routes.set('/shifts', { ...journal, shifts: [] });
  await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="Refresh records"]')!.click(); await Promise.resolve(); });
  for (const page of ['Crash recovery', 'Settings & health', 'Evidence vault']) {
    click(page);
    expect(text()).toContain('Selected shift unavailable');
    expect(text()).not.toContain('No shift selected');
    expect(text()).not.toContain('Draft #2');
  }
  click('View historical archive');
  expect(text()).toContain('Historical · not live');
});

it('preserves keyboard focus and page when switching records, with no stale metrics', async () => {
  server();
  await login();
  click('Morning reports');
  const select = document.querySelector('select')!;
  select.focus();
  act(() => { select.value = ''; select.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(document.activeElement).toBe(select);
  expect(text()).toContain('No shift selected');
  expect(text()).not.toContain('00:00:19');
});
