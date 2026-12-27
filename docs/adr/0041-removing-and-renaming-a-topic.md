---
summary: The owner tool removes only an empty topic; renaming a topic, recorded as pending and completed forward, moves its items into a new container with the same readers, rewrites their topic key and removes the old one (amending ADR-0016 and ADR-0037); archiving a topic that is not empty (no longer shared or written, readable by the owner's agents only on request, restorable with its former readers proposed again) is a later step.
read_when:
  - Building or changing the owner tool commands that remove, rename or archive a topic.
  - Changing the topic list, a topic container or its ACL.
---

# 0041. Removing and renaming a topic

- Status: accepted, amended by ADR-0084
- Date: 2026-11-23
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #69

## Context and problem statement

The owner adds and removes topics in the owner tool (ADR-0002,
ADR-0009); ADR-0024 fixes the order in which the topic list,
`always_ask` and the container change. It leaves open what happens to
the items of a topic that is removed or renamed. A Solid server does
not delete a container that still holds resources, and has no way to
rename one.

## Decision drivers

- Nothing is lost by mistake
- A removal is the critical direction (ADR-0003); nothing becomes
  readable without the owner (ADR-0014)
- Effort in the owner tool before M3

## Considered options

1. Removing needs an empty topic; renaming moves the items
2. On removal the items move to `memory/private/`; renaming moves them
3. On removal the items are deleted for good with the topic
   (ADR-0016)
4. Archiving: the topic stays with its items, is no longer shared or
   written, and can be restored

For the `topic` key of a renamed item:

a. The copy rewrites `topic` to the new name
b. The container decides an item's topic, and the key is corrected
   when the item is read

For a rename that stopped half-way:

i. Recorded as pending in the topic list and completed forward by the
   owner tool
ii. No rename command: the owner adds a topic, moves each item and
    removes the old topic
iii. Rolled back as ADR-0016 rolls back a move: the source wins

## Decision outcome

Chosen option: "Option 1", with Option 4 as a later step, because it
cannot destroy anything and removing a topic is rare in the prototype.
For a rename, "Option a" and "Option i", because an item then always
names a topic on the owner's list, and a rename the owner started is
finished rather than undone.

Removing:

- The owner tool removes a topic only when its container holds no
  item, withdrawn items and earlier versions included, since they are
  resources in the container; otherwise it refuses and names how many
  items it holds. The
  owner first moves or deletes them (ADR-0016).
- An empty topic is removed in the order of ADR-0024; the grant
  directories that name it (ADR-0004) are brought in line on the same
  run.

Renaming:

- A rename is recorded as pending in the topic list, old name to new
  name, from its first step to its last (specification 1.2). While it
  is pending, the memory server never chooses the old name for an
  item, and `promote` refuses it as a target; so nothing new arrives
  in the old container or names the old topic.
- It runs in this order, which fills in the step "renames the
  container" of ADR-0024:
  1. Record the rename as pending. If the topic has readers or a
     review not finished, enter the new name with the entry of the old
     one in the list of shared topics (ADR-0014, ADR-0044), so that
     `remember` holds back what it writes into the new container from
     the start.
  2. Create the new container with the same readers in its ACL.
  3. Copy every item into it, with `topic` set to the new name.
  4. Rewrite `topic` on every item in `/memory/private/` that names
     the old topic (waiting or declined), so that a later release
     moves it into the topic under its new name.
  5. Bring the grant directories in line.
  6. Delete the items that were copied, then the old container. The
     Solid server refuses to delete a container that still holds a
     resource, so an item that arrived anyway stops the run here
     rather than being lost; it is copied on the next run.
  7. Remove the old name from `always_ask`, the topic list and the
     list of shared topics, and the pending record with it, last.
  Every write is conditional on the version read (ADR-0009).
- Each item keeps its identifier (ADR-0016) and its content. The copy
  changes one key only, `topic`, since an item names the topic it
  belongs to (ADR-0011) and must name one on the owner's list. Its
  address needs no change, since an item does not name its own
  address (ADR-0037); if ADR-0037 is ever reversed (its Later steps),
  the copy writes the new address into `@id` as well. The rewrite in
  `/memory/private/` is not a new version in the sense of ADR-0016:
  `content` stays the same, and the item keeps its identifier and
  file.
- `tags` and the text of `privacy.md` are not rewritten by the rename
  itself. When it is complete, the owner tool names the tags and lines
  that still hold the old word and offers to replace them; it writes
  them only after the owner's yes, since a word in `privacy.md` may
  mean something else there (Lukas, 2026-11-25, from Amelia's review;
  weighed against replacing without asking and saying nothing). A tag
  is replaced in place, like `topic`, not as a new version in the
  sense of ADR-0016: `content` stays the same.
- The readers stay the same, so a rename passes no review of
  ADR-0014.
- A pending rename that stopped half-way is completed forward on the
  next run of the owner tool (ADR-0009), from the step it reached.
  Only the owner tool resolves the two copies of an item it left: it
  keeps the copy in the new container and deletes the other, and the
  memory server leaves both alone while the rename is pending. Until
  it is complete a reader can see an item at both addresses; `recall`
  returns an identifier only once, the copy under the new name
  (specification 1.4).

Amendments:

- ADR-0016 (accepted), the rule for two copies with the same
  identifier: it does not apply to the copies of a pending rename,
  which the owner tool completes forward as above. Every other move
  keeps the rule.
- ADR-0037 (accepted), "a move writes the same item at the target;
  nothing in it is rewritten for the move": now nothing in it is
  rewritten for its address. A move into another topic (`promote`,
  the owner tool's `kp item move`) sets `topic` to the target and
  leaves out `releasedAt` and `confirmation`, since a release covers
  one topic (ADR-0014); the checks of the target set the state again
  (amended by ADR-0084: it can change `supersedes` as well).
  A rename is not a move into another topic: the topic and its readers
  stay the same, so the copy rewrites `topic` only and keeps
  `releasedAt` and `confirmation`. The Good consequence that the two
  copies of a stopped move are byte for byte the same holds only for a
  move within one topic, such as a release from `/memory/private/`.

Lukas decided on 2026-11-24 that the copy rewrites the key (Option a
below) and that a rename is recorded as pending and completed forward
(Option i below).

### Consequences

- Good: nothing can be lost by removing a topic.
- Good: a rename keeps every identifier, so links between items
  survive (ADR-0016).
- Bad: removing a topic with many items is tedious: every item is
  moved or deleted first.
- Bad: a rename writes every item of the topic and every waiting or
  declined item that names it; with many items it takes a while, and
  until it is complete some items in `/memory/private/` may still name
  the old topic.
- Bad: one more state in the topic list, a pending rename, which the
  memory server, `promote` and the owner tool have to respect; and two
  accepted ADRs (0016, 0037) are amended.
- Bad: while a rename is pending, the old name cannot take new items;
  a `remember` that would have chosen it holds the item back without a
  topic.
- Bad: during a rename that stopped half-way, readers see the items of
  the topic twice, at the old and the new address, with the same
  identifiers.

### Later steps

- Archiving a topic that is not empty. Condition: after the core
  prototype, or once the owners in the evaluation ask for it. As
  described now:
  - The topic stays where it is, with its items. The reader blocks of
    its ACL are removed (a removal, ADR-0003), and the owner's agents
    keep read access only.
  - The topic list marks it as archived. The memory server never
    chooses it for a new item and `promote` refuses it as a target; the
    owner tool lists it apart.
  - The owner's agents read it only when `recall` names it in `topics`
    (ADR-0017); a `recall` without `topics` leaves it out.
  - Restoring removes the mark and gives the agents write access
    again. The topic comes back without readers. The owner tool keeps
    the former readers, visible to the owner only, and proposes them
    one by one; each needs the owner's yes, and the first reader
    passes the review of ADR-0014.

## Pros and cons of the options

### Option 1: only an empty topic

- Good: cannot destroy anything; the simplest to build and test.
- Bad: tedious with many items.

### Option 2: items move to `memory/private/`

- Good: one step; nothing is lost; the items are no longer readable at
  once.
- Bad: the items name a topic that no longer exists (#79), and
  `memory/private/` fills up.
- Bad: a move of many items can stop half-way.

### Option 3: items deleted for good

- Good: clean; one step.
- Bad: cannot be undone; a mistyped command costs the memory.

### Option 4: archiving

- Good: nothing is lost; the topic is out of the way and comes back
  when wanted.
- Bad: one more state of a topic, which the memory server, the owner
  tool and `recall` have to respect; about half a day of work.
- Bad: the former readers have to be kept somewhere only the owner
  reads.

### Option a: the copy rewrites `topic`

- Good: an item always names a topic on the owner's list; one source
  of truth.
- Bad: every copy, and every waiting or declined item of the topic, is
  written; the copies of a stopped rename differ in one key.

### Option b: the container decides

- Good: no extra writes; the copies stay byte for byte the same; no
  write in `/memory/private/`.
- Bad: a second source of truth and a check on every read; items in
  `/memory/private/` have no topic container to decide it.

### Option i: pending and forward

- Good: a stopped rename is finished, as the owner asked; nothing new
  arrives under the old name while it runs.
- Bad: one more state in the topic list; amends ADR-0016 for these
  copies.

### Option ii: no rename command

- Good: no new mechanism; only operations that exist already.
- Bad: tedious for the owner; reverses the rename the students
  confirmed on 2026-11-24.

### Option iii: rolled back

- Good: ADR-0016 holds unchanged; nothing new to record.
- Bad: a rename may never finish; a `remember` into the old container
  during the copy can still lose an item unless only copied items are
  deleted.

## Links

- Amended by ADR-0084 (a move into another topic can change `supersedes`)
- ADR-0002 (topic containers; this settles its open point on removed
  and renamed topics), ADR-0003 (removal as the critical direction),
  ADR-0004 (grant directories), ADR-0009 (owner tool, runs),
  ADR-0014 (review before the first reader), ADR-0016 (moves, delete
  for good), ADR-0017 (`topics` of `recall`), ADR-0024 (order of
  rename and delete), ADR-0011 and ADR-0037 (`@id` of a copied item;
  ADR-0037 amended), ADR-0016 (amended for the copies of a pending
  rename)
- Issue #69; specification 1.5 (PR #101)
