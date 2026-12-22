import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, type WriteFileOptions } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { prepareDemo } from '../../packages/shared/src/phase2/demo-local.js';
import { recoveryBranch } from '../../packages/shared/src/phase2/demo.js';
import { demo, GitHubQuotaError } from '../../packages/shared/src/phase2/sonar.js';
import { liveCommand, liveEffects, reviewPublication, withReviewLease } from '../../packages/shared/src/phase4/live.js';
import { recover, type Operation } from '../../packages/shared/src/phase4/recovery.js';
import { checkPrefix, initial, Ledger, Stop, type State } from '../../packages/shared/src/phase4/state.js';

// Only the provider boundaries are doubles. Exercise the actual ledger, workflow and live policy.
const mock = vi.hoisted(() => ({ files: new Map<string, string>(), work: false, head: '', remote: '',
  git: vi.fn(), run: vi.fn(), detail: vi.fn(), draft: vi.fn(), scout: vi.fn(), worker: vi.fn(), verify: vi.fn(), emit: vi.fn() }));
vi.mock(import('node:fs'), async original => {
  const fs = await original();
  const virtual = (path: string) => /(?:^|[\\/])(?:worktrees|runs)[\\/]/.test(path);
  return { ...fs,
    existsSync: path => virtual(String(path)) ? String(path).startsWith(resolve('worktrees')) ? mock.work : mock.files.has(String(path))
      : fs.existsSync(path),
    realpathSync: Object.assign((path: string) => resolve(path), { native: fs.realpathSync.native }) as typeof fs.realpathSync,
    lstatSync: vi.fn(path => virtual(String(path)) ? { isFile: (): boolean => true, nlink: 1, size: 64 } : fs.lstatSync(String(path))) as unknown as typeof fs.lstatSync,
    readFileSync: vi.fn(path => mock.files.get(String(path))) as unknown as typeof fs.readFileSync,
    writeFileSync: vi.fn((path, data, options?: WriteFileOptions) => {
      if (!virtual(String(path))) return fs.writeFileSync(String(path), String(data), options);
      if (mock.files.has(String(path))) throw new Error('duplicate');
      mock.files.set(String(path), String(data));
    }),
  };
});
vi.mock(import('../../packages/shared/src/phase2/local.js'), async original => ({ ...await original(), git: mock.git, run: mock.run }));
vi.mock(import('../../packages/shared/src/phase2/github.js'), async original => ({ ...await original(), current: mock.detail, recoveryDraft: mock.draft }));
vi.mock(import('../../packages/shared/src/phase2/demo.js'), async original => ({ ...await original(), recoverySeed: mock.scout }));
vi.mock(import('../../packages/shared/src/phase2/worker.js'), async original => ({ ...await original(), tirion: mock.worker }));
vi.mock(import('../../packages/shared/src/phase2/demo-local.js'), async original => {
  const real = await original();
  return { ...real, prepareDemo: vi.fn(),
    repairDemo: (seed, emit, guard) => {
      guard(real.location(seed).id);
      mock.files.set(real.location(seed).receipt, '1'.repeat(64));
      emit('local_checks_passed', {});
      return Promise.resolve();
    }, reviewDemoWorktree: () => '1'.repeat(64), applyInitializer: () => '2'.repeat(64),
    reviewCombined: () => '2'.repeat(64), reviewDemoCommit: () => '2'.repeat(64), verifyDemoCommit: mock.verify };
});
const input = { route: 'demo', pr: 7, sha: 'a'.repeat(40), issue: 'fixture' } as const;
const sha = 'b'.repeat(40);
const reviewed = '2'.repeat(64);
const signal = new AbortController().signal;
let dir: string;
let task: State;
const interrupt = vi.fn<(point: 'repair' | 'push') => never>(() => { throw new Stop('shutdown'); });
const effects = (mode: 'repair' | 'publish' | 'reconcile') => liveEffects(task.runId, task.taskId,
  mode === 'publish' ? { mode, reviewed } : { mode }, mock.emit, interrupt);
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ng-live-'));
  const ledger = new Ledger(dir, true);
  ledger.acquire();
  task = ledger.enqueue(input, randomUUID(), true);
  ledger.close();
  vi.mocked(prepareDemo).mockImplementation((_seed, reserve) => { reserve?.(); mock.work = true; });
  mock.work = false;
  mock.head = mock.remote = input.sha;
  mock.files.clear();
  mock.draft.mockImplementation(() => Promise.resolve(mock.remote));
  mock.scout.mockResolvedValue(input.issue);
  mock.verify.mockReturnValue(reviewed);
  mock.worker.mockResolvedValueOnce('LOW').mockResolvedValue(JSON.stringify({ replacement: 'checked by broker' }));
  mock.git.mockImplementation((_cwd: string, command: string, ...args: string[]) => {
    if (command === 'config') return 'core.repositoryformatversion';
    if (command === 'rev-parse' && args.includes('--git-path')) return join(dir, 'hooks', 'pre-push');
    if (command === 'cat-file') return `tree ${sha}\nparent ${input.sha}\n\nmessage`;
    if (args.includes('hook')) return 'command\tnightguard';
    if (command === '-c') command = args.includes('push') ? 'push' : args[1]!;
    if (command === 'ls-remote') return `${demo.base}\trefs/heads/main\n${mock.remote}\trefs/heads/${recoveryBranch}\n${mock.remote}\trefs/pull/7/head`;
    if (command === 'commit') mock.head = sha;
    if (command === 'push') mock.remote = sha;
    return mock.head;
  });
});
afterEach(() => { vi.resetAllMocks(); rmSync(dir, { recursive: true, force: true }); });

