---
summary: privacy.md holds the owner's policy in their own words, the topics that require confirmation and the confidence threshold; it is never an access rule; the owner tool can turn it into a proposal for groups and readers, and every change from a proposal is confirmed by the owner, removals included.
read_when:
  - Reading or writing privacy.md, or deciding what belongs in it.
  - Deriving groups, members or readers from text.
  - Building the review of a proposal in the owner tool.
---

# 0010. privacy.md is policy, never an access rule

- Status: accepted
- Date: 2026-11-15
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #30

## Context and problem statement

An owner should be able to say in their own words what they want to
share and with whom. Access, however, is decided by ACLs (ADR-0003).
If a text file were the source and the ACLs were generated from it,
two descriptions of access would exist, and a step that turns free
text into ACLs would decide who reads what.

## Decision drivers

- One place where the owner states what they want
- One state that holds for access: the ACLs
- A mistake in reading the owner's text must not change access by
  itself
- A revocation must not fail unnoticed

## Considered options

1. `privacy.md` is the source; ACLs and group documents are generated
   from it
2. `privacy.md` holds policy; it can only lead to proposals that the
   owner confirms
3. No `privacy.md`; everything is entered in forms

## Decision outcome

Chosen option: "Option 2".

What `privacy.md` is:

- A document in the owner's Pod, readable by the owner and the owner's
  agents (ADR-0005) and changed only by the owner.
- It holds policy: what the owner wants in their own words, the topics
  that require confirmation, and the confidence threshold, 0.7 at the
  start.
- It is input for the check that decides whether an item is held back
  (ADR-0014). It is not an access rule: nobody gains or loses access
  because of what it says.

Proposals:

- The owner tool can turn `privacy.md` into a proposal for groups,
  members and readers. A proposal changes nothing by itself.
- Once the owner confirmed a proposal, it is applied exactly as if the
  owner had entered it in the owner tool (ADR-0009). From then on the
  ACLs hold, and `privacy.md` is not compared against them again.
- No change that comes from a proposal is applied without the owner's
  confirmation. That holds for a change that gives access and for one
  that takes access away, and in every confirmation mode that may be
  introduced later (#37).
- The two are presented differently: the button that confirms removing
  access is marked as recommended; the button that confirms giving
  access carries no such mark.
- When `privacy.md` is changed after a proposal was applied, the owner
  tool derives a new proposal and shows only the differences to the
  current state of the ACLs, grouped by topic. Every change is one
  line that the owner can untick or edit; one action applies all lines
  that are still ticked.
- The list has to be shown before that action is available. The CLI
  has no switch that confirms unseen.

### Consequences

- Good: one state for access. What a model reads out of the owner's
  text is a proposal, never a grant.
- Good: the owner can state their wishes in prose and still decides
  every change.
- Bad: a removal that waits for confirmation leaves the access open
  until the owner answers. Accepted: a proposal is derived by an LLM,
  and a wrong removal would cut off a reader without the owner
  knowing. An owner who wants to revoke at once does it directly in
  the owner tool, where it takes effect immediately.
- Bad: `privacy.md` and the ACLs can say different things, for example
  after the owner declined a proposal. The ACLs hold.
- Bad: a topic that is newly marked as requiring confirmation, or a
  lower threshold, does not reach items that were released before
  (ADR-0014).

### Later steps

- After the prototype `privacy.md` also says which roles the owner
  accepts as a reader, as input for the contact agent (ADR-0018).

### Open points

- The format of `privacy.md`: which parts are structured and which are
  free text (settled: ADR-0024).
- Whether confirmation modes are introduced at all. The prototype has
  none; the rules of this ADR are the only behaviour (#37).

## Pros and cons of the options

### Option 1: `privacy.md` as the source

- Good: one file shows all rules at a glance.
- Bad: two states. A generator that stops half-way leaves old and new
  rights mixed, and a revocation can fail unnoticed.
- Bad: a step that reads free text decides access.

### Option 2: Policy and proposals

- Good: the owner's words are used, and the owner still decides.
- Bad: no single file that shows all rules; the owner confirms every
  change.

### Option 3: Forms only

- Good: nothing is derived from text.
- Bad: the owner cannot state what they want in their own words, and
  the check of ADR-0014 has nothing to read.

Confirming a changed proposal was considered in three forms: one
action for everything (fast, invites waving it through), a list with
one line per change (chosen), and one dialog per change (safe, tiring
with many changes).

## Links

- Issue #30; related #37 (confirmation modes), #25 (owner tool)
- ADR-0003 (ACLs), ADR-0005 (who reads `privacy.md`), ADR-0009 (owner
  tool), ADR-0014 (the check that reads it), ADR-0018 (contact agent)
