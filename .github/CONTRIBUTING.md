# Contributing

Working agreements for Pods of Knowledge. The licence is still to be
decided (#15); until then see [LICENSE](../LICENSE).

The binding rules for humans and AI agents are in
[AGENTS.md](../AGENTS.md). This file covers setup and collaboration; it
links rather than repeats.

## Onboarding

Read in this order before your first change:

1. [README.md](../README.md): what the project is.
2. [docs/README.md](../docs/README.md): where everything is documented.
3. [AGENTS.md](../AGENTS.md): binding rules, for humans as well.
4. [docs/glossary.md](../docs/glossary.md): the terms we use.
5. [docs/architecture/overview.md](../docs/architecture/overview.md):
   the system, its components and their boundaries.
6. The ADRs for the area you work on ([docs/adr/](../docs/adr/)).
7. [docs/agents/documentation.md](../docs/agents/documentation.md): how
   the documentation layers work together.

Then run the setup below and pick an issue.

## Documentation layers

| Layer | Answers | Location |
|---|---|---|
| ADRs | Why, and what was rejected | [docs/adr/](../docs/adr/) |
| Architecture | What the system looks like | [docs/architecture/](../docs/architecture/) |
| Specifications | Exactly how each part behaves | [docs/spec/](../docs/spec/) |
| Implementation plan | In what order it is built | [docs/plan/](../docs/plan/) |

A lower layer never decides; a change that makes another layer wrong
corrects it in the same PR. Details:
[docs/agents/documentation.md](../docs/agents/documentation.md).

## Setup

Prerequisites:

- git, and gitleaks (`brew install gitleaks`)
- Claude Code or another agent harness that reads `AGENTS.md` (optional)
- Node.js 26 LTS, the version in `.nvmrc` (ADR-0026)

Once per clone:

```sh
npm install         # dependencies and the git hooks (lefthook): gitleaks, em dash, shared-data guard, lint, format
scripts/docs-list   # index of docs and ADRs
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
4. Have the branch reviewed by a fresh agent instance that did not
   write it: a code review, and for code, configuration or
   dependencies also a security review (in Claude Code `/code-review`
   and `/security-review`). Fix what they find or note why it stays,
   and do it again before you re-request a review
   ([AGENTS.md section 4](../AGENTS.md#4-workflow)).
5. Open a PR using the template: fill the `kp:meta` header and keep the
   `Closes #<n>` line so merging closes the issue
   ([docs/agents/metadata.md](../docs/agents/metadata.md)). CODEOWNERS
   requests the other student's review automatically.
6. Merge with a merge commit (no squash) after approval and green CI.

New issues use the issue forms (decision, task, research, bug).

## Architectural changes

- A change that is costly to reverse or that other work depends on needs
  an ADR. When in doubt, it does
  ([adr-workflow.md](../docs/agents/adr-workflow.md#when-to-write-one)).
- Propose it as a `decision` issue with 2 to 4 options and their
  drawbacks; discuss it before writing the ADR.
- Write the ADR as `proposed`. Both students accept it; an accepted ADR
  is changed only by a new ADR that supersedes it.
- Bring the architecture documentation and the specifications in line in
  the same PR or the next one.

## Implementation planning

When a plan may be written and when implementation may start:
[docs/agents/documentation.md](../docs/agents/documentation.md)
("Plan and implementation"). The format of a plan:
[docs/plan/README.md](../docs/plan/README.md).

## Review

- A human approves every merge, whether the author is a person or an agent,
  and whether or not CI is green. Nobody merges their own PR.
- Review in this order: does it solve the issue and respect the ADRs; is
  the verification real evidence; is any doc now wrong; only then style.
- Agents never merge. An agent-written PR gets more scrutiny, not less: it
  is produced faster and reads more convincingly than it was reasoned.

## Definition of Done

See [AGENTS.md section 7](../AGENTS.md#7-definition-of-done).
