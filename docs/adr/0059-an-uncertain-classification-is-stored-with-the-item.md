---
summary: Whether remember saw the classification of an item as uncertain (it did not pass validation, a close call between topics among such results, or the classifier and the Pod disagreed) is stored with the item, in a topic with or without readers, and rule 3 of ADR-0014 reads the stored value, so that the review before a topic's first reader and its last step see what remember saw; an item without the value counts as not uncertain, and earlier items are not migrated; amends ADR-0014 and ADR-0011.
read_when:
  - Writing an item with remember, or moving one with promote, into a topic with or without readers.
  - Changing rule 3 of ADR-0014 or what the review before the first reader selects.
  - Adding the key to the memory item format (specification 1.1) or the rule function that reads it.
---

# 0059. An uncertain classification is stored with the item

- Status: accepted
- Date: 2026-11-29
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #195

## Context and problem statement

Rule 3 of ADR-0014 calls a classification uncertain when its
confidence is below the threshold or the result did not pass
validation (ADR-0013: output that cannot be parsed, a topic not in the
list, a close call between topics; specification 1.4, step 3: no
answer). `remember` also holds an item back when the classification
endpoint or model differs from the one the Pod names
(`classifier-mismatch`, ADR-0039; specification 1.4). The confidence
is stored with the item; that the validation failed, and that the
classifier and the Pod disagreed, are not.

