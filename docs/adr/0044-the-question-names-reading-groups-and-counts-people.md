---
summary: The list of shared topics names, per topic, the groups that read it by their names and the number of individual people who read it, so that the confirmation question can tell the owner who will read an item; the owner's agents learn group names, never members or contacts (amended by ADR-0055: the WebID and Pod of the contacts the owner reads from); amends ADR-0014 and ADR-0029.
read_when:
  - Writing the confirmation question of remember or promote, or the list of shared topics.
  - Changing what the owner's agents may learn about who reads a topic.
---

# 0044. The question names reading groups and counts people

- Status: accepted, amended by ADR-0055 and ADR-0080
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
- Readers never learn about other readers (ADR-0004); the entries must
  not reach them through what the owner's agents write (see Limits)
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
  WebID and no handle of a contact. (Amended by ADR-0080: a shared
  group is named by its own name and its organisation Pod.)
- A person counts once, however many of their agents read; the owner
  and the owner's own agents are not counted. Only people with an
  individual grant on the topic are counted; a person who also reads
  the topic through a group that the list names is not counted again,
  so that the number never repeats what a group name already says.
  (Counting every individual grant, group members included, was
  weighed and not taken: the same person could then show as "Team"
  and as "1 person".)
- Every group has a name, and names are unique among the owner's
  groups, compared without regard to case or Unicode form (amended by
  ADR-0080: not for shared groups, whose names the owner did not give):
  the owner
  tool requires a name and refuses a duplicate, on creating and on
  renaming a group, so that every name in the question means one
  group. (Letting names repeat was weighed and not taken: the question
  would show "Team, Team", and RDF would merge the two equal
  literals.)
- The confirmation question of the memory server shows the entries
  for each item, for example "work: Team, Design and 1 person"; for a
  topic not on the list it says "no readers on the list of shared
  topics", since the memory server cannot know more. The owner tool,
  which knows the readers, shows them in full when it asks.
