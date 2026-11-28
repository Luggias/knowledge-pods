# Spike: search library for `recall`

Evidence for ADR-0036 (#33). Throwaway code, not product code; it
decides nothing about the stack beyond what the ADR records.

ADR-0017 keeps nothing between requests, so the index is built anew for
every request and searched once. The benchmark measures exactly that:
build plus one query, per library, on synthetic team-memory items in
English and German, with distractors that share words with the targets.

- Corpus: 10 target items plus random distractors, 300 and 3,000 items.
- 12 queries, each with one correct item: paraphrase, word form,
  question, German compound, typo, tag only, plain, short term.
- Measured: hit@1, hit@5, mean reciprocal rank (MRR), median and maximum
  time per request (build and search).
- Libraries at pinned versions (`package.json`), installed without
  install scripts.

## Run

Node 20 or later.

```bash
cd spikes/search
npm install --ignore-scripts
node bench.mjs .
```

`node bench.mjs . MiniSearch` runs one library. Settings as tuned for
the ADR, each overridable: MiniSearch `fuzzy` 0.3 (`FUZ`), Orama
`tolerance` 2 (`TOL`), Fuse.js extended search (`FUSE_EXT=0` turns it
off).

## Results (2026-11-22, Node 25.4, macOS, arm64)

| Library | N | hit@1 | hit@5 | MRR | Median | Max |
|---|---|---|---|---|---|---|
| MiniSearch 7.2.0 (fuzzy 0.3) | 300 | 11/12 | 11/12 | 0.92 | 1.5 ms | 3.4 ms |
| | 3,000 | 10/12 | 11/12 | 0.88 | 13.4 ms | 15.7 ms |
| Orama 3.1.18 (tolerance 2) | 300 | 9/12 | 11/12 | 0.82 | 2.5 ms | 8.1 ms |
| | 3,000 | 9/12 | 11/12 | 0.82 | 20.6 ms | 30.4 ms |
| Lunr 2.3.9 | 300 | 9/12 | 10/12 | 0.79 | 4.4 ms | 7.7 ms |
| | 3,000 | 7/12 | 9/12 | 0.65 | 42.4 ms | 44.9 ms |
| Fuse.js 7.5.0 (extended) | 300 | 7/12 | 9/12 | 0.65 | 3.3 ms | 7.4 ms |
| | 3,000 | 7/12 | 7/12 | 0.58 | 33 ms | 65.1 ms |
| Own BM25, no stemming | 300 | 5/12 | 7/12 | 0.48 | 0.5 ms | 1.4 ms |
| | 3,000 | 5/12 | 6/12 | 0.46 | 4.3 ms | 7.3 ms |
| FlexSearch 0.8.212 | 300 | 5/12 | 6/12 | 0.46 | 2.3 ms | 3.8 ms |
| | 3,000 | 5/12 | 5/12 | 0.42 | 21.5 ms | 23.7 ms |
| sql.js 1.17.0 (FTS4) | 300 | 3/12 | 5/12 | 0.35 | 11.5 ms | 35.4 ms |
| | 3,000 | 3/12 | 3/12 | 0.26 | 95.9 ms | 107.3 ms |

With their default settings MiniSearch (fuzzy 0.2) reached 10/12 and
MRR 0.83 to 0.85, Orama (tolerance 1) 9/12 and 0.75, Fuse.js (plain
pattern) 5 to 6 of 12 with up to 209 ms.

Findings:

- No library finds a German compound written apart ("Mittagessen" for
  "mittags essen"); questions in full sentences fail without fuzzy
  matching. ADR-0017 covers this: with few items the model sees all
  of them.
- The standard build of sql.js has no FTS5, hence no BM25 ranking; its
  WASM file is 672 kB.
- `better-sqlite3` was not run: it is native and does not run in a
  browser, which the `memory` library must (ADR-0027).

Limits: synthetic data and 12 queries; every adapter is configured
reasonably, not tuned to its best (FlexSearch in particular may do
better with another configuration). The numbers are an indication,
not a proof.

Maintenance on 2026-11-22 (npm registry, GitHub): MiniSearch last
release 2025-09-16, no commit since; Orama last release 2025-12-19,
repository active until 2026-10; Fuse.js 16 releases in 12 months;
Lunr last release 2020-08-19; FlexSearch last release 2025-09-06.

## Tolerance of MiniSearch (2026-11-28, #33, #137)

How much a term may match decides both quality and cost: a short
term matched by prefix meets a large part of the index, and a long
term matched fuzzily meets many variants. MiniSearch lets a term
differ by `Math.min(maxFuzzy, Math.round(length * fuzzy))` letters,
with `maxFuzzy` 6 by default. `variants.mjs` names six settings;
`VARIANT=<name> node bench.mjs . MiniSearch` runs the quality
benchmark above with one of them (an unknown name stops it), and
`node --expose-gc --max-old-space-size=8000 cost.mjs` measures the
worst queries within the bound of 64 distinct terms and 1000
characters proposed in PR #171, and a content of 8000 characters as
the check before a write would search with, on 5,000 items of 80 words
drawn from the system's word list (`/usr/share/dict/words`, macOS;
179,115 distinct words in the items): search time, median of five runs
after one to warm up, and the heap in use when the search returns,
against the heap after a collection before it (a lower bound of the
peak, since garbage collected during the search is not counted); the
index is built before.

