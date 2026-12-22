# NightGuard AI

NightGuard monitors code quality overnight and gives maintainers a record of what changed, what failed and what still needs a decision. The **Singularity** dashboard reads local evidence. It cannot grant repair permission, publish a pull request or merge code.

[Morning report](docs/evidence/nightguard-2026-12-21-097ea73f-morning.md) · [Timestamped CSV](docs/evidence/nightguard-2026-12-21-097ea73f-run-log.csv) · [Architecture](docs/ARCHITECTURE.md) · [Hackathon checklist](docs/HACKATHON_COMPLIANCE.md) · [Security](SECURITY.md)

## What ran

| Evidence | Result | Boundary |
| --- | --- | --- |
| [Dec 21–22 watch](docs/evidence/nightguard-2026-12-21-097ea73f-morning.md) | 78 of 78 observations confirmed, 390 Omega checkpoints. Polls 5–78 span **6h 32m 44.302s** after the last early host activity. | Read-only monitoring of one existing Sonar analysis. No eligible issues, model calls, repairs or publishing. The unattended claim includes operator attestation; see host-log limitations. |
| [Supervised repair](docs/evidence/phase-3-live.md) | Omega handed a real Sonar finding to a restricted Tirion worker and independent checks. | A historical demo draft with approval boundaries, not an overnight repair. |
| [Interrupted delivery](docs/evidence/phase-4-live.md) | The same workflow reconciled two coordinator interruptions without duplicating the repair or PR. | Operator-assisted recovery. Automated Compute Engine verification remained blocked. |

The historical watch used coordinator `c4aceba`, not a later integrated revision. A passing scan of the monitored repository is **not** a release check on this tree. See the [evidence register](docs/evidence/README.md) for exact scope and the [implementation plan](docs/IMPLEMENTATION_PLAN.md) for milestones.

## Run locally in Windows PowerShell

1. Use Git to check out the revision being evaluated. Open PowerShell at its repository root (the directory with `pnpm-lock.yaml`, `apps/dashboard` and `scripts/phase6.mjs`). Check the tool versions:

```powershell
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

## Open Singularity

After the build, use a trusted Windows desktop with port 4316 free. The example creates two independent, temporary credentials. Only the read key goes to your clipboard. Disable clipboard sync/history or use your own secure credential manager on shared machines. Do not paste either key into chat or a terminal. Stop with Ctrl+C.

```powershell
function New-NightGuardKey {
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $bytes = New-Object byte[] 32
    $rng.GetBytes($bytes)
    [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
  } finally { $rng.Dispose() }
}
$readKey = New-NightGuardKey
try {
  Set-Clipboard -Value $readKey
  @{ read = $readKey; control = (New-NightGuardKey) } |
    ConvertTo-Json -Compress | node scripts/phase6.mjs serve
} finally { Remove-Variable readKey }
```

Open [127.0.0.1:4316](http://127.0.0.1:4316/), paste into **Local read key** and enter the observatory. Clear the clipboard after pasting. A new checkout has no private ledger. Inspect **Proof** for the historical repair and recovery demonstrations, and use the linked CSV and report for overnight evidence. A storage warning on an archive-only checkout does not mean a shift failed. Never initialize over an existing database.

Operators with the original sibling `phase9-execution` checkout can replace `serve` with `serve-watch` in that pipeline to read its ledger in place. Select the Dec 21, 23:05 IST shift, inspect a point on **Tonight**, replay the timeline and compare **Morning** with the sanitized report. No CSV import, fallback data or new watch is involved. The private JSON/JSONL download is **not** the submission log. See [dashboard access](docs/PHASE_7.md#start-locally).

## Development and license

Tirion was the primary coding environment, including AI-assisted implementation and review. The runtime uses Future AGI Omega 1.4.2, a restricted Tirion CLI for separately approved repairs, and SonarQube Cloud for quality evidence. Original code is under the [MIT license](LICENSE); third-party packages retain their respective licenses. No credentials or live worker grants are distributed.

## Optional CLI diagnostics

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
