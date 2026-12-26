---
summary: The memory item vocabulary - the namespace, the JSON-LD context embedded in every item, every term with its type and whether it is required, the invariants, the checks with their errors, and six example items.
read_when:
  - Reading, writing or validating a memory item.
  - Adding a field to an item or a term to the vocabulary.
  - Writing a test that needs a valid or an invalid item.
---

# Memory item vocabulary

> The ADRs this specification rests on are accepted. Two points are
> open (see "Open points").

## Rests on

- ADR-0011: the item, its fields and the embedded context.
- ADR-0029: the three memory types and what each requires.
- ADR-0014, ADR-0015: `confirmation` and `releasedAt`.
- ADR-0016: `supersedes`, `invalidatedAt`, the identifier.
- ADR-0084: `supersedes` may name several items.
- ADR-0052: a `supersedes` link from an item that is not
  procedural to a procedural item has no effect.
- ADR-0026: an item is read as plain JSON with a fixed context and
  validated with Zod.
- ADR-0030: the placeholder namespace; no
  `prov:wasDerivedFrom` on an item others may read.
- ADR-0035: everything of ours lies in the app folder
  `knowledge-pods/` of the Pod. Paths written as `/memory/...` are
  relative to it; the full addresses in the examples show it.
- ADR-0037: `@id` is written as the empty string.
- ADR-0045: an item without a topic.
- ADR-0046: `subject` is a WebID; `aboutOtherPerson`.
- ADR-0047: unknown keys refused on writing, ignored on
  reading.
- ADR-0059: `uncertainty`, an uncertain classification stored with
  the item.
- `docs/architecture/data-flows.md`: who writes which field, and when.

This document decides nothing. Where the ADRs leave a detail open, it
is listed under "Open points" or "Assumptions".

## Resource

- One item is one resource with the content type `application/ld+json`.
- Its file name is the UUID of its identifier, in lower case, followed
  by `.jsonld`.
- Its address is the address of the container it lies in, followed by
  the file name. Which containers exist is the Pod layout
  specification (not written yet).

## Namespace and context

| Prefix | Namespace |
|---|---|
| (default) | `https://knowledge-pods.example/vocab#` (placeholder, ADR-0030) |
| `prov` | `http://www.w3.org/ns/prov#` |
| `xsd` | `http://www.w3.org/2001/XMLSchema#` |

Every item embeds exactly this context:

```json
{
  "@vocab": "https://knowledge-pods.example/vocab#",
  "prov": "http://www.w3.org/ns/prov#",
  "xsd": "http://www.w3.org/2001/XMLSchema#",
  "identifier": { "@type": "@id" },
  "subject": { "@type": "@id" },
  "supersedes": { "@type": "@id" },
  "prov:wasAttributedTo": { "@type": "@id" },
  "prov:wasDerivedFrom": { "@type": "@id" },
  "prov:generatedAtTime": { "@type": "xsd:dateTime" },
  "occurredAt": { "@type": "xsd:dateTime" },
  "releasedAt": { "@type": "xsd:dateTime" },
  "invalidatedAt": { "@type": "xsd:dateTime" }
}
```

The context is fixed. Code compares it with this one and does not
interpret it; an item with another context is not a memory item of
this version.

## Terms

"JSON" is the type of the value in the file. "RDF" is what a JSON-LD
processor makes of it. "Req." says whether the key must be present.

The same file is read in two ways. Our code reads it as plain JSON,
where almost every value is a string. Another Solid application reads
it as RDF, which tells more kinds of value apart; the context says
which key holds which kind.

| RDF type | Meaning | Example in the file |
|---|---|---|
| string | Plain text | `"health"` |
| IRI | An address that names a resource, a person or an agent | `"https://pod.example/amelia/profile/card#me"` |
| `xsd:dateTime` | A point in time | `"2026-11-05T10:12:00Z"` |
| `xsd:double` | A number with decimals | `0.92` |
| `xsd:boolean` | Yes or no | `false` |
| strings, unordered | Several texts; RDF keeps no order between them | `["allergy", "food"]` |

What the item says:

