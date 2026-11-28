---
summary: The full-text search of recall uses MiniSearch (MIT) with fuzzy 0.3, prefix matching and tags boosted, behind a search interface of our own in the memory library, so that the library can be replaced in one place; Orama is the named fallback if MiniSearch stays unmaintained, or if a later ADR allows vector search.
read_when:
  - Implementing the selection step of recall or the search before a write (ADR-0016, ADR-0017).
  - Changing or replacing the search library, or its settings.
  - Proposing vector search or embeddings.
---

# 0036. MiniSearch for the full-text search of recall

- Status: accepted, amended by ADR-0053
- Date: 2026-11-22
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #33 (the library; the latency question of #33 stays open)

## Context and problem statement

`recall` keeps nothing between requests. With few items it returns all
of them, with many it runs a full-text search over `content` and
`tags` in memory (ADR-0017); the search before a write uses the same
step (ADR-0016). Which library does the search is an open point of
ADR-0017 and ADR-0026 (#33); ADR-0026 names MiniSearch as the
candidate and asks for a health check. The `memory` library runs in
Node and in a browser (ADR-0027). The index is built anew for every
request, so building counts as much as searching.

## Decision drivers

- Quality on short team-memory items in English and German: word
  forms, typos, tags
- Time per request for building the index and searching once, up to a
  few thousand items
- Runs in Node and in a browser; no native module
- Health: releases, maintenance, adoption, licence (ADR-0026)
- Small and simple; easy to replace

## Considered options

1. MiniSearch 7.2.0
2. Orama 3.1.18
3. Fuse.js 7.5.0
4. FlexSearch 0.8.212
5. Lunr 2.3.9
6. SQLite full-text search: `sql.js` 1.17.0 (WASM) or `better-sqlite3`
   13.2.0 (native)
7. A BM25 search of our own

## Decision outcome

Chosen option: "Option 1", because it found the right item first most
often in the benchmark (10 to 11 of 12, mean reciprocal rank 0.88 to
0.92), took 13 ms per request at 3,000 items, has no dependencies, is
MIT-licensed and the smallest of the candidates.

- The selection step of ADR-0017 and the search before a write of
  ADR-0016 use MiniSearch.
- Settings: fields `content` and `tags`; `tags` boosted by 2; prefix
  matching on; fuzzy matching 0.3; terms lowercased with diacritics
  removed. (Amended by ADR-0053: prefix from 3 letters, fuzzy from 5
  letters by up to 2.)
- The `memory` library calls the search through an interface of its
  own, `search(items, query, limit)`, returning item identifiers in
  rank order. No other code imports MiniSearch, so replacing it is a
  change in one file.
- The exact version is pinned (ADR-0026).

### Consequences

- Good: the most first hits in the benchmark, fast enough per
  request, no dependencies; the open point of ADR-0017 and ADR-0026 on
  the library is settled.
- Bad: the lead is thin: 12 queries, the fuzzy setting was tuned on
  the same 12, and the next library is one query behind (10 against 9
  of 12).
- Good: the interface keeps the choice reversible.
- Bad: MiniSearch has had no release and no commit since 2025-09-16
  and one maintainer; a security fix may not come. This goes against
  the health rule for new dependencies in `AGENTS.md` (a recent
  release); it is accepted because the `search()` interface limits a
  replacement to one file.
- Bad: one more runtime dependency.

### Limits

- No library in the benchmark finds a German compound written apart
  ("Mittagessen" for "mittags essen"). Below the item count at which
  ADR-0017 switches to search, the model sees all items and finds such
  matches; above it they can be missed.
- The benchmark used synthetic items and 12 queries; it indicates, it
  does not prove (`spikes/search/README.md`).

### Later steps

- Switch to Orama (Option 2) behind the same interface. Conditions:
  MiniSearch has a security issue without a fix, or stays without a
  release while a Node.js or TypeScript upgrade breaks it; or a later
  ADR allows vector or hybrid search, which ADR-0017 rules out today
  ("no vector store and no embedding of items") and which Orama offers.

### Not verified

- Quality and speed on real items of the evaluation, and the item
  count at which search should replace returning all (#14).
- Known security advisories for MiniSearch 7.2.0: checked when the
  dependency is added (`npm audit`).

## Pros and cons of the options

### Option 1: MiniSearch

- Good: 10 to 11 of 12 at rank 1 and 11 of 12 in the top five with
  fuzzy 0.3 (10 of 12 with its default 0.2); 13 to 16 ms at 3,000
  items; 0 dependencies; MIT; 6.6 million downloads a week; synchronous
  and simple.
- Bad: no release or commit for 14 months; one maintainer.

### Option 2: Orama

- Good: 11 of 12 in the top five with tolerance 2 (9 of 12 with
  tolerance 1); actively maintained (release 2025-12, repository active
  until 2026-10), backed by a company; Apache-2.0; offers vector and
  hybrid search for a later step.
- Bad: 9 of 12 at rank 1, mean reciprocal rank 0.82; 21 to 30 ms at
  3,000 items; about three times the size of MiniSearch; features we do
  not use; the company's commercial focus is a cloud service (not
  needed for the library).

### Option 3: Fuse.js

- Good: very active (16 releases in 12 months), the most downloaded;
  good at typos in short strings.
- Bad: a fuzzy matcher for short strings, not a full-text ranker: no
  term weighting and no index, every search walks every text; 7 of 12
  at best with extended search, up to 65 ms (209 ms with the plain
  pattern) at 3,000 items; misses word forms and short terms. It may
  suit another task, such as finding a topic or contact by a mistyped
  name in the owner tool.

### Option 4: FlexSearch

- Good: designed for very large, long-lived indexes; 0 dependencies.
- Bad: 5 of 12 in the benchmark, with the configuration tried; building
  its index per request is its weak case; its API changed a lot in
  0.8; no release since 2025-09.

### Option 5: Lunr

- Good: 9 to 10 of 12 at 300 items; widely used.
- Bad: no release since 2020-08; quality and speed drop at 3,000 items
  (7 of 12, 42 ms).

### Option 6: SQLite full-text search

- Good: mature; BM25 with FTS5.
- Bad: `better-sqlite3` is native and does not run in a browser
  (ADR-0027); the standard build of `sql.js` has no FTS5, so no BM25,
  and FTS4 found 3 of 12 at up to 107 ms; a 672 kB WASM file.

### Option 7: Our own BM25

- Good: no dependency; fastest (4 ms at 3,000 items).
- Bad: 5 to 6 of 12 without stemming and fuzzy matching; adding them
  is work of our own to build and test.

## Links

- Issue #33; related #14 (evaluation)
- ADR-0016 (search before a write), ADR-0017 (selection, nothing
  kept, no embeddings), ADR-0026 (stack, health of dependencies),
  ADR-0027 (libraries run in a browser)
- Benchmark: `spikes/search/`
- MiniSearch: https://github.com/lucaong/minisearch
- Orama: https://github.com/oramasearch/orama
