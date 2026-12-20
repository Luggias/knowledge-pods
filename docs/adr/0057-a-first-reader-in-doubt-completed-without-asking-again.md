---
summary: The owner tool runs the review before the first reader whenever it cannot rule out that a grant is a topic's first reader (fail closed), and completes a first reader whose ACL already grants the contact's WebID and every agent of the grant without running the review again - it puts the topic back on the list of shared topics, moves away every item that meets a rule and is not released, and removes source addresses - since nothing would be left to ask; amends ADR-0014 and ADR-0054.
read_when:
  - Sharing a topic with a contact, or completing a grant that stopped half-way (task 4.1).
  - Changing when the review before the first reader runs, or what its last step selects (ADR-0014).
  - Changing the states of the sharing record or what "any run" completes.
---

# 0057. A first reader in doubt, completed without asking again

- Status: accepted, amended by ADR-0078
- Date: 2026-11-29
- Deciders: Lukas Kapferer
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
counts on the ACL alone: a hand edit or a topic missing from the list
of shared topics can make a grant look like a later reader while items
of the topic were never reviewed and never held back. Under the rule
specification 1.5 took meanwhile, which also looks at the list, a
review that stopped before its ACL write was skipped on the next run
once its own first step had put the topic on the list.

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
  than once too seldom. (Amended by ADR-0078: or a group grant
  `granted` whose block names a WebID.)
- A grant that is already `adding` when a run begins (an earlier run
  entered it and stopped) and whose WebID the topic's ACL does not
  grant yet is handled as a first reader as well, whatever the list
  says: that run's own first step may have entered the topic, so the
  list no longer tells whether its review finished.
- A first reader whose topic's ACL grants others (the rules above, not
  ADR-0054's definition, make it one) and whose review stops before its
  ACL write is an addition not finished, not a review not finished:
  `kp share cancel` does not end it, since it ends only a review not
  finished (ADR-0054) and would take a topic that others read off the
  list, and `kp share remove` for that contact is its no (specification
  1.5).
- The ACL of a first reader is written only after every item the
  review listed is decided: released, or moved to `/memory/private/`
  as declined.
- The review's last step selects as its second step does: every item
  of the topic, earlier versions included, that meets a rule and is not
  released. It moves each to `/memory/private/` as waiting, without
  asking, and reports them; then it removes `prov:wasDerivedFrom` from
  every item that stays in the topic, earlier versions included
  (ADR-0030).
