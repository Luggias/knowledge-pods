---
summary: Map of the documentation - what each area is for, which document is authoritative for which subject, how the layers relate, and the reading order for contributors and agents.
read_when:
  - Starting on the project, or looking for where something is documented.
  - Adding a new document.
---

# Documentation

Where things are documented and which document decides. For the rules
behind this structure see
[agents/documentation.md](agents/documentation.md).
`scripts/docs-list` prints every document with its summary and when to
read it; this page is the map, the script is the index.

## Reading order

New contributors and agents read, in this order:

1. [../README.md](../README.md): what the project is.
2. This page.
3. [../AGENTS.md](../AGENTS.md): binding rules for everyone.
4. [glossary.md](glossary.md): the terms.
5. [architecture/overview.md](architecture/overview.md): the system.
6. The ADRs for the area you work on (`scripts/docs-list`, or the table
   in the overview).
7. [agents/](agents/): how we work (issues, commits, pull requests,
   ADRs).

## The four layers

```mermaid
flowchart TD
  A[ADRs: why] --> B[Architecture: what]
  B --> C[Specifications: exactly how]
  C --> D[Implementation plan: in what order]
  D --> E[Code]
```

A lower layer never decides; it rests on the layer above it.

| Layer | Location | Authoritative for |
|---|---|---|
| Architecture decision records | [adr/](adr/) | Decisions, rejected options, consequences, limits |
| Architecture documentation | [architecture/](architecture/) | Components, boundaries, identities, interfaces, flows, threats |
| Technical specifications | [spec/](spec/) | Formats, schemas, contracts, invariants, errors |
| Implementation plan | [plan/](plan/) | Phases, tasks, dependencies, acceptance criteria |

## Where things belong

| If you want to know | Look in |
|---|---|
| Why something is designed the way it is | The ADR (`adr/`) |
| Which component does what | [architecture/overview.md](architecture/overview.md) |
| What happens step by step | [architecture/data-flows.md](architecture/data-flows.md) |
| What the design protects against, and what not | [architecture/threat-model.md](architecture/threat-model.md) |
| What a term means | [glossary.md](glossary.md) |
| The exact format of something | [spec/](spec/) |
| What to build next | [plan/](plan/), and the GitHub Project |
| How to write an ADR, issue, commit, PR | [agents/](agents/) |
| What the report has to say | [report-notes.md](report-notes.md) |
| How we use AI agents | [ai-usage.md](ai-usage.md) |
| A visual tour of the architecture | [architecture.html](architecture.html) (open in a browser) |

## Other places

| Location | Content |
|---|---|
| [../AGENTS.md](../AGENTS.md), [../CLAUDE.md](../CLAUDE.md) | Rules for agents and humans; Claude Code specifics |
| [../.github/CONTRIBUTING.md](../.github/CONTRIBUTING.md) | Setup, onboarding, how to contribute |
| `../.claude/skills/` | Reusable agent procedures (listed in `AGENTS.md`) |
| GitHub Issues and Project | Backlog, open decisions, milestones |