it('binds each CLI mode to its exact argument and approval shape', () => {
  expect(liveCommand.parse(['repair', '7', input.sha])).toEqual(['repair', 7, input.sha]);
  const args = ['publish', task.taskId, task.runId, reviewed];
  expect(liveCommand.parse(args)).toEqual(args);
  expect(() => liveCommand.parse(args.slice(0, 3))).toThrow();
  expect(() => liveCommand.parse(['repair', '../7', input.sha])).toThrow();
  expect(() => liveCommand.parse(['reconcile', ...args.slice(1)])).toThrow();
});

it('does not spend the live marker or call a worker on failed local seed validation', async () => {
  vi.mocked(prepareDemo).mockImplementationOnce(() => { throw new Error('invalid seed'); });
  const [result] = await recover(dir, effects('repair'));
  expect(result).toMatchObject({ status: 'blocked', pending: 'repair' });
  expect(mock.files.size).toBe(0);
  expect(mock.worker).not.toHaveBeenCalled();
});

it('adopts both live-mode effects without redispatch or claiming hosted verification', async () => {
  expect((await recover(dir, effects('repair')))[0]).toMatchObject({ status: 'retry', pending: 'repair' });
  expect(await effects('publish').inspect({ ...task, pending: 'repair' }, signal)).toEqual({
    done: { repair: reviewed }, pending: 'clear',
  });
  expect((await recover(dir, effects('publish')))[0]).toMatchObject({ status: 'retry', pending: 'push', error: 'shutdown' });
  const [result] = await recover(dir, effects('reconcile'));
  expect(result).toMatchObject({ status: 'draft_reconciled', runId: task.runId, taskId: task.taskId,
    attempts: { repair: 1, commit: 1, verify: 1, push: 1, draft: 0 }, done: { repair: reviewed, commit: sha,
      verify: { kind: 'local-only', sha }, push: sha, draft: { number: input.pr, sha } } });
  expect(await recover(dir, effects('reconcile'))).toEqual([result]);
  expect(mock.worker).toHaveBeenCalledTimes(2);
  expect(mock.verify).toHaveBeenCalledOnce();
  expect(mock.run).toHaveBeenCalledTimes(2);
  expect(mock.git.mock.calls.filter(args => args.includes('push'))).toEqual([
    [expect.any(String), '-c', 'http.followRedirects=false', '-c', 'hook.nightguard.event=pre-push',
      '-c', expect.stringMatching(/^hook\.nightguard\.command=check_seed/),
      '-c', `nightguard.expected=${sha} refs/heads/${recoveryBranch} ${input.sha}`,
      'push', '--no-follow-tags', '--recurse-submodules=no', 'https://github.com/Chetantupe0303/nightguard-demo.git',
      `${sha}:refs/heads/${recoveryBranch}`],
  ]);
  expect(interrupt.mock.calls).toEqual([['repair'], ['push']]);
});

