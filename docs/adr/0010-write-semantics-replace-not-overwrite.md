---
summary: An item is never overwritten; a changed fact is a new item that names the one it replaces, and which item is valid follows from these links; remember checks similar items first and may add, replace or do nothing, never invalidate or delete; an owner can withdraw an item and, in the owner tool only, delete it for good; links name an identifier that survives a move, and a move writes first and deletes afterwards.
read_when:
  - Changing, replacing, withdrawing, deleting or moving a memory item.
  - Building the check before a write, or deciding which of several items recall returns.
  - Following or writing links between items, or cleaning up after an interrupted write.
---

# 0010. Write semantics: replace, never overwrite

- Status: proposed
- Date: 2026-11-15
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #10

## Context and problem statement

ADR-0006 says how an item is created and moved. Nothing says what may
happen to it afterwards. `remember` always creates a new item, so the
same fact accumulates and an outdated fact stays next to the current
one. A design walk-through (#10, 2026-11-11) agreed on a direction:
before writing, retrieve similar items and let an LLM decide between
add, update, delete and no change, as Mem0 does. That decision is an
estimate, and the model that makes it may have text of other owners
in its context (ADR-0005).

The Project Pod is append-only (ADR-0001): an item there cannot be
edited or removed by its author. Moving an item changes its URL, and
links to it break (ADR-0006). A move that stops half-way leaves an
item in two places or in none.

## Decision drivers

- What a model decides must be reversible
- One rule for the user's own Pod and the Project Pod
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

1. Mark it as withdrawn only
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

Chosen (Lukas, 2026-11-15): replace; withdraw as the normal case and
delete for good in the owner tool only; the check may add, replace or
do nothing; a new version passes the normal check while the old one
holds; links name an identifier.

### Replace, never overwrite

- The content of an item is never changed after it was written. A
  fact that changes becomes a new item with a link `supersedes` to
  the item it replaces (ADR-0004). The new item has its own
  provenance: who wrote it, when, and from what.
- Which item is valid follows from the links and is not stored a
  second time: an item is replaced when a valid item that the reader
  can read names it in `supersedes`. An item is valid when it is
  neither replaced nor withdrawn.
- This is the same rule in the user's own Pod and in the Project Pod,
  where an old item cannot be marked at all.
- It is also a rule per reader. A reader who can read the old version
  and not the new one, because the new one waits for confirmation or
  lies in another topic, still sees the old one as valid.
- Only the owner's own items are replaced. A `supersedes` link to an
  item of another owner has no effect; in the user's own Pod the
  memory server does not write one. Who may replace whose item in the
  Project Pod is not decided here.
- `recall` returns valid items. Earlier versions are shown in the
  owner tool, not through a tool call.

### The check before a write

- `remember` classifies the content first (ADR-0006). It then looks
  for valid items in the same topic container of the caller's own Pod
  that say something similar (search is #33) and lets an LLM decide,
  through the endpoint that also classifies:
  - add: nothing similar exists; the item is written as new;
  - replace: an existing item says the same thing differently or is
    out of date; the new item is written with `supersedes`;
  - nothing: the fact is stored already; no item is written, and the
    existing one is returned.
- The check never withdraws an item without a replacement and never
  deletes one. "I no longer have a dog" becomes a new item that
  replaces the old one.
- Every outcome can be undone. Withdrawing or deleting a wrong new
  version makes the version before it valid again, by the rule above.
- `remember` returns what happened: added, replaced (and what),
  unchanged, and whether the item is held back.
- For the prototype the comparison stays inside one topic container.
  The same fact in two topics is not found.

### A new version of an item that readers can see

- The new version is an item like any other. It is classified and
  passes the hold-back rule and, if needed, the confirmation
  (ADR-0003, ADR-0006). It does not inherit the release of the item
  it replaces.
- Until it is released it lies in `/memory/private/`, and readers see
  the old version as valid. If the owner declines the new version,
  the old one stays visible; the owner tool shows that a declined
  version exists and offers to withdraw the old one.

### Withdrawing and deleting

- Withdrawing marks an item as no longer valid (`invalidatedAt`,
  ADR-0004) and leaves it where it is. It is the only place where an
  existing item is written again, and it changes no content. In the
  prototype the owner does it in the owner tool. The memory server
  does not offer it as a tool.
- Deleting for good removes the resource. Only the owner tool does
  it, signed in as the user (ADR-0007). It is the one operation that
  cannot be undone, so it belongs to the identity that also changes
  access.
- Deleting an item in the middle of a chain of versions would make
  the version before it valid again. The owner tool therefore shows
  the chain; by default it deletes the earlier versions as well, and
  otherwise it withdraws them.
- Neither reaches what a reader already fetched (limitation stated in
  the report).
- The tools stay `remember`, `recall` and `promote`. There is no tool
  to change or to forget an item.

### Identifier, links and moves

- Every item has an identifier that never changes: the random
  identifier that is its file name (ADR-0004). A move keeps it.
- Links between items (`supersedes`, and `prov:wasDerivedFrom` where
  it points to an item) name the identifier, not the URL. Following a
  link is a search for the identifier in the containers the reader
  can read.
- A move writes the item at the target, reads it back and only then
  deletes it at the source. A stop in between leaves two copies with
  the same identifier, never none.
- Two copies with the same identifier are resolved on the next run of
  the memory server or the owner tool, by one rule: if one of them
  lies in `/memory/private/`, that one is kept and the other deleted.
  A confirmation that was interrupted is then asked again; nothing is
  shared that was not confirmed.

### States of an item

Two things are recorded on an item, independent of each other
(fields in ADR-0004):

| Question | Recorded as | Values |
|---|---|---|
| May readers of its topic see it? | `confirmation`, `releasedAt` | waiting; declined; released; or none, if it never needed confirmation |
| Is it still valid? | `invalidatedAt`, and `supersedes` on a later item | valid; replaced (follows from links); withdrawn |

- Waiting and declined items lie in `/memory/private/` and keep
  their topic. An item there without `confirmation` is simply
  private. This settles the point ADR-0006 left open.
- Deleted is not a state: the item is gone.
- The review before a topic gets its first readers (ADR-0003) covers
  every item in the container, valid or not: an earlier version
  becomes readable too. The owner tool offers to delete earlier
  versions before a grant.

### Consequences

- Good: a wrong decision of the check can be undone, and what changed
  is visible afterwards.
- Good: one rule for both Pods; nothing new is needed for the Project
  Pod beyond deciding who may replace whose item.
- Good: validity is not written twice, so there is no second write
  that can fail, and it is right for every reader's view.
- Good: a move can no longer lose an item, and a stop errs towards
  private.
- Bad: items accumulate. Every correction adds one, and earlier
  versions stay until the owner deletes them.
- Bad: an earlier version stays readable for everyone who can read
  its container. "Replaced" is not "gone"; removing something that
  should never have been shared needs the owner tool.
- Bad: `recall` has to work out validity from links, which costs
  reading the `supersedes` links of the items in question. How search
  handles that is #33.
- Bad: following a link is a search, not a request for a URL.
- Bad: a second LLM call per `remember`, and a search before every
  write. A provider that costs money needs the students' approval
  (ADR-0006, #5).
- Bad: the check is an estimate. It can replace a correct item by a
  wrong one. Reversible, and visible in the owner tool, but not
  noticed by itself.
- Bad: to delete something for good the user has to leave the
  conversation.
- Bad: a declined new version leaves an outdated one visible until
  the owner acts.
- Bad: the rule for two copies asks again after an interrupted
  confirmation.
- Open, for the Project Pod stage (#36): who may replace whose item;
  what holds when two valid items contradict each other; how an
  author takes back an item that cannot be removed; whether the
  administrators can set these rules (idea in #10).
- Open: whether the memory server extracts single facts from a
  conversation itself (#24); the check assumes one fact per call.
- Open: whether the owner tool or a setting lets `remember` withdraw
  on the user's explicit request, with confirmation. Not in the
  prototype.

## Pros and cons of the options

### Change, Option 1: overwrite in place

- Good: simplest; the URL stays; readers see the new content at once.
- Bad: no history; a wrong decision of the check is final; impossible
  in the Project Pod.

### Change, Option 2: replace

- Good: reversible, traceable, one rule for both Pods.
- Bad: more items; validity has to be worked out.

### Change, Option 3: overwrite here, replace there

- Good: least overhead in the own Pod.
- Bad: two rules to build, test and explain.

### Removal, Option 1: withdraw only

- Good: nothing is ever lost.
- Bad: a mistake stays in the Pod for good.

### Removal, Option 2: withdraw, delete in the owner tool only

- Good: the irreversible step belongs to the owner's own identity.
- Bad: not available in the conversation.

### Removal, Option 3: also delete through a tool

- Good: convenient.
- Bad: a fourth tool; an answer to its question that a harness gives
  by itself (ADR-0006) would delete for good.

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

- Good: links stay URLs.
- Bad: several writes per move that can stop half-way themselves.

### Links, Option 3: accept broken links

- Good: nothing to build.
- Bad: a chain of versions breaks with every move.

## Links

- Issue #10; related #33 (search), #24 (use of Mem0, fact
  extraction), #36 (lifecycle of the Project Pod), #25 (owner tool)
- ADR-0001 (append-only Project Pod), ADR-0003 (hold-back rule,
  review before a grant), ADR-0004 (item format and fields), ADR-0005
  (tools, text of other owners), ADR-0006 (`remember`, `promote`,
  confirmation), ADR-0007 (owner tool, agent rights)
- Mem0, operations per extracted fact: Chhikara et al. 2025,
  arXiv:2504.19413