- The owner tool writes the entries and keeps them in line on every
  run (ADR-0009). Three invariants hold for every change the owner
  tool makes, and the specifications say how they are kept (#139):
  1. The entries never name fewer readers than actually read, also
     after a stopped run; when in doubt they name more. Two runs that
     change access at the same time are outside this invariant in the
     prototype (Limits). Readers being granted enter the entry at the
     first step of the review before the first reader (ADR-0014),
     together with the topic, not when their ACL is written. A run
     never removes a reader it did not itself just remove from the
     ACLs: comparing may add readers or set "readers not known", and a
     reader leaves the entry only as the last step of that reader's
     removal, after the ACL without them was read back.
  2. The entries appear only in the confirmation question. The memory
     server never puts them into a tool result, an error or a log,
     such as the result of `recall` or `remember`.
  3. A reader the owner tool cannot name or count (a WebID that is no
     known person, a group without a valid name, a duplicate name
     after a hand edit) makes the entry "readers not known".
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

> If the topic has readers, the confirmation is also the release of
> ADR-0014, and the question names the readers.

now: if the topic has readers, the confirmation is also the release
of ADR-0014; the question the memory server asks names the reading
groups by name and counts the individual people who read, and names
no individual reader; the owner tool, when it asks (ADR-0015), names
the readers in full. Every other rule of ADR-0029 stays as decided.

When this ADR is accepted, each replaced rule gets a note pointing
here, and the status lines become "accepted, amended by ADR-0029,
ADR-0044" for ADR-0014 and "accepted, amended by ADR-0044" for
ADR-0029.

### Consequences

- Good: the owner sees who reads before releasing an item, without
  opening the owner tool.
- Good: the clash between ADR-0014 and ADR-0029 is gone.
- Good: members and contacts stay owner-only; the address book is
  never copied. (Amended by ADR-0055: the agents learn the WebID and
  Pod of the contacts the owner reads from.)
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
- Bad: one more thing to keep in line on every run; after a change by
  the owner tool, a stale entry may show more readers than read (never
  fewer, by invariant 1), so the owner is sometimes warned for nothing,
  and an over-count from a removal made by hand stays until the owner
  acts.

### Limits

- The invariants cover changes the owner tool makes. Access changed
  with another Solid client leaves the list and its entries wrong
  until the next run of the owner tool, as ADR-0009 and ADR-0014
  already accept: a topic shared that way is not on the list, and a
  reader added by hand is not counted. The question then says what it
  knows ("no readers on the list of shared topics"), not that nobody
  reads.
- In the prototype the owner changes access from one device at a time
  (Lukas, 2026-11-24). Two runs of the owner tool that change access
  at once, for example a review on one device and `kp share cancel` on
  another, can leave a topic readable while it is off the list of
  shared topics, or a reader missing from its entry, until the next
  run. That run repairs what it finds: it enters a topic whose ACL
  grants a reader, with its readers, runs the last search of the
  review of ADR-0014 for it, and reports it. Items written while the
  topic was off the list may have been readable without a question.
  Weighed and not taken for the prototype: a lock document that every
  run changing access holds, which removes these windows at the cost
  of one more document and of blocking after a crashed run until the
  lock is stale; and leaving the mechanics open (#139).
- The question shows readers as the list states them at the time of
  the question; a reader added afterwards was not part of the decision.
  That later readers are not asked about again is ADR-0014's own rule.
- Every agent of the owner that reads `settings/` reads the list of
  shared topics. Once role agents exist (after the prototype), an agent
  of one role, for example "work", learns that a group such as
  "Family" or "therapy" exists and which topics it reads. The names
  stay the owner's choice; the owner tool's hint when a group is
  created applies here too.
- The contact agent of ADR-0018 (after the prototype) should not read
  the list, since its model reads other people's text. ADR-0018
  (proposed) gives it `privacy.md` only, but ADR-0005 gives every
  agent the list, and ADR-0035 makes `settings/` readable by the
  owner's agents as a whole. Decided by both students on 2026-11-24:
  the contact agent is the exception to ADR-0005: it does not read the
  list of shared topics, and `settings/` is granted per document for
  it (#42; ADR-0018 takes it up when it is next revised).
- A model that sees the question (through a client that puts it into
  the model's context) could write the group names into an item, for
  example through `remember`, and if that item meets no rule of
  ADR-0014 it is stored in a topic others read: readers would then
  learn the owner's groups, which ADR-0004 keeps from them.
  Invariant 2 keeps the entries out of tool results; what a model
  writes on its own is ADR-0014's first Limit again.
- A write into a Project Pod (after the prototype, ADR-0001): its
  readers are not in the owner's list. The question then names the
  Project Pod, not entries of the owner's list.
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
- A lock for runs that change access, so that invariant 1 holds for
  two devices at once. Condition: when the evaluation uses more than
  one owner device, or after the prototype.

## Pros and cons of the options

### Option 1: groups and the handles of individual readers

- Good: the owner sees every reader by name.
- Bad: the handles of the owner's contacts reach the agents, against
  the rule that the address book is the owner's only (ADR-0024).

### Option 2: groups by name, individual readers counted

- Good: who reads, at the level of groups; contacts stay private.
- Bad: group names reach the agents; single readers are only a number.
- Bad: amends ADR-0014 and ADR-0029.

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

- Amended by ADR-0055 (the agents learn the contacts the owner reads from)
- Amended by ADR-0080 (names of shared groups)
- Amends ADR-0014 (the list of shared topics) and ADR-0029 (the
  question names the readers)
- ADR-0003 (group documents owner-only), ADR-0004 (readers do not see
  groups), ADR-0005 (rights of agents), ADR-0009 (owner tool writes
  derived documents), ADR-0015 (how the owner confirms), ADR-0024
  (`privacy.md` and the address book), ADR-0029 (the question names the
  readers), ADR-0031 (the person's credentials)
- ADR-0001 (Project Pod), ADR-0018 (the contact agent, #42), ADR-0023
  (credentials files)
- Specifications 1.2 (PR #84), 1.4 (PR #100), 1.5 (PR #101): how the
  invariants are kept, the exact name comparison and the counting
  cases are still to be specified there (#139); review of PR #100;
  Amelia's review of PR #112
- Threat model: two rows, added when this ADR is accepted: the group
  names and topics the agents learn, and a model that writes group
  names into a shared item, so that readers learn them
