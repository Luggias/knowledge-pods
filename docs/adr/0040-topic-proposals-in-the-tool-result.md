---
summary: In the prototype a proposal of a new topic is given only in the result of remember and kept nowhere; the owner adds the topic in the owner tool; a field on the waiting item that names the proposed topic is a later step, decided together with #79.
read_when:
  - Building the classification of remember when no topic fits.
  - Showing waiting items in the owner tool, or adding a topic.
---

# 0040. Topic proposals in the tool result

- Status: proposed
- Date: 2026-11-23
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #104

## Context and problem statement

The memory server chooses a topic only from the owner's list. It may
propose a new topic and never creates one; an item for which no topic
fits is held back (ADR-0002, ADR-0014). No document says where a
proposal is kept so that the owner can act on it. The agents may
write `memory/` and only read `settings/` (ADR-0035).

## Decision drivers

- The memory server writes nothing that changes structure (ADR-0002,
  ADR-0009)
- The owner can act on a proposal
- Little effort; not needed before phase 3 of the plan

## Considered options

1. Only in the result of `remember`; nothing is kept
2. A document in `settings/` that the owner's agents append to
3. A field on the waiting item in `memory/private/` that names the
   proposed topic
4. A document of its own in `memory/` that the memory server appends
   to

## Decision outcome

Chosen option: "Option 1" in the prototype, with Option 3 as a later
step, because it needs no new key and no new document, and the
question of Option 3 belongs with #79.

- When no topic fits, the result of `remember` names the proposed
  topic, and the model passes it on to the user. Nothing about the
  proposal is stored.
- The owner adds a topic with the owner tool (ADR-0009). The waiting
  item is released into it as any waiting item is (ADR-0014).

### Consequences

- Good: no change of the vocabulary (ADR-0011) or of the layout
  (ADR-0035).
- Bad: a proposal is gone after the session; the owner tool cannot
  show it, and a waiting item carries no hint where it belongs.
- Bad: whether the user hears of a proposal depends on the model
  passing on the tool result.

### Later steps

- A field on the waiting item that names the proposed topic, shown by
  the owner tool next to the item; adding the topic offers to release
  the items that propose it. Condition: decided together with #79
  (the topic of an item for which no topic was chosen), since both
  change the keys of an item (ADR-0011, specification 1.1).

## Pros and cons of the options

### Option 1: only in the tool result

- Good: no effort; nothing new to store or specify.
- Bad: lost after the session; not shown in the owner tool.

### Option 2: a document in `settings/`

- Good: one list in the place of the owner's settings.
- Bad: against ADR-0035: the agents only read `settings/`; letting
  them append would let a session write next to `privacy.md` and the
  topic list.

### Option 3: a field on the waiting item

- Good: the proposal lies with the item; the owner tool shows both;
  nothing to clean up once the item is released.
- Bad: a new key of an item, amending ADR-0011 and changing
  specification 1.1; it depends on #79.
- Bad: a proposal lives only as long as its item waits.

### Option 4: a document of its own in `memory/`

- Good: one list, independent of the items; no new key.
- Bad: one more document in specification 1.2; two sessions appending
  at once need conditional writes; a rule for removing old proposals.

## Links

- ADR-0002 (topics; proposals), ADR-0009 (owner tool), ADR-0011
  (keys of an item), ADR-0014 (held back), ADR-0035 (app folder;
  proposed in PR #81)
- Issues #104, #79; specifications 1.1 (PR #83), 1.2 (PR #84) and 1.4
  (PR #100)
