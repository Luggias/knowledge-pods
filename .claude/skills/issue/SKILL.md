---
name: issue
description: Create a GitHub issue in knowledge-pods with the same structure as the issue forms (decision, task, research, bug), correct labels, blocked-by links and Project entry. Use when the user asks to open, file, create or track an issue, decision or task.
---

# Issue

Schema: `docs/agents/metadata.md` (headings per kind). Rules:
`docs/agents/issues.md`.

1. **Search first:** `gh issue list --search "<keywords>" --state all`. If a
   match exists, propose a comment on it instead.
2. **Clarify** kind, area, priority, milestone (see the table in
   `docs/agents/issues.md`), and what it blocks or is blocked by.
   Ask with 2 to 4 options where unclear.
3. **Draft** the body with the `### ` headings of the kind, in order. Cite
   public sources only; nothing from `shared-data/`, no em dashes. "Done
   when" must be checkable by someone else.
4. **Show the draft** (title, labels, body, relations) and wait for
   approval.
5. **Create:**
   `gh issue create --title "..." --label "<kind>,area:<a>,p<n>" --milestone "<title>" --body-file -`
6. **Relations:** for each blocking issue
   `gh api -X POST repos/Luggias/knowledge-pods/issues/<n>/dependencies/blocked_by -F issue_id=$(gh api repos/Luggias/knowledge-pods/issues/<blocking> --jq .id)`
7. **Project:** `gh project item-add 3 --owner Luggias --url <issue url>`.
8. Report the URL. Assign nobody unless asked.
