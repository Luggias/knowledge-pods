---
summary: The check before a write compares a fact also with the items that wait for confirmation with the same topic in /memory/private/, not only with the valid items of the topic container, so that a fact said again while the first waits is not stored twice; a waiting item is replaced only by an item that does not wait itself. Amends ADR-0016.
read_when:
  - Changing which items the check before a write compares a fact with.
  - Changing how remember treats a fact that is said again while an earlier one waits for confirmation.
---

# 0074. The check before a write also finds waiting items

- Status: proposed
- Date: 2026-12-07
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #116

## Context and problem statement

ADR-0016 lets `remember` look, before it writes a fact, "for valid
items in the same topic container of the caller's own Pod that say
something similar". Many facts do not reach the topic container at
once: a fact in a topic with readers that meets a rule of ADR-0014, a
procedural fact, a fact whose topic is uncertain, waits in
`/memory/private/` until the owner confirms it (ADR-0015). A user who
says the same thing again before confirming the first ("Ich trinke
keinen Kaffee." twice in one week) gets a second waiting item, and the
owner is asked twice about the same fact. Which items does the check
compare a fact with?

## Decision drivers

- The same fact is stored once (ADR-0016, the purpose of the check).
- The owner is not asked twice about the same fact (ADR-0015).
- A waiting item has no effect for anyone until the owner confirms it
  (ADR-0014, ADR-0016: an item that replaces counts for nothing in
  `/memory/private/`).
- One read of the own Pod per call, as `recall` reads it.

## Considered options

1. The valid items of the topic container, and the items that wait
   with that topic in `/memory/private/`
2. The valid items of the topic container only, as ADR-0016 says it

How a waiting item the model says the fact makes out of date is
treated:

- A. Replaced by an item that does not wait itself; added when the
  new item waits as well
- B. Never replaced; the fact is added

## Decision outcome

Chosen option: "Option 1", decided by Lukas (2026-12-07, task 5.3:
"Gültige + wartende"), because it is the only one under which a fact
said again while the first waits is found; and "Option A", decided by
Lukas the same day from the agent review, because under Option B an
item the owner releases later stands valid next to the fact that made
it out of date.

ADR-0016's rule "For every fact, after classifying it (ADR-0013),
`remember` looks for valid items in the same topic container of the
caller's own Pod that say something similar (ADR-0017)" becomes:
`remember` looks for valid items in the same topic container, and for
items that wait for confirmation with that topic in
`/memory/private/`, that say something similar.

- A waiting item is compared only when its `topic` is the fact's and
  its `confirmation` is `waiting`; a declined item never is.
- A waiting item the model finds the same as the fact (`nothing`)
  makes `remember` write nothing; the result names the waiting item
  (specification 1.4, "The check before a write").
- A waiting item is replaced only by an item that does not wait
  itself: its `supersedes` then takes the waiting item out of effect,
  also if the owner releases it later (ADR-0016, `validItems`). When
  the new item waits as well, a `replace` becomes `add`: both wait,
  and the owner chooses.
- An item whose content the secret check flags (ADR-0032) is never
  compared: it may have been entered by hand and never seen by a
  model.

### Consequences

- Good: a fact said again while the first waits is stored once, and
  the owner is asked once.
- Good: nothing about access changes; the check reads only the own
  Pod, which `remember` reads anyway, and a waiting item still has no
  effect for any reader.
- Bad: the model sees the content of waiting items, which may hold
  what the owner has not confirmed. It is the endpoint the Pod's
  preferences name (ADR-0056), also for items no model saw before:
  entered or edited by hand, held back whole under a mismatch, or
  stored before the endpoint was changed. Only an item the secret
  check flags is kept out.
- Bad: a waiting item that is wrong can make `remember` drop a correct
  fact as "held already"; the owner sees the waiting item and decides
  on it.

### Limits

- A fact said again that makes a waiting item out of date, and waits
  itself, is added, not linked: both wait, and the owner chooses.
- An item that waits without a topic (ADR-0045) is never compared.

### Open points

- Which items the check compares with does not change what `promote`
  does; it makes no check yet (#242).

## Pros and cons of the options

### Option 1: valid and waiting items

- Good: finds a fact said again before the first is confirmed.
- Bad: the check reads `/memory/private/` too, and the prompt holds
  waiting content (above).
- Bad: amends an accepted ADR (ADR-0016).

### Option 2: valid items of the topic container only

- Good: as ADR-0016 says it; no amendment, and no waiting content in
  the prompt.
- Bad: a fact said again while the first waits is stored twice, and
  the owner is asked twice.

### Option A: replaced by an item that does not wait

- Good: a waiting item that a stored fact made out of date never
  becomes valid, also if the owner releases it without noticing.
- Bad: the owner is not asked about the old item; it stays in
  `/memory/private/` and shows as replaced in the owner tool.

### Option B: a waiting item is never replaced

- Good: nothing the owner has not seen is taken out of effect.
- Bad: when the owner later releases the old item, two items that
  contradict each other are valid in the topic ("I have a dog." and
  "I no longer have a dog.").

## Links

- ADR-0016 (amended: which items the check before a write compares a
  fact with)
- ADR-0014, ADR-0015 (why an item waits), ADR-0045 (an item without a
  topic), ADR-0056 (the endpoint of the check)
- Specification 1.4, "The check before a write"
- Issue #116 (task 5.3)