In a topic without readers, `remember` holds back no item on account
of the four rules (ADR-0014), apart from a procedural item, which
always waits (ADR-0029).
The review before the topic's first reader then judges the rules on
the stored values only, and so does its last step. An item whose
classification `remember` saw as uncertain and that kept its topic (a
close call, or any item written during a `classifier-mismatch`)
becomes readable to the first reader without a question, while the
same item in a shared topic would have been held back. A fact that did
not pass validation for another reason loses its topic and takes the
cautious values, confidence 0 among them, so it waits in
`/memory/private/` and meets rule 3 anyway; the gap lies with the
cases that keep a topic. Amelia found it in her review of the sharing
code (#193); ADR-0057 (proposed) names it as a Limit.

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

1. Store with the item that `remember` saw its classification as
   uncertain, and let rule 3 read the stored value
2. State it as a Limit of ADR-0014, in an ADR amending it
3. Let the review list every item whose topic had no readers when it
   was written
4. Encode uncertainty in the stored confidence (for example
   confidence 0 on a close call or a mismatch), so that rule 3 holds
   the item back without a new key

For an item that carries no value (option 1 only):

a. It counts as not uncertain
b. It counts as uncertain and is listed
c. Earlier items are migrated so that every item carries the value

## Decision outcome

Chosen options: "Store the value and let rule 3 read it" (1), because
the review then sees what `remember` saw and needs no model, as
ADR-0014 intends; and "It counts as not uncertain" (a), because there
are no live users and the demo data is reset before each run
(ADR-0051), so no item without the value is left once the value is
written.

- When `remember` writes an item whose classification it saw as
  uncertain, it stores that with the item: in a topic with or without
  readers, held back or not. The stored value marks an uncertain
  classification that `remember` saw: the result did not pass
  validation, a close call between topics among such results (ADR-0013;
  no answer, specification 1.4, step 3), or the classifier and the Pod
  disagreed (ADR-0039). A confidence below the threshold needs no value: the
  confidence is stored already, and rule 3 reads it.
- Rule 3 of ADR-0014 reads the stored value (amendment below). Every
  place that asks whether an item meets a rule therefore judges it as
  `remember` did: `remember` itself, `promote` (ADR-0013), the review
  before a topic's first reader and its last step (ADR-0014, ADR-0057).
- The value stays with the item when the item is moved (`promote`, a
  release, a move in the owner tool, the rename of a topic of
  ADR-0041), as `sensitivity` and `confidence` do. No tool takes the
  value as input; only `remember` sets it; `promote`, a move and a
  rename carry it; no tool clears it.
- The key is optional. An item without it counts as not uncertain; an
  item with a value that is not recognised counts as uncertain. Items
  written before this ADR carry none and are not migrated. Items
  entered by hand are not classified and carry none either.
- A `privacy.md` that `remember` could not read (`privacy-unusable`)
  is not stored: the review reads `privacy.md` itself when it runs, so
  it judges rule 1 on the owner's current list.
- The name of the key, its type and its values belong to specification
  1.1. For the specification, for example: one yes or no for every
  cause; two yes or no values, one for a failed validation and one for
  a mismatch; or the reason, as specification 1.4 names the reasons of
  the check (`no-answer`, `split-unusable`, `fact-invalid`,
  `topic-not-in-list`, `no-topic`), with a close call and
  `classifier-mismatch` added, where both causes can hold at once.

Every other rule of ADR-0014 and ADR-0011 stays as decided.

Amendment of ADR-0014. This ADR replaces, under "Decision outcome",
rule 3 of the four rules:

> 3. its classification is uncertain: the confidence is below the
>    threshold in `privacy.md`, or the result did not pass validation
>    (ADR-0013);

It now reads: its classification is uncertain: the confidence is below
the threshold in `privacy.md`, or the item carries the mark that
`remember` sets for an uncertain classification (a result that did not
pass validation, a close call among them, ADR-0013; or a
classification the Pod does not agree with, ADR-0039).
With this reading, step 2 of the review ("The values it needs were
stored with each item") holds for rule 3 too, and steps 2 and 6, which
select by "meets a rule", stay as they are.

Amendment of ADR-0011. This ADR adds one field to the table "What the
policy reads": the mark of an uncertain classification that `remember`
saw, written by `remember` (above). It replaces no rule of ADR-0011.

On acceptance of this ADR, the status of ADR-0014 becomes `accepted,
amended by ADR-0029, ADR-0044 and ADR-0059` (with ADR-0057 in the list
once it is accepted), and rule 3 there gets a one-line note pointing
here; the status of ADR-0011 becomes `accepted, amended by ADR-0030,
ADR-0037, ADR-0045, ADR-0046 and ADR-0059` (with ADR-0058 in the list
once it is accepted), and its table "What the policy reads" gets a
one-line note pointing here. Both get the line "Amended by ADR-0059"
under "Links" (`docs/agents/adr-workflow.md`, rule 7).

### Consequences

- Good: the review and its last step see what `remember` saw. An item
  that `remember` would have held back in a shared topic does not
  become readable through a later grant without the owner seeing it,
  also for a grant that ADR-0054 completes or ADR-0057 (proposed)
  handles as a first reader.
- Good: a session or variable that points the memory server at a
  classifier rating everything harmless (ADR-0039) can fill a topic
  without readers with such items, but a later grant no longer shows
  them unasked.
- Good: the search still needs no model; it reads stored values only.
- Good: every "meets a rule" elsewhere (ADR-0013, ADR-0029, ADR-0057,
  specifications 1.4 and 1.5, the data flows) holds without an edit.
- Bad: the memory item format changes (specification 1.1), and with it
  `remember`, `promote`, the review and its last step; one more key in
  the vocabulary to keep stable.
- Bad: a reader of a released item sees that its classification was
  uncertain, since access is all or nothing per item (ADR-0011,
  Limits). A reason as the value tells the reader more than a yes or
  no.
- Bad: until the Pod names the endpoint and model the memory server
  classifies with, every result carries `classifier-mismatch`, so
  every item carries the value, and a topic filled in that time is
  listed in full when it gets its first reader. The demo's prepare
  script (`demo/scripts/prepare.ts`) passes `classifierMismatch` as
  true, a hard-coded value, so every demo item would carry it. Until
  then the review lists the whole topic, the drawback for which option
  3 is rejected; the demo reset (Later steps) ends it for the demo.
- Bad: an item without the value counts as not uncertain, so rule 3
  fails open where the value is missing (Limits); the other stored
  values have the same weakness.

### Limits

- The value records what `remember` saw when it wrote the item. A
  classifier that errs without failing the validation, and agrees with
  the Pod, leaves no value; rules 2 to 4 still rest on its estimate
  (ADR-0014, Limits).
- That `remember` writes the value is enforced by the memory server's
  code, not by the Pod. The owner's agents have Write on `memory/`
  (ADR-0005), so an agent, or anyone with its credentials file, can
  leave the value out or remove it from a stored item, as it can lower
  `confidence` or set `releasedAt` (#191); the item then passes the
  review on this account. This is a bypass of the stored values, apart
  from writing into a shared topic directly (ADR-0014, Limits).
- Until the key is specified, written and read (task 5.2, #115), an
  item written during a `classifier-mismatch` into a topic without
  readers carries no mark and passes the review for the first reader;
  #210 (proposed) closes this for specification 1.4.
- Items written before this ADR carry no value and count as not
  uncertain. This holds only because no live data exists; with live
  users, option c would be needed.

### Later steps

Condition for each: this ADR accepted.

- Specification 1.1: the optional key (absent means not uncertain, a
  value that is not recognised means uncertain),
  with its name, type and values, and an example; marked as an
  Assumption until a student settles it (`docs/agents/documentation.md`,
  "Who does what").
- Specification 1.4: `remember` writes the value (steps 3 and 5), rule
  3 as amended for `remember` and `promote`, and the reasons of the
  check; the transition that stores a close call, and an item written
  during a `classifier-mismatch`, as confidence 0 (Option 4, #210) is
  removed.
- Specification 1.1, invariant 2: a move and a rename carry the value,
  as they carry `sensitivity`; the owner tool's moves (`kp item move`,
  the rename of ADR-0041) keep it, and an unknown key is handled as
  ADR-0047 says.
- Specification 1.5 and `docs/architecture/data-flows.md` ("Sharing a
  topic for the first time") select by "meets a rule" and need no
  change of their steps; whether the review's list tells the owner why
  an item is on it is for specification 1.5.
- The code: the one rule function of core (`meetsRule`, #203) reads
  the value, so that `remember`, the review, its last step and
  `promote` judge alike; `remember` writes it. Tests: an item written
  into a topic without readers with an uncertain classification (a
  close call from a stub classifier, and a `classifier-mismatch`) is
  listed by the review and moved by its last step; an item without
  the value is not listed on its account; an item with a value that is
  not recognised is listed; `promote` into a topic with
  readers holds such an item back. The comment at the top of
  `packages/core/src/rules.ts` that calls the question open (#195)
  follows.
- The demo reset (ADR-0051) writes the endpoint and model of task 5.2
  into the Pod, and its `remember` calls take `classifierMismatch`
  from the same comparison as the memory server's start
  (`packages/memory-server/src/start.ts`), not a hard-coded value
  (`demo/scripts/prepare.ts`). Condition: this ADR accepted and task
  5.2 (#115) done.
- ADR-0057 (proposed) names this gap in its Limits. Its Limit "The
  rules reach only what the items store" stays; its example "(an
  uncertain classification)" points to this ADR (added by #202).
- The plan (`docs/plan/prototype.md`) lists the work resting on this
  ADR under "Blocked by" (#195) until it is accepted.

### Open points

- How the classifier reports a close call between topics (ADR-0013),
  so that the check sets the value, with a test: tracked in #115 (task
  5.2). Until task 5.2 every item from `remember` is held back without
  a topic (the placeholder never answers), so the gap appears only
  with 5.2. #210 (proposed) answers it with `secondTopic` and the
  reason `close-call`; whichever of #208 and #210 merges second updates
  this point.

### Not verified

- How long items without the mark can be written during a
  `classifier-mismatch` depends on when `kp init` writes the endpoint
  and model into the Pod (ADR-0056, #115).

## Pros and cons of the options

### Option 1: Store the value and let rule 3 read it

- Good: the review sees what `remember` saw and asks only about items
  that `remember` would have held back; it needs no model.
- Good: the gap that ADR-0057 names as a Limit is closed for the
  review and its last step alike.
- Bad: changes the memory item format (specification 1.1), `remember`,
  `promote` and the review; earlier items carry no value and need a
  rule (options a to c).
- Bad: an agent with Write on `memory/` can remove the value, as it can
  change the other stored values (#191; Limits).

### Option 2: A Limit of ADR-0014

- Good: no change to the item format or the code.
- Bad: an item the memory server would hold back can become readable
  unasked, against the first driver of ADR-0014.
- Bad: the dependable protection would again be marking the topic in
  `privacy.md` beforehand, which the owner cannot know to do for an
  uncertain classification.

Rejected because it accepts the gap that the review exists to close.

### Option 3: List every item written while the topic had no readers

- Good: catches every item `remember` would have held back, without
  a new key for the cause.
- Bad: asks about every item of a first reader, so the review asks far
  more than the rules call for; the owner learns to accept the list
  unread.
- Bad: before a first reader, nearly every item of the topic was
  written while it had no readers, so this lists in effect every item
  that is not released.

Rejected because a review that lists everything is read by nobody.

### Option 4: Encode uncertainty in the stored confidence

- Good: no new key and no change to the item format; rule 3 already
  reads the confidence.
- Bad: it distorts the stored values: the confidence no longer says
  what the classifier estimated, which the evaluation's measurements
  and the memory card read.
- Bad: it cannot tell the cause (a close call, a mismatch).

Rejected because it hides a fact in another value. #210 (proposed) has specification 1.4
use it as a transition for a close call, and for an item written
during a `classifier-mismatch`, until the key is specified,
written and read (task 5.2, #115); items written then would keep
confidence 0 and still meet rule 3.

### Option a: an item without the value counts as not uncertain

- Good: no migration; items entered by hand and earlier items are
  judged by the four rules as before.
- Bad: fails open for an item whose value was left out.

### Option b: an item without the value counts as uncertain

- Good: fails closed.
- Bad: every item entered by hand and every earlier item is listed,
  so the review asks about them all; needs the key on every new item
  from `remember`.

Rejected because it asks about every item the key does not reach,
which with no live data is only hand-entered items.

### Option c: migrate earlier items

- Good: every item carries the value; no rule for its absence.
- Bad: needs code that is used once, for data that does not exist:
  there are no live users, and the demo data is reset before each run
  (ADR-0051).

Rejected because there is nothing to migrate.

## Links

- Amends ADR-0014 (rule 3) and ADR-0011 (a field in "What the policy
  reads")
- ADR-0013 (classification and its validation), ADR-0029 (memory
  types), ADR-0039 (classifier and Pod disagree), ADR-0041 (renaming
  a topic), ADR-0046 (a yes or no on the item, which rule 4 reads),
  ADR-0047 (unknown keys), ADR-0051 (demo data reset), ADR-0054 (the
  sharing record, completing a grant), ADR-0057 (proposed; the last
  step selects as step 2 does)
- `docs/architecture/threat-model.md`, `docs/architecture/data-flows.md`
- Specification 1.1 (`docs/spec/memory-item.md`), 1.4
  (`docs/spec/mcp-tools.md`), 1.5 (`docs/spec/owner-commands.md`)
- #195 (decision), #193 (the owner tool, Amelia's review), #203 (one
  rule function), #115 (task 5.2, the close call), #202 (ADR-0057),
  #210 (specification of task 5.2), #191 (stored values an agent can
  change)
