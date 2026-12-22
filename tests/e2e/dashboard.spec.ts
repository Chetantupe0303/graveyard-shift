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
    return {
      violations: checks.violations.map(v => [v.id, v.nodes.map(n => n.target)]),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });
  expect.soft(result, `Rendered audit at ${page.viewportSize()?.width}px`).toEqual({ overflow: false, violations: [] });
}

async function inspectArchive(page: Page) {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  for (const [width, height] of [[1920, 1080], [1440, 900], [1366, 768], [768, 1024], [390, 844], [360, 800]] as const) {
    await page.setViewportSize({ width, height });
    await audit(page);
    const orbitVisible = await page.evaluate(() => {
      const orbit = document.querySelector('.orbit-stage');
      return Boolean(orbit && orbit.getBoundingClientRect().width > 120);
    });
    expect(orbitVisible).toBe(true);
    const replay = await button('Replay timeline').boundingBox();
    const docked = await page.locator('.docked-ship .craft').boundingBox();
    expect(replay!.y).toBeGreaterThanOrEqual(0);
    expect(replay!.y + replay!.height).toBeLessThan(docked!.y);
    expect(docked!.y + docked!.height).toBeLessThan(height);
    expect(docked!.width).toBeGreaterThan(12);
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // Hover the visible marker, then inspect its full receipt.
  const marker = page.locator('.orbit-hit-group').first();
  await marker.locator('.orbit-hit-area').first().hover();
  await page.getByRole('tooltip').waitFor();
  expect(await page.getByRole('tooltip').locator('time').innerText()).toContain('IST');
  expect(await page.locator('.sky-caption button').count()).toBe(0);
  await marker.click();
  await page.getByRole('dialog').waitFor();
  await audit(page);
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });

  // Open Settings right-side drawer
  await button('Settings').click();
  await page.getByRole('dialog').waitFor();
  await audit(page);
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });

  // Proof laboratory views
  await page.getByRole('navigation').getByRole('button', { name: 'Proof', exact: true }).click();
  await audit(page);
  await page.getByRole('heading', { name: 'Crash recovery' }).waitFor();
  await page.locator('.checkpoint-log > summary').click();
  await audit(page);
  const search = page.getByRole('searchbox', { name: 'Search historical receipts' });
  await search.fill('recovery');
  expect(await page.locator('.receipt-line').count()).toBe(1);
  await page.locator('.receipt-line > details > summary').click();
  await audit(page);
  await search.clear();
  expect(await page.locator('.receipt-line a').count()).toBe(4);

  // Morning briefing
  await page.getByRole('navigation').getByRole('button', { name: 'Morning', exact: true }).click();
  await audit(page);

  // Judge mode 3-chapter overlay
  await button('Judge mode').click();
  await page.getByRole('dialog').waitFor();
  await audit(page);
  await page.keyboard.press('ArrowRight');
  await page.getByText('2 / 3', { exact: false }).waitFor();
  const evidence = await page.locator('.judge-stack .detail-card').first().innerText();
  expect(evidence).toMatch(/Draft #2.*HTTP 404\. Draft #3.*Compute Engine proof remains unverified\./);
  await page.keyboard.press('ArrowRight');
  await page.getByText('Official hackathon requirements').waitFor();
  await audit(page);
  await page.keyboard.press('Escape');
  await page.getByRole('navigation').getByRole('button', { name: 'Tonight', exact: true }).click();
}

