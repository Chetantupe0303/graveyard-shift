# NightGuard AI — Phase 2 handover (historical)

> Archived instructions and evidence as of December 17. This is not the current feature inventory or an authorization. For the integrated application see the [README](../README.md) and [current evidence](evidence/README.md).

**Checkpoint: 17 December 2026. Phase 1 foundation accepted. Phase 2 is not started.** This document is not permission to implement, commit, push, open a PR, merge or change settings. Obtain a new instruction from the owner. Earlier approvals applied to the initial commit and PR #1 only.

## Where to resume

- Repository: [Chetantupe0303/graveyard-shift](https://github.com/Chetantupe0303/graveyard-shift), local folder `nightguard-ai`. PR #1 merged into `main` at `84ab1985dc0027eb4093b7570fbb49863b00c1a1`. Local and live refs matched, clean before the documentation update. The handover and three related Markdown edits were prepared locally **after** the merge; they are not part of the tested SHA.
- Read [MASTER_PROMPT.md](../MASTER_PROMPT.md) completely, then [AGENTS.md](../AGENTS.md), [SECURITY.md](../SECURITY.md), the [implementation plan](IMPLEMENTATION_PLAN.md), [evidence register](evidence/README.md) and [compliance checklist](HACKATHON_COMPLIANCE.md). The owner chose feature branches and approved draft PRs targeting `main` on the Free plan. No standalone branch scan or paid plan is required for this demonstrated path.
- Existing code: `packages/shared/src/index.ts` validates non-secret Sonar identifiers with Zod; `scripts/check-sonar.mjs` loads the compiled library. `tests/unit` and `tests/integration` cover identifiers and installed Omega exports. There is no runnable repair command, worker, API, dashboard or recovery engine.

## Start a fresh Tirion session

Open Windows PowerShell in the original checkout. Run each line separately; stop on an error. This preflight does not change Git history or install anything.

```powershell
Set-Location "$HOME\Nightshift\nightguard-ai"
git status --short --branch --untracked-files=all
git rev-parse HEAD refs/heads/main refs/remotes/origin/main
git ls-remote --symref origin HEAD refs/heads/main
tirion
```

If the four documentation edits are still local, preserve them. Do not stage them with a repair, reset the checkout, overwrite them or assume a new clone includes them. If refs differ from each other or the recorded checkpoint, reconcile with the owner and verify CI and Sonar for the actual new base before implementing. No previous green result transfers to a different SHA.

When ready to authorize **local Phase 2 only**, paste this into the new Tirion session:

```text
I authorize local Phase 2 work only. Read MASTER_PROMPT.md in full, AGENTS.md,
SECURITY.md and docs/PHASE_2_HANDOVER.md, then the linked plan and evidence.
Preserve uncommitted documentation. Check the current main SHA against its
own Actions and Sonar results. Reuse verified Phase 1 facts; no broad setup redo.
Before editing, state the objective, files, installed APIs and acceptance tests.
Confirm the authorized JS/TS target repository, Sonar project, allowed paths,
provider budget and permissions with me if not supplied. Use an isolated local
feature branch/worktree for implementation and a separate worktree for the repair.
Build one real low-risk Sonar issue → Omega-supervised Tirion repair → independent
verification → draft PR flow. Start read-only. Do not fabricate a finding or live
success. Stop before any commit, push, PR creation/update or settings change and
request my explicit approval. Never merge, bypass protections or start Phase 3.
Report actual checks, blockers and sanitized evidence. Never ask me for tokens in chat.
```

## Verified integrations and limits

| Component | Verified | Still to prove |
| --- | --- | --- |
| Local toolchain | Node 22.23.2, pnpm 9.15.9, strict TypeScript, ESLint, Vitest/V8 and build. 14 unit tests and one import contract passed on the PR tree, identical to the merge tree. | The coverage number applies only to the small shared module. Expand build, lint, typecheck, test and Sonar scope as real packages are added. |
| Tirion | `0.5.0.983+a793bae22837`: one ephemeral ask-mode response, zero tool calls. | No editing test or Omega-launched repair. The nested sandbox previously refused workspace creation. Do not relax the sandbox or grant unrestricted permissions. |
| Omega | Official `@future-agi/omega-core`, `omega-sdk` and `omega-memory` 1.4.2 are pinned as root development dependencies. `runAgent`, `defineHarness`, `CommandSubagentRunner`, `FileDurableRunStore` and `FileMemoryStore` import successfully. | No live orchestration, provider connectivity, durable replay or CLI pairing proved. Verify installed declarations and packaged runtime dependencies before using them; `defineAgentProcess` is a handle method. |
| GitHub / Sonar | [PR #1](https://github.com/Chetantupe0303/graveyard-shift/pull/1) head `724c3b0` and [merged main](https://github.com/Chetantupe0303/graveyard-shift/actions/runs/50106759647) each passed all three checks on their own SHA. Automatic Analysis was disabled by the owner in favor of CI. | No automated PR delivery yet. The owner opened the draft manually. CI credentials are not local worker credentials. A pass does not prove that a particular issue was fixed. |

Sonar organization `chetantupe0303`, project `Chetantupe0303_graveyard-shift`. Keep `SONAR_TOKEN` in Actions secrets; never copy it into source, prompts, logs or a worker. If direct Sonar tools are needed, add SonarQube under `/config mcp-servers` in Tirion; no connection was verified here. Use separately authorized, least-privilege access for live adapters. No token is needed for local foundation tests.

**Protection boundary:** GitHub requires the Actions `SonarQube quality gate` job for everyone. [CI](../.github/workflows/ci.yml) explicitly fails that job on a non-successful dependency; GitHub does not separately require `Foundation checks`. Verify the owner-only controls under **Settings → Branches → main → Edit** before giving a worker write access: required PR, current base, no bypass, no force pushes or deletions. Mandatory human approvals are intentionally off for solo work. No live negative protection test was attempted. The [scanner warning](https://api.github.com/repos/Chetantupe0303/graveyard-shift/check-runs/154493053209/annotations) about skipped GPG verification remains open; do not treat the action pin as a scanner signature check.

## Phase 2 target and acceptance tests

Keep a modular TypeScript monolith. The following are proposed responsibilities, **not existing modules**. Add only what the first real repair needs. Reserve five-role orchestration, full Omega checkpoint/replay plus SQLite reconciliation, scheduling, reporting, Fastify, React/Vite and overnight demonstrations for the later phases in the plan.

1. **Discovery:** validate one allowlisted repository, default branch, immutable base and corresponding Sonar project. Build typed, paginated, filtered Sonar reads under `packages/integrations/sonar`. Validate external data and task, analysis, issue and revision identities. No eligible finding means an honest no-work result, not a synthetic issue. Ask for another authorized target if needed.
2. **Admission and execution:** in `packages/policy`, bound allowed paths, diff size, cost, attempts, time and output. Treat repository and issue text as data. Use real Omega supervision with `packages/integrations/tirion`, an isolated repair branch/worktree, minimal child environment, controlled network, argument arrays and bounded stdin. Confirm `--prompt -`, `--format result-json`, `--prompt-permission-mode fail-on-ask` and timeout semantics against installed help. Prove a safe invocation before attempting an edit. Capture redacted exit status, duration and diff, never arbitrary command strings.
3. **Independent verification:** reject path escapes, edits to workflows, tests that hide failures, policy/auth/deployment changes, suppressions or weakened thresholds. Run the authorized target's real checks and the NightGuard suite. Test denied inputs, subprocess failure and timeout, malformed responses, no-op diffs, regression and retry behavior. Keep fixtures separate from live evidence.
4. **Delivery:** use a validated Octokit adapter under `packages/integrations/github`. Reconcile existing branches and PRs before retrying, including after rate limits or ambiguous writes. With separate owner approval, publish at most one same-repository draft targeting `main`. Record run/task IDs, issue, explanation, rationale, risk, files, checks and pending gate honestly. Fork PRs are blocked by this workflow.
5. **Exact candidate:** require successful `Foundation checks`, `SonarQube quality gate` and Sonar's own `SonarCloud Code Analysis` from the correct apps for the current PR head, project and base. Match the Sonar task/analysis and verify issue resolution where supported. Re-read the PR head and base after waiting. Reject missing, stale, skipped, cancelled, failed, mismatched or ambiguous evidence. Never substitute a merge ref or an older main result. Keep the draft blocked on uncertainty; no auto-merge. Record sanitized evidence and links before claiming success.

### Checks after authorized changes

Use `.cmd` shims; do not change Windows execution policy. In a **fresh** implementation worktree, start at its root with `pnpm.cmd install --frozen-lockfile --ignore-scripts`. For changes in an already prepared worktree:

```powershell
pnpm.cmd check
git diff --check
git status --short --branch --untracked-files=all
```

`check` runs type checking, lint, coverage tests and build. Run new adapter and end-to-end tests as they become available and report what was actually exercised. Stop for authorization before publication. A passing fixture or import test is not the Phase 2 milestone.
