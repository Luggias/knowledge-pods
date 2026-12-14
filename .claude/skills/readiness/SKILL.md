---
name: readiness
description: Decide, component by component, whether knowledge-pods is ready for implementation - decisions accepted, architecture and specifications complete and precise, no blocking contradiction - and produce an explicit verdict with blockers. Use before starting implementation of a component, when writing or updating the implementation plan (to list what blocks each part), or when asked whether the project is ready.
---

# Readiness

Rules: `docs/agents/documentation.md` ("Plan and implementation") and
`docs/plan/README.md`. This skill reports; it forbids no plan.
Documents existing is not readiness; their completeness and quality
are.

## 1. Choose the scope

A verdict is per component (`docs/architecture/overview.md`) or per
planned phase. Ask the user which, if not given.

## 2. Check, per component

| Criterion | Ready when |
|---|---|
| Decisions | Every ADR the component rests on is `accepted`. No open `decision` issue blocks it |
| Architecture | The component's responsibility, owned data, identity, interfaces and flows are described in `docs/architecture/` and match the ADRs |
| Specifications | Every contract the component implements is specified in `docs/spec/`: fields, types, invariants, errors, examples. "Belongs to the specification" in an ADR is not a specification |
| Dependencies | The components it depends on are ready, or their interface is specified and stable |
| Consistency | `consistency-check` finds no contradiction and no stale statement in the documents concerned |
| Prerequisites | The stack, the Solid server and anything else it needs to run are decided |
| Verification | It is stated how the component will be tested; open "Not verified" points it relies on have a plan to be verified |

## 3. Separate blockers from deferrable details

- **Blocker:** anything that would force the implementer to decide
  architecture: an undecided rule, an unspecified contract, a
  contradiction, an unaccepted ADR.
- **Deferrable:** a detail that can be settled in code review without
  changing a boundary or a contract, for example a default value the
  ADR leaves to the evaluation. Name it and say why it can wait.
- When in doubt, it is a blocker.

## 4. Verdict

Report per component:

```
Component: <name>
Verdict: ready | not ready
Blockers: <list, each with file and issue>
Deferrable: <list, each with why it can wait>
Rests on: <ADRs, specifications>
```

Then one summary line for the scope. Never state "ready" for a component
with a blocker, and never for the project as a whole because single
components are.

## 5. After the verdict

- Not ready: list what has to happen next, in order. In the plan, the
  blockers go under "Blocked by" and the component's tasks stay blocked;
  nothing of the component is implemented.
- Ready: the component may be implemented once its tasks are in the plan
  (`docs/plan/`). The maintainers decide whether to start it.
