---
summary: The owner tool records each individual grant in a sharing record readable by the owner only, with the contact, their agents and the state of the change (adding, granted, removing), so that a stopped run can be finished and the entry of the list of shared topics, which counts the grants, never names fewer people than read; amends ADR-0009 and ADR-0042.
read_when:
  - Sharing a topic with a contact or taking it away (task 4.1).
  - Keeping the entries of the list of shared topics (ADR-0044, #139).
  - Finishing a change of access that stopped half-way.
---

# 0054. A sharing record for individual grants

- Status: accepted, amended by ADR-0057, ADR-0077 and ADR-0078
- Date: 2026-11-28
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #176 (decision), #139

## Context and problem statement

ADR-0044 puts in the list of shared topics, per topic, the number of
individual people who read it, and requires that the entry never names
fewer readers than read, also after a stopped run (invariant 1). For a
group the group document records the members (ADR-0009); for an
individual reader the topic's ACL is the only record (ADR-0042). Three
fresh reviews of the specification for task 4.1 (sharing a topic with
one contact) showed that a number in the entry, kept from the ACL
alone, cannot hold the invariant: a run that stops between writing the
list and writing the ACL, or between the ACL and the list, leaves
nothing that says whom the number counts or which change was under
way.

## Decision drivers

- Invariant 1 of ADR-0044: never fewer readers than read, at every
  stop
- A change that stopped half-way is completed or shown, never silent
  (ADR-0009); a removal is the critical direction (ADR-0003)
- Nothing gains access without a current yes of the owner (ADR-0042)
- ADR-0009: "One state that holds: no second description of access
  that an ACL is generated from"
- Effort before M4: one mechanism that the owner tool can test at
  every stop point

## Considered options

1. A count changed by deltas: an addition raises the entry by one
   before the ACL, a removal lowers it by one after
2. A count tied to the people the ACL grants: an addition sets the
   entry to at least the people of the new ACL, a removal lowers it
   only after removing a person's grants
3. A sharing record readable by the owner only, with one grant per
   topic and contact and its state; the entry counts the grants
4. No mechanism: accept that a stopped run may leave the entry too low

## Decision outcome

Chosen option: Option 3, because it is the only option of the four
that lets a run finish what a stopped one began and count whom it
counts, which the entry's invariant needs; Options 1 and 2 each failed
a review on cases the specification must handle. The cost, a second
description of individual access next to the ACL, is accepted because
the Solid server still checks only the ACL and no agent reads the
record.

- The owner tool keeps a sharing record, `<kp>owner/sharing.ttl`,
  readable by the owner only. It holds one grant per topic and
  contact: the contact's WebID, every agent of theirs the topic's ACL
  grants or is about to grant, and the state `adding`, `granted` or
  `removing`. (Amended by ADR-0077: also the mark "second look owed"
  and the keep private answers of that look.) Only the owner tool writes it, with conditional writes;
  no agent reads it. Its format is specification 1.2.
- As long as a topic has no group block (groups come with task 5.6),
  its entry in the list of shared topics counts the topic's grants, in
  any state, while the topic's ACL grants nobody the record does not
  hold, the owner and the owner's agents aside; otherwise the entry is
  "readers not known", and no addition or removal gives it a number
  again. (Amended by ADR-0078: the entry is written from the record,
  group grants included.) A grant enters the record before the ACL grants the
  contact, and leaves it only after the ACL without the contact was
  read back. How ADR-0044's rule that a person who also reads through
  a named group is not counted again is kept follows with task 5.6
  (#139).
- A grant in state `adding` whose topic's ACL does not yet grant the
  contact is completed only by the owner giving the same contact to
  the same topic again (`kp share add`), since that adds a reader and
  needs a current yes (ADR-0042). Until then the owner tool shows it
  on every run, as an addition not in effect. Once the ACL grants the
  contact, any run completes the grant (grant directories, then
  `granted`) without asking, since that adds no reader to any ACL. For
  a topic's first reader (one whose ACL granted nobody but the owner
  and the owner's agents before this grant), who may already read,
  completing it first runs the last step of the review before the
  first reader, which moves away what arrived in between without
  asking; then the review again from its step 1 (ADR-0014), which asks
  only about items not released yet, before the grant becomes
  `granted`. Where it cannot ask, it stops after that last step and
  reports it as a review not finished. (Amended by ADR-0057: a first
  reader is any grant the owner tool cannot rule out; one whose ACL
  grants the WebID and every agent is completed by any run without the
  review again.) "Any run" is the
  comparison of ADR-0009 that every command changing access runs
  first, and `kp sync`. It completes every removal before anything
  else, never completes a grant the command itself removes, and no
  question in it ever stops a removal.
- A grant in state `removing` is completed by any run, without asking
  (ADR-0009). The record tells such a removal apart from a review not
  finished, whose grant is `adding`.
- Cancelling a review not finished, also one stopped before the topic
  was entered in the list, removes the topic's grants in state
  `adding` from the record, and completes those in state `removing`,
  before it takes the topic off the list. (Amended by ADR-0077: a
  grant leaves once its keep private answers have moved.)
- A removal removes from every block of the topic's ACL that is not a
  group block the contact's WebID and every agent of theirs: those of the grant, the
  default agent of the address book, and any agent the check of
  specification 1.3 ties to the contact. It does so also when the
  record holds no grant for the contact. An agent in the block for
  individual grants whose agent document cannot be read, and that no other grant of the topic
  names, is removed too: a removal errs on the side of removing
  (ADR-0003). Once the ACL without the contact was read back, the
  removal sets the entry to the record's count less this grant, or
  takes the topic off the list when no grant is left and its ACL grants
  nobody but the owner and the owner's agents, and only then the grant
  leaves the record (amended by ADR-0077: after its keep private
  answers have moved). The entry is thus the last write of the list in
  a removal, as ADR-0044's invariant 1 asks; the record is not the
  list, and clearing the grant from it after that changes no entry. So
  a removal stopped at any step still has its grant `removing`, and any
  run finishes it; no run lowers an entry for a reader it did not
  itself just take out of the ACL (ADR-0044, invariant 1) (amended by
  ADR-0078: except a person who reads through a named group). Removing a
  topic removes its grants this way before its container is removed.
- A grant names every agent of the contact that the ACL grants or is
  about to grant. When a contact's default agent changes, the owner
  confirms removing the old agent or replacing it (ADR-0009; removing
  is preselected). Replacing writes the new agent into the grant
  before into the ACL; both remove the old agent from the ACL, read
  back, before from the grant. The new agent enters an ACL only where
  that ACL grants the contact's WebID, for a grant `granted` or
  `adding`; any other grant only names it, and it enters the ACL when
  that grant is completed; a grant `removing` gets nothing. A grant that names an agent the address book no longer
  names for the contact is a removal of that agent under way, and any
  run completes it without asking. A grant `granted` that lacks the
  default agent the address book names, or names that agent while its
  ACL does not grant it, is a replacement not finished: shown on
  every run, and completed only by the owner confirming the agent
  again.
- When the ACL of a topic is missing, nobody but the owner and the
  owner's agents reads the topic until it is written again, since it
  inherits the ACL of `memory/`. Before the owner tool writes the ACL
  again, without the block for individual grants, it sets each grant
  `granted` of that topic to `adding`. Each is then an addition not
  finished, completed only as above, by `kp share add`, with the
  review before the first reader when the ACL grants nobody yet
  (ADR-0009). (Amended by ADR-0057: with the review where ADR-0057
  makes the grant a first reader.) A grant `removing` is not written
  back. The grant directories are rewritten with the ACL. A topic's ACL
  counts as missing when it is absent while the record holds a grant
  `granted` or `removing` for it, and the topic is not being removed; a
  run writes a missing ACL before it completes any grant.
- The review before the first reader (ADR-0014) runs before the ACL of
  that reader is written; a stopped review starts again at its step 1.
  (Amended by ADR-0057: only a review stopped before that write.)
- Groups keep their group document as the record (ADR-0009); this
  record holds individual grants only, until groups are specified
  (task 5.6, #139). (Amended by ADR-0078: it holds group grants too.)

Amendment of ADR-0009. This ADR replaces two rules of ADR-0009. The
first, under "Source of truth":

> Group documents and ACLs are the source of truth for access. The
> group document states who is a member of a group. The ACL of a topic
> states which groups and which people read it.

It now holds with one addition: the ACL of a topic still states who
reads it, and the sharing record states which individual grants the
owner tool made or is making, so that a stopped change can be finished
and counted. The ACL decides access; the record decides nothing a
Solid server checks.

The second is how ADR-0009 rebuilds a missing ACL, under
"A change of membership", for the block for individual grants; the block
of each group stays as it is:

> When the ACL of a topic is missing, the owner tool writes it in full
> from the group documents and the readers of the topic, and reads it
> back. A condition does not protect this write: a PUT with `If-Match`
> on a missing ACL creates it (spike 5, #43).

It now holds for the group blocks; for the block for individual
grants, the grants become `adding` and are completed as stated above.

Amendment of ADR-0042. This ADR replaces two rules of ADR-0042, under
"Decision outcome". The second bullet:

> A difference that would add a reader to an ACL, through a group
> block or an individual reader, is not written silently. The owner
> tool shows it, for example "addition of Lukas to family not in
> effect in 2 of 5 topics", and asks the owner, one change at a time.

It now holds for groups as it stands. For an individual reader whose
grant is `adding` and whose ACL does not grant the contact yet, also
after a missing ACL, the owner tool shows it on every run and asks
nothing: the yes is `kp share add` for that contact and topic, and
`kp share remove` or `kp share cancel` is the no.

The last bullet:

> An individual reader has no group document: the ACL of the topic is
> its desired state (ADR-0009). An unfinished individual grant is an
> ACL that names the reader while a derived document, such as the
> grant directory, does not yet; completing it adds no reader to any
> ACL and is therefore not asked. Adding an individual reader writes
> the ACL in one step, so no half-written addition of one exists.

It now reads: an individual reader's grant in the sharing record,
with the topic's ACL, is its desired state. An addition is
half-written while its grant is `adding`. Before the ACL grants the
contact, only `kp share add` for that contact completes it, since that
adds a reader; once the ACL grants the contact, completing it adds no
reader to any ACL and is therefore not asked.

ADR-0009's status is therefore `accepted, amended by ADR-0028,
ADR-0042 and ADR-0054` and ADR-0042's `accepted, amended by ADR-0054`,
and each replaced rule there has a one-line note pointing here
(`docs/agents/adr-workflow.md`, rule 7).

### Consequences

- Good: every stop point of an addition, a removal, a cancel and a
  replaced agent has a defined outcome, and the entry counts exactly
  the grants, never fewer than read.
- Good: a removal finds every agent of a contact, also a replaced
  default agent and one added by hand.
- Bad: one more document the owner tool must keep in step with the ACLs
  and the list, with logic of its own for resuming: the cost ADR-0009
  named when it did not take a journal.
- Bad: a second description of individual access next to the ACL,
  and one the ACL is partly written from (a removal, a missing ACL),
  which ADR-0009's driver "no second description of access that an ACL
  is generated from" wanted to avoid; the ACL stays the one the Solid
  server checks.
- Bad: the record names readers. It lies in `owner/`, readable by the
  owner only, so the memory server and every agent never see it
  (ADR-0044, invariant 2).

### Limits

- A hand edit of an ACL outside the owner tool is not in the record;
  the entry becomes "readers not known" (specification 1.5) until a
  later run settles it (task 5.1).
- Two devices of one owner changing access at once stay outside
  invariant 1, as ADR-0044 says; conditional writes narrow it.

### Open points

- How an entry leaves "readers not known", and what every run compares
  between the record, the ACLs and the list: task 5.1 (#139).
- Groups, renames and names, and how a person who reads both through a
  group and individually is counted once (ADR-0044): task 5.6 (#139).
  (Settled by ADR-0078 and specifications 1.2 and 1.5.)

### Not verified

- That Community Solid Server 7.3.0 honours `If-Match` on the sharing
  record and on the list of shared topics (tested for ACLs and group
  documents only, #70).

## Pros and cons of the options

### Option 1: a count changed by deltas

- Good: no new document; the change is one number.
- Bad: a re-run after a stop counts the same person twice; a mistaken
  removal lowers the count while the reader still reads; a reader
  added by hand is never counted, although ADR-0044 lets a comparison
  add one; an addition turns "readers not known" back into a number
  that may be too low (first review, 2026-11-28).

### Option 2: a count tied to the people the ACL grants

- Good: no new document; re-runs and mistaken removals are safe.
- Bad: a removal stopped after its ACL write cannot be finished, since
  the re-run no longer sees whom it was removing; after a confirmed new
  default agent nothing records that the old one was the contact's,
  so removing the contact could leave it reading; a review not
  finished, continued with another reader, cannot tell that reader is
  new (second review, 2026-11-28).

### Option 3: a sharing record

- Good: a stopped change is finished from its state; the entry counts
  exactly; a removal finds every agent of a contact.
- Bad: the costs under Consequences: one more document, logic for
  resuming, a second description of individual access, and an
  amendment of ADR-0009 and ADR-0042.

### Option 4: no mechanism

- Good: nothing to build.
- Bad: breaks invariant 1 of ADR-0044 at the stops the reviews named;
  the confirmation question could name fewer readers than read.

## Links

- Amended by ADR-0057 (a first reader in doubt, completed without
  asking again)
- Amended by ADR-0077 (the second look owed, and its keep private
  answers, in the sharing record)
- Amended by ADR-0078 (group grants in the sharing record)
- Amends ADR-0009 (the owner tool is the only writer of access) and
  ADR-0042 (unfinished changes that give access are asked again)
- ADR-0044 (the readers in the list of shared topics), ADR-0014 (the
  review before the first reader), ADR-0003 (a removal is the critical
  direction), ADR-0006, ADR-0007
- #139 (how the readers in the list are kept), #94 (task 4.1)
- Specification 1.2, "The sharing record"; specification 1.5,
  "Sharing"
