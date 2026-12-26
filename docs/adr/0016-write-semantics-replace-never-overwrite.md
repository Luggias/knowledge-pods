---
summary: An item is never overwritten; a changed fact is a new item that names the one it replaces, and which item is valid follows from these links; remember checks similar items first and may add, replace or do nothing, never withdraw or delete; an owner can withdraw an item and, in the owner tool only, delete it for good; links name an identifier that survives a move, and a move writes first and deletes afterwards.
read_when:
  - Changing, replacing, withdrawing, deleting or moving a memory item.
  - Building the check before a write, or deciding which of several items is valid.
  - Following or writing links between items, or cleaning up after an interrupted write.
---

# 0016. Write semantics: replace, never overwrite

- Status: accepted, amended by ADR-0029, ADR-0041, ADR-0052, ADR-0070,
  ADR-0081 and ADR-0084
- Date: 2026-11-15
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #10

## Context and problem statement

ADR-0013 says how an item is created. This ADR says what may happen to
it afterwards. If every `remember` creates a new item, the same fact
accumulates and an outdated fact stays next to the current one. Mem0
decides per fact between add, update, delete and no change by
comparing it with similar memories. In our setting that decision is an
estimate made by a model that may have text of other owners in its
context (ADR-0012).

The Project Pod is append-only (ADR-0001): an item there cannot be
edited or removed by its author. Moving an item changes its address,
and a move that stops half-way can leave an item in two places or in
none.

## Decision drivers

- What a model decides must be reversible
- One rule for the user's own Pod and for the Project Pod
- A fact that should never have been stored can be removed for good
- No write that leaves memory wrong when it stops half-way
- Changes are traceable: what replaced what, when and by whom
- An agent never changes memory of another owner

## Considered options

How a stored fact changes:

1. Overwrite the item in place
2. Replace it: a new item that names the old one
3. Overwrite in the own Pod, replace in the Project Pod

How an item is removed:

1. Withdraw only
2. Withdraw as the normal case, delete for good in the owner tool only
3. As 2, and delete for good through a tool that asks the user

What the check before a write may decide:

1. Add, replace, or do nothing
2. Also withdraw an item without a replacement
3. Also delete an item for good

What holds for a new version of an item that readers can see:

1. It passes the same check as any new item; the old one holds until
   the new one is released
2. It inherits the release of the old one
3. The old one is withdrawn at once, the new one waits

How links between items survive a move:

1. Links name an identifier that does not change
2. Links are rewritten when an item moves
3. Broken links are accepted

## Decision outcome

Chosen: replace; withdraw as the normal case and delete for good in
the owner tool only; the check may add, replace or do nothing; a new
version passes the normal check while the old one holds; links name
an identifier. In each case this is the first option that keeps a
decision of a model reversible.

Replacing:

- The content of an item is never changed after it was written. A
  fact that changes becomes a new item with a link `supersedes` to
  the item it replaces (ADR-0011). The new item has its own
  provenance.
- Which item is valid follows from the links and is not stored a
  second time. An item is replaced when a valid item that the reader
  can read names it in `supersedes`. An item is valid when it is
  neither replaced nor withdrawn. (Amended by ADR-0052: an item that
  is not procedural never replaces a procedural one.)
- The rule is the same in the user's own Pod and in the Project Pod,
  where an old item cannot be marked at all.
- The rule holds per reader. A reader who can read the old version and
  not the new one still sees the old one as valid.
- Only the owner's own items are replaced (amended by ADR-0081: in a
  Project Pod, only the author's own items, the author being a person).
  A `supersedes` link to an
  item of another owner has no effect, and the memory server writes
  none in the user's own Pod.
- `recall` returns valid items (ADR-0017). Earlier versions are shown
  in the owner tool.

The check before a write:

- For every fact, after classifying it (ADR-0013), `remember` looks
  for valid items in the same topic container of the caller's own Pod
  that say something similar (ADR-0017) and lets an LLM decide,
  through the endpoint that also classifies:
  - add: nothing similar exists; the item is written as new;
  - replace: an existing item says the same thing differently or is
    out of date; the new item is written with `supersedes`;
    (amended by ADR-0029: never for an episodic item, for which the
    check chooses only between add and nothing)
  - nothing: the fact is stored already; no item is written, and the
    existing one is reported.
