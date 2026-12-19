// Disposable pull-the-plug harness. Real local Git commits/worktree, native SQLite and Omega;
// no hosted provider, Git remote or GitHub API. The local ref and exclusive file model remote effects.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';

// Resolve only the workspace's TS source imports. A clean checkout need not already have dist/.
const root = new URL('../../packages/shared/src/', import.meta.url).href;
registerHooks({ resolve(name, context, next) {
  if (context.parentURL?.startsWith(root) && name.startsWith('.') && name.endsWith('.js')) {
    return next(name.slice(0, -3) + '.ts', context);
  }
  return next(name, context);
} });
const { recover } = await import('../../packages/shared/src/phase4/recovery.ts');
const { reconcileSnapshot } = await import('../../packages/shared/src/phase4/reconcile.ts');
const dir = process.cwd();
assert.equal(dirname(dir), resolve(tmpdir()));
assert.match(basename(dir), /^nightguard-kill-[a-zA-Z0-9]{6}$/);
const repo = join(dir, 'fixture');
const work = join(dir, 'repair');
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid',
  '-c', 'commit.gpgsign=false', '-c', `core.hooksPath=${join(dir, 'no-hooks')}`, ...args], {
  cwd, timeout: 10000, encoding: 'utf8', stdio: 'pipe', env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(dir, 'no-config'), GIT_TERMINAL_PROMPT: '0' },
}).trim();
const sha = value => createHash('sha256').update(value).digest('hex');
const base = 'export const count = 0;\n';
const fixed = 'export const count = 1;\n';
const log = value => appendFileSync('effects.log', `${value}\n`);
function interrupt(step) {
  if (process.argv[2] !== step) return;
  log(`kill:${step}`);
  process.kill(process.pid, 'SIGKILL');
  throw new Error('kill was not delivered');
}
const ref = 'refs/heads/published';
const io = {
  authorize: () => true,
  async inspect(task) {
    const exists = existsSync(work);
    const original = exists ? git(repo, 'rev-parse', 'main') : null;
    const local = exists ? git(work, 'rev-parse', 'HEAD') : null;
    const content = exists ? readFileSync(join(work, 'sample.ts'), 'utf8').replaceAll('\r\n', '\n') : '';
    const published = exists ? git(repo, 'branch', '--list', 'published', '--format=%(objectname)') : '';
    const head = local === original && exists ? task.parent : local;
    const parent = local !== original ? git(work, 'rev-parse', 'HEAD^') : null;
    if (exists) {
      assert.equal(git(work, 'branch', '--show-current'), task.local);
      assert.equal(git(work, 'status', '--porcelain'), content === fixed && local === original ? 'M sample.ts' : '');
    }
    return reconcileSnapshot(task, {
      repository: task.repository, base: task.base, local: task.local, branch: task.branch,
      worktree: !exists ? 'absent' : content === fixed ? 'reviewed' : content === base ? 'clean' : 'dirty',
      digest: content === fixed ? sha(content) : null, head, parents: parent === original && parent ? [task.parent] : [],
      verification: existsSync('verified.json') ? JSON.parse(readFileSync('verified.json', 'utf8')) : undefined,
      remote: published ? [published] : [], pulls: existsSync('draft.json') ? [JSON.parse(readFileSync('draft.json', 'utf8'))] : [],
      quiescent: true, // after a synchronous effect or confirmed exit of the sole fixture process
    });
  },
  async apply({step, task, key, assertOwnership}) {
    assertOwnership();
    log(`begin:${step}:${key}`);
    if (step === 'repair') {
      if (!existsSync(work)) {
        git(dir, 'init', '--initial-branch=main', repo);
        writeFileSync(join(repo, 'sample.ts'), base);
        git(repo, 'add', 'sample.ts');
        git(repo, 'commit', '-m', 'Fixture base');
        git(repo, 'worktree', 'add', '-b', task.local, work, 'HEAD');
        log('created:worktree');
      }
      interrupt(step);
      writeFileSync(join(work, 'sample.ts'), fixed);
    }
    if (step === 'commit') {
      git(work, 'add', 'sample.ts');
      git(work, 'commit', '-m', 'Fixture candidate');
    }
    if (step === 'verify') {
      assert.equal(git(work, 'rev-parse', 'HEAD'), task.done.commit);
      assert.equal(git(work, 'diff', '--name-only', 'main', 'HEAD'), 'sample.ts');
      interrupt(step);
      writeFileSync('verified.json', JSON.stringify({ sha: task.done.commit, analysis: 'fixture-only',
        checks: 'passed', gate: 'OK', resolution: 'FIXED' }), { flag: 'wx' });
    }
    if (step === 'push') git(repo, 'update-ref', ref, task.done.commit, '0'.repeat(40));
    if (step === 'draft') writeFileSync('draft.json', JSON.stringify({ number: 1, sha: task.done.commit,
      draft: true, open: true, base: task.base, branch: task.branch, repository: task.repository }), { flag: 'wx' });
    log(`effect:${step}`);
    if (!['repair', 'verify'].includes(step)) interrupt(step);
  },
};
const [result] = await recover(dir, io, { ttl: 3000 });
process.stdout.write(JSON.stringify(result));
