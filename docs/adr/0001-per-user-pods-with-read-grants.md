---
summary: Each user's memory lives in their own Solid Pod; sharing is a read grant on containers in the owner's Pod; team memory is the union of the members' project containers in the prototype and a dedicated, append-only Project Pod later.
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
- Each fact stored exactly once, with one place where access is decided
- Agent-to-agent collaboration without a direct protocol in the
  prototype (indirect, via shared memory)

## Considered options

1. Per-user Pods, sharing as read grants on containers in the owner's Pod
2. One combined Pod per group with shared write access
3. Per-user Pods first, a combined writable layer on top later

## Decision outcome

Chosen option: "Option 3", which starts as Option 1: every agent writes
only into its own user's Pod. Sharing means that the owner grants read
access on selected containers to other users' agents. A reader's agent
queries the containers it was granted in each collaborator's Pod. In
the prototype agents collaborate indirectly by reading each other's
shared memory (stigmergy), not through an agent-to-agent protocol. This
holds for the prototype only: afterwards agents may also communicate
directly over an existing protocol, for which every agent has a WebID
of its own (ADR-0007); which protocol is not decided. The first such
use is designed in ADR-0008: a contact agent per user that asks
another user's contact agent for a role, through an inbox in the Pod.
A combined, jointly written memory is a later layer on top of this, if
time allows, and is out of scope for the prototype.

Team memory in the prototype (stage 1):

- There is no shared place to write to. Every member's agent writes
  project memory into the project's topic container in its own user's Pod
  (ADR-0003), and the owner grants the team group read access to it.
- Team memory is the union of these containers, built at read time: a
  reader's memory server queries the project container in its own user's
  Pod and in every collaborator's Pod and merges the results.
- `remember` never writes outside the caller's own Pod (ADR-0006).

Team memory in the later layer (stage 2, after the prototype):

- The combined layer is a dedicated Project Pod with its own WebID, not a
  container in one member's Pod. The Project Pod is one more place to
  read from and to write to.
- An item reaches the Project Pod in one of two ways (ADR-0006): a fact
  that belongs to the team from the start is written there directly and
  has no copy in a personal Pod; an item that started as personal is
  promoted, which copies it and names its author and its source
  (ADR-0004). Nothing gets there as a side effect: the target is always
  named, and every write into the Project Pod is confirmed by the user.
- Once the Project Pod exists, the team reads project memory only
  there. The read grant for the team on the project container in each
  member's Pod (stage 1) is removed; that container becomes the member's
  own project notes. Without this, a promoted item would be found
  twice, once in the member's Pod and once in the Project Pod.
- Stage 1 data is not migrated and stage 1 behaviour is not kept
  alongside. The project has no live users; the Project Pod replaces
  the union of stage 1 instead of being bridged to it.
- The team group gets `acl:Read` and `acl:Append` on the Project Pod's
  memory containers, not `acl:Write`. With one resource per item
  (ADR-0004), members add items but cannot overwrite or delete items
  of others. This removes write conflicts: no two agents ever change
  the same resource. It does not remove the other things a combined
  Pod needs; see the consequences.
- `acl:Control` on the Project Pod is held by all members, so that no
  single member owns the team's memory.

Why a Project Pod is compatible with decentralization: personal memory
never leaves the personal Pod; the Project Pod holds only what the team
owns jointly, and it is hosted wherever the team chooses, on any Solid
server, speaking the same protocol. There is one such Pod per team, not
one service for all teams. A container in one member's Pod was rejected
for this layer because it would put jointly owned memory under one
person's control.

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
- Bad: in stage 2 whoever hosts the Project Pod controls the
  infrastructure, and WAC has no joint decision: every member holding
  `acl:Control` can remove the others on their own. To be named openly
  in the report; possible mitigations (regular exports, a voting step in
  the group agent, #23) are not decided here.
- Bad: append-only solves less than the reason for rejecting Option 2
  named. Still open for stage 2:
  - Contradictions: two members append "review on Monday" and "review
    on Tuesday"; both items stand side by side. No rule yet for which
    one holds (write semantics, #10).
  - Versioning: a fact that changes cannot be edited in place. A new
    item replaces the old one by naming it, and `recall` works out
    the valid one from these links; the same rule holds in a member's
    own Pod (ADR-0010). Still open: who may replace whose item.
  - Ordering: every item has a timestamp, but it comes from the
    member's machine and is not reliably comparable across members.
  - Deletion: with append-only an author cannot remove their own item;
    only a member holding `acl:Control` can.
  - Notifications: readers learn of new items only by listing the
    container again. Enough for the prototype's scale; a cache or an
    index needs more (#32, #33).
- To verify on the chosen server (#12): that `acl:Append` on a container
  allows creating new items and denies changing or deleting existing
  ones.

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

Where the combined layer of Option 3 lives:

- Dedicated Project Pod (chosen): belongs to the project, matches who
  owns the content; needs hosting and an identity of its own (#23).
- Container in one member's Pod, writable by the group: no extra Pod,
  but one member controls the team's memory. Rejected.

## Links

- Issue #8; blocks #9 and #10; #23 (group agent, identity of the Project
  Pod)
- ADR-0003 (topic containers), ADR-0004 (one resource per item),
  ADR-0006 (`remember` and `promote`), ADR-0007 (agent WebID),
  ADR-0008 (contact agent, role requests), ADR-0010 (replacing an
  item)
- Supervisor meeting 2026-10-01: shared Pods first, combined memory later;
  agent-to-agent collaboration indirect via memory
- Solid Protocol: https://solidproject.org/TR/protocol
