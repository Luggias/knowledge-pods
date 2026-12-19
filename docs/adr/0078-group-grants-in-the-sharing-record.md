---
summary: The sharing record also holds one grant per topic and group, with the state adding, granted or removing, entered before the ACL gives the group its block and removed only after the ACL without it was read back; each entry of the list of shared topics is written from the record (the current names of the groups with a grant, and the individual grants less the people both a named group's document and its block name), so a stopped share or unshare with a group is finished or shown like an individual one; amends ADR-0009, ADR-0042, ADR-0054 and ADR-0057.
read_when:
  - Sharing a topic with a group or taking it away (task 5.6).
  - Keeping the entries of the list of shared topics for groups (ADR-0044, #139).
  - Finishing a change of access to a group that stopped half-way.
---

# 0078. Group grants in the sharing record

- Status: accepted, amended by ADR-0080
- Date: 2026-12-19
- Deciders: Lukas Kapferer
- Issue: #139

## Context and problem statement

A topic's readers are groups and individual people (ADR-0003). For an
individual reader the sharing record holds a grant with its state, so
that a run can finish what a stopped one began and the entry of the
list of shared topics never names fewer readers than read (ADR-0044,
ADR-0054). For a group only the ACL records which topics it reads
(ADR-0003), and ADR-0054 left groups out "until groups are specified
(task 5.6, #139)". Specifying task 5.6 showed what that leaves open:
a `kp share remove --group` that stops before its ACL write leaves
nothing that says a removal was ordered, so the group keeps reading
and no later run completes it, against ADR-0009 ("a change that stopped
half-way is completed or shown, never silent") and ADR-0003 (a removal
is the critical direction). A topic on the list whose ACL grants no
reader cannot be told apart as a review not finished or a last group
removal that stopped after its ACL write. And the rule of ADR-0057
that rules out a first reader counts only individual grants, so every
group grant would run the review before the first reader again.

## Decision drivers

- Invariant 1 of ADR-0044 at every stop point, for groups as for
  individual readers
- A stopped removal is completed by the next run without asking
  (ADR-0003, ADR-0009); nothing gains access without a current yes
  (ADR-0042)
- One mechanism for every reader, testable at each stop point (plan
  task 5.6)
- Group membership stays private: owner-only documents (ADR-0003)
- Little new: the record and its states exist (ADR-0054)

## Considered options

1. The sharing record also holds group grants: one per topic and
   group, with its state, and the entries are written from the record
2. No record for groups: the list of shared topics and the ACL only
3. A mark in the group document naming the topics being given to or
   taken from the group

## Decision outcome

Chosen option: "Option 1" (Lukas, 2026-12-19, in the session on #139),
because it is the only option that lets the next run complete a group
removal that stopped before its ACL write, and it uses the mechanism
ADR-0054 already built for individual readers; Option 3 brings back the
list of topics in the group document that ADR-0003 rejected.

- The sharing record (`<kp>owner/sharing.ttl`, ADR-0054) also holds
  one grant per topic and group the owner tool shares it with: the
  topic, the group (its group document), and the state `adding`,
  `granted` or `removing`. A group grant names no member: the group
  document stays the desired state for membership (ADR-0009), and a
  change of membership changes no grant. The second look of ADR-0077,
  its mark and its keep private answers, holds for a group grant as for
  a contact's. Its format is specification 1.2.
- A group grant enters the record as `adding` before the topic's ACL
  gets the group's block, and leaves it only after the ACL without that
  block was read back and the entry was written without the grant (or
  the topic taken off the list), as ADR-0054 orders a removal. A group
  grant `removing` is completed by any run
  without asking (ADR-0009). A group grant `adding` whose topic's ACL
  has no block for the group yet is shown on every run, as an addition
  not in effect, and completed only by the owner sharing the same topic
  with the same group again (`kp share add --group`); `kp share remove`
  or, for a review not finished, `kp share cancel` is the no. Once the
  ACL has the group's block, any run completes it without asking, since
  that adds no reader to any ACL. "Any run" is that of ADR-0054.
- The entry of a topic in the list of shared topics is written from the
  record, at every step that writes it and by the comparison of every
  run (ADR-0009):
  - it names each group that has a grant for the topic, in any state,
    by the name its group document holds now;
  - it counts the topic's individual grants, in any state, leaving out
    a person whose WebID both the group document and the topic's block
    of a group whose grant is `adding` or `granted` name. Such a person
    reads through a group the entry names, so leaving them out is no
    removal of a reader in the sense of ADR-0044, invariant 1;
  - it is "readers not known" (ADR-0044, invariant 3) when the topic's
    ACL grants anyone that neither an individual grant nor a group
    grant holds (the owner and the owner's agents aside; a group block
    is held when the record holds a grant of its group for the topic: a
    WebID in it that the group document no longer names, but that the
    address book holds as a contact or one of a contact's agents, is a
    removal of that member under way, completed by any run without
    asking, and reads meanwhile through the group the entry names; any
    other WebID in it is no known person), or when a group
    with a grant for the topic has a group document that is missing,
    cannot be read, holds no valid name or a name another group holds;
    how an
    entry leaves that state stays with task 5.1 (#139).
  A name that no grant holds, such as the old name of a renamed group,
  leaves the entry at its next write; the group it named still reads
  under its new name. The entry is written before an ACL write that
  takes a person out of a group block, and again after an ACL write
  that puts one in was read back, so that at every stop the entry names
  at least the readers the ACL grants.
- A grant, of a contact or of a group, is handled as a topic's first
  reader, and the review before the first reader runs for it
  (ADR-0014), unless the topic is on the list of shared topics and the
  record holds another grant of the topic that is `granted` and that
  the ACL still grants: for a contact's grant, its WebID in the block
  for individual grants (ADR-0057); for a group's grant, the group's
  block naming at least one WebID. A group without members reads
  nothing, so its block grants no one: a member added to a group is
  the first reader of every topic of the group unless the topic is on
  the list and the record holds a grant of it that is `granted` and
  that the ACL still grants, as above, the member's own group counting
  where its block already names a WebID besides the new member's
  (amended by ADR-0080: for a group of an organisation Pod every new
  WebID is reviewed); the review then runs for
  that topic before the block gets the member, as ADR-0009 says for a
  change of membership. A group grant that is already
  `adding` when a run begins and whose block the ACL does not hold yet
  is handled as a first reader, whatever the list says. A first
  reader's group grant whose ACL already holds the group's block is
  completed by any run as ADR-0057 completes a contact's: the topic
  enters the list, read back, then the review's last step, then the
  grant directories and `granted`, without the review again.
- When a topic's ACL is missing (absent while the record holds a grant
  of the topic `granted` or `removing`, of any kind), the owner tool
  writes the block of every group whose grant is `granted` in full from
  its group document (ADR-0009) (amended by ADR-0080: not for a group
  of an organisation Pod, whose grant becomes `adding` until the owner
  says yes again). A group grant `adding` or `removing`
  gets no block, and neither does a group that is invalid: its grant
  `granted` becomes `adding`, as for a block deleted by hand. A grant `granted` whose group's block is absent from
  an ACL that exists (a block deleted by hand) becomes `adding` in the
  record, read back: an addition not finished, completed only by
  `kp share add --group`.
- A group block for which the record holds no grant of its group for
  the topic is a change made by hand, which the next run overwrites
  (ADR-0009): it makes the entry "readers not known", and the run takes
  the block out without asking, reads the ACL back and reports it. It
  does so only from a sharing record it read and found valid; with the
  record missing, unreadable or invalid, every block stays and every
  topic with a group block is "readers not known". A
  group that the record holds a grant of, or that a block names, is not
  removed (`kp group remove`).

Amendment of ADR-0054. This ADR replaces, under "Decision outcome":

> Groups keep their group document as the record (ADR-0009); this
> record holds individual grants only, until groups are specified
> (task 5.6, #139).

It now reads: the record holds individual grants and group grants;
a group grant names no member, and the group document stays the record
of membership (ADR-0009). And it replaces the rule:

> As long as a topic has no group block (groups come with task 5.6),
> its entry in the list of shared topics counts the topic's grants, in
> any state, while the topic's ACL grants nobody the record does not
> hold, the owner and the owner's agents aside; otherwise the entry is
> "readers not known", and no addition or removal gives it a number
> again.

It now reads as this ADR states the entry, with "no addition or
removal gives it a number again" kept for "readers not known". It
also replaces, in the same section, the sentence:

> no run lowers an entry for a reader it did not itself just take out
> of the ACL (ADR-0044, invariant 1).

It now reads: no run lowers an entry for a reader it did not itself
just take out of the ACL, except a person it leaves out of the count
because a named group's document and block both name them, who still
reads through that group (ADR-0044, invariant 1). Every other rule of
ADR-0054, ADR-0077's amendments included, stays as
decided.

Amendment of ADR-0057. This ADR replaces, under "Decision outcome", the
first bullet:

> A grant is handled as a topic's first reader, and the review before
> the first reader runs for it (ADR-0014), unless the topic is on the
> list of shared topics and the sharing record holds another grant of
> the topic that is `granted` and whose WebID the ACL's block for
> individual grants names.

and, in its amendment of ADR-0014, the clause:

> a group grant that was interrupted and is completed on a later run
> starts again at step 1 (ADR-0009), and how it counts as a first
> reader follows with task 5.6 (#139).

It also replaces, under "Limits", the bullet:

> The rule that rules out a first reader counts only individual grants
> in the sharing record. A topic read only through a group (task 5.6)
> has none, so every individual grant of it is handled as a first reader
> and the review runs; how a group grant counts follows with task 5.6
> (#139).

They now read as this ADR states the first reader for both kinds of
grant: a group grant `granted` whose block names at least one WebID
rules out a first reader too, and an interrupted group grant is
completed as above. Every other rule of ADR-0057 stays as decided.

Amendment of ADR-0042. This ADR replaces, under "Decision outcome", in
the second bullet as ADR-0054 amended it, "It now holds for groups as
it stands": it holds for a change of membership; for a group grant
`adding` whose topic's ACL has no block for the group yet, the owner
tool shows it on every run and asks nothing, `kp share add --group`
being the yes and `kp share remove` or `kp share cancel` the no. Every
other rule of ADR-0042 stays as decided.

Amendment of ADR-0009. This ADR replaces, under "Source of truth",
the addition ADR-0054 made: the sharing record states which individual
grants and which group grants the owner tool made or is making; the
ACL still decides access. It replaces, under "A change of
membership", the rule on a missing ACL as ADR-0054 amended it, for the
group blocks: they are written from the group grants `granted` in the
record and their group documents, no longer from the groups the
missing ACL named. And under "Limits":

> A group block deleted by hand is not noticed. Only the ACLs record
> which topics a group reads, so the comparison has nothing to compare
> it with. It fails closed: the members lose that topic without a
> report (spike 6, #43).

It now reads: a group block deleted by hand is noticed, since the
record holds the group's grant; the grant becomes `adding` and the
owner gives the topic to the group again with `kp share add --group`.
Every other rule of ADR-0009 stays as decided.

The open point of ADR-0054 on "groups, renames and names, and how a
person who reads both through a group and individually is counted
once" is settled by this ADR and by specifications 1.2 and 1.5.

On acceptance of this ADR, the statuses become `accepted, amended by
ADR-0028, ADR-0042, ADR-0054 and ADR-0078` for ADR-0009, `accepted,
amended by ADR-0054 and ADR-0078` for ADR-0042, `accepted, amended by
ADR-0057, ADR-0077 and ADR-0078` for ADR-0054 and `accepted, amended
by ADR-0078` for ADR-0057, and each replaced passage there, and the
open point of ADR-0054 above, gets a one-line note pointing here (`docs/agents/adr-workflow.md`, rule 7).

### Consequences

- Good: every stop point of sharing a topic with a group, taking it
  away, cancelling a review and a missing ACL has a defined outcome,
  the same as for an individual reader; a group removal that stopped
  before its ACL write is completed by the next run.
- Good: a review not finished and a last removal that stopped are told
  apart for groups too, and a topic already reviewed for a group runs
  no second review when it gets another group.
- Good: a group block deleted by hand is noticed (the Limit of
  ADR-0009 no longer holds).
- Good: a renamed group's name in the entries follows at the next write
  without a pending record of its own, and a stale name cannot stay.
- Bad: the record becomes a second description of which topics a group
  reads, next to the ACL, which ADR-0003 avoided when it rejected a
  separate assignment document; the ACL stays what the Solid server
  checks, and the record decides nothing it checks.
- Bad: every run reads the record, every group document and every ACL
  to write the entries (ADR-0009 already reads them).
- Bad: one more kind of grant in the record's logic for resuming.
- Bad: a topic shared with a group without members has its review
  when the group gets it and again when the first member joins; the
  second asks only about items not released yet. (Weighed and not
  taken: the review only when the group gets the topic, which asks one
  question less but has the owner release items before anyone who
  will read them is known.)

### Limits

- Two devices of one owner changing access at once stay outside
  invariant 1, as ADR-0044 says.
- A group block written by hand for a group without a grant leaves the
  entry "readers not known" until task 5.1 settles it, also after the
  run took the block out.
- An over-count left by a removal made by hand stays until the owner
  acts (ADR-0044, Consequences).
- A missing ACL is written from the group document (ADR-0009), so a
  member whose addition stopped after the group document was written
  reads that topic without the yes ADR-0042 asks for when the addition
  is asked again, and, where the group was the topic's only reader and
  had no members, without the review before the first reader; the
  owner was shown what the member would read before the addition
  started.

## Pros and cons of the options

### Option 1: group grants in the sharing record

- Good: a stopped addition or removal is finished from its state; the
  first reader and a review not finished are decided as for individual
  readers; one mechanism to build and test.
- Good: the entry is a function of the record, so a stale group name
  cannot stay.
- Bad: a second place that names which topics a group reads (ADR-0003
  weighed a separate assignment document and did not take it; here the
  ACL is still not generated from it, except for a missing ACL); an
  amendment of four accepted ADRs.

### Option 2: no record for groups

- Good: no new kind of grant; the ACL stays the only record of which
  topics a group reads (ADR-0003).
- Bad: a removal that stops before its ACL write is lost: the group
  keeps reading, and only that run's exit code shows it, against
  ADR-0009 and ADR-0003.
- Bad: a group name left in an entry by a stopped change cannot be
  told apart as an addition or a removal, so it stays until the owner
  runs the command again; a renamed group would need a pending record
  of its own.
- Bad: no group grant ever rules out a first reader, so the review
  runs again for every group a topic gets.

### Option 3: a mark in the group document

- Good: the change stands next to the members it concerns.
- Bad: brings back a list of topics in the group document, which
  ADR-0003 rejected (the assignment would stand in two places); the
  group document would change for a change of readers, not only of
  membership.
- Bad: individual and group grants would be finished from two
  different documents.

## Links

- Amended by ADR-0080 (a new member of a shared group is always
  reviewed; a missing ACL is rebuilt without a shared group's block)
- Amends ADR-0009 (the owner tool, a missing ACL, the Limit on a
  deleted group block), ADR-0042 (unfinished changes that give access),
  ADR-0054 (the sharing record) and ADR-0057 (the first reader)
- ADR-0003 (groups written out per topic), ADR-0006 (who is entered for
  a member), ADR-0014 (the review before the first reader), ADR-0044
  (the readers in the list of shared topics), ADR-0077 (the second
  look)
- #139 (how the readers in the list are kept), #206 (task 5.6), #114
  (task 5.1)
- Specification 1.2, "The sharing record"; specification 1.5,
  "Sharing" and "Groups"
