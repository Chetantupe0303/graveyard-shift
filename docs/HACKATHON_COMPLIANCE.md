# Night Shift compliance and evidence register

[WeMakeDevs Night Shift](https://www.wemakedevs.org/hackathons/nightshift) · [Rules](https://www.wemakedevs.org/hackathons/nightshift/rules). Event window: 17 December 00:01 to 23 December 23:59 IST, 2026. Updated December 22. These are evidence claims, not an organizer decision or a submission receipt.

## Submission gates

- [ ] Each participant registered (1–4 people). Use only authorized personal or open-source material, on personal time and hardware. No employer code, data or secrets.
- [x] [Public product repository](https://github.com/Chetantupe0303/graveyard-shift) created during the event. [GitHub metadata](https://api.github.com/repos/Chetantupe0303/graveyard-shift): `2026-12-17T09:54:19Z` (15:24:19 IST). [Setup and usage](../README.md) · [MIT license](../LICENSE).
- [ ] Confirm the exact integrated revision is public and works in a fresh checkout. The operator's private state is not part of the repository.
- [ ] Tirion was the primary development environment. Confirm all tool disclosures and show actual development in the video. Retain sanitized session evidence and commit links.
- [x] Real Future AGI Omega: [role handoffs and restricted Tirion repair](evidence/phase-3-live.md), [subsequent supervised trials](PHASE_8.md), [architecture](ARCHITECTURE.md). These are distinct from read-only monitoring.
- [x] [SonarQube Cloud main](https://sonarcloud.io/dashboard?id=Chetantupe0303_graveyard-shift&branch=main) passed for [merge `84ab198`](https://api.github.com/repos/Chetantupe0303/graveyard-shift/commits/84ab1985dc0027eb4093b7570fbb49863b00c1a1/check-runs), separately from the [PR #1 analysis](https://sonarcloud.io/dashboard?id=Chetantupe0303_graveyard-shift&pullRequest=1).
- [ ] Match Foundation, SonarQube quality gate and SonarCloud Code Analysis to the exact release revision. Recheck the final protected main and public links after approved publication.
- [x] Six consecutive hours: [timestamped CSV](evidence/nightguard-2026-12-21-097ea73f-run-log.csv) and [morning report](evidence/nightguard-2026-12-21-097ea73f-morning.md). Polls 5–78 cover 6h 32m 44.302s after early host activity, with operator confirmation. The Security log was inaccessible. This is not a claim of seven hours of confirmed work. No synthetic delays or splicing across shifts.
- [x] [Live pull-the-plug demonstration](evidence/phase-4-live.md) with two kills before acknowledgement and the same Omega workflow resuming. One repair commit, one existing draft updated, no duplicated effects. [Reproduction and conflict review](PHASE_4.md). Operator-assisted, not unattended delivery.
- [ ] Video ≤3 minutes: Tirion building, Omega working, real checks, interruption and resume, outcome. Verify links as a signed-out viewer.
- [ ] Submit repository, Sonar project, sanitized log, video and feedback form covering both tools. Include known failures and lessons. Optional bonuses are not qualification gates.

## Evidence boundaries

[CI #3](https://github.com/Chetantupe0303/graveyard-shift/actions/runs/50106759647) passed after the foundation merge. PR #1 tested CI and docs, not a Tirion repair. Imports alone do not prove orchestration. See the [register](evidence/README.md) for the scanner GPG warning, coverage scope and limits of public protection evidence, and the [Phase 2 handover](PHASE_2_HANDOVER.md) for the original milestone. None of those early checkpoints establishes unattended operation.

## Local inspection route

[Phase 7 Judge mode](PHASE_7.md) presents the controlled Omega handoffs, restricted Tirion changes, interrupted coordinator, independent candidate checks and blocked delivery. The guided view is not itself the required video or overnight evidence. Use the original receipts for exact revisions and limitations.

## Official rubric → evidence to collect

| Points | Criterion | Evidence target |
| ---: | --- | --- |
| 25 | Tirion and SonarQube | Development sessions, real issue before/after, main gate |
| 25 | Omega | Typed handoffs, checkpoint/restart trace, unattended run log |
| 20 | Tools working together (tie-break) | Omega → Sonar finding → Tirion change → independent checks and matching Sonar gate before delivery |
| 20 | Would a team leave it running? | Authorized repository, bounded repairs, rejection cases, idempotent PRs and honest morning report |
| 10 | Demo | Clear, reproducible video with live recovery |

NightGuard adds stricter requirements: Tirion for **every** autonomous repair, independent local verification before publishing an approved draft PR and candidate-specific checks before merge eligibility, no auto-merge by default and explicit reconciliation of side effects. A passing main gate alone does not authorize delivery. Store reviewed references per [evidence policy](evidence/README.md).
