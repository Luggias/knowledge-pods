---
summary: Machine-readable structure of PRs (hidden kp:meta YAML header) and issues (issue form headings); the single schema skills and humans follow.
read_when:
  - Opening or editing a pull request.
  - Creating an issue from the CLI or as an agent.
  - Parsing PRs or issues in a script or skill.
---

# PR and issue metadata

One schema, used by the templates, the `/pr` and `/issue` skills, and anyone
parsing PRs or issues. Change it here first, then the templates and skills.

## Pull requests: `kp:meta` header

The PR body starts with a hidden YAML block, then a **visible** closing line.
GitHub ignores closing keywords inside HTML comments, so `Closes #<n>` must
stay outside the comment for the merge to close the issue.

```markdown
<!-- kp:meta
type: feat
area: sharing
risk: low
adrs: []
cost: none
agent_assisted: true
-->
Closes #12
```

| Key | Values | Meaning |
|---|---|---|
| `type` | `feat` `fix` `docs` `style` `refactor` `perf` `test` `build` `ci` `chore` `revert` | Same as the PR title's conventional-commit type |
| `area` | `pods` `memory` `sharing` `harness` `infra` `docs` `presentation` | Matches the issue's `area:*` label |
| `risk` | `low` `medium` `high` | low: additive, reversible, no access-control or data-model change; medium: data model, memory format, dependency or interface; high: decides who can read or write memory, or could expose data or secrets |
| `adrs` | list of ADR numbers, e.g. `[4, 7]`, or `[]` | ADRs added or superseded |
| `cost` | `none` or a short note with approval date | New or raised recurring cost |
| `agent_assisted` | `true` `false` | Whether an AI agent wrote a substantial part of the change |

Closing line: `Closes #<n>` (one line per issue). A PR without an issue
writes `No issue: <reason>` instead.

## Issues: form headings

Issue forms (`.github/ISSUE_TEMPLATE/*.yml`) render each field as a `### `
heading followed by its value. That heading structure is the
machine-readable format. `gh issue create` bypasses the forms, so agents
write the same headings (use `/issue`).

| Kind (label) | Headings, in order |
|---|---|
| `decision` | Context, Options, Decision drivers, Done when |
| `task` | Context, Scope, Done when |
| `feature` | Context, Proposal, Done when |
| `research` | Question, Sources, Expected output, Done when |
| `bug` | What happened, Expected behaviour, Steps to reproduce, Version |

Every issue additionally gets one `area:*` and one priority label (`p0` to
`p2`); forms set the kind label automatically, the creator adds the rest.