- The check never withdraws an item without a replacement and never
  deletes one. "I no longer have a dog" becomes a new item that
  replaces the old one.
- Every outcome can be undone: withdrawing or deleting a wrong new
  version makes the version before it valid again.

A new version of an item that readers can see:

- The new version is an item like any other. It passes the rules of
  ADR-0014 and does not inherit the release of the item it replaces.
  (Amended by ADR-0070: this holds for a version that `remember`
  writes; one the owner writes in the owner tool, in a topic with
  readers, is released at once after the owner said yes to the named
  readers.)
- Until it is released it lies in `/memory/private/`, and readers see
  the old version as valid. If the owner declines the new version, the
  old one stays visible; the owner tool shows that a declined version
  exists and offers to withdraw the old one.

Withdrawing and deleting:

- Withdrawing marks an item as no longer valid (`invalidatedAt`) and
  leaves it where it is. It changes no content. The owner does it in
  the owner tool. (Amended by ADR-0081: in a Project Pod the author
  withdraws an item by a new item that names it.)
- Deleting for good removes the resource. Only the owner tool does it,
  signed in as the user (ADR-0009).
- Deleting an item in the middle of a chain of versions would make the
  version before it valid again. The owner tool therefore shows the
  chain; by default it deletes the earlier versions as well, and
  otherwise it withdraws them. (Amended by ADR-0081: in a Project Pod
  it always deletes them.) (Amended by ADR-0084: every item it
  replaces, but none that is still valid.)
- The tools stay `remember`, `recall` and `promote` (ADR-0012).

Identifier, links and moves:

- Every item has an identifier that never changes (ADR-0011). A move
  keeps it.
- Links between items name the identifier, not the address. Following
  a link is a search for the identifier in the containers the reader
  can read.
- A move writes the item at the target, reads it back and only then
  deletes it at the source. A stop in between leaves two copies with
  the same identifier, never none. A move cannot be one step: the
  Solid Protocol defines no method to move or copy a resource, and
  Community Solid Server 7.1.9 handles GET, HEAD, POST, PUT, PATCH and
  DELETE and answers every other method with 405 (its operation
  handlers, read in the source of v7.1.9).
