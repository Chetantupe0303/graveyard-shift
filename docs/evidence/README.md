# Evidence policy

No live run, recovery, remote CI or gate evidence is recorded here yet. Keep raw JSONL in ignored `runs/`. After review, add a small Markdown index per run with UTC start/end, tool versions, repository, run/task IDs, base and candidate SHAs, analysis IDs, links to checks and PRs, and sanitized excerpts or artifact links. Separate fixtures from live artifacts. Include errors, missing observations and decisions, not only successes.

Before publication remove tokens, headers, local usernames, private paths, prompts containing source and unrelated content. Inspect the actual staged diff. Never publish raw session exports or upload the entire runs directory.
