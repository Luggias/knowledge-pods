---
summary: What the architecture documentation contains, how it relates to the ADRs and to the HTML page, and its current status.
read_when:
  - Looking for a description of the system rather than a decision.
  - Changing anything under docs/architecture/.
---

# Architecture documentation

Describes what the system looks like. It introduces no decisions: every
statement rests on an ADR in `docs/adr/` and links to it
(`docs/agents/documentation.md`).

> **Status:** describes ADR-0001 to ADR-0019; fifteen are accepted,
> ADR-0004, ADR-0013, ADR-0018 and ADR-0019 are still proposed.

| Document | Content |
|---|---|
| [overview.md](overview.md) | Principles, components and boundaries, identities, interfaces, data ownership, stages |
| [data-flows.md](data-flows.md) | The main flows step by step |
| [threat-model.md](threat-model.md) | Who is protected against whom, and by what; the limits the ADRs accept |
| [../architecture.html](../architecture.html) | The same architecture as a visual page for reading and presenting; open in a browser |

The Markdown documents are authoritative. The HTML page presents them and
is updated after them.

Keep this layer in line with the ADRs with the skill `architecture-docs`;
check it with `consistency-check`.
