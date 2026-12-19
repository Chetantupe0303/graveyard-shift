import { randomBytes, randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import axe from 'axe-core';
import { chromium, type Page } from 'playwright-core';
import { expect, it } from 'vitest';
import { foundation, identify } from '../../packages/shared/src/phase5/policy.js';
import { initialize, ShiftStore } from '../../packages/shared/src/phase5/store.js';
import { createApi } from '../../packages/shared/src/phase6/api.js';
import { snapshot } from '../../packages/shared/src/phase6/journal.js';
import { morning } from '../../packages/shared/src/phase6/report.js';

const origin = 'http://127.0.0.1:4316';
async function audit(page: Page) {
  const result = await page.evaluate(async () => {
    const browserWindow: Window & { axe?: typeof axe } = window;
    if (!browserWindow.axe) throw new Error('Accessibility scanner did not load');
    const checks = await browserWindow.axe.run();
    return { violations: checks.violations.map(v => [v.id, v.nodes.map(n => n.target)]),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth };
  });
  expect(result).toEqual({ overflow: false, violations: [] });
}
async function inspectArchive(page: Page) {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  for (const [width, height] of [[1920,1080],[1440,900],[1366,768],[768,1024],[390,844],[360,800]] as const) {
    await page.setViewportSize({ width, height });
    await audit(page);
    const layout = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll('.nodes button'), b => b.getBoundingClientRect());
      const collision = nodes.some((a,i) => nodes.slice(i+1).some(b => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top));
      return { collision, gateVisible: document.querySelector('.proof-line')!.getBoundingClientRect().bottom <= window.innerHeight };
    });
    expect(layout.collision).toBe(false);
    if (width >= 1366) expect(layout.gateVisible).toBe(true);
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  await button('List view').click();
  await page.getByRole('button', { name: /^Risk / }).click();
  await page.getByText('4 recorded steps · inspect receipts').click();
  await audit(page);
  await button('Orbit view').click();
  for (const label of ['Quality gates', 'Pull requests', 'Evidence vault', 'Settings & health', 'Crash recovery', 'Judge mode']) {
    await page.getByRole('navigation').getByRole('button', { name: label, exact: true }).click();
    await audit(page);
    await page.setViewportSize({ width: 360, height: 800 });
    await audit(page);
    await page.setViewportSize({ width: 1366, height: 768 });
  }
  await page.keyboard.press('ArrowRight');
  await page.getByText('2 / 6', { exact: false }).waitFor();
  await button('Mission Control').click();
}
async function capture(page: Page, home: string) {
  const pass = process.env['NIGHTGUARD_CAPTURE'];
  if (pass !== 'before' && pass !== 'after') return;
  const save = async (name: string, width: number, height: number) => {
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: join(home, 'docs/evidence/observatory', `${pass}-${name}.png`), animations: 'disabled', fullPage: width <= 768 });
  };
  await save('mission', 1440, 900);
  await save('mobile', 390, 844);
  if (pass === 'after') {
    await save('laptop', 1366, 768);
    await save('tablet', 768, 1024);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const [name, label] of [['replay', 'Repair replay'], ['judge', 'Judge mode'], ['recovery', 'Crash recovery'], ['vault', 'Evidence vault']] as const) {
    if (pass === 'before' && name !== 'replay') continue;
    await page.getByRole('navigation').getByRole('button', { name: label, exact: true }).click();
    await save(name, 1440, 900);
  }
  await page.getByRole('button', { name: 'Mission Control', exact: true }).click();
  await page.setViewportSize({ width: 1366, height: 900 });
}
async function exercise(page: Page, read: string, home: string) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.name));
  page.setDefaultTimeout(8000);
  await page.route('**/*', route => {
    const req = route.request();
    if (new URL(req.url()).origin === origin && req.method() === 'GET' && !req.url().includes('?')) return route.continue();
    errors.push('unexpected request');
    return route.abort();
  });
  await page.addInitScript({ content: axe.source });
  await page.goto(origin);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const input = page.getByLabel('Local read key');
  await input.waitFor();
  await audit(page);
  expect(await button('Enter command center').getAttribute('type')).toBe('submit');
  await input.fill(read);
  await input.press('Enter');
  await page.getByText('No instrumented shifts', { exact: false }).waitFor();
  await audit(page);
  await capture(page, home);
  await inspectArchive(page);
  await button('Replay recorded repair').click();
  await button('Next receipt').press('Enter');
  await page.getByText('TRIAGED', { exact: true }).waitFor();
  await page.getByLabel('Playback speed').selectOption('2');
  await button('Play').click();
  await page.getByText('NEEDS_APPROVAL', { exact: true }).waitFor();
  await button('Pause').click();
  await button('Restart').click();
  await page.getByLabel('Recorded step').press('End');
  await page.getByText(/Stable head and base/).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await audit(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  await audit(page);
  const id = randomUUID();
  const budget = { requests: 0, tokens: 0, costMicros: 0 };
  const store = new ShiftStore();
  try {
    store.acquire();
    const state = store.open({ action: 'start', id, policy: { ...foundation, mode: 'once', pollMs: 30000,
      runtimeMs: 300000, maxPolls: 1, maxTasks: 1, concurrency: 1, maxAttempts: 1, maxFailures: 2, budget } }, budget);
    const connected = page.waitForResponse(r => r.url() === `${origin}/shifts/${id}/stream`);
    await Promise.all([connected, button('Refresh records').click()]);
    await button('Shift monitor').click();
    await page.getByText('SIMULATED · not live evidence').waitFor();
    state.polls++;
    store.record(state, 'poll');
    const key = 'never-export-this-key';
    state.jobs.push({ key, taskId: identify(key), attempts: 0, state: 'queued' });
    store.record(state, 'queued', undefined, undefined, { eligible: 1, skipped: 0 });
    await page.getByText(/coordinator \/ queued · 1 pending/).waitFor();
    await audit(page);
    await button('Mission Control').click();
    await page.getByText('SIMULATED · not live evidence').waitFor();
    for (const [width, height] of [[1366,768], [360,800]] as const) {
      await page.setViewportSize({ width, height });
      await audit(page);
      if (process.env['NIGHTGUARD_CAPTURE'] === 'after') {
        await page.screenshot({ path: join(home, 'docs/evidence/observatory', `simulated-shift-${width}.png`), animations: 'disabled', fullPage: true });
      }
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    await button('Inspect shift').click();
    state.status = 'paused';
    store.record(state, 'paused');
    await page.getByText('once · paused').waitFor();
    const resumed = store.open({ action: 'resume', id }, budget);
    resumed.status = 'deadline';
    store.record(resumed, 'deadline');
    await button('Refresh records').click();
    await page.getByText('once · deadline').waitFor();
    await button('Morning reports').click();
    const [file] = await Promise.all([page.waitForEvent('download'), button('Report JSON').click()]);
    const json = readFileSync(await file.path(), 'utf8');
    expect(json).not.toContain(key);
    expect(JSON.parse(json)).toEqual(morning(snapshot(id, 'simulated')));
    await page.setViewportSize({ width: 360, height: 800 });
    await audit(page);
    const navigation = button('Navigation');
    await navigation.press('Enter');
    await button('Crash recovery').focus();
    await page.keyboard.press('Escape');
    expect(await navigation.getAttribute('aria-expanded')).toBe('false');
    expect(await navigation.evaluate(node => node === document.activeElement)).toBe(true);
    await navigation.click();
    await button('Crash recovery').click();
    await page.getByText(/1 planned resumes/).waitFor();
    await audit(page);
    await page.getByRole('combobox').selectOption({ label: 'Historical archive' });
    await button('Navigation').click();
    await button('Mission Control').click();
    await audit(page);
    await button('Lock console').click();
    await input.waitFor();
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
    expect(errors).toEqual([]);
  } finally { store.close(); }
}

it('serves the built console with real authenticated SSE, isolated pause/resume, private downloads and rendered accessibility checks', async () => {
  const home = process.cwd();
  const temp = mkdtempSync(join(tmpdir(), 'ng-e2e-'));
  const read = randomBytes(32).toString('hex');
  try {
    for (const path of ['apps/dashboard/dist', 'docs/evidence/phase-3-live.md', 'docs/evidence/phase-4-live.md']) {
      cpSync(path, join(temp, path), { recursive: true });
    }
    process.chdir(temp);
    initialize();
    const api = createApi({ read, control: randomBytes(32).toString('hex') }, 'simulated', true);
    try {
      await api.listen({ host: '127.0.0.1', port: 4316 });
      const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true, headless: true });
      try {
        const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
        await exercise(page, read, home);
      } finally { await browser.close(); }
    } finally { await api.close(); }
  } finally { process.chdir(home); rmSync(temp, { recursive: true, force: true }); }
});
