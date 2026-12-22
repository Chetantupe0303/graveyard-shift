import { lstatSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { validateState } from '../phase5/policy.js';
import { directory } from '../phase5/store.js';
import { decode, type Mode } from './events.js';

export class Missing extends Error {}
export class InvalidCursor extends Error {}
export class Inactive extends Error {}
const select = 'SELECT seq,utc,event,task,fence,line FROM shift_events LEFT JOIN shift_lines USING(seq) WHERE id=?';
const runId = z.uuidv4();
const limit = 25000;
export type JournalSource = 'local' | 'execution';
function open(source: JournalSource, write: boolean) {
  // Only the operator can select the sibling checkout. Never discover or fall back to another ledger.
  if (write && source !== 'local') throw new Error('read-only journal');
  const root = source === 'execution' ? resolve('..', 'phase9-execution', 'runs', 'phase5') : directory();
  const path = join(root, 'recovery.sqlite');
  const file = lstatSync(path);
  if (!file.isFile() || file.nlink !== 1 || path !== realpathSync(path)) throw new Error('unsafe journal');
  const db = new DatabaseSync(path, { readOnly: !write });
  try {
    db.exec('PRAGMA busy_timeout=500; PRAGMA trusted_schema=OFF;');
    db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
    return db;
  } catch (error) { db.close(); throw error; }
}
function transaction<T>(source: JournalSource, action: (db: DatabaseSync) => T, write = false) {
  const db = open(source, write);
  try {
    const result = action(db);
    db.exec('COMMIT');
    return result;
  } finally { db.close(); }
}
function shift(db: DatabaseSync, id: string, mode: Mode) {
  const row = db.prepare('SELECT data,active FROM shifts WHERE id=?').get(runId.parse(id));
  if (!row) throw new Missing();
  const first = db.prepare(`${select} ORDER BY seq LIMIT 1`).get(id);
  if (!first) throw new Error('missing timeline');
  const event = decode(first, mode, id);
  const state = validateState(JSON.parse(String(row['data'])));
  if (event.type !== 'scheduled' || state.id !== id ||
      row['active'] !== Number(['active', 'paused'].includes(state.status))) throw new Error('shift mismatch');
  return state;
}
function lease(db: DatabaseSync) {
  return z.object({ fence: z.int().nonnegative(), expires: z.int().nonnegative(), heartbeat: z.int().nonnegative() })
    .parse(db.prepare('SELECT fence,expires,heartbeat FROM lease WHERE slot=1').get());
}
export function ready(source: JournalSource = 'local') {
  return transaction(source, db => {
    lease(db);
    db.prepare(`${select} LIMIT 1`).get('');
    db.prepare('SELECT id,active,data FROM shifts LIMIT 0').all();
    db.prepare('SELECT id,fence,utc FROM pause_requests LIMIT 0').all();
    return db.prepare('PRAGMA user_version').get()?.['user_version'] === 1;
  });
}
export function recent(mode: Mode = 'live', source: JournalSource = 'local') {
  return transaction(source, db => db.prepare(`SELECT shifts.id,line FROM shifts JOIN shift_lines ON shift_lines.seq=(
    SELECT MIN(seq) FROM shift_events WHERE shift_events.id=shifts.id) ORDER BY shifts.rowid DESC LIMIT 100`).all()
    .filter(row => (JSON.parse(String(row['line'])) as { mode?: unknown }).mode === mode)
    .map(row => {
      const state = shift(db, runId.parse(row['id']), mode);
      return { id: state.id, status: state.status, scheduledUtc: new Date(state.start).toISOString(),
        updatedUtc: new Date(state.last).toISOString() };
    }));
}
export function page(id: string, after: number, mode: Mode = 'live', source: JournalSource = 'local') {
  return transaction(source, db => {
    const state = shift(db, id, mode);
    if (!Number.isSafeInteger(after) || after < 0 || (after && !db.prepare('SELECT 1 FROM shift_events WHERE id=? AND seq=?')
      .get(id, after))) throw new InvalidCursor();
    const rows = db.prepare(`${select} AND seq>? ORDER BY seq LIMIT 101`).all(id, after);
    const events = rows.slice(0, 100).map(row => decode(row, mode, id));
    return { events, cursor: events.at(-1)?.seq ?? after, more: rows.length > 100, status: state.status };
  });
}
export function snapshot(id: string, mode: Mode = 'live', source: JournalSource = 'local') {
  return transaction(source, db => {
    const state = shift(db, id, mode);
    const rows = db.prepare(`${select} ORDER BY seq LIMIT ?`).all(id, limit + 1);
    if (rows.length > limit) throw new Error('timeline limit');
    const events = rows.map(row => decode(row, mode, id));
    const last = events.at(-1);
    const tasks = new Set(state.jobs.map(job => job.taskId));
    if (!last || last.status !== state.status || Date.parse(last.utc) !== state.last ||
        events.some((event, i) => (event.taskId && !tasks.has(event.taskId)) ||
          (i > 0 && (event.utc < events[i - 1]!.utc || event.fence < events[i - 1]!.fence)))) throw new Error('inconsistent timeline');
    const owner = lease(db);
    const active = state.status === 'active';
    const healthy = active && owner.expires > Date.now() && owner.fence === last.fence;
    return { state, mode, events, healthy, heartbeat: healthy ? owner.heartbeat : null,
      pauseRequested: !!db.prepare('SELECT 1 FROM pause_requests WHERE id=?').get(id) };
  });
}

// The control surface can only request less authority. No start, resume, grant,
// worker command, Git operation or second writer to the coordinator's state.
export function requestPause(id: string, mode: Mode = 'live') {
  return transaction('local', db => {
    const state = shift(db, id, mode);
    const current = lease(db);
    const last = db.prepare('SELECT fence FROM shift_events WHERE id=? ORDER BY seq DESC LIMIT 1').get(id);
    if (state.status !== 'active' || current.expires <= Date.now() || last?.['fence'] !== current.fence) throw new Inactive();
    db.prepare('INSERT INTO pause_requests(id,fence,utc) VALUES(?,?,?) ON CONFLICT(id,fence) DO NOTHING')
      .run(id, current.fence, Date.now());
    return { id, requested: true };
  }, true);
}
