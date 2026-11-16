---
summary: When and how to write an Architecture Decision Record (MADR) and how ADRs relate to decision issues.
read_when:
  - Making, proposing or reviewing a design or technology decision.
  - Closing an issue labelled decision.
  - Changing code in an area covered by an ADR.
---

# ADR workflow

Architecture Decision Records capture why the system is shaped the way it
is. They act as guardrails: before changing an area, read the ADRs that
cover it (`scripts/docs-list` shows their summaries).

## When to write one

Write an ADR for any decision that is costly to reverse or that other work
depends on: language and stack, data model and memory format, Pod layout,
access control, interfaces (API, MCP tools), dependencies, licence.

## Lifecycle

1. An open decision is a GitHub issue labelled `decision` (see
   `issues.md`). Issues that depend on it are linked as "blocked by".
2. Prepare 2 to 4 options with costs and a recommendation; the students
   decide.
3. Write `docs/adr/NNNN-short-title.md` from `docs/adr/0000-template.md`
   with status `proposed`, in the same PR as the first change it shapes,
   or alone. A proposed ADR is a draft: it may be rewritten, split or
   renumbered until it is accepted. It states only what holds; how the
   draft changed belongs in the commits and in `docs/report-notes.md`.
4. Both students set the status to `accepted`. The PR then closes the
   decision issue, which unblocks the dependent issues.
5. An accepted ADR is never rewritten to reflect a later change of mind.
   A new ADR supersedes the old one; the old one's status becomes
   `superseded by ADR-NNNN`.

## Rules

- Numbering is sequential with four digits; never reuse a number.
- Front matter `summary` is one line stating the decision itself (e.g.
  "Memory is stored as JSON-LD resources, one per memory item"), so the
  index is useful without opening the file.
- `read_when` lists the code areas and tasks the ADR governs.
- One ADR holds one decision, and every rule stands in exactly one ADR;
  other ADRs refer to it.
- Under "Decision outcome", besides "Consequences", an ADR uses these
  sections where it has something to say: "Limits" (what the decision
  does not achieve), "Later steps" (described and not built, with the
  condition for taking them), "Open points" and "Not verified". Every
  open or unverified point names the issue that tracks it.
- Agents may draft ADRs but never set status `accepted` without the
  students' explicit decision.
