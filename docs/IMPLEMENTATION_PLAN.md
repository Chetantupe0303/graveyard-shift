# NightGuard AI implementation plan

`MASTER_PROMPT.md` governs the product. Only Phases 0 and 1 are authorized. This is a modular TypeScript monolith; create workspaces when they have real responsibilities rather than adding empty agents, endpoints or UI. No overnight execution is available at this stage.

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

[Cloud plans](https://docs.sonarsource.com/sonarqube-cloud/administering-sonarcloud/managing-subscription/subscription-plans), [branch analysis](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/branch-analysis/branch-analysis) and [PR analysis](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/pull-request-analysis): Free supports main branch analysis only and limits PR analysis to merges into main. Do not assume pre-PR analysis or OSS entitlement just because the repository is public. The plan comparison lists a separate OSS option with branch and PR analysis. Verify the actual organization, plan, region and analysis association before enabling delivery. If candidate branch analysis is unavailable, block autonomous publication; obtain supported branch analysis rather than substituting a prior main result.

## Phase 1 — reproducible foundation

- Private pnpm workspace, pinned dependencies and lockfile, strict Node ESM TypeScript. `packages/shared` owns validated non-secret configuration. `tests/unit` covers valid and rejected inputs; `tests/integration` checks real Omega modules without calling a model. Build only implemented code, not a pretend server or worker.
- `.github/workflows/ci.yml` and `sonar-project.properties`: [GitHub Actions analysis](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/ci-based-analysis/github-actions-for-sonarcloud), read-only checkout, frozen install, typecheck, lint, coverage, build and required quality gate. Never execute a fork with a privileged token.
- Acceptance: ignored private files and trackable template, reproducible frozen install, `pnpm.cmd check`, LCOV and loadable production output, checked workflow syntax. Remote acceptance separately requires observed Actions success, a matching green main gate and enforced branch rules. See README for operator steps.

### Acceptance record — 17 December 2026

- **Passed locally:** `pnpm.cmd install --frozen-lockfile --ignore-scripts` (two workspace projects); `pnpm.cmd check` (TypeScript 5.9.3, ESLint 10.17.0 with zero warnings allowed, Vitest 5.1.2, production build). After correcting two initial lint failures, 14 unit cases and one Omega export contract passed. V8 reported 100% lines, statements, functions and branches for the single shared source file only. LCOV contained 6/6 instrumented lines. The built validator accepted non-secret example identifiers, and declarations were present.
- **Static checks only:** parsed workflow YAML and asserted triggers, read-only permission, job dependency and six immutable action references. Git status showed the blank template but not build, coverage or dependency output. No credential files were created.
- **Not accepted remotely:** no GitHub workflow, Sonar analysis, organization plan, gate or branch protection has been verified. No provider call through Omega or autonomous Tirion repair has been tested. Keep Phase 2 blocked until the operator completes setup and the required evidence exists.

## First real integration milestone — Phase 2, not started

After approval and passing prerequisites: authorize one JS/TS repository and identify its default branch and base SHA. Read one real low-risk finding through a validated Sonar adapter. Have Omega supervise a bounded Tirion invocation in a dedicated worktree. Review the diff independently; reject protected paths, weakened tests, oversized changes or failed checks. With explicit publication permission, analyze the isolated candidate via a supported branch workflow. Match task, revision and quality gate, check issue resolution where supported, then create or reconcile **one** evidence-bearing GitHub PR. Never auto-merge. Negative acceptance: missing, stale or failed evidence produces no PR. Retain a sanitized trace and links.

## Later phases — plan only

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
