---
summary: On its next run the owner tool completes an unfinished removal without asking, and asks the owner again before it completes an unfinished change that gives access; a no takes the change back out of the group document; amends ADR-0009.
read_when:
  - Building the run of the owner tool that compares and corrects group blocks, ACLs and derived documents.
  - Handling a change of access that stopped half-way.
---

# 0042. Unfinished changes that give access are asked again

- Status: accepted, amended by ADR-0054, ADR-0078, ADR-0079 and ADR-0080
- Date: 2026-11-23
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #69

## Context and problem statement

The group document is the desired state for membership; on every run
the owner tool brings the ACLs in line with it (ADR-0009). A change
that stopped half-way is therefore completed on the next run without
asking, whichever way it goes. For a removal that is the point
(ADR-0003). For a change that gives access, the owner's wish may have
changed since: a member added a week ago, whose addition did not reach
every ACL, would get access on the next run without a new yes. ADR-0009
accepted this ("the owner ordered it") and left the question open.

## Decision drivers

- A removal is the critical direction (ADR-0003)
- Nothing becomes readable without the owner (ADR-0014)
- Few extra questions; scripted runs stay possible

## Considered options

1. Complete every unfinished change without asking (ADR-0009 as it is)
2. Complete removals without asking; ask again for changes that give
   access
3. Ask again only for a change older than a fixed time

## Decision outcome

Chosen option: "Option 2", because it closes the only path by which
access arises without a current yes, at the cost of a rare question.

- On every run, a difference that would remove a reader from an ACL is
  corrected without asking, as ADR-0009 says.
- A difference that would add a reader to an ACL, through a group
  block or an individual reader, is not written silently. The owner
  tool shows it, for example "addition of Lukas to family not in
  effect in 2 of 5 topics", and asks the owner, one change at a time.
  (Amended by ADR-0054: for an individual grant `adding` it asks
  nothing; `kp share add` is the yes. Amended by ADR-0078: so for a
  group grant `adding` without its block; `kp share add --group` is
  the yes; it holds for a change of membership.)
- On yes the change is completed. On no it is taken back: the owner
  tool removes the addition from the group document, so that the
  desired state and the ACLs agree again. The ACLs that already name
  the reader then differ from the desired state in the direction of a
  removal, and the same run removes the reader from them without
  asking. Until that run ends, the reader can read those topics.
  (Amended by ADR-0079 and ADR-0080: for a group of an organisation
  Pod the owner cannot change the group document; what a no means is
  open.)
- A change that gives a topic its first readers still passes the
  review of ADR-0014.
- An individual reader has no group document: the ACL of the topic is
  its desired state (ADR-0009). An unfinished individual grant is an
  ACL that names the reader while a derived document, such as the
  grant directory, does not yet; completing it adds no reader to any
  ACL and is therefore not asked. Adding an individual reader writes
  the ACL in one step, so no half-written addition of one exists.
  (Amended by ADR-0054: the grant in the sharing record, with the ACL,
  is the desired state, and an addition is half-written while its
  grant is `adding`.)

Replaced rule of ADR-0009 (amended), in "On every run the owner tool
compares and corrects":

> each group block with its group document;

now: each group block with its group document, where a correction
that adds a reader is asked first as above. In the consequences of
ADR-0009 the line "an unfinished change that gives access is completed
on the next run without asking again. Accepted: the owner ordered it"
no longer holds. Every other rule of ADR-0009 stays as decided.

### Consequences

- Good: nothing becomes readable on a later run without a current yes
  from the owner.
- Good: the same asymmetry as everywhere else: taking away is
  automatic, giving needs a yes.
- Bad: one more question on the run after an interrupted change.
- Bad: a scripted run that meets such a difference stops at the
  question; specification 1.5 gives no blanket yes, so the script
  answers each one.

## Pros and cons of the options

### Option 1: complete everything without asking

- Good: nothing to change; no question.
- Bad: access can arise from an order the owner no longer wants.

### Option 2: asymmetric

- Good: no access without a current yes; removals stay automatic.
- Bad: an extra question; a no has to be written back into the group
  document.

### Option 3: ask again only after a fixed time

- Good: most runs ask nothing.
- Bad: the time is arbitrary and has to be explained and tested; a
  change just under it still gives access without a current yes.

## Links

- Amends ADR-0009 (runs of the owner tool; settles its open point on
  unfinished changes)
- Amended by ADR-0054 (a sharing record for individual grants)
- Amended by ADR-0078 (group grants in the sharing record)
- Amended by ADR-0079 and ADR-0080 (a no to a new member of a shared
  group)
- ADR-0003 (removal as the critical direction), ADR-0014 (review
  before the first reader)
- Issue #69; specification 1.5 (PR #101)
