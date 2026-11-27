---
summary: The four documentation layers (ADRs, architecture, specifications, implementation plan), what belongs in each, how they depend on each other, and the governing workflow Decide, Document, Validate, Proceed.
read_when:
  - Writing or changing any document under docs/.
  - Deciding where a piece of information belongs.
  - Planning implementation, or checking whether it may start.
---

# Documentation layers and workflow

This document is the single source for how the project's documentation is
organised and how a decision travels through it. `AGENTS.md` and
`.github/CONTRIBUTING.md` link here instead of repeating it.

## The four layers

| Layer | Answers | Location | Authoritative for |
|---|---|---|---|
| Architecture decision records (ADRs) | Why is it like this, what was rejected, what does it cost? | `docs/adr/` | Decisions, alternatives, consequences, limits, open points |
| Architecture documentation | What does the system look like? | `docs/architecture/` | Components, boundaries, ownership, identities, flows, threats |
| Technical specifications | Exactly how does each part behave? | `docs/spec/` | Formats, schemas, vocabularies, tool contracts, invariants, errors |
| Implementation plan | In what order is it built, and when is a part done? | `docs/plan/` | Phases, tasks, dependencies, acceptance criteria, tests |

Supporting documents:

| Document | Purpose |
|---|---|
| `docs/README.md` | Map of the documentation and reading order |
| `docs/glossary.md` | One definition per term used across documents |
| `docs/agents/` | How we work: ADR workflow, issues, commits, metadata, this file |
| `docs/report-notes.md` | Points the project report has to cover, including the history of decisions |
| `docs/ai-usage.md` | How we use AI agents, guardrails, lessons learned |

## Rules between the layers

1. **Decisions live in ADRs only.** A lower layer never decides. If writing
   architecture documentation, a specification or a plan needs a decision
   that no ADR covers, stop, open a `decision` issue
   (`docs/agents/issues.md`) and record the gap in the document as an open
   question.
2. **One home per statement.** Every fact, rule or definition stands in
   exactly one document. Other documents link to it. A summary may repeat
   a rule in one sentence if it links to the source.
3. **Each layer respects the one above.** Architecture documentation
   describes what the ADRs decided. A specification stays inside the
   boundaries the architecture draws. A plan builds what the
   specifications define.
4. **Status follows the ADRs.** Architecture documentation and
   specifications are as binding as the ADRs they rest on. While those ADRs
   are `proposed`, the documents describe a proposed architecture and say
   so at the top.
5. **Changes travel together.** A change in one layer that makes another
   layer wrong corrects it in the same pull request (Definition of Done,
   `AGENTS.md` section 7).
6. **History belongs elsewhere.** Documents state what holds. How a
   decision changed, and why, goes into the commit message and into
   `docs/report-notes.md`, not into the document.

## Marking what is not settled

Every document uses the same markers, so that unresolved points can be
found by search:

| Marker | Meaning | Must name |
|---|---|---|
| **Open point** | A question that needs a decision | The issue that tracks it |
| **Not verified** | A statement taken from a specification, documentation or memory and not yet tested | The issue or test that will verify it |
| **Assumption** | A premise the document relies on that nobody has decided | Who can confirm it |
| **Limit** | Something the chosen design does not achieve, by design | The ADR that accepts it |

A speculative statement is never written as a fact. When in doubt, mark it.

## Engineering principles

These are requirements for every component and every document that
describes one. They are stated once, in
[`docs/architecture/overview.md`](../architecture/overview.md#principles).

## The governing workflow

**Decide, Document, Validate, Proceed.**

1. Establish requirements and principles (README, architecture overview).
2. Develop and review the architecture (skill `architecture-review`).
3. Identify the decisions it needs, each as a `decision` issue with
   options and drawbacks.
4. Agree on each decision and record it as an ADR (skill `adr`).
5. Bring the architecture documentation in line (skill
   `architecture-docs`).
6. Complete and validate the technical specifications.
7. Check all layers against each other (skill `consistency-check`).
8. Repeat from step 2 until the architecture is complete (skill
   `readiness` reports what is missing per component).
9. Write and keep the implementation plan (`docs/plan/`); this can start
   before step 8 is finished.
10. Implement each component once it is ready.

Rules:

- A decision is complete only when it is agreed by both students,
  recorded in an ADR, and every affected layer reflects it.
- **Plan and implementation.** This is the one home of this rule; other
  documents link here.
  - An implementation plan may be written at any time. It decides
    nothing: every part that rests on a `proposed` ADR, a missing
    specification or an open `decision` issue is listed under "Blocked
    by" with that issue, and its tasks stay blocked. A plan never
    resolves an architectural question.
  - Implementation of a component begins only when the skill `readiness`
    found that component ready and its tasks are in the plan. Readiness
    is judged per component: one component can be built while others
    are still blocked.
  - `readiness` reports; it forbids no plan. What it finds missing goes
    into the plan under "Blocked by".
- ADRs, architecture documentation and specifications are living
  documents and change together.

## Who does what

- The students decide, accept ADRs and approve pull requests.
- **Specifications need one student, not both.** This is the one home
  of this rule; other documents link here.
  - A pull request that changes only specifications (`docs/spec/*.md`)
    and has `risk: low` in its `kp:meta` header
    (`docs/agents/metadata.md`) may be merged by its author, once the
    agent reviews of `AGENTS.md` section 4 have reviewed the branch as
    it is merged and no finding is left open. Any other specification
    change is approved by the other student, as every other pull
    request is. In neither case are its details put to both students
    one by one.
  - For a pull request its author may merge, the fresh review also
    checks the proposed `risk` against `docs/agents/metadata.md` and
    that the change decides nothing beyond its ADRs; it has to confirm
    `risk: low`. A finding kept with a reason counts as open here: the
    pull request then needs the other student's approval. A change that
    needs the security read of `AGENTS.md` section 4 (who can read or
    write what, credentials, sign-in) is never `risk: low`.
  - The student who merges or approves settles the details there, but
    only details no ADR has to decide (rule 1). An agent settles none;
    it marks what it filled in as an **Assumption**. Before merging,
    the student settles each such Assumption or keeps it, naming who
    confirms it.
  - A merged specification is accepted, as far as the ADRs it rests on
    are (rule 4); `docs/spec/README.md` lists it as accepted.
  - A student merges; an agent never does. Accepting an ADR still needs
    both students (`docs/agents/adr-workflow.md`).
- Agents propose options, draft documents and run the checks. An agent
  never decides an architectural question, never turns an open question
  into a decision, and never sets an ADR to `accepted`
  (`docs/agents/adr-workflow.md`).

## Links

- `docs/agents/adr-workflow.md` (how an ADR is written, accepted and
  superseded)
- `docs/agents/issues.md` (decision issues)
- `AGENTS.md` (binding rules for agents and humans)
