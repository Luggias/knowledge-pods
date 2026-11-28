---
summary: A search term matches by prefix only from 3 letters, and fuzzily only from 5 letters, then by up to 2 letters, so that no query the model sends makes the search of recall slow or memory-hungry the way short prefixes and long fuzzy terms did; amends the settings of ADR-0036.
read_when:
  - Changing the settings of the search behind recall or the check before a write.
  - Bounding the time or memory a query from the model may cost (#137).
---

# 0053. Bound the tolerance of each search term

- Status: accepted
- Date: 2026-11-28
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #33 (its latency question stays open); related #137

## Context and problem statement

ADR-0036 sets the search of `recall` to match every term by prefix and
fuzzily with 0.3. MiniSearch lets a term differ by
`Math.min(maxFuzzy, Math.round(length * fuzzy))` letters, with
`maxFuzzy` 6 by default: 1 letter for terms of 2 to 4 letters, 2 for 5
to 8, 3 for 9 to 11, up to 6 from 19 letters. The query comes from the
model, and the index is built anew per request (ADR-0017). In the
review of PR #155, 500 one-letter terms took 6 s and 1.6 GB at 5,000
items. A bound of 64 distinct terms followed (specification 1.4, PR
#171). It caps the number of terms, not the cost of each: a short term matched
by prefix meets a large part of the index, and a long term matched by
up to 6 letters meets many variants. Measured on 5,000 items from a
large word list, 47 terms of 20 letters, within the bound, took 1.4 s.

## Decision drivers

- A query from the model never makes `recall` slow or memory-hungry
  (#137), whatever its terms
- The quality ADR-0036 measured: 11 of 12 at 300 items, MRR 0.92
- Typing errors still found in words of normal length
- One place to change (the `search()` interface of ADR-0036)

## Considered options

1. As ADR-0036: prefix on every term, fuzzy 0.3, at most 6 letters
2. At most 2 letters (`maxFuzzy` 2), the rest as ADR-0036
3. Prefix from 3 letters; fuzzy from 5 letters, up to 2 letters
4. As Option 3, with fuzzy 0.2 (up to 1 letter for 5 to 7 letters)
5. Prefix from 3 letters, no fuzzy matching
6. Prefix from 4 letters; fuzzy as Option 3

## Decision outcome

Chosen option: "Option 3", because it keeps the quality of ADR-0036
on its benchmark and finds as many words with a typing error, while
the worst query within the bound costs about a seventh of the time
and half the memory: 196 ms and 77 MB against 1,437 ms and 159 MB, on
5,000 items from a large word list.

Amendment of ADR-0036. This ADR replaces one rule of ADR-0036, under
"Decision outcome":

> Settings: fields `content` and `tags`; `tags` boosted by 2; prefix
> matching on; fuzzy matching 0.3; terms lowercased with diacritics
> removed.

It now reads: fields `content` and `tags`; `tags` boosted by 2; a
term of 3 or more letters also matches words it begins, a shorter one
only whole words; a term of 5 or more letters also matches words that
differ from it by up to 2 letters (in MiniSearch: fuzzy 0.3 for these
terms, `maxFuzzy` 2), a shorter one none; terms lowercased with
diacritics removed. Every other rule of ADR-0036 stays.

### Consequences

- Good: the worst query within the bound of PR #171 fell
  from 1,437 ms (long terms) and 159 MB (short terms) to 196 ms and
  77 MB (64 common prefixes of 3 letters) in the measurement.
- Good: the 12 benchmark queries of ADR-0036 come out as before, and
  37 of 40 words with one letter changed are found, as before.
- Bad: the cost is cut, not removed. Common prefixes of 3 to 5 letters
  stay the most costly queries (196, 79 and 92 ms); Option 6 would
  remove the first at the cost of quality.
- Bad: a term of one or two letters no longer finds longer words ("ux"
  no longer finds "uxdesign") nor a word one letter off ("ux" no
  longer finds "ui").
- Bad: a word of 3 or 4 letters with a typing error is no longer found
  ("nutz" no longer finds "nuts"); a word of 4 letters missing its last
  letter is still found by prefix ("tes" finds "test"), one of 3
  letters is not ("ap" no longer finds "app").
- Bad: a word of 9 or more letters with 3 or more typing errors is no
  longer found ("inxerfaxx" no longer finds "interface").

### Limits

- Building the index is not bounded by this: at 5,000 items of 80
  words it took about 0.6 s per request in the review of PR #171,
  whatever the tolerance. That is the latency question of #33.
- The check before a write (ADR-0016, task 5.3) searches with an
  item's content, up to 8000 characters and about 2,000 terms; this
  ADR bounds the cost of each term there too, not their number (#137).
  A content of 8000 characters of common 3-letter prefixes took 596 ms
  and 188 MB under Option 3, 841 ms and 220 MB under ADR-0036.
- The bound of 64 terms (specification 1.4, PR #171) caps the number
  of terms of a `recall` query; this ADR caps the cost of each. Both
  together bound the search of `recall`.

### Not verified

- Quality and speed on real items (#117, the evaluation data); the
  measurement used generated items, 12 queries and one machine.

## Pros and cons of the options

The numbers come from `spikes/search/` (`variants.mjs`, `bench.mjs`,
`cost.mjs`, 2026-11-28, Node 26, macOS, arm64): quality on the 12
queries of ADR-0036 at 300 and 3,000 items; search time, median of
five runs after one to warm up, and the heap in use when the search
returns (a lower bound of its peak), for the worst queries within the
bound, on 5,000 items of 80 words drawn from `/usr/share/dict/words`
(179,115 distinct words in the items); and whether a word of an item
with one letter changed finds the item in the first 10 (40 cases).

### Option 1: as ADR-0036

- Good: 11/12 and MRR 0.92 at 300 items, 10/12 and 0.88 at 3,000;
  37 of 40 changed words found.
- Bad: 47 terms of 20 letters took 1,437 ms; 64 terms of one or two
  letters 462 ms and 159 MB; 64 prefixes of 3 letters 191 ms; a
  content of 8000 characters 841 ms and 220 MB. (A first draft of
  this ADR cited 2.3 s from a review; its source could not be found,
  so the measured figures stand in its place.)

### Option 2: at most 2 letters

- Good: quality as Option 1; 47 terms of 20 letters took 22 ms.
- Bad: 64 terms of one or two letters still took 509 ms and 159 MB:
  the prefix match is the cost there, not the fuzzy one.

### Option 3: prefix from 3, fuzzy from 5 up to 2 letters

- Good: quality as Option 1; 37 of 40 changed words found; terms of
  one or two letters cost nothing; 22 ms for 47 terms of 20 letters;
  34 to 42 ms for 64 words of 5 to 8 letters.
- Bad: 64 prefixes of 3 letters took 196 ms and 77 MB, of 4 letters
  79 ms, of 5 letters 92 ms; and the losses named under Consequences.

### Option 4: as Option 3 with fuzzy 0.2

- Good: 40 of 40 changed words found; 4 to 5 ms for 64 words of 5 to 7
  letters and 44 ms for 64 prefixes of 5, since these may differ by
  only 1 letter; otherwise the cost of Option 3.
- Bad: loses the question in a full sentence: 10/12 and MRR 0.85 at
  300 items, 0.83 at 3,000. ADR-0036 had chosen 0.3 over 0.2 for this
  reason.

### Option 5: no fuzzy matching

- Good: 1 ms or less for every query except prefixes (175 ms for 3
  letters, as Option 3).
- Bad: 10/12 and MRR 0.83; no word with a changed letter found (0 of
  40).

### Option 6: prefix from 4 letters

- Good: 64 prefixes of 3 letters cost nothing; the worst query, 64
  prefixes of 5 letters, took 87 ms and 44 MB; a content of 8000
  characters of 3-letter prefixes, the check before a write, 4 ms
  instead of 596 ms; 37 of 40 changed words found.
- Bad: loses the benchmark query of a short term ("ACL" for "ACLs"):
  10/12 and MRR 0.83 at 300 items, 9/12 and 0.79 at 3,000.
- Bad: short acronyms with a plural (ACLs, PRs, ADRs, APIs) are what a
  software team asks for. What it buys is mostly the check before a
  write (task 5.3), which does not exist yet; there, bounding the
  number of terms is the lever, as #171 did for the query. If 5.3
  shows that this is not enough, it can come back with real items
  (#117). (Amelia, review of PR #172.)

## Links

- Amends ADR-0036 (MiniSearch for the full-text search of recall)
- ADR-0017 (fetch per request, nothing kept), ADR-0016 (the check
  before a write)
- #137 (limit size and time of answers), #33 (latency), PR #155
  (review that found the cost), PR #171 (the bound of 64 terms and
  its review)
- `spikes/search/README.md`, section "Tolerance of MiniSearch"
