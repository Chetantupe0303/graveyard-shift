import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { propose, review, tirion } from '../../packages/shared/src/phase2/worker.js';
import { source, type Finding } from '../../packages/shared/src/phase2/sonar.js';

const spawn = vi.hoisted(() => vi.fn());
vi.mock(import('node:child_process'), async importOriginal => ({
  ...await importOriginal(), spawnSync: spawn,
}));
const finding: Finding = { path: source, line: 2, rule: 'typescript:S1854', key: 'ABC' };
const before = 'function f() {\n  let n = 0;\n  n = total();\n  return n;\n}\n';
const replacement = '  const n = total();';
const emit = vi.fn();
const response = (final_text: string) => ({ status: 0, stdout: JSON.stringify({ outcome: { status: 'completed' }, final_text }) });
beforeEach(() => {
  vi.stubEnv('LOCALAPPDATA', 'local');
  vi.stubEnv('GITHUB_TOKEN', 'private-test');
  vi.stubEnv('TIRION_BUILD_PROVIDER_PROFILE', 'unapproved');
  vi.stubEnv('TIRION_BUILD_BASE_MODEL', 'unapproved');
  vi.stubEnv('OPENAI_API_KEY', 'private-test');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it('runs a probe and a single constrained proposal through the real Omega runner', async () => {
  spawn.mockReturnValueOnce(response('NIGHTGUARD_OK')).mockReturnValueOnce(response(JSON.stringify({ replacement })));
  const result = await propose('sandbox', before, finding, emit);
  expect(review(before, 2, result)).toBe('function f() {\n  const n = total();\n  return n;\n}\n');
  expect(spawn).toHaveBeenCalledTimes(2);
  expect(spawn).toHaveBeenLastCalledWith(expect.stringMatching(/tirion\.exe$/),
    expect.arrayContaining(['--deny-tool', '*', '--prompt', '-', '--max-model-requests', '1', 'fail-on-ask']),
    expect.objectContaining({ cwd: 'sandbox', timeout: 95000, maxBuffer: 65536,
    }));
  const options = spawn.mock.calls[1]?.[2] as { input: string; env: NodeJS.ProcessEnv };
  expect(options.input).toContain('n = total();');
  for (const [, args, child] of spawn.mock.calls as [string, string[], { env: NodeJS.ProcessEnv }][]) {
    expect(args.slice(0, 10)).toEqual(['--mode', 'build', '--build-provider-profile', 'chatgpt',
      '--build-base-model', 'gpt-6.3-astra', '--access', 'manual', '--shell-sandbox', 'required']);
    expect(args).toEqual(expect.arrayContaining(['--no-subagents', '--ephemeral', '--no-memory-auto-save']));
    for (const key of ['GITHUB_TOKEN', 'TIRION_BUILD_PROVIDER_PROFILE', 'TIRION_BUILD_BASE_MODEL', 'OPENAI_API_KEY']) {
      expect(child.env).not.toHaveProperty(key);
    }
  }
  expect(JSON.stringify(emit.mock.calls)).not.toMatch(/private-test|total\(/);
});

it.each([
  [{ error: { code: 'ETIMEDOUT' }, status: null }, 'timed_out'],
  [{ status: 1, stdout: 'private-test' }, 'failed'],
  [{ status: null, stdout: '' }, 'failed'],
  [{ status: 0, stdout: 'bad JSON' }, 'succeeded'],
  [{ status: 0, stdout: '{"outcome":{"status":"incomplete"}}' }, 'succeeded'],
] as const)('rejects worker transport or result failure %#', async (child, status) => {
  spawn.mockReturnValueOnce(child);
  await expect(tirion('sandbox', 'probe', emit)).rejects.toThrow();
  expect(emit).toHaveBeenCalledWith('tirion', expect.objectContaining({ status }));
  expect(JSON.stringify(emit.mock.calls)).not.toContain('private-test');
});

it.each([
  ['ENOBUFS', '', 'output_limit'], ['ENOENT', '', 'executable_missing'], ['', 'Access is denied', 'access_denied'],
  ['', 'sign-in required', 'sign_in_required'], ['', 'unexpected argument', 'invalid_invocation'],
])('reports only a fixed failure category %#', async (code, diagnostic, reason) => {
  spawn.mockReturnValueOnce({ error: { code }, stdout: '', stderr: `${diagnostic}: private-test`, status: 1 });
  await expect(tirion('sandbox', 'probe', emit)).rejects.toThrow('worker failed');
  expect(emit).toHaveBeenCalledWith('worker_failure', { reason });
  expect(JSON.stringify(emit.mock.calls)).not.toContain('private-test');
});

it.each([
  [{ exit_classification: 'permission_fail', model_steps: 0 }, { reason: 'permission_fail', modelSteps: 0 }],
  [{ exit_classification: 'budget_cap', model_steps: 1 }, { reason: 'budget_cap', modelSteps: 1 }],
  [{ exit_classification: 'connection_lost' }, { reason: 'connection_lost' }],
  [{ incomplete: { reason: 'step_limit' } }, { reason: 'step_limit' }],
  [{ incomplete: { reason: 'fail_on_ask' } }, { reason: 'fail_on_ask' }],
  [{ stop_reason: 'refusal' }, { reason: 'refusal' }],
  [{ exit_classification: 'private-test', incomplete: { reason: 'private-test' }, stop_reason: 'private-test',
    model_steps: 999 }, { reason: 'failure' }],
])('keeps only allowlisted result-json diagnostics and never requests a proposal after failure %#', async (report, event) => {
  const stdout = JSON.stringify({ ...report, error: 'private-test', final_text: 'private-test' });
  spawn.mockReturnValueOnce({ status: 1, stdout, stderr: 'private-test' });
  await expect(propose('sandbox', before, finding, emit)).rejects.toThrow('worker failed');
  expect(spawn).toHaveBeenCalledOnce();
  expect(emit).toHaveBeenCalledWith('worker_failure', event);
  expect(JSON.stringify(emit.mock.calls)).not.toContain('private-test');
});

it('stops before a second request on bad spans or a failed probe', async () => {
  await expect(propose('.', '', finding, emit)).rejects.toThrow('span');
  await expect(propose('.', before.replace('total()', 'x'.repeat(201)), finding, emit)).rejects.toThrow('span');
  spawn.mockReturnValueOnce(response('not ok'));
  await expect(propose('.', before, finding, emit)).rejects.toThrow('probe');
  expect(spawn).toHaveBeenCalledTimes(1);
});

it.each(['', '  let n = 0;', `${replacement} // NOSONAR`, `${replacement}\nother()`, '  const n = dangerous();'])(
  'rejects a no-op, suppression or unrelated edit: %j', value => {
    expect(() => review(before, 2, value)).toThrow();
  });
it('rejects unrelated source, comments and changed bindings', () => {
  for (const text of ['', before.replace('n = total', 'x = total'), before.replace('total()', '0 /* test */')]) {
    expect(() => review(text, 2, replacement)).toThrow();
  }
});