- Two copies with the same identifier are resolved on the next run of
  the memory server or the owner tool, in this order (amended by
  ADR-0041: not the copies of a pending rename, which only the owner
  tool completes):
  1. If one of them lies in `/memory/private/`, that one is kept and
     the other is deleted. A confirmation that was interrupted is then
     asked again; nothing is shared that was not confirmed.
  2. Otherwise the copy at the source is kept and the copy at the
     target is deleted: the move counts as not done (decided
     2026-11-16, from Amelia's review of #41). The owner tool reports
     the interrupted move, and the owner can repeat it. Example: an
     item moved from `sport` (friends read it) to `health` (family
     only) stays in `sport`, and the owner is told.
  The source is recognised by the older modification date of the
  resource.

The states of an item. Two things are recorded on an item, independent
of each other (fields in ADR-0011):

| Question | Recorded as | Values |
|---|---|---|
| May the readers of its topic see it? | `confirmation`, `releasedAt` | waiting; declined; released; or none of these, if it never needed a confirmation |
| Is it still valid? | `invalidatedAt`, and `supersedes` on a later item | valid; replaced; withdrawn |

Waiting and declined items lie in `/memory/private/` and keep their
topic. On a procedural item, waiting also means that it is not in
effect yet (ADR-0029). Deleted is not a state: the item is gone.

### Consequences

- Good: a wrong decision of the check can be undone, and what changed
  is visible afterwards.
- Good: one rule for both Pods.
- Good: validity is not written twice, so no second write can fail,
  and it is right for every reader's view.
- Good: a move cannot lose an item, and a stop errs towards private.
- Bad: items accumulate. Every correction adds one, and earlier
  versions stay until the owner deletes them.
- Bad: validity has to be worked out from links whenever items are
  read.
- Bad: following a link is a search, not a request for an address.
- Bad: a second LLM call per fact, and a search before every write. A
  provider that costs money needs the students' approval (ADR-0013).
- Bad: to delete something for good the user has to leave the
  conversation.
- Bad: a declined new version leaves an outdated one visible until
  the owner acts.
- Bad: the rule for two copies asks the owner again after a
  confirmation that was interrupted, and an interrupted move between
  two topics has to be repeated by the owner. Until the next run both
  copies are readable by the readers of their topics.
- Keeping the copy with fewer readers was considered and rejected: the
  memory server cannot read ACLs and does not know which topic that
  is, there is no answer when both have the same number of readers,
  and fewer readers are other people, not the more fitting ones.
  Leaving both copies until the owner decides was rejected too: it
  keeps two sets of readers that nobody confirmed.

### Limits

- An earlier version stays readable for everyone who can read its
  container. Replaced is not gone; removing something that should
  never have been shared needs the owner tool.
- Neither withdrawing nor deleting reaches what a reader already
  fetched.
- The check is an estimate. It can replace a correct item by a wrong
  one. That is reversible and visible in the owner tool, but it is not
  noticed by itself.
- The check compares inside one topic container. The same fact in two
  topics is not found.

### Open points

- For the Project Pod: who may replace whose item; what holds when
  two valid items contradict each other; how an author takes back an
  item that cannot be removed; whether the administrators of a Project
  Pod can set these rules (#10, #36).
- Whether the user can have an item withdrawn from the conversation,
  with a confirmation (#10).

### Not verified

- That the modification date tells the source from the target on the
  chosen server: the target copy is written later, so its date should
  be newer (#70).

## Pros and cons of the options

### Change, Option 1: overwrite in place

- Good: simplest; the address stays; readers see the new content at
  once.
- Bad: no history; a wrong decision of the check is final; impossible
  in the Project Pod.

### Change, Option 2: replace

- Good: reversible, traceable, one rule for both Pods.
- Bad: more items; validity has to be worked out.

### Change, Option 3: overwrite here, replace there

- Good: least overhead in the own Pod.
- Bad: two rules to build, to test and to explain.

### Removal, Option 1: withdraw only

- Good: nothing is ever lost.
- Bad: a mistake stays in the Pod for good.

### Removal, Option 2: withdraw, delete in the owner tool only

- Good: the step that cannot be undone belongs to the owner's own
  identity.
- Bad: not available in the conversation.

### Removal, Option 3: also delete through a tool

- Good: convenient.
- Bad: a fourth tool; an answer to its question that a harness gives
  by itself (ADR-0015) would delete for good.

### Check, Option 1: add, replace, nothing

- Good: every outcome can be undone.
- Bad: a fact never disappears without a successor.

### Check, Option 2: also withdraw

- Good: closer to Mem0's operations.
- Bad: facts can drop out of `recall` unnoticed.

### Check, Option 3: also delete

- Good: as in Mem0.
- Bad: an estimate, possibly steered by text of other owners, removes
  memory for good.

### New version, Option 1: normal check, old one holds

- Good: no special rule; readers never see a gap or something
  unchecked.
- Bad: an outdated version stays visible while the new one waits.

### New version, Option 2: inherits the release

- Good: no question on a change.
- Bad: a change that makes an item more sensitive goes out unasked.

### New version, Option 3: old one withdrawn at once

- Good: nothing outdated is visible.
- Bad: readers lose the fact until the owner answers.

### Links, Option 1: identifier

- Good: a move breaks nothing; no further writes.
- Bad: a link is resolved by a search.

### Links, Option 2: rewrite on move

- Good: links stay addresses.
- Bad: several writes per move that can stop half-way themselves.

### Links, Option 3: accept broken links

- Good: nothing to build.
- Bad: a chain of versions breaks with every move.

## Links

- Amended by ADR-0029 (episodic items are never replaced)
- Amended by ADR-0041 (the copies of a pending rename)
- Amended by ADR-0081 (write rules in the Project Pod)
- Amended by ADR-0084 (what deleting an item takes along)
- Issue #10; related #24 (use of Mem0), #36 (lifecycle of the Project
  Pod), #25 (owner tool)
- ADR-0001 (append-only Project Pod), ADR-0009 (owner tool), ADR-0011
  (fields of an item), ADR-0012 (tools, text of other owners),
  ADR-0013 (`remember`, `promote`), ADR-0014 (confirmation and
  release), ADR-0017 (search before a write)
- Mem0, operations per extracted fact: Chhikara et al. 2025,
  arXiv:2504.19413
