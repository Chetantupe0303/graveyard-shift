import { afterEach, expect, it, vi } from 'vitest';
import { boundedFetch, discover, source, target } from '../../packages/shared/src/phase2/sonar.js';

const row = { key: 'ABC', project: target.project, component: `${target.project}:${source}`,
  type: 'CODE_SMELL', severity: 'MINOR', rule: 'typescript:S1854', line: 5, status: 'OPEN' };
const analysis = { analyses: [{ key: 'A', revision: target.base }] };
const first = [
  { component: { key: target.project, organization: target.organization, visibility: 'public', qualifier: 'TRK' } },
  { branches: [{ name: 'main', isMain: true }] }, analysis, { projectStatus: { status: 'OK' } },
];
const page = (issues: unknown[], total = issues.length, pageIndex = 1) => ({
  issues, paging: { pageSize: 100, pageIndex, total },
});
function responses(...values: unknown[]) {
  const fetch = vi.fn(() => Promise.resolve(Response.json(values.shift())));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}
afterEach(() => vi.unstubAllGlobals());

it('follows complete pages, filtering severity, missing lines, rule, path and issue state', async () => {
  const excluded = [{ severity: 'MAJOR' }, { line: undefined }, { status: 'CLOSED' }, { type: 'BUG' },
    { component: `${target.project}:../file` }, { rule: 'other' }];
  const rows = Array.from({ length: 100 }, (_, i) => ({ ...row, ...excluded[i % excluded.length], key: `k${i}` }));
  const fetch = responses(...first, page(rows, 101), page([row], 101, 2), analysis);
  expect(await discover()).toEqual({ total: 101, analysisId: 'A',
    eligible: [{ key: row.key, rule: row.rule, line: 5, path: source, severity: 'MINOR' }] });
  expect(fetch).toHaveBeenCalledTimes(7);
});

it.each([
  [page([row, row])], [page([], 1)], [page([], 1001)], [page([], 0, 2)],
  [page([{ ...row, project: 'other' }])], [page([]), { analyses: [{ key: 'B', revision: target.base }] }],
])('blocks invalid or shifting issue results %#', async (...pages) => {
  responses(...first, ...pages);
  await expect(discover()).rejects.toThrow();
});

it('blocks an incorrect default branch and a failing baseline', async () => {
  responses(first[0], { branches: [{ name: 'dev', isMain: true }] });
  await expect(discover()).rejects.toThrow('wrong default branch');
  responses(...first.slice(0, 3), { projectStatus: { status: 'ERROR' } });
  await expect(discover()).rejects.toThrow();
});

it('never sends credentials, writes or requests to adjacent repositories', async () => {
  const fetch = responses({ ok: true });
  const repo = `https://api.github.com/repos/${target.owner}/${target.repo}`;
  for (const url of [`${repo}-other`, `${repo}/../other`, 'https://other.invalid/', new Request(repo)]) {
    await expect(boundedFetch(url)).rejects.toThrow('network policy');
  }
  await expect(boundedFetch(repo, { method: 'POST' })).rejects.toThrow('network policy');
  expect(fetch).not.toHaveBeenCalled();
  await boundedFetch(repo, { headers: { authorization: 'private-test' } });
  expect(fetch).toHaveBeenCalledWith(new URL(repo), expect.objectContaining({ redirect: 'error',
    headers: { accept: 'application/json', 'user-agent': 'NightGuard-Phase2' } }));
});

it('distinguishes quota exhaustion from a forbidden read and drops unrelated headers', async () => {
  const url = `https://api.github.com/repos/${target.owner}/${target.repo}`;
  const headers = { 'x-ratelimit-remaining': '9', 'x-ratelimit-reset': '1800000000', 'set-cookie': 'private-test' };
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({}, { headers }))
    .mockResolvedValueOnce(new Response(null, { status: 403, headers }))
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'x-ratelimit-reset': 'private-test' } }));
  vi.stubGlobal('fetch', fetch);
  const response = await boundedFetch(url);
  expect(response.headers.get('x-ratelimit-remaining')).toBe('9');
  expect(response.headers.get('x-ratelimit-reset')).toBe('1800000000');
  expect(response.headers.has('set-cookie')).toBe(false);
  await expect(boundedFetch(url)).rejects.toThrow('403');
  await expect(boundedFetch(url)).rejects.toMatchObject({ message: 'insufficient GitHub read quota', resetUtc: undefined });
  expect(fetch).toHaveBeenCalledTimes(3);
});

it('does not retry rate limits, empty bodies, oversized responses or malformed JSON', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockResolvedValueOnce(new Response(null)).mockResolvedValueOnce(new Response(new Uint8Array(2_000_001)))
    .mockResolvedValueOnce(new Response('not json'));
  vi.stubGlobal('fetch', fetch);
  for (const reason of ['429', '200', 'response limit', 'JSON']) await expect(discover()).rejects.toThrow(reason);
  expect(fetch).toHaveBeenCalledTimes(4);
});
