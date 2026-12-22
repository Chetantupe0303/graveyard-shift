# Phase 4 — recovery and reconciliation, 18 December 2026

**[Phase 4 recovery accepted](evidence/phase-4-live.md)** — two live interruption points, one native workflow, one repaired draft, no replay. Hosted CE verification and merge eligibility remain separate.

## Live demonstration protocol

The separately authorized path is scoped to `Chetantupe0303/nightguard-demo`, `demo/phase4-s7773` and a single owner-opened draft. It is not a generic publisher. `packages/shared/src/phase4/live.ts` implements `Effects` on the same fenced ledger, synchronous Omega workflow, journal and snapshot validator as the tests. It reuses the Phase 2 bounded clients, exact source validators and restricted Tirion broker. The Phase 3 draft binding is unchanged. Never replay a prior draft or replace a live database.

From the feature worktree after `pnpm.cmd check`, with explicit approval for each effect and a fresh diagnostic seed and draft:

1. `node scripts/phase4.mjs repair PR SEED_SHA` verifies the actual protected base, gate, profile, current draft and one open S7773 issue. It creates exclusive private state, then runs at most four tool-free, one-request Tirion calls (assessment, probe, finite check, initializer). The coordinator terminates **inside the repair node after both checked edits, before acknowledgement**, not while a model request is in flight.
2. `node scripts/phase4.mjs trace TASK RUN` reopens the persisted checkpoint. Compare the marker, workflow, next node and audit intent. Independently inspect the actual diff, parent, branch and both receipts. Wait for the lease expiry, never edit the lease. A nonzero exit without corroborating evidence is not a successful kill test.
3. Only after review, `node scripts/phase4.mjs publish TASK RUN REVIEWED_SHA256` adopts the exact repair, commits only the allowed path, checks parent, blob, tests with coverage, strict TypeScript and typed lint, and rechecks the open finding and refs. One normal fast-forward updates the existing draft. This requires Git with command-scoped `hook.<name>.event` and `git hook list --show-scope` (tested on Git 2.54.0.windows.1). The temporary pre-push guard checks Git's advertised old SHA, target ref and candidate SHA, rejecting a missing, rewound or additional ref without any force option. An unsupported Git version, existing pre-push hook or conflicting configuration blocks publication; do not bypass it. The coordinator terminates after Git returns and before local acknowledgement. Capture `trace` again and independently compare the published ref, PR ref and local commit.
4. After lease expiry, `node scripts/phase4.mjs reconcile TASK RUN` admits **no writes to Git or GitHub and no model calls**. Require the same workflow, recovered fence, adoption of the push and draft head, and final `draft_reconciled`. Confirm with `trace`. An absent or conflicting live effect is not automatically retried. Retain the ledger, worktree, receipts and private `events.jsonl` for investigation.
5. After hosted checks, `node scripts/phase4.mjs observe TASK RUN` rechecks the complete local receipt, base, branch, draft, exact-SHA jobs, stable PR scan and explicit resolution. The dedicated local-only receipt cannot satisfy the hosted gate schema or transition to `completed`. Public observation remains `awaiting_ce_task`; no merge eligibility or automatic CE verification is implied.

### Conflicting publication reads

A blocked task stays blocked on ordinary restart. Investigate the exact audit intent and compare the entire local commit chain, immutable review receipt, Git refs, and the list and detail views of the open draft. Never assume that read disagreement is transient. For an investigated `conflict` on **one pending live push only**, `node scripts/phase4.mjs review-push TASK RUN CANDIDATE_SHA` requires a matching unique operation key, a pinned candidate, the original receipts and complete independent agreement bracketed by two fresh draft-detail validations. It records a `publication_review` event, preserves the original stop and outstanding intent, then runs the same reconciliation-only path. No model, commit, push or PR creation is permitted. If any proof is unavailable, leave the task stopped; do not delete or edit private state.

## Earlier isolated checkpoint

**Local scope only.** After the [live Phase 3 milestone](evidence/phase-3-live.md) the owner authorized local recovery work and disposable tests. No live repair, production repository commit, remote write, merge, or paid service was used for Phase 4. This is not a live pull-the-plug acceptance claim.

