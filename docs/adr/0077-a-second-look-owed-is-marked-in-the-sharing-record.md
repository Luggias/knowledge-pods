---
summary: A grant whose reader joins a review not finished carries a mark in the sharing record that a second look is owed, written in the run's record write for the grant, before anything is asked; the owner's keep private answers on that look enter the record before anything moves, and every later kp share add of the topic, and every removal of the grant, moves them out of the topic before anyone is given it, with or without a terminal. While the mark stands, the next kp share add for that contact in a terminal offers the look again before the ACL grants them; without a terminal it names the items, which keep their release. Amends ADR-0054.
read_when:
  - Sharing a topic with a contact while its review before the first reader is not finished (specification 1.5, "A review that stopped").
  - Changing the sharing record or its format (specification 1.2).
  - Finishing a change of access that stopped half-way.
---

# 0077. A second look owed is marked in the sharing record

- Status: proposed
- Date: 2026-12-18
- Deciders: the maintainer who accepts it (`AGENTS.md` section 3)
- Issue: #218

## Context and problem statement

A review before the first reader that stopped (ADR-0014, ADR-0054)
leaves a topic on the list of shared topics whose ACL grants no reader
yet, with items the owner released while the review named one reader.
When `kp share add` goes on with a reader the review did not name,
specification 1.5 offers the owner a second look at those items: each
stays released, or is kept private and moves to `/memory/private/` as
declined (Lukas, 2026-11-25). The run enters the new reader's grant in
the sharing record and the topic's entry before it asks, since moving
away what arrived in between comes first (review step 6). Agent
reviews of #219 showed that a run that stops after the owner answered
keep private, before the item left the topic, leaves nothing that says
the owner declined it: the next run sees the reader as entered, offers
no look, and the ACL grants the new reader an item the owner declined
for them. A mark that only offers the look again does not close this
either: a next run without a terminal (the app, a script, an agent)
cannot ask, and a run for the earlier reader offers no look at all
(round 4). Nothing the run writes after the answer can close this
fully, since that write may be the one that stops.

## Decision drivers

- Nothing gains access without a current yes of the owner (ADR-0042);
  a keep private the owner answered must hold at every stop, also when
  the next run has no terminal or is for another reader
- Privacy and access rules are enforced in code, never only through a
  message (`AGENTS.md` section 6); fail closed
  (`docs/architecture/overview.md`, principles)
- ADR-0054: a grant leaves the record only after the ACL without the
  contact was read back
- Without a terminal the items of the look keep their release
  (specification 1.5, Lukas, 2026-11-25)
- Effort: one mechanism, in the document that already records where a
  change of access stands

## Considered options

1. A mark in the sharing record that a second look is owed, written
   when the grant is entered, and the owner's keep private answers
   recorded before anything moves, which every later addition or
   removal of the topic moves
2. The mark alone: cleared when the look is done, the look offered
   again by the next run for the contact while it stands
3. A stop takes the new reader's grant out of the record again, so
   that the next run takes the reader as new
4. The declined copy in `/memory/private/` as the mark: the look writes
   it first, and every later run completes a move it finds half done
   before the ACL grants anyone
5. No mechanism: the stop names the items not kept private and tells
   the owner to run `kp item keep-private` for each
6. The look before the entry: ask before the run writes the record and
   the list
7. Without a terminal, a run whose grant carries the mark stops instead
   of clearing it, as the review stops without a terminal

## Decision outcome

Chosen option: Option 1, because the mark is written before the owner
is asked, so no stop before the answers loses the look, and the
answers are written before anything moves, so no stop after them loses
a keep private, whoever the next run is for and whether or not it has
a terminal. The others either depend on a run that asks again (Options
2 and 6), on a write after the answer (Options 4 and 5), break a rule
of ADR-0054 (Option 3), or block every run without a terminal and
change the decision of 2026-11-25 (Option 7). Its cost is two more
fields in the sharing record, one more write per look with a keep
private, and an amendment of ADR-0054.

- A grant in state `adding` carries the mark "second look owed" when
  the run that enters it, or adds agents to it, would offer the second
  look of specification 1.5: the grant is new to the record, or the
  topic's entry counts fewer grants than the record or does not know
  its readers, while the topic's ACL grants nobody but the owner and
  the owner's agents (a review before the first reader not finished)
  and another grant of the topic is `adding` and its contact is not
  granted by the ACL yet. The mark is written in this run's
  conditional write of the record for the grant (entering it, adding
  agents to it, setting it from `granted` back to `adding`, or adding
  only the mark), before the topic's entry and before anything is
  asked.
