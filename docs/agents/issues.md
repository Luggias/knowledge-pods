---
summary: GitHub Issues as backlog - labels, decision flow, blocked-by links and how to write an issue.
read_when:
  - Creating, updating, picking up or closing a GitHub issue.
  - Planning work or checking what is open.
---

# Issues and backlog

GitHub Issues plus the GitHub Project board are the backlog. ADRs and
`docs/` say why things are shaped as they are; issues say what to do.
Where an issue and a doc disagree, say so and offer to fix the stale one.

## Before creating

- Search first (`gh issue list --search "..."`, `gh search issues`). Comment
  on an existing issue instead of duplicating it.
- Cite public sources (papers, ADRs, code, docs); never copy content from
  `shared-data/`.

## Labels

Every issue gets exactly one kind, one area and one priority.

| Group | Labels |
|---|---|
| Kind | `decision` (output is an ADR), `task`, `feature`, `bug`, `research` |
| Area | `area:pods`, `area:memory`, `area:sharing`, `area:harness`, `area:infra`, `area:docs`, `area:presentation` |
| Priority | `p0` (now, blocks others), `p1` (next), `p2` (later) |

## Project board

Every issue is on the GitHub Project "BP Project" (number 3). Status values:
Ideas, Backlog, Todo (ready to pick up), In progress, In review, Done, and
Waiting (halted on a third party, e.g. supervisor feedback). Priority lives
in the labels, not in a board field. Moving to In progress when starting
and to In review when the PR opens:
`gh project item-edit` (see `gh project field-list 3 --owner Luggias`).

## Decisions and dependencies

- A deferred design or implementation decision is an issue labelled
  `decision`. It is closed by the PR that adds its ADR.
- Dependencies use GitHub's native "blocked by" relation, not text lists.
  Agents set it with
  `gh api -X POST repos/Luggias/knowledge-pods/issues/<n>/dependencies/blocked_by -F issue_id=<blocking issue database id>`.

## Writing an issue

- On the web, use the issue forms (decision, task, research, bug). Agents
  use `/issue`, which writes the same `### ` headings per kind
  (`docs/agents/metadata.md`), because `gh issue create` bypasses forms.
- **Context:** why it matters, naming the source (doc section, paper, ADR,
  measurement).
- **Scope:** what is in and what is explicitly out.
- **Done when:** a condition someone else can check, including the
  verification step (a test, a command, a reviewed document). Not "it works".
- Issues close through the PR that resolves them (`Closes #<n>` in the PR
  body), not by hand.
- Cite `path/file:line` for claims about code.
- Assign nobody by default. An assignee is a claim about a person's workload.

## Closing

Never close or delete an issue without being asked. Verify, comment with
the evidence, and let the students decide.
