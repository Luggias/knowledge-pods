---
summary: The item vocabulary keeps its placeholder namespace until a stable IRI is chosen before hand-in; an item that others may read carries no provenance link (prov:wasDerivedFrom), so a reader learns nothing about the owner's sources; amends ADR-0011.
read_when:
  - Writing the vocabulary specification (1.1) or the JSON-LD context.
  - Writing an item into a topic with readers, or giving a topic its first readers.
  - Publishing anything that uses the vocabulary.
---

# 0030. Namespace of the vocabulary and provenance of shared items

- Status: proposed
- Date: 2026-11-21
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #68

## Context and problem statement

ADR-0011 left two points open. The vocabulary of memory items uses a
placeholder namespace (`https://knowledge-pods.example/vocab#`) that
has to be replaced by a stable IRI before anything is published. And
every item names its source in `prov:wasDerivedFrom`: the address of a
conversation, a document or another item. A reader of a shared item
cannot open that source, but sees that it exists, where it lies and
which item it came from. Specification 1.1 needs both points settled.

## Decision drivers

- Stable IRIs for anything published (Linked Data practice)
- What a reader learns about the owner's other items and
  conversations (contextual integrity)
- Effort before specification 1.1 and M3 (2026-11-27)
- No live users and no data to migrate before hand-in

## Considered options

Namespace:

1. A `w3id.org` permanent identifier
2. A path on a domain or Pod the project controls
3. Keep the placeholder through the prototype, choose before hand-in

Provenance seen by readers:

A. Keep the link: it is an address, not content
B. Drop the link when an item is readable by others
C. Keep metadata readers must not see in a second resource next to
   the item

## Decision outcome

Chosen options: "Option 3" for the namespace, because nothing is
published before hand-in and the prototype's data is test data that
can be thrown away; and "Option B" for provenance, because it costs one
rule in the write path and keeps the owner's sources out of a reader's
view.

Namespace:

- The vocabulary keeps the placeholder namespace of ADR-0011 through
  the prototype. Specification 1.1 names it in one place, the JSON-LD
  context, so that replacing it is one change.
- A stable namespace is chosen and put in place before hand-in, or
  before anything is published, whichever comes first (Later steps).

Provenance:

- An item that others may read carries no `prov:wasDerivedFrom`. An
  item is readable by others when it lies in a topic that is on the
  list of shared topics (ADR-0014).
- The memory server leaves the field out when it writes an item into
  a topic on that list, and when an item is moved into such a topic
  (`promote`, a release in the owner tool).
- Before a topic gets its first readers, the owner tool removes the
  field from every item in the topic, earlier versions included, as
  part of the review of ADR-0014, before the ACL is written. Only the
  field changes; `content` stays as written (ADR-0016).
- An item in a topic without readers, or in `/memory/private/`, keeps
  the field.
- The copy of an item in a Project Pod (stage 2 of ADR-0001) is
  readable by the team and names no source either.

Replaced rules of ADR-0011 (amended):

> `prov:wasDerivedFrom` | IRI | The source: the address of a
> conversation or a document, or the identifier of another item

now holds only for items that no one else may read.

Replaced rule of ADR-0013 (amended):

> `promote` with a target in the Project Pod copies the item. The copy
> names the promoting agent as its author and the original item as
> its source

now: the copy names the promoting agent as its author and no source.

### Consequences

- Good: a reader learns from a shared item who wrote it and when, not
  which conversation or private item it came from.
- Good: specification 1.1 can be written now; no wait for an outside
  service.
- Good: the namespace stands in one place, so replacing it before
  hand-in is a small change.
- Bad: the owner loses the trace from a shared item back to its
  source. Asking "where did this come from?" has no answer for shared
  items.
- Bad: the review before the first readers writes every item of the
  topic once more, which takes one request per item.
- Bad: a link from one shared item to another (`supersedes`) still
  tells a reader that an earlier version existed; this ADR does not
  remove it.
- Bad: the vocabulary is not stable during the prototype; anyone who
  copies an item before hand-in holds a placeholder IRI.

### Limits

- `prov:wasAttributedTo` and `prov:generatedAtTime` stay on shared
  items: a reader still sees which agent wrote an item and when. Both
  are needed to judge an item.
- An item that a reader already read before this rule applied keeps
  its link in the reader's copy, context or memory (ADR-0017).

### Later steps

- Choose the stable namespace, preferably a `w3id.org` identifier
  (Option 1), and replace the placeholder in the JSON-LD context.
  Condition: before hand-in, or before anything is published. The
  request to `w3id.org` is a pull request to its repository and can
  take days, so it is filed at least a week before hand-in.
- Keep the provenance of shared items in a second resource that only
  the owner can read (Option C). Condition: the owner needs to trace
  shared items back to their source, for example in the evaluation.

## Pros and cons of the options

### Option 1: A `w3id.org` identifier

- Good: a permanent identifier that outlives the project and any
  domain; the usual choice for research vocabularies.
- Bad: needs a pull request to the `w3id.org` repository and its
  maintainers' merge, which takes days; the target the identifier
  redirects to has to exist.

### Option 2: A path on a domain or Pod of the project

- Good: under our control, available at once.
- Bad: stable only as long as we keep the domain or Pod; after the
  project ends the IRIs break, which is what Option 1 avoids.

### Option 3: Placeholder through the prototype

- Good: no effort now; nothing is published before hand-in.
- Bad: one more step before hand-in; items written before it carry
  the placeholder.

### Option A: Keep the link

- Good: no code; the owner keeps the trace of every item.
- Bad: a reader sees that a conversation or private item exists, its
  address, and which shared item came from it. This is metadata about
  the owner flowing to a recipient who has no part in that context.

### Option B: Drop the link from items others may read

- Good: one rule in the write path and one step in the review; the
  reader sees nothing of the owner's sources.
- Bad: the owner loses the trace for shared items; every item of a
  topic is written once more when the topic gets its first readers.

### Option C: A second resource for metadata readers must not see

- Good: the owner keeps the full provenance, readers see none of it.
- Bad: two resources per item and two ACLs to keep in line; reading
  an item fully needs two requests (ADR-0017); a move has to move
  both.

## Links

- Issue #68; related #6 (closed)
- Amends ADR-0011 (provenance field) and ADR-0013 (copy into a
  Project Pod)
- ADR-0001 (Project Pod), ADR-0014 (list of shared topics, review
  before first readers), ADR-0016 (content never changes), ADR-0017
  (what a reader keeps)
- PROV-O: https://www.w3.org/TR/prov-o/
- w3id.org: https://w3id.org/