- While a grant carries the mark, `kp share add` for that topic and
  contact offers the second look before the ACL grants the contact,
  whether or not the run still counts as the topic's first reader. The
  look lists the items of the topic that are released; for each the
  owner chooses "stays released" or "keep private" (specification 1.5).
- The items the owner answers keep private enter the record on the
  grant, one item identifier each ("keep private"), in a conditional
  write before the first of them moves. A grant in any state may carry
  them.
- Before its ACL write, every `kp share add` of the topic, for any
  contact and with or without a terminal, moves the items that a grant
  of the topic holds as keep private and that are still in the topic
  to `/memory/private/` as declined, and then takes them off the
  grants. Every removal of a grant (`kp share remove`, `kp share
  cancel`, a run that completes a removal) does the same for the
  grant's items before the grant leaves the record. A stop leaves the
  items recorded; the grant of a removal stays `removing`.
- The mark and the look's keep private items are cleared, by a
  conditional write of the record, only once every item the owner kept
  private on the look has left the topic, or the look found nothing
  released, or it ran without a terminal and named the items, which
  keep their release (specification 1.5). The ACL grants the contact
  only after this write; a write that clears them and stops stops the
  run before the ACL.
- A grant with the mark is completed only by `kp share add`, as every
  grant `adding` whose ACL does not grant the contact yet (ADR-0054).
  A removal or a cancel takes the grant out of the record with its
  mark, as ADR-0054 says, once its keep private items moved; nothing
  else removes a grant for the look.

Amendment of ADR-0054. This ADR replaces one rule of ADR-0054, under
"Decision outcome", the first sentences of the first bullet:

> The owner tool keeps a sharing record, `<kp>owner/sharing.ttl`,
> readable by the owner only. It holds one grant per topic and
> contact: the contact's WebID, every agent of theirs the topic's ACL
> grants or is about to grant, and the state `adding`, `granted` or
> `removing`.

It now holds with two additions: a grant in state `adding` also
carries the mark "second look owed", and a grant in any state the
items the owner kept private on its look that have not moved yet, as
stated above. The rest of the bullet stays as it is.

It also replaces, under the same heading, the bullet on cancelling:

> Cancelling a review not finished, also one stopped before the topic
> was entered in the list, removes the topic's grants in state
> `adding` from the record, and completes those in state `removing`,
> before it takes the topic off the list.

It now holds with one addition: a grant in state `adding` leaves the
record only once the keep private items it holds have moved, as
stated above.

And, in the bullet on a removal, the sentence:

> Once the ACL without the contact was read back, the removal sets
> the entry to the record's count less this grant, or takes the topic
> off the list when no grant is left and its ACL grants nobody but the
> owner and the owner's agents, and only then the grant leaves the
> record.

It now holds with one addition: before the grant leaves the record,
the removal moves the keep private items it holds; a stop there
leaves the grant `removing`, and any run completes it as before.

ADR-0054's status is therefore `accepted, amended by ADR-0077`, and
each of the three replaced rules there has a one-line note pointing
here (`docs/agents/adr-workflow.md`, rule 7).

### Consequences

- Good: a keep private on the second look holds at every stop after
  the write that records it: the next addition of the topic, for this
  contact or any other, with or without a terminal, and the removal of
  the grant move the item before anyone is given the topic.
- Good: a stop before the owner answers keeps the look owed: as long
  as the grant stays in the record, the next `kp share add` for the
  contact asks again in a terminal before the ACL grants them; without
  a terminal it names the items, which keep their release (Limits).
- Good: the look survives the earlier reader's review finishing in
  between, since the mark belongs to the new reader's grant, not to
  whether the topic still has no reader.
- Bad: two more fields in the sharing record, and up to two more
  writes per look (the answers, and the write that clears the mark);
  the record now names items, by identifier only, readable by the
  owner only.
- Bad: a look stopped before the answers is offered again; the owner
  may be asked about the same items twice.
- Bad: the record is still a second description of access next to the
  ACL (ADR-0054); the mark and the answers decide nothing a Solid
  server checks.

### Limits

- The mark and the answers protect only while the ACL does not grant
  the contact. A hand edit or a stopped earlier run that put the
  contact into the ACL already lets them read what is released;
  specification 1.5 moves away only what arrived in between, and a run
  for a contact the ACL grants already moves no recorded answer.
- A stop at the write of the answers records nothing: the stop names
  the items as not recorded, the mark stays, and a next run in a
  terminal asks again; a next run without a terminal clears the mark,
  and the items keep their release until the owner runs `kp item
  keep-private`.