it('requires the exact seed even if the branch was deleted or rewound after inspection', async () => {
  await recover(dir, effects('repair'));
  await recover(dir, effects('publish'));
  const push = mock.git.mock.calls.find(args => args.includes('push')) as string[];
  const ref = `refs/heads/${recoveryBranch}`;
  expect(push.slice(-2)).toEqual(['https://github.com/Chetantupe0303/nightguard-demo.git', `${sha}:${ref}`]);
  // Replay the actual policy options against a disposable bare repository. The
  // only permitted transport is local file access; never use the captured URL.
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', ...args], {
    cwd: dir, encoding: 'utf8', input: '', timeout: 10000, stdio: 'pipe', env: {
      PATH: process.env['PATH'], SystemRoot: process.env['SystemRoot'], GIT_ALLOW_PROTOCOL: 'file', LC_ALL: 'C',
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(dir, 'no-config'), GIT_TERMINAL_PROMPT: '0',
    },
  }).trim();
  git('init', '--bare', '.');
  const tree = git('mktree');
  const base = git('commit-tree', tree, '-m', 'base');
  const seed = git('commit-tree', tree, '-p', base, '-m', 'seed');
  const child = git('commit-tree', tree, '-p', seed, '-m', 'child');
  const options = push.slice(1, -2).map(arg => arg.replace(input.sha, seed).replace(sha, child));
  expect(options.some(arg => arg.includes('--force'))).toBe(false);
  expect(git(...options.slice(0, -3), 'hook', 'list', '--show-scope', 'pre-push')).toBe('command\tnightguard');
  const publish = () => git(...options, '.', `${child}:${ref}`);
  expect(publish).toThrow(/unexpected remote seed or update/);
  expect(git('for-each-ref', ref)).toBe('');
  git('update-ref', ref, base);
  expect(publish).toThrow(/unexpected remote seed or update/);
  expect(git('rev-parse', ref)).toBe(base);
  git('update-ref', ref, seed, base);
  const other = git('commit-tree', tree, '-p', seed, '-m', 'other');
  expect(() => git(...options, '.', `${other}:${ref}`)).toThrow(/unexpected remote seed or update/);
  expect(() => git(...options, '.', `${child}:${ref}`, `${child}:refs/heads/extra`)).toThrow(/unexpected remote seed or update/);
  expect(git('rev-parse', ref)).toBe(seed);
  publish();
  expect(git('rev-parse', ref)).toBe(child);
}, 30000);

it('rejects a wrong run or task under lease without poisoning an interrupted repair', async () => {
  const [before] = await recover(dir, effects('repair'));
  expect(before).toMatchObject({ status: 'retry', pending: 'repair' });
  const reads = mock.draft.mock.calls.length;
  for (const [run, id] of [[randomUUID(), task.taskId], [task.runId, '0'.repeat(64)]] as const) {
    const wrong = liveEffects(run, id, { mode: 'publish', reviewed }, mock.emit, interrupt);
    await expect(recover(dir, wrong)).rejects.toThrow('conflict');
  }
  expect(mock.draft).toHaveBeenCalledTimes(reads);
  const ledger = new Ledger(dir);
  try {
    ledger.acquire();
    expect(ledger.list()).toEqual([before]);
  } finally { ledger.close(); }
  expect((await recover(dir, effects('publish')))[0]).toMatchObject({ status: 'retry', pending: 'push' });
  expect((await recover(dir, effects('reconcile')))[0]).toMatchObject({ status: 'draft_reconciled', attempts: { repair: 1, push: 1 } });
});

