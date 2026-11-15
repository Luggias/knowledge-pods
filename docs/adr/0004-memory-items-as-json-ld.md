---
summary: A memory item is one JSON-LD resource per item; natural-language content inside an RDF metadata envelope (type, topic, subject, sensitivity, tags, sharing rule, provenance).
read_when:
  - Defining, reading or writing a memory item or its metadata.
  - Adding a field to the memory schema or a term to the vocabulary.
  - Implementing remember, recall, promote or search.
---

# 0004. Memory items as JSON-LD with natural-language content

- Status: proposed
- Date: 2026-11-05
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #6

## Context and problem statement

Memories extracted from conversations are natural language, but the
sharing rules (ADR-0002, ADR-0003) need machine-readable metadata (topic,
sensitivity, provenance), and memory stored in a Solid Pod should be valid
Linked Data so other Solid apps can read it. Mem0 stores plain facts,
A-Mem adds keywords, tags, context and links, CAIM adds tags, summary and
timestamp. We need one item format that serves the LLM, the policy code
and Solid.

## Decision drivers

- Valid RDF in the Pod (interoperability, later SPARQL or Linked Data
  queries) without forcing us to triplify sentence content
- Plain JSON for our code and for LLMs reading and writing items
- Metadata that the policy layer can check deterministically
- One item per resource, fitting the container layout of ADR-0003

## Considered options

1. Pure RDF: content fully modelled as triples (Turtle or JSON-LD)
2. Natural-language text per item, optionally with semi-structured front
   matter
3. Hybrid: natural-language content in an RDF metadata envelope,
   serialized as JSON-LD

## Decision outcome

Chosen option: "Option 3", because it keeps the content in the form LLMs
produce and consume, while every field the policy needs is a typed RDF
property, and the file is still plain JSON for us.

Item schema (one file per item, e.g.
`/memory/health/8c1f4e2a-6b7d-4c39-9a51-0d2e7f3b6a14.jsonld`):

| Field | Type | Meaning |
|---|---|---|
| `@id` | IRI | The resource URL of the item |
| `@type` | `MemoryItem` | Fixed |
| `memoryType` | `semantic`, `episodic`, `procedural` | CoALA type; which types are in scope is #7 |
| `topic` | string from the topic list | Exactly one; decides the container (ADR-0003) |
| `content` | string | The memory in natural language |
| `subject` | IRI (WebID) or string | Whom or what the item is about; a person other than the owner requires the user's confirmation before the item reaches readers (ADR-0003) |
| `tags` | list of strings | Retrieval aid (search by tag and full text) |
| `sensitivity` | `low`, `medium`, `high` | Classifier's estimate; `medium` and `high` require the user's confirmation before the item reaches readers (ADR-0003, ADR-0006) |
| `confidence` | 0 to 1 | Classifier confidence at write time; below the threshold in `privacy.md` the item is held back (ADR-0003) |
| `onwardSharing` | `allowed`, `ask`, `forbidden` | Transmission principle: may a reader pass it on. Returned with every recalled item; the reader's agent is told to respect it (ADR-0005). Not enforceable against a reader |
| `releasedAt` | xsd:dateTime | Optional. When the owner confirmed that the item may be read by the readers of its topic. Set on confirmation, by the memory server or the owner tool; an item that met no rule for confirmation carries none (ADR-0003) |
| `confirmation` | `waiting`, `declined` | Optional. Set on an item in `/memory/private/` that was held back: it waits for the owner's confirmation, or the owner declined it. An item there without this field is simply private (ADR-0006, ADR-0010) |
| `supersedes` | identifier of an item | Optional. The item this one replaces. An item is replaced when a valid item the reader can read names it here; content is never overwritten (ADR-0010) |
| `invalidatedAt` | xsd:dateTime | Optional. When the owner withdrew the item without a replacement (ADR-0010) |
| `occurredAt` | xsd:dateTime | Episodic items only: when the event happened |
| `prov:wasAttributedTo` | IRI | The agent (WebID) that wrote the item |
| `prov:generatedAtTime` | xsd:dateTime | When it was written |
| `prov:wasDerivedFrom` | IRI | Source: conversation, document or another item |

Item names are opaque: the file name is a random identifier (UUID)
plus `.jsonld` and says nothing about the content. Everyone who may read
a container sees the names of all items in its listing, including items
they may not open, so a name such as `nut-allergy` would disclose the
content by itself. Today all items of a container have the same readers
(ADR-0003), so nothing leaks either way; opaque names keep that true if
per-item overrides are added later. The identifier never changes, also
when the item is moved to another container, and links between items
name it instead of the URL (ADR-0010).

The JSON-LD context is embedded in every item for now (no hosted context
to fetch); the vocabulary is ours, under a placeholder namespace until a
stable IRI is chosen. `prov:` is W3C PROV-O; `xsd:` is XML Schema.

Example, semantic:

