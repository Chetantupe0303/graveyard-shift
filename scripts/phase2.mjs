import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { runOnce } from '../packages/shared/dist/phase2/flow.js';

const runId = randomUUID();
const root = resolve(import.meta.dirname, '..');
if (process.cwd() !== root) throw new Error('Run from the feature checkout root');
const directory = join(root, 'runs');
mkdirSync(directory, { recursive: true, mode: 0o700 });
if (realpathSync(directory) !== directory) throw new Error('unsafe evidence directory');
let lastStep = 'startup';
function emit(step, data) {
  const line = JSON.stringify({ utc: new Date().toISOString(), runId, step, ...data });
  appendFileSync(join(directory, `${runId}.jsonl`), `${line}\n`, { mode: 0o600 });
  process.stdout.write(`${line}\n`);
  lastStep = step;
}

try {
  await runOnce(process.argv.slice(2), emit, id => {
    // One attempt per task; even a crash requires operator inspection before another attempt.
    writeFileSync(join(directory, `${id}.attempt`), runId, { flag: 'wx', mode: 0o600 });
  });
} catch {
  emit('blocked', { after: lastStep });
  process.exitCode = 1;
}
