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