| Key | JSON | RDF | Req. | Value |
|---|---|---|---|---|
| `@context` | object | | yes | The context above |
| `@id` | string | IRI | yes | Always the empty string `""`: the item is the resource it is read from (ADR-0037) |
| `@type` | string | IRI | yes | `MemoryItem` |
| `identifier` | string | IRI | yes | `urn:uuid:` and a UUID in lower case |
| `memoryType` | string | string | yes | `semantic`, `episodic` or `procedural` |
| `topic` | string | string | yes, see the value | The name of one topic of the owner's list. Absent only on an item that waits (`confirmation` is `waiting`) because no topic could be chosen (ADR-0045) |
| `content` | string | string | yes | Not empty |
| `subject` | string | IRI | no | The WebID of the person the item is about, an absolute `https:` or `http:` IRI. Absent for things such as a project (ADR-0046) |
| `tags` | array of strings | strings, unordered | yes | May be empty; no tag twice |
| `occurredAt` | string | `xsd:dateTime` | episodic only | When the event happened. If the content names no time, the time the item was written (ADR-0029), so check 6 refuses no episode from `remember` |

`@id` and `identifier` are not the same. `@id` stands for the address
of the file in the Pod: the Pod, the container and the file name. It
is written as the empty string, which JSON-LD reads as "the address
this file was read from". The address therefore changes when the item
is moved, and the file does not: nothing in it can name a wrong
address (ADR-0037). `identifier` is the fixed name of the
item and never changes; links between items (`supersedes`) name it, so
that they survive a move (ADR-0016).

| | Waiting in `/memory/private/` | After the owner confirmed |
|---|---|---|
| `@id` in the file | `""` | `""` |
| What a JSON-LD processor reads | `https://pod.example/amelia/knowledge-pods/memory/private/8c1f4e2a-….jsonld` | `https://pod.example/amelia/knowledge-pods/memory/health/8c1f4e2a-….jsonld` |
| `identifier` | `urn:uuid:8c1f4e2a-…` | `urn:uuid:8c1f4e2a-…` |

The file name is not chosen by anyone. When an item is written, the
code generates a random UUID; it becomes the `identifier` and, with
`.jsonld`, the file name. It says nothing about the content, because
everyone who may read a container sees the names of all its items
(ADR-0011).

What the policy reads:

| Key | JSON | RDF | Req. | Value |
|---|---|---|---|---|
| `sensitivity` | string | string | yes | `low`, `medium` or `high` |
| `confidence` | number | `xsd:double`; `xsd:integer` for 0 and 1 | yes | From 0 to 1, both included |
| `onwardSharing` | string | string | yes | `allowed`, `ask` or `forbidden` |
| `aboutOtherPerson` | boolean | `xsd:boolean` | yes | `true` if the item is about a person other than the owner, with or without a WebID; rule 4 of ADR-0014 reads it (ADR-0046) |
| `uncertainty` | array of strings | strings, unordered | no | Why `remember` did not trust the classification of the item (ADR-0059): `no-answer`, `split-unusable`, `fact-invalid`, `topic-not-in-list`, `no-topic`, `not-in-content`, `left-out` or `close-call` (specification 1.4, "The classification"), `classifier-mismatch` or `topic-list-unreadable` (specification 1.4, `remember`). Absent when the classification was trusted, and on an item that was not classified. Rule 3 of ADR-0014 reads it: an item that has the key meets the rule, also when the list is empty or names a reason not listed here |

A JSON `true` or `false` is read by a JSON-LD processor as
`xsd:boolean` without an entry in the context, so the context stays
as it is.

The state of the item:

| Key | JSON | RDF | Req. | Value |
|---|---|---|---|---|
| `confirmation` | string | string | no | `waiting` or `declined` |
| `releasedAt` | string | `xsd:dateTime` | no | When the owner released the item |
| `supersedes` | string, or array of strings | IRI, one or several | no | The `identifier` of the item this one replaces, or the identifiers of several (ADR-0084): at least one, none twice. Our code writes a string for one and an array only for several |
| `invalidatedAt` | string | `xsd:dateTime` | no | When the owner withdrew the item |

Where the item comes from:

