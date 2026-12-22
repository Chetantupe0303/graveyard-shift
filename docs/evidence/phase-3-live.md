# Phase 3 live integration — 18 December 2026 UTC

**Decision: accepted for the Phase 3 five-role orchestration milestone, not unattended delivery.** The [implementation plan](../IMPLEMENTATION_PLAN.md) requires five typed Omega roles, checkpointed lifecycle, durable task IDs and handoff tests. All five roles ran live through the publication approval boundary. The original operator-controlled run remains `NEEDS_APPROVAL / publication_required`; it was not rewritten as `COMPLETED`. Candidate publication and verification were separate, as detailed below. This is not proof of the strict automatic CE path, crash recovery or merge readiness.

## Target and authorization

The existing foundation route returned no eligible finding. The owner authorized a new isolated demonstration in `Chetantupe0303/nightguard-demo`, one restricted host run, and conditional publication to the same draft. The owner opened draft #2, `demo/phase3-s7773` → `main`. No production branch, workflow, test, quality profile or gate was changed. `gh` was unavailable; Git operations used Git, and NightGuard used its existing bounded public Octokit and SonarCloud adapters, not SonarQube MCP. The previously accepted draft #1 was not replayed.

- Protected base `6a5c9dcac4f188cd5692337a8c8efd83dd784aff`. New diagnostic seed `fe6f65a66e6f9c6c083f03d13ed62eaa8ae6c29b` differed only at `packages/shared/src/index.ts:10`. The seed tree matched the reviewed Phase 2 example. Real PR scan `ERROR`, one open MINOR `typescript:S7773` code smell `AaKImRgmxaliKM4HHosi`.
- NightGuard run `3774b954-aff0-40a7-b4f6-c28fb058e627`, task `8b18d79addf6981f3d03e7bbc927e6cd98a98db23c46c38876c56f9e6e652f9d`. Deterministic SHA-256 over project, base, PR, seed and finding matched across the initial selection, persisted request, claim, branch and independent reopens. Local repair branch `nightguard/<task>` in the isolated worktree. Private SQLite, attempt and digest files under ignored `runs/` are not publication artifacts.

## Live handoffs

Built Phase 3 API calls, not test fixtures. Omega 1.4.2, `defineHarness` processes, typed workflow tool steps, synchronous SQLite checkpoints and durable tool journal. Each row identifies a real supervised process; intake itself is not another agent.

| Time | Role and result | Omega process suffix (`agent_process_`) |
| --- | --- | --- |
| 10:02:43 | Scout: DISCOVERED | `78d2fc31-572d-4ec5-b883-e8f3a4720e71` |
| 10:02:48 | Risk: TRIAGED, low-risk, one-file finite-check plan | `1931c0b1-c8f7-4545-94cc-6990520c46ee` |
| 10:02:48 | Risk: NEEDS_APPROVAL, operator required | `6c91a292-547b-4f66-89fe-a1ad0d09dc5d` |
| 10:03:55 | Risk: PLANNED after approved intake | `43243abc-b941-4ffd-8550-528d893c4a36` |
| 10:04:10 | Risk: REPAIRING after LOW model assessment | `12d9945c-2ee1-4e09-b001-6dc494e07307` |
| 10:04:32 | Tirion: REPAIRED | `53d55c69-9bfa-44ec-a9cd-7bb03b4b74cf` |
| 10:04:37 | Verifier: VERIFYING, independent receipt and finding check | `64387cd2-bce7-453f-93d6-be41359e6d61` |
| 10:04:37 | Delivery: NEEDS_APPROVAL, report prepared; no autonomous publication | `104b977e-8d06-4abc-93b5-8fe2cbdefd16` |

1. `start` without an approval callback: `workflow_run_c79060db-728b-4cdc-8708-a887ef11e88d`, last checkpoint `workflow_checkpoint_5d9b081c-12f8-4e6c-b057-b75778b38a38`. `inspectTask` in another process reopened 10 checkpoints. Wrong-run `approvePlan` rejected; no attempt file, worktree, prompt or repair. Seven journal entries included four pass-through nodes: a succeeded tool record is not proof of an external effect.
2. `approvePlan` bound to the approved run, task, branch, parent, issue, base and three requests: `workflow_run_374944d7-970c-40ad-84d5-0451dd224dc7`, checkpoint `workflow_checkpoint_d956b937-1a0a-42d2-ad0d-0c2f9264e2a6`. The restricted saved-subscription Tirion assessment, probe and proposal exited 0 in 11,249 / 8,600 / 6,444 ms. Required worker sandbox, denied tools, ephemeral sessions. A fresh process reopened 8 checkpoints for this workflow and 12 distinct successful journal keys across both workflows. Approval replay rejected. The reservation contained the same run ID. Receipt `755797041e4361edcef8de21f3d167f5441b14e20960faeedbf7848a895efc08` matched the independently verified `Number.isFinite` change.