it('refuses unbound operations, ambiguous retries, and missing, duplicate or changed refs', async () => {
  const io = effects('reconcile');
  await expect(io.inspect({ ...task, runId: randomUUID() }, signal)).rejects.toThrow('conflict');
  await expect(io.inspect({ ...task, pending: 'repair' }, signal)).rejects.toThrow('ambiguous');
  mock.git.mockReturnValueOnce('core.bare').mockReturnValueOnce(join(dir, 'hooks', 'pre-push')).mockReturnValueOnce('');
  await expect(io.inspect(task, signal)).rejects.toThrow('conflict');
  mock.draft.mockResolvedValueOnce(sha);
  await expect(io.inspect(task, signal)).rejects.toThrow('conflict');
  mock.draft.mockRejectedValueOnce(new GitHubQuotaError(null)).mockRejectedValueOnce(new Error('private'));
  await expect(io.inspect(task, signal)).rejects.toThrow('quota');
  await expect(io.inspect(task, signal)).rejects.toThrow('network');
  const op: Operation = { task, signal, step: 'repair', fence: 1, key: 'test', assertOwnership: vi.fn() };
  await expect(io.apply(op)).rejects.toThrow('approval');
  task.attempts.repair++;
  expect(effects('repair').authorize(op)).toBe(false);
  expect(mock.worker).not.toHaveBeenCalled();
});

it.each(['url.other.pushInsteadOf', 'url.other.insteadOf', 'remote.origin.pushurl', 'push.followTags',
  'core.hooksPath', 'hook.other.event', 'nightguard.expected', 'http.extraHeader', 'remote.origin.mirror'])('rejects ambient transport override %s before Git reads', async key => {
  mock.git.mockReturnValueOnce(`core.bare\n${key}`);
  await expect(effects('reconcile').inspect(task, signal)).rejects.toThrow('conflict');
  expect(mock.git.mock.calls.some(args => args.includes('ls-remote'))).toBe(false);
});

it.each(['push.followtags', 'wrong parent', 'merge', 'guard absent'])('rejects %s at the worktree immediately before publishing', async drift => {
  await recover(dir, effects('repair'));
  const git = mock.git.getMockImplementation()!;
  mock.git.mockImplementation((...args: string[]) => {
    if (args[0] !== '.' && args[1] === 'config' && drift === 'push.followtags') return drift;
    if (args.includes('hook') && drift === 'guard absent') return '';
    if (args[1] === 'cat-file') return drift === 'merge' ? `parent ${input.sha}\nparent ${sha}` : `parent ${sha}`;
    return git(...args) as string;
  });
  const [blocked] = await recover(dir, effects('publish'));
  expect(blocked).toMatchObject({ status: 'blocked', pending: 'push', error: 'conflict' });
  expect(mock.git.mock.calls.some(args => args.includes('push'))).toBe(false);
});

it('never treats a local-only receipt as a quality gate or transfers it across runs', () => {
  const verify = { kind: 'local-only', runId: task.runId, taskId: task.taskId, digest: reviewed, sha, checks: 'passed' } as const;
  const done = { repair: reviewed, commit: sha, verify };
  expect(checkPrefix(done, task)).toBe(3);
  expect(() => checkPrefix(done, initial(input, task.runId))).toThrow('conflict');
  expect(() => initial({ route: 'foundation', issue: 'fixture' }, task.runId, true)).toThrow('invalid');
  for (const change of [{ digest: '3'.repeat(64) }, { runId: randomUUID() }, { taskId: '4'.repeat(64) }]) {
    expect(() => checkPrefix({ ...done, verify: { ...verify, ...change } }, task)).toThrow('conflict');
  }
  expect(() => checkPrefix({ ...done, verify: { sha, analysis: 'unbound', checks: 'passed', gate: 'OK',
    resolution: 'FIXED' } }, task)).toThrow('conflict');
});