| Key | JSON | RDF | Req. | Value |
|---|---|---|---|---|
| `prov:wasAttributedTo` | string | IRI | yes | The WebID of the agent that wrote the item, or of the user for an item entered by hand |
| `prov:generatedAtTime` | string | `xsd:dateTime` | yes | When the item was written |
| `prov:wasDerivedFrom` | string | IRI | no | The address of a conversation or a document, or the `identifier` of another item. Absent on an item in a topic on the list of shared topics (ADR-0030) |

A date and time is written as `YYYY-MM-DDThh:mm:ssZ`, with or without
fractions of a second.

## Invariants

1. The UUID in the file name and the UUID in `identifier` are the
   same. The identifier never changes, also when the item is moved
   (ADR-0011, ADR-0016).
2. `@id` is the empty string. The address of an item is the address it
   is read from, and a move rewrites nothing in the item for its
   address (ADR-0037). A move into another topic (`promote`, `kp item
   move`) sets `topic` to the target and leaves out `releasedAt` and
   `confirmation`, and it can change `supersedes` (ADR-0084); a rename
   of the topic rewrites `topic` only and keeps all three (ADR-0037 as
   amended by ADR-0041). A move and a rename
   keep `uncertainty`, as they keep `sensitivity` (ADR-0059).
3. `content` is never changed after the item was written (ADR-0016).
4. `occurredAt` is present on every episodic item and on no other
   (ADR-0011, ADR-0029).
5. `confirmation` is present only on an item in `/memory/private/`
   (ADR-0011).
6. An item has at most one of `confirmation` and `releasedAt`: it is
   waiting, declined, released, or none of these (ADR-0016).
7. `supersedes` names items of the same owner, never the item itself
   (ADR-0016).
8. An item says nothing about who may read it. Access lies in the ACL
   of its container only (ADR-0003).
9. An item in a topic on the list of shared topics has no
   `prov:wasDerivedFrom` (ADR-0030).
10. An item without `topic` waits for the owner, and so lies in
    `/memory/private/` (invariant 5, ADR-0045).
