---
summary: Agents use the memory framework through an MCP server (remember, recall, promote), one instance per user; prototype and demo run on existing harnesses (Claude Code, Codex); an own agent loop is a stretch goal only; a thin CLI over the same core serves development and evaluation.
read_when:
  - Designing or changing the agent-facing interface (tools, parameters).
  - Choosing or configuring a harness for the prototype, demo or evaluation.
  - Proposing an own agent loop, plugin or hook into a harness.
---

# 0005. MCP server as the agent interface, existing harnesses for the prototype

- Status: proposed
- Date: 2026-11-05
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #11

## Context and problem statement

The framework must not depend on one agent harness. Agents need a way to
store, retrieve and pass on memory; the project needs a harness to run the
prototype, the demo and the evaluation. Building an own agent loop gives
full control over when memory is read and written, but costs time that
the BP timeline does not have.

## Decision drivers

- Harness-agnostic: the same memory works from Claude Code, Codex and
  other MCP-capable harnesses
- Privacy enforcement must not depend on the harness (ADR-0002: ACLs
  hard, server logic soft)
- Effort within the timeline (M3 due 2026-11-11, M4 due 2026-11-25)
- Scriptable for the evaluation (many runs without a human in the loop)

## Considered options

Agent interface:

1. MCP server exposing memory tools
2. CLI that agents call as a shell command
3. Library linked into one harness or into an own loop

Harness:

1. Existing harnesses (Claude Code, Codex) as MCP clients
2. Own minimal agent loop
3. Plugin for an extensible harness (for example the DeepSeek harness)

## Decision outcome

Chosen: interface "Option 1" (MCP server) with a thin CLI over the same
core for development and evaluation; harness "Option 1" (existing
harnesses), with "Option 2" or "Option 3" as a stretch goal if time
remains after M4.

Concretely:

- The MCP server exposes at least `remember(content)`,
  `recall(query, topics)` with `topics` optional, and
  `promote(item, target)`.
