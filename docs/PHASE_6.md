# Phase 6 — local observability and reporting

Local implementation and controlled tests were authorized after [Phase 5](evidence/phase-5.md). No live shift, real credentials, provider grant, publication, deployment, remote configuration or dashboard was part of this work. These services do not grant permission to operate a source repository.

## Local validation — 18 December 2026 UTC

- The exact standalone Phase 5 typecheck, previously failing scoped lint, whole-project lint, Vitest coverage (298/298) and production build each returned exit 0 before the Phase 6 changes.
- Pinned Fastify 5.12.10 in the shared package and updated the generated pnpm lockfile. Verified installed exports and bundled Fastify reply, hook and injection examples. The first install could not link Pino under the Windows sandbox. The host offline cache lacked registry metadata. The approved host `pnpm.cmd install --ignore-scripts` completed using 9.15.9. No dependency lifecycle scripts were enabled.
- Typecheck initially caught use of a non-exported stage list; event validation now uses the existing frame schema. Lint caught an async hook with no await; callback hooks passed the exact scoped lint. A nested pnpm 11 invocation failed before checks while trying to create a global directory. Prepending the documented 9.15.9 shim to PATH resolved it without changing global settings.
- `pnpm.cmd check` exited 0. Direct `tsc --noEmit`, `eslint . --max-warnings 0`, `vitest run --coverage` and `tsc -p packages/shared/tsconfig.json` each exited 0. **306/306 tests across 18 files**, including all five prior kill cases. Coverage: statements 95.32%, branches 92.73%, functions 98.15%, lines 98.87%; Phase 6 lines 97.91%. Node reported experimental SQLite support. A built-CLI subprocess smoke test confirmed sanitized refusal for missing credentials and malformed export selectors.
- `tests/integration/phase6-api.test.ts` uses actual Fastify injection and temporary SQLite, synthetic shift inputs and no public listener. Tests cover scope separation, storage errors, tamper/rollback, JSONL and Markdown consistency, cursor isolation and reconnect after a new event, duplicate pause requests, missed intervals, latency, failures, idle and admission limits. `phase5-grants.test.ts` additionally checks real Omega role events with controlled providers. No network deployment, live credentials, browser or overnight run was tested. No qualifying autonomous hours were added.

## Local exit — 19 December 2026

[Phase 7 preflight](PHASE_7.md) confirmed the existing journal, role metadata, reports, authorization boundaries, redaction, health, metrics and resumable SSE against the acceptance plan; the eight Phase 6 API tests passed again. Accepted for local scope. With Phase 7 installed, `serve` also loads the built console and requires the exact `127.0.0.1:4316` host; the same private stdin and API credentials apply. Only the static shell assets are public on loopback.

## Evidence path

- `packages/shared/src/phase6/events.ts` defines the strict versioned event schema. `ShiftStore.record` writes state, indexed sequence and a complete JSONL line in **one SQLite transaction**. There is no nontransactional file append to reconcile on a crash. The shift ID and monotonic `seq` identify a durable event. Gaps between shifts are legitimate. The coordinator, not the model, supplies UTC, fence, queue depth, task identity, attempt and correlation ID. Phase 3 emits only completed supervised step metadata via an async-local sink: role, step, validated lifecycle stage, run, task and monotonic duration. The prompt, model text, provider exceptions and source are not event fields.
- `journal.ts` opens the one fixed private ledger, rejects redirected and hard-linked storage, and reads consistent SQLite snapshots. Missing or mismatched lines and wrong evidence mode fail closed. New coordinator initialization or opening a shift adds the tables; the read API does not initialize missing state or invent history for old shifts. Do not replace an earlier ledger. Old uninstrumented records are not live evidence. Historical Phase 4 demonstration receipts remain separate.
- `report.ts` derives JSON, Markdown and metrics from a single snapshot. Runtime starts at the first real poll and excludes gaps across explicit resumes and crash restarts, ending at the last persisted event or valid same-fence heartbeat. It is observed time, not qualification evidence. A scheduled but unstarted shift has no actual start. Rejected and blocked work stays visible. Poll counts refer to eligible findings at the worker boundary, not every issue on SonarCloud. Hashed issue references join to private jobs. All admitted issues remain unresolved debt until separately verified delivery. This scheduler cannot create PRs: a local repair is not a green hosted gate. Unknown measurements and effort estimates are null, never manufactured zeros; reservations are not charges.

## Local use

After `pnpm.cmd check`, run from the isolated feature worktree. Ensure pnpm 9.15.9 is first on PATH. `node scripts/phase6.mjs serve` listens on **127.0.0.1:4316** only. Supply a single JSON object with distinct `read` and `control` fields through a private noninteractive stdin pipe, then close stdin. Use independent, cryptographically random 32-byte values encoded as 64 hex characters, from the operator's secure runtime. No credentials on command lines, in URLs, in source, in the browser history or in chat. No default credentials or automatic provisioning. No direct public exposure. Stop with SIGINT or SIGTERM.

Use `Authorization: Bearer` with the read credential for GET, and the separate control credential only for POST. Queries, request bodies and cross-origin requests are not accepted. Read-only reporting can also be performed directly by a trusted local operator using `node scripts/phase6.mjs json SHIFT_UUID`, `markdown SHIFT_UUID` or `jsonl SHIFT_UUID`; output is stdout, not a public artifact. Keep any exports private and review before release. On Windows PowerShell 5.1 use a native UTF-8 preserving output path, not PowerShell's UTF-16 redirect. The CLI never selects simulated evidence.

| Route | Meaning |
| --- | --- |
| `GET /health`, `GET /ready` | Process liveness and separate ledger/schema readiness. Missing storage is unavailable, not an empty shift. |
| `GET /shifts` | Recent instrumented shifts, newest first. |
| `GET /shifts/:id/metrics` | Queue, local successes, failures, retries, backoffs, worker lease health, verification latencies and recovery counts. |
| `GET /shifts/:id/report`, `GET /shifts/:id/report.md` | JSON and Markdown morning report. |
| `GET /shifts/:id/events`, `GET /shifts/:id/events.jsonl` | 100-event cursor page or full sanitized JSONL snapshot. Snapshot/report limit: 25,000 events; overflow fails closed. |
| `GET /shifts/:id/stream` | Authenticated SSE. Use a streaming client supporting a bearer header, not a token in the URL. |
| `POST /shifts/:id/pause` | Request only a cooperative pause for an active fenced coordinator. 202 means recorded, not already paused. A paused or stale worker returns 409. |

The SSE cursor is the last delivered SQLite sequence. Reconnect with `Last-Event-ID`; omission or zero starts at the beginning. Reject invalid or other-shift cursors. `shift` frames carry durable events, comments are keepalives, `end` stops reconnection for a terminal or paused shift, `unavailable` signals uncertain storage. Reconnect on ordinary bounded stream expiry, deduplicate by shift and sequence. At most eight simultaneous streams, each bounded to 30 batches/idle intervals. No synthetic shift events for time spent connected.

The coordinator checks pause requests at the next loop boundary or heartbeat, and before guarded repair operations. An already-running synchronous command must finish or hit its existing timeout. A request cannot start or resume a shift, change a limit, issue a grant, run a command, publish, merge or override a failed gate. A resume remains an independent operator action. API logging is disabled to avoid capturing headers or arbitrary request text; the durable allowlisted timeline is the evidence surface.
