import { resolve } from 'node:path';
import process from 'node:process';
import { runMonitor } from '../packages/shared/dist/phase5/monitor.js';
import { runWatch } from '../packages/shared/dist/phase5/watch.js';
import { initialize, instruction } from '../packages/shared/dist/phase5/store.js';
import { snapshot } from '../packages/shared/dist/phase6/journal.js';
import { observations } from '../packages/shared/dist/phase6/observations.js';

// Windows PowerShell 5.1 strips JSON quotes from native argv. Accept a single
// bounded document on stdin only for an explicit watch start; never read a path.
async function watchPayload() {
  if (process.stdin.isTTY) throw new Error('piped schedule required');
  let text = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    text += chunk;
    if (text.length > 4096) throw new Error('oversized schedule');
  }
  return text;
}

if (process.cwd() !== resolve(import.meta.dirname, '..')) throw new Error('Run from feature root');
const [action, arg, ...rest] = process.argv.slice(2);
try {
  const watch = action === 'watch' || action === 'resume-watch';
  if (rest.length !== Number(watch) || arg?.length > 4096) throw new Error('unexpected arguments');
  if (action === 'init' && arg === undefined) {
    initialize();
    process.stdout.write('Shift store initialized\n');
  } else if (action === 'events') {
    const data = snapshot(arg, 'live');
    observations(data);
    for (const event of data.events) process.stdout.write(JSON.stringify(event) + '\n');
  } else {
    const payload = action === 'watch' && arg === '-' ? await watchPayload() : arg;
    const command = instruction.parse(action === 'start' || action === 'watch' ? { ...JSON.parse(payload), action: 'start' } :
      { action: watch ? 'resume' : action, id: arg });
    const result = watch ? await runWatch(command, rest[0]) : await runMonitor(command);
    const evidence = observations(snapshot(result.id, 'live'));
    process.stdout.write(JSON.stringify({ id: result.id, status: result.status, polls: result.polls, evidence,
      tasks: result.jobs.map(({ taskId, state, attempts, runId }) => ({ taskId, state, attempts, runId })) }) + '\n');
    if (!evidence.cleanExit) process.exitCode = 1;
  }
} catch {
  process.stderr.write('Shift unavailable or invalid; inspect the private shift state before retrying.\n');
  process.exitCode = 1;
}
