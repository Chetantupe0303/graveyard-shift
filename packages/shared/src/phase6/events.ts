import { AsyncLocalStorage } from 'node:async_hooks';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { digest, frame, roles } from '../phase3/contracts.js';
import { observation, status, type Shift } from '../phase5/policy.js';

export const eventType = z.enum([...status.options, 'scheduled', 'resumed', 'poll', 'backoff', 'idle',
  'queued', 'reserved', 'inspect', 'approval', 'publication_required', 'rejected', 'role']);
export type EventType = z.infer<typeof eventType>;
const ms = z.int().nonnegative();
export const activity = z.strictObject({ role: z.enum(roles), step: z.enum(['discover', 'triage', 'plan', 'assess',
  'repair', 'review', 'handoff', 'verify', 'deliver', 'reconcile', 'complete']), state: frame.shape.state,
  runId: z.uuidv4(), taskId: digest, durationMs: ms });
export type Activity = z.infer<typeof activity>;
export const activitySink = new AsyncLocalStorage<(entry: Activity) => void>();
const pollStats = z.strictObject({ eligible: z.int().min(0).max(1000), skipped: z.int().min(0).max(1000),
  observation: observation.optional() });
export type PollStats = z.infer<typeof pollStats>;
export const line = z.strictObject({
  version: z.literal(1), seq: z.int().positive(), utc: z.iso.datetime(), shiftId: z.uuidv4(),
  mode: z.enum(['live', 'simulated']), type: eventType, status, fence: z.int().positive(),
  taskId: digest.nullable(), runId: z.uuidv4().nullable(), attempt: z.int().min(0).max(3).nullable(),
  correlationId: z.string().regex(/^[a-f0-9-]{36}:\d+$/), agent: z.enum(['coordinator', ...roles]),
  step: z.union([eventType, activity.shape.step]), durationMs: ms.nullable(),
  poll: pollStats.nullable(), stage: frame.shape.state.nullable(), queueDepth: z.int().min(0).max(100),
  evidence: z.string().regex(/^shift_events:\d+$/),
});
export type Line = z.infer<typeof line>;
export type Mode = Line['mode'];

// The normalized event and its exact JSONL record commit in the same transaction
// as the shift mutation. Export never needs to parse private prompts or tool logs.
export function migrate(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS shift_lines(seq INTEGER PRIMARY KEY, line TEXT NOT NULL) STRICT;
    CREATE INDEX IF NOT EXISTS by_shift ON shift_events(id,seq);
    CREATE TABLE IF NOT EXISTS pause_requests(id TEXT NOT NULL, fence INTEGER NOT NULL, utc INTEGER NOT NULL,
      PRIMARY KEY(id,fence)) STRICT`);
}
export function append(db: DatabaseSync, state: Shift, type: EventType, fence: number, mode: Mode,
  taskId?: string, role?: Activity, stats?: PollStats) {
  const job = state.jobs.find(item => item.taskId === taskId);
  if ((taskId && !job) || (type === 'role') !== !!role || (role && role.taskId !== taskId)) throw new Error('event mismatch');
  const seq = Number(db.prepare('INSERT INTO shift_events(id,utc,event,task,fence) VALUES(?,?,?,?,?)')
    .run(state.id, state.last, type, taskId ?? null, fence).lastInsertRowid);
  const entry = line.parse({ version: 1, seq, utc: new Date(state.last).toISOString(), shiftId: state.id, mode,
    type, status: state.status, fence, taskId: taskId ?? null, runId: role?.runId ?? job?.runId ?? null,
    attempt: job?.attempts ?? null, correlationId: `${state.id}:${seq}`, agent: role?.role ?? 'coordinator',
    step: role?.step ?? type, durationMs: role?.durationMs ?? null, poll: stats ?? null, stage: role?.state ?? null,
    queueDepth: state.jobs.filter(item => item.state === 'queued' || item.state === 'inflight').length,
    evidence: `shift_events:${seq}` });
  db.prepare('INSERT INTO shift_lines(seq,line) VALUES(?,?)').run(seq, `${JSON.stringify(entry)}\n`);
}

export function decode(row: Record<string, unknown>, mode: Mode, id: string) {
  const raw = row['line'];
  if (typeof raw !== 'string' || raw.length > 2048) throw new Error('missing or oversized event');
  const event = line.parse(JSON.parse(raw));
  if (event.seq !== row['seq'] || event.shiftId !== id || event.mode !== mode || event.type !== row['event'] ||
      event.fence !== row['fence'] || event.taskId !== row['task'] || Date.parse(event.utc) !== row['utc'] ||
      event.evidence !== `shift_events:${event.seq}` || event.correlationId !== `${id}:${event.seq}` ||
      raw !== `${JSON.stringify(event)}\n`) throw new Error('event integrity');
  return event;
}
