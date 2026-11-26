---
summary: Memory is organised by topic, one container per topic; a memory item has exactly one topic and a topic has exactly one set of readers; the list of topics belongs to the owner; what must not follow the rule of its topic goes to /memory/private/.
read_when:
  - Deciding in which container a memory item is stored.
  - Adding, removing or renaming a topic, or changing how a topic is chosen.
  - Proposing per-item exceptions, aggregated views or levels of detail.
---

# 0002. One container per topic

- Status: accepted, amended by ADR-0035
- Date: 2026-11-15
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #9

## Context and problem statement

Access in Solid is granted per resource or per container, never for a
part of a resource: the Solid server decides whether a WebID may read a
URL and does not look inside the file. Facts that are shared differently
must therefore be in different resources, and a resource is in exactly
one container. An ACL per memory item allows arbitrary sharing but needs
one ACL per item and scatters the rules. An ACL per container keeps
rules in one place; the question is what a container stands for: a
social context (family, team) or a topic (health, food, a project).

## Decision drivers

- Sharing rules are naturally stated per topic ("health is shared with
  family"), following contextual integrity
- Each fact stored exactly once; a rule change edits one ACL, not copies
- A model simple enough to explain and to build in the prototype

## Considered options

1. One container per topic; readers per topic
2. One container per social context; an item is copied into every
   context it is shared with
3. One resource per item with its own ACL
4. Option 1 plus per-item overrides inside a topic

## Decision outcome

Chosen option: "Option 1", because it keeps one rule per topic and
stores each fact once.

Layout:

- `/memory/<topic>/` per topic, for example `/memory/health/`,
  `/memory/food/`, `/memory/project-x/`.
- `/memory/private/` for items that nobody else is to read.
- (Amended by ADR-0035: both paths are relative to the app folder
  `/knowledge-pods/`.)
- Topics are containers inside one Pod, not one Pod per topic.

Rules:

- A memory item has exactly one topic and lies in the container of
  that topic.
- A topic has exactly one set of readers: everyone who may read the
  container may read every item in it (ADR-0003).
- There are no exceptions inside a topic. An item that must not follow
  the rule of its topic goes to `/memory/private/`; therapy notes, for
  example, do not go to `/memory/health/`.
- An item meant for only some of a topic's readers belongs in another
  topic or in `/memory/private/`.

The list of topics:

- The list belongs to the owner. It starts from a default list when the
  Pod is set up. The owner adds and removes topics in the owner tool
  (ADR-0009).
- The memory server chooses a topic only from this list (ADR-0013). It
  may propose a new topic to the owner and never creates one.
- When no topic fits, the classification counts as uncertain and the
  item is held back (ADR-0014).
- When a fact fits several topics, the memory server chooses one. The
  others are recorded as tags of the item (ADR-0011). A close call
  between two topics counts as an uncertain classification.

Policy is applied when an item is written, not when it is read:

- A reader's memory server reads the owner's Pod directly. At that
  moment only the access check of the owner's Solid server runs on the
  owner's side; any further check would run in the reader's software,
  which the owner does not control.
- What a reader may see must therefore already exist as a resource of
  its own in a container the reader may read.

### Consequences

- Good: one dimension, the topic, explains every grant; easy to show
  in the report and to reason about.
- Good: a rule change edits one ACL; there are no copies to keep in
  line.
- Bad: all items of a topic share the same readers.
- Bad: an item that fits two topics is found by the readers of one.
- Bad: a new subject for which no topic exists waits in
  `/memory/private/` until the owner creates a topic.
- Bad: reading a topic costs one request for the listing and one per
  item, because a listing returns addresses and not content (ADR-0017).

### Limits

Two cases need more than one set of readers per topic and are out of
scope for the prototype:

- Aggregated data: a summary such as "trains three times a week" may be
  shared more widely than the entries it was derived from.
- Levels of detail: "doctor's appointment" for some readers, "therapy
  appointment" for others.

Both are solved by a derived item, not by a view on an existing one:
the coarser statement, for example "not available on Friday", is
written by the owner's memory server as an item of its own into a
topic with wider readers and names its source in
`prov:wasDerivedFrom` (ADR-0011). When such items are produced
is not decided (#34).

### Later steps

- Per-item overrides (Option 4) can be added without changing the
  layout. Two things follow from WAC then: a listing shows the names of
  all items to everyone who may read the container, also of items they
  may not open, and an item's own ACL replaces the ACL of the topic
  instead of adding to it (ADR-0003).

### Open points

- The default list of topics. The categories of Mem0 are the working
  list until research on which kinds of personal data people share
  with which groups gives a better one (settled: ADR-0025).
- What happens to the items of a topic that the owner removes or
  renames (#69; settled: ADR-0041).

## Pros and cons of the options

### Option 1: Per topic

- Good: each fact once; one rule per topic.
- Bad: no exceptions per item except `/memory/private/`.

### Option 2: Per social context

- Good: a reader's container is exactly what they may see.
- Bad: items shared with several contexts are copied; copies drift; a
  rule change moves or deletes items.

### Option 3: Per item

- Good: any sharing pattern is possible.
- Bad: one ACL per item to write and to keep in line; rules scattered
  over hundreds of ACLs; hard to audit. The requests for items are the
  same as in Option 1.

### Option 4: Per topic with per-item overrides

- Good: handles aggregated data and levels of detail.
- Bad: two mechanisms to explain and to test; not needed for the first
  use case.

Who decides the list of topics was considered in three forms: the
owner's list with a default to start from (chosen); the memory server
creates a topic when none fits (a model would decide the structure
that the grants hang on); one fixed list for everyone (a topic for a
project cannot be expressed).

What holds for a fact that fits several topics was considered in three
forms: one topic, the others as tags (chosen; the readers of the
second topic do not see the item unless a derived item is written for
them); the stricter of the fitting topics (needs a ranking of topics
that someone has to maintain); a copy in every fitting topic (a
resource is in exactly one container, so a second placement is a copy,
against "each fact once", and copies drift).

## Links

- Issue #9; related #29 (default list of topics), #34 (sharing beyond
  topics), #25 (owner tool)
- ADR-0001 (one Pod per user), ADR-0003 (who reads a topic), ADR-0011
  (item format, tags), ADR-0013 (choosing the topic), ADR-0014 (when an
  item is held back)
- Supervisor reply 2026-11-05: keep it simple for now, aggregated data
  and levels of detail as special cases later; base the categories on
  privacy perception research where possible
- Nissenbaum, Contextual Integrity: privacy as appropriate flow of
  information per context
