# NightGuard AI implementation plan

`MASTER_PROMPT.md` governs the product. The foundation was accepted at `84ab198` on December 17, 2026. The [Phase 2 handover](PHASE_2_HANDOVER.md) preserves that point in time. The modular TypeScript application and the [Dec 21–22 watch](evidence/nightguard-2026-12-21-097ea73f-morning.md) came later. See [architecture](ARCHITECTURE.md) and [release gates](HACKATHON_COMPLIANCE.md). Each commit and publication requires separate approval.

## Phase 0 — establish facts and boundaries

Acceptance: inspect the checkout, toolchain, authentication prerequisites, actual package exports, supported CLI and Cloud plans. Distinguish successful probes from untested integrations.

Local observations (17 December 2026):

- Windows PowerShell 5.1; Node v22.23.2, Git 2.54.0.windows.1, npm 10.9.8. `pnpm.cmd` resolves to 9.15.9 ahead of another 12.29.0 installation. Use the pinned command rather than changing execution policy (`pnpm.ps1` was blocked).
- Initially only `.git` and the specification, unborn `main`. Fetch and push URL: `https://github.com/Chetantupe0303/graveyard-shift.git`. `git ls-remote --symref origin HEAD refs/heads/main` returned exit 0 and no refs. This does not prove write permissions or public visibility. Do not rename or publish without approval.
- [Tirion](https://www.tirioncode.com/) 0.5.0.983+a793bae22837. Installed `--help`, `tirion config validate` and bundled `docs/external/reference/cli.md` and `automate/headless.md` confirm `--prompt`, `--format result-json`, `--timeout` and `--prompt-permission-mode fail-on-ask`. The nested sandbox refused workspace creation; a normal-context, ephemeral ask-mode probe returned `NIGHTGUARD_OK`, exit 0, zero tool calls. This proves headless text output, **not** editing or repair isolation. Requires a configured provider.
- Global `@future-agi/omega` CLI 1.4.2. `omega.cmd auth status` indicated two configured providers, not that either key works. Do not copy the CLI store. Its global installation did not resolve the three standalone libraries. Pinned `@future-agi/omega-core`, `@future-agi/omega-sdk` and `@future-agi/omega-memory` to 1.4.2 to match the CLI. Direct Node imports exposed 6,680, 34 and 1,468 values respectively. The installed SDK re-exports `runAgent` from core; `defineHarness` is a value, while `defineAgentProcess` is a handle method. Core's `subagents` subpath exports `CommandSubagentRunner`; declarations include argument arrays, working directory, environment and timeout. No model or worker was run through Omega. `omega.cmd subagent run --help` describes task input on stdin; test Tirion `--prompt -` with a controlled worktree before relying on this pairing.
- No `SONAR_TOKEN`, `SONAR_PROJECT_KEY`, `SONAR_ORGANIZATION`, `GH_TOKEN` or `GITHUB_TOKEN` in the inspected process. This says nothing about remote secrets. GitHub Actions supplies its own limited token; later delivery needs separate least-privilege access restricted to an authorized repository (contents and pull requests as needed, checks read, no administration or workflow writes).

### Documentation and design constraints

[Omega upstream](https://github.com/future-agi/omega), [SDK export reference](https://docs.futureagi.com/docs/omega/reference/sdk-api/) and [cookbook](https://docs.futureagi.com/docs/omega/cookbook) are separate from the installed version. The reference identified source revision `bc8e9df8d99e`. The following upstream example excerpts are **v1.0.1** design references, not executed tests of the installed version:

- [39](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/39-crash-safe-workflow/index.mjs): compare completed and next nodes on resume; count actual effects, not only successful steps.
- [41](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/41-nightly-scheduled-agent/index.mjs): separate due/queued epochs from draining work; avoid duplicate scheduling.
- [45](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/45-triage-handoff-desk/index.test.mjs): test both denied and allowed escalations. [46](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/46-planner-solver-verifier-team/index.mjs): separate planning, solving and independent verification.
- [52](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/52-supervise-cli-subagents/index.mjs): inspect `@future-agi/omega-core/subagents`, constrain child environment, reconcile stale deliveries. [53](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/53-delegated-worker-admission/index.mjs): distinguish admission, checks and review; do not adopt automatic merging.
- [54](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/54-ci-release-gate/index.mjs): exercise negative gates as well as successful promotion. Omega gates do not replace Sonar.

[Cloud plans](https://docs.sonarsource.com/sonarqube-cloud/administering-sonarcloud/managing-subscription/subscription-plans), [branch analysis](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/branch-analysis/branch-analysis) and [PR analysis](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/pull-request-analysis): The owner confirmed the Free plan. Use a feature branch and a draft PR targeting `main`, not standalone feature-branch analysis. [PR #1](https://github.com/Chetantupe0303/graveyard-shift/pull/1) demonstrated pre-merge analysis for this project. Confirm support separately for any other target. If no matching pre-merge result is available, leave the PR blocked. No paid upgrade, main-only fallback or bypass.

## Phase 1 — reproducible foundation

- Private pnpm workspace, pinned dependencies and lockfile, strict Node ESM TypeScript. `packages/shared` owns validated non-secret configuration. `tests/unit` covers valid and rejected inputs; `tests/integration` checks real Omega modules without calling a model. Build only implemented code, not a pretend server or worker.
- `.github/workflows/ci.yml` and `sonar-project.properties`: [GitHub Actions analysis](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/ci-based-analysis/github-actions-for-sonarcloud), read-only checkout, frozen install, typecheck, lint, coverage, build and required quality gate. Never execute a fork with a privileged token.
- Acceptance: ignored private files and trackable template, reproducible frozen install, `pnpm.cmd check`, LCOV and loadable production output, checked workflow syntax. Remote acceptance separately requires observed Actions success, a matching green main gate and enforced branch rules. See README for operator steps.

### Phase 1 acceptance checklist — 17 December 2026

Accepted for the CI foundation only. The [evidence register](evidence/README.md) records exact revisions and public evidence.

- [x] Public repository, frozen dependencies, strict TypeScript workspace, non-secret template and sensitive-path exclusions. The initial review checked 18 ignore cases and 25 files.
- [x] Type check, lint, unit and Omega package contract tests, LCOV, build and compiled configuration validation passed on the same tree as the merge, not a separate rerun.
- [x] PR #1 passed both Actions jobs and Sonar's own check at `724c3b0`. The clean pre-documentation checkout, tracking ref and public main matched `84ab1985dc0027eb4093b7570fbb49863b00c1a1` with zero divergence.
- [x] [Post-merge CI #3](https://github.com/Chetantupe0303/graveyard-shift/actions/runs/50106759647) and [all three checks](https://api.github.com/repos/Chetantupe0303/graveyard-shift/commits/84ab1985dc0027eb4093b7570fbb49863b00c1a1/check-runs) passed. The required Sonar job fails if Foundation fails; Foundation is not independently required by name.

### Verification scope

- **Passed locally:** `pnpm.cmd install --frozen-lockfile --ignore-scripts` (two workspace projects); `pnpm.cmd check` (TypeScript 5.9.3, ESLint 10.17.0 with zero warnings allowed, Vitest 5.1.2, production build). After correcting two initial lint failures, 14 unit cases and one Omega export contract passed. V8 reported 100% lines, statements, functions and branches for the single shared source file only. LCOV contained 6/6 instrumented lines. The built validator accepted non-secret example identifiers, and declarations were present.
- **Static checks only:** parsed workflow YAML and asserted triggers, read-only permission, job dependency and six immutable action references. Git status showed the blank template but not build, coverage or dependency output. No credential files were created.
- **Remote build and main gate passed:** [CI #1](https://github.com/Chetantupe0303/graveyard-shift/actions/runs/50086598423) succeeded on rerun; the [SonarQube main dashboard](https://sonarcloud.io/dashboard?id=Chetantupe0303_graveyard-shift&branch=main) linked to revision `63de3722b53b6357f20545a5d6c394d6d24b78d2` with gate Passed. See [evidence](evidence/README.md) for the initial failure, remediation and warning.
- **Open limitations:** The scanner skipped GPG verification. Verify trusted signing material separately. Owner-only protection settings remain owner-reported; no bypass test was attempted. Require strict PR protection, no workflow writes or bypass and independent exact-candidate checks even where no second human approval is enforced by GitHub.

## First real integration milestone — Phase 2, accepted 18 December 2026

[Candidate-specific acceptance](evidence/phase-2-s7773.md) combines automated PR verification with owner-verified task context. The CE API evidence path remains unverified. [Phase 3 local implementation and tests](PHASE_3.md) and the [subsequent live demo run](evidence/phase-3-live.md) were separately authorized. Phase 3 orchestration accepted 18 December 2026. [Phase 4 local implementation and isolated testing](PHASE_4.md) were subsequently authorized. [Live Phase 4 recovery accepted 18 December 2026](evidence/phase-4-live.md) for recovery and reconciliation only. Draft #3 remains ineligible for merge; automatic CE task verification was not demonstrated.

Original acceptance criteria:

After approval and passing prerequisites: authorize one JS/TS repository and identify its default branch and base SHA. Read one real low-risk finding through a validated Sonar adapter. Have Omega supervise a bounded Tirion invocation in a dedicated worktree. Review the diff independently; reject protected paths, weakened tests, oversized changes or failed checks. Only after local verification and explicit publication approval, create or reconcile **one** draft PR targeting `main`. Verify both GitHub jobs, Sonar task, PR identity, current head SHA and gate. Re-read the head after waiting; invalidate evidence on any change. Confirm issue resolution where supported. Never auto-merge. Negative acceptance: failed local verification means no publication; missing, stale, skipped or failed remote evidence leaves the draft blocked. Retain a sanitized trace and links.

## Later phases — milestones and remaining plan

[Phase 5 accepted for scheduling, budgets and security policy](evidence/phase-5.md), 18 December 2026. The [monitor](PHASE_5.md) plans by default; an independently preauthorized single-plan repair stops before publication. No live grant or qualifying shift was performed. Phase 9 remains the genuine runtime gate.

[Phase 6 local reporting and observability](PHASE_6.md) met the local exit criteria. The [Phase 7 React/Vite console](PHASE_7.md) passed local acceptance on 19 December 2026 (323/323 tests, 99.00% workspace line coverage, managed Chrome desktop/tablet/mobile checks). It adds no unattended hours, live repair authorization, deployment or publication. [Phase 8 local testing and fixes](PHASE_8.md) were subsequently authorized. Local checks passed (329/329 plus Playwright and two disposable Compose rehearsals); current product CI/Sonar and live/remote acceptance remain outstanding. This was the status on December 19. A separate one-window authorization later covered the [Phase 9 read-only watch](PHASE_9.md), not a new repair, rerun or publication.

| Phase | Scope and exit evidence |
| --- | --- |
| 3 | Five typed Omega roles: scout, risk, Tirion, verifier, delivery. Checkpointed lifecycle with durable task IDs and handoff tests. |
| 4 | SQLite reconciliation, leases, recovery and kill tests during repair, after commit, during verification, after push and after PR creation. No repeated completed effects. |
| 5 | One-shot, continuous and scheduled worker, bounded retries, budgets, network and path policies; prove safe idle and shutdown behavior. |
| 6 | Persisted JSONL events, health, metrics, Fastify APIs and honest JSON/Markdown morning reports. |
| 7 | Accessible React/Vite dashboard with real SSE data, reconnect and empty/error states. |
| 8 | Contract, security, recovery, integration and Playwright end-to-end suites, plus live recovery demonstration. |
| 9 | Real 7–8 hour authorized shift with at least six uninterrupted unattended hours. |
| 10 | Reviewed evidence, reproducible setup, feedback and ≤3-minute demo per [compliance register](HACKATHON_COMPLIANCE.md). |
