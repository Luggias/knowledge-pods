---
summary: In the prototype the memory server runs on the user's machine, started by the harness over MCP stdio; its core does not know how it is reached, so MCP over HTTP can be added later; where the contact agent runs is decided after the prototype.
read_when:
  - Starting, packaging or connecting the memory server.
  - Adding a remote connection or a hosted runtime.
  - Deciding where the contact agent runs.
---

# 0022. Agents run locally

- Status: accepted
- Date: 2026-11-17
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #40

## Context and problem statement

Each user has agents with WebIDs of their own (ADR-0005): a default
agent in the prototype, role agents and a contact agent later. The
memory server acts as these agents for one user, once per session
(ADR-0012). Where does it run, and how does the harness reach it?

## Decision drivers

- Effort before M3; nothing tested twice
- No cost and no operation of a server (`AGENTS.md`, "Costs")
- Credentials and the model key stay with the user (ADR-0008)
- A later remote connection or hosted runtime without a rewrite
- The contact agent has to be reachable for requests from others
  (ADR-0018), after the prototype

## Considered options

1. Locally: the harness starts the memory server over MCP stdio
2. Locally over stdio, and a remote connection over MCP HTTP from the
   start
3. Hosted: all agents on a server the users reach over the internet
4. Mixed: the contact agent hosted, the other agents local

## Decision outcome

Chosen option: "Option 1", because it is how Claude Code and other
harnesses already start MCP servers, needs no server to run, and keeps
credentials and the model key on the user's machine.

- The harness starts the memory server on the user's machine and talks
  to it over MCP stdio. The memory server runs as long as the session.
- The core (`remember`, `recall`, `promote`) does not know how it is
  reached: the transport is a thin layer around it, as the command line
  for the evaluation is (ADR-0013).
- Settings come from configuration, not from code. Nothing that
  matters is kept only on the local disk: memory lives in the Pods
  (ADR-0017); what lies locally are the agent's credentials (ADR-0023)
  and the configuration.
- Where the contact agent runs is decided with the contact agent, after
  the prototype (ADR-0018).

### Consequences

- Good: no server to run, no cost, nothing to reach over the internet.
- Good: credentials and the model key never leave the user's machine.
- Good: the agent sees local project files, as harnesses already do.
- Bad: every device a user works on has to be set up: the memory
  server, its configuration and the agent's credentials.
- Bad: nothing runs while the user's machine is off. That does not
  matter for the memory server, which is needed only while the user
  works; it matters for the contact agent later.

### Later steps

- MCP over HTTP as a second transport around the same core. Condition:
  a harness that cannot start local processes, or a user who wants one
  setup for several devices. It needs a sign-in from the harness to the
  memory server, which local stdio does not.
- A hosted contact agent (Option 4). Condition: the contact agent is
  built (ADR-0018), and requests from others have to be answered while
  the user is offline.

### Open points

- Where the contact agent runs (ADR-0018, #42).

## Pros and cons of the options

### Option 1: Locally over stdio

- Good: the way harnesses already start MCP servers; no cost; nothing
  exposed to the internet.
- Bad: setup on every device; nothing reachable while the machine is
  off.

### Option 2: stdio and HTTP from the start

- Good: one setup for several devices is possible early.
- Bad: two transports to build and test before M3; HTTP needs a sign-in
  of its own and a server reachable over the internet.

### Option 3: Hosted

- Good: same setup from every device; the contact agent is always
  reachable.
- Bad: cost and operation; the agent does not see local project files;
  credentials and memory content pass through a machine the user does
  not control; a sign-in from harness to server is needed.

### Option 4: Contact agent hosted, others local

- Good: the contact agent is reachable while the user is offline; the
  memory server stays local.
- Bad: cost and operation for one agent; its credentials lie on a
  server. Not needed before the contact agent exists.

## Links

- Issue #40; related #31 (credentials), #42 (contact agent)
- ADR-0005 (agents), ADR-0008 (sign-in), ADR-0012 (memory server),
  ADR-0013 (command line), ADR-0017 (nothing kept), ADR-0018 (contact
  agent), ADR-0023 (where credentials are stored)
