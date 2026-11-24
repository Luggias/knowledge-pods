---
summary: The list of shared topics names, per topic, the groups that read it by their names and the number of individual people who read it, so that the confirmation question can tell the owner who will read an item; the owner's agents learn group names, never members or contacts; amends ADR-0014.
read_when:
  - Writing the confirmation question of remember or promote, or the list of shared topics.
  - Changing what the owner's agents may learn about who reads a topic.
---

# 0044. The question names reading groups and counts people

- Status: proposed
- Date: 2026-11-23
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: none; from the review of PR #100 (specification 1.4, point 1)

## Context and problem statement

When an item would become readable by others, the memory server asks
the owner before it is released (ADR-0014, ADR-0015). ADR-0029 says
that this question names the readers. The memory server cannot know
them: the owner's agents read neither ACLs nor group documents
(ADR-0003, ADR-0005), and the list of shared topics, the one document
about readers that they do read, "names topics, not readers"
(ADR-0014). Two accepted ADRs clash, and specification 1.4 inherited
it. Whether an item may flow to someone depends on who that someone
is (contextual integrity), so a question without readers asks the
owner to decide without the one fact that matters.

## Decision drivers

- The owner decides knowing who will read (ADR-0014, ADR-0029)
- The owner's agents learn as little as possible about the owner's
  social graph: group members and the address book stay owner-only
  (ADR-0003, ADR-0024)
- Readers never learn about other readers (ADR-0004); unaffected here
- No new way for agents to read access data (ADR-0005)
- Little effort; the owner tool already writes the list (ADR-0009)

## Considered options

1. The list names the reading groups and the individual readers by
   their handles
2. The list names the reading groups and only counts the individual
   readers
3. The question says only that the topic is shared and points to the
   owner tool (amends ADR-0029)
4. The question is asked in the owner tool, which knows the readers,
   for example through elicitation in URL mode (ADR-0015, Later steps)
5. The memory server reads the ACLs, signed in as the person

## Decision outcome

Chosen option: "Option 2", because it gives the owner who reads at the
level they share at, groups, while the names of contacts stay in the
owner's address book, as for `privacy.md` (ADR-0024: what the owner
writes is visible to their agents, the address book is not). Checked
against earlier decisions on 2026-11-23: ADR-0014 states its rule
without weighing it, ADR-0004 hides groups from readers, not from the
owner's own agents, and ADR-0024 is the closest precedent.

- For each topic it names, the list of shared topics names the groups
  that read the topic, by the names the owner gave them, and the
  number of individual people who read it. It names no member, no
  WebID and no handle of a contact.
- A person counts once, however many of their agents read. Only people
  with an individual grant on the topic are counted; a person who also
  reads the topic through a group that the list names is not counted
  again, so that the number never repeats what a group name already
  says.
- Group names are unique among the owner's groups, compared without
  regard to case: the owner tool refuses a second group with a name
  that already exists, so that every name in the question means one
  group. Renaming a group stays possible under the same rule.
- The owner tool writes these entries with every change of readers and
  compares them with the ACLs on every run, as it does for the list
  itself (ADR-0009).
- The confirmation question shows them for each item, for example
  "work: Team, Design and 1 person".
- If the entries cannot be read or are missing for a topic, the
  question says "shared, readers not known" and the item is held back
  as before (ADR-0014).

Replaced rule of ADR-0014 (amended):

> The list names topics, not readers.

now: the list names topics and, per topic, the names of the groups
that read it and the number of individual people who read it; it names
no member and no contact. Every other rule of ADR-0014 stays as
decided. ADR-0029's "the question names the readers" now holds as
groups by name and people by number.

### Consequences

- Good: the owner sees who reads before releasing an item, without
  opening the owner tool.
- Good: the clash between ADR-0014 and ADR-0029 is gone.
- Good: members and contacts stay owner-only; the address book is
  never copied.
- Bad: the owner's agents learn the names of the owner's groups. A
  group named after a person or a diagnosis ("Dr. Keller", "therapy")
  tells them more than "Team" does; the owner tool says so when a group
  is created.
- Bad: "1 person" does not say who. An owner who shares with single
  people sees less than with groups.
- Bad: one more thing to keep in line on every run; a stale entry
  shows wrong readers until the next run.

### Limits

- The question shows readers as the list states them at the time of
  the question; a reader added afterwards was not part of the decision.
  That later readers are not asked about again is ADR-0014's own rule.
- Every agent of the owner reads the list of shared topics. Once role
  agents exist (after the prototype), an agent of one role, for
  example "work", learns that a group such as "Family" or "therapy"
  exists and which topics it reads. The names stay the owner's choice;
  the owner tool's hint when a group is created applies here too.
- A group without members is still named as a reader as long as it
  reads the topic, although nobody reads through it. The owner is then
  asked once more than needed; nothing is released to anyone.

### Later steps

- The question in the owner tool (Option 4), where every reader can be
  named in full. Condition: when elicitation in URL mode is built
  (ADR-0015, Later steps).

## Pros and cons of the options

### Option 1: groups and the handles of individual readers

- Good: the owner sees every reader by name.
- Bad: the handles of the owner's contacts reach the agents, against
  the rule that the address book is the owner's only (ADR-0024).

### Option 2: groups by name, individual readers counted

- Good: who reads, at the level of groups; contacts stay private.
- Bad: group names reach the agents; single readers are only a number.

### Option 3: "shared", see the owner tool

- Good: agents learn nothing new.
- Bad: the owner decides without knowing who reads, which is what
  contextual integrity asks to know; amends ADR-0029.

### Option 4: the question in the owner tool

- Good: full names, nothing reaches the agents.
- Bad: needs URL-mode elicitation or a switch to the owner tool in the
  middle of a conversation; not built before the prototype.

### Option 5: the memory server reads the ACLs as the person

- Good: exact.
- Bad: the memory server would hold the person's credentials, against
  ADR-0005, ADR-0009 and ADR-0031. Rejected.

## Links

- Amends ADR-0014 (the list of shared topics)
- ADR-0003 (group documents owner-only), ADR-0004 (readers do not see
  groups), ADR-0005 (rights of agents), ADR-0009 (owner tool writes
  derived documents), ADR-0015 (how the owner confirms), ADR-0024
  (`privacy.md` and the address book), ADR-0029 (the question names the
  readers), ADR-0031 (the person's credentials)
- Specifications 1.2 (PR #84), 1.4 (PR #100), 1.5 (PR #101: the
  owner tool refuses a duplicate group name); review of PR #100;
  Amelia's review of PR #112
