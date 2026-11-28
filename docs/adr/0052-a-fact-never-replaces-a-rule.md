---
summary: An item that is not procedural never replaces a procedural item; a `supersedes` link from such an item to a procedural one has no effect when items are read, and the check before a write never chooses replace for it; a rule goes out of effect only when the owner withdraws it or confirms a procedural item that replaces it; amends ADR-0016 and ADR-0029.
read_when:
  - Deciding which of several items is valid, in recall or in the owner tool.
  - Building the check before a write (add, replace or nothing).
  - Changing how a procedural item goes out of effect.
---

# 0052. A fact never replaces a rule

- Status: proposed
- Date: 2026-11-28
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: none (Amelia's review note on PR #155)

## Context and problem statement

ADR-0029 makes sure that nothing becomes a rule without the owner: a
procedural item from `remember` is held back until the owner confirms
it. It does not make sure that nothing stops being a rule without the
owner. Which item is valid follows from `supersedes` links (ADR-0016),
and ADR-0029 lets the check before a write replace semantic and
procedural items alike. So a semantic item that `remember` writes
straight into a topic container, and that names a confirmed rule in
`supersedes`, takes the rule out of effect at once, and `recall`
cannot tell that apart from a replacement the owner wanted. The fact
may come from a misread conversation, a classifier mistake or text an
attacker placed in the conversation.

## Decision drivers

- A rule changes what the agent does; taking it away changes that as
  much as adding it, so neither happens without the owner (ADR-0029)
- Rules enforced in code, where items are read, not only by the writer
  that is expected to follow them (AGENTS.md, section 6)
- Every decision of a model stays reversible (ADR-0016)
- Effort before the demo recording (2026-11-30): no new question for
  the owner

## Considered options

1. An item that is not procedural never replaces a procedural item
2. An item replaces only an item of its own type
3. An item that is not procedural and names a procedural item in
   `supersedes` is held back until the owner confirms the replacement
4. No rule: the replacement of ADR-0016 holds for every pair of types

## Decision outcome

Chosen: Option 1, because it closes the gap with one rule of the kind
ADR-0016 already has (a link that has no effect), needs no new
question, and leaves every replacement that the owner sees anyway.

- An item that is not procedural never replaces a procedural item. A
  `supersedes` link from a semantic or episodic item to a procedural
  item has no effect: the procedural item stays valid. This holds
  wherever validity is decided (`recall`, the owner tool), whoever
  wrote the link.
- The check before a write (ADR-0016) never chooses replace for a new
  item that is not procedural when the item it would replace is
  procedural; it chooses add or nothing.
- A procedural item goes out of effect only when the owner withdraws
  it (ADR-0016) or confirms a procedural item that replaces it
  (ADR-0029). A procedural item may still replace a semantic one; it
  is held back and confirmed like every procedural item.

Amendment of ADR-0016 and ADR-0029. ADR-0029 replaced one rule of
ADR-0016, under "The check before a write":

> replace: an existing item says the same thing differently or is out
> of date; the new item is written with `supersedes`;

and said of it:

> It now holds for semantic and procedural items.

This ADR narrows that sentence: the rule holds for a semantic item
that replaces a semantic item, and for a procedural item that replaces
a semantic or a procedural item. ADR-0016's rule on which item is
valid ("An item is replaced when a valid item that the reader can read
names it in `supersedes`") gains the exception above. Every other rule
of both ADRs stays as decided.

### Consequences

- Good: no fact from a conversation can take a rule away without the
  owner; the rule is enforced when items are read, so a `supersedes`
  link from a fact has no effect whoever wrote it (a bug, another
  client, a later version).
- Good: no new question, no new state; the code is one condition in
  the validity check and one in the check before a write.
- Bad: a fact that makes a rule obsolete ("we stopped using Prettier"
  next to the rule "format with Prettier") leaves both valid until the
  owner withdraws the rule; `recall` returns both, and the agent sees
  the conflict.

### Limits

- The rule protects confirmed rules from being replaced. It does not
  stop a fact that contradicts a rule from being stored or returned
  next to it.
- It protects against what passes `remember` (the classifier, the
  check before a write, text placed in a conversation), not against a
  writer with the agent's rights that ignores ADR-0029: a procedural
  item it writes straight into a topic container counts as confirmed,
  and may replace a rule and become one, since nothing in the item
  shows that the owner confirmed it (#168).

### Later steps

- The memory server could tell the owner when a new fact seems to
  contradict a rule, and offer to withdraw the rule or confirm a
  replacing rule, the question of Option 3. Condition: the evaluation
  (#122) shows that obsolete rules stay in effect often enough to
  matter.

## Pros and cons of the options

### Option 1: not procedural never replaces procedural

- Good: one rule, of a kind ADR-0016 already has; nothing to ask.
- Good: keeps the replacement of a fact by a rule, which the owner
  confirms anyway.
- Bad: an obsolete rule stays in effect until the owner withdraws it.

### Option 2: only within one type

- Good: the simplest rule to state and to test.
- Bad: also bars a confirmed rule from replacing the fact it grew out
  of ("Lukas prefers tabs", then "always indent with tabs"), so both
  stay valid, without any gain in safety: the owner confirms that
  replacement already.

### Option 3: hold the replacement back for the owner

- Good: an obsolete rule can be replaced by the fact that makes it
  obsolete, with the owner's consent.
- Bad: a new kind of question and a new waiting state (ADR-0015) before
  the demo recording; the rule then turns into a fact, so the agent loses it from its
  rules without a rule in its place.

### Option 4: no rule

- Good: nothing to build.
- Bad: a fact, whatever its source, takes a rule out of effect without
  the owner, against the driver of ADR-0029.

## Links

- Amends ADR-0016 (replace, never overwrite) and ADR-0029 (memory
  types in scope)
- ADR-0015 (confirmation), ADR-0013 (the check uses the classifier's
  endpoint)
- Amelia Gasser's note on PR #155: `remember` should not let an item
  of another type replace a procedural one
- Specification 1.1 (`docs/spec/memory-item.md`, which item is valid)
  and 1.4 (`docs/spec/mcp-tools.md`, `recall` returns valid items)
