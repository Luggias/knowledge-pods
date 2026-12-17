---
summary: A grant whose reader joins a review not finished carries a mark in the sharing record that a second look is owed, written in the same write that enters the grant and cleared only once every item the owner kept private on it has left the topic; while the mark stands, the next kp share add for that contact offers the second look again before the ACL grants them, so that a stop at any point of the look never turns the owner's keep private into a release for the new reader. Amends ADR-0054.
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
for them. Nothing the run writes after the answer can close this,
since that write may be the one that stops.

## Decision drivers

- Nothing gains access without a current yes of the owner (ADR-0042);
  a keep private the owner answered must hold at every stop
- Privacy and access rules are enforced in code, never only through a
  message (`AGENTS.md` section 6); fail closed
  (`docs/architecture/overview.md`, principles)
- ADR-0054: a grant leaves the record only after the ACL without the
  contact was read back
- Effort: one mechanism, in the document that already records where a
  change of access stands

## Considered options

1. A mark in the sharing record that a second look is owed, written
   when the grant is entered, cleared when the look is done
2. A stop takes the new reader's grant out of the record again, so
   that the next run takes the reader as new
3. The declined copy in `/memory/private/` as the mark: the look writes
   it first, and every later run completes a move it finds half done
   before the ACL grants anyone
4. No mechanism: the stop names the items not kept private and tells
   the owner to run `kp item keep-private` for each
5. The look before the entry: ask before the run writes the record and
   the list

## Decision outcome

Chosen option: Option 1, because it is the only option that is written
before the owner is asked, so no stop after the answers can lose the
look; the others either depend on a write after the answer (Options 3
and 4), break a rule of ADR-0054 (Option 2), or ask before what
arrived is moved away (Option 5). Its cost is one more field in the
sharing record and an amendment of ADR-0054.

- A grant in state `adding` carries the mark "second look owed" when
  the run that enters it, or adds agents to it, would offer the second
  look of specification 1.5: the grant is new to the record, or the
  topic's entry counts fewer grants than the record or does not know
  its readers, while the topic's ACL grants nobody but the owner and
  the owner's agents (a review before the first reader not finished)
  and another grant of the topic is `adding` and its contact is not
  granted by the ACL yet. The mark is written in the
  same conditional write of the record that enters the grant, before
  the topic's entry and before anything is asked.
- While a grant carries the mark, `kp share add` for that topic and
  contact offers the second look before the ACL grants the contact,
  whether or not the run still counts as the topic's first reader. The
  look lists the items of the topic that are released; for each the
  owner chooses "stays released" or "keep private" (specification 1.5).
- The mark is cleared, by a conditional write of the record, only once
  every item the owner kept private on the look has left the topic,
  or the look found nothing released, or it ran without a terminal and
  named the items, which keep their release (specification 1.5). The
  ACL grants the contact only after the mark was cleared; a write that
  clears it and stops stops the run before the ACL.
- A grant with the mark is completed only by `kp share add`, as every
  grant `adding` whose ACL does not grant the contact yet (ADR-0054).
  A removal or a cancel takes the grant out of the record with its
  mark, as ADR-0054 says; nothing else removes a grant for the look.

Amendment of ADR-0054. This ADR replaces one rule of ADR-0054, under
"Decision outcome", the first sentences of the first bullet:

> The owner tool keeps a sharing record, `<kp>owner/sharing.ttl`,
> readable by the owner only. It holds one grant per topic and
> contact: the contact's WebID, every agent of theirs the topic's ACL
> grants or is about to grant, and the state `adding`, `granted` or
> `removing`.

It now holds with one addition: a grant in state `adding` also carries
the mark "second look owed" as stated above. The rest of the bullet
stays as it is. ADR-0054's status is therefore `accepted, amended by
ADR-0077`, and the replaced rule there has a one-line note pointing
here (`docs/agents/adr-workflow.md`, rule 7).

### Consequences

- Good: a keep private on the second look holds at every stop, also
  a stop before the owner answers: as long as the grant stays in the
  record, the next `kp share add` for the contact asks again before
  the ACL grants them.
- Good: the look survives the earlier reader's review finishing in
  between, since the mark belongs to the new reader's grant, not to
  whether the topic still has no reader.
- Bad: one more field in the sharing record and one more write per
  look (the write that clears the mark).
- Bad: a look stopped before the answers is offered again; the owner
  may be asked about the same items twice.
- Bad: the record is still a second description of access next to the
  ACL (ADR-0054); the mark decides nothing a Solid server checks.

### Limits

- The mark protects only while the ACL does not grant the contact. A
  hand edit or a stopped earlier run that put the contact into the ACL
  already lets them read what is released; specification 1.5 moves
  away only what arrived in between.
- Without a terminal the look names the items and clears the mark; the
  items keep their release, as specification 1.5 says, until the owner
  runs `kp item keep-private`. The app shows no reports: the answer of
  `share add` names the items, and the page does not show them yet
  (#272).
- A removal or a cancel of the grant before the look is done takes the
  mark with it. A keep private that did not finish is then not asked
  again when the contact is given the topic later, unless that is
  again a review not finished; the stop says so, and `kp item
  keep-private` declines the items at once.
- A sharing record that is lost or deleted while no ACL grants anyone
  loses its marks with its grants.
- Two devices of one owner changing access at once stay outside this,
  as ADR-0054 and ADR-0044 say; conditional writes narrow it.

## Pros and cons of the options

### Option 1: a mark in the sharing record

- Good: written before the owner is asked, in a write the run makes
  anyway; holds at every stop after it; also covers a stop before the
  answers, which specification 1.5 had accepted as lost.
- Bad: a new field in the record, an amendment of ADR-0054, and the
  costs under Consequences.

### Option 2: the grant leaves the record again on a stop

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

### Option 3: the declined copy in `/memory/private/` as the mark

- Good: no new field and no ADR; the copy says the owner declined the
  item, and a move that stopped half way is completed by any later
  run before the ACL grants anyone.
- Bad: the copy is the first write after the answer; when that write
  stops (the server not reachable), nothing records the answer, and
  the next run grants the item. A release of an item declined earlier
  that stopped half way looks the same and would be undone. Every run
  that grants must list `/memory/private/` and compare it with the
  topic.

### Option 4: no mechanism, only the message

- Good: nothing to build; the stop names every item not kept private
  and the command that finishes each (the first state of #219).
- Bad: a run started again without `kp item keep-private` grants the
  new reader an item the owner declined for them; the protection is a
  message, which `AGENTS.md` section 6 does not accept for an access
  rule (agent reviews of #219, round 1).

### Option 5: the look before the entry

- Good: a run that stops before the entry is taken as new by the next
  run, which asks again.
- Bad: asks before what arrived during the review is moved away, so
  the owner may answer about items that are then moved anyway; it
  protects only runs that ask again, and a stop after the entry write
  is lost as before (tried in #219, commit f8f5892, and reverted).

## Links

- Amends ADR-0054 (the sharing record)
- ADR-0014 (the review before the first reader), ADR-0042 (unfinished
  changes that give access are asked again), ADR-0044 (the readers in
  the list of shared topics), ADR-0009
- #218 (the review continued with another reader), #219
- Specification 1.2, "The sharing record"; specification 1.5,
  "Sharing", "A review that stopped"
