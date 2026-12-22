import type * as fs from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyInitializer, example, inspectDemoSeed, location, prepareDemo, repairDemo, reviewCombined, reviewDemoWorktree, verifyDemoCommit } from '../../packages/shared/src/phase2/demo-local.js';
import { demo, source } from '../../packages/shared/src/phase2/sonar.js';

const mock = vi.hoisted(() => ({ git: vi.fn(), run: vi.fn(), real: vi.fn(), read: vi.fn(), write: vi.fn(),
  propose: vi.fn(), emit: vi.fn(), reserve: vi.fn() }));
vi.mock('node:fs', async original => ({ ...await original<typeof fs>(), realpathSync: mock.real, mkdirSync: vi.fn(),
  lstatSync: () => ({ nlink: 1 }), readFileSync: mock.read, writeFileSync: mock.write }));
vi.mock('../../packages/shared/src/phase2/local.js', () => ({ git: mock.git, run: mock.run }));
vi.mock('../../packages/shared/src/phase2/worker.js', () => ({ requestProposal: mock.propose }));
const seed = { pr: 2, sha: '1'.repeat(40), issue: 'test' };
const sha = '2'.repeat(40);
const { id, cwd, local } = location(seed);
const original = "    if (!Number.isSafeInteger(next)) throw new RangeError('overflow');";
const fixed = "    if (!Number.isFinite(next) || !Number.isSafeInteger(next)) throw new RangeError('overflow');";
const pair = '  let total = 0;\n  total = items.reduce((sum, { priceCents, quantity }) => {';
const single = '  const total = items.reduce((sum, { priceCents, quantity }) => {';
const text = (line: string) => 'header\n'.repeat(4) + pair + '\n' + 'header\n'.repeat(3) + line + '\n';
const repair = () => repairDemo(seed, mock.emit, mock.reserve);
let state: { content: string; dirty: string; head: string; parent: string; path: string; digest: string; seed: string; mode: string };
beforeEach(() => {
  state = { content: text(example).replaceAll('\n', '\r\n'), dirty: '', head: seed.sha, parent: demo.base,
    path: source, digest: '', seed: text(example), mode: '' };
  mock.propose.mockResolvedValue(fixed);
  mock.real.mockImplementation((file: string) => file);
  mock.read.mockImplementation((file: string) => file.endsWith('.sha256') ? state.digest : state.content);
  mock.write.mockImplementation((file: string, value: string) => {
    if (file.endsWith('.sha256')) state.digest = value;
    else {
      state.content = value;
      state.dirty = ` M ${source}`;
    }
  });
  mock.git.mockImplementation((_cwd: string, command: string, ...args: string[]) => {
    switch (command) {
      case 'remote': return 'https://github.com/Chetantupe0303/nightguard-demo.git';
      case 'rev-list': return args[2] === sha ? `${sha} ${seed.sha}` : `${seed.sha} ${state.parent}`;
      case 'rev-parse': return args[0] === 'HEAD' ? state.head : resolve('..', demo.repo, '.git');
      case 'diff': return args[0] === '--name-status' ? `M\t${state.path}` : state.mode;
      case 'branch': return local;
      case 'status': return state.dirty;
      case 'worktree': return '';
      default: throw new Error('unexpected command');
    }
  });
  mock.run.mockImplementation((_cwd: string, file: string, args: string[]) => {
    if (file === process.execPath) return 'tests';
    if (args[1] === `${demo.base}:${source}`) return text(original);
    if (args[1] === `${sha}:${source}`) return text(fixed);
    return state.seed;
  });
});
afterEach(() => { vi.resetAllMocks(); });

it('isolates the seed, preserves CRLF, rechecks the exact commit and binds the reviewed receipt', async () => {
  const reserve = vi.fn();
  inspectDemoSeed(seed);
  expect(mock.write).not.toHaveBeenCalled();
  expect(mock.git.mock.calls.some(args => args[1] === 'worktree')).toBe(false);
  prepareDemo(seed, reserve);
  expect(reserve).toHaveBeenCalledOnce();
  expect(reserve.mock.invocationCallOrder[0]).toBeLessThan(mock.git.mock.invocationCallOrder.at(-1)!);
  expect(mock.git).toHaveBeenCalledWith(resolve('..', demo.repo), 'worktree', 'add', '-b', local, cwd, seed.sha);
  await repair();
  expect(mock.reserve).toHaveBeenCalledWith(id);
  expect(state.content).toBe(text(fixed).replaceAll('\n', '\r\n'));
  expect(mock.write).toHaveBeenCalledWith(join(cwd, source), state.content);
  expect(mock.run).toHaveBeenCalledWith(cwd, process.execPath, expect.arrayContaining(['--test-coverage-lines=90',
    '--test-coverage-branches=90', '--test-coverage-functions=90', 'tests/order-total.test.mjs']), 60000);
  expect(reviewDemoWorktree(seed)).toBe(state.digest);
  const receipt = state.digest;
  state.digest = 'wrong';
  expect(() => reviewDemoWorktree(seed)).toThrow('receipt');
  state.digest = receipt;
  state.dirty = '';
  state.head = sha;
  expect(verifyDemoCommit(seed, sha)).toBe(state.digest);
  state.digest = 'unrelated';
  expect(() => verifyDemoCommit(seed, sha)).toThrow('reviewed');
});

