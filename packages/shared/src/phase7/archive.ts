import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { reviewedChanges } from '../phase2/demo-local.js';
import type { Line } from '../phase6/events.js';
import type { Report } from '../phase6/report.js';
import { demo, source } from '../phase2/sonar.js';

// Read only reviewed, pinned receipts. Never serve the Markdown, private runs or arbitrary blobs.
function receipt(name: string, digest: string, maxBytes = 12000) {
  const path = resolve('docs', 'evidence', name);
  const info = lstatSync(path);
  if (path !== realpathSync(path) || !info.isFile() || info.nlink !== 1 || info.size > maxBytes) throw new Error('unsafe receipt');
  const text = readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
  if (createHash('sha256').update(text).digest('hex') !== digest) throw new Error('unreviewed receipt');
  return text;
}
function field(text: string, pattern: RegExp) {
  const value = pattern.exec(text)?.[1];
  if (!value) throw new Error('missing receipt field');
  return value;
}
// Only the reviewed operator statement supplies the unattended interval. Bind its
// poll range to the same live ledger, including every workflow and checkpoint.
export function operatorWindow(report: Report, events: Line[]) {
  const w = report.watch;
  if (report.mode !== 'live' || report.status !== 'deadline' || !w?.cleanExit || w.failedGates || w.unconfirmed) return;
  if (events.length !== w.completed * 2 + 2) return;
  const hash = (value: string) => createHash('sha256').update(value).digest('hex');
  const confirmations = [];
  for (let i = 1; i < events.length - 1; i += 2) {
    const attempt = events[i]!;
    const result = events[i + 1]!;
    const reading = result.poll?.observation;
    if (attempt.type !== 'poll' || result.type !== 'idle' || !reading) return;
    confirmations.push({ poll: reading.poll, start: attempt.utc, confirmed: result.utc,
      workflow: hash(reading.workflow), checkpoint: hash(reading.checkpoint) });
  }
  return matchAttestation(report, w.coordinator, confirmations);
}

// Compare only sanitized fields. The dashboard receives neither file nor raw IDs from this join.
export function matchAttestation(report: Pick<Report, 'id' | 'repository' | 'base'>, coordinator: string,
  confirmations: { poll: number; start: string; confirmed: string; workflow: string; checkpoint: string }[]) {
  try {
    const prefix = 'nightguard-2026-12-21-097ea73f';
    const note = receipt(`${prefix}-morning.md`, '99d2ec1b78114b8b728ce71c88a541401b26b5fff36e8019ae0d823dc9c1af6b');
    if (report.id !== field(note, /Shift: `([a-f0-9-]+)`/) || report.base !== field(note, /Monitored main: `([a-f0-9]+)`/) ||
        !note.includes(`Coordinator: \`${report.repository}\` revision \`${coordinator}\``)) return;
    const log = receipt(`${prefix}-run-log.csv`, field(note, /exported bytes: `([a-f0-9]{64})`/), 32000);
    const rows = log.trimEnd().split('\n').slice(1);
    if (rows.length !== confirmations.length) return;
    for (const [i, row] of rows.entries()) {
      const [id, poll, start, , , , confirmed, , , , , , , workflow, checkpoint] = row.split(',');
      const actual = confirmations[i]!;
      if (id !== report.id || actual.poll !== Number(poll) || actual.start !== start || actual.confirmed !== confirmed ||
          actual.workflow !== workflow || actual.checkpoint !== checkpoint) return;
    }
    const first = Number(field(note, /demonstrated for polls (\d+)–/));
    const last = Number(field(note, /demonstrated for polls \d+–(\d+)/));
    return { shiftId: report.id, fromUtc: confirmations[first - 1]!.confirmed, throughUtc: confirmations[last - 1]!.confirmed };
  } catch {
    // Missing or modified evidence must not hide the watch or confer attestation.
    return undefined;
  }
}

function candidate(text: string) {
  return {
    run: field(text, /NightGuard run `([\da-f-]+)`/), task: field(text, /task `([\da-f]{64})`/),
    issue: field(text, /`typescript:S7773`(?: code smell|,) `([\w-]+)`/),
    actions: field(text, /\[Actions (\d+)\]/), pr: Number(field(text, /pullRequest=(\d+)/)),
    sha: field(text, /`([\da-f]{40})`;? [^\n]{0,50}?(?:`git ls-remote` matched|with the seed as sole parent)/),
    scan: field(text, /(?:PR scan\]\([^)]*\) (?:stable at |dated ))([\d:]+)/),
    gate: field(text, /gate `?(OK)`?(?:, issue| and issue)/), resolution: field(text, /`(FIXED)`/),
  };
}
export function parseHandoffs(text: string) {
  const handoffs = [];
  for (const line of text.split(/[\r\n\u2028\u2029]/)) {
    const header = /^\| (\d\d:\d\d:\d\d) \| (\w+): (\w+)/.exec(line);
    if (!header) continue;
    const process = /\| `([\da-f-]+)`/.exec(line)?.[1];
    if (process) handoffs.push({ time: header[1]!, role: header[2]!.toLowerCase(), stage: header[3]!, process });
  }
  return handoffs;
}

export function parseDemoTests(text: string) {
  // Anchor at the slash so a long numerator is scanned only once, never retried at each digit.
  for (const match of text.matchAll(/\/\d+(?= demo tests)/g)) {
    let start = match.index;
    while (start > 0 && /\d/.test(text[start - 1]!)) start--;
    if (start < match.index) return text.slice(start, match.index + match[0].length);
  }
  throw new Error('missing receipt field');
}

export function archive() {
  const orchestration = receipt('phase-3-live.md', '584696a1448bdb365c3943ff353d2ff2c1219699179d79e86edfa6f3f20c0150');
  const recovery = receipt('phase-4-live.md', '2806db581d4631ee812ab4e06d7b7cd84f1ce3ed6f10eff64a85a9a9af44d8d5');
  const handoffs = parseHandoffs(orchestration);
  const checkpoints = Array.from(recovery.matchAll(/`workflow_checkpoint_([\da-f-]+)`/g), match => match[1]!);
  return { repository: `${demo.owner}/${demo.repo}`, base: demo.base, rule: demo.rule, source, changes: reviewedChanges,
    handoffs, checkpoints, workflow: field(recovery, /Omega `workflow_run_([\da-f-]+)`/),
    digest: field(orchestration, /requires `([\da-f]{64})` for this combined change/),
    tests: parseDemoTests(orchestration),
    team: candidate(orchestration), recovery: candidate(recovery) };
}
