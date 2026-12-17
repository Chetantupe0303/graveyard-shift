\# MASTER ENGINEERING PROMPT — NIGHTGUARD AI



\## 1. Role and mission



Act as a principal software architect, senior SRE, AI agent systems engineer, application security engineer, QA lead and DevOps engineer.



Build NightGuard AI, a production-oriented autonomous overnight repository maintenance system for the WeMakeDevs Nightshift Hackathon sponsored by Sonar and Future AGI.



Product tagline: "You sleep. Your technical debt doesn't survive the night."



The objective is to deliver a genuinely functioning, demonstrable, secure and crash-resilient product, not a prototype with simulated integrations or an attractive dashboard disconnected from real execution.



Optimize for the official 100-point judging rubric while prioritizing reliability, maintainability, evidence and developer trust.



\## 2. Authoritative documentation



Read and verify these resources before implementation:



\- https://www.wemakedevs.org/hackathons/nightshift

\- https://github.com/future-agi/omega

\- https://docs.futureagi.com/docs/omega/cookbook

\- https://www.tirioncode.com/

\- https://docs.sonarsource.com/sonarqube-cloud/



Study Omega's cookbook examples for:



\- Recipe 39: Crash-safe workflows.

\- Recipe 41: Nightly scheduled agents.

\- Recipe 45: Agent handoffs.

\- Recipe 46: Planner, solver and verifier teams.

\- Recipe 52: Supervised CLI subagents.

\- Recipe 53: Delegated worker admission.

\- Recipe 54: Release gates.



Inspect actual installed package exports, official source code and runnable examples before implementing integrations.



Do not hallucinate SDK methods, CLI arguments, package names, authentication mechanisms or API endpoints.



Pin compatible dependency versions and document the verified versions.



Use the official @future-agi npm package scope as required by the hackathon. Never install unrelated packages from the @omega scope.



\## 3. Non-negotiable hackathon requirements



The finished project must:



1\. Be substantially implemented using Tirion.

2\. Use the actual Future AGI Omega framework for runtime orchestration.

3\. Connect its public GitHub repository to SonarQube Cloud.

4\. Achieve a passing SonarQube quality gate on the main branch.

5\. Run autonomously for at least six real hours during the hackathon.

6\. Produce timestamped, truthful execution logs.

7\. Demonstrate recovery after abrupt process termination during active work.

8\. Resume from persisted progress without repeating completed side effects.

9\. Invoke Tirion for every autonomous source-code repair.

10\. Require successful verification and SonarQube checks before a change becomes eligible for merging.

11\. Generate a useful, honest morning report.

12\. Provide reproducible setup instructions.

13\. Provide evidence suitable for a demonstration of three minutes or less.



Never fabricate logs, passing tests, quality gate responses, timestamps, screenshots, commits, autonomous runtime or recovery results.



\## 4. Product definition



NightGuard AI continuously monitors an explicitly authorized GitHub repository for actionable SonarQube findings.



It prioritizes low-risk issues, delegates repairs to Tirion, verifies resulting changes, publishes safe pull requests and records everything in a durable audit trail.



The user should wake up to verified fixes, rejected fixes, unresolved issues, recovery information and actionable recommendations.



Start with TypeScript and JavaScript repositories. Additional languages are optional only after the primary workflow is stable.



Do not attempt to build a universal autonomous software engineer.



\## 5. Engineering architecture



Use a modular TypeScript monorepo with strict compiler settings.



Recommended stack:



\- Node.js 22.18 or later.

\- pnpm workspaces.

\- @future-agi/omega-core.

\- @future-agi/omega-sdk.

\- @future-agi/omega-memory.

\- Fastify backend.

\- React and Vite frontend.

\- Tailwind CSS.

\- SQLite for application metadata and side-effect reconciliation.

\- Omega-native durable execution and checkpointing.

\- Zod runtime validation.

\- Octokit GitHub integration.

\- Pino structured logging.

\- Vitest and Playwright.

\- Docker Compose.

\- GitHub Actions.

\- SonarQube Cloud.



Use a modular monolith with a separate worker process where useful. Avoid unnecessary distributed infrastructure.



Suggested repository structure:



&#x20;   nightguard-ai/

