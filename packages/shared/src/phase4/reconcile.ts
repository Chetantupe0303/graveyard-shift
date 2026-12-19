import { z } from 'zod';
import { revision } from '../phase2/sonar.js';
import { digest } from '../phase3/contracts.js';
import { receipts, Stop, type Receipts, type State } from './state.js';

// Normalized read model. Adapters must report all matching refs and PRs (including closed ones)
// and must never translate a failed lookup into an empty list. No commits or network writes here.
const snapshot = z.strictObject({
  repository: z.string(), base: revision, local: z.string(), branch: z.string(),
  worktree: z.enum(['absent', 'clean', 'reviewed', 'dirty']),
  digest: digest.nullable(), head: revision.nullable(), parents: z.array(revision),
  verification: receipts.shape.verify, remote: z.array(revision),
  pulls: z.array(z.strictObject({ number: z.int().positive(), sha: revision, open: z.boolean(), draft: z.boolean(),
    base: revision, branch: z.string(), repository: z.string() })),
  // Positive proof of quiescence is required after a missing effect. A previously dispatched
  // API request may still land even after its caller died. Never retry it on a 404 alone.
  quiescent: z.boolean(),
});
export type Snapshot = z.infer<typeof snapshot>;
export function reconcileSnapshot(task: Readonly<State>, input: unknown) {
  const view = snapshot.parse(input);
  const done: Receipts = {};
  if (view.repository !== task.repository || view.local !== task.local || view.branch !== task.branch ||
      view.base !== task.base || view.remote.length > 1 || view.pulls.length > 1) throw new Stop('conflict');
  if (view.worktree === 'dirty') throw new Stop('ambiguous');
  if ((view.worktree === 'absent') !== (view.head === null) || (view.worktree === 'reviewed') !== !!view.digest) {
    throw new Stop('conflict');
  }
  if (view.digest) done.repair = view.digest;
  if (view.head && view.head !== task.parent) {
    if (!done.repair || view.parents.length !== 1 || view.parents[0] !== task.parent) throw new Stop('conflict');
    done.commit = view.head;
  }
  if (view.verification) {
    if (view.verification.sha !== done.commit) throw new Stop('conflict');
    done.verify = view.verification;
  }
  const [remote] = view.remote;
  const [pr] = view.pulls;
  if (pr && (!pr.draft || !pr.open || pr.sha !== remote || pr.base !== task.base || pr.branch !== task.branch ||
      pr.repository !== task.repository)) throw new Stop('conflict');
  const existing = task.input.route === 'demo' ? task.input.pr : undefined;
  if (existing && pr?.number !== existing) throw new Stop('conflict');
  if (remote && !(existing && remote === task.parent)) {
    if (!done.verify || remote !== done.commit) throw new Stop('conflict');
    done.push = remote;
    if (pr) done.draft = { number: pr.number, sha: remote, draft: true };
  }
  const pending = !task.pending ? 'clear' : view.quiescent ? 'retryable' : 'unknown';
  return { done, pending } as const;
}
