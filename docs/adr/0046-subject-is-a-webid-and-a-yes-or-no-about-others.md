---
summary: The subject of a memory item is optional and, when present, the WebID of the person the item is about; whether an item is about a person other than the owner is a separate yes or no from the classification, written on the item, which rule 4 of ADR-0014 reads; amends ADR-0011.
read_when:
  - Writing, classifying or validating a memory item.
  - Evaluating rule 4 of ADR-0014 (an item about another person).
---

# 0046. The subject is a WebID, and a yes or no says "about others"

- Status: accepted
- Date: 2026-11-24
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #78

## Context and problem statement

ADR-0011 gives `subject` the type "IRI (WebID) or string", and its
examples use `"subject": "project-x"`. The embedded context gives
`subject` the type `@id`, so a JSON-LD processor reads such a string
as an address relative to the item, a resource that does not exist
(found by Amelia on 2026-11-21 with `jsonld-streaming-parser`). Our
code reads plain JSON and is not affected; other Solid applications
read wrong RDF. The only rule that reads `subject` is rule 4 of
ADR-0014: an item about a person other than the owner is held back.
That rule has to hold also for a person without a WebID ("my
grandmother has diabetes"), and the memory server can rarely know a
person's WebID: the agents do not read the owner's address book
(ADR-0024).

## Decision drivers

- Valid RDF in the Pod (ADR-0011)
- Rule 4 of ADR-0014 holds for every person, with or without a WebID
- What the classification can fill in reliably (ADR-0013)
- Effort before M3

## Considered options

1. `subject` is always an IRI
2. No type for `subject` in the context: an IRI written as
   `{ "@id": "…" }`, a name as a string
3. Two keys: one for an IRI, one for a name
4. `subject` optional and always a WebID; a separate yes or no "about
   a person other than the owner" from the classification, which rule
   4 reads (Amelia's option, on #78)

## Decision outcome

Chosen option: "Option 4", because rule 4 needs a yes or no, not a
name, and gets it for every person; and because what is written as an
IRI is then always one.

- `subject` is optional. When present, it is the WebID of the person
  the item is about. It is absent for things, such as a project, whose
  topic and tags already say what they are about (ADR-0002, ADR-0017).
- Every item carries a yes or no: whether it is about a person other
  than the owner. The classification gives it for items from
  `remember` (ADR-0013); the owner gives it for an item entered by
  hand. Its key belongs to specification 1.1. In the prototype the one
  place that writes `subject` is `kp item add --about-me`, which sets
  the owner's WebID (specification 1.5, PR #101).
- Rule 4 of ADR-0014 reads this yes or no, not `subject`. The text of
  rule 4 stays as it is.

Replaced rule of ADR-0011 (amended), in the table "What the item
says":

> `subject` | IRI (WebID) or string | Whom or what the item is about

now: `subject` is optional and a WebID only, of the person the item is
about; a yes or no on the item says whether it is about a person other
than the owner. The examples of ADR-0011 that use a string read
without `subject`. Every other rule of ADR-0011 stays as decided.

### Consequences

- Good: every IRI in an item is a real one; other Solid applications
  read correct RDF.
- Good: rule 4 holds for people without a WebID, which is most people
  the owner mentions.
- Bad: one more value from the classification, which can be wrong
  like the others; rule 4 rests on the classifier's estimate, as ADR-
  0014 already says for rules 2 to 4.
- Bad: `subject` will mostly be absent, since the memory server cannot
  look up WebIDs; it is useful when the owner enters an item by hand
  or a later version reads the address book.
- Bad: amends ADR-0011, and specification 1.1 gets a new required key.

### Limits

- The yes or no says that an item is about someone else, not about
  whom. Who the person is, stays in the content.

## Pros and cons of the options

### Option 1: always an IRI

- Good: valid RDF; one form.
- Bad: things such as a project have no IRI; rule 4 still needs to
  know whether an IRI names a person other than the owner.

### Option 2: no type in the context

- Good: names and IRIs both possible.
- Bad: two forms for one key; rule 4 stays unclear for a person without
  a WebID.

### Option 3: two keys

- Good: each key has one form.
- Bad: two keys for one question; rule 4 still unclear.

### Option 4: optional WebID and a yes or no

- Good: valid RDF; rule 4 holds for everyone.
- Bad: one more value from the classification; amends ADR-0011.

## Links

- Amends ADR-0011 (`subject`)
- ADR-0013 (classification), ADR-0014 (rule 4), ADR-0024 (the address
  book is the owner's only), ADR-0002 and ADR-0017 (topic and tags)
- Issue #78 (with Amelia's option); specification 1.1
