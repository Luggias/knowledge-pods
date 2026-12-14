---
summary: Agents use the memory framework through an MCP server with three tools (remember, recall, promote), started once per session; prototype and demo run on existing harnesses; a thin CLI over the same core serves development and evaluation; no setting that decides what is read or released is reachable through a tool call.
read_when:
  - Designing or changing the agent-facing interface (tools, parameters, results).
  - Choosing or configuring a harness for the prototype, demo or evaluation.
  - Proposing an own agent loop, a plugin or a hook into a harness.
---

# 0012. MCP server as the agent interface, on existing harnesses

- Status: accepted, amended by ADR-0062
- Date: 2026-11-15
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #11

## Context and problem statement

The framework must not depend on one agent harness. Agents need a way
to store, retrieve and pass on memory; the project needs a harness to
run the prototype, the demo and the evaluation. An own agent loop
gives full control over when memory is read and written, but costs
time the project does not have.

## Decision drivers

- Harness-agnostic: the same memory works from Claude Code, Codex and
  other MCP-capable harnesses
- Enforcement of privacy must not depend on the harness
- A model must not be able to widen what is read or released
- Effort within the timeline of the project
- Scriptable for the evaluation: many runs without a person

## Considered options

Agent interface:

1. An MCP server that exposes memory tools
2. A CLI that agents call as a shell command
3. A library linked into one harness or into an own loop

Harness:

1. Existing harnesses (Claude Code, Codex) as MCP clients
2. An own minimal agent loop
3. A plugin for an extensible harness, for example the DeepSeek harness

## Decision outcome

Chosen: an MCP server (interface, Option 1) with a thin CLI over the
same core, on existing harnesses (harness, Option 1).

The memory server:

- Two servers are kept apart throughout the ADRs. The Solid server
  hosts a Pod and enforces its ACLs on every request. The memory server
  is our own component: this MCP server, which runs on behalf of one
  user and talks to Solid servers over HTTP.
- The MCP server is the memory server. It acts for one user. A harness
  starts it once per session (ADR-0005).
- It signs in to Solid servers as the user's agents and holds no
  `acl:Control` (ADR-0005, ADR-0008).
- All classification, checks of policy and questions to the user
  happen in the memory server. The harness only calls tools; it cannot
  get around the ACLs of a Pod.

The tools:

- `remember(content)` stores memory (ADR-0013).
- `recall(query, topics)`, with `topics` optional, reads memory
  (ADR-0017).
- `promote(item, target)` passes an existing item on (ADR-0013).
- There is no tool that shares an item with a recipient. Who reads
  what is set per topic by the owner in the owner tool (ADR-0009). An
  ACL for a single item would be an exception inside a topic
  (ADR-0002); adding a recipient to a topic would share the whole
  topic; moving the item to another topic would file it under a topic
  that no longer describes it; writing into the recipient's Pod is
  against ADR-0001.
- There is no tool that changes or forgets an item (ADR-0016), and
  none that changes access (ADR-0009).

Settings and tool parameters:

- A setting that decides what is read or released is never reachable
  through a tool call. This holds for the role of a session (ADR-0005)
  and for how confirmation is obtained (ADR-0015).
- The user chooses such settings in the configuration of the memory
  server or in the owner tool.
- A parameter may narrow what a call does inside what the session is
  allowed to do. `topics` of `recall` is such a parameter (ADR-0017).

What `recall` returns:

- Items of the caller's own Pod and items of other owners are returned
  apart. Every item of another owner carries its author, the Pod it
  came from and its `onwardSharing` value, and is marked as data from
  someone else. Text from another person's memory enters the model's
  context; it is never presented as an instruction.
- The tool description tells the model to respect `onwardSharing`: not
  to store or pass on an item marked `forbidden`, and to ask the user
  for one marked `ask`.
- Procedural memory of other owners (rules, conventions, skills) takes
  effect only after the user adopted it explicitly, which stores it as
  an item of their own.
- `recall` takes a `limit` with a small default and returns the best
  matches first, by relevance and then by recency, in a short form
  (content, topic, author, date) instead of the full JSON-LD, within
  an overall size limit.

Harness and CLI:

- The prototype and the demo run on Claude Code and Codex connected to
  the MCP server. (Amended by ADR-0062: the prototype runs on them and
  on the app's chat, which connects to it in the same way.) Both students use these harnesses
  already.
- A CLI wraps the same core, with the same functions and no second
  implementation, so that evaluation scenarios can be scripted and a
  Pod can be inspected without an LLM. This follows the repository's
  default of small CLIs for development tooling; the MCP server is the
  product interface, which this ADR decides.
- The CLI commands that change groups, members and readers are part of
  the owner tool. They run signed in as the user and are not available
  to the memory server (ADR-0009).

### Consequences

- Good: no lock-in. Any MCP client can use the memory; the demo shows
  two different harnesses sharing one memory.
- Good: enforcement lives in the memory server and in the ACLs, and is
  testable without a harness.
- Bad: the harness owns the loop. When memory is recalled is up to the
  model and the tool descriptions.
- Bad: a dependency on an MCP SDK; the language follows the stack
  decision (#5).
- Bad: evaluation runs depend on a headless mode of the harness or on
  the CLI. The CLI has to exist before the evaluation starts.

### Limits

- Shared memory is a way to put text into another person's agent
  (memory poisoning). Marking items of others as data and requiring
  adoption for procedural memory lower the risk. A sandbox would be
  the harness's job and is out of scope for a memory layer that does
  not depend on a harness.
- `onwardSharing` is a soft guardrail. It stops a well-meaning agent
  from passing things on by accident, not a reader who wants to.
- Sharing with a person means sharing with that person's tools. What a
  reader recalls is sent to the model provider of the reader's
  harness. An owner controls their own side (own key, local model),
  not the reader's.

### Later steps

- An own agent loop, or a plugin that hooks the loading of memory into
  a harness's agent step, after the prototype and the evaluation.

### Open points

- How memory is loaded at the start of a session; automatic recall
  needs hooks that differ per harness (#26).
- The default limit and the size limit of `recall` (#14).
- Whether procedural memory is in scope (settled: ADR-0029).

## Pros and cons of the options

### Interface, Option 1: MCP server

- Good: a standard protocol across harnesses; tools carry descriptions
  the model reads; one implementation.
- Bad: protocol overhead and an SDK; every tool costs context.

### Interface, Option 2: CLI only

- Good: trivial to call from any harness that runs shell commands;
  easy to script.
- Bad: no typed tool interface; harnesses without a shell cannot use
  it; the model learns of it only from instruction files.

### Interface, Option 3: Library

- Good: lowest overhead inside one process.
- Bad: binds to one language and one harness.

### Harness, Option 1: Existing harnesses

- Good: no harness to build; a realistic demo; both students know
  them.
- Bad: no control over the loop.

### Harness, Option 2: Own minimal loop

- Good: full control; deterministic evaluation.
- Bad: weeks of work; a toy loop proves less than a real harness.

### Harness, Option 3: Plugin for an extensible harness

- Good: control over the steps before a turn without a whole loop.
- Bad: binds the demo to one harness. To evaluate after the harness
  research (#26).

## Links

- Issue #11; related #5 (stack), #26 (harness research), #14
  (evaluation)
- ADR-0005 (agents and sessions), ADR-0009 (owner tool), ADR-0011
  (item format), ADR-0013 (`remember`, `promote`), ADR-0015
  (confirmation), ADR-0016 (changing items), ADR-0017 (`recall`)
- Supervisor meeting 2026-10-01: existing harness first, own harness
  as a stretch goal
- Model Context Protocol: https://modelcontextprotocol.io/
