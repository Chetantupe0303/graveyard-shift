import type * as fs from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { identity, prepare, repair, reviewWorktree, verifyCommit } from '../../packages/shared/src/phase2/local.js';
import { source, target, type Finding } from '../../packages/shared/src/phase2/sonar.js';

const mock = vi.hoisted(() => ({ run: vi.fn(), real: vi.fn(), read: vi.fn(), write: vi.fn(), propose: vi.fn() }));
vi.mock(import('node:child_process'), async original => ({ ...await original(), execFileSync: mock.run }));
vi.mock('node:fs', async original => ({ ...await original<typeof fs>(), realpathSync: mock.real, mkdirSync: vi.fn(),
  lstatSync: () => ({ nlink: 1 }), readFileSync: mock.read, writeFileSync: mock.write }));
vi.mock(import('../../packages/shared/src/phase2/worker.js'), async original => ({
  ...await original(), propose: mock.propose,
}));
const finding: Finding = { path: source, key: 'key', line: 1, rule: 'typescript:S1854' };
const { branch, cwd } = identity(finding);
const original = 'let count = 0;\ncount = items.length;\n';
const updated = 'const count = items.length;\n';
const sha = 'a'.repeat(40);
const product = 'ea22d7374cefd28efbe042efa959e485b0614139';
const reviewed = '5e28266d73a7b539377b6b2bfdb8c3c26f2c914f';
const coordinator = '462bbba4688f98248d052d001b6fc65be08e9f61';
const continuity = 'df30cc2172fee5d2718ffb5c6836efa6e18f141c';
const readGuard = '8d459240b28cc9282e47bd812b2f3ffd0f60fe4b';
const watch = 'a787e77f241ccf794ceda676b1e65ffd095445c2';
const parents = new Map([[product, target.base], [reviewed, product], [coordinator, reviewed],
  [continuity, coordinator], [readGuard, continuity], [watch, readGuard], [sha, watch]]);