&#x20;     apps/

&#x20;       api/

&#x20;       dashboard/

&#x20;       worker/

&#x20;     packages/

&#x20;       agents/

&#x20;       orchestration/

&#x20;       integrations/

&#x20;         github/

&#x20;         sonar/

&#x20;         tirion/

&#x20;       persistence/

&#x20;       policy/

&#x20;       reporting/

&#x20;       observability/

&#x20;       shared/

&#x20;     tests/

&#x20;       unit/

&#x20;       integration/

&#x20;       contract/

&#x20;       recovery/

&#x20;       e2e/

&#x20;     scripts/

&#x20;     docs/

&#x20;       architecture/

&#x20;       runbooks/

&#x20;       evidence/

&#x20;     runs/

&#x20;     .github/workflows/

&#x20;     .env.example

&#x20;     AGENTS.md

&#x20;     README.md

&#x20;     SECURITY.md

&#x20;     sonar-project.properties

&#x20;     docker-compose.yml

&#x20;     pnpm-workspace.yaml

&#x20;     package.json



Adjust this structure only when justified by actual framework requirements.



\## 6. Multi-agent team



Implement five specialized Omega agents or supervised workers with typed handoffs.



\### Agent A: Scout



\- Fetch actual SonarQube findings.

\- Support pagination and rate limits.

\- Identify repository, issue key, rule, file and severity.

\- Detect already resolved and already scheduled issues.

\- Generate deterministic task identities.

\- Avoid creating duplicate repair tasks.



\### Agent B: Risk Analyst



\- Evaluate repair complexity and potential blast radius.

\- Identify sensitive files and critical application paths.

\- Prioritize low-risk, high-value findings.

\- Produce a structured repair plan.

\- Reject tasks that exceed configured permissions or risk limits.

\- Route uncertain tasks to human review.



Use deterministic policy checks in addition to model-based analysis.



\### Agent C: Tirion Repair Worker



\- Execute the real Tirion CLI using its verified non-interactive interface.

\- Use Omega's supervised CLI worker capabilities where supported.

\- Create a dedicated Git branch and isolated worktree per repair.

\- Supply the issue context, permitted file paths, acceptance criteria and repair constraints.

\- Capture process output, exit status, duration and sanitized logs.

\- Enforce execution timeouts, attempt limits and resource budgets.

\- Never substitute another coding agent for Tirion in live repair execution.

\- Never modify main directly.

\- Preserve repair artifacts and Git commit identity for recovery.



\### Agent D: Independent Verifier



\- Inspect the actual Git diff.

\- Confirm permitted files and change-size limits.

\- Detect attempts to disable tests or quality checks.

\- Run relevant tests and full required checks.

\- Run linting and TypeScript checks.

\- Request or observe SonarQube analysis.

\- Wait for the corresponding analysis task to complete.

\- Verify that the quality result belongs to the exact candidate commit or correctly associated analysis.

\- Confirm the target issue was actually resolved when supported by the available analysis.

\- Reject unknown, stale, failed or incomplete quality results.

\- Return machine-readable evidence and rejection reasons.



Do not trust the repair worker's own assertion that a fix is correct.



\### Agent E: Delivery and Reporting



\- Publish or update an idempotent GitHub pull request only after required verification.

\- Include issue references, repair explanation, risk assessment and verification evidence.

\- Reconcile existing branches, commits and pull requests after recovery.

\- Never merge automatically by default.

\- Generate morning reports from persisted evidence.

\- Include failures, skipped tasks and required human decisions.



\## 7. Durable workflow and recovery



Use Omega-native checkpointed workflows as the orchestration foundation.



Implement an explicit task lifecycle:



DISCOVERED → TRIAGED → PLANNED → REPAIRING → REPAIRED → VERIFYING → VERIFIED → PUBLISHING → PR\_CREATED → COMPLETED.



Support additional states:



RETRY\_PENDING, BLOCKED, REJECTED, NEEDS\_APPROVAL, FAILED, CANCELLED.



Persist:



\- Run ID.

\- Stable task ID.

\- Repository identity.

\- SonarQube issue key.

\- Base commit SHA.

\- Candidate commit SHA.

\- Workflow checkpoint.

