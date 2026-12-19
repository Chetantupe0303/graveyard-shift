import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { reviewedChanges } from '../phase2/demo-local.js';
import { demo, source } from '../phase2/sonar.js';

// Read only reviewed, pinned receipts. Never serve the Markdown, private runs or arbitrary blobs.
function receipt(name: string, digest: string) {
  const path = resolve('docs', 'evidence', name);
  const info = lstatSync(path);
  if (path !== realpathSync(path) || !info.isFile() || info.nlink !== 1 || info.size > 12000) throw new Error('unsafe receipt');
  const text = readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
  if (createHash('sha256').update(text).digest('hex') !== digest) throw new Error('unreviewed receipt');
  return text;
}
function field(text: string, pattern: RegExp) {
  const value = pattern.exec(text)?.[1];
  if (!value) throw new Error('missing receipt field');
  return value;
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
export function archive() {
  const orchestration = receipt('phase-3-live.md', '584696a1448bdb365c3943ff353d2ff2c1219699179d79e86edfa6f3f20c0150');
  const recovery = receipt('phase-4-live.md', '2806db581d4631ee812ab4e06d7b7cd84f1ce3ed6f10eff64a85a9a9af44d8d5');
  const handoffs = Array.from(orchestration.matchAll(/^\| (\d\d:\d\d:\d\d) \| (\w+): (\w+).*?\| `([\da-f-]+)`/gm),
    ([, time, role, stage, process]) => ({ time: time!, role: role!.toLowerCase(), stage: stage!, process: process! }));
  const checkpoints = Array.from(recovery.matchAll(/`workflow_checkpoint_([\da-f-]+)`/g), match => match[1]!);
  return { repository: `${demo.owner}/${demo.repo}`, base: demo.base, rule: demo.rule, source, changes: reviewedChanges,
    handoffs, checkpoints, workflow: field(recovery, /Omega `workflow_run_([\da-f-]+)`/),
    digest: field(orchestration, /requires `([\da-f]{64})` for this combined change/),
    tests: field(orchestration, /(\d+\/\d+) demo tests/),
    team: candidate(orchestration), recovery: candidate(recovery) };
}
