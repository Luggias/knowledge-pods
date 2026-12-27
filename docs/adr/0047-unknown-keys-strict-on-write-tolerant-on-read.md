---
summary: A memory item with a key the vocabulary does not name is refused when it is written; when an item is read, unknown keys are ignored and the known keys are still checked, so that items from a later version of the vocabulary stay readable.
read_when:
  - Validating a memory item, on writing or on reading.
  - Adding a key to the vocabulary.
---

# 0047. Unknown keys: strict when writing, tolerant when reading

- Status: accepted, amended by ADR-0084
- Date: 2026-11-24
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #80

## Context and problem statement

The context of a memory item sets `@vocab` (ADR-0011), so a JSON-LD
processor accepts any key, also a misspelled one such as
`sensitivty`, as a term of our vocabulary (found by Amelia on
2026-11-21). If such a key replaced a required one, the item would
fail the check of specification 1.1; if it stood next to it, a value
would be silently lost. No ADR says whether our validation refuses an
item with an unknown key or ignores the key. Items of other owners are
read too, and may come from a later version of the vocabulary.

## Decision drivers

- A misspelled key must never be stored and never silently disable a
  rule of ADR-0014
- A later version of the vocabulary can add a key without making older
  code refuse the items of others
- One validation (ADR-0026: Zod), with as few modes as possible

## Considered options

1. Refuse an item with an unknown key, always
2. Ignore unknown keys and keep them when the item is written again
3. Ignore unknown keys and drop them when the item is written again
4. Refuse unknown keys when writing; ignore them when reading, and
   check the known keys as always

## Decision outcome

Chosen option: "Option 4", because nothing misspelled reaches a Pod,
while items written by a later version stay readable.

- Before an item is written (`remember`, `promote`, the owner tool), an
  unknown key makes it invalid; nothing is written.
- When an item is read (`recall`, the owner tool), unknown keys are
  ignored. Every known key is checked as specification 1.1 says, so a
  required key that is missing or misspelled still makes the item
  invalid.
- An item read with unknown keys and written again (a move, ADR-0016)
  keeps them: nothing is dropped, and the unknown-key check of writing
  does not run on it, since the item was valid when read. A move within
  one topic copies the bytes (ADR-0037); a move into another topic
  (`promote`, `kp item move`) changes only `topic` and the release
  state (ADR-0037 as amended by ADR-0041) and keeps every
  other key as read (Lukas, 2026-11-24, from Amelia's review of PR
  #132) (amended by ADR-0084: it can change `supersedes` as well).
  The check applies to items our code creates.

### Consequences

- Good: a misspelling is caught where it is made.
- Good: items of others from a later version are read; their known
  keys still protect the rules of ADR-0014.
- Bad: two modes of the validation, on writing and on reading.
- Bad: a key added in a later version is invisible to older code that
  reads it.
- Bad: an item with a key of another tool or version can be moved
  between topics and carries that key along.

### Limits

- A misspelled optional key in an item written by another tool or by
  hand, such as `invalidatdAt` or `supersedse`, is ignored on reading
  like any unknown key: a withdrawn item then reads as valid. Our own
  code cannot write it (the check before writing); a required key that
  is misspelled still makes the item invalid.

### Later steps

- Replace `@vocab` by explicit terms in the context, so that a JSON-LD
  processor too ignores unknown keys instead of minting terms for them
  (Amelia, review of PR #83, point 4). Condition: decided together with
  the stable namespace before hand-in (ADR-0030, #130).

## Pros and cons of the options

### Option 1: always refuse

- Good: the simplest rule.
- Bad: an item of another owner from a later version is never read.

### Option 2: ignore and keep

- Good: nothing is lost.
- Bad: a misspelled key stays in the Pod for good.

### Option 3: ignore and drop

- Good: the Pod stays clean over time.
- Bad: drops what a later version wrote; a misspelling is silently
  lost instead of being refused.

### Option 4: strict when writing, tolerant when reading

- Good: catches misspellings where they arise; reads later versions.
- Bad: two modes.

## Links

- Amended by ADR-0084 (a move into another topic can change `supersedes`)
- ADR-0011 (the context and `@vocab`), ADR-0014 (rules that read
  keys), ADR-0016 (moves), ADR-0026 (validation), ADR-0030 (stable
  namespace), ADR-0037 (items copied as bytes)
- Issue #80; specification 1.1; review of PR #83 (point 4)
