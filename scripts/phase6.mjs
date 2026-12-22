import { resolve } from 'node:path';
import process from 'node:process';
import { createApi } from '../packages/shared/dist/phase6/api.js';
import { snapshot } from '../packages/shared/dist/phase6/journal.js';
import { markdown, morning } from '../packages/shared/dist/phase6/report.js';

// One small private JSON document on stdin from the operator's secret manager.
// No credential flags, URL tokens, disk configuration or values in error output.
async function credentials() {
  if (process.stdin.isTTY) throw new Error('private input required');
  let text = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    text += chunk;
    if (text.length > 1024) throw new Error('invalid credentials');
  }
  return JSON.parse(text);
}
try {
  if (process.cwd() !== resolve(import.meta.dirname, '..')) throw new Error('wrong root');
  const [command, id, ...extra] = process.argv.slice(2);
  if (extra.length) throw new Error('extra arguments');
  if ((command === 'serve' || command === 'serve-watch') && id === undefined) {
    const source = command === 'serve-watch' ? 'execution' : 'local';
    const api = createApi(await credentials(), 'live', true, source);
    const stop = () => { void api.close(); };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    await api.listen({ host: '127.0.0.1', port: 4316 });
    process.stderr.write('Local NightGuard API listening on loopback port 4316.\n');
  } else if (['json', 'markdown', 'jsonl'].includes(command) && id) {
    const data = snapshot(id);
    if (command === 'jsonl') {
      for (const event of data.events) process.stdout.write(JSON.stringify(event) + '\n');
    } else {
      const report = morning(data);
      process.stdout.write(command === 'json' ? JSON.stringify(report) + '\n' : markdown(report));
    }
  } else throw new Error('unknown command');
} catch {
  process.stderr.write('NightGuard API or evidence unavailable. Check arguments and private local storage.\n');
  process.exitCode = 1;
}
