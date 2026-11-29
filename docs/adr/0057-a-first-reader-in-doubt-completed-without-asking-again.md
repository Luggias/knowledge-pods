---
summary: The owner tool runs the review before the first reader whenever it cannot rule out that a grant is a topic's first reader (fail closed), and completes a first reader whose ACL already grants the contact by moving away what arrived meanwhile, without running the review again, since nothing would be left to ask; amends ADR-0054.
read_when:
  - Sharing a topic with a contact, or completing a grant that stopped half-way (task 4.1).
  - Changing when the review before the first reader runs (ADR-0014).
  - Changing the states of the sharing record or what "any run" completes.
---

# 0057. A first reader in doubt, completed without asking again

- Status: proposed
- Date: 2026-11-29
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #190

## Context and problem statement

ADR-0054 calls a grant a topic's first reader when the topic's ACL
granted nobody but the owner and the owner's agents before it; for that
grant the review before the first reader runs (ADR-0014). A first
reader whose run stopped after the ACL write may already read; any run
then moves away what arrived in between (the review's last step) and
runs the review again from its first step, and where it cannot ask, it
stops with a review not finished (`review-unfinished`) until the owner
runs `kp share add` in a terminal.

The reviews of the sharing code (task 4.1) found two problems. The
second review never has anything to ask: the ACL is written only after
every listed item was decided, and the last step moves away, without
asking, every item that meets a rule and is not released, so whatever
the second review would ask about is gone. And the definition counts
on the ACL alone: a hand edit, a topic missing from the list of shared
topics, or a review that stopped before its ACL write can make a grant
look like a later reader while items of the topic were never reviewed
and never held back. Specification 1.5 (#192) already runs the review
in those cases, ahead of this ADR.

## Decision drivers

- No item that meets a rule becomes readable to a reader without the
  owner seeing it (ADR-0014; threat model, "An item becomes readable
  through a later grant without the owner seeing it").
- Fewer states the owner has to act on, and no command that asks
  nothing.
- The rules hold at every stop point of specification 1.5.
- A lower documentation layer never decides
  (`docs/agents/documentation.md`).

## Considered options

For completing a first reader whose ACL already grants the contact:

1. Any run completes it after the review's last step, without asking
   and without the review again
2. Keep ADR-0054: the review again, and without a terminal a review
   not finished until `kp share add` in a terminal

For when the review runs:

3. Fail closed: the review runs unless the owner tool can rule out
   that the grant is a first reader
4. Keep ADR-0054's definition: the review runs only when the ACL
   granted nobody but the owner and the owner's agents before the grant

## Decision outcome

Chosen options: "Any run completes it after the review's last step"
(1) and "Fail closed" (3), because the review again can never find
anything to ask, and because a definition that counts on the ACL alone
lets items that nobody held back reach a later reader unseen.

- A grant is handled as a topic's first reader, and the review before
  the first reader runs for it (ADR-0014), unless the topic is on the
  list of shared topics and the sharing record holds another grant of
  the topic that is `granted` and whose WebID the ACL's block for
  individual grants names. The review then runs once too often rather
  than once too seldom.
- A grant that is already `adding` when a run begins (an earlier run
  entered it and stopped) and whose WebID the topic's ACL does not
  grant yet is handled as a first reader as well, whatever the list
  says: that run's own first step may have entered the topic, so the
  list no longer tells whether its review finished.
- The ACL of a first reader is written only after every item the
  review listed is decided: released, or moved to `/memory/private/`
  as declined.
- A first reader whose ACL already grants the contact is completed by
  any run without asking: it first runs the review's last step, which
  moves to `/memory/private/`, as waiting, every item of the topic
  that meets a rule and is not released, then writes the grant
  directories and sets the grant `granted`. The review does not run
  again. There is no review not finished for such a grant.
- Where the last step cannot move what arrived, the contact is taken
  out of the ACL again, the grant stays `adding`, and the next run
  handles it as a first reader (above).

Every other rule of ADR-0054 stays as decided.

Amendment of ADR-0054. This ADR replaces, under "Decision outcome",
the part of the rule on a grant in state `adding` that reads:

> For a topic's first reader (one whose ACL granted nobody but the
> owner and the owner's agents before this grant), who may already
> read, completing it first runs the last step of the review before
> the first reader, which moves away what arrived in between without
> asking; then the review again from its step 1 (ADR-0014), which asks
> only about items not released yet, before the grant becomes
> `granted`. Where it cannot ask, it stops after that last step and
> reports it as a review not finished.

It now reads: a topic's first reader is defined as above (fail
closed); one whose ACL already grants the contact is completed by any
run after the review's last step, without asking and without the
review again. On acceptance of this ADR, ADR-0054's status becomes
`accepted, amended by ADR-0057`, and the replaced rule there gets a
one-line note pointing here (`docs/agents/adr-workflow.md`, rule 7).

### Consequences

- Good: no state and no command that asks nothing; a stopped first
  reader is finished by the next `kp sync` or any command that changes
  access.
- Good: a grant directory names a topic as soon as a run completes the
  grant, so specification 1.2's invariant 6 (a grant directory names
  exactly the containers whose ACL grants its agent reading) holds
  without an exception for a review not finished.
- Good: a hand edit, a topic missing from the list, or a stopped
  review can no longer make the owner tool skip the review.
- Good: ADR, specification 1.5 and the owner tool say the same; the
  deviation that #192 accepts until #190 goes.
- Bad: the completion is safe only while the ACL is written after
  every listed item was decided and the last step catches every item
  that meets a rule; both must be kept and tested, and a change to
  either reopens the question.
- Bad: an item that arrives between the ACL write and the last step
  and meets a rule waits in `/memory/private/`, and the owner releases
  it later (`kp item release`), instead of being asked about it in a
  second review.
- Bad: on a healthy topic, a hand edit of its ACL makes the review run
  for a later reader; it finds nothing to ask, but it lists and reads
  the topic once more.

### Limits

- A review that runs only out of doubt and stops after its ACL write is
  completed as an addition by a run that finds the topic on the list
  and another grant read: the last step does not run again for it.
  What arrived in that window, the other reader already reads, so this
  is no worse than ADR-0054.
- The rules reach only what the record and the ACL show. An item
  that remember held back for a reason not stored with it (an
  uncertain classification, #195) is not listed by the review.

### Later steps

- Specification 1.5 ("Sharing", #192) and the owner tool (#193, #197)
  follow this ADR: the fail-closed rule is in both already; the
  completion without a review again, the end of `review-unfinished`
  for such a grant, and a test that the ACL is written only after every
  listed item is decided come with a change after #192, #193 and #197
  are merged. Condition: this ADR accepted.

## Pros and cons of the options

### Option 1: Any run completes after the last step

- Good: no review not finished, no command that asks nothing, two code
  paths fewer (`shareAdd` without a terminal, `completeStopped`).
- Good: invariant 6 of specification 1.2 holds without exception.
- Bad: rests on two rules that were implicit until now (the ACL only
  after every decision; the last step catches every item that meets a
  rule), which must be stated and tested.
- Bad: an item that arrived in between waits in `/memory/private/`
  instead of being asked about.

### Option 2: Keep ADR-0054's review again

- Good: no change to an accepted ADR; the owner is asked once more.
- Bad: the second review has nothing to ask, so the owner gets a
  warning and runs `kp share add` in a terminal for nothing.
- Bad: one more state (`review-unfinished`) and its code paths, and an
  exception to invariant 6, since the grant directory waits until the
  grant is completed.

### Option 3: Fail closed

- Good: a hand edit, a topic missing from the list, or a stopped
  review cannot skip the review; items held back nowhere never reach a
  later reader unseen.
- Good: matches specification 1.5 and the owner tool as built.
- Bad: on a healthy topic after a hand edit, the review runs for a
  later reader and finds nothing.
- Bad: a longer rule, with a Limit after the ACL write.

### Option 4: Keep ADR-0054's definition

- Good: a short rule; no change to an accepted ADR.
- Bad: a topic missing from the list (a stopped run) had no item held
  back; a later reader then reads those items without the owner seeing
  them, the case the threat model names.
- Bad: a review that stopped for the owner's decisions is skipped on
  the next run once its own first step put the topic on the list.

## Links

- Amends ADR-0054 (the sharing record, completing a grant)
- ADR-0014 (the review before the first reader), ADR-0009 (the owner
  tool, any run), ADR-0042 (a current yes for every reader), ADR-0044
  (the list of shared topics)
- `docs/architecture/threat-model.md`
- Specification 1.5, "Sharing" (#192); specification 1.2, invariant 6
- #190 (decision), #94 (task 4.1), #193 and #197 (the owner tool),
  #195 (an uncertain classification not stored)
