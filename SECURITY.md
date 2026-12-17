# Security boundaries

This checkout is a development foundation, not an authorized repair runner. Configuring a Git remote does not authorize NightGuard to change it. No automatic merge, credential provisioning or publication is enabled.

- Report sensitive defects privately to the maintainer. Do not post secrets, private source or raw process logs in issues. If a credential is disclosed, revoke or rotate it immediately, then assess exposure. Deleting a file does not remove it from Git history.
- Keep provider credentials in their own stores. Keep `SONAR_TOKEN` in Actions secrets with minimum analysis scope. The local template is for public identifiers only. Ignore rules are a backstop, not secret detection; review staged files before every commit.
- CI uses read-only repository permission and does not retain checkout credentials. Dependency scripts are disabled during installation. Tests and builds run separately from the scanning job. The latter downloads coverage, not executable build output. Fork PRs cannot satisfy the gate through this workflow. Never switch to `pull_request_target` to execute untrusted changes with secrets.
- Protect workflows, package scripts, lockfiles, policy, scanner settings and required checks by review and branch rules. Treat collaborators who can change workflows as privileged. No worker should be able to edit those controls or use repository administration credentials.
- Before live execution: enforce repository and filesystem boundaries, limit environment inheritance, review model-provider data sharing, redact logs and test rejection paths. These are design requirements, not implemented worker defenses.