## Recovery protocol

- `packages/shared/src/phase4/state.ts`: initialize a new private directory explicitly with `new Ledger(directory, true)`, acquire the coordinator lease, enqueue a validated Phase 3 request with its original run UUID, then close. The same deterministic task identity and pinned repository/base/parent/branch constraints apply. Do not initialize over an existing database. Restart with `recover(directory, effects)`; never remove SQLite, WAL, SHM, worktrees or receipts to clear a conflict.
- Schema version 1 creates the exclusive lease, task records and audit trail transactionally. The database also holds the Omega workflow and durable tool journal. The coordinator acquires a fenced lease before loading the queue. Heartbeat renews at one third of the TTL; stale writers cannot renew, acknowledge or release a newer lease. Terminal blocked tasks require investigation. Busy, invalid or unavailable storage fails closed.
- `recovery.ts`: inspect the Omega thread, reconcile the authoritative observed prefix, then run the synchronous native checkpointer on that same thread. A stopped thread resumes at its last checkpoint. Each write requires explicit adapter authorization, a stable operation key, a recorded intent and a current fence. Recovery adopts matching completed effects rather than resending them. Acknowledgement requires a separate read, not just a successful return. Only positively quiescent unfinished operations may retry, capped at three dispatches per step. No exactly-once promise. SIGTERM signals cancellation; blocked synchronous calls must finish or be stopped by the adapter before retry.
- `reconcile.ts`: validate observed worktree status and digest, single commit parent, candidate-bound verification, published ref and unique matching open draft. Detect wrong repositories and branches, merge parents, missing or stale proof, drift, duplicate and closed PRs. A pre-existing demo draft is different from a new draft. The adapter must supply a complete snapshot from independent reads, guard every side effect with the lease, honor cancellation and timeouts, and refuse ambiguous provider outcomes. A new process or an HTTP 404 alone cannot establish that a provider operation was not dispatched.

## Reproduction and observed checks

From the isolated feature worktree with the installed pinned dependencies:

```powershell
pnpm.cmd exec vitest run tests/integration/phase4-kill.test.ts tests/integration/phase4-recovery.test.ts tests/unit/phase4-reconcile.test.ts
pnpm.cmd check
```

The full check ran on the changed code: strict typecheck, lint, V8 coverage, production build, exit 0. 229/229 tests across 13 files; 46 Phase 4 cases. Project coverage: statements 95.66%, branches 93.15%, functions 98.11%, lines 99.56%. Phase 4 line coverage 98.50%. Earlier typecheck exposed the nested SDK input shape; ESLint flagged an unnecessary assertion. Both were fixed before the passing check. Node reported experimental SQLite support.

Five child processes were forcibly terminated at explicit markers. Each test opened the interrupted Omega record, checked its next node, waited for lease expiry and started a fresh process with the same directory. Each asserted the same run, task and Omega workflow, exact resumed checkpoint in the audit, one worktree, one candidate commit, a single publication ref, a single draft effect and completed state. One sample from the draft case: run `48383a59-646f-4af6-859f-8d57f4a9ad59`, task `c7250393e490d7adde9e3d3d94faa528a48c00aea9d510c1cd72cff81c1c8289`, Omega `workflow_run_4cfaf1c2-2ed3-480c-89b9-576e978e2ec7`.

| Interruption | Observed on restart |
| --- | --- |
| During repair after worktree creation | Existing clean checkout reused; only the unfinished repair resumed. |
| After commit, before acknowledgement | Candidate adopted; no second commit. |
| During verification | Same commit checked; no second repair or commit. |
| After publication | Local publication ref adopted; no second ref write. |
| After draft creation | Existing draft record adopted; no duplicate. |

The harness uses real Omega, SQLite, OS process termination, Git worktrees and commits **only in temporary repositories**. Deterministic file edits, local verification receipts, a local Git ref and an exclusive draft file stand in for Tirion, hosted checks, push and PR creation. Test directories are removed at teardown. The SIGTERM handler was exercised separately in process. At that checkpoint there was no live writer. The subsequent demonstration above used a new authorization and a new task; no Phase 3 task was enrolled or replayed.
