---
summary: The architecture of Pods of Knowledge as decided in the ADRs - principles, components and their boundaries, identities, interfaces, data ownership, and what belongs to the prototype and what comes after.
read_when:
  - Starting work on the project or on any component.
  - Deciding which component a responsibility belongs to.
  - Checking whether a change crosses a component boundary.
---

# Architecture overview

> **Status:** describes the architecture of ADR-0001 to ADR-0019.
> ADR-0001 to ADR-0017 are accepted.
> ADR-0018 and ADR-0019 (contact agent,
> invitation) are still proposed;
> what rests on them can still change. The Project Pod's members,
> owners and write rules, and sharing from a personal Pod with a group
> of an organisation Pod, follow ADR-0079 to ADR-0081, accepted. This
> document decides nothing; every statement links to the ADR that does.

Pods of Knowledge is a memory layer for LLM agents. Each person's memory
lives in their own Solid Pod. Agents read and write it through a memory
server, and people share selected topics with other people and their
agents by granting read access in their Pod.

## Principles

These are requirements for every component and every document.

**Context boundaries.**

- Every component has one clearly stated responsibility and owns the data
  that belongs to it (table below).
- Logic stays in the component that owns it. Another component uses it
  only through the interface the owner exposes.
- Internal details, such as how a token is obtained or how a group is
  written into an ACL, do not leak across a boundary (ADR-0003, ADR-0008).
- Communication between components is explicit: tools, HTTP requests to a
  Solid server, documents in a Pod with fixed readers and writers.

**Decentralization through Solid Pods.**

- A person's memory lives in their own Pod and nowhere else (ADR-0001).
- No central component holds memory, decides access, or has to be online
  for others to read (ADR-0001, ADR-0002).
- Access is decided by the owner and enforced by the owner's Solid server,
  not by our code (ADR-0003, ADR-0005).
- Ownership of every piece of data and every function is clear.

**Design rules.**

- High cohesion within a component, low coupling between components.
- No circular or hidden dependencies between components.
- An abstraction is introduced only when it serves a second, real use
  (`AGENTS.md`, "Simplicity first").

The word "contextual integrity" is reserved for the privacy theory the
project supports (`docs/architecture/threat-model.md`); the engineering
principle is called context boundaries (`docs/glossary.md`).

## Components

### In the prototype

| Component | Responsibility | Owns | Identity | Does not |
|---|---|---|---|---|
| Solid server | Hosts Pods and enforces their ACLs on every request | Nothing of ours; runs the Pods | (server) | Read group documents; know about roles or items |
| Pod | Holds a person's memory and the documents that describe access | Topic containers, `/memory/private/`, ACLs, group documents, grant directories, role views, address book, sharing record (ADR-0054), list of shared topics, `privacy.md`, the source list (ADR-0055) | (owned by the person) | Contain anything of another person |
| Harness | The agent application the user works in; calls tools | The conversation and the model's context | (none towards Solid) | Reach a Pod except through the memory server |
| Memory server | Our MCP server. Classifies, checks, writes and reads memory for one user, once per session | Nothing persistent; holds credentials of the default agent and at most one role agent while it runs | Default agent, role agent of the session | Change access; keep anything between requests; take a confirmation from the model |
| Owner tool | Everything the owner decides: topics, groups, readers, contacts, role views, agents and their credentials, review before a grant, confirmations, deleting | The owner's decisions | The person's own WebID | Run inside the memory server; be reachable through a tool call |
| App (ADR-0062, ADR-0063) | The owner tool as a local app (`kp app`): a server on 127.0.0.1 that runs the owner tool's functions for its page, and a chat that is a harness of its own, reaching memory only through the memory server | Nothing in a Pod and no file of its own; the conversation only while the window is open. The browser keeps the token for the tab (`sessionStorage`) and, beyond the tab and the app's run, which shared memories were seen (`localStorage`, item identifiers only) | The person's own WebID for the owner's actions and for reading what others share; the chat's memory server signs in as the agent | Give its page a Solid token; pass what the person reads to the chat's model; let its chat reach memory except through the memory server |
| Classification endpoint | An LLM the memory server calls to split, classify and compare; any OpenAI-compatible endpoint the user configures, the documented one a local model through Ollama (ADR-0056) | Nothing | (configured by the user) | Decide where an item goes by itself |

