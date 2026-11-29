---
summary: The owner tool runs the review before the first reader whenever it cannot rule out that a grant is a topic's first reader (fail closed), and completes a first reader whose ACL already grants the contact without running the review again - it puts the topic back on the list of shared topics, moves away every item that meets a rule and is not released, and removes source addresses - since nothing would be left to ask; amends ADR-0014 and ADR-0054.
read_when:
  - Sharing a topic with a contact, or completing a grant that stopped half-way (task 4.1).
  - Changing when the review before the first reader runs, or what its last step selects (ADR-0014).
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
second review never has anything to ask: the last step, as built,
selects exactly what the review's second step selects (every item of
the topic that meets a rule and is not released) and moves it away
without asking, so the second review finds nothing. And the definition
counts on the ACL alone: a hand edit, a topic missing from the list of
shared topics, or a review that stopped before its ACL write can make a
grant look like a later reader while items of the topic were never
reviewed and never held back.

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
- The review's last step selects as its second step does: every item
  of the topic, earlier versions included, that meets a rule and is not
  released. It moves each to `/memory/private/` as waiting, without
  asking, and reports them.
- A first reader whose ACL already grants the contact is completed by
  any run, without asking and without the review again: it enters the
  topic with its entry in the list of shared topics and reads the list
  back, so that the memory server holds back from then on; then it
  runs the last step; then it removes `prov:wasDerivedFrom` from every
  item that stays in the topic, earlier versions included (ADR-0030);
  then it writes the grant directories and sets the grant `granted`.
  This completion is the review's path after its ACL write, so a grant
  completed this way has passed the review of ADR-0014 (ADR-0009,
  ADR-0042). There is no review not finished for such a grant.
- "The ACL grants the contact" is decided per address. Where the ACL
  grants the contact's WebID or any agent of the grant, that address
  may already read: before anything else, and before the review asks
  anything, the run enters the topic in the list, reads it back and
  runs the last step. The grant is completed as above only when the ACL
  grants the WebID and every agent of the grant; one whose ACL grants
  only some of them is an addition not finished, completed only by
  `kp share add` (ADR-0054), with the review where the rule above makes
  it a first reader.
- Where the last step cannot move what arrived, or the source addresses
  cannot be removed, the contact is taken out of the ACL again, the
  grant stays `adding`, and the next run handles it as a first reader
  (above).

Every other rule of ADR-0014 and ADR-0054 stays as decided.

Amendment of ADR-0014. This ADR replaces, under "Decision outcome",
step 6 of the review:

> 6. it searches once more, and moves to `/memory/private/` and
>    reports any item that arrived in between and meets a rule.

and the sentence after the steps:

> A grant that was interrupted and is completed on a later run starts
> again at step 1 (ADR-0009).

They now read: step 6 selects as step 2 does and moves every such item
to `/memory/private/` as waiting, without asking, and reports them; an
interrupted grant whose ACL does not grant the contact yet starts again
at step 1 on a later run, and one whose ACL grants the contact is
completed as this ADR says.

Amendment of ADR-0054. This ADR replaces three passages under
"Decision outcome". In the rule on a grant in state `adding`:

> For a topic's first reader (one whose ACL granted nobody but the
> owner and the owner's agents before this grant), who may already
> read, completing it first runs the last step of the review before
> the first reader, which moves away what arrived in between without
> asking; then the review again from its step 1 (ADR-0014), which asks
> only about items not released yet, before the grant becomes
> `granted`. Where it cannot ask, it stops after that last step and
> reports it as a review not finished.

In the rule on a missing ACL:

> Each is then an addition not finished, completed only as above, by
> `kp share add`, with the review before the first reader when the ACL
> grants nobody yet (ADR-0009).

And:

> The review before the first reader (ADR-0014) runs before the ACL of
> that reader is written; a stopped review starts again at its step 1.

They now read: a topic's first reader is defined as above (fail
closed), also for the grants of a missing ACL; one whose ACL already
grants the contact is completed by any run as above, without the
review again; the review runs before the ACL of a first reader is
written, and a review stopped before that write starts again at its
step 1.

On acceptance of this ADR, the status of ADR-0014 becomes `accepted,
amended by ADR-0029, ADR-0044 and ADR-0057`, that of ADR-0054
`accepted, amended by ADR-0057`, and each replaced passage there gets a
one-line note pointing here (`docs/agents/adr-workflow.md`, rule 7).

### Consequences

- Good: no state and no command that asks nothing, except for a grant
  whose ACL grants only some of its addresses (a hand edit, or a
  replaced agent not yet in effect), where `kp share add` runs a review
  that the last step has already emptied; a stopped first reader is
  finished by the next `kp sync` or any command that changes access.
