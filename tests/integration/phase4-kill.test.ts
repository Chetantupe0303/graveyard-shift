import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { SqliteWorkflowRunStore, workflowStateHistory } from '@future-agi/omega-core';
import { expect, it } from 'vitest';
import { Ledger, steps } from '../../packages/shared/src/phase4/state.js';

const child = resolve('tests/fixtures/phase4-child.mjs');
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', timeout: 10000 }).trim();

it.each(steps)('recovers the actual Omega thread after a hard kill at %s', async point => {
  const cwd = mkdtempSync(join(tmpdir(), 'nightguard-kill-'));
  const runId = randomUUID();
  const log = () => readFileSync(join(cwd, 'effects.log'), 'utf8').trim().split('\n');
  const launch = (mode: string) => spawnSync(process.execPath, [child, mode], {
    cwd, timeout: 45000, maxBuffer: 65536, encoding: 'utf8', windowsHide: true,
    env: { PATH: process.env['PATH'], SystemRoot: process.env['SystemRoot'], TEMP: tmpdir(), TMP: tmpdir(),
      TMPDIR: tmpdir(), USERPROFILE: cwd, HOME: cwd, APPDATA: cwd, LOCALAPPDATA: cwd },
  });
  try {
    const ledger = new Ledger(cwd, true);
    ledger.acquire();
    const { taskId } = ledger.enqueue({ route: 'foundation', issue: `fixture-${point}` }, runId);
    ledger.close();
    const killed = launch(point);
    expect(killed.error, killed.stderr).toBeUndefined();
    expect(killed.signal === 'SIGKILL' || (process.platform === 'win32' && killed.status !== 0), killed.stderr).toBe(true);
    expect(log().at(-1), killed.stderr).toBe(`kill:${point}`);
    const interrupted = new Ledger(cwd);
    const expires = Number(interrupted.db.prepare('SELECT expires FROM lease').get()?.['expires']);
    interrupted.close();
    const store = await SqliteWorkflowRunStore.open(interrupted.path);
    const [crashed] = await store.listByThread(`recovery:${taskId}`);
    const [last] = await workflowStateHistory(store, crashed!.id, { limit: 1 });
    store.close();
    expect(last?.nextNodeIds).toContain(point);
    await delay(Math.max(0, expires - Date.now() + 10));
    const resumed = launch('resume');
    expect(resumed.status, resumed.stderr).toBe(0);
    const reopened = new Ledger(cwd);
    try {
      reopened.acquire();
      const [task] = reopened.list();
      expect(task, resumed.stdout).toMatchObject({ status: 'completed', runId, taskId, error: null, pending: null });
      expect(task?.workflow).toBe(crashed?.id);
      expect(task?.done.draft?.sha).toBe(task?.done.commit);
      expect(task?.done.verify?.sha).toBe(task?.done.commit);
      const events = reopened.db.prepare('SELECT event,detail FROM audit ORDER BY seq').all();
      expect(events.some(row => row['event'] === 'lease_recovered')).toBe(true);
      expect(events.find(row => row['event'] === 'resume')?.['detail']).toBe(last?.checkpointId);
      const calls = log();
      expect(calls.filter(line => line === 'created:worktree')).toHaveLength(1);
      for (const step of steps) {
        expect(calls.filter(line => line === `effect:${step}`)).toHaveLength(1);
        const invocations = calls.filter(line => line.startsWith(`begin:${step}:`));
        expect(invocations).toHaveLength(step === point && ['repair', 'verify'].includes(point) ? 2 : 1);
        expect(new Set(invocations).size).toBe(1);
      }
      expect(git(join(cwd, 'fixture'), 'rev-list', '--count', 'main..published')).toBe('1');
      expect(git(join(cwd, 'fixture'), 'rev-parse', 'published')).toBe(task?.done.commit);
      console.info('isolated kill/restart', { point, runId, taskId, workflow: task?.workflow, resumedFrom: last?.checkpointId, checkpoint: task?.checkpoint,
        candidate: task?.done.commit, effects: calls.filter(line => line.startsWith('effect:')).length });
    } finally { reopened.close(); }
  } finally { rmSync(cwd, { recursive: true, force: true }); }
}, 100000);
