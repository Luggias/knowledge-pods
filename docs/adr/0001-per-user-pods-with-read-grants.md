---
summary: Each user's memory lives in their own Solid Pod; sharing is a read grant on containers in the owner's Pod; combined writable Pods are out of scope for the prototype.
read_when:
  - Deciding where a memory item is stored or who writes it.
  - Designing sharing, retrieval across users, or agent-to-agent collaboration.
  - Proposing a combined or group Pod.
---

# 0001. Per-user Pods with read grants

- Status: proposed
- Date: 2026-11-05
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #8

## Context and problem statement

Memory for several users and their agents can live in one combined Pod
with shared write access, or in each user's own Pod with selective read
access for others. A combined Pod needs ordering, versioning and change
notification from day one and reintroduces a central place of control.
The project's goal is that each user keeps control of their data and
shares selected memory with specific people, groups or agents.

## Decision drivers

- Decentralization and data governance: the owner decides, in their own Pod
- Simplicity within the BP timeline (M3 core prototype due 2026-11-11)
- Each fact stored exactly once, with one place where access is decided
- Agent-to-agent collaboration without a direct protocol (indirect, via
  shared memory)

## Considered options

1. Per-user Pods, sharing as read grants on containers in the owner's Pod
2. One combined Pod per group with shared write access
3. Per-user Pods first, a combined writable layer on top later

## Decision outcome

Chosen option: "Option 3", which starts as Option 1: every agent writes
only into its own user's Pod. Sharing means that the owner grants read
access on selected containers to other users' agents. A reader's agent
queries the containers it was granted in each collaborator's Pod. Agents
collaborate indirectly by reading each other's shared memory (stigmergy),
not through an agent-to-agent protocol. A combined, jointly written memory
is a later layer on top of this, if time allows, and is out of scope for
the prototype.

Team memory in the prototype (stage 1):

- There is no shared place to write to. Every member's agent writes
  project memory into the project's topic container in its own user's Pod
  (ADR-0003), and the owner grants the team group read access to it.
- Team memory is the union of these containers, built at read time: a
  reader's memory server queries the project container in its own user's
  Pod and in every collaborator's Pod and merges the results.
- `remember` never writes outside the caller's own Pod (ADR-0006).

### Consequences

- Good: no central component holds anyone's memory; revoking access is an
  ACL change in the owner's Pod.
- Good: no ordering, versioning or notification protocol needed for the
  prototype.
- Good: write semantics stay per owner (unblocks #10) and access control
  can be designed per owner Pod (unblocks #9).
- Bad: a reader must query n Pods for n collaborators; retrieval latency
  grows with the number of collaborators (to measure, see #9).
- Bad: jointly built knowledge (a shared project summary) has no home yet;
  until the later layer exists it lives in one owner's Pod.
- Bad: in stage 1 the same team fact can exist in several members' Pods
  (each agent recorded it); the reader's memory server has to tolerate
  duplicates when it merges.

## Pros and cons of the options

### Option 1: Per-user Pods with read grants

- Good: maximal decentralization; owner keeps full control.
- Good: simplest to build and to explain.
- Bad: no shared write; cross-Pod retrieval costs one request per Pod.

### Option 2: Combined Pod with shared write access

- Good: one place to query; shared knowledge has a natural home.
- Bad: needs ordering, versioning, conflict handling and notifications.
- Bad: whoever hosts the combined Pod controls everyone's contributions;
  weakens the project's distinguishing feature.

### Option 3: Per-user Pods first, combined layer later

- Good: keeps Option 1's properties and leaves room for a combined layer
  as an extension that reuses the same grants.
- Bad: the combined layer may never fit in the timeline; must be framed as
  future work in report and presentation.

## Links

- Issue #8; blocks #9 and #10
- Supervisor meeting 2026-10-01: shared Pods first, combined memory later;
  agent-to-agent collaboration indirect via memory
- Solid Protocol: https://solidproject.org/TR/protocol