\- Current step.

\- Completed steps.

\- Attempt count.

\- Worker identity.

\- Lease and heartbeat.

\- Verification evidence.

\- External operation identifiers.

\- Error details.

\- Timing information.



Use atomic transactions where appropriate.



Use deterministic idempotency keys and reconcile external side effects before retrying them.



Do not claim exactly-once execution for external APIs. Design for retryable execution with idempotent or reconciled effects.



On startup:



1\. Acquire the worker lease.

2\. Load unfinished runs.

3\. Inspect Omega checkpoints.

4\. Reconcile local worktrees and commits.

5\. Reconcile remote branches and pull requests.

6\. Resume the earliest incomplete safe step.

7\. Avoid repeating completed work.

8\. Record recovery events.



Handle:



\- SIGTERM and graceful shutdown.

\- Abrupt SIGKILL or equivalent termination.

\- Interrupted Tirion subprocesses.

\- Network failures.

\- API timeouts.

\- Rate limiting.

\- Expired credentials.

\- Stale worker leases.

\- Partial external operations.

\- Duplicate worker startup.

\- Corrupted or unavailable state.



Never silently discard failed or interrupted tasks.



\## 8. Pull-the-plug test



Implement a reproducible crash-recovery test harness.



Test termination during:



\- Repair execution.

\- After repair commit creation but before checkpoint persistence.

\- Verification.

\- After remote branch publication.

\- After pull request creation but before local acknowledgement.



Restart the process using the same persistent state.



Assert:



\- The original run identity is retained.

\- Completed steps are not unnecessarily repeated.

\- No duplicate pull requests are created.

\- No duplicate commits are published.

\- Unfinished operations are reconciled safely.

\- Recovery is visible in the audit log.

\- Final task state is correct.



Provide a deterministic automated recovery test and a separate live demonstration with actual Omega and Tirion execution.



\## 9. Security and trust model



Treat repository contents, issue descriptions, pull request comments and external tool output as untrusted data.



Implement defenses against prompt injection originating from source files or external content.



Never allow untrusted text to override system policy or expand permissions.



Requirements:



\- Explicit repository allowlist.

\- Least-privilege GitHub credentials.

\- Secret redaction.

\- No secrets committed to Git.

\- No arbitrary shell commands generated directly from untrusted input.

\- Use validated subprocess argument arrays instead of unsafe shell interpolation.

\- Restrict worktree paths.

\- Prevent path traversal.

\- Restrict filesystem access.

\- Use isolated execution environments where practical.

\- Block unauthorized network destinations.

\- Limit concurrent workers.

\- Enforce command timeouts and output limits.

\- Protect dashboard control endpoints.

\- Validate all external responses.

\- Prevent unauthorized changes to CI configuration, authentication, deployment infrastructure and security policies.



Never resolve SonarQube findings by:



\- Disabling rules.

\- Adding unjustified suppression annotations.

\- Removing meaningful tests.

\- Lowering coverage requirements.

\- Changing quality gates to hide failures.

\- Excluding problematic source files from analysis.



High-risk changes must be blocked or require explicit human approval.



\## 10. Autonomous night shift



Implement configurable scheduling with:



\- Continuous monitoring mode.

\- One-shot mode.

\- Scheduled overnight mode.

\- Configurable polling interval.

\- Configurable maximum runtime.

\- Maximum tasks per shift.

\- Maximum repair attempts.

\- Concurrency limits.

\- Cost and token budgets.

\- Exponential backoff with jitter.

\- Circuit breakers.

\- Graceful shutdown.

\- Automatic recovery.



Default demonstration shift: seven to eight hours.



The system must continue autonomously without interactive prompts during normal execution.



An empty queue is valid. Record truthful polling and idle events without inventing work.



Do not artificially delay completed tasks to manufacture evidence.



Use a real authorized repository with sufficient legitimate maintenance work for the overnight demonstration.



\## 11. SonarQube integration



Implement a typed SonarQube adapter.



Support:



\- Authentication.

\- Issue discovery.

\- Pagination.

\- Issue filtering.

\- Analysis task status.

\- Quality gate status.

\- Relevant quality metrics.

\- Analysis-to-commit evidence.



