---
summary: Implementation plan for the Project Pod and shared groups after the prototype - basis, phases and tasks (creating a Project Pod, owners and members, its shared groups, the run, writing and reading, write rules, organisation Pods, a personal topic shared with an organisation's group), and what blocks each task.
read_when:
  - Planning or starting work on the Project Pod, an organisation Pod or shared groups.
  - Checking which Project Pod task is blocked, and by what.
---

# Implementation plan: Project Pod and shared groups

> **Status:** draft, 2026-12-20. The plan decides nothing
> (`docs/agents/documentation.md`, "Plan and implementation"). A task
> that rests on an open decision is listed under "Blocked by" and is
> built only once that is settled. No task of this plan is built before
> `readiness` found its component ready.

## Goal

Stage 2 of ADR-0001: a team's memory in a Project Pod of its own, with
owners, contributors and readers, shared groups kept once in an
organisation Pod and reused, and a personal topic shared with such a
group.

## Basis

- Decisions: ADR-0001 (stage 2), ADR-0013, ADR-0014, ADR-0016, ADR-0078,
  ADR-0079, ADR-0080 and ADR-0081, all accepted.
- Architecture: `docs/architecture/overview.md` (Project Pod,
  organisation Pod), `docs/architecture/data-flows.md` (after the
  prototype), `docs/architecture/threat-model.md`.
- Specification: `docs/spec/project-pod.md`, resting on specifications
  1.1 to 1.5.
- Built before: personal groups and group grants (task 5.6, PR #286);
  the confirmation question (task 3.4) is the one every write into a
  Project Pod needs.

## Phases

### Phase P1: The Project Pod and its members

| Task | Rests on | Tests first | Done when |
|---|---|---|---|
| P.1 `kp project create`: the Project Pod's account, the Pod, the root ACL and the ACLs of `<kp>`, `<kp>memory/` and `<kp>groups/` with the creator as first owner, the setup credentials deleted | ADR-0001, ADR-0079, ADR-0081; specification "Creating a Project Pod" | A run against the local Solid server leaves the four ACLs with the creator in `#owners` and no credentials set of the setup; a second run changes nothing; a stop after each step is completed by running it again | Tests pass; the command was run once on the hosted server, or #70 records why not |
| P.2 Owners and individual members: `kp project show`, `owner add`, `owner remove` with the last owner rule, `member add`, `member level`, `member remove`, with steps 1 to 4 of the run before each (specification "The run of a Project Pod") | ADR-0005, ADR-0006, ADR-0009, ADR-0079; specification "ACLs of a Project Pod", "Owners and members" | Against the Solid server: a contributor's agent creates an item in a memory container and is refused changing one; a reader is refused creating one; an owner with `acl:Control` and no `acl:Write` rewrites every ACL; two owners who remove each other at once, one write is refused (403 on Community Solid Server 7.3.0, which checks rights after the first write is stored; 412 where rights are checked first) and one owner stays, and a write on a changed version gets 412; the last owner is refused | Tests pass; the two "Not verified" points of the specification on `acl:Append` and `acl:Control` are recorded as verified |
| P.3 Shared groups of the Project Pod: `kp project group add`, `member add`, `member remove`, `remove`, and `join`, `level`, `leave` for this Project Pod's own groups (a group of an organisation Pod is P.12) | ADR-0003, ADR-0079; specification "Shared group documents", "Shared groups of a Project Pod" | A contributor group gets two blocks, a reader group one; an addition writes the group document first, a removal the blocks first, and a stop after each write leaves too few readers, never too many | Tests pass |
| P.4 The run of a Project Pod: `kp project sync`, step 5 and completing stopped changes | ADR-0009, ADR-0042, ADR-0079; specification "The run of a Project Pod" | A removal from a group document leaves every block on the next run without a question; an addition that stopped is asked again; a missing container ACL is reported and nothing is written into it | Blocked by #289 (points 3 and 5) |
| P.5 Topics of a Project Pod | ADR-0002, ADR-0079 | | Blocked by #289 (point 2) |

### Phase P2: Writing and reading

| Task | Rests on | Tests first | Done when |
|---|---|---|---|
| P.6 `remember` with a `target` in a Project Pod, `promote` copying into it, each confirmed | ADR-0013, ADR-0014, ADR-0015, ADR-0030, ADR-0044; specification "Writing into a Project Pod"; task 3.4 | Without a yes nothing is in the Project Pod; a copy names the promoting agent and no source; an existing resource is never overwritten | Blocked by #289 (points 1 and 15) |
| P.7 `recall` from a Project Pod: author, a replacement only by the same author, both contradicting items returned | ADR-0017, ADR-0081; specification "Reading from a Project Pod" | A `supersedes` link to another person's item has no effect; two contradicting items are both returned with author and date | Blocked by #289 (point 1) and #10 (the order of "the newer first", the mapping of an agent to its person) |
| P.8 Withdrawing an item of a Project Pod | ADR-0016, ADR-0081 | | Blocked by #10 (the withdrawal link, which tool writes it) |
| P.9 Deleting for good, with the chain | ADR-0016, ADR-0081 | | Blocked by #289 (point 4) and #10 |

### Phase P3: Organisation Pods

| Task | Rests on | Tests first | Done when |
|---|---|---|---|
| P.10 Creating an organisation Pod and changing its owners | ADR-0079, ADR-0081 | | Blocked by #289 (point 13) |
| P.11 Groups of an organisation Pod: `kp org group add`, `owner add` and `remove` with the last group owner, `member add` and `remove`, `grant`, `revoke`, `remove`; a test sets the organisation Pod up by hand | ADR-0006, ADR-0079; specification "Shared group documents", "Groups of an organisation Pod" | Only `#pod-owners`, `#group-owners` and `#readers` read the document, and a fourth person is refused by the Solid server; the last group owner is refused | Tests pass |
| P.12 A group of an organisation Pod as a member of a Project Pod: `join` with the yes, `confirm`, removals carried over by any owner's run | ADR-0042, ADR-0079; specification "The run of a Project Pod"; P.3, P.4, P.11 | An addition reads nothing before the yes; a removal is gone after the next run of any owner | Blocked by #283 and #289 (points 7, 8, 9 and 16) |

### Phase P4: A personal topic and an organisation's group

| Task | Rests on | Tests first | Done when |
|---|---|---|---|
| P.13 `kp share add --org-group`: the block written out from the group document, a review per new member and topic, removals on the next run, a missing ACL leaves the grant `kp:adding` | ADR-0078, ADR-0080; specification "A personal topic shared with a group of an organisation Pod"; tasks 3.4, 5.1, 5.6, P.11 | A new member reads nothing before the owner's review; a removal is gone after the next run; a person reading only through the group is not counted | Blocked by #284, #139 (a pending member, a removal under way) and #289 (point 16) |

## Validation

- Every access rule of the specification is tested against the Solid
  server, not only in our code: a refused read or append must come back
  as refused from the server.
- An end-to-end run closes phase P2: three people, a Project Pod with an
  owner, a contributor and a reader, a contributor's item read by the
  reader, the reader refused an append, a member removed and refused a
  read.

## Constraints

- Hard rules in `AGENTS.md`; no credentials of a Project Pod's account
  are stored by the owner tool or in the repository (ADR-0081).
- No agent holds `acl:Control` (ADR-0005); the memory server never
  changes access (ADR-0009).
- The limits of ADR-0079 to ADR-0081 stay limits; the plan does not
  try to remove them.
- Once a team's Project Pod exists, its members remove the team's read
  grant on the project topic of their own Pods with `kp share remove`
  (ADR-0001); stage 1 data is not migrated.

## Blocked by

| Part | Blocked by | Issue |
|---|---|---|
| The run of a Project Pod (P.4) | Where a lost container ACL gets its owners, individual members and groups back; where a stopped change is kept | #289 |
| Topics of a Project Pod (P.5) | Who creates, renames and removes them; whether there is a topic list | #289 |
| Writing into a Project Pod (P.6) | How a member's memory server learns a Project Pod and its containers; where an item waits for the confirmation | #289 |
| Reading from a Project Pod (P.7) | As P.6 for which Pods to read; how "the newer first" is ordered in the ranking; how an agent is mapped to its person | #289, #10 |
| Withdrawing (P.8) | The withdrawal link; which tool writes it under which WebID | #10 |
| Deleting for good (P.9) | Owners' `acl:Write`; the withdrawal link | #289, #10 |
| Creating an organisation Pod (P.10) | Who creates it and holds its credentials | #289 |
| An organisation's group in a Project Pod (P.12) | How an owner's tool finds the Project Pods it owns; a no to an addition; an unreadable group document; the addition another owner began; how a group document of an organisation Pod is recognised | #283, #289 |
| A personal topic and an organisation's group (P.13) | The name in the question; how a pending member is held; a removal under way versus "no known person"; how a group document of an organisation Pod is recognised | #284, #139, #289 |

## From plan to work

Each task becomes a `task` issue once `readiness` found its component
ready (`docs/agents/issues.md`), with its dependencies as "blocked by".
