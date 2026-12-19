# Night Shift compliance and evidence register

Source: [WeMakeDevs Night Shift rules, judging and FAQ](https://www.wemakedevs.org/hackathons/nightshift), checked 17 December 2026. Event window: 17 December 00:01 to 23 December 23:59 IST, 2026. This is a checklist, **not** a score or a claim of qualification.

## Submission gates

- [ ] Each participant registered (1–4 people). Use only authorized personal or open-source material, on personal time and hardware. No employer code, data or secrets.
- [ ] Public GitHub repository started during the event, with reproducible setup and usage. Local `origin` is `Chetantupe0303/graveyard-shift`; public visibility, creation time and published commits need separate evidence.
- [ ] Tirion is the primary development tool. This foundation was prepared in Tirion; retain sanitized session evidence, actual diffs and commit links. Disclose any additional coding tools in the README.
- [ ] Working team on real Future AGI Omega, not just package imports. Show role handoffs, persistent progress and actual Tirion repairs.
- [x] [Public SonarQube Cloud project](https://sonarcloud.io/dashboard?id=Chetantupe0303_graveyard-shift&branch=main) and passing **main** gate observed for the [initial foundation revision](evidence/README.md). Recheck on the full product before submission; this result covers only the foundation.
- [ ] At least six consecutive unattended hours within the event. Target 7–8 hours. Keep UTC timestamps in `runs/`, including idle periods, failures and retries. Answering a prompt interrupts the window. No synthetic delays.
- [x] [Live pull-the-plug demonstration](evidence/phase-4-live.md) with two kills before acknowledgement and the same Omega workflow resuming. One repair commit, one existing draft updated, no duplicated effects. [Reproduction and conflict review](PHASE_4.md). Operator-assisted, not unattended delivery.
- [ ] Video ≤3 minutes: Tirion building, Omega working, real checks, interruption and resume, outcome. Verify links as a signed-out viewer.
- [ ] Submit repository, Sonar project, sanitized log, video and feedback form covering both tools. Include known failures and lessons. Optional bonuses are not qualification gates.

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