- Good: a grant directory names a topic as soon as a run completes the
  grant, so specification 1.2's invariant 6 (a grant directory names
  exactly the containers whose ACL grants its agent reading) no longer
  has an exception for a review not finished. It still has two, both in
  the safe direction (an agent finds the topic later, not earlier): a
  grant whose ACL grants only some of its addresses, and a withdrawal
  that failed.
- Good: a hand edit, a topic missing from the list, or a stopped
  review can no longer make the owner tool skip the review, and a
  completion puts a topic that fell off the list back on it before it
  moves anything.
- Bad: the completion is safe only while the ACL is written after every
  listed item was decided and the last step selects what the review's
  second step selects; both must be kept and tested, and a change to
  either reopens the question.
- Bad: one more write of the list of shared topics, and one more pass
  over the items for their source addresses, on every completion.
- Bad: on a healthy topic, a hand edit of its ACL makes the review run
  for a later reader; it finds nothing to ask, but it lists and reads
  the topic once more.

### Limits

- A review that runs only out of doubt and stops after its ACL write is
  completed as an addition by a run that finds the topic on the list
  and another grant read: the list write, the last step and the removal
  of source addresses do not run again for it. What arrived in that
  window, the other reader already reads, so this is no worse than
  ADR-0054.
- Where the last step fails and taking the contact out of the ACL
  fails as well (`withdraw-failed`, specification 1.5), the contact may
  read what was not moved until a run succeeds; the run says so.
- A `remember` that read the list of shared topics before the
  completion put the topic back on it, and writes after the last step,
  leaves an item that no step catches; the window is that of one
  `remember`, and it opens only for a topic that had fallen off the
  list.
- The rules reach only what the items store. An item that remember
  would have held back, had the topic had readers, for a reason not
  stored with it (an uncertain classification) is not selected by the
  review or its last step (ADR-0014; #195).

### Later steps

- Specification 1.5 ("Sharing", #192), specification 1.2 (invariant
  6) and the owner tool (#193, #197) follow this ADR: the fail-closed
  rule is in both already; the completion without the review again,
  the list written first (also in `completeStopped`, which today runs
  the last step without writing the list), the last step also where
  only an agent of the grant reads (`completeStopped` checks only the
  WebID today), the source addresses removed, the end of
  `review-unfinished` for such a grant, and tests that the ACL is
  written only after every listed item is decided and that the last
  step selects as the second does come with a change after #192, #193
  and #197 are merged. Condition: this ADR accepted.
- `docs/architecture/data-flows.md` ("Sharing a topic") describes
  ADR-0054's completion until then; it follows with the same change.

## Pros and cons of the options

### Option 1: Any run completes after the last step

- Good: no review not finished and no command that asks nothing; the
  branch of `shareAdd` that stops without a terminal and the reporting
  of `review-unfinished` in `completeStopped` go.
- Good: invariant 6 of specification 1.2 loses its exception for a
  review not finished.
- Bad: rests on two rules that were implicit until now (the ACL only
  after every decision; the last step selects as the second step
  does), which must be stated and tested.
- Bad: what the review again did on the side, putting the topic back on
  the list and removing source addresses, must now be stated as steps
  of the completion, or it is lost.

### Option 2: Keep ADR-0054's review again

- Good: no change to an accepted ADR.
- Bad: the second review has nothing to ask, so the owner gets a
  warning and runs `kp share add` in a terminal for nothing.
- Bad: one more state (`review-unfinished`) and its code paths, and an
  exception to invariant 6, since the grant directory waits until the
  grant is completed.

### Option 3: Fail closed

- Good: a hand edit or a topic missing from the list cannot skip the
  review; items held back nowhere never reach a later reader unseen.
- Good: with the rule for a grant still `adding`, a review stopped for
  the owner's decisions is not skipped once its own first step put the
  topic on the list.
- Good: matches specification 1.5 as in #192 and the owner tool as in
  #193, both not merged yet.
- Bad: on a healthy topic after a hand edit, the review runs for a
  later reader and finds nothing.
- Bad: a longer rule, with a Limit after the ACL write.

### Option 4: Keep ADR-0054's definition

- Good: a short rule; no change to an accepted ADR.
- Bad: a topic missing from the list (a stopped run) had no item held
  back; a later reader then reads those items without the owner seeing
  them, the case the threat model names.
- Bad: a hand edit that names someone in the ACL makes a grant look
  like a later reader, so the review does not run for it.

## Links

- Amends ADR-0014 (the review before the first reader, its last step)
  and ADR-0054 (the sharing record, completing a grant)
- ADR-0009 (the owner tool, any run), ADR-0030 (no source address
  where others read), ADR-0042 (a current yes for every reader),
  ADR-0044 (the list of shared topics)
- `docs/architecture/threat-model.md`, `docs/architecture/data-flows.md`
- Specification 1.5, "Sharing" (#192); specification 1.2, invariant 6
- #190 (decision), #94 (task 4.1), #193 and #197 (the owner tool),
  #195 (an uncertain classification not stored)
