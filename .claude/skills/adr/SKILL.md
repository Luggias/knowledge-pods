---
name: adr
description: Create, change, supersede, deprecate or reject an Architecture Decision Record in knowledge-pods, keeping every rejected option and drawback, and bring the other documentation layers in line. Use whenever a decision is taken, an ADR is written or edited, or the user asks whether something needs an ADR.
---

# ADR

Rules: `docs/agents/adr-workflow.md` and `docs/agents/documentation.md`.
This skill is the procedure; it does not repeat the rules.

## 1. Is an ADR needed?

- Yes, if the decision is costly to reverse or other work depends on it
  (`adr-workflow.md`, "When to write one").
- Check first whether an ADR already covers it (`scripts/docs-list`) and
  whether a `decision` issue exists.
- If the question is not decided yet, it is not an ADR: open or update a
  `decision` issue (skill `issue`) and stop.

## 2. Is it decided?

- Only the maintainers decide (`AGENTS.md` section 3). A decision is
  something a maintainer said, in this conversation or in a cited
  issue or PR. Before you record a decision or set a status other
  than `proposed`, check who said it: run `git fetch origin main`,
  take the `*` line of `git show origin/main:.github/CODEOWNERS`
  without the `@`, and compare it, ignoring case, with
  `gh api user --jq .login` for the user, or with the author of the
  cited body or comment. If it finds no maintainer, record nothing as
  decided and set no status other than `proposed`. If the check cannot
  run, ask, and note in the PR that it did not run, so that the
  maintainer who merges checks it.
- Anything you inferred is not decided. Write it into the ADR only after
  asking, or list it in the PR description as "derived, to confirm".
- Never write an open question as if it were answered.

## 3. Write

- New ADR: next free number, from `docs/adr/0000-template.md`, status
  `proposed`.
- One decision per ADR; every rule in exactly one ADR, others link to it.
- Context, drivers, options. Every option, the chosen one included, gets
  its drawbacks under "Pros and cons".
- Rejected options stay, with the reason, in full. Options that were
  weighed in discussion but stand in no document are added too.
- Decision outcome: the rules that hold, without history.
- Consequences (Good and Bad), Limits, Later steps (with condition), Open
  points and Not verified (each with its issue).
- Links: the ADRs it depends on and the ones it supersedes or amends; issues;
  sources.
- Use the terms of `docs/glossary.md`; add a term there if it is new.
- History of the decision goes into the commit message and
  `docs/report-notes.md`, not into the ADR.

## 4. Change an existing ADR

- `proposed`: may be rewritten. After every rewrite, compare the new text
  with the previous version item by item: every rejected option, every
  drawback, every limit, every open point must still be there. Report
  what you compared and what you restored.
- Acceptance: only on a maintainer's explicit decision. Set the status to
  `accepted` and replace the "Deciders" line with that maintainer's name
  (`docs/agents/adr-workflow.md`, rule 5).
- `accepted`: do not rewrite. Write a new ADR that supersedes it, set the
  old status to `superseded by ADR-NNNN`, link both ways. When only some
  rules change and the rest stays, write a new ADR that amends it
  instead (`docs/agents/adr-workflow.md`, rule 7). A correction
  that changes no decision (typo, broken link) is allowed and says so.
- `deprecated` or `rejected`: only on a maintainer's explicit decision;
  state why and since when.

## 5. Bring the other layers in line

- Architecture documentation: skill `architecture-docs`.
- Specifications that the ADR changes: mark them as out of date and open
  an issue if they cannot be fixed in the same PR.
- `docs/report-notes.md`: the decision, its reason and its limits.
- Run `consistency-check` before the PR.

## 6. Never

- Set `accepted`, `deprecated` or `rejected` without a maintainer's
  explicit decision.
- Drop a rejected option or a drawback to make an ADR shorter.
- Decide something in an ADR that no maintainer decided.