## Separate lint correction and conditional publication

Typed ESLint found `no-useless-assignment` at line 5 in both the seed and initial proposal. Publication stopped. The owner separately authorized one additional Tirion proposal to fold the initializer into `const`, not a retry of the repair. The supervised tool-free process `agent_process_6803c49f-4df0-4b23-840d-045a05884272` exited 0 in 7,109 ms; its separate journal operation `initializer` under `approved-supplement` succeeded at 10:09:54. The two-step exact-source verifier preserves the first receipt and additionally requires `c05b4e92ebb2be6729d11c4dbcfc57f157577ec00e1733ed7e5d086ce223dba3` for this combined change.

`git diff --check`, independent review (one file, +2/−3, exactly the two authorized transformations), strict TypeScript, identical type-aware ESLint rules (0 errors/warnings), 3/3 demo tests and 100% line/function/branch coverage passed. The initial compiler invocation used an unsupported `--ignoreConfig`; the explicit source check passed without that option. `verifyDemoCommit` rechecked the parent, receipts, candidate blob and tests. Git fast-forwarded draft #2 to `db11ef20c8509b2883da1a1bcf64afe3240b6c68`; `git ls-remote` matched its branch and PR ref, unchanged main and unchanged draft #1 at `4141497ab6b1b51c90112660aca46f7a4712630a`. No merge or product commit.

Regression checks were required by the isolated Phase 3 branch binding and then the separate receipt contract. `pnpm.cmd check` passed after each change (181 then 183 tests, 10 files, strict types, zero-warning lint and build; latest 96.42% statements, 94.46% branches, 98.44% functions, 99.86% lines). These results do not stand in for the live trace. Node reported experimental SQLite support. Reopen checks are not Phase 4 failure injection.

## Candidate and persistence evidence

- The owner inspected signed-in Scanner Context for successful CE task `AaKIpo9EsHh71aiLzemY` on `Chetantupe0303_nightguard-demo`, submitted 10:15:46 UTC and finished 10:15:48 UTC. Reported `sonar.scm.revision=db11ef20c8509b2883da1a1bcf64afe3240b6c68` matches exactly. Public `ce/task` returned 404 at 10:16:37 UTC. This is operator evidence, **not** a machine-verified CE task or analysis ID. No manual value was injected into `verifyDelivery` or an Omega success state.
- A supplemental, read-only Omega observation wrapper on a separate thread failed in its verifier (`workflow_run_530c8d6c-450d-454e-b39b-caead8149843`, checkpoint `workflow_checkpoint_09219f87-a827-4d08-aa2a-98a8a7ab7b46`). Its journal retains the failure; the underlying cause was not identified. The wrapper is not the production five-role workflow and did not establish candidate verification.
- At 10:19:39 UTC direct calls to the production `verifyDemoCommit`, `current`, `pullAnalysis`, `checks`, `requireResolution` and Delivery `reconcile` functions completed the independent reads. Draft #2 and the protected base matched before and after. [Actions 50273987013](https://github.com/Chetantupe0303/nightguard-demo/actions/runs/50273987013): Foundation `155063163149`, gate `155063349752` and Sonar app `155063869840` succeeded at the exact head. [PR scan](https://sonarcloud.io/dashboard?id=Chetantupe0303_nightguard-demo&pullRequest=2) stable at 10:15:17 UTC, gate `OK`, issue `AaKImRgmxaliKM4HHosi` explicitly `FIXED`. The scan and task fit the 10:15:00–10:15:57 UTC gate job. No rerun of CI or the repair worker. No automated post-publication completion claim.
- At 10:20:34 UTC a new process revalidated all 12 runtime journal payloads through the production frame schema, identity and transition checks, matched both stored outputs to journal frames and reopened the 10 and 8 checkpoints. Five distinct supervised roles were present, excluding intake. The two original threads of evidence (runtime and supplemental activity) remain distinct from the failed optional observation. Do not replay the approved plan or recreate this task. Phase 4 needs new authorization.
