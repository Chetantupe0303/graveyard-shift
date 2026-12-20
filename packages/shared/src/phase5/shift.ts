import { withReadSignal } from '../phase2/sonar.js';
import { batch, cooldown, exhausted, identify, observation, outcome, type Allowance, type Job, type Observation, type Shift } from './policy.js';
import { activitySink, type Mode } from '../phase6/events.js';
import { ShiftStore, type Instruction } from './store.js';

// A trusted code boundary, never deserialized from a shift or a finding. A deferred
// result certifies no effect was dispatched. An uncertain result must be inspected.
export interface Worker {
  readonly quote: Allowance;
  poll(signal: AbortSignal): Promise<unknown>;
  observeAfterRepair?(job: Readonly<Job>, signal: AbortSignal): Promise<unknown>;
  work(key: string, signal: AbortSignal): Promise<unknown>;
  inspect(key: string, signal: AbortSignal): Promise<unknown>;
}
// A watch has no task or repair callbacks, including on resume.
export interface Observer {
  readonly watchHead: string;
  readonly quote: Allowance;
  observe(poll: number, previous: Observation | undefined, signal: AbortSignal, end: number): Promise<Observation>;
}
type Runner = Worker | Observer;
function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}
function finish(store: ShiftStore, state: Shift, status: Shift['status']) {
  state.status = status;
  store.record(state, status);
}
function defer(store: ShiftStore, state: Shift, error: unknown) {
  const due = cooldown(error, ++state.failures, Date.now(), Math.random());
  if (due === undefined) return finish(store, state, 'blocked');
  if (state.failures >= state.policy.maxFailures) return finish(store, state, 'circuit_open');
  state.due = due;
  store.record(state, 'backoff');
}
async function poll(store: ShiftStore, state: Shift, worker: Runner, signal: AbortSignal) {
  state.polls++;
  // A prior successful read must not certify an interrupted or failed final poll.
  state.polled = false;
  state.due = Date.now() + state.policy.pollMs;
  store.record(state, 'poll');
  if ('watchHead' in worker) {
    const end = state.start + state.policy.runtimeMs;
    const stopped = () => signal.aborted || store.pauseRequested(state.id) || Date.now() >= end;
    try {
      const result = observation.parse(await worker.observe(state.polls, state.lastWatch, signal, end));
      if (result.poll !== state.polls || result.eligible > result.total) throw new Error('wrong observation');
      if (stopped()) return;
      const next = { ...state, lastWatch: result, polled: true, failures: 0, due: Date.now() + state.policy.pollMs };
      store.record(next, 'idle', undefined, undefined,
        { eligible: result.eligible, skipped: result.eligible, observation: result });
      Object.assign(state, next);
    } catch (error) {
      if (!stopped()) defer(store, state, error);
    }
    return;
  }
  let rows;
  try {
    const [job] = state.jobs;
    // A full grant has no admission capacity, including after a restart. Only
    // the bound read-only observer can run; never fall back to ordinary work.
    if (state.jobs.length >= state.policy.maxTasks) {
      if (!job || !worker.observeAfterRepair) throw new Error('missing observation capability');
      rows = batch.parse(await worker.observeAfterRepair({ ...job }, signal));
    } else rows = batch.parse(await worker.poll(signal));
  } catch (error) {
    if (!signal.aborted) defer(store, state, error);
    return;
  }
  if (signal.aborted || Date.now() >= state.start + state.policy.runtimeMs) return;
  const before = state.jobs.length;
  const known = new Set(state.jobs.map(item => item.taskId));
  rows.sort((a, b) => Number(a.severity === 'INFO') - Number(b.severity === 'INFO') || a.key.localeCompare(b.key));
  for (const { key } of rows) {
    if (state.jobs.length === state.policy.maxTasks) break;
    const taskId = identify(key);
    if (known.has(taskId)) continue;
    state.jobs.push({ key, taskId, attempts: 0, state: 'queued' });
    known.add(taskId);
  }
  state.polled = true;
  state.failures = 0;
  state.due = Date.now() + (before === state.jobs.length ? state.policy.pollMs : 0);
  const eligible = new Set(rows.map(item => item.key)).size;
  const skipped = rows.filter(item => !known.has(identify(item.key))).map(item => item.key);
  store.record(state, before === state.jobs.length ? 'idle' : 'queued', undefined, undefined,
    { eligible, skipped: new Set(skipped).size });
}
async function dispatch(store: ShiftStore, state: Shift, job: Job, worker: Worker, signal: AbortSignal) {
  const interrupted = job.state === 'inflight';
  if (!interrupted) {
    if (job.attempts >= state.policy.maxAttempts) return finish(store, state, 'attempt_limit');
    const limit = exhausted(state, 1);
    if (limit) return finish(store, state, limit);
    job.attempts++;
    job.state = 'inflight';
  }
  store.record(state, interrupted ? 'inspect' : 'reserved', job.taskId);
  let result;
  try {
    result = outcome.parse(await (interrupted ? worker.inspect(job.key, signal) : worker.work(job.key, signal)));
    if (result.taskId !== job.taskId) throw new Error('wrong task');
  } catch {
    // A cancellation leaves the reservation intact. Resume by observation only.
    if (signal.aborted) return;
    job.state = 'blocked';
    return finish(store, state, 'blocked');
  }
  if (interrupted && result.state === 'deferred') {
    // Inspection did not establish an outcome. Never convert an uncertain effect to a new dispatch.
    return finish(store, state, 'paused');
  }
  if (result.state === 'deferred') {
    job.state = 'queued';
    if (job.attempts >= state.policy.maxAttempts) return finish(store, state, 'attempt_limit');
    return defer(store, state, 'deferred');
  }
  job.state = result.state;
  if (result.runId) job.runId = result.runId;
  state.failures = 0;
  state.due = Date.now() + (state.jobs.some(item => item.state === 'queued') ? 0 : state.policy.pollMs);
  store.record(state, result.state, job.taskId);
  if (result.state === 'blocked') finish(store, state, 'blocked');
}

