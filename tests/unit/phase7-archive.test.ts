import { expect, it } from 'vitest';
import { parseDemoTests, parseHandoffs } from '../../packages/shared/src/phase7/archive.js';

const header = '| 10:02:48 | Risk: NEEDS_APPROVAL';
const risk = { time: '10:02:48', role: 'risk', stage: 'NEEDS_APPROVAL', process: 'ab-12' };

it('extracts the first valid process on each handoff line in receipt order', () => {
  const first = `${header}, review | \`invalid\` | \`ab-12\` | \`ff\` |`;
  const second = '| 10:04:32 | Tirion: REPAIRED | `33-d` |';
  expect(parseHandoffs(`${first}\r\n${second}`)).toEqual([
    risk, { time: '10:04:32', role: 'tirion', stage: 'REPAIRED', process: '33-d' },
  ]);
});

it.each(['', 'not a row', ` ${header} | \`ab-12\``, '| 1:02:48 | Risk: DONE | `abc`',
  `${header} | \`ABC\``, `${header} | \`\``, `${header} | \`abc`, `${header}\n| \`ab-12\``,
  `${header}\u2028| \`ab-12\``])('skips malformed or split handoff %#', text => {
  expect(parseHandoffs(text)).toEqual([]);
});

it('preserves the first complete demo count, including zeroes and surrounding prose', () => {
  expect(parseDemoTests('0/0 demo tests')).toBe('0/0');
  expect(parseDemoTests('/4 demo tests; 003/004 demo tests passed; 5/6 demo tests')).toBe('003/004');
});

it.each(['', '3 demo tests', '3/ demo tests', '/4 demo tests', '3/4  demo tests', '3 /4 demo tests',
  '3/4 demo test', '3/4\ndemo tests', '3/-4 demo tests'])('rejects missing or malformed demo count %#', text => {
  expect(() => parseDemoTests(text)).toThrow('missing receipt field');
});

it('handles long runs and repeated near-matches without losing a subsequent valid field', () => {
  const digits = '7'.repeat(100_000);
  const broken = `${header}${digits}${' | `abcX'.repeat(20_000)}`;
  expect(parseHandoffs(`${broken}\n${header}, ${digits} | \`ab-12\``)).toEqual([risk]);
  expect(parseHandoffs(`${header}2 | \`ab-12\``)).toEqual([{ ...risk, stage: 'NEEDS_APPROVAL2' }]);
  expect(() => parseDemoTests(`${digits}/${digits} demo test`)).toThrow('missing receipt field');
  expect(parseDemoTests(`${digits} invalid ${digits}/8 demo tests`)).toBe(`${digits}/8`);
});
