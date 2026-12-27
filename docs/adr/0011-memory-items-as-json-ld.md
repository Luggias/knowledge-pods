---
summary: A memory item is one JSON-LD resource: natural-language content inside an RDF metadata envelope (type, topic, subject, tags, sensitivity, sharing rule, state, links, provenance); its file name is a random identifier that never changes and that links between items name.
read_when:
  - Defining, reading or writing a memory item or its metadata.
  - Adding a field to the memory schema or a term to the vocabulary.
  - Implementing remember, recall, promote or search.
---

# 0011. Memory items as JSON-LD with natural-language content

- Status: accepted, amended by ADR-0030, ADR-0037, ADR-0045, ADR-0046,
  ADR-0059 and ADR-0084
- Date: 2026-11-15
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #6

## Context and problem statement

Memories extracted from conversations are natural language, but the
rules for sharing need machine-readable metadata (topic, sensitivity,
provenance), and memory stored in a Solid Pod should be valid Linked
Data so that other Solid applications can read it. Mem0 stores plain
facts, A-Mem adds keywords, tags, context and links, CAIM adds tags,
summary and timestamp. We need one item format that serves the LLM,
the policy code and Solid.

## Decision drivers

- Valid RDF in the Pod, for interoperability and later Linked Data
  queries, without forcing us to turn sentences into triples
- Plain JSON for our code and for LLMs that read and write items
- Metadata that the policy code can check deterministically
- One item per resource, fitting the layout of ADR-0002

## Considered options

1. Pure RDF: content fully modelled as triples
2. Natural-language text per item, optionally with front matter
3. Hybrid: natural-language content in an RDF metadata envelope,
   serialized as JSON-LD

## Decision outcome

Chosen option: "Option 3", because it keeps the content in the form
LLMs produce and consume, while every field the policy needs is a
typed RDF property, and the file is still plain JSON for us.

One file per item, for example
`/memory/health/8c1f4e2a-6b7d-4c39-9a51-0d2e7f3b6a14.jsonld`.

What the item says:

| Field | Type | Meaning |
|---|---|---|
| `@id` | IRI | The address of the item. It changes when the item is moved (amended by ADR-0037: written as the empty string) |
| `@type` | `MemoryItem` | Fixed |
| `identifier` | IRI, `urn:uuid:…` | The identifier of the item. It never changes |
| `memoryType` | `semantic`, `episodic`, `procedural` | CoALA type; all three are in scope (ADR-0029) |
| `topic` | name of a topic | Exactly one, from the owner's list (ADR-0002). (Amended by ADR-0045: absent on an item that waits without a topic) |
| `content` | string | The memory in natural language. Never changed after writing (ADR-0016) |
| `subject` | IRI (WebID) or string | Whom or what the item is about. (Amended by ADR-0046: optional and a WebID only; a yes or no says whether the item is about another person) |
| `tags` | list of strings | Aid for search; also the further topics a fact fits (ADR-0002) |
| `occurredAt` | xsd:dateTime | Episodic items only: when the event happened |

What the policy reads:

| Field | Type | Meaning |
|---|---|---|
| `sensitivity` | `low`, `medium`, `high` | The classifier's estimate (ADR-0013) |
| `confidence` | 0 to 1 | The classifier's confidence when the item was written |
| `onwardSharing` | `allowed`, `ask`, `forbidden` | Whether a reader may pass the item on. Returned with every recalled item (ADR-0012). Not enforceable against a reader |

(Amended by ADR-0059: the policy also reads the mark of an uncertain
classification that `remember` saw.)

Which of these lead to a question to the owner is ADR-0014.

The state of the item:

| Field | Type | Meaning |
|---|---|---|
| `confirmation` | `waiting`, `declined` | Optional. On an item in `/memory/private/` that was held back: it waits for the owner's confirmation, or the owner declined it. An item there without this field is simply private (ADR-0014, ADR-0015) |
| `releasedAt` | xsd:dateTime | Optional. When the owner confirmed that the readers of its topic may read the item (ADR-0014) |
| `supersedes` | IRI, `urn:uuid:…` | Optional. The identifier of the item this one replaces (ADR-0016) (amended by ADR-0084: or a list of the identifiers of several) |
| `invalidatedAt` | xsd:dateTime | Optional. When the owner withdrew the item (ADR-0016) |

Where the item comes from:

| Field | Type | Meaning |
|---|---|---|
| `prov:wasAttributedTo` | IRI (WebID) | Who wrote the item: the agent WebID for an item the memory server wrote, the user's WebID for an item the user entered by hand (ADR-0005) |
| `prov:generatedAtTime` | xsd:dateTime | When it was written |
| `prov:wasDerivedFrom` | IRI | The source: the address of a conversation or a document, or the identifier of another item. (Amended by ADR-0030: absent on an item that others may read.) |

Identifier and names:

- The file name of an item is a random identifier (UUID) plus
  `.jsonld` and says nothing about the content. Everyone who may read
  a container sees the names of all items in its listing; a name such
  as `nut-allergy` would disclose the content by itself.
- The identifier of the item is that UUID, written as `urn:uuid:…`.
  It stays the same when the item is moved to another container.
- Links between items name the identifier, not the address
  (ADR-0016).

Vocabulary:

