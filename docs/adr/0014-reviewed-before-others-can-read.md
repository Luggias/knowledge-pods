---
summary: An item that meets one of four rules is not placed where others can read it until the owner confirmed; a topic without readers takes every item, and before it gets its first readers the owner tool reviews the items in it; a release holds for the topic; the memory server learns which topics have readers from a list the owner tool keeps.
read_when:
  - Deciding whether an item may be written into a container that others can read.
  - Adding readers to a topic, or a member to a group.
  - Changing the rules that ask the owner, the confidence threshold or the list of shared topics.
---

# 0014. An item is reviewed before others can read it

- Status: accepted, amended by ADR-0029, ADR-0044, ADR-0057 and ADR-0059
- Date: 2026-11-15
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #9

## Context and problem statement

An item is readable by everyone who may read the container of its
topic (ADR-0002), and the memory server decides the topic by an
estimate (ADR-0013). Some items should not reach other people without
the owner having looked at them. A topic can also get readers long
after items were written into it.

The memory server can read no ACL (ADR-0005), so it cannot see by
itself whether a topic has readers.

## Decision drivers

- Nothing the owner would have been asked about becomes readable
  unasked, whenever the readers are added
- The owner is not asked while nobody else can read
- A stop in the middle of a change leaves less readable, not more
- The rule for sharing stays one rule per topic (ADR-0002)

## Considered options

When an item is checked:

1. Only when it is written, and only if its topic has readers
2. When it is written, and again for the whole topic before the topic
   gets its first readers
3. An item that meets a rule is always held back, whether or not its
   topic has readers
4. The owner is asked at once for every such item

What a confirmation covers:

1. The topic: whoever reads the topic later reads the item
2. The readers the topic had when the owner confirmed

How the memory server knows that a topic has readers:

1. A list that the owner tool keeps
2. It asks the owner tool
3. It holds back whenever it cannot tell

## Decision outcome

Chosen: a check at writing and a review before the first readers
(Option 2); a confirmation covers the topic (Option 1); a list kept by
the owner tool (Option 1).

The four rules. An item needs the owner's confirmation before others
can read it if at least one holds:

1. its topic is marked as requiring confirmation in `privacy.md`
   (ADR-0010);
2. its sensitivity is `medium` or `high`;
3. its classification is uncertain: the confidence is below the
   threshold in `privacy.md`, or the result did not pass validation
   (ADR-0013); (Amended by ADR-0059: rule 3 reads the mark of an
   uncertain classification that `remember` stored with the item.)
4. it is about a person other than the owner.

Rule 1 is the dependable one, because the owner writes it. Rules 2 to
4 rest on the classifier's estimate.

When an item is written (`remember`, `promote`):

- If the topic has no readers, the item goes into the topic container,
  also when it meets a rule. (Amended by ADR-0029: not a procedural
  item, which is held back until the owner confirms it.) Nobody else can read it.
- If the topic has readers and the item meets no rule, it goes into
  the topic container. (Amended by ADR-0029: not a procedural item.)
- If the topic has readers and the item meets a rule, it is held back:
  it is written to `/memory/private/` with its topic and marked as
  waiting (ADR-0011), and the owner is asked (ADR-0015). When the owner
  confirms, it is moved to its topic container and marked as released.
- An item for which no topic could be chosen has no topic container to
  go to. It is written to `/memory/private/` and waits until the owner
  assigns a topic in the owner tool.
- A write into the Project Pod is always confirmed, whatever the topic
  and the sensitivity, because an item there cannot be taken back by
  its author (ADR-0001). Without a confirmation the item is stored in
  `/memory/private/` of the caller's own Pod instead.

Before a topic gets its first readers, the owner tool reviews it, in
this order:

1. it enters the topic in the list of shared topics, so that the
   memory server holds back from now on;
2. it searches the topic for items that meet a rule and are not
   marked as released, and shows them to the owner as a list. The
   values it needs were stored with each item, so the search needs no
   model. Earlier versions of items are included (ADR-0016);
3. it moves every item the owner declines to `/memory/private/` and
   reads the container back;
4. it marks every item the owner accepts as released. Earlier versions
   of items would become readable too; the owner tool offers to delete
   them (ADR-0016);
5. it writes the ACL;
6. it searches once more, and moves to `/memory/private/` and reports
   any item that arrived in between and meets a rule. (Amended by
   ADR-0057: step 6 selects as step 2 does.)

A grant that was interrupted and is completed on a later run starts
again at step 1 (ADR-0009). (Amended by ADR-0057: a first reader whose
ACL grants the contact is completed without the review again.)

A release covers the topic:

- A released item is not asked about again when further readers are
  added to its topic, or a member is added to a group that reads it.
  The owner tool shows how many items the new readers will see and
  offers the list.

The list of shared topics:

- The owner tool keeps one document in the owner's Pod that names the
  topics with readers. The owner's agents can read it, and nobody
  else.
- A topic is entered before the ACL that gives it readers is written,
  and removed only after the last reader is gone and the ACL was read
  back. An entry that is out of date therefore holds back too much and
  never too little.
