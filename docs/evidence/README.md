# Evidence register and publication policy

## Phase 1 acceptance — 17 December 2026 (UTC)

[Repository metadata](https://api.github.com/repos/Chetantupe0303/graveyard-shift): public, default `main`, created `2026-12-17T09:54:19Z`. The accepted revision is the merge, not the initial commit or PR head.

| Stage | Exact revision | Observed result |
| --- | --- | --- |
| [PR #1](https://github.com/Chetantupe0303/graveyard-shift/pull/1) | `724c3b08c3f698539adef52a720673e8ed85262a` | [Foundation](https://github.com/Chetantupe0303/graveyard-shift/actions/runs/50104015841/job/154482900588), [gate job](https://github.com/Chetantupe0303/graveyard-shift/actions/runs/50104015841/job/154483192128) and [Sonar PR analysis](https://sonarcloud.io/dashboard?id=Chetantupe0303_graveyard-shift&pullRequest=1) successful. [Head checks](https://api.github.com/repos/Chetantupe0303/graveyard-shift/commits/724c3b08c3f698539adef52a720673e8ed85262a/check-runs) identify PR #1 and base main. |
| [Merged main](https://github.com/Chetantupe0303/graveyard-shift/commit/84ab1985dc0027eb4093b7570fbb49863b00c1a1) at 16:53:56 | `84ab1985dc0027eb4093b7570fbb49863b00c1a1` | [Push workflow #3](https://github.com/Chetantupe0303/graveyard-shift/actions/runs/50106759647) succeeded in 1m 29s. [Merge checks](https://api.github.com/repos/Chetantupe0303/graveyard-shift/commits/84ab1985dc0027eb4093b7570fbb49863b00c1a1/check-runs) show all three checks completed successfully at this SHA. |

- [Foundation checks](https://github.com/Chetantupe0303/graveyard-shift/actions/runs/50106759647/job/154492698867) completed at 16:54:28, [SonarCloud Code Analysis](https://github.com/Chetantupe0303/graveyard-shift/runs/154493690678) at 16:55:19 with `Quality Gate passed`, and [SonarQube quality gate](https://github.com/Chetantupe0303/graveyard-shift/actions/runs/50106759647/job/154493053209) at 16:55:28. GitHub IDs are not Compute Engine task IDs. No separate analysis ID was captured at that time.
- New code: zero new issues, zero hotspots, 0.0% coverage and duplication on CI/documentation changes. Not an overall coverage or existing-issue result. `HEAD`, `main`, `origin/main` and GitHub main agreed before the documentation edits. No tree differences between `724c3b0` and `84ab198`; the 15-test result was reused.
- [Public branch response](https://api.github.com/repos/Chetantupe0303/graveyard-shift/branches/main): protected, enforced for everyone, one required GitHub Actions context (`SonarQube quality gate`, app `15368`). The [ruleset endpoint](https://api.github.com/repos/Chetantupe0303/graveyard-shift/rules/branches/main) returned `[]`, not a description of classic protection. The [workflow](../../.github/workflows/ci.yml) runs the gate with `always()` and rejects a failed prerequisite before privileged steps. No intentional remote failure or bypass experiment was performed.
- [Scanner warning](https://api.github.com/repos/Chetantupe0303/graveyard-shift/check-runs/154493053209/annotations): GPG signature verification was skipped. An action pin is not verification of the downloaded scanner. Keep this open for a separately reviewed change. The [detailed protection endpoint](https://api.github.com/repos/Chetantupe0303/graveyard-shift/branches/main/protection) returned 401 without authentication. Reconfirm settings before delegating writes. See the [historical handover](../PHASE_2_HANDOVER.md).

## Historical baseline — 17 December 2026

- Public [initial commit](https://github.com/Chetantupe0303/graveyard-shift/commit/63de3722b53b6357f20545a5d6c394d6d24b78d2) on `main`: `63de3722b53b6357f20545a5d6c394d6d24b78d2`. The local secret scan processed all 25 proposed files with no actionable findings. Git's ignore rules matched all 18 tested private/generated paths.
- [CI #1](https://github.com/Chetantupe0303/graveyard-shift/actions/runs/50086598423): the [first scanner job](https://github.com/Chetantupe0303/graveyard-shift/actions/runs/50086598423/job/154421598253) exited 3. The owner identified concurrent Automatic Analysis and CI analysis, disabled Automatic Analysis and reran the workflow without changing code or gate criteria.
- Observed rerun: **Success** (58 s), [Foundation checks](https://github.com/Chetantupe0303/graveyard-shift/actions/runs/50086598423/job/154430624833) and [SonarQube quality gate](https://github.com/Chetantupe0303/graveyard-shift/actions/runs/50086598423/job/154430530157) both successful. One warning: scanner GPG signature verification was skipped. This is not a signature-verification pass.
- [SonarQube Cloud main](https://sonarcloud.io/dashboard?id=Chetantupe0303_graveyard-shift&branch=main) displayed **Passed** and linked to the full commit above. New Code showed zero new issues and insufficient lines for coverage. Local unit coverage is not a Cloud coverage result. The dashboard is a moving link: check the linked revision before relying on it.
- [Branch configuration](https://api.github.com/repos/Chetantupe0303/graveyard-shift/branches/main) initially showed protection enabled for everyone with only `SonarQube quality gate` required. Three passing branch checks do not establish three enforced rules.

This evidence is for the foundation only. It is not a repair, unattended shift, recovery demonstration or candidate analysis.

The owner reports classic protection requiring PRs and up-to-date branches, no bypass, no forced pushes or deletions, and no mandatory reviewer for solo development. The public API confirmed the status check and enforcement level, but the detailed protection endpoint returned 401 without authentication. These settings are not independently verified in full.

## Phase 2 — 18 December 2026

[Demo draft #1, S7773](phase-2-s7773.md) — accepted using automated candidate checks and owner-verified task context. The separate CE API lookup returned 404.

## Phase 3 — 18 December 2026

[Live five-role handoffs and draft #2](phase-3-live.md) — orchestration milestone accepted. Includes journal and checkpoint validation, approval controls, operator-confirmed CE context, separate automated candidate reads and the failed supplemental observation.

## Phase 4 — 18 December 2026

[SQLite leases and five isolated process-kill cases](../PHASE_4.md) and [live recovery on draft #3](phase-4-live.md). Recovery accepted; interrupted repair and push adopted on the original workflow. Includes the fail-closed conflict, operator review and pending CE verification.

## Phase 5 — accepted for engineering scope, 18 December 2026

[Acceptance and limits](phase-5.md) · [Operator protocol](../PHASE_5.md). Real SQLite and Omega, controlled providers and clock. No real grant, live shift or qualifying autonomous runtime.

## Phase 6 — local implementation, 18 December 2026

[Journal, reports, authenticated local API and validation](../PHASE_6.md). Fastify injection, durable event projections and reconnect tests used controlled inputs, not a live shift. Evidence export is private by default.

## Phase 7 — local dashboard, 19 December 2026

[Dashboard controls, test evidence and limitations](../PHASE_7.md). The historical inspector projects the reviewed Phase 3 and Phase 4 records above; the shift monitor uses authenticated SQLite snapshots and SSE. Simulated browser checks are not submission runtime or current remote checks.

## Phase 8 — local tests and fixes, 19 December 2026

[Product draft #2 at `5e28266d`: owner-observed passing CI and Sonar checks, independently verified refs, local regressions and remaining gates](../PHASE_8.md). [Disposable Compose rehearsal passed twice](../PHASE_8.md#docker-compose-local-rehearsal--passed-19-december-2026). Independent hosted checks, current main gate, fresh live integration and recovery remain separate from the owner report.

[December 20 supervised trials](../PHASE_8.md) cover different demo drafts (#5 and #6). The [product CI run](https://github.com/Chetantupe0303/graveyard-shift/actions/runs/50646775680) and [PR #2 analysis](https://sonarcloud.io/dashboard?id=Chetantupe0303_graveyard-shift&pullRequest=2) later passed at `c4acebaedd4742b07622d6517994dcdf8bba4468`, not the integrated release.

## Phase 9 — December 21–22, 2026

[Sanitized timestamped log](nightguard-2026-12-21-097ea73f-run-log.csv) · [Morning report and host limitations](nightguard-2026-12-21-097ea73f-morning.md). 78 distinct Omega workflows, 390 checkpoints, 74 consecutive observations in the conservative unattended segment. No overnight repairs. A separate December 20 trial had one unconfirmed observation and did not exit cleanly; no time from it is counted here.

## Handling future evidence

Keep raw JSONL in ignored `runs/`. After review, add a small Markdown index per run with UTC start/end, tool versions, repository, run/task IDs, base and candidate SHAs, analysis IDs, links to checks and PRs, and sanitized excerpts or artifact links. Separate fixtures from live artifacts. Include errors, missing observations and decisions, not only successes.

Before publication remove tokens, headers, local usernames, private paths, prompts containing source and unrelated content. Inspect the actual staged diff. Never publish raw session exports or upload the entire runs directory.
