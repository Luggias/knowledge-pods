# Pods of Knowledge

**Selectively shared LLM memory on Solid.**

LLM assistants remember things about their users, but that memory is private
to one person and locked into one tool. Pods of Knowledge is a memory
framework for LLM agents in which memory lives in users' Solid Pods: each
user keeps control of their data and can share selected memories with
specific people, groups or agents, depending on the context.

> **Status:** pre-alpha. Requirements and architecture are being defined;
> there is no code yet. This README follows README-driven design: the
> sections below describe the intended outcome and are filled in before
> the code they describe.

## Intended outcome

_To be written: what a user and a developer can do with the framework._

## Use cases

_To be written: software team memory; personal assistant respecting
preferences of family and friends._

## How it works

_To be written: architecture overview and diagram (Solid Pods, access
control, memory model, agent integration)._

## Getting started

_To be written once the stack is decided._

Contributors: enable the pre-commit hook once per clone:

```sh
git config core.hooksPath .githooks
```

## How we work with AI agents

We build this project with AI coding agents, deliberately and visibly.
Humans own requirements, architecture decisions and reviews; agents propose
options, write tests and code, and every change goes through a reviewed pull
request. Guardrails range from instructions ([AGENTS.md](AGENTS.md), ADRs)
to enforced checks (permissions, hooks, CI), and each PR records whether it
was agent-assisted. Details and lessons learned:
[docs/ai-usage.md](docs/ai-usage.md).

## Documentation

| Document | Content |
|---|---|
| [AGENTS.md](AGENTS.md) | Rules for AI agents and humans working in this repo |
| [docs/adr/](docs/adr/) | Architecture decision records |
| [docs/agents/](docs/agents/) | Commit style, ADR workflow, issue rules |
| [docs/ai-usage.md](docs/ai-usage.md) | How we use AI agents, guardrails, lessons learned |
| [docs/report-notes.md](docs/report-notes.md) | Points the project report must cover, with pointers to their sources |
| [docs/architecture.html](docs/architecture.html) | Architecture model (draft): prototype views and target architecture; open in a browser |
| [.github/CONTRIBUTING.md](.github/CONTRIBUTING.md) | How to contribute |

Run `scripts/docs-list` for an index of all docs with summaries.

## Team

Bachelor project at the University of St.Gallen (HSG).

- Lukas Kapferer
- Amelia Gasser

Supervised by Andrei Ciortea and Jannis Strecker-Bischoff.

## License

Proprietary, all rights reserved (see [LICENSE](LICENSE)). The licence is an
open decision.