```json
{
  "@context": {
    "@vocab": "https://knowledge-pods.example/vocab#",
    "prov": "http://www.w3.org/ns/prov#",
    "xsd": "http://www.w3.org/2001/XMLSchema#",
    "subject": { "@type": "@id" },
    "prov:wasAttributedTo": { "@type": "@id" },
    "prov:wasDerivedFrom": { "@type": "@id" },
    "prov:generatedAtTime": { "@type": "xsd:dateTime" },
    "occurredAt": { "@type": "xsd:dateTime" }
  },
  "@id": "https://pod.example/amelia/memory/health/8c1f4e2a-6b7d-4c39-9a51-0d2e7f3b6a14.jsonld",
  "@type": "MemoryItem",
  "memoryType": "semantic",
  "topic": "health",
  "content": "Amelia is allergic to nuts.",
  "subject": "https://pod.example/amelia/profile/card#me",
  "tags": ["allergy", "food"],
  "sensitivity": "high",
  "confidence": 0.92,
  "onwardSharing": "forbidden",
  "prov:wasAttributedTo": "https://pod.example/amelia/agent#me",
  "prov:generatedAtTime": "2026-11-05T10:12:00Z",
  "prov:wasDerivedFrom": "https://pod.example/amelia/conversations/2026-11-05-01"
}
```

Example, episodic (same context, abbreviated):

```json
{
  "@id": "https://pod.example/amelia/memory/project-x/b27a90d5-3e16-4f8c-8d42-5a9c1e7f0b63.jsonld",
  "@type": "MemoryItem",
  "memoryType": "episodic",
  "topic": "project-x",
  "content": "On 2026-11-03 the team decided to store memory items as JSON-LD.",
  "subject": "project-x",
  "tags": ["decision", "memory-format"],
  "sensitivity": "low",
  "confidence": 0.97,
  "onwardSharing": "allowed",
  "occurredAt": "2026-11-03T15:00:00Z",
  "prov:wasAttributedTo": "https://pod.example/amelia/agent#me",
  "prov:generatedAtTime": "2026-11-03T15:20:00Z",
  "prov:wasDerivedFrom": "https://pod.example/amelia/conversations/2026-11-03-02"
}
```

Example, procedural (only if #7 puts procedural memory in scope):

```json
{
  "@id": "https://pod.example/amelia/memory/project-x/e4d3a7c9-1f52-4b06-b8e7-9c0a2d6f5183.jsonld",
  "@type": "MemoryItem",
  "memoryType": "procedural",
  "topic": "project-x",
  "content": "Commits follow Conventional Commits; the body explains why, not what.",
  "subject": "project-x",
  "tags": ["convention", "git"],
  "sensitivity": "low",
  "confidence": 1.0,
  "onwardSharing": "allowed",
  "prov:wasAttributedTo": "https://pod.example/amelia/profile/card#me",
  "prov:generatedAtTime": "2026-11-01T09:00:00Z",
  "prov:wasDerivedFrom": "https://github.com/Luggias/knowledge-pods/blob/main/docs/agents/commit-style.md"
}
```

### Consequences

- Good: every policy input (`topic`, `sensitivity`, `onwardSharing`,
  provenance) is a typed property; the metadata is valid RDF in the Pod.
- Good: items are plain JSON; an LLM can be asked to produce exactly this
  shape, and our code needs no RDF library to read them.
- Good: search works on `tags` and full text of `content` without
  parsing RDF (open point in #9: full text vs embeddings stays separate).
- Bad: the sentence content is opaque to RDF queries; a SPARQL query can
  filter by metadata but not by what the memory says. Accepted.
- Bad: one file per item means one request per item on retrieval
  (latency measurement, #9).
- Bad: access is all or nothing per item (ADR-0003: the Solid server
  grants a resource, never a part of it). Whoever may read `content`
  also reads `sensitivity`, `confidence` and the provenance. The link
  in `prov:wasDerivedFrom` tells a reader that a conversation or
  document exists, and where, even if they may not open it.
- Open: whether that is acceptable for shared items. Candidates: accept
  it (the link is an address, not content); drop or generalise
  `prov:wasDerivedFrom` when an item is written into a container with
  readers; keep reader-invisible metadata in a second resource next to
  the item. Not settled by ADR-0010; still open.
- Bad: with opaque names a person browsing the Pod cannot tell items
  apart by file name; inspecting a Pod needs the CLI (ADR-0005) or
  opening the items.
- Bad: we own a small vocabulary and must keep it stable; the placeholder
  namespace must be replaced before publishing.
- Write semantics are ADR-0010: an item is replaced, never
  overwritten. The fields `supersedes`, `invalidatedAt` and
  `confirmation` above come from there.

## Pros and cons of the options

### Option 1: Pure RDF

- Good: fully queryable; most idiomatic for Solid.
- Bad: triplifying free text is lossy and expensive; LLMs produce and read
  sentences, not triples; no benefit for our use cases.

### Option 2: Natural-language text

- Good: simplest; matches Mem0.
- Bad: metadata either missing or unstructured; nothing for the policy
  layer to check deterministically; not Linked Data.

### Option 3: Hybrid as JSON-LD

- Good: both worlds; plain JSON; RDF metadata.
- Bad: own vocabulary to maintain; content not queryable as triples.

## Links

- Issue #6; related #7 (memory types), #10 (write semantics), #9
  (retrieval cost)
- ADR-0003 (one container per topic, the `topic` field decides the
  container)
- Supervisor meeting 2026-10-01: structured JSON-LD, natural language kept
  for the content
- JSON-LD 1.1: https://www.w3.org/TR/json-ld11/
- PROV-O: https://www.w3.org/TR/prov-o/
