# Pods of Knowledge

**Selectively shared LLM memory on Solid.**

LLM assistants remember things about their users, but that memory is private
to one person and locked into one tool. Pods of Knowledge is a memory
framework for LLM agents in which memory lives in users' Solid Pods: each
user keeps control of their data and can share selected memories with
specific people, groups or agents, depending on the context.

> **Status:** pre-alpha, a research prototype. The memory server, the
> command line and a local app run end to end against a Solid server.
> [docs/plan/prototype.md](docs/plan/prototype.md) lists the tasks and
> their criteria, and each ADR states its own status. This README follows
> README-driven design: the sections below describe the intended
> outcome and say where something is only designed, and "Getting
> started" shows how to run what exists.

## Intended outcome

**A user** has one memory for all their LLM assistants, and it is theirs.
What an assistant learns about them (facts, decisions, rules they work
by) is written to their own Solid Pod and read back in the next session,
in an MCP-capable agent application (Claude Code is the one tested so
far). They decide which topics others may read. To share a topic with a
person, they grant that person read access in the owner tool. Before the
first reader gets access, the owner sees the items that meet a hold-back
rule and decides which of those to release. A topic's access is
enforced by the Solid server, never by a prompt. Sensitive items, such
as health, are held back for the owner's decision by classification and
review; that is a safeguard, not a guarantee. The review runs only
through the owner tool: a reader added with another Solid client gets no
review.

**A developer** gets memory that is not tied to one agent harness: an MCP
server with three tools (`remember`, `recall`, `promote`), a command line
and a local app for what only the owner may do (topics, readers, review),
and a Pod layout on standard Solid and Web Access Control, tested against
Community Solid Server.

Sharing starts as read access to another person's Pod. Pods that several
people write to together come later.

## Use cases

**A software team shares project memory.** This is the case the prototype
is built for. Two team members each have their own Pod and add a topic
for the project. Their agents remember facts ("the test server runs
Community Solid Server 7.3.0"), decisions ("on 2026-11-03 the team chose
JSON-LD") and conventions ("commits follow Conventional Commits"; a
convention waits for its owner's confirmation, and another agent sees it
only as data to adopt). Each member grants the other read access to the
project topic, and the other's agent recalls it, also in another harness
(designed; only Claude Code is tested so far). Their other topics stay
unreadable, and an item about health that was filed under the project is
held back for the owner to decide, by classification and review
(ADR-0014, ADR-0033).

**A personal assistant respects the preferences of family and friends.**
This case is only described in ADR-0033; its Pod layout and walk-through
are still to be written for the project report, and it is not built. A
person's assistant plans a dinner for the family. A family member has
granted read access to their `food` topic, so the assistant knows what
they like to eat. Their `health` topic is not shared, so an allergy
reaches the assistant only if that family member released it in `food` or
shared it on purpose, or if the classifier filed it under `food` and did
not hold it back; marking `food` in `privacy.md` makes the hold-back
dependable against the classifier's estimate (ADR-0033).

How the tools and commands behave exactly, with examples, is in the
specifications [MCP tools](docs/spec/mcp-tools.md) (1.4) and
[Owner tool commands](docs/spec/owner-commands.md) (1.5).

## How it works

Each person's memory lives in their own Solid Pod, sorted into topics. An
LLM agent reads and writes it through our memory server, an MCP server
that signs in as an agent of the person, never as the person. The owner
shares a topic with people or groups, in every role or in one role, by
granting read access in their Pod; the Solid server enforces it. Only the
owner's own tool can change who reads what, and an item that needs it is
confirmed by the owner before others can read it.

The architecture in detail:
[docs/architecture/overview.md](docs/architecture/overview.md). Status:
most decisions behind it are accepted; each ADR in
[docs/adr/](docs/adr/) states its own status.

## Getting started

The repository is a pnpm workspace with the product's packages under
`packages/` (ADR-0027, ADR-0034) and the folders `stand/` and `test/`
as packages of their own (ADR-0075); `pnpm-workspace.yaml` lists them.
This section grows with the code.

You need Node.js 26 LTS (the version in `.nvmrc`), pnpm 12
(`brew install pnpm`, ADR-0075) and gitleaks (`brew install gitleaks`).
Then, once per clone:

```sh
pnpm install
```

This also installs the git hooks (lefthook, ADR-0026). A clone that
still used `.githooks/` is switched over by the same command. A clone
that was installed with npm before: run
`rm -rf node_modules packages/*/node_modules` first.

| Command | Does |
|---|---|
| `pnpm test` | Runs the tests; they start their own Solid server in memory |
| `pnpm run lint` | ESLint with the type-aware rules |
| `pnpm run format` | Formats code and configuration with Prettier (`format:check` only checks) |
| `pnpm run typecheck` | Type check and build with TypeScript 7 |
| `pnpm run solid` | Starts the local Solid server for development (below) |

