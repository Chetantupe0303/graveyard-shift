import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import { source, target, type Finding } from './sonar.js';
import { propose, review, type Event, type RepairGuard } from './worker.js';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export function identity(finding: Finding) {
  const taskId = hash(`${target.project}:${target.base}:${finding.key}`);
  return { taskId, branch: `nightguard/${taskId}`, cwd: resolve('worktrees', taskId) };
}

export function run(cwd: string, file: string, args: string[], timeout = 15000) {
  const env: NodeJS.ProcessEnv = { CI: 'true', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_NO_REPLACE_OBJECTS: '1' };
  for (const key of ['PATH', 'APPDATA', 'LOCALAPPDATA', 'SystemRoot', 'USERPROFILE', 'TEMP', 'TMP', 'ComSpec', 'PATHEXT']) {
    env[key] = process.env[key];
  }
  env['PATH'] = `${join(env['APPDATA'] ?? '', 'npm')}${delimiter}${env['PATH'] ?? ''}`;
  return execFileSync(file, args, { cwd, env, encoding: 'utf8', timeout, maxBuffer: 1_000_000,
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], killSignal: 'SIGKILL' });
}

export function git(cwd: string, ...args: string[]) {
  return run(cwd, 'git', args).trimEnd();
}

// Coordinator code may be the reviewed product commit. The repair always starts
// at the independently pinned main revision, never at the coordinator's HEAD.
function checkCoordinator() {
  const root = resolve('.');
  const head = git('.', 'rev-parse', 'HEAD');
  const remote = `https://github.com/${target.owner}/${target.repo}.git`;
  if (resolve(git('.', 'rev-parse', '--show-toplevel')) !== root || realpathSync(root) !== root ||
      git('.', 'branch', '--show-current') !== 'feature/phase-2' ||
      git('.', 'remote', 'get-url', '--all', 'origin') !== remote ||
      git('.', 'rev-parse', '--verify', 'refs/heads/main') !== target.base ||
      git('.', 'status', '--porcelain=v1', '--untracked-files=all') !== '') throw new Error('unexpected checkout');
  if (head === target.base) return;
  if (git('.', 'rev-list', '--parents', '-1', head) !== `${head} ${target.base}` ||
      git('.', 'diff', '--name-only', target.base, head, '--', source) !== '') throw new Error('unexpected product checkout');
}

export function prepare(finding: Finding, reserve?: () => void) {
  const { branch, cwd } = identity(finding);
  checkCoordinator();
  const parent = dirname(cwd);
  mkdirSync(parent, { recursive: true });
  if (realpathSync(parent) !== parent) throw new Error('unsafe worktree root');
  reserve?.();
  git('.', 'worktree', 'add', '-b', branch, cwd, target.base);
}

function inspect(finding: Finding, head: string, dirty: boolean) {
  const { branch, cwd } = identity(finding);
  const file = join(cwd, source);
  const common = ['rev-parse', '--path-format=absolute', '--git-common-dir'];
  if (realpathSync(file) !== file || lstatSync(file).nlink !== 1 ||
    git(cwd, ...common) !== git('.', ...common) || git(cwd, 'branch', '--show-current') !== branch ||
    git(cwd, 'rev-parse', 'HEAD') !== head) throw new Error('wrong repair worktree');
  const changes = git(cwd, 'status', '--porcelain=v1', '--untracked-files=all');
  if (changes !== (dirty ? ` M ${source}` : '')) throw new Error('unexpected local changes');
  const original = run(cwd, 'git', ['show', `${target.base}:${source}`]);
  const content = readFileSync(file, 'utf8');
  if (dirty || head !== target.base) {
    const replacement = z.string().parse(content.split('\n')[finding.line - 1]);
    const range = dirty ? [target.base, '--'] : [target.base, head, '--'];
    if (review(original, finding.line, replacement) !== content ||
      git(cwd, 'diff', '--name-status', ...range) !== `M\t${source}` ||
      git(cwd, 'diff', '--summary', ...range) !== '') throw new Error('unexpected diff');
    if (!dirty && run(cwd, 'git', ['show', `${head}:${source}`]) !== content) throw new Error('commit drift');
    git(cwd, 'diff', '--check', ...range);
  } else if (content !== original) throw new Error('source drift');
  return { content, file };
}

function check(cwd: string, guard?: RepairGuard) {
  const pnpm = join(z.string().min(1).parse(process.env['APPDATA']), 'npm', 'node_modules', 'pnpm', 'bin', 'pnpm.cjs');
  if (run(cwd, process.execPath, [pnpm, '--version']).trim() !== '9.15.9') throw new Error('wrong pnpm');
  guard?.check(300000);
  run(cwd, process.execPath, [pnpm, 'check'], 300000);
}

export async function repair(finding: Finding, emit: Event, guard?: RepairGuard) {
  const { cwd } = identity(finding);
  const { content, file } = inspect(finding, target.base, false);
  const replacement = await propose(cwd, content, finding, emit, guard);
  const updated = review(content, finding.line, replacement);
  inspect(finding, target.base, false);
  guard?.check(315000);
  writeFileSync(file, updated);
  inspect(finding, target.base, true);
  check(cwd, guard);
  const result = inspect(finding, target.base, true);
  if (result.content !== updated) throw new Error('changed during checks');
  guard?.check(0);
  const digest = hash(updated);
  writeFileSync(join('runs', `${identity(finding).taskId}.sha256`), digest, { mode: 0o600, flag: 'wx' });
  emit('local_checks_passed', { digest, path: source, line: finding.line });
}

export function reviewWorktree(finding: Finding) {
  const digest = hash(inspect(finding, target.base, true).content);
  if (readFileSync(join('runs', `${identity(finding).taskId}.sha256`), 'utf8') !== digest) {
    throw new Error('receipt mismatch');
  }
  return digest;
}

export function verifyCommit(finding: Finding, sha: string) {
  const { cwd } = identity(finding);
  if (git(cwd, 'rev-list', '--parents', '-1', sha) !== `${sha} ${target.base}`) throw new Error('wrong parent');
  const digest = readFileSync(join('runs', `${identity(finding).taskId}.sha256`), 'utf8');
  if (hash(inspect(finding, sha, false).content) !== digest) throw new Error('not the reviewed repair');
  check(cwd);
  if (hash(inspect(finding, sha, false).content) !== digest) throw new Error('changed during checks');
  return digest;
}
