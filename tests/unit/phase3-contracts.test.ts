import { expect, it } from 'vitest';
import { demo, source } from '../../packages/shared/src/phase2/sonar.js';
import { admit, makePlan, request, scope, transition, validate, type Frame } from '../../packages/shared/src/phase3/contracts.js';

const selected = request.parse({ route: 'demo', issue: 'selected', pr: 4, sha: '3'.repeat(40) });
const row = { key: 'selected', path: source, line: 10, rule: demo.rule, severity: 'MINOR' } as const;
const { taskId, branch } = scope(selected);
const entry = { utc: '2026-12-18T01:00:00Z', worker: 'omega-process' };
const planned: Frame = { version: 1, taskId, branch, runId: '8897a9d2-a4b6-4e1d-bfaa-abaca7eba47f', request: selected,
  base: demo.base, repository: `${demo.owner}/${demo.repo}`, state: 'TRIAGED', attempts: 0, calls: [],
  history: [{ ...entry, role: 'scout', state: 'DISCOVERED' }, { ...entry, role: 'risk', state: 'TRIAGED' }],
  finding: row, plan: makePlan(row) };

it('preserves task identity across runs and isolates issues and repositories', () => {
  expect(validate(planned, selected)).toEqual(planned);
  expect(scope(request.parse({ ...selected })).taskId).toBe(taskId);
  expect(scope({ ...selected, issue: 'other' }).taskId).not.toBe(taskId);
  expect(scope({ route: 'foundation', issue: 'selected' }).taskId).not.toBe(taskId);
  expect(makePlan({ ...row, rule: 'typescript:S1854', severity: 'INFO' }).priority).toBe('normal');
});

it.each([{ issue: '../unsafe' }, { sha: demo.base }, { pr: 0 }, { approved: true }, { route: 'unknown' }])(
  'rejects invalid input or embedded authority %#', change => {
    expect(() => request.parse({ ...selected, ...change })).toThrow();
  });

it.each([{ key: 'another' }, { severity: 'MAJOR' }, { severity: 'INFO' }, { rule: 'typescript:S1854' },
  { path: 'packages/shared/src/../auth.ts' }, { line: 9 }])('rejects out-of-policy findings %#', change => {
  expect(() => admit(selected, { ...row, ...change })).toThrow();
});

it.each([{ taskId: 'e'.repeat(64) }, { branch: 'main' }, { state: 'VERIFIED' }, { version: 2 },
  { plan: { ...planned.plan, priority: 'normal' } }, { publication: { pr: 5, sha: '9'.repeat(40), task: 'ce' } },
  { publication: { pr: 4, sha: demo.base, task: 'ce' } }, { reason: 'publication_required' },
  { history: [planned.history[0], { ...entry, role: 'tirion', state: 'TRIAGED' }] },
  { history: [planned.history[0], { ...entry, role: 'risk', state: 'NEEDS_APPROVAL' }, planned.history[1]] }])(
  'rejects forged or mismatched handoffs %#', change => {
    expect(() => validate({ ...planned, ...change }, selected)).toThrow();
  });

it('forbids stage jumps, terminal repetition and automatic retries', () => {
  expect(() => transition('REPAIRED', 'PUBLISHING')).toThrow('illegal');
  expect(() => transition('COMPLETED', 'COMPLETED')).toThrow('illegal');
  expect(() => transition('RETRY_PENDING', 'REPAIRING')).toThrow('illegal');
  expect(() => transition('BLOCKED', 'VERIFIED')).toThrow('illegal');
});