async function exercise(page: Page, read: string, captureDirectory: string) {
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
  expect(await button('Enter observatory').getAttribute('type')).toBe('submit');
  await input.fill(read);
  await input.press('Enter');
  await page.getByText('Historical · not live', { exact: false }).waitFor();
  await audit(page);
  await inspectArchive(page);

  // Repair replay flow inside Proof
  await page.getByRole('navigation').getByRole('button', { name: 'Proof', exact: true }).click();
  await button('Next step').click();
  await page.getByText('TRIAGED', { exact: true }).waitFor();
  await page.getByLabel('Playback speed').selectOption('2');
  await button('Play').click();
  await page.getByText('NEEDS APPROVAL', { exact: true }).waitFor();
  await button('Pause').click();
  await button('Restart').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await audit(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  await audit(page);

  // Real authenticated SSE + SQLite updates with isolated simulated shift
  const id = randomUUID();
  const budget = { requests: 0, tokens: 0, costMicros: 0 };
  const store = new ShiftStore();
  try {
    store.acquire();
    const state = store.open({
      action: 'start', id, policy: {
        ...foundation, mode: 'once', pollMs: 30000,
        runtimeMs: 300000, maxPolls: 1, maxTasks: 1, concurrency: 1, maxAttempts: 1, maxFailures: 2, budget,
      },
    }, budget);
    const connected = page.waitForResponse(r => r.url() === `${origin}/shifts/${id}/stream`);
    await Promise.all([connected, button('Refresh records').click()]);
    await page.getByRole('navigation').getByRole('button', { name: 'Tonight', exact: true }).click();
    await page.getByText('SIMULATED · not live').waitFor();
    state.polls++;
    store.record(state, 'poll');
    const key = 'never-export-this-key';
    state.jobs.push({ key, taskId: identify(key), attempts: 0, state: 'queued' });
    store.record(state, 'queued', undefined, undefined, { eligible: 1, skipped: 0 });
    await page.getByText('1 admitted', { exact: true }).waitFor();
    await audit(page);
    for (const [width, height] of [[1366, 768], [390, 844]] as const) {
      await page.setViewportSize({ width, height });
      await page.screenshot({ path: join(captureDirectory, `simulated-${width}.png`), fullPage: true });
      await audit(page);
    }
    await page.setViewportSize({ width: 1366, height: 768 });

    state.status = 'paused';
    store.record(state, 'paused');
    await page.locator('.tonight-right .panel-cap').getByText('paused', { exact: true }).waitFor();
    const resumed = store.open({ action: 'resume', id }, budget);
    resumed.status = 'deadline';
    store.record(resumed, 'deadline');
    await button('Refresh records').click();
    await page.getByRole('navigation').getByRole('button', { name: 'Morning', exact: true }).click();
    await page.getByText('Good morning.').waitFor();
    await button('Judge mode').click();
    const stats = await page.locator('.judge-stats').innerText();
    expect(stats.toLowerCase()).toContain('accumulated runtime');
    expect(stats.toLowerCase()).not.toContain('continuous');
    await page.keyboard.press('Escape');
    const [file] = await Promise.all([page.waitForEvent('download'), button('Report JSON').click()]);
    const json = readFileSync(await file.path(), 'utf8');
    expect(json).not.toContain(key);
    expect(JSON.parse(json)).toEqual(morning(snapshot(id, 'simulated')));

    await page.setViewportSize({ width: 360, height: 800 });
    await audit(page);
    const navigation = button('Navigation');
    await navigation.press('Enter');
    await page.getByRole('navigation').getByRole('button', { name: 'Proof', exact: true }).focus();
    await page.keyboard.press('Escape');
    expect(await navigation.getAttribute('aria-expanded')).toBe('false');
    expect(await navigation.evaluate(node => node === document.activeElement)).toBe(true);
    await page.getByLabel('Shift or historical archive').selectOption('');
    await navigation.click();
    await page.getByRole('navigation').getByRole('button', { name: 'Tonight', exact: true }).click();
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
      // Preserve the production Host/Origin contract while isolating the test
      // socket from any operator service already listening on port 4316.
      const address = await api.listen({ host: '127.0.0.1', port: 0 });
      const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true, headless: true,
        args: [`--host-resolver-rules=MAP 127.0.0.1:4316 ${new URL(address).host}`] });
      try {
        const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
        await exercise(page, read, join(home, 'runs'));
      } finally { await browser.close(); }
    } finally { await api.close(); }
  } finally { process.chdir(home); rmSync(temp, { recursive: true, force: true }); }
});
