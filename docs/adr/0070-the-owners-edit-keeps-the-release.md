---
summary: The owner can edit an item in the owner tool (`kp item edit`, the app's editor); the edit writes a new version, never changes the old item; a new version that the owner writes of a released item is released at once, since the owner wrote it and had released the version before to the same readers; a new version from `remember` still passes the rules of ADR-0014; an episodic item is corrected as ADR-0029 says, by adding the corrected one and withdrawing the old; amends ADR-0016.
read_when:
  - Editing an item in the owner tool or the app.
  - Changing when a new version of an item may be read by others.
---

# 0070. The owner's edit keeps the release

- Status: proposed
- Date: 2026-12-06
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #149

## Context and problem statement

The app's Pod view lets the owner edit a memory's Markdown in place
(ADR-0068). ADR-0016 never changes an item's content: a changed fact
is a new item that names the one it replaces in `supersedes`. For a
new version of an item that readers can see, ADR-0016 says:

> The new version is an item like any other. It passes the rules of
> ADR-0014 and does not inherit the release of the item it replaces.

That rule was written for new versions that `remember` writes, from
an estimate of a model. When the owner edits a shared memory by hand,
it would put the corrected version back into review: the owner fixes
a typo, and readers keep the old text until the owner releases what
the owner just wrote. Specification 1.5 has no command to edit an
item. Whether the owner's edit keeps the release has to be decided.

## Decision drivers

- Easy to use: correcting a shared memory is one step.
- What a model decides stays reversible and is reviewed (ADR-0016,
  ADR-0014); what the owner decides is the owner's.
- An item's content is never changed (ADR-0016).
- Readers do not see a version the owner did not mean them to see.

## Considered options

1. The owner's new version of a released item is released at once.
2. It passes the rules of ADR-0014 like every new version, and the
   owner releases it as for `kp item add` into a topic with readers.
3. As 2, and the owner tool asks the keys the policy reads again on
   every edit.

## Decision outcome

Chosen: "Option 1", because the owner writes the new version and had
released the version before to the same readers in the same topic; a
second question about the owner's own text adds a step and no
protection.

Amendment of ADR-0016. This ADR replaces one rule of ADR-0016, under
"A new version of an item that readers can see":

> The new version is an item like any other. It passes the rules of
> ADR-0014 and does not inherit the release of the item it replaces.

It now reads: a new version that `remember` writes is an item like any
other; it passes the rules of ADR-0014 and does not inherit the
release of the item it replaces. A new version that the owner writes
in the owner tool, of an item that is released, is released at once.

The owner's edit:

- The owner tool edits an item with a command of its own (`kp item
  edit`) and the app's editor. It writes a new item with the new
  content, attributed to the person, with `supersedes` naming the old
  one (ADR-0016). The old item is not changed.
- If the old item is released, the new version is written into the
  same topic and released at once, with the owner's edit as its
  confirmation. Readers see it as soon as it is written; until then
  they see the old version.
- An episodic item is corrected as ADR-0029 says: the corrected item
  is added, and the old one is withdrawn; no `supersedes` link is
  written, since an episodic item is never replaced (ADR-0029).
- Only the owner's own items are edited; the owner tool runs signed in
  as the person (ADR-0009).

### Consequences

- Good: a correction of a shared memory is one step, as the editor
  shows it: Save.
- Good: what a model writes is reviewed as before; only the owner's
  own writing skips the second question.
- Bad: what the owner adds in an edit reaches the readers at once,
  also text the owner would not have released on its own, such as a
  detail about another person. The editor shows who reads the topic
  above the text, and the owner can withdraw the new version, which
  makes the old one valid again (ADR-0016).
- Bad: an exception in a rule that held for every new version.

## Pros and cons of the options

### Option 1: Released at once

- Good: one step; the owner decides about the owner's own text.
- Bad: no second look before readers see an edit; an exception to
  ADR-0016.

### Option 2: The rules of ADR-0014, released as with `item add`

- Good: no exception to ADR-0016; the owner sees who reads before
  every release.
- Bad: two steps for every correction; readers keep the old text until
  the owner answers.

### Option 3: As 2, and the keys asked again

- Good: the keys the policy reads stay right when an edit changes what
  the memory is about.
- Bad: four questions for a typo, on top of the release.

## Links

- ADR-0016 (write semantics), which this ADR amends; ADR-0014
  (review before others can read), ADR-0029 (episodic items),
  ADR-0068 (the editor), ADR-0009 (the owner tool writes access).
- Issue #149.
