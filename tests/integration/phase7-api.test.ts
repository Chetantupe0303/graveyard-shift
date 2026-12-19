import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { archive as contract, watch } from '../../apps/dashboard/src/contracts.js';
import { foundation } from '../../packages/shared/src/phase5/policy.js';
import { initialize, ShiftStore } from '../../packages/shared/src/phase5/store.js';
import { createApi } from '../../packages/shared/src/phase6/api.js';
import { archive } from '../../packages/shared/src/phase7/archive.js';

const keys = { read: randomBytes(32).toString('hex'), control: randomBytes(32).toString('hex') };
const headers = { authorization: `Bearer ${keys.read}`, host: '127.0.0.1:4316' };
it('binds the read-only archive to both reviewed receipts, not the shift ledger', async () => {
  const api = createApi(keys);
  try {
    expect((await api.inject('/archive')).statusCode).toBe(401);
    const data = contract.parse(archive());
    expect(data.team).toMatchObject({ pr: 2, sha: 'db11ef20c8509b2883da1a1bcf64afe3240b6c68', gate: 'OK', resolution: 'FIXED' });
    expect(data.recovery).toMatchObject({ pr: 3, sha: '9e8bae9475e3bd9e3d856fc2f7e66ceb18e3678b', scan: '15:26:26' });
    expect(data.checkpoints).toHaveLength(3);
    expect(data.handoffs).toHaveLength(8);
    expect((await api.inject({ url: '/archive', headers })).json()).toEqual(data);
  } finally { await api.close(); }
});

it('serves only pinned entry assets without auth and returns a coherent, private SQLite projection with auth', async () => {
  const home = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'nightguard-ui-'));
  process.chdir(dir);
  try {
    mkdirSync('apps/dashboard/dist/assets', { recursive: true });
    writeFileSync('apps/dashboard/dist/index.html', '"/assets/app.js" "/assets/app.css"');
    writeFileSync('apps/dashboard/dist/assets/app.js', '');
    writeFileSync('apps/dashboard/dist/assets/app.css', '');
    initialize();
    const id = randomUUID();
    const store = new ShiftStore();
    const budget = { requests: 3, tokens: 1200, costMicros: 30 };
    try {
      store.acquire();
      store.open({ id, action: 'start', policy: { ...foundation, mode: 'once', runtimeMs: 10000, maxFailures: 2,
        concurrency: 1, pollMs: 2000, maxTasks: 2, maxAttempts: 1, maxPolls: 1, budget } }, budget);
    } finally { store.close(); }
    const api = createApi(keys, 'simulated', true);
    try {
      const host = { host: headers.host };
      expect((await api.inject('/')).statusCode).toBe(400);
      for (const url of ['/', '/assets/app.js', '/assets/app.css', '/favicon.ico']) {
        const res = await api.inject({ url, headers: host });
        expect(res.statusCode).toBe(200);
        expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
      }
      const url = `/shifts/${id}/watch`;
      for (const path of [url, '/archive', '/assets/app.js.map', '/health', '/shifts']) {
        expect((await api.inject({ url: path, headers: host })).statusCode).toBe(401);
      }
      expect((await api.inject({ url: '/archive', headers })).statusCode).toBe(503);
      mkdirSync('docs/evidence', { recursive: true });
      writeFileSync('docs/evidence/phase-3-live.md', 'changed receipt');
      expect(() => archive()).toThrow('unreviewed');
      writeFileSync('docs/evidence/phase-3-live.md', 'x'.repeat(12001));
      expect(() => archive()).toThrow('unsafe');
      const moduleUrl = '/assets/app.js';
      expect((await api.inject({ url: moduleUrl, headers: { ...host, origin: 'http://127.0.0.1:4316' } })).statusCode).toBe(200);
      expect((await api.inject({ url: moduleUrl, headers: { ...host, origin: 'https://other.invalid' } })).statusCode).toBe(400);
      const result = await api.inject({ url, headers });
      expect(watch.parse(result.json())).toMatchObject({ policy: { budget }, failures: 0, report: { id, mode: 'simulated' }, events: [{ seq: 1 }] });
      expect(result.body).not.toMatch(/jobs|quote|authorization/);
    } finally { await api.close(); }
  } finally { process.chdir(home); rmSync(dir, { recursive: true, force: true }); }
});