- A first reader whose ACL already grants the contact is completed by
  any run, without asking and without the review again: it enters the
  topic in the list of shared topics, with the entry ADR-0054 gives it
  (the number of the topic's grants in the sharing record, or "readers
  not known"; ADR-0044), and reads the list back, so that the memory
  server holds back from then on; then it runs the last step, which
  also removes the source addresses (a second pass: ADR-0030's removal
  before the review's ACL write stays); then it writes the grant
  directories and sets the grant `granted`. This completion is the
  review's path after its ACL write (ADR-0009, ADR-0042), so nothing is
  left that the review would ask: every item of the topic that meets a
  rule and is not released is held back as waiting. An item that
  another client writes straight into the topic in between is covered
  no further than ADR-0014's Limit says that only the memory server's
  code keeps an agent from writing into a topic with readers. There is
  no review not finished for such a grant.
- For a grant handled as a first reader, "the ACL grants the contact" is
  decided per address. Where the ACL grants the contact's WebID or any
  agent of the grant, that address may already read: before anything
  else for this grant, and before the review asks anything, the run
  enters the topic in the list, reads it back and runs the last step.
  Such a grant is completed as above only when the ACL grants the WebID
  and every agent of the grant; one whose ACL grants only some of them
  is an addition not finished, completed only by `kp share add`
  (ADR-0054), with the review where the rule above makes it a first
  reader. For a grant that is not handled as a first reader, ADR-0054's
  rule on completing a grant stays as decided.
- Where the list cannot be written and read back, the last step cannot
  move what arrived, or the source addresses cannot be removed, the
  contact's WebID and every agent of the grant are taken out of the ACL
  again and the grant stays `adding`: an addition not finished, which
  only `kp share add` completes, handled as a first reader (above), so
  with the review from step 1.

Every other rule of ADR-0014 and ADR-0054 stays as decided.

Amendment of ADR-0014. This ADR replaces, under "Decision outcome",
step 6 of the review:

> 6. it searches once more, and moves to `/memory/private/` and
>    reports any item that arrived in between and meets a rule.

and the sentence after the steps:

> A grant that was interrupted and is completed on a later run starts
> again at step 1 (ADR-0009).

They now read: step 6 selects as step 2 does and moves every such item
to `/memory/private/` as waiting, without asking, and reports them, and
removes `prov:wasDerivedFrom` from every item that stays in the topic,
earlier versions included (ADR-0030); an interrupted individual grant
(ADR-0054) handled as a first reader whose ACL grants neither the
contact's WebID nor any agent of the grant yet starts again at step 1
when the owner runs `kp share add` again; one whose ACL grants the WebID
and every agent of the grant is completed as this ADR says, and one
whose ACL grants only some of them is an addition not finished,
completed by `kp share add`; a group grant that was interrupted and is
completed on a later run starts again at step 1 (ADR-0009), and how it
counts as a first reader follows with task 5.6 (#139). (Amended by
ADR-0078: a group grant is completed and counted as stated there.)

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
closed); one whose ACL grants the WebID and every agent of the grant is
completed by any run as above, without the review again, and one whose
ACL grants only some of them is an addition not finished. Each grant of
a missing ACL is an addition not finished, completed only by `kp share
add`, with the review before the first reader where the rule above
makes it a first reader. The review runs before the ACL of a first
reader is written, and a review stopped before that write starts again
at its step 1.

On acceptance of this ADR, the status of ADR-0014 becomes `accepted,
amended by ADR-0029, ADR-0044, ADR-0057 and ADR-0059`, that of ADR-0054
`accepted, amended by ADR-0057`, and each replaced passage there gets a
one-line note pointing here; both get the line "Amended by ADR-0057"
under "Links" (`docs/agents/adr-workflow.md`, rule 7).

### Consequences

- Good: no state and no command that asks nothing, except for a grant
  whose ACL grants only some of its addresses (a hand edit, or a
  replaced agent not yet in effect), where `kp share add` runs a review
  that the last step has already emptied; a stopped first reader is
  finished by the next `kp sync` or any command that changes access,
  where the completion succeeds.
- Good: a grant directory names a topic as soon as a run completes the
  grant, so specification 1.2's invariant 6 (a grant directory names
  exactly the containers whose ACL grants its agent reading) is no
  longer broken by a review not finished. It still does not hold in two
  cases, both in the safe direction (an agent finds the topic later,
  not earlier): a grant whose ACL grants only some of its addresses,
  and a withdrawal that failed; specification 1.2 states them with
  #205.
- Good: a hand edit, a topic missing from the list, or a stopped
  review can no longer make the owner tool skip the review, and a
  completion puts a topic that fell off the list back on it before it
  moves anything.
- Bad: the completion rests on two rules, which must be kept and
  tested. The ACL of a first reader is written only after every listed
  item was decided; a change there would let the reader read an item
  the owner has not seen before the completion runs. The last step
  selects what the review's second step selects; a change there would
  leave such an item readable after the completion. After a completion
  under both rules, no item that meets a rule and is not released stays
  readable, within the Limits below.
- Bad: one more write of the list of shared topics, and one more pass
  over the items for their source addresses, on every completion, and
  on every run for a grant whose ACL grants only some of its addresses,
  until the owner runs `kp share add`.
- Bad: on a healthy topic, a hand edit of its ACL, or a later reader's
  addition that stopped before its ACL write, makes the review run
  for a later reader; it finds nothing to ask, but it lists and reads
  the topic once more. After a missing ACL, which sets every grant of
  the topic `adding` (ADR-0054), every contact named again runs the
  review, not only the first.

### Limits

- A review that runs only out of doubt and stops after its ACL write is
  completed as an addition by a run that finds the topic on the list and
  another grant read: the completion's entry of the topic in the list,
  the last step and the removal of source addresses do not run again for
  it. What arrived in that window, the other reader already reads, so
  this is no worse than ADR-0054.
- Where a step of the completion (the list, the last step, the source
  addresses) fails and taking the contact out of the ACL fails as well
  (`withdraw-failed`, specification 1.5), the contact may read what was
  not moved, and while the topic is off the list `remember` no longer
  holds back for it, until a run succeeds; the run says so.