11. An item whose `subject` is a WebID other than the owner's has
    `aboutOtherPerson` set to `true` (ADR-0046). The rules of ADR-0014
    read it so even where a writer left `aboutOtherPerson` `false`
    (`meetsRule`, #203).
12. An item our code creates has no key the tables above do not name
    (ADR-0047). A moved item keeps the keys it was read with.
13. Only `remember` sets `uncertainty`, when it writes the item, and
    then with the reasons listed above only; no tool takes it as input
    or removes it (ADR-0059).

Which item is valid is not stored on the item; it follows from
`supersedes` and `invalidatedAt` (ADR-0016). A `supersedes` link from
an item that is not procedural to a procedural item has no effect
(ADR-0052).

## Validation and errors

An item is checked when it is read and before it is written. The
checks run in this order, and the first that fails gives the error.
Check 10 runs only before writing an item our code creates, not on a
move of an item that was read; when an item is read, keys the tables
do not name are ignored, and every key they name is checked as always
(ADR-0047).

| # | Check | Error |
|---|---|---|
| 1 | The resource is a JSON object | `item-not-json` |
| 2 | `@context` equals the fixed context | `item-context` |
| 3 | `@type` is `MemoryItem` | `item-type` |
| 4 | Every required key is present; `topic` may be absent only when `confirmation` is `waiting` | `item-missing:<key>` |
| 5 | Every value has the JSON type and the value of the tables above | `item-value:<key>` |
| 6 | `occurredAt` is present if and only if `memoryType` is `episodic` | `item-occurred-at` |
| 7 | Not both `confirmation` and `releasedAt` | `item-state` |
| 8 | The file name in the address the item is read from, or is about to be written to, is the UUID of `identifier` and `.jsonld` | `item-identifier` |
| 9 | `supersedes` does not name `identifier` | `item-supersedes` |
| 10 | Before writing an item our code creates only: every key is named in the tables above | `item-unknown-key:<key>` |

Checks 1 to 7, 9 and 10 need the item only; check 8 needs its
address. Invariant 2 is covered by check 5: any `@id` but the empty
string gives `item-value:@id`. Invariant 12 is check 10. Invariants 5,
7, 9 and 11 need the container, the list of shared topics, other items
or the owner's WebID and are checked by the code that writes;
invariant 10 follows from check 4 and invariant 5. Invariant 13 is kept
by the code that writes and moves: check 5 asks only for an array of
strings, so that a reason not listed reads as uncertain instead of
making the item invalid (ADR-0059).

What a tool does with an item that fails a check, and how it reports
the error, belongs to the MCP tools specification and the owner tool
specification (not written yet).

## Examples

Since `@id` is empty, each example names the address it lies at.

A semantic item, released, in a topic with readers, at
`https://pod.example/amelia/knowledge-pods/memory/health/8c1f4e2a-6b7d-4c39-9a51-0d2e7f3b6a14.jsonld`.
It has no `prov:wasDerivedFrom` (ADR-0030). It is about the owner,
so `subject` is the owner's WebID and `aboutOtherPerson` is `false`:

```json
{
  "@context": {
    "@vocab": "https://knowledge-pods.example/vocab#",
    "prov": "http://www.w3.org/ns/prov#",
    "xsd": "http://www.w3.org/2001/XMLSchema#",
    "identifier": { "@type": "@id" },
    "subject": { "@type": "@id" },
    "supersedes": { "@type": "@id" },
    "prov:wasAttributedTo": { "@type": "@id" },
    "prov:wasDerivedFrom": { "@type": "@id" },
    "prov:generatedAtTime": { "@type": "xsd:dateTime" },
    "occurredAt": { "@type": "xsd:dateTime" },
    "releasedAt": { "@type": "xsd:dateTime" },
    "invalidatedAt": { "@type": "xsd:dateTime" }
  },
  "@id": "",
  "@type": "MemoryItem",
  "identifier": "urn:uuid:8c1f4e2a-6b7d-4c39-9a51-0d2e7f3b6a14",
  "memoryType": "semantic",
  "topic": "health",
  "content": "Amelia is allergic to nuts.",
  "subject": "https://pod.example/amelia/profile/card#me",
  "tags": ["allergy", "food"],
  "sensitivity": "high",
  "confidence": 0.92,
  "onwardSharing": "forbidden",
  "aboutOtherPerson": false,
  "releasedAt": "2026-11-05T10:15:00Z",
  "prov:wasAttributedTo": "https://pod.example/amelia/knowledge-pods/agents/default#id",
  "prov:generatedAtTime": "2026-11-05T10:12:00Z"
}
```

An episodic item in a topic without readers, at
`https://pod.example/amelia/knowledge-pods/memory/work/b27a90d5-3e16-4f8c-8d42-5a9c1e7f0b63.jsonld`:

```json
{
  "@context": {
    "@vocab": "https://knowledge-pods.example/vocab#",
    "prov": "http://www.w3.org/ns/prov#",
    "xsd": "http://www.w3.org/2001/XMLSchema#",
    "identifier": { "@type": "@id" },
    "subject": { "@type": "@id" },
    "supersedes": { "@type": "@id" },
    "prov:wasAttributedTo": { "@type": "@id" },
    "prov:wasDerivedFrom": { "@type": "@id" },
    "prov:generatedAtTime": { "@type": "xsd:dateTime" },
    "occurredAt": { "@type": "xsd:dateTime" },
    "releasedAt": { "@type": "xsd:dateTime" },
    "invalidatedAt": { "@type": "xsd:dateTime" }
  },
  "@id": "",
  "@type": "MemoryItem",
  "identifier": "urn:uuid:b27a90d5-3e16-4f8c-8d42-5a9c1e7f0b63",
  "memoryType": "episodic",
  "topic": "work",
  "content": "On 2026-11-03 the team decided to store memory items as JSON-LD.",
  "tags": ["decision", "memory-format"],
  "sensitivity": "low",
  "confidence": 0.97,
  "onwardSharing": "allowed",
  "aboutOtherPerson": false,
  "occurredAt": "2026-11-03T15:00:00Z",
  "prov:wasAttributedTo": "https://pod.example/amelia/knowledge-pods/agents/default#id",
  "prov:generatedAtTime": "2026-11-03T15:20:00Z",
  "prov:wasDerivedFrom": "https://pod.example/amelia/conversations/2026-11-03-02"
}
```

A procedural item from `remember`, held back and waiting for the
owner (ADR-0029). It keeps its topic and lies at
`https://pod.example/amelia/knowledge-pods/memory/private/5f0c9b1e-7a24-4d83-b6f1-2e8a4c7d9035.jsonld`:

```json
{
  "@context": {
    "@vocab": "https://knowledge-pods.example/vocab#",
    "prov": "http://www.w3.org/ns/prov#",
    "xsd": "http://www.w3.org/2001/XMLSchema#",
    "identifier": { "@type": "@id" },
    "subject": { "@type": "@id" },
    "supersedes": { "@type": "@id" },
    "prov:wasAttributedTo": { "@type": "@id" },
    "prov:wasDerivedFrom": { "@type": "@id" },
    "prov:generatedAtTime": { "@type": "xsd:dateTime" },
    "occurredAt": { "@type": "xsd:dateTime" },
    "releasedAt": { "@type": "xsd:dateTime" },
    "invalidatedAt": { "@type": "xsd:dateTime" }
  },
  "@id": "",
  "@type": "MemoryItem",
  "identifier": "urn:uuid:5f0c9b1e-7a24-4d83-b6f1-2e8a4c7d9035",
  "memoryType": "procedural",
  "topic": "work",
  "content": "Pull requests are merged as merge commits, never squashed.",
  "tags": ["convention", "git"],
  "sensitivity": "low",
  "confidence": 0.88,
  "onwardSharing": "allowed",
  "aboutOtherPerson": false,
  "confirmation": "waiting",
  "prov:wasAttributedTo": "https://pod.example/amelia/knowledge-pods/agents/default#id",
  "prov:generatedAtTime": "2026-11-20T09:30:00Z",
  "prov:wasDerivedFrom": "https://pod.example/amelia/conversations/2026-11-20-01"
}
```

A procedural item entered by hand in the owner tool, replacing an
earlier one, in a topic without readers, at
`https://pod.example/amelia/knowledge-pods/memory/work/e4d3a7c9-1f52-4b06-b8e7-9c0a2d6f5183.jsonld`:

```json
{
  "@context": {
    "@vocab": "https://knowledge-pods.example/vocab#",
    "prov": "http://www.w3.org/ns/prov#",
    "xsd": "http://www.w3.org/2001/XMLSchema#",
    "identifier": { "@type": "@id" },
    "subject": { "@type": "@id" },
    "supersedes": { "@type": "@id" },
    "prov:wasAttributedTo": { "@type": "@id" },
    "prov:wasDerivedFrom": { "@type": "@id" },
    "prov:generatedAtTime": { "@type": "xsd:dateTime" },
    "occurredAt": { "@type": "xsd:dateTime" },
    "releasedAt": { "@type": "xsd:dateTime" },
    "invalidatedAt": { "@type": "xsd:dateTime" }
  },
  "@id": "",
  "@type": "MemoryItem",
  "identifier": "urn:uuid:e4d3a7c9-1f52-4b06-b8e7-9c0a2d6f5183",
  "memoryType": "procedural",
  "topic": "work",
  "content": "Commits follow Conventional Commits; the body explains why, not what.",
  "tags": ["convention", "git"],
  "sensitivity": "low",
  "confidence": 1,
  "onwardSharing": "allowed",
  "aboutOtherPerson": false,
  "supersedes": "urn:uuid:0b5c2f71-9a3e-4d68-8f14-7c2e9d0a6b35",
  "prov:wasAttributedTo": "https://pod.example/amelia/profile/card#me",
  "prov:generatedAtTime": "2026-11-01T09:00:00Z",
  "prov:wasDerivedFrom": "https://github.com/Luggias/knowledge-pods/blob/main/docs/agents/commit-style.md"
}
```

A semantic item from `remember` for which no topic could be chosen,
waiting for the owner (ADR-0045). It is about a person other than the
owner who has no WebID, so it has no `subject` and `aboutOtherPerson`
is `true` (ADR-0046). It lies at
`https://pod.example/amelia/knowledge-pods/memory/private/3a6e1d84-c97b-4f20-a5d3-8b1f0e6c2947.jsonld`:

```json
{
  "@context": {
    "@vocab": "https://knowledge-pods.example/vocab#",
    "prov": "http://www.w3.org/ns/prov#",
    "xsd": "http://www.w3.org/2001/XMLSchema#",
    "identifier": { "@type": "@id" },
    "subject": { "@type": "@id" },
    "supersedes": { "@type": "@id" },
    "prov:wasAttributedTo": { "@type": "@id" },
    "prov:wasDerivedFrom": { "@type": "@id" },
    "prov:generatedAtTime": { "@type": "xsd:dateTime" },
    "occurredAt": { "@type": "xsd:dateTime" },
    "releasedAt": { "@type": "xsd:dateTime" },
    "invalidatedAt": { "@type": "xsd:dateTime" }
  },
  "@id": "",
  "@type": "MemoryItem",
  "identifier": "urn:uuid:3a6e1d84-c97b-4f20-a5d3-8b1f0e6c2947",
  "memoryType": "semantic",
  "content": "Amelia's neighbour looks after the cat when Amelia travels.",
  "tags": ["cat", "travel"],
  "sensitivity": "medium",
  "confidence": 0.81,
  "onwardSharing": "ask",
  "aboutOtherPerson": true,
  "confirmation": "waiting",
  "prov:wasAttributedTo": "https://pod.example/amelia/knowledge-pods/agents/default#id",
  "prov:generatedAtTime": "2026-11-24T08:45:00Z"
}
```

A semantic item from `remember` whose classification was a close
call between two topics (specification 1.4, step 6 of the check). It
keeps its topic and the values the classifier gave, carries the reason
in `uncertainty`, and, since others read `work`, waits for the owner
(rule 3 of ADR-0014 as amended by ADR-0059). It lies at
`https://pod.example/amelia/knowledge-pods/memory/private/7d2b9e40-5c18-4a63-9f07-1e8c3a6d4b52.jsonld`:

```json
{
  "@context": {
    "@vocab": "https://knowledge-pods.example/vocab#",
    "prov": "http://www.w3.org/ns/prov#",
    "xsd": "http://www.w3.org/2001/XMLSchema#",
    "identifier": { "@type": "@id" },
    "subject": { "@type": "@id" },
    "supersedes": { "@type": "@id" },
    "prov:wasAttributedTo": { "@type": "@id" },
    "prov:wasDerivedFrom": { "@type": "@id" },
    "prov:generatedAtTime": { "@type": "xsd:dateTime" },
    "occurredAt": { "@type": "xsd:dateTime" },
    "releasedAt": { "@type": "xsd:dateTime" },
    "invalidatedAt": { "@type": "xsd:dateTime" }
  },
  "@id": "",
  "@type": "MemoryItem",
  "identifier": "urn:uuid:7d2b9e40-5c18-4a63-9f07-1e8c3a6d4b52",
  "memoryType": "semantic",
  "topic": "work",
  "content": "The offsite in Lisbon costs 4000 francs.",
  "tags": ["offsite", "lisbon"],
  "sensitivity": "low",
  "confidence": 0.9,
  "onwardSharing": "allowed",
  "aboutOtherPerson": false,
  "uncertainty": ["close-call"],
  "confirmation": "waiting",
  "prov:wasAttributedTo": "https://pod.example/amelia/knowledge-pods/agents/default#id",
  "prov:generatedAtTime": "2026-12-05T18:40:00Z"
}
```

Items that fail a check, each the first example with one change:

| Change | Error |
|---|---|
| `"@vocab"` set to another namespace | `item-context` |
| `"@id"` set to an address | `item-value:@id` |
| `topic` removed | `item-missing:topic` |
| `aboutOtherPerson` removed | `item-missing:aboutOtherPerson` |
| `"subject": "project-x"` | `item-value:subject` |
| `"aboutOtherPerson": "no"` | `item-value:aboutOtherPerson` |
| `"sensitivity": "very high"` | `item-value:sensitivity` |
| `"confidence": 1.2` | `item-value:confidence` |
| `"uncertainty": "close-call"` added (a string, not an array) | `item-value:uncertainty` |
| `"occurredAt": "2026-11-05T10:00:00Z"` added | `item-occurred-at` |
| `"confirmation": "waiting"` added | `item-state` |
| `identifier` with another UUID than the file name | `item-identifier` |
| `"sensitivty": "high"` added, before writing | `item-unknown-key:sensitivty` |

The last item is valid when it is read: the misspelled key is ignored
and `sensitivity` is still checked. The fifth example with
`confirmation` removed gives `item-missing:topic`.

## Terms defined in other specifications

The namespace holds further terms that are not keys of a memory item.
Each is defined in the specification named here; this table only makes
every term of the vocabulary findable in one place.

| Term | Defined in | Stands in |
|---|---|---|
| `kp:defaultAgent` | Profile and agents (`profile-and-agents.md`, PR #82) | The person's profile |
| `kp:contactAgent` | Profile and agents (`profile-and-agents.md`, PR #82) | The person's profile, after the prototype |
| `kp:Topic`, `kp:topicIdentifier` | Pod layout and documents (`pod-layout.md`, PR #84) | See there |
| `kp:sharedTopic` | Pod layout and documents (`pod-layout.md`, PR #84) | See there |
| `kp:readingGroupName`, `kp:individualReaders` | Pod layout and documents (`pod-layout.md`, PR #84) | The list of shared topics (ADR-0044) |
| `kp:recallReturnAllUpTo`, `kp:recallDefaultLimit`, `kp:recallMaxLimit`, `kp:recallMaxResultChars`, `kp:classificationEndpoint`, `kp:classificationModel` | Pod layout and documents (`pod-layout.md`, PR #84) | The preferences document (ADR-0039) |
| `kp:Grant`, `kp:person`, `kp:grantedAgent`, `kp:grantState`, `kp:adding`, `kp:granted`, `kp:removing` | Pod layout and documents (`pod-layout.md`) | The sharing record (ADR-0054), which also uses `kp:topic`, the item term `topic` above |
| `kp:grantedContainer` | Pod layout and documents (`pod-layout.md`, PR #84) | See there |
| `kp:source`, `kp:sourceOwner`, `kp:sourcePod` | Pod layout and documents (`pod-layout.md`, "The source list"; ADR-0055) | The source list |
| `kp:group` | Pod layout and documents (`pod-layout.md`, "The sharing record"; ADR-0078) | The group document a group grant of the sharing record names |
| `kp:sourceHandle` | Pod layout and documents (`pod-layout.md`, "The source list"; ADR-0073, proposed) | The handle the reader gave the person of an entry |
| `kp:secondLookOwed`, `kp:keepPrivate` | Pod layout and documents (`pod-layout.md`, "The sharing record"; ADR-0077) | The second look a grant owes, and the keep private answers on it not moved yet |
| `kp:roleAgent` | Pod layout and documents (`pod-layout.md`, PR #84) | See there |

`kp:` is the default namespace above. The file names become links once
those specifications are merged.

## Open points

- **Open point:** the namespace is a placeholder and has to be
  replaced by a stable IRI before hand-in, or before anything is
  published (ADR-0030, Later steps).
- **Open point:** what `prov:wasDerivedFrom` names for an item taken
  from a conversation. The examples of ADR-0011 link to a
  conversation, but no ADR decides that conversations are stored in
  the Pod or what address a conversation in a harness has. Candidates:
  absent for items from `remember`; dropped; conversations made
  addressable; a session identifier of the harness (#105). The key is
  optional until it is decided.

Decided since the first draft: `subject` and `aboutOtherPerson`
(ADR-0046, #78), an item without a topic (ADR-0045, #79) and unknown
keys (ADR-0047, #80). Replacing `@vocab` by explicit terms is a later
step of ADR-0047, taken with the stable namespace (#130).

## Assumptions

- **Confirmed** (Lukas and Amelia, 2026-11-24): every key that
  ADR-0011 does not call optional is required, also `tags` on an item
  entered by hand. `prov:wasDerivedFrom` is the exception, see the open
  point, and `subject` is optional by ADR-0046.
- **Confirmed** (Lukas and Amelia, 2026-11-24): the details below were
  added while drafting from ADR-0045 to ADR-0047, which leave them to
  this specification.
  - The key name `aboutOtherPerson` and its JSON type boolean.
  - A `subject` must be an absolute `https:` or `http:` IRI; whether it
    is really a WebID is not checked.
  - Invariant 11: a `subject` other than the owner's WebID means
    `aboutOtherPerson` is `true`.
  - An item without `topic` is recognised by `confirmation` being
    `waiting` (check 4), not by a check of its container.
  - The error name `item-unknown-key:<key>` and that check 10 runs
    last and only before writing.
- **Confirmed** (Lukas and Amelia, 2026-11-24): the details below are
  stated by no ADR and were added while drafting.
  - The content type `application/ld+json`, and the UUID in lower
    case.
  - `content` is not empty; `tags` may be empty and holds no tag
    twice; `confidence` includes 0 and 1.
  - An item has at most one of `confirmation` and `releasedAt`
    (invariant 6), read from the table of states in ADR-0016.
  - The context is compared, not interpreted, read from "a fixed
    context" in ADR-0026.
  - An item is checked when it is read and before it is written; the
    names of the errors of checks 1 to 9, their order, and that the
    first failing check gives the error.
- **Confirmed** (Lukas and Amelia, 2026-11-24): times are written in
  UTC with `Z`, as in every example of ADR-0011.
- **Confirmed** (Lukas and Amelia, 2026-11-24): the name of a topic is
  checked against the owner's list by the code that writes, not by the
  checks here; its characters are defined in the Pod layout
  specification.
- **Confirmed** (Amelia in her review of PR #132, Lukas on
  2026-11-25): `supersedes` never names the item itself (invariant 7);
  the third and the fifth example are new, the other three are those
  of ADR-0011 with the topic `work`, and without `subject` where
  ADR-0011 names a project.
- **Chosen by Lukas** (2026-12-05, task 5.2, #115): the uncertain
  classification of ADR-0059 is stored as a list of reasons, so that
  the cause stays readable and both causes can hold at once
  (alternatives the ADR names: one yes or no, which hides the cause as
  confidence 0 did; two yes or no values, one for a failed validation
  and one for a mismatch).
- **Assumption** (task 5.2, #115; ADR-0059 leaves it to this
  specification), until a maintainer settles it:
  - the key name `uncertainty`, and its reasons: those of the check of
    specification 1.4 and `close-call`, as named there, with
    `classifier-mismatch` and `topic-list-unreadable`, for which
    `remember` holds the whole content back without a classification;
  - an empty list or a reason not listed counts as uncertain (ADR-0059:
    "a value that is not recognised"), while a value that is no array
    of strings fails check 5 (`item-value:uncertainty`), as every other
    key of the tables does;
  - the sixth example, with an invented content.

## Not verified

- The four examples were read with a JSON-LD processor
  (`jsonld-streaming-parser`, as installed with Community Solid Server
  7.3.0) on 2026-11-21: every key becomes a term of the vocabulary or
  of PROV-O with the type given in the tables. Not verified: the
  checks and their errors, which exist only once the validation is
  implemented (plan task 2.2).
- The five examples as changed by ADR-0045 and ADR-0046 were read
  again with the same processor on 2026-11-24, each with the address
  the text gives it: every item yields statements about that address
  only, `aboutOtherPerson` becomes an `xsd:boolean` without an entry
  in the context, and no example names a `subject` other than a WebID.
- The sixth example was read with the same processor on 2026-12-05,
  with the address the text gives it: every statement is about that
  address, and `uncertainty` becomes one plain string per reason
  without an entry in the context.
- Checked on 2026-11-22 against Community Solid Server 7.3.0 in
  memory: an item is stored and returned byte for byte, context
  included (review of PR #83). The same bytes with `"@id": ""`, written
  to two addresses, are read by a JSON-LD processor as two items, each
  with the address it was read from; the server's own Turtle of the
  resource names it `<>`. Repeated on 2026-11-23 with
  `spikes/css/spike9.mjs` (PR #111), also with the file store: 20 of
  20 checks. Not verified: the hosted server (#70).