Before a commit the hooks run gitleaks, the checks for `shared-data/`
and the em dash, and lint and format of the staged files; before a
push the type check. CI runs all of them again and the tests, on
every pull request and every push to `main` (ADR-0076); after a change
to code, run `pnpm test` or the affected test file yourself before you
push.

The command line `kp` is `packages/cli/dist/main.js` once
`pnpm run build` has run. To call it as `kp`, put it on your path, for
example with
`alias kp="node <this repository>/packages/cli/dist/main.js"`.

### Memory server in Claude Code

Once per machine, as the owner: put your WebID and your Pod into
`~/.config/knowledge-pods/config.json` (`%APPDATA%\knowledge-pods\config.json`
on Windows; `{ "webid": "...", "pod": "..." }`,
or the variables `KP_WEBID` and `KP_POD`, or `kp config set webid <WebID>`
and `kp config set pod <URL>`; `kp config show` prints them and where
each comes from), then run `kp setup` (the sign-in, `kp init` and the default
agent in one, with the account's email and password asked once)
(specification 1.5). Then build the
packages with `pnpm run build` and add the memory server to a project:

```sh
claude mcp add knowledge-pods -- node <this repository>/packages/memory-server/dist/main.js
```

Claude Code has a memory of its own and uses it for "remember this"
unless told otherwise. In each project that uses knowledge-pods, turn
it off in `.claude/settings.local.json`:

```json
{ "autoMemoryEnabled": false }
```

and add to the project's `CLAUDE.md`: "Use the knowledge-pods tools
`remember` and `recall` as your memory." Both are soft: the
instruction guides the model and enforces nothing.

The memory server reads your preferences (the limits of `recall`, the
classification) and your start values (`config.json`, the `KP_*`
variables) once, when the harness starts it (specification 1.4).
The classification runs on a model you choose. The documented one is
local, through Ollama, so the classification sends nothing off your
machine (ADR-0056):

```sh
ollama pull qwen3:14b
kp config set classification.endpoint http://localhost:11434/v1
kp config set classification.model qwen3:14b
```

A hosted model works too, with its key in `KP_CLASSIFICATION_KEY`;
it then receives what you remember and promote, the items it is
compared with, and your topic list.
After you change either, restart the server, for example by starting
a new Claude Code session.

### The app (ADR-0062, ADR-0063)

`kp app` starts the owner tool as a local app and opens it in your
browser: a chat with your agent, your Pod, the review, what others
share with you, your contacts, agents and privacy rules. It signs in
with what `kp setup` made, listens on 127.0.0.1 only, and its chat
reaches memory through the memory server, like any harness. The
chat's model is a start value of its own; the documented one is the
same local model:

```sh
kp config set chat.endpoint http://localhost:11434/v1
kp config set chat.model qwen3:14b
kp app
```

A hosted model works too, with its key in `KP_CHAT_KEY`; the app then
says before the first message that the conversation, what `recall`
returns, others' memories included, and this computer's time and
time zone go to that provider, names its host, and sends nothing
until you have confirmed it.

### Solid server

We use Community Solid Server (CSS) 7.3.0 in two places (ADR-0021):

| | Local | Hosted |
|---|---|---|
| Used for | Development; the automated tests start their own server in memory | Scripted runs across two machines |
| Data | `.data/css/` in the repository folder, git-ignored | On the server |
| Accounts | Created by you, test data only | Three test accounts (owner, reader, member), test data only |

CSS is a development dependency. Start the local server:

```sh
pnpm run solid
```

Then open <http://localhost:3000>, create an account and a Pod, and
create client credentials on the account page. Stop the server with
Ctrl+C; delete `.data/css/` to start over.

The address of the hosted server and the credentials of its test
accounts are not in the repository. Copy `.env.example` to `.env` and
fill in the `SOLID_HOSTED_*` values; ask a maintainer for the
address.

## How we work with AI agents

We build this project with AI coding agents, deliberately and visibly.
Humans own requirements, architecture decisions and merges; agents propose
options, write tests and code, and every change goes through a pull request
that a fresh agent instance reviews before a maintainer merges it. Guardrails range from instructions ([AGENTS.md](AGENTS.md), ADRs)
to enforced checks (permissions, hooks, CI), and each PR records whether it
was agent-assisted. Details and lessons learned:
[docs/ai-usage.md](docs/ai-usage.md).

## Documentation

Start with [docs/README.md](docs/README.md): the map of all
documentation and the reading order.

| Document | Content |
|---|---|
| [docs/README.md](docs/README.md) | Map of the documentation, reading order |
| [AGENTS.md](AGENTS.md) | Rules for AI agents and humans working in this repo |
| [docs/adr/](docs/adr/) | Architecture decision records |
| [docs/architecture/](docs/architecture/) | Architecture overview, data flows, threat model |
| [docs/glossary.md](docs/glossary.md) | Terms |
| [docs/agents/](docs/agents/) | Documentation layers, ADR workflow, commit style, issue rules |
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