Our components are written in TypeScript on Node.js (ADR-0026), in one
pnpm workspace (ADR-0075): the libraries `core`, `memory` and
`owner-tool`, which run in Node and in a browser and receive an
authenticated `fetch`, and the entry packages `memory-server`, `cli` and
`app` (ADR-0062). The memory server does not contain the code that
writes ACLs (ADR-0027). The entry packages sign in through a Node-only
package `signin`, the one sign-in module of ADR-0008 (ADR-0034).
Everything of ours in a Pod lies in `/knowledge-pods/`, grouped by who
may read it, and the paths in these documents (`/memory/...`) are
relative to that folder (ADR-0035). The command line covers memory and
every action of the owner tool, permanently; a harness reaches memory
only through MCP (ADR-0028), and so do the command line's memory
commands, which start the memory server (ADR-0083).

### After the prototype

| Component | Responsibility | Decided in |
|---|---|---|
| Contact agent | Exchanges requests (first: role requests) with other users' contact agents through the inbox; proposes, never acts | ADR-0018 |
| Inbox, proposals, outbox | Containers in the Pod through which the contact agent and the owner tool hand work to each other and to other users | ADR-0018 |
| Project Pod | A project's shared, append-only memory with a WebID of its own; its members are shared groups and individual people, each an owner, a contributor or a reader | ADR-0001, ADR-0079, ADR-0081 |
| Organisation Pod | A Pod that holds shared groups and no memory, so that several Project Pods reuse a team | ADR-0079 |

### Rules of each component

| Component | Where its rules are decided |
|---|---|
| Pod layout and topics | ADR-0002 |
| ACLs and group documents | ADR-0003, ADR-0079, ADR-0080, ADR-0087 |
| Grant directory | ADR-0004 |
| Agents, sessions, rights in the own Pod | ADR-0005 |
| Who is entered when sharing | ADR-0006 |
| Address book and role views | ADR-0007 |
| Sign-in | ADR-0008, ADR-0085 |
| Owner tool | ADR-0009 |
| `privacy.md` | ADR-0010, ADR-0024 |
| Items | ADR-0011 |
| Memory server and tools | ADR-0012 |
| Writing | ADR-0013, ADR-0014, ADR-0015, ADR-0016 |
| Reading | ADR-0017 |
| Project Pod: members, owners, shared groups | ADR-0079 |
| Personal Pod sharing with a group of an organisation Pod | ADR-0080 |
| Project Pod: lifecycle and write rules | ADR-0081 |

## Identities

| WebID | Stands for | Signs in from | Holds `acl:Control` | Decided in |
|---|---|---|---|---|
| The person's own | The person | The owner tool, a browser | Yes, in their own Pod | ADR-0005 |
| Default agent | All sessions of the person | Every memory server of the person | No | ADR-0005 |
| Role agent | Sessions in one role | A memory server in that role | No | ADR-0005 |
| Contact agent | Requests to and from others | The contact agent (after the prototype) | No | ADR-0018 |
| Project Pod | The project | Nobody in daily work; its creator, who alone holds the account's credentials, can (after the prototype) | Its owners, people only, hold it; on Community Solid Server also this WebID, as the owner the Pod's account lists by default | ADR-0001, ADR-0079, ADR-0081 |

Agents sign in with client credentials, never through a browser
(ADR-0008).

## Interfaces

