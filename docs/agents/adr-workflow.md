---
summary: When and how to write, review, accept, supersede, amend, deprecate or reject an Architecture Decision Record (MADR), and how ADRs relate to decision issues and to the other documentation layers.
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
2. Prepare 2 to 4 options with costs and a recommendation; the maintainers
   decide.
3. Write `docs/adr/NNNN-short-title.md` from `docs/adr/0000-template.md`
   with status `proposed`, in the same PR as the first change it shapes,
   or alone. A proposed ADR is a draft: it may be rewritten, split or
   renumbered until it is accepted. It states only what holds; how the
   draft changed belongs in the commits and in `docs/report-notes.md`.
4. Review: the agent reviews of `AGENTS.md` section 4; the other
   maintainers may review the PR. Before acceptance, run the skill
   `consistency-check` on the ADRs it touches. Rules an agent derived
   while writing are listed in the PR description for review.
5. The maintainer who decides sets the status to `accepted`, by a commit
   on the PR, and replaces the "Deciders" line with their own name; no
   second maintainer's approval is needed. That commit comes after the
   last review round, so the branch is reviewed again before the merge
   (`AGENTS.md` section 4). The PR then closes the decision issue,
   which unblocks the dependent issues. A maintainer also sets
   `deprecated` or `rejected` alone, by a commit on the PR, stating
   why and since when; the "Deciders" line changes only on
   acceptance.
6. After acceptance, the architecture documentation and the
   specifications are brought in line in the same PR or the next one
   (`docs/agents/documentation.md`).
7. An accepted ADR is never rewritten to reflect a later change of mind.
   A new ADR supersedes the old one: the old one's status becomes
   `superseded by ADR-NNNN`, and the new one names the ADR it replaces
   under "Links". When a later decision replaces only some rules of an
   accepted ADR and the rest stays as decided, a new ADR amends it
   instead: the new ADR quotes each rule it replaces and names the
   amended ADR under "Links"; on acceptance of the new ADR, the old
   one's status becomes `accepted, amended by ADR-NNNN` and each
   replaced rule gets a one-line note pointing to the new ADR. Nothing
   else in the old ADR changes, so references to it stay valid.
   Corrections that change no decision (a broken link, a typo) are
   allowed and say so in the commit message.

## Statuses

| Status | Meaning |
|---|---|
| `proposed` | Draft. May be rewritten, split or renumbered |
| `accepted` | Decided by the maintainer or maintainers named under "Deciders". Changed only by superseding or amending |
| `accepted, amended by ADR-NNNN` | Still in force; the rules marked in it are replaced by a later ADR |
| `superseded by ADR-NNNN` | Replaced by a later decision |
| `deprecated` | No longer applies, and nothing replaces it, for example because the part it governs was dropped. States why and since when |
| `rejected` | Proposed and not accepted. Kept so that the reasoning is not lost |

An ADR is never deleted; its number is never reused.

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
- An ADR names the ADRs it depends on, and the ones it supersedes or
  amends, under "Links".
- A rejected option is kept with its drawbacks. When an ADR is rewritten,
  compare it item by item with the previous version, so that no option,
  drawback or limit is lost (skill `adr`).
- Agents may draft ADRs but never set status `accepted`, `deprecated` or
  `rejected` without a maintainer's explicit decision, and never turn an
  open question into a decision.