it.each([{ dirty: '?? other' }, { mode: 'mode change' }, { path: '.github/workflows/ci.yml' }, { head: 'main' },
  { parent: sha }, { seed: text(example) + 'other' }, { content: text(original) }])('denies seed tampering %#', async patch => {
  Object.assign(state, patch);
  expect(() => inspectDemoSeed(seed)).toThrow();
  await expect(repair()).rejects.toThrow();
  expect(mock.reserve).not.toHaveBeenCalled();
  expect(mock.write).not.toHaveBeenCalled();
});

it.each([example, original, `${fixed} // NOSONAR`, fixed.replace('next', 'value'), `${fixed}\nother()`])(
  'denies an unapproved proposal %#', async line => {
    mock.propose.mockResolvedValue(line);
    await expect(repair()).rejects.toThrow('replacement');
    expect(mock.write).not.toHaveBeenCalled();
  });

it('requires both immutable receipts for the exact supplemental correction and no other diff', async () => {
  await repair();
  const first = state.digest;
  expect(() => applyInitializer(seed, first, single + ' // NOSONAR')).toThrow('proposal');
  expect(() => applyInitializer(seed, 'bad', single)).toThrow('proposal');
  let second = '';
  const write = mock.write.getMockImplementation()!;
  mock.write.mockImplementation((file: string, value: string) => {
    if (file.endsWith('.initializer.sha256')) second = value;
    else write(file, value);
  });
  const read = mock.read.getMockImplementation()!;
  mock.read.mockImplementation((file: string) => file.endsWith('.initializer.sha256') ? second : read(file) as string);
  expect(applyInitializer(seed, first, single)).toBe(second);
  expect(state.digest).toBe(first);
  expect(second).not.toBe(first);
  expect(reviewCombined(seed, first)).toBe(second);
  const correct = second;
  second = 'bad';
  expect(() => reviewCombined(seed, first)).toThrow('combined receipt');
  second = correct;
  const expected = text(fixed).replace(pair, single);
  expect(state.content).toBe(expected.replaceAll('\n', '\r\n'));
  state.head = sha;
  state.dirty = '';
  const run = mock.run.getMockImplementation()!;
  mock.run.mockImplementation((path: string, file: string, args: string[]) => args[1] === `${sha}:${source}`
    ? expected : run(path, file, args) as string);
  expect(() => verifyDemoCommit(seed, sha)).toThrow('worktree');
  expect(verifyDemoCommit(seed, sha, first)).toBe(second);
  expect(() => verifyDemoCommit(seed, sha, second)).toThrow('initial');
  second = 'bad';
  expect(() => verifyDemoCommit(seed, sha, first)).toThrow('reviewed');
});

it('rejects symlink redirects and failing tests without a receipt', async () => {
  mock.real.mockReturnValueOnce('outside');
  expect(() => prepareDemo(seed, mock.reserve)).toThrow('repository');
  mock.real.mockImplementationOnce((path: string) => path).mockReturnValueOnce('outside');
  expect(() => prepareDemo(seed, mock.reserve)).toThrow('root');
  expect(mock.reserve).not.toHaveBeenCalled();
  const run = mock.run.getMockImplementation()!;
  mock.run.mockImplementation((path: string, command: string, args: string[]) => {
    if (command === process.execPath) throw new Error('regression');
    return run(path, command, args) as string;
  });
  await expect(repair()).rejects.toThrow('regression');
  expect(state.digest).toBe('');
});

it('preserves numeric overflow decisions, including infinities, NaN and unsafe integers', () => {
  for (const next of [0, -0, 42, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1, 0.5, NaN, Infinity, -Infinity]) {
    expect(!isFinite(next) || !Number.isSafeInteger(next)).toBe(!Number.isFinite(next) || !Number.isSafeInteger(next));
    expect(!Number.isFinite(next) || !Number.isSafeInteger(next)).toBe(!Number.isSafeInteger(next));
  }
});