- The role the user acts in (the acting context) is not a tool
  parameter. An earlier draft had `recall(query, acting_context)`,
  which let the model name the role, and with it which memory is
  searched. The acting context is a setting of the memory server that
  the user chooses, for example per project folder, in the
  configuration, the CLI or the owner interface. The setting names
  the role agent the session signs in as, next to the user's default
  agent (ADR-0007); the server searches what was granted to these two
  (ADR-0002). The same
  holds for the confirmation mode (#37): settings that decide what is
  read or released are never reachable through a tool call. The
  optional `topics` of `recall` is not such a setting: it narrows a
  search to some of the containers the session may read anyway and
  cannot add one (ADR-0011).
- What `recall` returns:
  - Items of the caller's own Pod and items of other owners are
    returned apart. Every item of another owner carries its author, the
    Pod it came from and its `onwardSharing` value, and is marked as
    data from someone else. Text from another person's memory enters
    the model's context, so it is never presented as an instruction.
  - The tool description tells the model to respect `onwardSharing`:
    not to store or pass on an item marked `forbidden`, and to ask the
    user for one marked `ask`. This is a soft guardrail. It stops a
    well-meaning agent from passing things on by accident, not a reader
    who wants to.
  - Procedural memory of other owners (rules, conventions, skills; in
    scope or not is #7) takes effect only after the user adopted it
    explicitly, which stores it as an item of their own.
  - `recall` takes a `limit` with a small default and returns the best
    matches first, by relevance and then by recency, in a short form
    (content, topic, author, date) instead of the full JSON-LD, within
    an overall size limit. How items are fetched and selected is
    ADR-0011; the numbers follow from the evaluation (#14).
- What `remember` and `promote` do, who classifies, and how the user's
  confirmation is obtained is decided in ADR-0006. This ADR fixes only
  that these tools exist and where they run.
- There is no `share(item, recipient)` tool. An earlier draft listed it
  without defining it, and every reading contradicts another ADR: an ACL
  for one item (ADR-0003: no exceptions inside a topic), adding the
  recipient to the topic's ACL (shares the whole topic, not the item),
  moving the item to another topic (the topic no longer describes the
  content), or writing into the recipient's Pod (ADR-0001). Who reads
  what is set per topic by the owner (ADR-0002); `promote` covers moving a
  single item to where others can read it.
- Each user runs their own instance of the MCP server (the "memory
  server" in ADR-0002). It acts for that one user. It signs in to Solid
  servers with the user's agent WebIDs, the default agent and the
  role agent of the session, and holds their credentials only, not the
  user's own (ADR-0007). It has no `acl:Control`
  and cannot change group documents or ACLs.
- All classification, policy checks and escalation ("ask the user") happen
  in the server. The harness only calls tools; it cannot bypass the Pod's
  ACLs.
- The prototype and the demo run on Claude Code and Codex connected to the
  MCP server. Both students use these harnesses already.
- A CLI wraps the same core (same functions, no second implementation) so
  that evaluation scenarios can be scripted and so that developers can
  inspect a Pod without an LLM. This follows the repository default of
  small CLIs for development tooling; the MCP server is the product
  interface, which this ADR decides.
- The CLI commands that change groups, members and readers are part of
  the owner tool (ADR-0007). They run signed in with the user's own
  WebID and are not available to the MCP server, which has neither
  those credentials nor a tool for it.
- An own agent loop, or a plugin that hooks memory loading into a
  harness's agent step, is a stretch goal, not part of M3 or M4.

### Consequences

- Good: no lock-in; any MCP client can use the memory; the demo shows two
  different harnesses sharing one memory.
- Good: enforcement lives in one place (server plus ACLs) and is testable
  without a harness.
- Bad: the harness owns the loop. When memory is recalled is up to the
  model and the tool descriptions; automatic recall at session start needs
  harness-specific hooks (research in #26). Accepted for the prototype.
- Bad: shared memory is a way to put text into another person's agent
  (memory poisoning). Marking foreign items as data and requiring
  adoption for procedural memory lower the risk; a sandbox would be the
  harness's job and is out of scope for a harness-agnostic memory
  layer. The remaining risk is stated in the report.
- Bad: sharing with a person means sharing with that person's tools.
  What a reader recalls is sent to the model provider of the reader's
  harness. An owner controls their own side (own key, local model), not
  the reader's. To be stated in the README and the report.
- Bad: a dependency on an MCP SDK; language follows the stack decision
  (#5).
- Bad: evaluation runs depend on a headless mode of the harness or on the
  CLI; the CLI path must exist by M4.

## Pros and cons of the options

### Interface, Option 1: MCP server

- Good: standard protocol across harnesses; tools carry descriptions the
  model reads; one implementation.
- Bad: adds protocol overhead and an SDK; context cost per tool.

### Interface, Option 2: CLI only

- Good: trivial to call from any harness that can run shell commands;
  easy to script.
- Bad: no typed tool interface; harnesses without shell access cannot use
  it; discovery relies on instruction files.

### Interface, Option 3: Library

- Good: lowest overhead inside one process.
- Bad: binds to one language and one harness; defeats harness
  independence.

### Harness, Option 1: Existing harnesses

- Good: zero harness work; realistic demo; both students know them.
- Bad: no control over the loop; recall timing is the model's choice.

### Harness, Option 2: Own minimal loop

- Good: full control, deterministic evaluation.
- Bad: weeks of work; a toy loop proves less than a real harness.

### Harness, Option 3: Plugin for an extensible harness

- Good: control over pre-step hooks without writing a whole loop.
- Bad: binds the demo to one harness; evaluate after #26.

## Links

- Issue #11; blocked by #5 (stack) and #26 (harness research)
- ADR-0002 (role scoping in the server), ADR-0004 (item format the tools
  read and write), ADR-0006 (behaviour of `remember` and `promote`),
  ADR-0007 (identity of the memory server)
- Supervisor meeting 2026-10-01: existing harness first, own harness as
  stretch goal
- Model Context Protocol: https://modelcontextprotocol.io/