- Items that arrived while the topic was off the list keep their source
  addresses until the completion removes them, and `remember` does not
  hold back an item that meets a rule while the topic is off the list
  (ADR-0014, Limits); a reader who reads in that window sees them.
- A `remember` that read the list of shared topics before the
  completion put the topic back on it, and writes after the last step,
  leaves an item that no step catches; the window is that of one
  `remember`, and it opens only for a topic that had fallen off the
  list.
- The rules reach only what the items store. An uncertain
  classification is stored with the item (`uncertainty`) and read by
  rule 3 (ADR-0059), so the review and its last step select such an
  item; an uncertain item that carries no value, one written before
  ADR-0059 among them, is not selected (ADR-0014; ADR-0059, Limits).
- The review and its last step select items. Something in the topic
  that is no item stops them (`not-an-item`, specification 1.5); in a
  completion that is a last step that cannot move what arrived, so the
  contact is taken out of the ACL again (Decision outcome).
- The rule that rules out a first reader counts only individual grants
  in the sharing record. A topic read only through a group (task 5.6)
  has none, so every individual grant of it is handled as a first reader
  and the review runs; how a group grant counts follows with task 5.6
  (#139). (Amended by ADR-0078: a group grant counts too.)

### Later steps

- Specification 1.5 ("Sharing"), specification 1.2 (invariant 6) and the
  owner tool follow this ADR (#205). On main (#192, #193, #197) the
  fail-closed rule is in specification 1.5 and the owner tool already,
  and `completeStopped` runs the whole last step, the removal of source
  addresses included, where any address of the grant reads. Still open:
  the list written first in `completeStopped`, with the withdrawal when
  it cannot be written, where today it runs the last step without
  writing the list; the end of `review-unfinished` for such a grant; the
  branch of `completeStopped` where only some addresses of the grant
  read, which checks only whether the grant is a first reader and not
  the rule for a grant already `adding` whose WebID the ACL does not
  grant; in `shareAdd`, the end of the review again where it can ask for
  a first reader whose ACL grants the WebID and every agent of the
  grant, and, where an address of the grant reads already, the removal
  of source addresses before the review asks (today it only moves what
  arrived), and the withdrawal when the list cannot be written; and
  tests that the ACL is written only after every listed item is decided
  and that the last step selects as the second does. To settle in #205:
  the last step on main moves something in the topic that is no item but
  text to `/memory/private/` instead of stopping with `not-an-item`, as
  specification 1.5 and the Limit above say. Condition: this ADR
  accepted.
- `docs/architecture/data-flows.md` ("Sharing a topic for the first
  time") describes ADR-0054's completion until then; it follows with the
  same change (#205). Condition: this ADR accepted.

## Pros and cons of the options

### Option 1: Any run completes after the last step

- Good: no review not finished and no command that asks nothing,
  except for a grant whose ACL grants only some of its addresses; the
  review again in `shareAdd`, its stop without a terminal and the
  reporting of `review-unfinished` in `completeStopped` go.
- Good: invariant 6 of specification 1.2 is no longer broken by a
  review not finished.
- Bad: rests on two rules that were implicit until now (the ACL only
  after every decision; the last step selects as the second step
  does), which must be stated and tested.
- Bad: what the review again did on the side, putting the topic back on
  the list and removing source addresses, must now be stated as steps
  of the completion, or it is lost.
- Bad: those steps cost a write of the list and a pass over the items
  on every completion, and on every run for a grant whose ACL grants
  only some of its addresses, until `kp share add`.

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
- Good: matches specification 1.5 (#192) and the owner tool (#193,
  #197), except where Later steps says the code still follows.
- Bad: on a healthy topic after a hand edit, or after a later reader's
  addition stopped before its ACL write, the review runs for a later
  reader and finds nothing; after a missing ACL it runs for every
  contact named again, not only the first.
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
- Amended by ADR-0078 (group grants in the sharing record)
- ADR-0009 (the owner tool, any run), ADR-0030 (no source address
  where others read), ADR-0042 (a current yes for every reader),
  ADR-0044 (the list of shared topics)
- `docs/architecture/threat-model.md`, `docs/architecture/data-flows.md`
- Specification 1.5, "Sharing" (#192); specification 1.2, invariant 6
- #190 (decision), #94 (task 4.1), #193 and #197 (the owner tool),
  #205 (specification and owner tool follow), #195 and ADR-0059
  (an uncertain classification stored with the item), #139 (groups)
