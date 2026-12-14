# Contributing

Working agreements for Pods of Knowledge. The licence is still to be
decided (#15); until then see [LICENSE](https://github.com/Luggias/knowledge-pods/blob/main/LICENSE).

The binding rules for humans and AI agents are in
[AGENTS.md](https://github.com/Luggias/knowledge-pods/blob/main/AGENTS.md). This file covers setup and collaboration; it
links rather than repeats.

## Onboarding

Read in this order before your first change:

1. [README.md](https://github.com/Luggias/knowledge-pods/blob/main/README.md): what the project is.
2. [docs/README.md](https://github.com/Luggias/knowledge-pods/blob/main/docs/README.md): where everything is documented.
3. [AGENTS.md](https://github.com/Luggias/knowledge-pods/blob/main/AGENTS.md): binding rules, for humans as well.
4. [docs/glossary.md](https://github.com/Luggias/knowledge-pods/blob/main/docs/glossary.md): the terms we use.
5. [docs/architecture/overview.md](https://github.com/Luggias/knowledge-pods/blob/main/docs/architecture/overview.md):
   the system, its components and their boundaries.
6. The ADRs for the area you work on ([docs/adr/](https://github.com/Luggias/knowledge-pods/tree/main/docs/adr/)).
7. [docs/agents/documentation.md](https://github.com/Luggias/knowledge-pods/blob/main/docs/agents/documentation.md): how
   the documentation layers work together.

Then run the setup below and pick an issue.

## Documentation layers

| Layer | Answers | Location |
|---|---|---|
| ADRs | Why, and what was rejected | [docs/adr/](https://github.com/Luggias/knowledge-pods/tree/main/docs/adr/) |
| Architecture | What the system looks like | [docs/architecture/](https://github.com/Luggias/knowledge-pods/tree/main/docs/architecture/) |
| Specifications | Exactly how each part behaves | [docs/spec/](https://github.com/Luggias/knowledge-pods/tree/main/docs/spec/) |
| Implementation plan | In what order it is built | [docs/plan/](https://github.com/Luggias/knowledge-pods/tree/main/docs/plan/) |

A lower layer never decides; a change that makes another layer wrong
corrects it in the same PR. Details:
[docs/agents/documentation.md](https://github.com/Luggias/knowledge-pods/blob/main/docs/agents/documentation.md).

## Setup

Prerequisites:

- git, and gitleaks (`brew install gitleaks`)
- Claude Code or another agent harness that reads `AGENTS.md` (optional)
- Node.js 26 LTS, the version in `.nvmrc` (ADR-0026)
- pnpm 12 (`brew install pnpm`), the version in `package.json`'s `packageManager` (ADR-0075)

Once per clone:

```sh
pnpm install        # dependencies and the git hooks (lefthook): gitleaks, em dash, shared-data guard, lint, format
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
   [docs/agents/issues.md](https://github.com/Luggias/knowledge-pods/blob/main/docs/agents/issues.md).
2. Branch from an up-to-date `main`: `<type>/<short-kebab-description>`,
   with the commit types from
   [docs/agents/commit-style.md](https://github.com/Luggias/knowledge-pods/blob/main/docs/agents/commit-style.md).
3. Commit in Conventional Commits with a body that explains why.
4. Have the branch reviewed by a fresh agent instance that did not
   write it, with the reviews that
   [AGENTS.md section 4](https://github.com/Luggias/knowledge-pods/blob/main/AGENTS.md#4-workflow) asks for. Fix what
   they find, or propose why it stays (the person who merges decides),
   and do it again before you
   re-request a review.
5. Open a PR using the template: fill the `kp:meta` header and keep the
   `Closes #<n>` line so merging closes the issue
   ([docs/agents/metadata.md](https://github.com/Luggias/knowledge-pods/blob/main/docs/agents/metadata.md)). CODEOWNERS
   requests the review of the maintainers other than you automatically.
6. Merge it yourself, if you are a maintainer (otherwise a maintainer
   does; for a change to the list of maintainers see
   [AGENTS.md section 3](https://github.com/Luggias/knowledge-pods/blob/main/AGENTS.md#3-hard-rules)),
   with a merge commit (no squash) once CI is green
   and the agent reviews left no finding open; if commits came after
   the last review round, let a fresh instance review the branch again
   first. No approval is needed (see Review below).

New issues use the issue forms (decision, task, research, bug).

## Architectural changes

- A change that is costly to reverse or that other work depends on needs
  an ADR. When in doubt, it does
  ([adr-workflow.md](https://github.com/Luggias/knowledge-pods/blob/main/docs/agents/adr-workflow.md#when-to-write-one)).
- Propose it as a `decision` issue with 2 to 4 options and their
  drawbacks; discuss it before writing the ADR.
- Write the ADR as `proposed`. The maintainer who decides it sets it to
  `accepted` and is named under "Deciders"; an accepted ADR is changed
  only by a new ADR that supersedes it.
- Bring the architecture documentation and the specifications in line in
  the same PR or the next one.

## Implementation planning

When a plan may be written and when implementation may start:
[docs/agents/documentation.md](https://github.com/Luggias/knowledge-pods/blob/main/docs/agents/documentation.md)
("Plan and implementation"). The format of a plan:
[docs/plan/README.md](https://github.com/Luggias/knowledge-pods/blob/main/docs/plan/README.md).

## Review

- A maintainer merges every PR: its author if they are a maintainer,
  otherwise a maintainer, once CI is green and the agent reviews left
  no finding open. Only the person who merges keeps a finding, and
  writes the reason into the PR before merging; an agent never does.
  A PR that adds or removes a maintainer is merged by a maintainer who
  is not its author (AGENTS.md section 3). The maintainers other than
  the author are asked to review for information and may
  comment; no approval is needed, because the maintainers agree with
  each other directly
  ([AGENTS.md section 4](https://github.com/Luggias/knowledge-pods/blob/main/AGENTS.md#4-workflow)).
- Review in this order: does it solve the issue and respect the ADRs; is
  the verification real evidence; is any doc now wrong; only then style.
- Agents never merge; enabling auto-merge counts as merging. An
  agent-written PR gets more scrutiny, not less: it
  is produced faster and reads more convincingly than it was reasoned.

## Definition of Done

See [AGENTS.md section 7](https://github.com/Luggias/knowledge-pods/blob/main/AGENTS.md#7-definition-of-done).
