---
name: architecture-docs
description: Write or update the architecture documentation of knowledge-pods (docs/architecture/ and the HTML page) so that it describes exactly what the ADRs decide - components, boundaries, identities, interfaces, data ownership, flows, threats - without introducing decisions. Use after ADRs change, or when asked to document or explain the architecture.
---

# Architecture documentation

Rules: `docs/agents/documentation.md`. The architecture layer describes;
it never decides.

## 1. Find what changed

- Which ADRs changed since the architecture docs were last updated
  (`git log -- docs/adr/ docs/architecture/`).
- Read those ADRs in full, and `docs/glossary.md`.

## 2. Update the documents

| Document | Holds |
|---|---|
| `docs/architecture/overview.md` | Principles, components with responsibility, ownership, identity and what they do not do; identities; interfaces; data ownership; dependencies; stages |
| `docs/architecture/data-flows.md` | Each main flow as numbered steps, with the component and identity per step, and what a stop half-way leaves behind |
| `docs/architecture/threat-model.md` | Assets, trust boundaries, threats with protection and enforcer, accepted limits, levels of contextual integrity |
| `docs/architecture.html` | The same content as a visual page; updated after the Markdown |

Rules for every statement:

- It links to the ADR that decides it.
- It uses the terms of `docs/glossary.md`.
- It does not repeat an ADR's reasoning; it states the result and links.
- The status line at the top says whether the ADRs it rests on are
  `proposed` or `accepted`.

## 3. When something is not decided

If a description needs something no ADR decides (a component without a
stated owner, an interface without a rule, a flow with an undecided
step):

- Do not fill the gap.
- Write it as **Open point** with an issue number; open a `decision`
  issue if none exists (skill `issue`).
- Report it to the user.

## 4. Check

- Every component in the ADRs appears in the overview, and nothing
  appears there that no ADR decides.
- Every link resolves.
- Run `consistency-check` on the changed documents.
