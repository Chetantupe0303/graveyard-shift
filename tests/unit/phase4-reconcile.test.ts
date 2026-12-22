import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { checkPrefix, initial } from '../../packages/shared/src/phase4/state.js';
import { reconcileSnapshot, type Snapshot } from '../../packages/shared/src/phase4/reconcile.js';

const task = initial({ route: 'foundation', issue: 'fixture' }, randomUUID());
const { base, branch, local, repository } = task;
const sha = '8'.repeat(40);
const receipt = '6'.repeat(64);
const proof = { sha, analysis: 'local', checks: 'passed', gate: 'OK', resolution: 'FIXED' } as const;
const draft = { repository, base, branch, number: 4, draft: true, open: true, sha };
const view: Snapshot = { repository, base, branch, local, worktree: 'reviewed', digest: receipt, head: sha,
  parents: [base], verification: proof, remote: [sha], pulls: [draft], quiescent: true };

it('recognizes only the exact candidate through verification, publication and a single draft', () => {
  expect(reconcileSnapshot(task, view)).toEqual({ pending: 'clear', done: {
    repair: receipt, commit: sha, verify: proof, push: sha, draft: { number: 4, sha, draft: true },
  } });
  const active = { ...task, pending: 'push' as const };
  expect(reconcileSnapshot(active, { ...view, remote: [], pulls: [], quiescent: false }).pending).toBe('unknown');
  expect(reconcileSnapshot(active, { ...view, remote: [], pulls: [] }).pending).toBe('retryable');
});

it('keeps a demo seed distinct from a published repair and reconciles both refs after an update', () => {
  const demo = initial({ route: 'demo', issue: 'demo', pr: 4, sha }, randomUUID());
  const pull = { ...draft, repository: demo.repository, base: demo.base, branch: demo.branch };
  const seed = { ...view, local: demo.local, repository: demo.repository, base: demo.base, branch: demo.branch,
    worktree: 'clean', digest: null, verification: undefined, parents: [], pulls: [pull] };
  expect(reconcileSnapshot(demo, seed).done).toEqual({});
  expect(() => reconcileSnapshot(demo, { ...seed, pulls: [] })).toThrow();
  const candidate = '9'.repeat(40);
  const updated = { ...seed, parents: [sha], worktree: 'reviewed', digest: receipt, head: candidate,
    verification: { ...proof, sha: candidate }, remote: [candidate], pulls: [{ ...pull, sha: candidate }] };
  expect(reconcileSnapshot(demo, updated).done.draft?.sha).toBe(candidate);
});

it.each([{ local: 'main' }, { repository: 'foreign/repo' }, { branch: 'other' }, { base: sha },
  { parents: [] }, { parents: [base, sha] }, { parents: [sha] }, { head: null }, { worktree: 'dirty' },
  { worktree: 'clean' }, { digest: null }, { verification: undefined }, { verification: { ...proof, sha: base } },
  { verification: { ...proof, gate: 'ERROR' } }, { remote: [base] }, { remote: [sha, sha] },
  { pulls: [draft, draft] }, ...[{ repository: 'foreign' }, { base: sha }, { branch: 'main' }, { sha: base },
    { draft: false }, { open: false }].map(patch => ({ pulls: [{ ...draft, ...patch }] }))])(
  'rejects stale, conflicting or incomplete observations %#', patch => {
    expect(() => reconcileSnapshot(task, { ...view, ...patch })).toThrow();
  });

it('rejects invalid stored prefixes even if a caller claims success', () => {
  expect(() => checkPrefix({ commit: sha }, task)).toThrow('conflict');
  expect(() => checkPrefix({ repair: receipt, commit: base }, task)).toThrow('conflict');
  expect(() => checkPrefix({ repair: receipt, commit: sha, verify: { ...proof, sha: base } }, task)).toThrow('conflict');
  expect(() => checkPrefix({ repair: receipt, commit: sha, verify: proof, push: base }, task)).toThrow('conflict');
  expect(() => checkPrefix({ repair: receipt, commit: sha, verify: proof, push: sha,
    draft: { number: 1, sha: base, draft: true } }, task)).toThrow('conflict');
});
