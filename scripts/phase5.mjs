import { resolve } from 'node:path';
import process from 'node:process';
import { runMonitor } from '../packages/shared/dist/phase5/monitor.js';
import { initialize, instruction, ShiftStore } from '../packages/shared/dist/phase5/store.js';

if (process.cwd() !== resolve(import.meta.dirname, '..')) throw new Error('Run from feature root');
const [action, arg, ...rest] = process.argv.slice(2);
try {
  if (rest.length || arg?.length > 4096) throw new Error('unexpected arguments');
  if (action === 'init' && arg === undefined) {
    initialize();
    process.stdout.write('Shift store initialized\n');
  } else if (action === 'events') {
    const store = new ShiftStore();
    try {
      for (const event of store.events(arg)) process.stdout.write(JSON.stringify(event) + '\n');
    } finally { store.close(); }
  } else {
    const command = instruction.parse(action === 'start' ? { ...JSON.parse(arg), action } : { action, id: arg });
    const result = await runMonitor(command);
    process.stdout.write(JSON.stringify({ id: result.id, status: result.status, polls: result.polls,
      tasks: result.jobs.map(({ taskId, state, attempts, runId }) => ({ taskId, state, attempts, runId })) }) + '\n');
    if (!['drained', 'deadline', 'poll_limit', 'task_limit'].includes(result.status)) process.exitCode = 1;
  }
} catch {
  process.stderr.write('Shift unavailable or invalid; inspect the private shift state before retrying.\n');
  process.exitCode = 1;
}
