import { mkdirSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { Ledger } from '../phase4/state.js';
import { append, decode, migrate, type Activity, type EventType, type Mode, type PollStats } from '../phase6/events.js';
import { allowance, schedule, validateState, type Shift } from './policy.js';

export const directory = () => resolve('runs', 'phase5');
export function initialize() {
  const root = resolve('runs');
  mkdirSync(root, { recursive: true, mode: 0o700 });
  if (realpathSync(root) !== root) throw new Error('unsafe state directory');
  mkdirSync(directory(), { mode: 0o700 });
  const ledger = new Ledger(directory(), true);
  try {
    ledger.acquire();
    ledger.db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE shifts(id TEXT PRIMARY KEY, active INTEGER NOT NULL, data TEXT NOT NULL, epoch INTEGER UNIQUE) STRICT;
      CREATE UNIQUE INDEX single_active ON shifts(active) WHERE active=1;
      CREATE TABLE shift_events(seq INTEGER PRIMARY KEY, id TEXT NOT NULL, utc INTEGER NOT NULL,
        event TEXT NOT NULL, task TEXT, fence INTEGER NOT NULL) STRICT;
      COMMIT;`);
    migrate(ledger.db);
  } finally { ledger.close(); }
}

export const instruction = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('start'), id: z.uuidv4(), policy: schedule }),
  z.strictObject({ action: z.literal('resume'), id: z.uuidv4() }),
]);
export type Instruction = z.infer<typeof instruction>;
export class ShiftStore extends Ledger {
  constructor(ttl = 60000, readonly mode: Mode = 'simulated') { super(directory(), false, ttl); }
  pauseRequested(id: string) {
    return !!this.db.prepare('SELECT 1 FROM pause_requests WHERE id=?').get(id);
  }
  requireNoGrant(id: string) {
    if (this.db.prepare('SELECT 1 FROM repair_grants WHERE shift=?').get(id)) throw new Error('grant conflict');
  }
  // Additive migration under the coordinator fence; no reset of existing shifts.
  prepareGrants() {
    this.heartbeat();
    this.db.exec(`CREATE TABLE IF NOT EXISTS repair_grants(
      shift TEXT PRIMARY KEY, task TEXT NOT NULL, run TEXT NOT NULL, payload TEXT NOT NULL,
      fingerprint TEXT NOT NULL UNIQUE, issued INTEGER NOT NULL, claimed INTEGER, revoked INTEGER,
      requests INTEGER NOT NULL DEFAULT 0 CHECK(requests BETWEEN 0 AND 3)
    ) STRICT`);
  }
  // A supervisor may relaunch the exact same start command after process death.
  // Never turn a graceful pause, changed policy or terminal outcome into a new shift.
  restart(input: Instruction): Instruction {
    if (input.action !== 'start') return input;
    const row = this.db.prepare('SELECT data FROM shifts WHERE id=? AND active=1').get(input.id);
    if (!row) return input;
    const saved = validateState(JSON.parse(String(row['data'])));
    if (saved.status !== 'active' || saved.id !== input.id || !isDeepStrictEqual(saved.policy, input.policy)) {
      throw new Error('explicit resume or original schedule required');
    }
    return { action: 'resume', id: saved.id };
  }
  open(input: Instruction, estimate: unknown, watchHead?: string) {
    this.heartbeat();
    migrate(this.db);
    const command = instruction.parse(input);
    const quote = allowance.parse(estimate);
    const now = Date.now();
    if (command.action === 'start') {
      const { id, policy } = command;
      const start = policy.startUtc ? Date.parse(policy.startUtc) : now;
      if (start > now + 86400000 || start + policy.runtimeMs <= now) throw new Error('outside scheduling window');
      const state = validateState({ id, policy, quote, start, last: now, due: start, status: 'active',
        ...(watchHead ? { watchHead } : {}),
        polls: 0, failures: 0, polled: false, jobs: [] });
      this.record(state, 'scheduled');
      return state;
    }
    const row = this.db.prepare('SELECT data FROM shifts WHERE id=? AND active=1').get(command.id);
    if (!row) throw new Error('no active shift');
    const state = validateState(JSON.parse(String(row['data'])));
    if (state.id !== command.id || state.watchHead !== watchHead ||
        !['active', 'paused'].includes(state.status) || !isDeepStrictEqual(state.quote, quote)) {
      throw new Error('shift identity drift');
    }
    const first = this.db.prepare(`SELECT seq,utc,event,task,fence,line FROM shift_events LEFT JOIN shift_lines USING(seq)
      WHERE id=? ORDER BY seq LIMIT 1`).get(state.id);
    if (!first || decode(first, this.mode, state.id).type !== 'scheduled') {
      throw new Error('incompatible evidence mode');
    }
    state.status = 'active';
    this.record(state, 'resumed');
    return state;
  }
  record(state: Shift, event: EventType, taskId?: string, role?: Activity, stats?: PollStats) {
    const now = Date.now();
    if (now < state.last) throw new Error('clock moved backwards');
    state.last = now;
    const data = JSON.stringify(validateState(state));
    const active = Number(state.status === 'active' || state.status === 'paused');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const fence = this.heartbeat();
      if (stats?.observation) {
        // Close the race with a pause or grant arriving while waiting for the write lock.
        this.requireNoGrant(state.id);
        if (this.pauseRequested(state.id) || Date.now() >= state.start + state.policy.runtimeMs) {
          throw new Error('watch stopped');
        }
      }
      if (event === 'scheduled') {
        const epoch = state.policy.mode === 'scheduled' ? state.start : null;
        this.db.prepare('INSERT INTO shifts(id,active,data,epoch) VALUES(?,?,?,?)').run(state.id, active, data, epoch);
      } else if (!this.db.prepare('UPDATE shifts SET active=?,data=? WHERE id=? AND active=1').run(active, data, state.id).changes) {
        throw new Error('inactive shift');
      }
      append(this.db, state, event, fence, this.mode, taskId, role, stats);
      if (event === 'paused' || !active) this.db.prepare('DELETE FROM pause_requests WHERE id=?').run(state.id);
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  events(id: string) {
    return this.db.prepare('SELECT utc,event,task,fence FROM shift_events WHERE id=? ORDER BY seq').all(z.uuidv4().parse(id));
  }
}