- Without a terminal the look names the items and clears the mark; the
  items keep their release, as specification 1.5 says, until the owner
  runs `kp item keep-private`. The app shows no reports: the answer of
  `share add` names the items, and the page does not show them yet
  (#272).
- A removal or a cancel of the grant before the owner answered takes
  the mark with it. The look is then not offered when the contact is
  given the topic later, unless that is again a review not finished.
- A sharing record that is lost or deleted while no ACL grants anyone
  loses its marks and answers with its grants.
- Two devices of one owner changing access at once stay outside this,
  as ADR-0054 and ADR-0044 say; conditional writes narrow it.

## Pros and cons of the options

### Option 1: a mark and the answers in the sharing record

- Good: the mark is written before the owner is asked, in a write the
  run makes anyway, and also covers a stop before the answers, which
  specification 1.5 had accepted as lost; the answers are written
  before anything moves, and every later addition or removal of the
  topic finishes them, so neither a run without a terminal nor a run
  for the earlier reader grants an item the owner declined.
- Bad: two new fields in the record, an amendment of ADR-0054, every
  addition and removal reads the record's answers for the topic, and
  the costs under Consequences; a stop at the write of the answers
  still records nothing (Limits).

### Option 2: the mark alone

- Good: one field; the look is offered again by the next run for the
  contact, in a terminal (the state of #219 after round 3).
- Bad: the answers live only in the run: a next run without a terminal
  (the app, a script, an agent) cannot ask, clears the mark and grants
  the contact an item the owner declined; a run for the earlier reader
  offers no look and grants it to them; a removal of the contact takes
  the mark and with it the question (agent reviews of #219, round 4).

### Option 3: the grant leaves the record again on a stop

- Good: no new field; the next run takes the reader as new and asks
  again.
- Bad: breaks ADR-0054, under which a grant leaves the record only
  after the ACL without the contact was read back; where the ACL
  already grants the contact or one of their agents, the record no
  longer names someone the ACL grants, and the entry becomes "readers
  not known" for good. The entry keeps counting the removed grant, so
  a later stop before the entry no longer offers the look. It does not
  hold for an item that meets no rule and lost its release before the
  move stopped (neither the look nor the review lists it then), nor
  once the earlier reader's review finished in between, nor when the
  write that removes the grant stops as well (agent reviews of #219,
  round 2).

### Option 4: the declined copy in `/memory/private/` as the mark

- Good: no new field and no ADR; the copy says the owner declined the
  item, and a move that stopped half way is completed by any later
  run before the ACL grants anyone.
- Bad: the copy is the first write after the answer; when that write
  stops (the server not reachable), nothing records the answer, and
  the next run grants the item. With several items, those whose copy
  was not written yet are lost the same way. A release of an item
  declined earlier that stopped half way looks the same and would be
  undone. Every run that grants must list `/memory/private/` and
  compare it with the topic.

### Option 5: no mechanism, only the message

- Good: nothing to build; the stop names every item not kept private
  and the command that finishes each (the first state of #219).
- Bad: a run started again without `kp item keep-private` grants the
  new reader an item the owner declined for them; the protection is a
  message, which `AGENTS.md` section 6 does not accept for an access
  rule (agent reviews of #219, round 1). Stating the limit in the
  documents instead (round 4) leaves the same gap.

### Option 6: the look before the entry

- Good: a run that stops before the entry is taken as new by the next
  run, which asks again.
- Bad: asks before what arrived during the review is moved away, so
  the owner may answer about items that are then moved anyway; it
  protects only runs that ask again, and a stop after the entry write
  is lost as before (tried in #219, commit f8f5892, and reverted).

### Option 7: without a terminal the look stops

- Good: no new field beyond the mark; nothing is cleared without the
  owner's answer, as the review stops without a terminal
  (`decision-needed`).
- Bad: in the app, a script or an agent run, a topic cannot be given
  to a new reader during a review not finished until the owner answers
  in a terminal (or the page of #272 exists), and no command says
  "stays released" without one; it changes the decision of 2026-11-25
  that the items keep their release without a terminal; a run for the
  earlier reader still grants a keep private that did not finish
  (agent reviews of #219, round 4).

## Links

- Amends ADR-0054 (the sharing record)
- ADR-0014 (the review before the first reader), ADR-0042 (unfinished
  changes that give access are asked again), ADR-0044 (the readers in
  the list of shared topics), ADR-0009
- #218 (the review continued with another reader), #219, #272 (the
  app shows the second look)
- Specification 1.2, "The sharing record"; specification 1.5,
  "Sharing", "A review that stopped"
