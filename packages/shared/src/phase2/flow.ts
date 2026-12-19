import { randomUUID } from 'node:crypto';
import { mkdtemp, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SandboxProvider, SandboxWorkspace } from '@future-agi/omega-core/harness-os-sandbox';
import { defineHarness } from '@future-agi/omega-sdk';
import { z } from 'zod';
import { requireUnpublished, verifyBase, verifyDraft } from './github.js';
import { identity, prepare, repair, verifyCommit } from './local.js';
import { demo, discover, GitHubQuotaError, identifier, revision, target } from './sonar.js';
import { executeDemo } from './demo.js';
import type { Event } from './worker.js';

const input = z.union([
  z.tuple([z.literal('discover')]),
  z.tuple([z.enum(['prepare', 'repair']), identifier]),
  z.tuple([z.literal('verify'), identifier, revision, z.string().regex(/^[1-9]\d{0,8}$/), identifier]),
]);

export async function execute(args: string[], emit: Event, reserve: (id: string) => void) {
  if (args[0] === 'demo') return executeDemo(args.slice(1), emit, reserve);
  const request = input.parse(args);
  emit('checking_base', { repository: `${target.owner}/${target.repo}` });
  await verifyBase();
  emit('checking_sonar', { project: target.project });
  const { analysisId, total, eligible } = await discover();
  emit('discovery', { analysisId, total, eligible: eligible.length });
  const finding = eligible[0];
  if (!finding) {
    if (request[0] !== 'discover') throw new Error('no eligible issue');
    return 'no_work';
  }
  const { taskId, branch } = identity(finding);
  emit('selected', { taskId, branch, ...finding });
  if (request[0] === 'discover') return 'found';
  if (finding.key !== request[1]) throw new Error('finding changed');
  if (request[0] === 'verify') {
    const [, issue, sha, number, task] = request;
    const digest = verifyCommit(finding, sha);
    const candidate = { issue, branch, sha, pr: Number(number), task };
    emit('candidate', { ...candidate, digest });
    const evidence = await verifyDraft(candidate);
    emit('verified_draft', evidence);
    return 'verified_draft';
  }
  await requireUnpublished(branch);
  if (request[0] === 'prepare') {
    prepare(finding);
    return 'prepared';
  }
  reserve(taskId);
  await repair(finding, emit);
  await verifyBase();
  await requireUnpublished(branch);
  emit('draft_plan', { taskId, branch, base: 'main', issue: finding.key, risk: 'low', path: finding.path,
    title: `Remove redundant initialization (${finding.rule})`,
    rationale: 'The next assignment overwrites zero. Initialize a constant directly from the unchanged expression.',
    checks: 'Restricted diff and pnpm check passed locally. Candidate CI and Sonar are pending; do not merge.',
  });
  return 'approval_required';
}

// The coordinator never needs ctx.exec or artifact harvesting. Use an ephemeral, empty
// workspace rather than the default provider's durable ownership links and directory fsync.
export function coordinatorWorkspace(): SandboxProvider {
  const owned = new WeakMap<SandboxWorkspace, string>();
  const deny = () => Promise.reject(new Error('coordinator command and artifact access denied'));
  return {
    kind: 'nightguard-coordinator', exec: deny, collectArtifacts: deny,
    async createWorkspace(spec) {
      if (Object.keys(spec ?? {}).some(key => key !== 'label')) throw new Error('unsupported workspace options');
      const rootDir = await mkdtemp(join(tmpdir(), 'nightguard-'));
      const workspace = Object.freeze({ id: randomUUID(), rootDir, providerId: this.kind, createdAt: new Date().toISOString() });
      owned.set(workspace, rootDir);
      return workspace;
    },
    async destroyWorkspace(workspace) {
      const rootDir = owned.get(workspace);
      if (!rootDir) throw new Error('unowned workspace');
      await rmdir(rootDir); // Never remove a nonempty directory or accept an external path.
      owned.delete(workspace);
    },
  };
}

export async function runOnce(args: string[], emit: Event, reserve: (id: string) => void) {
  const harness = await defineHarness({ name: 'nightguard-phase2', sandbox: coordinatorWorkspace() }).start();
  try {
    const process = harness.defineAgentProcess({ name: 'one-finding', budget: { maxWallMs: 600000 },
      main: async ctx => {
        const repo = args[0] === 'demo' ? demo : target;
        emit('started', { base: repo.base, project: repo.project });
        try {
          return await execute(args, emit, id => { ctx.signal.throwIfAborted(); reserve(id); });
        } catch (error) {
          // Do not serialize provider messages, rejected values, argv, headers or failed check output.
          // Octokit wraps errors thrown by the custom fetch in RequestError.cause.
          const quota = error instanceof GitHubQuotaError ? error : error instanceof Error ? error.cause : undefined;
          if (quota instanceof GitHubQuotaError) {
            emit('rejected', { reason: 'github_read_quota', resetUtc: quota.resetUtc ?? 'unknown' });
            throw quota;
          }
          const reason = error instanceof z.ZodError ? 'invalid_evidence' : 'operation_failed';
          emit('rejected', { reason });
          throw new Error(reason, { cause: error });
        }
      },
    });
    const result = await process.start();
    if (result.record.status !== 'stopped' || result.error || !result.value) throw new Error('phase 2 blocked');
    emit('finished', { outcome: result.value });
    return result.value;
  } finally {
    await harness.stop();
  }
}
