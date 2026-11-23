---
summary: The memory item vocabulary - the namespace, the JSON-LD context embedded in every item, every term with its type and whether it is required, the invariants, the checks with their errors, and four example items.
read_when:
  - Reading, writing or validating a memory item.
  - Adding a field to an item or a term to the vocabulary.
  - Writing a test that needs a valid or an invalid item.
---

# Memory item vocabulary

> **Status:** draft, 2026-11-22. The ADRs this specification rests on
> are accepted, except ADR-0030 (namespace, provenance of shared
> items), ADR-0035 (the app folder in the addresses) and ADR-0037 (the
> empty `@id`), which are proposed; the parts that
> rest on them say so and are proposed too. Five points are open (see
> "Open points").

## Rests on

- ADR-0011: the item, its fields and the embedded context.
- ADR-0029: the three memory types and what each requires.
- ADR-0014, ADR-0015: `confirmation` and `releasedAt`.
- ADR-0016: `supersedes`, `invalidatedAt`, the identifier.
- ADR-0026: an item is read as plain JSON with a fixed context and
  validated with Zod.
- ADR-0030 (proposed): the placeholder namespace; no
  `prov:wasDerivedFrom` on an item others may read.
- ADR-0035 (proposed): everything of ours lies in the app folder
  `knowledge-pods/` of the Pod. Paths written as `/memory/...` are
  relative to it; the full addresses in the examples show it.
- ADR-0037 (proposed): `@id` is written as the empty string.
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
| (default) | `https://knowledge-pods.example/vocab#` (placeholder, ADR-0030 proposed) |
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
| strings, unordered | Several texts; RDF keeps no order between them | `["allergy", "food"]` |

What the item says:

| Key | JSON | RDF | Req. | Value |
|---|---|---|---|---|
| `@context` | object | | yes | The context above |
| `@id` | string | IRI | yes | Always the empty string `""`: the item is the resource it is read from (ADR-0037, proposed) |
| `@type` | string | IRI | yes | `MemoryItem` |
| `identifier` | string | IRI | yes | `urn:uuid:` and a UUID in lower case |
| `memoryType` | string | string | yes | `semantic`, `episodic` or `procedural` |
| `topic` | string | string | yes | The name of one topic of the owner's list |
| `content` | string | string | yes | Not empty |
| `subject` | string | IRI | yes | Whom or what the item is about (see Open points) |
| `tags` | array of strings | strings, unordered | yes | May be empty; no tag twice |
| `occurredAt` | string | `xsd:dateTime` | episodic only | When the event happened. If the content names no time, the time the item was written (ADR-0029), so check 6 refuses no episode from `remember` |

`@id` and `identifier` are not the same. `@id` stands for the address
of the file in the Pod: the Pod, the container and the file name. It
is written as the empty string, which JSON-LD reads as "the address
this file was read from". The address therefore changes when the item
is moved, and the file does not: nothing in it can name a wrong
address (ADR-0037, proposed). `identifier` is the fixed name of the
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

The state of the item:

| Key | JSON | RDF | Req. | Value |
|---|---|---|---|---|
| `confirmation` | string | string | no | `waiting` or `declined` |
| `releasedAt` | string | `xsd:dateTime` | no | When the owner released the item |
| `supersedes` | string | IRI | no | The `identifier` of the item this one replaces |
| `invalidatedAt` | string | `xsd:dateTime` | no | When the owner withdrew the item |

Where the item comes from:

| Key | JSON | RDF | Req. | Value |
|---|---|---|---|---|
| `prov:wasAttributedTo` | string | IRI | yes | The WebID of the agent that wrote the item, or of the user for an item entered by hand |
| `prov:generatedAtTime` | string | `xsd:dateTime` | yes | When the item was written |
| `prov:wasDerivedFrom` | string | IRI | no | The address of a conversation or a document, or the `identifier` of another item. Absent on an item in a topic on the list of shared topics (ADR-0030, proposed) |

A date and time is written as `YYYY-MM-DDThh:mm:ssZ`, with or without
fractions of a second.

## Invariants

1. The UUID in the file name and the UUID in `identifier` are the
   same. The identifier never changes, also when the item is moved
   (ADR-0011, ADR-0016).
2. `@id` is the empty string. The address of an item is the address it
   is read from, and a move rewrites nothing in the item (ADR-0037,
   proposed).
