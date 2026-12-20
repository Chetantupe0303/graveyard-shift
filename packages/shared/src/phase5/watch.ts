import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createWorkflowCheckpointer, defineTool, defineWorkflow, OmegaApp, SqliteOmegaDurableTaskJournalStore,
  SqliteWorkflowRunStore, toolStep, workflowStateHistory, type JsonObject } from '@future-agi/omega-core';
import { defineHarness } from '@future-agi/omega-sdk';
import { z } from 'zod';
import { coordinatorWorkspace } from '../phase2/flow.js';
import { verifyBase } from '../phase2/github.js';
import { checkCoordinator } from '../phase2/local.js';
import { observeFoundation, revision, withReadGuard, withReadSignal } from '../phase2/sonar.js';
import { observation, reading, zero, type Observation } from './policy.js';
import { runShift } from './shift.js';
import { directory, instruction, type Instruction } from './store.js';

// This graph contains only deterministic agent processes. No prompt, model,
// command, write adapter, task grant or operator callback is supplied to Omega.
function classify(now: z.infer<typeof reading>, before?: Observation): Observation['change'] {
  if (!before) return 'baseline';
  if ((now.gate === 'ERROR' && before.gate === 'OK') || now.total > before.total || now.eligible > before.eligible) {
    return 'regression';
  }
  if (before.gate === 'ERROR' && now.gate === 'OK') return 'recovered';
  return now.analysisId !== before.analysisId || now.issuesDigest !== before.issuesDigest ? 'changed' : 'stable';
}
const handoff = reading.extend({ shift: z.uuidv4(), poll: z.int().positive(), scoutMs: z.int().nonnegative() });
const verdict = handoff.extend({ verifierMs: z.int().nonnegative(), change: observation.shape.change });

async function cycle(id: string, poll: number, previous: Observation | undefined, signal: AbortSignal) {
  // The fenced poll event reserves this number before the first read. On a
  // crash keep its partial checkpoints, never certify it or overwrite its file.
  const threadId = `${id}-${poll}`;
  const path = join(directory(), `watch-${threadId}.sqlite`);
  writeFileSync(path, '', { flag: 'wx', mode: 0o600 });
  const store = await SqliteWorkflowRunStore.open(path);
  let journal: SqliteOmegaDurableTaskJournalStore | undefined;
  try {
    journal = await SqliteOmegaDurableTaskJournalStore.open(path);
    const harness = await defineHarness({ name: 'nightguard-watch', sandbox: coordinatorWorkspace() }).start();
    try {
      let failure: Error | undefined;
      const nodes = (['scout', 'verifier'] as const).map(name => toolStep(name, defineTool({
        name, description: `Read-only quality watch: ${name}`, inputSchema: { type: 'object' },
        async execute(input): Promise<JsonObject> {
          const agent = harness.defineAgentProcess({ name, duty: name, budget: { maxWallMs: 240000 },
            async main(ctx) {
              const stop = AbortSignal.any([signal, ctx.signal]);
              const started = performance.now();
              const elapsed = () => Math.round(performance.now() - started);
              try {
                stop.throwIfAborted();
                if (name === 'scout') {
                  const result = await withReadSignal(stop, observeFoundation);
                  return handoff.parse({ ...result, shift: id, poll, scoutMs: elapsed() });
                }
                const { content } = z.object({ ok: z.literal(true), name: z.literal('scout'), content: handoff }).parse(input);
                if (content.shift !== id || content.poll !== poll || content.eligible > content.total) throw new Error('observation drift');
                await withReadSignal(stop, () => verifyBase());
                return verdict.parse({ ...content, change: classify(content, previous), verifierMs: elapsed() });
              } catch (error) {
                // Keep raw adapter errors out of the persisted Omega output.
                failure = error instanceof Error ? error : new Error('watch read rejected');
                return null;
              }
            },
          });
          const result = await agent.start();
          if (result.record.status !== 'stopped' || result.error || !result.value) throw new Error('watch role stopped');
          signal.throwIfAborted();
          return result.value;
        },
      }), { failOnError: true }));
      const workflow = defineWorkflow({ name: 'NightGuard quality watch', version: '1', steps: nodes });
      const app = new OmegaApp({ journal: { store: journal, runId: randomUUID() } });
      const checkpointer = createWorkflowCheckpointer({ store, durability: 'sync', maxCheckpoints: 16 });
      const run = await app.runWorkflow(workflow, { shift: id, poll }, { threadId, checkpointer, maxConcurrency: 1, signal });
      if (failure) throw failure;
      const saved = await store.get(run.id);
      const [last] = await workflowStateHistory(store, run.id, { limit: 1 });
      if (run.status !== 'succeeded' || saved?.status !== 'succeeded' || last?.status !== 'succeeded') {
        throw new Error('missing watch checkpoint');
      }
      const { shift, ...data } = verdict.parse(saved.run.output);
      if (shift !== id || data.poll !== poll || !isDeepStrictEqual(saved.run.output, run.output)) throw new Error('watch drift');
      return observation.parse({ ...data, workflow: run.id, checkpoint: last.checkpointId });
    } finally { await harness.stop(); }
  } finally {
    try { journal?.close(); } finally { store.close(); }
  }
}

// The operator supplies an exact approved revision separately from schedule JSON.
export function runWatch(input: Instruction, approved: string, external?: AbortSignal, mode: 'live' | 'simulated' = 'live') {
  if (mode === 'live' && (process.env['VITEST'] !== undefined || process.env['NODE_ENV'] === 'test')) {
    throw new Error('test environment cannot produce live evidence');
  }
  const command = instruction.parse(input);
  const watchHead = revision.parse(approved);
  if (command.action === 'start') {
    if (!zero(command.policy.budget)) throw new Error('watch budget must be zero');
    if (mode === 'live' && (command.policy.pollMs < 300000 || command.policy.maxPolls > 288)) {
      throw new Error('watch cadence exceeds read limits');
    }
  }
  return runShift(command, store => {
    checkCoordinator(watchHead);
    store.prepareGrants();
    store.requireNoGrant(command.id);
    return { watchHead, quote: { requests: 0, tokens: 0, costMicros: 0 },
      async observe(poll, previous, signal, end) {
        const check = () => {
          checkCoordinator(watchHead);
          store.heartbeat();
          store.requireNoGrant(command.id);
          signal.throwIfAborted();
          if (store.pauseRequested(command.id) || Date.now() >= end) throw new Error('watch stopped');
        };
        // Revalidate before every nested Sonar/GitHub GET and after the final response.
        check();
        const result = await withReadGuard(check, () => cycle(command.id, poll, previous, signal));
        check();
        return result;
      } };
  }, external, mode);
}
