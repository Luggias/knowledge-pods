---
summary: An item for which no topic could be chosen has no topic key; this is allowed only on an item waiting in memory/private/, and the owner tool finds such items by the missing key; amends ADR-0011.
read_when:
  - Writing or validating a memory item, in particular one that is held back.
  - Building the owner tool's list of waiting items or the assignment of a topic.
---

# 0045. An item without a topic

- Status: accepted
- Date: 2026-11-24
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #79

## Context and problem statement

ADR-0011 gives every item exactly one topic from the owner's list.
Sometimes none can be chosen: no topic fits (ADR-0002, ADR-0014), the
classification endpoint does not answer, or the topic list cannot be
read (specification 1.4). The item then waits in `/memory/private/`
until the owner assigns a topic. Nothing says what the key `topic`
holds on such an item, and the validation of specification 1.1 needs
to know.

## Decision drivers

- One validation for every item (ADR-0026: Zod)
- The owner tool must find these items to ask for a topic
- No restriction on the names the owner may give a topic (ADR-0002)
- Holds for every case without a topic, also when there is no
  classification at all

## Considered options

1. The key `topic` is absent on such an item
2. A reserved value, for example `none`, that no topic may use
3. The classification always chooses a topic; the case does not exist

## Decision outcome

Chosen option: "Option 1", because it restricts no topic name and
covers every case, also those without a classification.

- An item for which no topic could be chosen has no key `topic`.
- This is allowed only on an item in `/memory/private/` that waits for
  the owner (`confirmation` is `waiting`). Every other item has
  exactly one topic, as ADR-0011 says. So an item without a topic is
  never declined: it is never put to the owner in a question, and
  keeping it private needs a topic first (specifications 1.4, 1.5).
- The owner tool lists such items as "without a topic"; assigning one
  moves the item into its topic under the rules of ADR-0014.

Replaced rule of ADR-0011 (amended), in the table "What the item
says":

> `topic` | name of a topic | Exactly one, from the owner's list
> (ADR-0002)

now: exactly one, from the owner's list; absent only on an item that
waits in `/memory/private/` because no topic could be chosen. Every
other rule of ADR-0011 stays as decided.

### Consequences

- Good: no reserved name; the owner may call a topic anything the
  identifier rule allows.
- Good: one rule for the three cases (no topic fits, no
  classification, no topic list).
- Bad: the validation has an exception: a missing `topic` is valid in
  one place and in one state only.
- Bad: code that reads `topic` must expect it to be missing on waiting
  items.

## Pros and cons of the options

### Option 1: the key is absent

- Good: no reserved name; the owner tool finds the items by the
  missing key.
- Bad: one exception in the validation.

### Option 2: a reserved value

- Good: `topic` stays required everywhere.
- Bad: the owner may never use that name for a topic (ADR-0002); a
  value that looks like a topic but is none.

### Option 3: the classification always chooses

- Good: the case would not exist.
- Bad: impossible when the classification endpoint does not answer or
  the topic list cannot be read; and it forces a wrong topic when none
  fits.

## Links

- Amends ADR-0011 (`topic`)
- ADR-0002 (topics), ADR-0014 (held back), ADR-0026 (validation)
- Issue #79; specifications 1.1 and 1.4 (PR #100)