3. `content` is never changed after the item was written (ADR-0016).
4. `occurredAt` is present on every episodic item and on no other
   (ADR-0011, ADR-0029).
5. `confirmation` is present only on an item in `/memory/private/`
   (ADR-0011).
6. An item has at most one of `confirmation` and `releasedAt`: it is
   waiting, declined, released, or none of these (ADR-0016).
7. `supersedes` names an item of the same owner, never the item itself
   (ADR-0016).
8. An item says nothing about who may read it. Access lies in the ACL
   of its container only (ADR-0003).
9. An item in a topic on the list of shared topics has no
   `prov:wasDerivedFrom` (ADR-0030, proposed).

Which item is valid is not stored on the item; it follows from
`supersedes` and `invalidatedAt` (ADR-0016).

## Validation and errors

An item is checked when it is read and before it is written. The
checks run in this order, and the first that fails gives the error.

| # | Check | Error |
|---|---|---|
| 1 | The resource is a JSON object | `item-not-json` |
| 2 | `@context` equals the fixed context | `item-context` |
| 3 | `@type` is `MemoryItem` | `item-type` |
| 4 | Every required key is present | `item-missing:<key>` |
| 5 | Every value has the JSON type and the value of the tables above | `item-value:<key>` |
| 6 | `occurredAt` is present if and only if `memoryType` is `episodic` | `item-occurred-at` |
| 7 | Not both `confirmation` and `releasedAt` | `item-state` |
| 8 | The file name in the address the item is read from, or is about to be written to, is the UUID of `identifier` and `.jsonld` | `item-identifier` |
| 9 | `supersedes` differs from `identifier` | `item-supersedes` |

Checks 1 to 7 and 9 need the item only; check 8 needs its address.
Invariant 2 is covered by check 5: any `@id` but the empty string
gives `item-value:@id`. Invariants 5, 7 and 9 need the container, the
list of shared topics or other items and are checked by the code that
writes.

What a tool does with an item that fails a check, and how it reports
the error, belongs to the MCP tools specification and the owner tool
specification (not written yet).

## Examples

Since `@id` is empty, each example names the address it lies at.

