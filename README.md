# NightGuard AI

> You sleep. Your technical debt doesn't survive the night.

NightGuard coordinates Scout, Risk, Tirion, Verifier and Delivery through Future AGI Omega. The local scheduler plans by default. A separately preauthorized repair can stop at local verification; it cannot publish or merge. Controlled draft demonstrations are historical evidence, not autonomous runtime.

**Local dashboard and verification:** [Phase 7 console](docs/PHASE_7.md) · [Phase 8 local tests and remaining gates](docs/PHASE_8.md). No unattended qualification or current candidate verification is claimed. The foundation was developed using Tirion. See [implementation plan](docs/IMPLEMENTATION_PLAN.md), [event checklist](docs/HACKATHON_COMPLIANCE.md) and [security policy](SECURITY.md).

**[Read-only Omega watch](docs/PHASE_9.md)** is a separate zero-budget path. It monitors the pinned main branch and records observations, not repairs. Original project code is [MIT licensed](LICENSE); dependencies retain their own licenses and notices.

## Run locally in Windows PowerShell

1. Open PowerShell in the feature checkout containing `apps/dashboard` and `scripts/phase6.mjs`. On the original development machine:

```powershell
Set-Location "$HOME\Nightshift\nightguard-ai\.worktrees\phase-2"
$env:Path="$env:APPDATA\npm;$env:Path"
node --version
git --version
pnpm.cmd --version
```

2. Use Node 22.18 or newer (tested version in `.node-version`) and pnpm 9.15.9. If pnpm is missing or the wrong version, run `npm.cmd install --global pnpm@9.15.9` and reopen PowerShell. Run `where.exe pnpm.cmd` if multiple copies exist. Use `pnpm.cmd`, not the `.ps1` shim; no execution policy change is needed.
3. Install and check. Run these commands one at a time. If one fails, stop and inspect its error. **No API keys, global Omega CLI or Tirion login are required for these checks.**

```powershell
pnpm.cmd install --frozen-lockfile --ignore-scripts
pnpm.cmd check
```

`check` runs strict type checking, ESLint, Vitest with V8 coverage (unit + integration), then the production TypeScript and Vite builds. Output: `coverage/lcov.info`, `apps/dashboard/dist`, `packages/shared/dist/index.js` and declarations. Individual commands:

```powershell
pnpm.cmd typecheck
pnpm.cmd lint
pnpm.cmd test:unit
pnpm.cmd test:integration
pnpm.cmd test:coverage
pnpm.cmd build
```

After building, run `pnpm.cmd test:e2e` with installed Chrome and port 4316 free for the isolated Playwright rehearsal. It uses a temporary ledger and synthetic inputs, never operator data. The normal tests include actual Omega workflows and hard-kill recovery with controlled external boundaries. To view the dashboard yourself, use the [private stdin launch procedure](docs/PHASE_7.md#start-locally), not a public Vite server. The [scheduler runbook](docs/PHASE_5.md) describes separate authorization requirements.

If installing fails with a symlink `EPERM` inside a sandbox, retry the install in your own regular PowerShell terminal. Do not disable system security or delete your lockfile.

## Optional Phase 0 CLI diagnostics

```powershell
tirion --version
tirion config validate
tirion help headless
omega.cmd --version
omega.cmd auth status
```

For a new machine use the [Tirion installer](https://www.tirioncode.com/) and `npm.cmd install --global @future-agi/omega@1.4.2`. Open `tirion` to choose your provider; use `omega.cmd setup` only if you need to connect an Omega provider. Keep authentication output private. This optional smoke test uses your configured model and may incur cost; look for exit code 0 and `NIGHTGUARD_OK` with zero tool calls:

```powershell
tirion --mode ask --prompt "Reply with exactly NIGHTGUARD_OK. Do not call tools or access files." --format result-json --prompt-permission-mode fail-on-ask --ephemeral --timeout 45
$LASTEXITCODE
```

## Manual SonarQube Cloud setup (repository owner)

1. Confirm `git remote -v` points to your intended GitHub repository, `Chetantupe0303/graveyard-shift`. No pushes are needed for local checks. If import requires a published branch, stop until you have reviewed and approved the initial publication.
2. Open [SonarQube Cloud](https://sonarcloud.io), sign in through GitHub, authorize only the intended repository and import it. Check the organization plan and region. This workflow uses the default Cloud region (EU); for another region follow the [scanner settings](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/analysis-parameters/parameters-not-settable-in-ui) before running it.
3. In the project choose **Administration → Analysis Method → GitHub Actions**. Turn off automatic analysis if enabled so it does not conflict with CI. Copy the organization key and project key from the tutorial. Do not guess them from the repo name.
4. In the GitHub repository open **Settings → Secrets and variables → Actions → Variables**. Create `SONAR_ORGANIZATION` and `SONAR_PROJECT_KEY` with those exact values. In **Secrets**, create `SONAR_TOKEN` with an analysis token from SonarQube Cloud (Execute Analysis permission; prefer a scoped token where supported). Never paste the token into PowerShell, the example file or chat.
5. To check only the two non-secret identifiers locally after building, run the following. In Notepad fill in the two empty values and save. The check exits 0 silently for accepted identifiers; it does not contact Sonar.

```powershell
git check-ignore -v .env
if ($LASTEXITCODE -ne 0) { throw 'Stop: .env is not ignored by Git.' }
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
notepad.exe .env
node --env-file=.env scripts/check-sonar.mjs
$LASTEXITCODE
```

6. After an approved publication, open **Actions → CI**. Check both **Foundation checks** and **SonarQube quality gate**, then match the revision with the analysis in SonarQube Cloud. Missing configuration, fork PRs and unavailable analysis must not be counted as passing. Require both checks on `main` under **Settings → Branches** (classic protection) or **Settings → Rules → Rulesets**. Require an up-to-date PR, not a second human approval for this solo repository. Never grant repair credentials bypass rights. The required Sonar job must explicitly fail if foundation checks did not succeed; [GitHub may otherwise skip a dependent job](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks).

The [GitHub Actions guide](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/ci-based-analysis/github-actions-for-sonarcloud) describes the scanner. Plan limits may prevent pre-merge results. See [Phase 0 constraints](docs/IMPLEMENTATION_PLAN.md); a green main scan is not a candidate gate.