- The memory server reads the list for every `remember` and every
  `promote`. If it cannot read the list, it treats every topic as
  shared.
- The list names topics, not readers. (Amended by ADR-0044: per topic
  also the names of the reading groups and the number of individual
  people.)
- On every run the owner tool compares the list with the ACLs
  (ADR-0009).

### Consequences

- Good: a later grant does not show items the owner was never asked
  about.
- Good: `/memory/private/` holds no waiting list for topics that
  nobody reads; the owner's own items lie where their topic says, and
  nothing is moved as long as nobody else reads.
- Good: the memory server cannot get around the review, because it
  cannot change an ACL (ADR-0005).
- Good: every step of the review errs towards private when it stops.
- Bad: a topic container holds items that were never reviewed. That a
  topic is safe to share is not a property of the container; it holds
  only after the review ran.
- Bad: whether an item was released is a field of the item, not its
  place. Every tool that adds readers has to respect the field.
- Bad: an owner who shares a topic that was private for long faces a
  long list.
- Bad: a release is coarse. One confirmation covers every later
  reader of the topic; the owner sees a number and can open the list,
  and is not made to.
- Bad: the list of shared topics is one more document that follows
  from the ACLs, and one more request per write.
- Bad: rules 2 and 3 can ask often; how often is not known before the
  classifier runs on real conversations.

### Limits

- A misled model can read a private item with `recall` and store its
  content again with `remember`. The new item is a new fact to the
  memory server and reaches a shared topic without a question if it
  meets no rule. The tools cannot tell a copy from a new fact; marking
  the topic in `privacy.md` is the dependable protection.
- The review is made by our owner tool. An owner who adds readers with
  another Solid client, signed in as themselves, gets no review, and
  the topic is missing from the list of shared topics until the owner
  tool runs again.
- Between the list shown to the owner and the ACL an item can arrive
  that is not on the list, if the memory server worked from an older
  copy of the list of shared topics. Step 6 catches it after the fact;
  for a moment a reader could have read it.
- A rule that is tightened later, a topic newly marked in `privacy.md`
  or a lower threshold, does not reach items that were released
  before.
- Rule 4 reduces a risk it cannot remove. An owner can store and share
  what they know about someone else, and that person's own rules never
  apply. The rule makes the owner decide knowingly.
- Rules 2 to 4 depend on values an LLM assigns. Confidence values
  stated by language models are often poorly calibrated; the threshold
  of 0.7 is a starting value without evidence. Marking a topic in
  `privacy.md` is the dependable way to force a confirmation.
- That an agent does not write an item straight into a topic with
  readers is enforced by the memory server's code, not by the Pod
  (ADR-0005 names the later step that changes this).

### Open points

- How often the rules ask, and whether the threshold holds, on real
  conversations (#14).
- Whether confirmation modes that relax or tighten these rules are
  introduced, for example an automatic and a manual mode in the owner
  tool. The prototype has none; the rules of this ADR are the only
  behaviour (#37).

## Pros and cons of the options

### When, Option 1: only when written, only with readers

- Good: least to build; the owner is asked only when it matters now.
- Bad: a topic that was filled while nobody read it is shown in full
  by a later grant.

### When, Option 2: when written, and a review before the first readers

- Good: closes that gap; no questions while nobody reads.
- Bad: unreviewed items in topic containers; the review depends on the
  owner tool.

### When, Option 3: always hold back

- Good: a topic container holds only what passed; a grant needs no
  review.
- Bad: `/memory/private/` becomes a waiting list; items lie elsewhere
  than their topic says; a grant still ends in a long list.

### When, Option 4: ask at once

- Good: nothing waits.
- Bad: the owner is asked about sharing while nobody can read.

### Confirmation, Option 1: covers the topic

- Good: follows from one set of readers per topic.
- Bad: coarse.

### Confirmation, Option 2: covers the readers at the time

- Good: exact.
- Bad: every new reader or member asks about every item again; that
  is a rule per item through the back door.

### Knowing, Option 1: a list kept by the owner tool

- Good: no component has to run; the order of writing makes it err
  towards holding back.
- Bad: one more derived document.

### Knowing, Option 2: asking the owner tool

- Good: no document.
- Bad: the owner tool would have to run whenever memory is written.

### Knowing, Option 3: holding back whenever in doubt

- Good: nothing to keep.
- Bad: the memory server is always in doubt; this is "always hold
  back" by another route.

## Links

- Amended by ADR-0029 (procedural items are always held back)
- Amended by ADR-0044 (the list of shared topics names reading groups
  and counts people)
- Amended by ADR-0057 (step 6 selects as step 2 does; a first reader
  in doubt, completed without asking again)
- Amended by ADR-0059 (rule 3 reads the stored mark of an uncertain
  classification)
- Issue #9; related #14 (evaluation), #37 (confirmation modes)
- ADR-0002 (topics), ADR-0005 (rights of agents), ADR-0009 (owner
  tool), ADR-0010 (`privacy.md`), ADR-0011 (fields of an item),
  ADR-0013 (`remember`, `promote`), ADR-0015 (how the owner confirms),
  ADR-0016 (versions of an item)
