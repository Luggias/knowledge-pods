---
summary: The implementation planning layer - when a plan may be written, what it must contain and how it becomes issues. The plan for the core prototype is prototype.md.
read_when:
  - Asked to plan implementation, or to start implementing a component.
  - Creating implementation issues for a milestone.
---

# Implementation planning

A plan turns accepted ADRs and finished specifications into work. It
never resolves an architectural question: a plan that needs a decision is
blocked until the decision is recorded (`docs/agents/documentation.md`).

## When a plan may be written

At any time; parts that are not ready are listed under "Blocked by". When
implementation may start: `docs/agents/documentation.md` ("Plan and
implementation").

## What a plan contains

1. **Basis:** the ADRs, architecture documents and specifications it
   implements.
2. **Phases:** in order, each with what it delivers.
3. **Tasks:** per phase, each with the specification it implements, the
   tasks it depends on, the tests to write first, and a "Done when" that
   someone else can check.
4. **Validation:** how a phase is verified as a whole.
5. **Constraints:** what the implementation must respect (hard rules in
   `AGENTS.md`, limits in the ADRs).
6. **Blocked by:** per part that is not ready, what blocks it (a
   `proposed` ADR, a missing specification, an open decision), each with
   its issue. Tasks of such a part stay blocked.

## From plan to work

The plan is a file in this folder. Each task becomes a `task` issue
(`docs/agents/issues.md`) with its dependencies as "blocked by" and its
milestone; the plan links to the issues.

Plans: [prototype.md](prototype.md) (core prototype, M3 and M4);
[project-pod.md](project-pod.md) (the Project Pod and shared groups,
after the prototype).
