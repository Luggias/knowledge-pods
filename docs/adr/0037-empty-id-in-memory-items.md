---
summary: A memory item writes its address as the empty string ("@id" is ""), which JSON-LD resolves to the address the item is read from; the address can then never be wrong, and a move rewrites nothing in the item; amends ADR-0011.
read_when:
  - Reading, writing, moving or validating a memory item.
  - Changing how an item names its own address.
---

# 0037. The address of a memory item is an empty `@id`

- Status: accepted, amended by ADR-0041
- Date: 2026-11-22
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: none; from the review of PR #83 (specification 1.1)

## Context and problem statement

ADR-0011 gives every item an `@id` with its full address, and says
that it changes when the item is moved. An item is moved often: from
`/memory/private/` into its topic when the owner confirms it
(ADR-0014), and between topics (ADR-0016). A move that forgets to
rewrite `@id`, or stops halfway, leaves an item that lies at one
address and names another. Our code reads plain JSON and would not
notice; another Solid application that reads the RDF would take the
statements for statements about a resource that is elsewhere or gone.
Specification 1.1 had the rule "`@id` is the address the item lies at"
and no check for it. How does an item name its own address so that the
rule holds?

## Decision drivers

- The address in the item is never wrong
- Little to do, and little to get wrong, in a move (ADR-0016)
- Valid JSON-LD that other Solid applications read correctly
  (ADR-0011)
- An item is stored and compared as written (ADR-0026)

## Considered options

1. The full address in `@id`, and a check that it equals the address
   the item was read from
2. The empty string in `@id`
3. No `@id` at all

## Decision outcome

Chosen option: "Option 2", because an address that is not written
cannot be wrong, and a move then changes nothing in the item.

- Every item has `"@id": ""`. JSON-LD resolves a relative IRI against
  the address of the document, and the empty one to that address
  itself.
- The address of an item is the address it is read from. Code takes it
  from the request, never from the item.
- A move writes the same item at the target; nothing in it is
  rewritten for the move. (Amended by ADR-0041: nothing is rewritten
  for its address; a move into another topic sets `topic` and leaves
  out `releasedAt` and `confirmation`, a rename rewrites `topic`
  only.)
- An item with any other `@id` is invalid (specification 1.1).

Replaced rule of ADR-0011 (amended), in the table "What the item
says":

> `@id` | IRI | The address of the item. It changes when the item is
> moved

now: `@id` is the empty string; the address of the item is the address
it is read from. The examples of ADR-0011 show the full address and
are read with `"@id": ""`. Every other rule of ADR-0011 stays as
decided.

### Consequences

- Good: invariant "the item names the address it lies at" holds by
  construction; no check is needed for it.
- Good: a move does not edit the item, so the two copies of a move
  that stopped halfway (ADR-0016) are byte for byte the same.
  (Amended by ADR-0041: only for a move within one topic; a move into
  another topic and a rename rewrite `topic`.)
- Good: the RDF is the same as with the full address.
- Bad: an item copied out of the Pod, as a file on its own, no longer
  says where it came from. Its `identifier` still names it.
- Bad: a reader has to know the address of a document to interpret
  it. Every HTTP client does; a tool that reads a saved file has to be
  given the address.
- Bad: a JSON-LD processor that reads an item without its address (a
  saved file, text passed on without the URL) cannot resolve `""`;
  `jsonld-streaming-parser` 5.0.2 then yields no statements at all and
  reports no error (spike 9). Our code reads items as plain JSON
  (ADR-0026) and is not affected; a tool that uses JSON-LD must be
  given the address as base.
- Bad: check 5 of specification 1.1 refuses any other `@id`, also a
  correct absolute one that another application wrote. If that
  matters, the check can accept "empty, or equal to the address the
  item is read from".
- Bad: differs from the examples of ADR-0011, which stay as written.

### Later steps

1. Switching to Option 1. Condition: a Solid server we have to use
   rewrites or drops `"@id": ""` on writing, or a JSON-LD tool we need
   cannot be given the address as base. Spike 9 is the test for the
   first. What it takes: the owner tool writes into every item the
   address it lies at (one run over all containers); check 5 becomes
   "`@id` equals the address the item was read from"; every move
   rewrites `@id` again (ADR-0016, renaming in ADR-0041),
   and a move that stops halfway leaves two copies that differ.

### Verified

- On 2026-11-23 with `spikes/css/spike9.mjs` (PR #111; Community
  Solid Server 7.3.0, `jsonld-streaming-parser` 5.0.2; run by both
  students, on Node 26 and Node 24), in memory and with the file
  store, 20 of 20 checks: an item with `"@id": ""` written to two
  addresses comes back byte for byte, a JSON-LD parser with the
  address as base names the address it was read from, and so does the
  server's own Turtle of the resource (`<>`). A first check by hand on
  2026-11-22, in memory only, gave the same.

### Not verified

- The same on the hosted server (#70).

## Pros and cons of the options

### Option 1: the full address and a check

- Good: as ADR-0011 has it; no ADR changes.
- Good: an item saved as a file still says where it lay.
- Bad: the address can be wrong; the check only finds it afterwards,
  and then an item is invalid that the owner has to repair.
- Bad: every move rewrites the item.

### Option 2: the empty string

- Good: cannot be wrong; nothing to rewrite in a move.
- Bad: a file on its own does not carry its address.
- Bad: amends ADR-0011.

### Option 3: no `@id`

- Good: nothing to write at all.
- Bad: in JSON-LD an object without `@id` is a blank node: the
  statements are then about an unnamed thing, not about the resource,
  and another application cannot link to the item.

## Links

- Amends ADR-0011 (`@id`)
- Amended by ADR-0041 (a move into another topic and a rename rewrite
  `topic`)
- ADR-0014 and ADR-0016 (moves), ADR-0026 (items as plain JSON)
- Specification 1.1 (`docs/spec/memory-item.md`), review of PR #83
- JSON-LD 1.1, section 4.1.3 "Base IRI":
  https://www.w3.org/TR/json-ld11/#base-iri