- The JSON-LD context is embedded in every item. The vocabulary is
  ours, under a placeholder namespace. `prov:` is W3C PROV-O, `xsd:`
  is XML Schema.

Example, semantic:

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
  "@id": "https://pod.example/amelia/knowledge-pods/memory/health/8c1f4e2a-6b7d-4c39-9a51-0d2e7f3b6a14.jsonld",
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
  "prov:generatedAtTime": "2026-11-05T10:12:00Z",
  "prov:wasDerivedFrom": "https://pod.example/amelia/conversations/2026-11-05-01"
}
```

Example, episodic (same context, abbreviated):

```json
{
  "@id": "https://pod.example/amelia/knowledge-pods/memory/project-x/b27a90d5-3e16-4f8c-8d42-5a9c1e7f0b63.jsonld",
  "@type": "MemoryItem",
  "identifier": "urn:uuid:b27a90d5-3e16-4f8c-8d42-5a9c1e7f0b63",
  "memoryType": "episodic",
  "topic": "project-x",
  "content": "On 2026-11-03 the team decided to store memory items as JSON-LD.",
  "subject": "project-x",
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

Example, procedural, entered by hand, replacing an earlier item (only
now in scope, ADR-0029):

```json
{
  "@id": "https://pod.example/amelia/knowledge-pods/memory/project-x/e4d3a7c9-1f52-4b06-b8e7-9c0a2d6f5183.jsonld",
  "@type": "MemoryItem",
  "identifier": "urn:uuid:e4d3a7c9-1f52-4b06-b8e7-9c0a2d6f5183",
  "memoryType": "procedural",
  "topic": "project-x",
  "content": "Commits follow Conventional Commits; the body explains why, not what.",
  "subject": "project-x",
  "tags": ["convention", "git"],
  "sensitivity": "low",
  "confidence": 1.0,
  "onwardSharing": "allowed",
  "supersedes": "urn:uuid:0b5c2f71-9a3e-4d68-8f14-7c2e9d0a6b35",
  "prov:wasAttributedTo": "https://pod.example/amelia/profile/card#me",
  "prov:generatedAtTime": "2026-11-01T09:00:00Z",
  "prov:wasDerivedFrom": "https://github.com/Luggias/knowledge-pods/blob/main/docs/agents/commit-style.md"
}
```

### Consequences

- Good: every input of the policy is a typed property; the metadata is
  valid RDF in the Pod.
- Good: items are plain JSON. An LLM can be asked to produce exactly
  this shape, and our code needs no RDF library to read them.
- Good: search works on `tags` and on the text of `content` without
  parsing RDF (ADR-0017).
- Bad: the content is opaque to RDF queries; a query can filter by
  metadata and not by what the memory says.
- Bad: one file per item means one request per item when reading
  (ADR-0017).
- Bad: with opaque names a person who browses the Pod cannot tell
  items apart by file name; inspecting a Pod needs the CLI or opening
  the items.
- Bad: we own a small vocabulary and have to keep it stable.

### Limits

- Access is all or nothing per item: the Solid server grants a
  resource, never a part of it. Whoever may read `content` also reads
  `sensitivity`, `confidence` and the provenance. The link in
  `prov:wasDerivedFrom` tells a reader that a conversation or a
  document exists, and where, even if they may not open it.

### Open points

- Whether a reader seeing the provenance link is acceptable for shared
  items. Candidates: accept it (the link is an address, not content);
  drop or generalise `prov:wasDerivedFrom` when an item becomes
  readable by others; keep metadata that readers must not see in a
  second resource next to the item (settled: ADR-0030).
- The namespace of the vocabulary is a placeholder and has to be
  replaced by a stable IRI before anything is published (settled:
  ADR-0030, placeholder until hand-in).
- Which memory types are in scope; the procedural example depends on
  it (settled: ADR-0029).

## Pros and cons of the options

### Option 1: Pure RDF

- Good: fully queryable; most idiomatic for Solid.
- Bad: turning free text into triples is lossy and expensive; LLMs
  produce and read sentences, not triples.

### Option 2: Natural-language text

- Good: simplest; matches Mem0.
- Bad: metadata missing or unstructured; nothing for the policy code
  to check deterministically; not Linked Data.

### Option 3: Hybrid as JSON-LD

- Good: plain JSON for us, RDF metadata in the Pod.
- Bad: a vocabulary of our own to maintain; content not queryable as
  triples.

## Links

- Amended by ADR-0030 (no `prov:wasDerivedFrom` on items others may read; placeholder namespace)
- Amended by ADR-0037 (`@id` is written as the empty string)
- Amended by ADR-0045 (`topic` absent on an item that waits without a topic)
- Amended by ADR-0046 (`subject` a WebID only; `aboutOtherPerson`)
- Amended by ADR-0059 (the mark of an uncertain classification that `remember` saw)
- Amended by ADR-0084 (`supersedes` can name several items)
- Issue #6; related #7 (memory types)
- ADR-0002 (topics), ADR-0005 (agents as authors), ADR-0013
  (classification), ADR-0014 (confirmation and release), ADR-0016
  (replacing and withdrawing), ADR-0017 (search)
- Supervisor meeting 2026-10-01: structured JSON-LD, natural language
  kept for the content
- JSON-LD 1.1: https://www.w3.org/TR/json-ld11/
- PROV-O: https://www.w3.org/TR/prov-o/
