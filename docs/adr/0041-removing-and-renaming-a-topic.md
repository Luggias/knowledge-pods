---
summary: The owner tool removes only an empty topic; renaming a topic moves its items into a new container with the same readers and removes the old one; archiving a topic that is not empty (no longer shared or written, readable by the owner's agents only on request, restorable with its former readers proposed again) is a later step.
read_when:
  - Building or changing the owner tool commands that remove, rename or archive a topic.
  - Changing the topic list, a topic container or its ACL.
---

# 0041. Removing and renaming a topic

- Status: proposed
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

## Decision outcome

Chosen option: "Option 1", with Option 4 as a later step, because it
cannot destroy anything and removing a topic is rare in the prototype.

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

- Renaming follows the order of ADR-0024. Its step "renames the
  container" is: if the topic has readers, enter the new name in the
  list of shared topics first (ADR-0014), so that `remember` holds back
  what it writes into the new container from the moment it has
  readers; then create the new container with the same readers in its
  ACL, copy every item into it, bring the grant directories in line,
  then delete the items of the old container and the container itself.
  Each item keeps its identifier (ADR-0016) and its content. The copy
  changes one key only: `topic` becomes the new name, since an item
  names the topic it belongs to (ADR-0011) and must name one on the
  owner's list. Its address needs no change, since an item does not
  name its own address (ADR-0037); if ADR-0037 is ever reversed (its
  Later steps), the copy writes the new address into `@id` as well.
- The rename also rewrites `topic` on every item in `/memory/private/`
  that names the old topic (waiting or declined), so that a later
  release moves it into the topic under its new name. Lukas decided on
  2026-11-24 that the copy rewrites the key; the alternative, the
  container deciding an item's topic and the key being corrected on
  reading, was weighed and not taken: a second source of truth and a
  check on every read, and items in `/memory/private/` have no topic
  container to decide it.
- The readers stay the same, so a rename passes no review of
  ADR-0014.
- A rename that stopped half-way is completed on the next run
  (ADR-0009). Until then a reader can see an item at both addresses;
  `recall` returns an identifier only once (specification 1.4).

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

## Links

- ADR-0002 (topic containers; this settles its open point on removed
  and renamed topics), ADR-0003 (removal as the critical direction),
  ADR-0004 (grant directories, proposed), ADR-0009 (owner tool, runs),
  ADR-0014 (review before the first reader), ADR-0016 (moves, delete
  for good), ADR-0017 (`topics` of `recall`), ADR-0024 (order of
  rename and delete), ADR-0011 and ADR-0037 (`@id` of a copied item)
- Issue #69; specification 1.5 (PR #101)
