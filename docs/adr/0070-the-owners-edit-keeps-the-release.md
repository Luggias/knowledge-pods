---
summary: The owner can edit an item in the owner tool (`kp item edit`, the app's editor); the edit writes a new version, never changes the old item; a new version that the owner writes of an item in a topic with readers is released at once once the owner has seen who reads the topic and said yes (without a terminal `--release` with `--reader` for each reader the owner was shown), since the owner wrote it and had let the version before reach that topic's readers; in a topic nobody reads the new version carries no release; the rules of ADR-0014 do not run over the owner's edit; a new version from `remember` still passes the rules of ADR-0014; an episodic item is corrected as ADR-0029 says, by adding the corrected one and withdrawing the old; amends ADR-0016.
read_when:
  - Editing an item in the owner tool or the app.
  - Changing when a new version of an item may be read by others.
---

# 0070. The owner's edit keeps the release

- Status: accepted, amended by ADR-0084
- Date: 2026-12-06
- Deciders: Lukas Kapferer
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
4. As 1, without naming the readers: Save releases the new version
   with no question.

## Decision outcome

Chosen: "Option 1", because the owner writes the new version and had
let the version before reach the readers of the same topic; running
the rules of ADR-0014 over the owner's own text adds a step and no
protection. The readers may have changed since that version was
released, so the owner tool names them before it saves (not Option 4).

Amendment of ADR-0016. This ADR replaces one rule of ADR-0016, under
"A new version of an item that readers can see":

> The new version is an item like any other. It passes the rules of
> ADR-0014 and does not inherit the release of the item it replaces.

It now reads: a new version that `remember` writes is an item like any
other; it passes the rules of ADR-0014 and does not inherit the
release of the item it replaces. A new version that the owner writes
in the owner tool, of an item in a topic with readers, is released at
once, after the owner has seen who reads the topic and said yes.

The owner's edit:

- The owner tool edits an item with a command of its own (`kp item
  edit`) and the app's editor. It writes a new item with the new
  content, attributed to the person, with `supersedes` naming the old
  one (ADR-0016). The old item is not changed, except where it waits
  or was declined (below).
- If the old item lies in a topic that has readers, released or stored
  there (specification 1.1), the owner tool names the topic's readers
  and asks whether to save; in the app a dialog does. Without a
  terminal the command needs `--release` and `--reader` for each
  reader the owner was shown, else it names the readers and saves
  nothing. On a yes the new version is written into the same
  topic and released at once. Readers see it as soon as it is written;
  until then they see the old version. A no saves nothing.
- The yes holds for the readers named, and only for them: if the
  topic's readers change before the new version is written, the owner
  tool names them again and asks again. The app sends the readers it
  showed with the yes, a script names them with `--reader`, and the
  owner tool compares them with the topic's readers. A `--release`
  that names no reader is refused: it would be a yes to whoever reads
  the topic by then.
- In a topic without readers nothing is asked, and the new version is
  written without the release, also where the old item carried one
  from readers the topic had before. A release is a yes to readers
  (ADR-0014); the review before the topic's next first reader lists
  the new version.
- An old item that waits or was declined in `/memory/private/` makes
  the new version wait or be declined there as well, and nothing is
  asked. The old one is withdrawn after the new one is written, since
  nothing in `/memory/private/` replaces another item (ADR-0016);
  `supersedes` then names the version the old one replaced, if it
  replaced one, so that the chain holds once the new version is
  released (amended by ADR-0084: every version it replaced).
- The new content is at most 8000 characters, as much as `remember`
  takes and the reader of others keeps (specification 1.4); a longer
  one is refused, since readers would not see it.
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
- Bad: one question on every edit in a topic with readers, and two
  flags for scripts.
- Bad: an edit in a topic that lost its readers drops the release, so
  the owner is asked about that item again in the review before the
  next first reader.

Weighed within Option 1 and not taken (Lukas, 2026-12-06):

- `--release` without `--reader` releasing to whoever reads the topic
  when the command runs. Shorter for a script; but a script written
  for one set of readers would release to another without anyone
  having seen their names, which is Option 4 by another door.
- Requiring the readers in the app only, and leaving `--release`
  alone on the command line. No change for scripts; but the app and
  the command line would run different rules (ADR-0028).
- The new version inheriting the release in a topic without readers,
  named as a limit. Nothing to build; but the release was a yes to
  readers who are gone, and the review before the next first reader
  would skip a text nobody was asked about.

### Limits

- The rules of ADR-0014 (an "always ask" topic, a person not in the
  topic, an uncertain classification) do not run over the owner's
  edit. An edit can add text those rules would have held back, such as
  a detail about another person, and the readers see it once the owner
  says yes. What protects them is the owner's look at the named
  readers, not a check of the text.
- The new version keeps the keys the policy reads (`sensitivity`,
  `aboutOtherPerson`, `onwardSharing`) and the old item's `confidence`,
  since the edit does not classify again, and gets `releasedAt`. If the
  edit adds something more sensitive, or about another person, those
  keys no longer fit it, and every later review before a new reader
  reads the old values (ADR-0054, #191): a reader added later gets the
  new text without a question either. Option 3 would ask the keys
  again; it was not taken for the steps it adds.

## Pros and cons of the options

### Option 1: Released at once, after the readers are named

- Good: one step and one question; the owner decides about the
  owner's own text and sees who will read it.
- Bad: no check of the text before readers see an edit; an exception
  to ADR-0016.
- Bad: the new version keeps the keys the policy reads of the old one,
  so a detail the edit adds is judged by the old values in every later
  review too.

### Option 2: The rules of ADR-0014, released as with `item add`

- Good: no exception to ADR-0016; the owner sees who reads before
  every release.
- Bad: two steps for every correction; readers keep the old text until
  the owner answers.

### Option 3: As 2, and the keys asked again

- Good: the keys the policy reads stay right when an edit changes what
  the memory is about.
- Bad: four questions for a typo, on top of the release.

### Option 4: Released at once, without naming the readers

- Good: Save is the only step.
- Bad: readers added since the version before was released see the
  edit without the owner having seen their names.

## Links

- Amended by ADR-0084 (an item can replace several)
- ADR-0016 (write semantics), which this ADR amends; ADR-0014
  (review before others can read), ADR-0029 (episodic items),
  ADR-0068 (the editor), ADR-0009 (the owner tool writes access).
- Issue #149.