| Variant | Quality (300 / 3,000 items) | Worst query within the bound | Prefixes of 3 / 4 / 5 | 47 terms of 20 letters | Content of 8000 characters | Changed word found |
|---|---|---|---|---|---|---|
| `now`: prefix, fuzzy 0.3 (ADR-0036) | 11/12, MRR 0.92 / 10/12, 0.88 | 1,437 ms (47 of 20 letters); 462 ms, 159 MB (64 of 1 or 2 letters) | 191 / 83 / 89 ms | 1,437 ms | 841 ms, 220 MB | 37/40 |
| `max2`: as `now`, at most 2 letters | same | 509 ms, 159 MB (64 of 1 or 2 letters) | 195 / 77 / 82 ms | 22 ms | 835 ms, 220 MB | 37/40 |
| `from5at02`: prefix from 3 letters, fuzzy 0.2 from 5, at most 2 | 10/12, MRR 0.85 / 10/12, 0.83 | 198 ms, 77 MB (prefixes of 3) | 198 / 74 / 44 ms | 22 ms | 594 ms, 188 MB | 40/40 |
| `from5`: prefix from 3 letters, fuzzy 0.3 from 5, at most 2 | same as `now` | 196 ms, 77 MB (prefixes of 3) | 196 / 79 / 92 ms | 22 ms | 596 ms, 188 MB | 37/40 |
| `prefix4`: prefix from 4 letters, fuzzy as `from5` | 10/12, MRR 0.83 / 9/12, 0.79 | 87 ms, 44 MB (prefixes of 5) | 0 / 76 / 87 ms | 23 ms | 4 ms, 3 MB | 37/40 |
| `noFuzzy`: prefix from 3 letters, no fuzzy | 10/12, MRR 0.83 / 10/12, 0.83 | 175 ms, 77 MB (prefixes of 3) | 175 / 72 / 44 ms | 0 ms | 589 ms, 188 MB | 0/40 |

Findings:

- Short terms cost through the prefix match, long ones through the
  fuzzy match. `from5` keeps the quality of `now` on the 12 queries
  and its typo rate, with the worst query at about a seventh of the
  time and half the memory; common prefixes of 3 to 5 letters remain
  the most costly queries.
- `prefix4` removes the cost of 3-letter prefixes, also in an item's
  content searched by the check before a write, but loses the query of
  a short term ("ACL" for "ACLs"); `from5at02` finds every changed
  word but loses the question in a full sentence; `noFuzzy` finds no
  changed word.
- Building the index is not part of these numbers: about 0.6 s per
  request at this size, whatever the tolerance; that is the latency
  question of #33.
- A first run on 2026-11-28 used a random generator that repeated
  after about 10,000 numbers, so the items held only 13,994 distinct
  words and the numbers were far too low; the review of the ADR found
  it. `bench.mjs` has the same generator, which matters less there,
  since its distractors draw from 32 words.

Limits: generated items and one machine (macOS, arm64, Node 26); the
typo test changes one letter of one word; real items are not measured.
