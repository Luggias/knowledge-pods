---
summary: An item can replace several items; `supersedes` holds one identifier as a string, or several as a list, so that items already stored stay valid; each item named is replaced under the rules of ADR-0016 and ADR-0052; deleting an item for good takes along every earlier version, directly or through another one, but none that is still valid; amends ADR-0011, ADR-0016, ADR-0041, ADR-0047 and ADR-0070.
read_when:
  - Reading or writing `supersedes`, or working out which items are valid.
  - Showing, editing or deleting an item together with its earlier versions.
  - Changing the check before a write in remember or promote.
---

# 0084. An item can replace several items

- Status: accepted
- Date: 2026-12-23
- Deciders: Amelia Gasser
- Issue: #242

## Context and problem statement

An item names the item it replaces in `supersedes` (ADR-0016), and
ADR-0011 gives the key one identifier. That was enough while only
`remember` wrote it: a new fact replaces at most one item.

With the check before a write in `promote` (#242) an item that
replaces another one already can make a second one out of date. "I
live in Zurich" replaced "I live in Bern". It is moved into a topic
that still holds "I live in Basel". With one identifier there are two
ways, and both are wrong: naming Basel drops the link to Bern, which
is then valid again, and keeping Bern leaves Basel valid.

## Decision drivers

- No item that is out of date stays in effect without need.
- Items already stored stay valid, without a migration.
- What replaces what can be undone (ADR-0016).
- Little to build and to explain.

## Considered options

1. `supersedes` holds one identifier or a list of several
2. `supersedes` always holds a list
3. `supersedes` holds one identifier; both items stay valid, and the
   user is told

## Decision outcome

Chosen: "Option 1", because it is the only one that takes the second
item out of effect and leaves every stored item as it is.

- `supersedes` is an identifier, or a list of at least one identifier
  without repetition. It never names the item itself.
- Our code writes a string for one item and a list only for several,
  so that an item that replaces one item can still be read by every
  version of the software.
- Each item named is replaced as if it were named alone: the rules of
  ADR-0016 hold, and an item that is not procedural replaces no
  procedural one among them (ADR-0052).
- `promote` adds the item it replaces to the ones named already.
  `remember` still names at most one.
- An item that waits or was declined and is moved to another topic
  drops the items it names in the topic it was meant for. They are in
  effect until the owner confirms the replacement (ADR-0016), and
  moving the item, by `promote` or by the owner with `kp item move`,
  confirms nothing.

Amendment of ADR-0011. The row of `supersedes` in "The state of the
item":

> Optional. The identifier of the item this one replaces (ADR-0016)

now reads: optional, the identifier of the item this one replaces, or
a list of the identifiers of several.

Amendment of ADR-0016. The rule on deleting, under "Withdrawing and
deleting":

> Deleting an item in the middle of a chain of versions would make the
> version before it valid again. The owner tool therefore shows the
> chain; by default it deletes the earlier versions as well, and
> otherwise it withdraws them.

holds with "earlier versions" meaning every item it replaces, directly
or through another one. Each is deleted or withdrawn once, and before
the items that replace it. The question before a delete says how many
they are. One that is still valid is left alone, and so is what lies
behind it: an item that waits, was declined or is withdrawn names
items it does not replace, and an item that is not procedural names a
rule without replacing it (ADR-0052). The reason of the rule, that the
version before would be valid again, does not hold for them. An item
that waits, was declined or is withdrawn also leaves a version that an
item in effect replaces: it is the history of that one.

Amendment of ADR-0041 and ADR-0047. The rules on a move into another
topic:

> A move into another topic (`promote`, the owner tool's `kp item
> move`) sets `topic` to the target and leaves out `releasedAt` and
> `confirmation`

> a move into another topic (`promote`, `kp item move`) changes only
> `topic` and the release state (ADR-0037 as amended by ADR-0041) and
> keeps every other key as read

hold with one more key that such a move can change: `supersedes`, to
which `promote` adds an item it replaces, and from which an item that
waits or was declined loses names, as decided above. A rename of a
topic still leaves it as it is.

Amendment of ADR-0070. The rule on editing an item that waits or was
declined:

> `supersedes` then names the version the old one replaced, if it
> replaced one, so that the chain holds once the new version is
> released.

holds for every version the old one replaced.

### Consequences

- Good: the second item out of date goes out of effect without the
  user having to withdraw it.
- Good: no migration; JSON-LD reads one value and a list of values of
  a key in the same way.
- Good: withdrawing the item makes every item it replaced valid again,
  so a wrong decision can still be undone.
- Bad: everything that reads `supersedes` has to handle two forms. One
  function in `core` does (`supersededBy`).
- Bad: the earlier versions of an item are no longer one line. The
  owner tool still lists them as one, each after the ones it replaces.
- Bad: deleting an item for good can take along more items, also from
  other topics.

### Limits

- An item that waits can name a valid item in a topic other than the
  one it waits for, if that item was moved meanwhile. Filed in a topic
  without readers, it still takes that one out of effect. The stored
  data cannot tell this from an item it had replaced before it was
  held back, whose link has to stay. An agent can cause this by
  itself, by moving both items with `promote`. The result names the
  item that went out of effect only if the check finds it, which it
  cannot when that item lies in another topic than the target.
  Withdrawing the moved item makes it valid again; deleting the moved item for good
  deletes it as an earlier version, and the question before the delete
  does not name it.
- An item that waits and is filed by `promote` in the topic it waited
  for, because the owner answers the question with yes or because the
  topic has no readers any more, replaces what it named. The result of
  `promote` names the replaced item only if the check finds it.
- Software from before this ADR refuses an item with a list as
  invalid. A reader of a shared topic who has not updated does not see
  that item, and sees the items it replaced as valid if they lie in a
  topic they can read.
- Deleting an item in effect also deletes an earlier version that
  another item replaced as well. That one stays valid and loses this version from
  its history.

## Pros and cons of the options

### Option 1: One identifier or a list

- Good: items already stored stay valid; older software still reads
  every item that replaces one item.
- Bad: two forms of one key.

### Option 2: Always a list

- Good: one form.
- Bad: every stored item with `supersedes` has to be migrated, or read
  in the old form as well, which is Option 1 again.
- Bad: older software refuses every new item that replaces another
  one, not only those that replace several.

### Option 3: One identifier, and the user is told

- Good: nothing changes in the format.
- Bad: the item out of date stays in effect until the user withdraws
  it by hand.

## Links

- ADR-0011 (the item format), ADR-0016 (replacing, deleting), ADR-0041
  and ADR-0047 (what a move into another topic changes) and ADR-0070
  (editing an item), which this ADR amends; ADR-0052 (a fact never replaces a rule), ADR-0074
  (the check before a write also finds waiting items, proposed)
- Specification 1.1, `supersedes`; specification 1.4, "The check
  before a write in `promote`"; specification 1.5, "Items"
- Issue #242.