| From | To | Interface | Decided in |
|---|---|---|---|
| Harness | Memory server | MCP tools `remember(content)`, `recall(query, topics)`, `promote(item, target)`; MCP elicitation for questions to the user | ADR-0012, ADR-0015 |
| App's page | App's server | HTTP on 127.0.0.1 with the token of this start; every action on memory and access an owner command of specification 1.5, besides the chat, the microphone and signing out | ADR-0063 |
| App's server | Speech recognizer | HTTP to `speech.endpoint`, a recording in, its text out, no redirect followed | ADR-0066, ADR-0061 |
| App's chat | Memory server | As a harness: MCP over stdio, the memory server a child process of the app; besides the tools, the request `knowledge-pods/agent` for the agent's WebID | ADR-0062, ADR-0022 |
| Command line (`kp remember`, `kp recall`, `kp promote`) | Memory server | As a harness: MCP over stdio, the memory server a child process of the command; elicitation declared only with a terminal, the question asked on standard error | ADR-0083, ADR-0058 |
| App's chat | Chat model | OpenAI-compatible chat with tool calling; the documented one local; no redirect followed | ADR-0062, ADR-0061 |
| Memory server | Solid server | HTTP with a token of an agent WebID; no redirect followed | ADR-0005, ADR-0008, ADR-0048, ADR-0061 |
| Memory server | Classification endpoint | One LLM call per `remember` for splitting and classifying, one per fact, and per item of `promote`, for the check before a write; no redirect followed | ADR-0013, ADR-0016, ADR-0061 |
| Owner tool | Solid server | HTTP with the person's own token; conditional writes; no redirect followed | ADR-0009, ADR-0048, ADR-0061 |
| Owner tool | Memory server | None directly. They meet in the Pod: the list of shared topics, waiting items, released items | ADR-0014, ADR-0015 |
| Reader's memory server | Owner's Pod | Grant directory, then the granted containers; no redirect followed | ADR-0004, ADR-0017, ADR-0048, ADR-0061 |
| Contact agent | Other users' inboxes | Messages in the sender's container in the receiver's inbox | ADR-0018 |

The exact contracts belong to the specifications (`docs/spec/README.md`).

## Data ownership

| Data | Owner | Written by | Read by | Decided in |
|---|---|---|---|---|
| Items in topic containers | The person | Memory server (agents), owner tool | The person's agents; readers granted by the ACL | ADR-0002, ADR-0005 |
| Items in `/memory/private/` | The person | Memory server, owner tool | The person and their agents | ADR-0002, ADR-0014 |
| ACLs | The person | Owner tool | The Solid server; the person | ADR-0003, ADR-0009 |
| Group documents | The person | Owner tool | The person | ADR-0003 |
| Grant directories | The person | Owner tool | The reading agent and its person | ADR-0004 |
| Role views | The person | Owner tool | The contact it is written for | ADR-0007 |
| Address book | The person | Owner tool | The person | ADR-0007 |
| List of shared topics | The person | Owner tool | The person's agents | ADR-0014 |
| Source list | The person | Owner tool | The person's agents | ADR-0055 |
| `privacy.md` | The person | The person | The person, their agents, the contact agent later | ADR-0010 |
| Credentials of agents | The person | Owner tool creates them | The agent they belong to | ADR-0008; where they are stored: ADR-0023 |

Nothing that holds memory content outlives a request outside a Pod
(ADR-0017).

## Dependencies between components

```mermaid
flowchart LR
  H[Harness] -->|MCP tools| M[Memory server]
  M -->|HTTP as agent| S[(Solid server / Pod)]
  M -->|LLM call| L[Classification endpoint]
  O[Owner tool] -->|HTTP as person| S
  R[Reader's memory server] -->|HTTP as reader's agent| S
```

- The memory server and the owner tool do not call each other. They share
  state only through documents in the Pod with fixed writers.
- Nothing depends on the harness except the memory server's tool
  interface.
- The Solid server depends on nothing of ours.

## Stages

| Stage | Contains | Decided in |
|---|---|---|
| Prototype | Per-user Pods, read grants per topic, memory server on existing harnesses, owner tool as CLI; the owner tool as a local app with a chat of its own, built in parallel | ADR-0001, ADR-0012, ADR-0062, ADR-0063 |
| After the prototype | Contact agent and inbox, invitations, Project Pod with owners, contributors and readers, organisation Pods and shared groups, URL-mode elicitation, signed messages, an index for own items | ADR-0001, ADR-0015, ADR-0017, ADR-0018, ADR-0019, ADR-0079, ADR-0080, ADR-0081 |

## Open points

Open points of single components stand in their ADRs. None cuts
across components at the moment; the primary use case is decided: the
software team, with the personal assistant instantiated conceptually
(ADR-0033).

## Links

- `docs/architecture/data-flows.md` (the main flows step by step)
- `docs/architecture/threat-model.md` (who is protected against whom)
- `docs/glossary.md`, `docs/adr/`
