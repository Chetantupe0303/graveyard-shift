import { randomUUID } from 'node:crypto';
import { lstatSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { recoveryRef } from '../phase2/demo.js';
import { identifier, revision } from '../phase2/sonar.js';
import { digest, request, scope, type Request } from '../phase3/contracts.js';

export const steps = ['repair', 'commit', 'verify', 'push', 'draft'] as const;
export type Step = typeof steps[number];
// A PR-only scan cannot exist before the diagnostic draft is updated. This receipt
// permits only that update, never a hosted verification or a completed delivery.
export const localReview = z.strictObject({ kind: z.literal('local-only'), sha: revision, digest,
  runId: z.uuidv4(), taskId: digest, checks: z.literal('passed') });
export const receipts = z.strictObject({
  repair: digest.optional(), commit: revision.optional(),
  verify: z.strictObject({ sha: revision, analysis: identifier, checks: z.literal('passed'), gate: z.literal('OK'),
    resolution: z.literal('FIXED') }).or(localReview).optional(),
  push: revision.optional(), draft: z.strictObject({ number: z.int().positive(), sha: revision, draft: z.literal(true) }).optional(),
});
export type Receipts = z.infer<typeof receipts>;
export const reasons = z.enum(['shutdown', 'timeout', 'network', 'quota', 'credentials', 'conflict', 'ambiguous',
  'approval', 'checkpoint', 'invalid', 'attempts', 'unavailable']);
export type Reason = z.infer<typeof reasons>;
export class Stop extends Error {
  readonly reason: Reason;
  constructor(reason: Reason) { super(reason); this.reason = reason; }
}
const state = z.strictObject({
  runId: z.uuidv4(), taskId: digest, input: request, repository: z.string(), base: revision, parent: revision,
  branch: z.string(), local: z.string(), done: receipts, pending: z.enum(steps).nullable(),
  attempts: z.record(z.enum(steps), z.int().min(0).max(3)),
  liveDemo: z.literal(true).optional(),
  status: z.enum(['ready', 'running', 'retry', 'blocked', 'approval', 'completed', 'draft_reconciled']),
  error: reasons.nullable(), checkpoint: z.string().max(160).nullable(), workflow: z.string().max(160).nullable(),
  created: z.int(), updated: z.int(),
});
export type State = z.infer<typeof state>;
export function initial(input: Request, runId: string, liveDemo = false): State {
  const selected = request.parse(input);
  if (liveDemo && selected.route !== 'demo') throw new Stop('invalid');
  const { taskId, branch, local, parent, repo } = scope(selected);
  return state.parse({ taskId, runId, input: selected, ...(liveDemo && selected.route === 'demo' ? { liveDemo, branch: recoveryRef(selected.pr) } : { branch }),
    local, parent, base: repo.base,
    repository: `${repo.owner}/${repo.repo}`, done: {}, pending: null, error: null, status: 'ready',
    attempts: { repair: 0, commit: 0, verify: 0, push: 0, draft: 0 },
    created: Date.now(), updated: Date.now(), checkpoint: null, workflow: null });
}

export function checkPrefix(done: Receipts, task: State) {
  const count = Object.keys(done).length;
  if (done.verify && 'kind' in done.verify) {
    if (!task.liveDemo || task.input.route !== 'demo' || task.branch !== recoveryRef(task.input.pr) || done.verify.digest !== done.repair ||
        done.verify.runId !== task.runId || done.verify.taskId !== task.taskId) throw new Stop('conflict');
  } else if (done.verify && task.liveDemo) throw new Stop('conflict');
  if (steps.slice(0, count).some(key => !done[key]) || done.commit === task.parent || done.commit === task.base ||
    (done.verify && done.verify.sha !== done.commit) || (done.push && done.push !== done.commit) ||
    (done.draft && (done.draft.sha !== done.commit || (task.input.route === 'demo' && done.draft.number !== task.input.pr)))) {
    throw new Stop('conflict');
  }
  return count;
}
function checked(raw: unknown) {
  const task = state.parse(raw);
  const pinned = initial(task.input, task.runId, task.liveDemo);
  for (const field of ['repository', 'taskId', 'branch', 'local', 'base', 'parent'] as const) {
    if (task[field] !== pinned[field]) throw new Stop('invalid');
  }
  const count = checkPrefix(task.done, task);
  if ((task.pending && task.pending !== steps[count]) ||
      (task.status === 'completed' && (task.liveDemo || count !== steps.length)) ||
      (task.status === 'draft_reconciled' && (!task.liveDemo || count !== steps.length))) {
    throw new Stop('invalid');
  }
  return task;
}

// One private ledger per coordinator, separate from Omega's managed tables. Creation is explicit:
// a missing ledger during restart must never be interpreted as an empty work queue.
export class Ledger {
  readonly db: DatabaseSync;
  readonly worker = randomUUID();
  readonly path: string;
  private token = 0;
  private readonly ttl: number;
  constructor(directory: string, create = false, ttl = 60000) {
    this.ttl = z.int().min(300).max(300000).parse(ttl);
    const root = resolve(directory);
    if (realpathSync(root) !== root) throw new Stop('invalid');
    this.path = join(root, 'recovery.sqlite');
    if (create) writeFileSync(this.path, '', { flag: 'wx', mode: 0o600 });
    const info = lstatSync(this.path);
    if (!info.isFile() || info.nlink !== 1) throw new Stop('invalid');
    this.db = new DatabaseSync(this.path);
    try {
      this.db.exec('PRAGMA busy_timeout=2000; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF;');
      if (create) this.db.exec(`BEGIN IMMEDIATE;
        CREATE TABLE lease (slot INTEGER PRIMARY KEY CHECK(slot=1), owner TEXT, fence INTEGER NOT NULL,
          heartbeat INTEGER NOT NULL, expires INTEGER NOT NULL) STRICT;
        INSERT INTO lease VALUES(1,NULL,0,0,0);
        CREATE TABLE tasks (id TEXT PRIMARY KEY, run TEXT NOT NULL UNIQUE, data TEXT NOT NULL) STRICT;
        CREATE TABLE audit (seq INTEGER PRIMARY KEY, utc INTEGER NOT NULL, worker TEXT NOT NULL,
          fence INTEGER NOT NULL, task TEXT NOT NULL, event TEXT NOT NULL, detail TEXT NOT NULL) STRICT;
        PRAGMA user_version=1; COMMIT;`);
      if (this.db.prepare('PRAGMA user_version').get()?.['user_version'] !== 1 ||
        this.db.prepare('PRAGMA quick_check').get()?.['quick_check'] !== 'ok') throw new Stop('invalid');
    } catch (error) { this.db.close(); throw error; }
  }
  private transaction<T>(action: () => T) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      this.db.exec('COMMIT');
      return result;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  private log(task: string, event: string, detail = '') {
    this.db.prepare('INSERT INTO audit(utc,worker,fence,task,event,detail) VALUES(?,?,?,?,?,?)')
      .run(Date.now(), this.worker, this.token, task, event, detail);
  }
  acquire() {
    this.transaction(() => {
      const now = Date.now();
      const previous = this.db.prepare('SELECT owner FROM lease WHERE slot=1').get();
      const row = this.db.prepare(`UPDATE lease SET owner=?,fence=fence+1,heartbeat=?,expires=?
        WHERE slot=1 AND expires<=? RETURNING fence`).get(this.worker, now, now + this.ttl, now);
      if (!row) throw new Error('lease busy');
      this.token = Number(row['fence']);
      this.log('-', previous?.['owner'] ? 'lease_recovered' : 'lease_acquired');
    });
  }
  heartbeat() {
    const now = Date.now();
    const row = this.db.prepare('UPDATE lease SET heartbeat=?,expires=? WHERE owner=? AND fence=? AND expires>?')
      .run(now, now + this.ttl, this.worker, this.token, now);
    if (!row.changes) throw new Error('lease lost');
    return this.token;
  }
  enqueue(input: Request, runId: string, liveDemo = false) {
    const task = initial(input, runId, liveDemo);
    this.transaction(() => {
      this.heartbeat();
      this.db.prepare('INSERT INTO tasks(id,run,data) VALUES(?,?,?)').run(task.taskId, runId, JSON.stringify(task));
      this.log(task.taskId, 'enqueued');
    });
    return task;
  }
  list() {
    this.heartbeat();
    return this.db.prepare('SELECT * FROM tasks ORDER BY rowid').all().map(row => {
      const item = checked(JSON.parse(String(row['data'])));
      if (item.taskId !== row['id'] || item.runId !== row['run']) throw new Stop('invalid');
      return item;
    });
  }
  save(item: State, event: 'resume' | 'start' | 'intent' | 'adopt' | 'ack' | 'complete' | 'draft_reconciled' | 'publication_review' | 'stop', detail = '') {
    const parsed = checked({ ...item, updated: Date.now() });
    this.transaction(() => {
      this.heartbeat();
      const row = this.db.prepare('UPDATE tasks SET data=? WHERE id=? AND run=?')
        .run(JSON.stringify(parsed), item.taskId, item.runId);
      if (!row.changes) throw new Stop('invalid');
      this.log(item.taskId, event, detail);
    });
  }
  close() {
    try {
      this.db.prepare('UPDATE lease SET owner=NULL,expires=0 WHERE owner=? AND fence=?').run(this.worker, this.token);
    } finally { this.db.close(); }
  }
}