it('adopts a remote write after lost acknowledgement without retrying the push', async () => {
  await recover(dir, effects('repair'));
  const git = mock.git.getMockImplementation()!;
  mock.git.mockImplementation((...args: string[]) => {
    const output: unknown = git(...args);
    if (args.includes('push')) throw new Error('lost response');
    return output;
  });
  expect((await recover(dir, effects('publish')))[0]).toMatchObject({ status: 'retry', pending: 'push', error: 'network' });
  expect((await recover(dir, effects('reconcile')))[0]).toMatchObject({ status: 'draft_reconciled', attempts: { push: 1 } });
  expect(mock.git.mock.calls.filter(args => args.includes('push'))).toHaveLength(1);
});

it('keeps the review lease across slow reads and rejects results after fence loss', async () => {
  vi.useFakeTimers();
  try {
    await expect(withReviewLease(dir, async () => {
      await vi.advanceTimersByTimeAsync(85000);
      return 'read';
    })).resolves.toBe('read');
    await expect(withReviewLease(dir, async ledger => {
      ledger.db.exec('UPDATE lease SET fence=fence+1');
      await vi.advanceTimersByTimeAsync(20000);
      return 'stale';
    })).rejects.toThrow('unavailable');
    expect(vi.getTimerCount()).toBe(0);
  } finally { vi.useRealTimers(); }
});

it('requires explicit review and full agreement after a conflicting draft read; never reissues the push', async () => {
  await recover(dir, effects('repair'));
  await recover(dir, effects('publish'));
  mock.draft.mockResolvedValueOnce(input.sha);
  const [blocked] = await recover(dir, effects('reconcile'));
  expect(blocked).toMatchObject({ status: 'blocked', pending: 'push', error: 'conflict' });
  const review = (candidate = sha) => reviewPublication(dir, task.taskId, task.runId, candidate);
  await expect(review(input.sha)).rejects.toThrow('conflict');
  mock.detail.mockRejectedValueOnce(new Error('stale detail'));
  await expect(review()).rejects.toThrow('stale detail');
  mock.draft.mockResolvedValueOnce(input.sha);
  await expect(review()).rejects.toThrow('conflict');
  mock.detail.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('changed again'));
  await expect(review()).rejects.toThrow('changed again');
  expect(await recover(dir, effects('reconcile'))).toEqual([blocked]);
  await review();
  await expect(review()).rejects.toThrow('conflict');
  expect((await recover(dir, effects('reconcile')))[0]).toMatchObject({ status: 'draft_reconciled', attempts: { push: 1 } });
  expect(mock.git.mock.calls.filter(args => args.includes('push'))).toHaveLength(1);
  const ledger = new Ledger(dir);
  try {
    expect(ledger.db.prepare("SELECT detail FROM audit WHERE event='publication_review'").all()).toEqual([{ detail: sha }]);
  } finally { ledger.close(); }
});

it.each(['checks', 'finding'] as const)('blocks changed %s before any publication', async failure => {
  await recover(dir, effects('repair'));
  if (failure === 'checks') mock.run.mockImplementationOnce(() => { throw new Error('lint'); });
  else mock.scout.mockResolvedValueOnce('different');
  const [result] = await recover(dir, effects('publish'));
  expect(result).toMatchObject({ status: 'blocked', pending: failure === 'checks' ? 'verify' : 'push',
    error: failure === 'checks' ? 'unavailable' : 'conflict' });
  expect(mock.remote).toBe(input.sha);
  expect(mock.git.mock.calls.some(args => args.includes('push'))).toBe(false);
});
