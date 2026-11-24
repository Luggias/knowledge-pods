---
summary: The list of shared topics names, per topic, the groups that read it by their names and the number of individual people who read it, so that the confirmation question can tell the owner who will read an item; the owner's agents learn group names, never members or contacts; amends ADR-0014 and ADR-0029.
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
   owner tool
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
  says. (Counting every individual grant, group members included, was
  weighed and not taken: the same person could then show as "Team"
  and as "1 person".)
- Every group has a name: the owner tool requires one when a group is
  created. Names are unique among the owner's groups: the owner tool
  refuses a new name, or a rename, that equals an existing one after
  Unicode normalisation (NFC), case folding and trimming spaces, and
  it refuses an empty name. Every name in the question thus means one
  group. (Letting names repeat was weighed and not taken: the question
  would show "Team, Team", and RDF would merge the two equal
  literals.) How names are quoted and separated in the question
  belongs to specifications 1.4 and 1.5.
- The owner tool writes these entries with every change of readers,
  of a group's name and of a group's members, and compares them on
  every run with the ACLs, the group documents and the address book
  (ADR-0009). It writes them so that a stopped run names too many
  readers, never too few, in the spirit of ADR-0014's order for the
  list itself: a reader enters the entry (or the count goes up) before
  the ACL that grants it is written, and leaves it (or the count goes
  down) only after the ACL without it was read back.
- The confirmation question shows them for each item, for example
  "work: Team, Design and 1 person". A topic on the list with no
  reader yet, as during the review before the first reader, shows
  "shared, no readers yet".
- The entries are only shown. Whether an item is held back still
  depends only on whether its topic is on the list (ADR-0014), never
  on the entries. If they cannot be read, are invalid or are missing
  for a topic, the question says "shared, readers not known" and the
  item is held back as before.

Replaced rule of ADR-0014 (amended):

> The list names topics, not readers.

now: the list names topics and, per topic, the names of the groups
that read it and the number of individual people who read it; it names
no member and no contact. Every other rule of ADR-0014 stays as
decided.

Replaced rule of ADR-0029 (amended):

> and the question names the readers.

now: the question names the reading groups by name and counts the
individual people who read; it names no individual reader. Every
other rule of ADR-0029 stays as decided.

Both amendment notes are added to ADR-0014 and ADR-0029 when this ADR
is accepted.

### Consequences

- Good: the owner sees who reads before releasing an item, without
  opening the owner tool.
- Good: the clash between ADR-0014 and ADR-0029 is gone.
- Good: members and contacts stay owner-only; the address book is
  never copied.
- Bad: the owner's agents learn the names of the owner's groups and
  which topics each group reads, and so does whatever sees what they
  see: the client that shows the question, and the model and its
  provider if the client puts the question into the model's context
  (ADR-0015), and any process of the user that holds an agent's
  credentials (ADR-0023). A group named after a person or a diagnosis
  ("Dr. Keller", "therapy") tells them more than "Team" does; the
  owner tool says so when a group is created.
- Bad: "1 person" does not say who. An owner who shares with single
  people sees less than with groups.
- Bad: one more thing to keep in line on every run; a stale entry
  shows wrong readers until the next run.

### Limits

- The question shows readers as the list states them at the time of
  the question; a reader added afterwards was not part of the decision.
  That later readers are not asked about again is ADR-0014's own rule.
- Every agent of the owner that reads `settings/` reads the list of
  shared topics. Once role agents exist (after the prototype), an agent
  of one role, for example "work", learns that a group such as
  "Family" or "therapy" exists and which topics it reads. The names
  stay the owner's choice; the owner tool's hint when a group is
  created applies here too.
- The contact agent of ADR-0018 (after the prototype) reads
  `privacy.md` and should not read the list, since its model reads
  other people's text; it gets `privacy.md` alone, not all of
  `settings/`. Derived, to confirm when ADR-0018 is specified.
- A group without members is named as long as it reads the topic,
  although nobody reads through it now. That is right rather than
  redundant: an item released into the topic becomes readable to
  anyone later added to the group, without a further question
  (ADR-0014).
- Whether a client puts the question into the model's context, and so
  sends group names to the model's provider, depends on the client
  (ADR-0015, Limits; #26).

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

- Amends ADR-0014 (the list of shared topics) and ADR-0029 (the
  question names the readers)
- ADR-0003 (group documents owner-only), ADR-0004 (readers do not see
  groups), ADR-0005 (rights of agents), ADR-0009 (owner tool writes
  derived documents), ADR-0015 (how the owner confirms), ADR-0024
  (`privacy.md` and the address book), ADR-0029 (the question names the
  readers), ADR-0031 (the person's credentials)
- ADR-0018 (the contact agent), ADR-0023 (credentials files)
- Specifications 1.2 (PR #84), 1.4 (PR #100), 1.5 (PR #101; the
  required, unique group name is still to be added there); review of
  PR #100; Amelia's review of PR #112
- Threat model: a row for the group names the agents learn, added
  when this ADR is accepted