async function drain(store: ShiftStore, state: Shift, worker: Runner, signal: AbortSignal, end: number) {
  const { policy } = state;
  while (state.status === 'active') {
    const now = Date.now();
    if (now >= end) return finish(store, state, state.jobs.some(job => job.state === 'inflight') ? 'paused' : 'deadline');
    if (signal.aborted || store.pauseRequested(state.id)) return finish(store, state, 'paused');
    const next = state.jobs.find(item => item.state === 'inflight') ?? state.jobs.find(item => item.state === 'queued');
    if (!next) {
      if (policy.mode === 'once' && state.polled) return finish(store, state, 'drained');
      if (state.jobs.length >= policy.maxTasks && !('work' in worker && worker.observeAfterRepair && policy.maxTasks === 1 &&
          policy.mode !== 'once' && state.jobs[0]?.state === 'publication_required')) {
        return finish(store, state, 'task_limit');
      }
      if (state.polls >= policy.maxPolls) return finish(store, state, 'poll_limit');
    }
    if (state.due > now) await wait(Math.min(state.due, end) - now, signal);
    else if (next && 'work' in worker) await dispatch(store, state, next, worker, signal);
    else await poll(store, state, worker, signal);
  }
}

// Bind any operator capability under the same lease as admission, never from JSON.
export async function runShift(command: Instruction, source: Worker | ((store: ShiftStore) => Runner),
  external?: AbortSignal, mode: Mode = 'simulated') {
  const store = new ShiftStore(typeof source === 'function' ? 300000 : 60000, mode);
  const stop = new AbortController();
  const shutdown = () => stop.abort();
  const signal = external ? AbortSignal.any([external, stop.signal]) : stop.signal;
  let heartbeat: NodeJS.Timeout | undefined;
  let deadline: NodeJS.Timeout | undefined;
  try {
    store.acquire();
    const worker = typeof source === 'function' ? source(store) : source;
    const state = store.open(typeof source === 'function' ? store.restart(command) : command, worker.quote,
      'watchHead' in worker ? worker.watchHead : undefined);
    const end = state.start + state.policy.runtimeMs;
    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
    heartbeat = setInterval(() => {
      try {
        store.heartbeat();
        if (store.pauseRequested(state.id)) shutdown();
      } catch { shutdown(); }
    }, 20000);
    const remaining = end - Date.now();
    // An expired reservation permits one bounded inspection on explicit resume,
    // never a new dispatch, poll, or extension of the original shift.
    const pending = command.action === 'resume' && remaining <= 0 && state.jobs.find(job => job.state === 'inflight');
    deadline = setTimeout(shutdown, pending ? 60000 : Math.max(0, remaining));
    await activitySink.run(entry => store.record(state, 'role', entry.taskId, entry),
      () => withReadSignal(signal, async () => {
        if (pending && 'work' in worker && !signal.aborted && !store.pauseRequested(state.id)) {
          await dispatch(store, state, pending, worker, signal);
        }
        await drain(store, state, worker, signal, end);
      }));
    return state;
  } finally {
    clearInterval(heartbeat);
    clearTimeout(deadline);
    process.off('SIGTERM', shutdown);
    process.off('SIGINT', shutdown);
    store.close();
  }
}
