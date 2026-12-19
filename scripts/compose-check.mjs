// Local container acceptance only. Never consume operator credentials or start a worker.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import process from 'node:process';
import console from 'node:console';
import { once } from 'node:events';
import { readdirSync, statfsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { initialize } from '../packages/shared/dist/phase5/store.js';

const origin = 'http://127.0.0.1:4316';
let stage = 'isolation';
async function check() {
  assert.equal(process.cwd(), '/nightguard');
  assert.equal(process.getuid(), 1000);
  assert.deepEqual(Object.keys(networkInterfaces()), ['lo']);
  assert.equal(statfsSync('runs').type, 0x01021994); // Linux TMPFS_MAGIC
  assert.equal(readdirSync('runs').length, 0);
  stage = 'initialize disposable SQLite';
  initialize();
  assert.throws(initialize, { code: 'EEXIST' });
  const read = randomBytes(32).toString('hex');
  const control = randomBytes(32).toString('hex');
  const server = spawn(process.execPath, ['scripts/phase6.mjs', 'serve'], {
    stdio: ['pipe', 'ignore', 'ignore'], timeout: 30000, killSignal: 'SIGKILL',
  });
  const exit = once(server, 'exit');
  server.stdin.on('error', () => { process.exitCode = 1; });
  server.stdin.end(JSON.stringify({ read, control }));
  async function request(path, key) {
    return globalThis.fetch(origin + path, { redirect: 'error', signal: globalThis.AbortSignal.timeout(3000),
      headers: key ? { Authorization: `Bearer ${key}` } : {} });
  }
  try {
    stage = 'loopback startup';
    for (let i = 0; i < 50; i++) {
      if (server.exitCode !== null) throw new Error('server exited');
      try {
        const response = await request('/');
        assert.equal(response.status, 200);
        assert.match(await response.text(), /NightGuard AI/);
        break;
      } catch (error) {
        if (error.cause?.code !== 'ECONNREFUSED' || i === 49) throw error;
        await sleep(200);
      }
    }
    stage = 'authentication separation';
    assert.equal((await request('/archive')).status, 401);
    assert.equal((await request('/shifts', control)).status, 401);
    stage = 'readiness and empty journal';
    assert.deepEqual(await (await request('/ready', read)).json(), { status: 'ready' });
    assert.deepEqual(await (await request('/shifts', read)).json(), { mode: 'live', shifts: [] });
    stage = 'historical evidence';
    const archive = await (await request('/archive', read)).json();
    assert.equal(archive.team.pr, 2);
    assert.equal(archive.recovery.pr, 3);
    assert.equal(archive.handoffs.length, 8);
    assert.equal(archive.checkpoints.length, 3);
  } finally {
    server.kill('SIGTERM');
    const [code] = await exit;
    assert.equal(code, 0);
  }
  console.log('PASS: isolated SQLite, dashboard, read/control separation, empty journal, historical drafts #2/#3 and clean shutdown.');
}
try {
  await check();
} catch {
  console.error(`Compose rehearsal failed during ${stage}.`);
  process.exitCode = 1;
}