const emit = vi.fn();
let repo: { content: string; status: string; head: string; diff: string; parent: string; version: string; summary: string };
beforeEach(() => {
  vi.stubEnv('APPDATA', 'sandbox');
  repo = { content: original, status: '', head: target.base, diff: `M\t${source}`, parent: target.base,
    version: '9.15.9', summary: '' };
  mock.real.mockImplementation((file: string) => file);
  let digest = '';
  mock.read.mockImplementation((file: string) => file.endsWith('.sha256') ? digest : repo.content);
  mock.write.mockImplementation((file: string, text: string) => {
    if (file.endsWith('.sha256')) {
      digest = text;
      return;
    }
    repo.content = text;
    repo.status = ` M ${source}`;
  });
  mock.propose.mockResolvedValue(updated.trim());
  mock.run.mockImplementation((file: string, args: string[], options: { cwd: string }) => {
    if (file !== 'git') return args[1] === '--version' ? repo.version : 'passed';
    switch (args[0] ?? '') {
      case 'branch': return options.cwd === '.' ? 'feature/phase-2' : branch;
      case 'show': return args[1] === `${sha}:${source}` ? updated : original;
      case 'status': return repo.status;
      case 'remote': return `https://github.com/${target.owner}/${target.repo}.git`;
      case 'rev-parse':
        if (args[1] === '--show-toplevel') return process.cwd();
        if (args[1] === '--verify') return args[2] === 'refs/remotes/origin/feature/phase-2' ? sha : target.base;
        return args[1] === 'HEAD' ? repo.head : 'common';
      case 'cat-file': return `tree ${sha}\nparent ${parents.get(args[2]!)}\n\nmessage`;
      case 'rev-list': return `${sha} ${repo.parent}`;
      case 'diff': return args[1] === '--name-status' ? repo.diff : repo.summary;
      case 'worktree': return '';
      default: throw new Error('unapproved command');
    }
  });
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

it('creates only the dedicated worktree and verifies the exact diff before and after checks', async () => {
  prepare(finding);
  expect(mock.run).toHaveBeenCalledWith('git', ['worktree', 'add', '-b', branch, cwd, target.base], expect.anything());
  await repair(finding, emit);
  expect(repo.content).toBe(updated);
  expect(emit).toHaveBeenCalledWith('local_checks_passed', expect.objectContaining({ path: source }));
  expect(reviewWorktree(finding)).toMatch(/^[a-f0-9]{64}$/);
  mock.write('runs/other.sha256', 'wrong');
  expect(() => reviewWorktree(finding)).toThrow('receipt');
  const result = emit.mock.calls[0]?.[1] as { digest: string };
  mock.write('runs/other.sha256', result.digest);
  repo.head = sha;
  repo.status = '';
  expect(verifyCommit(finding, sha)).toMatch(/^[a-f0-9]{64}$/);
});

it.each([product, reviewed])('accepts pinned product %s but prepares only at the pinned repair base', head => {
  repo.head = head;
  const reserve = vi.fn();
  prepare(finding, reserve);
  expect(reserve).toHaveBeenCalledOnce();
  expect(mock.run).toHaveBeenLastCalledWith('git', ['worktree', 'add', '-b', branch, cwd, target.base], expect.anything());
  expect(reserve.mock.invocationCallOrder[0]).toBeLessThan(mock.run.mock.invocationCallOrder.at(-1)!);
});

it('accepts only the named and tracked direct successor of the pinned chain', () => {
  repo.head = sha;
  const reserve = vi.fn();
  expect(() => prepare(finding, reserve)).toThrow('checkout');
  expect(() => prepare(finding, reserve, reviewed)).toThrow('checkout');
  expect(() => prepare(finding, reserve, continuity)).toThrow('checkout');
  repo.head = 'c'.repeat(40);
  expect(() => prepare(finding, reserve, repo.head)).toThrow('checkout');
  repo.head = sha;
  prepare(finding, reserve, sha);
  expect(reserve).toHaveBeenCalledOnce();
  expect(mock.run).toHaveBeenLastCalledWith('git', ['worktree', 'add', '-b', branch, cwd, target.base], expect.anything());
});

it.each(['origin', 'root', 'branch', 'main', 'merge', 'source', 'dirty', 'ancestor', 'skipped pin', 'skipped continuity', 'skipped guard', 'skipped watch', 'extra child'])('rejects coordinator %s drift before reservation', drift => {
  repo.head = sha;
  const originalRun = mock.run.getMockImplementation()!;
  mock.run.mockImplementation((file: string, args: string[], options: unknown) => {
    if (drift === 'origin' && args[0] === 'remote') return 'foreign';
    if (drift === 'root' && args[1] === '--show-toplevel') return '..';
    if (drift === 'branch' && args[0] === 'branch') return 'main';
    if (drift === 'main' && args[1] === '--verify') return sha;
    if (args[0] === 'cat-file') {
      if (drift === 'merge' && args[2] === sha) return `parent ${watch}\nparent ${target.base}`;
      if (drift === 'skipped watch' && args[2] === sha) return `parent ${readGuard}`;
      if (drift === 'skipped guard' && args[2] === sha) return `parent ${continuity}`;
      if (drift === 'skipped continuity' && args[2] === sha) return `parent ${coordinator}`;
      if (drift === 'skipped pin' && args[2] === sha) return `parent ${reviewed}`;
      if (drift === 'ancestor' && args[2] === reviewed) return `parent ${target.base}`;
      if (drift === 'extra child' && args[2] === sha) return `parent ${'b'.repeat(40)}`;
    }
    if (drift === 'source' && args[0] === 'diff' && args.includes(sha)) return source;
    if (drift === 'dirty' && args[0] === 'status') return ' M package.json';
    return originalRun(file, args, options) as string;
  });
  const reserve = vi.fn();
  expect(() => prepare(finding, reserve, sha)).toThrow('checkout');
  expect(reserve).not.toHaveBeenCalled();
  expect(mock.run).not.toHaveBeenCalledWith('git', expect.arrayContaining(['worktree']), expect.anything());
});

it.each([' M package.json', '?? unexpected'])('rejects dirty foundation checkout %s before reservation', status => {
  repo.status = status;
  const reserve = vi.fn();
  expect(() => prepare(finding, reserve)).toThrow('checkout');
  expect(reserve).not.toHaveBeenCalled();
  expect(mock.run).not.toHaveBeenCalledWith('git', expect.arrayContaining(['worktree']), expect.anything());
});

it('blocks wrong checkouts, parent commits, and path redirects', async () => {
  repo.head = sha;
  repo.parent = 'b'.repeat(40);
  expect(() => prepare(finding)).toThrow('checkout');
  repo.parent = target.base;
  repo.content = updated;
  expect(() => verifyCommit(finding, sha)).toThrow('not the reviewed repair');
  repo.parent = sha;
  expect(() => verifyCommit(finding, sha)).toThrow('parent');
  repo.head = target.base;
  mock.real.mockImplementation((path: string) => path === process.cwd() ? path : 'elsewhere');
  expect(() => prepare(finding)).toThrow('unsafe worktree root');
  await expect(repair(finding, emit)).rejects.toThrow('worktree');
  expect(mock.propose).not.toHaveBeenCalled();
});

it.each([{ status: '?? .github/workflows/x' }, { content: 'drift' }, { diff: 'M\ttests/x' },
  { summary: 'mode changed' }, { version: 'other' }])('blocks tampering %#', async patch => {
  Object.assign(repo, patch);
  await expect(repair(finding, emit)).rejects.toThrow();
  expect(emit).not.toHaveBeenCalled();
});

it('never reports verification after failed checks', async () => {
  const run = mock.run.getMockImplementation()!;
  mock.run.mockImplementation((file: string, args: string[], options: unknown) => {
    if (args[1] === 'check') throw new Error('regression');
    return run(file, args, options) as string;
  });
  await expect(repair(finding, emit)).rejects.toThrow('regression');
  expect(emit).not.toHaveBeenCalled();
});
