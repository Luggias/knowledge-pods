---
name: architecture-review
description: Critically review the architecture of knowledge-pods as a senior architect - completeness, consistency, boundaries, failure, security, underspecified contracts - and raise one finding at a time for the maintainers to decide. Use when the user asks to review, challenge or assess the architecture or a group of ADRs, or before ADRs are accepted.
---

# Architecture review

Goal: find what is wrong or missing in the architecture, and let the
maintainers decide what to do about each finding. You challenge; you do not
decide.

## 1. Load the architecture

- `docs/README.md`, `docs/agents/documentation.md`, `docs/glossary.md`.
- All ADRs (`scripts/docs-list`), `docs/architecture/*.md`, `docs/spec/`.
- Open `decision` issues: `gh issue list --label decision --state open`.
- Note the status of each ADR; a `proposed` ADR is still open to change,
  an `accepted` one only through a superseding ADR.

## 2. Assess, holistically first

Check each dimension and write down findings with file and line:

| Dimension | Questions |
|---|---|
| Completeness | Is every component, interface, flow and failure case decided? What is assumed but never stated? |
| Consistency | Do ADRs contradict each other, the architecture docs, the README or the glossary? |
| Context boundaries | Does every component have one responsibility and own its data? Does logic or knowledge leak across a boundary? |
| Decentralization | Does anything centralize memory, access or availability? Does it all stay in the owner's Pod under the owner's control? |
| Coupling and cohesion | Hidden or circular dependencies? Components that know too much of each other? Abstractions without a second use? |
| Failure | What happens when a step stops half-way, a device is offline, two devices act at once, a server refuses? |
| Security and privacy | Who can do what with which identity? Which rule is enforced by the Solid server, by our code, by a model, by a person? See `docs/architecture/threat-model.md` |
| Contracts | Which interfaces are named but not specified? What does the specification layer still lack? |
| Scale and cost | What grows with items, readers, Pods, roles? What costs money per call? |

Separate actual flaws (a contradiction, a missing rule, a broken
guarantee) from preferences (another way that would also work). Report
preferences only as such.

## 3. Prioritise

Rank findings by consequence:

1. **Critical:** a stated guarantee does not hold, or two decisions
   contradict each other.
2. **High:** a component or flow is missing or undefined, so it cannot be
   specified.
3. **Medium:** a failure case, cost or limit is not addressed or not
   stated.
4. **Low:** wording, terms, references.

Show the user the ranked list with one line per finding, then stop.

## 4. Discuss one finding at a time

Start with the most consequential. For each finding:

- Explain it with a concrete example.
- Offer 2 to 4 options, each with its drawbacks; recommend one and say
  why. Use AskUserQuestion.
- Do not decide. Do not edit an ADR before a maintainer decided
  (`AGENTS.md` section 3). Check that the user is one as the skill
  `adr` says (step 2).
- When a maintainer decided, record it with the skill `adr`, including the
  rejected options and their drawbacks, then update the other layers
  (`architecture-docs`) and the report notes.
- Keep the list of findings current: open, decided, deferred (with
  issue).

## 5. Close

- When all findings are decided or deferred, run `consistency-check`.
- Report what was decided, where it is recorded, and what remains open.
- Never state that the architecture is ready; that is the skill
  `readiness`.
