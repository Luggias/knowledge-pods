# Contributing

Working agreements for Pods of Knowledge. The licence is still to be
decided (#15); until then see [LICENSE](../LICENSE).

The binding rules for humans and AI agents are in
[AGENTS.md](../AGENTS.md). This file covers setup and collaboration; it
links rather than repeats.

## Setup

Prerequisites:

- git, and gitleaks (`brew install gitleaks`)
- Claude Code or another agent harness that reads `AGENTS.md` (optional)
- Language toolchain: pending the stack ADR

Once per clone:

```sh
git config core.hooksPath .githooks   # pre-commit: gitleaks, em dash, shared-data guard
scripts/docs-list                     # index of docs and ADRs
```

Each developer uses their own accounts and keys (LLM providers, Solid test
identities). Nothing is shared through the repository; see `.env.example`.

## Data rules

- `shared-data/` holds local working material (copyrighted papers, notes)
  and is not part of the repository; it is git-ignored and never committed.
- Test data is synthetic: no real names, emails or personal memories.
- No secrets in code, comments, tests, fixtures or logs.

## Workflow

1. Take an issue from the GitHub Project (top of the priority order, not
   blocked). Rules for issues and labels:
   [docs/agents/issues.md](../docs/agents/issues.md).
2. Branch from an up-to-date `main`: `<type>/<short-kebab-description>`,
   with the commit types from
   [docs/agents/commit-style.md](../docs/agents/commit-style.md).
3. Commit in Conventional Commits with a body that explains why.
4. Open a PR using the template: fill the `kp:meta` header and keep the
   `Closes #<n>` line so merging closes the issue
   ([docs/agents/metadata.md](../docs/agents/metadata.md)). CODEOWNERS
   requests the other student's review automatically.
5. Merge with a merge commit (no squash) after approval and green CI.

New issues use the issue forms (decision, task, research, bug).

Design decisions are recorded as ADRs:
[docs/agents/adr-workflow.md](../docs/agents/adr-workflow.md).

## Review

- A human approves every merge, whether the author is a person or an agent,
  and whether or not CI is green. Nobody merges their own PR.
- Review in this order: does it solve the issue and respect the ADRs; is
  the verification real evidence; is any doc now wrong; only then style.
- Agents never merge. An agent-written PR gets more scrutiny, not less: it
  is produced faster and reads more convincingly than it was reasoned.

## Definition of Done

See [AGENTS.md section 7](../AGENTS.md#7-definition-of-done).