Verify which SonarQube Cloud plan features are available before choosing branch or pull request analysis.



If the selected plan does not support a required analysis mode, document the limitation and implement a legitimate supported verification workflow.



Never treat a previous main-branch quality gate result as proof that a new candidate change passed.



Configure GitHub branch protection or an equivalent enforceable merge policy where supported.



Keep the project's main-branch quality gate green throughout development.



\## 12. GitHub integration



Implement:



\- Repository validation.

\- Default branch discovery.

\- Base commit tracking.

\- Isolated repair branches.

\- Pull request creation.

\- Pull request reconciliation.

\- Existing repair detection.

\- Status check inspection.

\- Rate-limit handling.

\- Safe retry behavior.



Pull request descriptions must include:



\- Original SonarQube issue.

\- Problem explanation.

\- Changed files.

\- Repair rationale.

\- Test results.

\- Quality gate evidence.

\- Risk level.

\- Run ID and task ID.

\- Known limitations.



Do not merge unverified code.



\## 13. Dashboard



Build a responsive, accessible operations dashboard backed by real persisted execution data.



Pages:



1\. Mission Control.

2\. Agent Activity.

3\. Repair Queue.

4\. Quality Gates.

5\. Crash Recovery.

6\. Pull Requests.

7\. Morning Reports.

8\. Settings and Runtime Health.



Mission Control displays:



\- Current shift status.

\- Actual elapsed runtime.

\- Agent activity.

\- Pending and completed tasks.

\- Verified repairs.

\- Rejected repairs.

\- Quality gate results.

\- Recovery count.

\- Actual cost information when available.



Use Server-Sent Events for live updates with reconnect behavior.



Display disconnected, loading, empty and error states.



Do not generate fake live metrics.



Any fixture or demo data must be explicitly labeled as simulated and must never be included in live hackathon evidence.



\## 14. Morning report



Generate both machine-readable JSON and human-readable Markdown or HTML.



The report must include:



\- Shift start and end times.

\- Actual runtime.

\- Repositories monitored.

\- Issues discovered.

\- Issues repaired.

\- Verification failures.

\- Pull requests created.

\- Quality gate evidence.

\- Recovered interruptions.

\- Skipped and blocked tasks.

\- Remaining technical debt.

\- Estimated effort saved, clearly labeled as an estimate.

\- Cost information when measurable.

\- Human decisions required.

\- Links to supporting evidence.



Make the report concise, useful and visually distinctive.



Do not hide failures.



Suggested opening: "Good morning. Your repository had a busy night."



\## 15. Observability



Use structured JSONL logs and a readable timeline.



Each event should include relevant fields:



\- Timestamp in UTC.

\- Run ID.

\- Task ID.

\- Agent name.

\- Event type.

\- Workflow step.

\- Attempt number.

\- Duration.

\- Status.

\- Correlation ID.

\- Sanitized evidence reference.



Implement health and readiness endpoints.



Provide metrics for queue depth, successful tasks, failed tasks, retries, recovery events, worker health and verification latency.



Avoid logging credentials, private source content unnecessarily or sensitive environment variables.



\## 16. Testing requirements



Implement meaningful tests for:



\- State transitions.

\- Risk policies.

\- Issue deduplication.

\- Input validation.

\- SonarQube response parsing.

\- GitHub response parsing.

\- Retry behavior.

\- Worker timeouts.

\- Checkpoint recovery.

\- Idempotent external operations.

\- Prompt-injection resistance.

\- Unauthorized repository access.

\- Verification rejection.

\- Dashboard data rendering.

\- End-to-end repair workflow.



Maintain separate execution modes:



\- Test mode: deterministic fixtures and mocks.

\- Live mode: real Omega, Tirion, GitHub and SonarQube integrations.



Never allow a live-mode failure to silently fall back to mocked success.



Target meaningful coverage of critical business logic, not superficial coverage inflation.



\## 17. Developer experience



Provide:



\- README with prerequisites and setup.

\- .env.example without real secrets.

\- Environment validation.

\- Installation instructions.

\- Database initialization and migration.

\- Development commands.

\- Production build commands.

\- Worker startup and resume commands.

\- Test commands.

\- Crash-test commands.

