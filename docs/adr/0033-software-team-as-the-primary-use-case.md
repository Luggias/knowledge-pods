---
summary: The software team sharing project memory is the primary use case, built in the prototype and its test scenarios; the personal assistant that respects preferences of family and friends is the secondary use case, instantiated conceptually with its Pod layout, grants and a walk-through, not built.
read_when:
  - Writing test scenarios, fixtures or the evaluation.
  - Choosing example data for documentation or the report.
  - Deciding whether a feature is needed in the prototype.
---

# 0033. The software team as the primary use case

- Status: proposed
- Date: 2026-11-21
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #13

## Context and problem statement

The project shows that the framework is general by applying it to two
use cases: a software team sharing project memory, and a personal
assistant that takes the preferences of family or friends into
account. Time allows building one; the other is instantiated
conceptually. The test scenarios, the fixtures and the evaluation
depend on which one is built.

## Decision drivers

- Generality: two use cases that differ in who shares what
- Fit with the accepted ADRs (default topics ADR-0025, memory types
  ADR-0029)
- Realistic data without personal data in fixtures (`AGENTS.md`)
- Effort within M3 (2026-11-27) and M4 (2026-12-03)

## Considered options

1. Build the software team; instantiate the personal assistant
   conceptually
2. Build the personal assistant; instantiate the software team
   conceptually
3. Build both

## Decision outcome

Chosen option: "Option 1", because the accepted ADRs already lean on
it (shared conventions as procedural memory, ADR-0029; a project topic
added by the owner, ADR-0025), and a team's project memory can be
produced realistically without anyone's personal data.

Primary use case, built:

- Two team members, each with their own Pod and default agent, work
  on one project. Each adds a topic for the project (for example
  `project-x`, ADR-0025).
- Their agents `remember` facts about the project (semantic: "the
  test server runs Community Solid Server 7.3.0"), decisions as
  episodes ("on 2026-11-03 the team chose JSON-LD for items") and
  conventions as rules ("commits follow Conventional Commits"), which
  wait for the owner's confirmation (ADR-0029).
- Each member grants the other read access to the project topic in
  the owner tool. The other member's agent, in another harness,
  `recall`s the project memory, and sees the other's rules only as
  data to adopt (ADR-0029).
- Items in the members' other topics, for example `health`, stay
  unreadable; an item about health that the classifier filed under the
  project topic is held back (ADR-0014).
- Test scenarios and fixtures use invented members (for example
  "Alex" and "Sam") and an invented project, not the students' data.

Secondary use case, instantiated conceptually:

- A person's assistant plans a dinner for their family. A family
  member grants the person read access to their `food` topic; their
  `health` topic is in `always_ask` (ADR-0025) and is not shared, so
  an allergy reaches the assistant only if the family member released
  it in `food` or shared it explicitly.
- It is shown in the report with its Pod layout, the grants, the
  `privacy.md` of the family member (ADR-0024) and a step-by-step
  walk-through of `remember` and `recall` against the accepted ADRs.
  No code is written for it.

### Consequences

- Good: test scenarios follow from the ADRs as they stand; no ADR has
  to be revisited.
- Good: the students can produce and judge realistic project memory
  from their own way of working, without putting personal data in
  fixtures.
- Good: the two use cases differ in the dimension that matters for
  contextual integrity: colleagues sharing work, family sharing
  personal preferences.
- Bad: the built case shows mostly low-sensitivity data; the topics
  where contextual integrity matters most (`health`, `personal`)
  appear in the built case only as what stays private.
- Bad: the secondary case is argued, not demonstrated; claims about it
  are claims about the design, not measurements.

### Limits

- Generality is shown by one built and one conceptual case, not two
  built ones.

### Later steps

- Build the personal assistant on the same framework. Condition: the
  primary case and the evaluation are done before hand-in.

## Pros and cons of the options

### Option 1: Build the software team

- Good: fits ADR-0025 and ADR-0029 as written; realistic data without
  personal data; the students are a team themselves.
- Bad: the built case shows little sensitive data; contextual
  integrity is shown mostly by what stays private.

### Option 2: Build the personal assistant

- Good: a stronger privacy story: health, food and personal
  preferences shared within a family show contextual integrity
  directly.
- Bad: test data would be invented personal data, which is touchy to
  produce and to judge for plausibility; ADR-0029's case for shared
  procedural memory rests on the team, and would have to be revisited.

### Option 3: Build both

- Good: generality demonstrated, not argued.
- Bad: two sets of scenarios and fixtures and two evaluations; does
  not fit the time between M3 and hand-in.

## Links

- Issue #13; related #14 (evaluation), #7 (memory types)
- ADR-0014 (holding back), ADR-0024 (`privacy.md`), ADR-0025 (default
  topics), ADR-0029 (memory types)
- Project proposal (use cases)
