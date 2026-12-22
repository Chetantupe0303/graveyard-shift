# How NightGuard turns observations into evidence

NightGuard is a TypeScript application with a local coordinator and a separate loopback dashboard. Two execution paths share evidence conventions, but not permissions. Opening the dashboard starts neither path.

```text
Read-only watch:  scheduled poll → Omega Scout → Omega Verifier → confirmed observation
                                         ↓               ↓
                                 durable workflow checkpoints
                                                         ↓
Approved work:    Scout → Risk → restricted Tirion → Verifier → Delivery review
                                                         ↓
                        SQLite shift state + ordered events + lease generation
                                                         ↓
                     Fastify snapshot / report / event stream → Singularity
```

## Read-only watch

The [Phase 9 coordinator](../packages/shared/src/phase5/watch.ts) checks an approved checkout and an immutable base. It observes public GitHub and Sonar data through bounded readers. Each poll uses a new checkpointed Omega workflow. Scout and Verifier must agree before the coordinator records a result. A poll start alone is not proof of a successful observation. Zero model budget is enforced separately from the limits on polling. The watch cannot dispatch repairs.

The [observation calculation](../packages/shared/src/phase6/observations.ts) counts completed reads before the deadline. Pauses, resumptions, backoffs, lease changes, missed outcomes and gaps of at least twice the polling interval break continuity. A clean process exit and an operator's account of non-intervention are different evidence. The [morning report](evidence/nightguard-2026-12-21-097ea73f-morning.md) explains the conservative interval used for submission.

## Supervised repair and recovery

[Role contracts and orchestration](PHASE_3.md) separate discovery, risk assessment, proposal, verification and delivery. A repair is not permitted just because a finding exists. Only independently authorized work may reach a restricted Tirion process in its own checkout. The scheduled repair route stops before publication. Historical demo delivery required separate approvals and exact-revision checks. Missing or ambiguous remote proof blocks delivery; there is no automatic merge.

[Recovery](PHASE_4.md) uses durable identities, lease generations and reconciliation. After interruption the coordinator inspects existing artifacts before considering another external effect. This is not an exactly-once guarantee. A conflict requires review. Historical demo branches must not be reused for a fresh run.

## Storage and the dashboard

- The [shift store](../packages/shared/src/phase5/store.ts) records state and ordered event lines in one transaction. Omega checkpoint databases are separate; their workflow and final checkpoint identities link them to ledger observations. Keep the ledger, its sidecars and checkpoint databases private and together.
- The [journal](../packages/shared/src/phase6/journal.ts) reads transactional snapshots. [Fastify](../packages/shared/src/phase6/api.ts) serves the built React assets and authenticates data requests. `serve` selects the checkout's own ledger. `serve-watch` selects only the original sibling execution ledger, without registering the pause endpoint. Neither mode initializes storage or silently chooses another ledger.
- The [client](../apps/dashboard/src/client.ts) sends a read key only to the same origin. Stream events invalidate the snapshot; reconnecting does not count an event twice. A disconnected snapshot is not current evidence. Historical Proof records come from separately pinned, reviewed documents, never from a failed live read.
- The [dashboard](PHASE_7.md) is for inspection, not a public deployment. The test suite uses temporary storage, not production state. [Phase 9](PHASE_9.md) is an operator runbook, not permission to rerun an old coordinator or change a pin.
