---
summary: Each user's memory lives in their own Solid Pod; sharing is a read grant on containers in the owner's Pod; team memory is the union of the members' project containers in the prototype and a dedicated, append-only Project Pod afterwards.
read_when:
  - Deciding where a memory item is stored or who writes it.
  - Designing sharing, retrieval across users, or agent-to-agent collaboration.
  - Proposing a combined or group Pod.
---

# 0001. Per-user Pods with read grants

- Status: accepted, amended by ADR-0079
- Date: 2026-11-15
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

- Decentralization and data governance: the owner decides, in their own
  Pod
- Each fact stored exactly once, with one place where access is decided
- Agents of different users can work together without a protocol
  between them in the prototype

## Considered options

1. Per-user Pods, sharing as read grants on containers in the owner's Pod
2. One combined Pod per group with shared write access
3. Per-user Pods first, a combined writable layer on top later

## Decision outcome

Chosen option: "Option 3", which starts as Option 1 and adds a combined
layer after the prototype.

Stage 1, the prototype:

- Every agent writes only into the Pod of the user it acts for.
- Sharing means that the owner grants read access on selected
  containers of their Pod to other people and their agents (ADR-0003,
  ADR-0006).
- A reader's memory server reads the containers it was granted in each
  collaborator's Pod (ADR-0004, ADR-0017).
- There is no shared place to write to. Every member's agent writes
  project memory into the project's topic container in its own user's
  Pod (ADR-0002), and the owner grants the team read access to it.
- Team memory is the union of these containers, built at read time: a
  reader's memory server reads the project container in its own user's
  Pod and in every collaborator's Pod and merges the results.
- Agents of different users work together only indirectly, by reading
  each other's shared memory.

Stage 2, after the prototype:

- The combined layer is a dedicated Project Pod with a WebID of its
  own, not a container in one member's Pod.
- An item reaches the Project Pod in one of two ways (ADR-0013): a fact
  that belongs to the team from the start is written there directly
  and has no copy in a personal Pod; an item that started as personal
  is copied there and names its author and its source. The target is
  always named, and every write into the Project Pod is confirmed by
  the user (ADR-0014).
- Once the Project Pod exists, the team reads project memory only
  there. The read grant for the team on the project container in each
  member's Pod is removed; that container becomes the member's own
  project notes.
- Data of stage 1 is not migrated, and stage 1 is not kept alongside.
  The project has no live users.
- The team gets `acl:Read` on the memory containers of the Project Pod,
  inherited by the items (`acl:default`), and `acl:Append` on each
  container itself only (`acl:accessTo`, not inherited), never
  `acl:Write`. With one resource per item (ADR-0011), members add items
  and cannot overwrite, delete or append to items of others. Append
  inherited by the items would let a member add to an item of someone
  else (spike 4, #43). (Amended by ADR-0079: contributors get these
  rights, readers `acl:Read` only.)
- `acl:Control` on the Project Pod is held by all members, so that no
  single member owns the team's memory. (Amended by ADR-0079: owners
  hold it.)
- Agents may also communicate directly over an existing protocol. The
  first such use is designed in ADR-0018.

A Project Pod is compatible with decentralization: personal memory
never leaves the personal Pod; the Project Pod holds only what the team
owns jointly, and it is hosted wherever the team chooses, on any Solid
server. There is one such Pod per team, not one service for all teams.
(Amended by ADR-0079: one Pod per project, hosted where its owners
choose.)

### Consequences

- Good: no central component holds anyone's memory; revoking access is
  a change in the owner's Pod.
- Good: no ordering, versioning or notification protocol is needed for
  the prototype.
- Good: write rules and access control can be designed per owner.
- Bad: a reader reads n Pods for n collaborators; latency grows with
  the number of collaborators (ADR-0017).
- Bad: jointly built knowledge, such as a shared project summary, has
  no home in stage 1; it lives in one owner's Pod.
- Bad: in stage 1 the same team fact can exist in several members'
  Pods, because each agent recorded it. A reader's memory server has to
  tolerate duplicates when it merges.
- Bad: the combined layer may not fit in the timeline and is then
  future work in the report.

### Limits

- In stage 2 whoever hosts the Project Pod controls the infrastructure.
- WAC has no joint decision: every member holding `acl:Control` can
  remove the others alone.
- Append-only removes write conflicts and nothing else. How an item is
  replaced is the same as in a personal Pod (ADR-0016); the points
  below stay open.

### Open points

All concern stage 2.

- Contradictions: two members append "review on Monday" and "review on
  Tuesday"; both stand side by side, and no rule says which one holds
  (#10).
- Who may replace whose item (#10).
- Ordering: every item has a timestamp, but it comes from the member's
  machine and is not reliably comparable across members (#10).
- Deletion: an author cannot remove their own item; only a member
  holding `acl:Control` can (#36).
- Notifications: readers learn of new items only by listing the
  container again (#32).
- What limits a member who holds `acl:Control`: regular exports or a
  voting step in a group agent are candidates (#23, #36).
- Which protocol agents use to communicate directly, and whether
  delivery into an inbox in the Pod counts as one for the supervisors
  (#42).

### Not verified

- Tested for an inbox on Community Solid Server 7.1.9 (spike 4, #43):
  `acl:Append` on a container, not inherited, allows creating new
  resources and denies changing existing ones. Re-run locally on
  7.3.0, the version of ADR-0021, with the same result (#61). Not
  tested for a Project Pod (#36).

## Pros and cons of the options

### Option 1: Per-user Pods with read grants

- Good: maximal decentralization; the owner keeps full control.
- Good: simplest to build and to explain.
- Bad: no shared write; reading across Pods costs requests per Pod.

### Option 2: Combined Pod with shared write access

- Good: one place to read; shared knowledge has a natural home.
- Bad: needs ordering, versioning, conflict handling and notifications.
- Bad: whoever hosts the combined Pod controls everyone's
  contributions; weakens the project's distinguishing feature.

### Option 3: Per-user Pods first, combined layer later

- Good: keeps the properties of Option 1 and leaves room for a combined
  layer.
- Bad: the combined layer may never fit in the timeline.

Where the combined layer of Option 3 lives:

- A dedicated Project Pod (chosen): belongs to the project and matches
  who owns the content; needs hosting and an identity of its own.
- A container in one member's Pod, writable by the team: no extra Pod,
  but one member controls the team's memory.

## Links

- Amended by ADR-0079 (members, owners and levels of the Project Pod)
- Issue #8; related #10 (write rules), #23 (group agent), #32
  (discovery), #36 (lifecycle of the Project Pod)
- ADR-0002 (topics), ADR-0003 (access control), ADR-0013 (writing into
  the Project Pod), ADR-0016 (replacing an item), ADR-0018 (direct
  exchange between agents)
- Supervisor meeting 2026-10-01: shared Pods first, combined memory
  later; agents collaborate indirectly through memory
- Solid Protocol: https://solidproject.org/TR/protocol
