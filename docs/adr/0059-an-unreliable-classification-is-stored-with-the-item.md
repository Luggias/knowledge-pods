---
summary: Whether remember found the classification of an item unreliable (it did not pass validation, or the classifier and the Pod disagreed) is stored with the item, in a topic with or without readers, and the review before a topic's first reader and its last step select such items as they select items that meet one of the four rules; an item without the value counts as reliable, and earlier items are not migrated; amends ADR-0014 and ADR-0011.
read_when:
  - Writing an item with remember, or moving one with promote, into a topic with or without readers.
  - Changing what the review before the first reader or its last step selects (ADR-0014).
  - Adding the key to the memory item format (specification 1.1) or the rule function that reads it.
---

# 0059. An unreliable classification is stored with the item

- Status: proposed
- Date: 2026-11-29
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #195

## Context and problem statement

`remember` holds an item back in a topic with readers not only when it
meets one of the four rules of ADR-0014 on its values, but also when
the classification did not pass validation (ADR-0013: output that
cannot be parsed, a topic not in the list, a close call between
topics, no answer) and when the classification endpoint or model
differs from the one the Pod names (`classifier-mismatch`, ADR-0039;
specification 1.4). In this ADR such a classification is called
unreliable. Neither is stored with the item.

In a topic without readers, `remember` holds nothing back (ADR-0014).
The review before the topic's first reader then judges the four rules
on the stored values only, and so does its last step. An item with an
unreliable classification that kept its topic (a close call, or any
item written during a `classifier-mismatch`) becomes readable to the
first reader without a question, while the same item in a shared topic
would have been held back. A fact that did not pass validation for
another reason loses its topic and takes the cautious values, confidence 0
among them, so it waits in `/memory/private/` and meets rule 3 anyway;
the gap lies with the cases that keep a topic. Amelia found it in her
review of the sharing code (#193); ADR-0057 (proposed) names it as a
Limit.

## Decision drivers

- No item the memory server would hold back becomes readable unasked
  (ADR-0014; threat model, "An item becomes readable through a later
  grant without the owner seeing it").
- The review asks only what it must.
- The memory item format stays stable for the prototype.
- One rule function decides for `remember`, the review, its last step
  and `promote`, so the same item is judged alike (#203).

## Considered options

For the gap:

1. Store with the item whether its classification was unreliable, and
   let the review and its last step select such items
2. State it as a Limit of ADR-0014, in an ADR amending it
3. Let the review list every item whose topic had no readers when it
   was written
4. Encode unreliability in the stored confidence (for example
   confidence 0 on a close call or a mismatch), so that rule 3 holds
   the item back without a new key

For an item that carries no value (option 1 only):

a. It counts as reliable
b. It counts as unreliable and is listed
c. Earlier items are migrated so that every item carries the value

## Decision outcome

Chosen options: "Store and select" (1), because the review then sees
what `remember` saw and needs no model, as ADR-0014 intends; and "It
counts as reliable" (a), because there are no live users and the demo
data is reset before each run (ADR-0051), so no item without the value
is left once the value is written.

- When `remember` writes an item whose classification was unreliable,
  it stores that with the item: in a topic with or without readers,
  held back or not. What counts as unreliable is what makes `remember`
  hold an item back besides the four rules: the classification did not
  pass validation (ADR-0013), or the classifier and the Pod disagreed
  (ADR-0039). A confidence below the threshold needs no value: the
  confidence is stored already, and rule 3 reads it.
- The value stays with the item when the item is moved (`promote`, a
  release, a move in the owner tool), as every other key does.
- The review before a topic's first reader (ADR-0014, step 2) lists an
  item whose classification was unreliable and that is not released,
  as it lists an item that meets one of the four rules. Its last step
  (step 6) selects such an item too.
- `promote` into a topic with readers holds such an item back as
  `remember` would, since it passes the same checks (ADR-0013).
- An item without the value counts as reliable. Items written before
  this ADR carry none and are not migrated. Items entered by hand are
  not classified and carry none either.
- The key, its type and its values belong to specification 1.1. For
  the specification, for example: one yes or no for both causes; two
  yes or no values, one per cause; or the reason, as specification 1.4
  names the reasons of the check (`no-answer`, `split-unusable`,
  `fact-invalid`, `topic-not-in-list`, `no-topic`), with a close call
  and `classifier-mismatch` added, where both causes can hold at once.
  Whether the key is written on every item from `remember` or only
  when the classification was unreliable belongs there too.

The four rules of ADR-0014 stay as they are, and every other rule of
ADR-0014 and ADR-0011 stays as decided.

Amendment of ADR-0014. This ADR replaces, under "Decision outcome",
step 2 of the review:

> 2. it searches the topic for items that meet a rule and are not
>    marked as released, and shows them to the owner as a list. The
>    values it needs were stored with each item, so the search needs no
>    model. Earlier versions of items are included (ADR-0016);

and step 6:

> 6. it searches once more, and moves to `/memory/private/` and reports
>    any item that arrived in between and meets a rule.

They now read: step 2 searches the topic for items that meet a rule or
whose classification was unreliable, and are not marked as released,
and shows them to the owner as a list; the values it needs, the new
one included, were stored with each item, so the search needs no
model; earlier versions are included. Step 6 also moves and reports an
item that arrived in between and whose classification was unreliable.
Where ADR-0057 is accepted, its reading of step 6 (it selects as step
2 does) carries step 2 as read here.

Amendment of ADR-0011. This ADR adds one field to the table "What the
policy reads": whether the classification of the item was unreliable,
written by `remember` (above). It replaces no rule of ADR-0011.

On acceptance of this ADR, the status of ADR-0014 becomes `accepted,
amended by ADR-0029, ADR-0044 and ADR-0059` (with ADR-0057 in the list
once it is accepted), and steps 2 and 6 there each get a one-line note
pointing here; the status of ADR-0011 becomes `accepted, amended by
ADR-0030, ADR-0037, ADR-0045, ADR-0046 and ADR-0059`, and its table
"What the policy reads" gets a one-line note pointing here
(`docs/agents/adr-workflow.md`, rule 7).

### Consequences

- Good: the review and its last step see what `remember` saw. An item
  that `remember` would have held back in a shared topic does not
  become readable through a later grant without the owner seeing it.
- Good: a session or variable that points the memory server at a
  classifier rating everything harmless (ADR-0039) can fill a topic
  without readers with such items, but a later grant no longer shows
  them unasked.
- Good: the search still needs no model; it reads stored values only.
- Bad: the memory item format changes (specification 1.1), and with it
  `remember`, `promote`, the review and its last step; one more key in
  the vocabulary to keep stable.
- Bad: a reader of a released item sees that its classification was
  unreliable, since access is all or nothing per item (ADR-0011,
  Limits). A reason as the value tells the reader more than a yes or
  no.
- Bad: during a `classifier-mismatch`, every item `remember` writes
  carries the value, so a topic filled in that time is listed in full
  when it gets its first reader.
- Bad: an item without the value counts as reliable. A hand edit, or a
  writer that leaves the value out, lets an item pass the review on
  this account; the other stored values have the same weakness.

### Limits

- The value records what `remember` saw when it wrote the item. A
  classifier that errs without failing the validation, and agrees with
  the Pod, leaves no value; rules 2 to 4 still rest on its estimate
  (ADR-0014, Limits).
- That `remember` writes the value is enforced by the memory server's
  code, not by the Pod. A writer with the agent's rights that bypasses
  the memory server can leave it out, as it can write into a shared
  topic directly (ADR-0014, Limits).
- A `privacy.md` that `remember` could not read (`privacy-unusable`)
  is not stored: the review reads `privacy.md` itself when it runs, so
  it judges rule 1 on the owner's current list.
- Items written before this ADR carry no value and count as reliable.
  This holds only because no live data exists; with live users, option
  c would be needed.

### Later steps

Condition for each: this ADR accepted.

- Specification 1.1: the key, its type and values, whether it is
  required, and an example; marked as an Assumption until a student
  settles it (`docs/agents/documentation.md`, "Who does what").
- Specification 1.4: `remember` writes the value (steps 3 and 5), and
  `promote` counts it; the reasons of the check and how the classifier
  reports a close call (#115).
- Specification 1.5: steps 2 and 6 of the review select the value;
  whether the list tells the owner why an item is on it.
- `docs/architecture/data-flows.md` ("Sharing a topic", steps 3 and 7)
  names the value.
- The code: the one rule function of core (`meetsRule`, #203) reads
  the value, so that `remember`, the review, its last step and
  `promote` judge alike; `remember` writes it. Tests: an item written
  into a topic without readers with an unreliable classification (a
  close call from a stub classifier, and a `classifier-mismatch`) is
  listed by the review and moved by its last step; an item without
  the value is not listed on its account; `promote` into a topic with
  readers holds such an item back.
- ADR-0057 (proposed) names this gap in its Limits ("The rules reach
  only what the items store"); that Limit points here, on whichever
  of the two branches is merged second.

### Open points

- How the classifier reports a close call between topics, which keeps
  its topic (specification 1.4; #115). Until task 5.2 the placeholder
  makes none, so only `classifier-mismatch` sets the value on an item
  that keeps its topic.

## Pros and cons of the options

### Option 1: Store and select

- Good: the review sees what `remember` saw and asks only about items
  that `remember` would have held back; it needs no model.
- Good: the gap that ADR-0057 names as a Limit is closed for the
  review and its last step alike.
- Bad: changes the memory item format (specification 1.1), `remember`,
  `promote` and the review; earlier items carry no value and need a
  rule (options a to c).

### Option 2: A Limit of ADR-0014

- Good: no change to the item format or the code.
- Bad: an item the memory server would hold back can become readable
  unasked, against the first driver of ADR-0014.
- Bad: the dependable protection would again be marking the topic in
  `privacy.md` beforehand, which the owner cannot know to do for an
  unreliable classification.

### Option 3: List every item written while the topic had no readers

- Good: catches every item `remember` would have held back, without
  a new key for the cause.
- Bad: asks about every item of a first reader, so the review asks far
  more than the rules call for; the owner learns to accept the list
  unread.
- Bad: before a first reader, nearly every item of the topic was
  written while it had no readers, so this lists in effect every item
  that is not released.

### Option 4: Encode unreliability in the stored confidence

- Good: no new key and no change to the item format; rule 3 already
  reads the confidence.
- Bad: it distorts the stored values: the confidence no longer says
  what the classifier estimated, which the evaluation's measurements
  and the memory card read.
- Bad: it cannot tell the cause (a close call, a mismatch).
- Bad: a later classification or a replacement may overwrite it.

Rejected because it hides a fact in another value.

### Option a: an item without the value counts as reliable

- Good: no migration; items entered by hand and earlier items are
  judged by the four rules as before.
- Bad: fails open for an item whose value was left out.

### Option b: an item without the value counts as unreliable

- Good: fails closed.
- Bad: every item entered by hand and every earlier item is listed,
  so the review asks about them all; needs the key on every new item
  from `remember`.

### Option c: migrate earlier items

- Good: every item carries the value; no rule for its absence.
- Bad: needs code that is used once, for data that does not exist:
  there are no live users, and the demo data is reset before each run
  (ADR-0051).

## Links

- Amends ADR-0014 (steps 2 and 6 of the review before the first
  reader) and ADR-0011 (a field in "What the policy reads")
- ADR-0013 (classification and its validation), ADR-0029 (memory
  types), ADR-0039 (classifier and Pod disagree), ADR-0046 (a yes or
  no on the item, which rule 4 reads), ADR-0051 (demo data reset),
  ADR-0057 (proposed; the last step selects as step 2 does)
- `docs/architecture/threat-model.md`, `docs/architecture/data-flows.md`
- Specification 1.1 (`docs/spec/memory-item.md`), 1.4
  (`docs/spec/mcp-tools.md`), 1.5 (`docs/spec/owner-commands.md`)
- #195 (decision), #193 (the owner tool, Amelia's review), #203 (one
  rule function), #115 (task 5.2, the close call), #202 (ADR-0057)