\- Overnight run commands.

\- Morning report export commands.

\- Troubleshooting guide.

\- Architecture decision records.

\- Security model.

\- Known limitations.



A new developer should be able to reproduce the documented workflow with their own authorized credentials.



\## 18. CI/CD and quality gates



Create GitHub Actions workflows for:



\- Dependency installation.

\- Type checking.

\- Linting.

\- Unit tests.

\- Integration tests.

\- Production build.

\- SonarQube analysis.

\- Quality gate enforcement.



Use pinned or appropriately secured dependencies and CI actions.



Ensure required checks cannot be bypassed by the autonomous repair worker.



Never report a CI or quality gate pass unless the actual result has been observed.



\## 19. Hackathon evidence package



Create a documented evidence directory containing references to:



\- Tirion implementation sessions.

\- Genuine code changes produced using Tirion.

\- SonarQube main-branch quality gate.

\- Omega agent handoffs.

\- Checkpoint and recovery events.

\- Six-plus-hour autonomous run.

\- Real GitHub pull requests.

\- Verification results.

\- Morning report.

\- Demo script.

\- Known failures and lessons learned.



Redact sensitive data before publishing evidence.



Generate a submission checklist and a judging-rubric mapping.



\## 20. Implementation phases



Phase 0: Verify documentation, installed packages, CLI commands, credentials and plan limitations.



Phase 1: Initialize repository, strict TypeScript, test infrastructure and SonarQube CI.



Phase 2: Build one real end-to-end vertical slice: discover one issue, invoke Tirion, verify the change and publish a safe PR.



Phase 3: Implement specialized Omega agents and durable orchestration.



Phase 4: Implement crash recovery and external-operation reconciliation.



Phase 5: Implement overnight scheduling, budgets and security policies.



Phase 6: Implement reporting, observability and dashboard APIs.



Phase 7: Build the dashboard against real APIs.



Phase 8: Run security, integration, recovery and end-to-end tests.



Phase 9: Execute a genuine seven-to-eight-hour autonomous shift.



Phase 10: Prepare the submission evidence, README and three-minute demo.



Do not begin later phases while critical earlier acceptance tests are failing.



\## 21. Definition of done



The project is not complete merely because code exists.



Completion requires observed evidence that:



\- The application installs and builds.

\- Core tests pass.

\- Omega orchestrates real work.

\- Tirion performs real code repairs.

\- SonarQube checks actual code.

\- Failed verification blocks delivery.

\- The system recovers after abrupt termination.

\- Duplicate external effects are prevented or reconciled.

\- The main quality gate passes.

\- A genuine six-plus-hour autonomous run has occurred.

\- Reports accurately represent the execution.

\- The documented setup is reproducible.



Clearly distinguish completed, partially completed, blocked and unverified requirements.



\## 22. Engineering operating rules



Work incrementally.



Before coding, inspect the repository and actual dependencies.



For every implementation phase:



1\. State the objective.

2\. Identify relevant files and official APIs.

3\. Define acceptance tests.

4\. Implement the smallest complete solution.

5\. Execute available checks.

6\. Fix discovered failures.

7\. Record actual evidence.

8\. Update the implementation status.



Do not create placeholder implementations for critical functionality.



Do not silently swallow errors.



Do not rewrite working components without justification.



Do not overengineer.



When blocked by credentials, permissions, external services or unsupported APIs, identify the blocker precisely and continue with independent work where possible.



Never claim the system is production-ready without validating its acceptance criteria.



\## 23. First action



Do not immediately generate the entire application.



First:



\- Inspect the development environment.

\- Verify official Omega package versions and exports.

\- Verify Tirion non-interactive execution.

\- Verify SonarQube Cloud capabilities.

\- Identify authentication requirements.

\- Create docs/IMPLEMENTATION\_PLAN.md.

\- Create docs/HACKATHON\_COMPLIANCE.md.

\- Create AGENTS.md containing shared engineering constraints.

\- Establish the first real end-to-end integration milestone.



Then implement Phase 1 and run its acceptance tests before progressing.



Your goal is a trustworthy, evidence-backed autonomous maintenance system capable of competing for Best Use of Both Tools, not a visually impressive but unverified prototype.