A semantic item, released, in a topic with readers, at
`https://pod.example/amelia/knowledge-pods/memory/health/8c1f4e2a-6b7d-4c39-9a51-0d2e7f3b6a14.jsonld`.
It has no `prov:wasDerivedFrom` (ADR-0030, proposed):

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
  "subject": "https://github.com/Luggias/knowledge-pods",
  "tags": ["decision", "memory-format"],
  "sensitivity": "low",
  "confidence": 0.97,
  "onwardSharing": "allowed",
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
  "subject": "https://github.com/Luggias/knowledge-pods",
  "tags": ["convention", "git"],
  "sensitivity": "low",
  "confidence": 0.88,
  "onwardSharing": "allowed",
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
  "subject": "https://github.com/Luggias/knowledge-pods",
  "tags": ["convention", "git"],
  "sensitivity": "low",
  "confidence": 1,
  "onwardSharing": "allowed",
  "supersedes": "urn:uuid:0b5c2f71-9a3e-4d68-8f14-7c2e9d0a6b35",
  "prov:wasAttributedTo": "https://pod.example/amelia/profile/card#me",
  "prov:generatedAtTime": "2026-11-01T09:00:00Z",
  "prov:wasDerivedFrom": "https://github.com/Luggias/knowledge-pods/blob/main/docs/agents/commit-style.md"
}
```

Items that fail a check, each the first example with one change:

| Change | Error |
|---|---|
| `"@vocab"` set to another namespace | `item-context` |
| `"@id"` set to an address | `item-value:@id` |
| `topic` removed | `item-missing:topic` |
| `"sensitivity": "very high"` | `item-value:sensitivity` |
| `"confidence": 1.2` | `item-value:confidence` |
| `"occurredAt": "2026-11-05T10:00:00Z"` added | `item-occurred-at` |
| `"confirmation": "waiting"` added | `item-state` |
| `identifier` with another UUID than the file name | `item-identifier` |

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
| `kp:readingGroupName`, `kp:individualReaders` | Pod layout and documents (`pod-layout.md`, PR #84) | The list of shared topics (ADR-0044, proposed) |
| `kp:recallReturnAllUpTo`, `kp:recallDefaultLimit`, `kp:recallMaxLimit`, `kp:recallMaxResultChars` | Pod layout and documents (`pod-layout.md`, PR #84) | The preferences document (ADR-0039, proposed) |
| `kp:grantedContainer` | Pod layout and documents (`pod-layout.md`, PR #84) | See there |
| `kp:roleAgent` | Pod layout and documents (`pod-layout.md`, PR #84) | See there |

`kp:` is the default namespace above. The file names become links once
those specifications are merged.

## Open points

- **Open point:** the namespace is a placeholder and has to be
  replaced by a stable IRI before hand-in, or before anything is
  published (ADR-0030, proposed; #68).
- **Open point:** what `prov:wasDerivedFrom` names for an item taken
  from a conversation. The examples of ADR-0011 link to a
  conversation, but no ADR decides that conversations are stored in
  the Pod or what address a conversation in a harness has. Candidates:
  absent for items from `remember`; dropped; conversations made
  addressable; a session identifier of the harness (#105). The key is
  optional until it is decided.
- **Open point:** `subject` as a plain string. ADR-0011 allows "IRI
  (WebID) or string", and its examples use `"subject": "project-x"`.
  The context gives `subject` the type `@id`, so a JSON-LD processor
  reads that string as an address relative to the item:
  `https://pod.example/amelia/knowledge-pods/memory/project-x/project-x`, a resource
  that does not exist (found on 2026-11-21, see "Not verified"). The
  plain JSON our code reads is not affected; the RDF that other Solid
  applications read is. Candidates: allow IRIs only; drop the type
  from the context and write an IRI as `{ "@id": "…" }`; two keys, one
  for an IRI and one for a name; optional, a WebID only, with a
  separate yes or no for "about another person" (#78). The examples
  here use IRIs only.
- **Open point:** the `topic` of an item for which no topic could be
  chosen. ADR-0014 stores it in `/memory/private/` until the owner
  assigns a topic; ADR-0011 gives every item exactly one topic.
  Candidates: `topic` is absent on such an item; a reserved value; the
  classifier always chooses one (#79). Until it is decided, `topic` is
  required as in ADR-0011.
- **Open point:** keys the tables do not name. Because of `@vocab`, a
  JSON-LD processor accepts any key, also a misspelled one, as a term
  of our vocabulary. Candidates: refuse an item with an unknown key;
  ignore unknown keys, so that a later version can add one (#80). No
  check above covers it.

## Assumptions

- **Assumption:** every key that ADR-0011 does not call optional is
  required, also `subject` and `tags` on an item entered by hand.
  `prov:wasDerivedFrom` is the exception, see the open point. To
  confirm: both students.
- **Assumption:** the details below are stated by no ADR and were
  added while drafting. To confirm: both students.
  - The content type `application/ld+json`, and the UUID in lower
    case.
  - `content` is not empty; `tags` may be empty and holds no tag
    twice; `confidence` includes 0 and 1.
  - An item has at most one of `confirmation` and `releasedAt`
    (invariant 6), read from the table of states in ADR-0016.
  - `supersedes` never names the item itself (invariant 7).
  - The context is compared, not interpreted, read from "a fixed
    context" in ADR-0026.
  - An item is checked when it is read and before it is written; the
    names of the nine errors, their order, and that the first failing
    check gives the error.
  - The third example (a waiting procedural item) is new. The other
    three are those of ADR-0011 with the topic `work` and an IRI as
    `subject`.
- **Assumption:** times are written in UTC with `Z`, as in every
  example of ADR-0011. To confirm: both students.
- **Assumption:** the name of a topic is checked against the owner's
  list by the code that writes, not by the checks here; its characters
  are defined in the Pod layout specification. To confirm: the author
  of that specification.

## Not verified

- The four examples were read with a JSON-LD processor
  (`jsonld-streaming-parser`, as installed with Community Solid Server
  7.3.0) on 2026-11-21: every key becomes a term of the vocabulary or
  of PROV-O with the type given in the tables. Not verified: the
  checks and their errors, which exist only once the validation is
  implemented (plan task 2.2).
- Checked on 2026-11-22 against Community Solid Server 7.3.0 in
  memory: an item is stored and returned byte for byte, context
  included (review of PR #83). The same bytes with `"@id": ""`, written
  to two addresses, are read by a JSON-LD processor as two items, each
  with the address it was read from; the server's own Turtle of the
  resource names it `<>`. Not verified: the file store and the hosted
  server (#70).
