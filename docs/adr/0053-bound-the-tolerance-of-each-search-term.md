---
summary: A search term matches by prefix only from 3 letters and fuzzily only from 5 letters, by 30 percent of its letters but at most 2, so that neither a flood of short terms nor a few long ones makes the search of recall slow; amends the settings of ADR-0036.
read_when:
  - Changing the settings of the search behind recall or the check before a write.
  - Bounding the time or memory a query from the model may cost (#137).
---

# 0053. Bound the tolerance of each search term

- Status: proposed
- Date: 2026-11-28
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #137

## Context and problem statement

ADR-0036 sets the search of `recall` to match every term by prefix and
fuzzily by 30 percent of its letters. MiniSearch then lets a term
differ by up to 6 letters (its default `maxFuzzy`). The query comes
from the model, and the index is built anew per request (ADR-0017).
In the review of PR #155, 500 one-letter terms took 6 s and 1.6 GB at
5,000 items; a bound of 64 distinct terms followed (specification
1.4, PR #171). Its review showed that the bound caps the number of
terms, not the cost of each: a one-letter term matched by prefix
meets a large part of the index, and a term of 20 letters matched by
up to 6 letters meets many variants. With a large vocabulary, 47
accepted terms of 20 letters took longer than 345 short terms the
bound refuses.

## Decision drivers

- A query from the model never makes `recall` slow or memory-hungry
  (#137), whatever its terms
- The quality ADR-0036 measured: 11 of 12 at 300 items, MRR 0.92
- Typing errors still found in words of normal length
- One place to change (the `search()` interface of ADR-0036)

## Considered options

1. As ADR-0036: prefix on every term, fuzzy 0.3, at most 6 letters
2. At most 2 letters (`maxFuzzy` 2), the rest as ADR-0036
3. Prefix from 3 letters, fuzzy 0.3 from 5 letters, at most 2
4. As Option 3 with fuzzy 0.2
5. Prefix from 3 letters, no fuzzy matching

## Decision outcome

Chosen option: "Option 3", because it keeps the quality of ADR-0036
on its benchmark and bounds both causes of cost: the worst accepted
queries fell from 228 and 124 ms to 0 and 6 ms of search time on
5,000 items from a large word list.

- A term of the query matches by prefix only when it has 3 or more
  letters; a shorter term matches whole words only.
- A term matches fuzzily only when it has 5 or more letters, by 30
  percent of its letters, at most 2.
- These replace "prefix matching on; fuzzy matching 0.3" of ADR-0036;
  every other setting of ADR-0036 stays.

Amendment of ADR-0036. This ADR replaces one rule of ADR-0036, under
"Decision outcome":

> Settings: fields `content` and `tags`; `tags` boosted by 2; prefix
> matching on; fuzzy matching 0.3; terms lowercased with diacritics
> removed.

It now reads: fields `content` and `tags`; `tags` boosted by 2;
prefix matching for terms of 3 or more letters; fuzzy matching 0.3
for terms of 5 or more letters, at most 2 letters; terms lowercased
with diacritics removed.

### Consequences

- Good: no accepted query costs more than a few milliseconds of
  search in the measurement; the bound of 64 terms and this setting
  together cap both the number and the cost of terms.
- Good: the 12 benchmark queries of ADR-0036 come out as before,
  and a word with one letter changed is found as often as before.
- Bad: a term of one or two letters no longer finds longer words ("ux"
  no longer finds "uxdesign"), and a word of 3 or 4 letters with a
  typing error is not found.
- Bad: a word of 10 or more letters with 3 typing errors is no longer
  found.

### Limits

- Building the index is not bounded by this: at 5,000 items of 80
  words it took about 0.6 s per request in the review of PR #171,
  whatever the tolerance. That is the latency question of #33.
- The check before a write (ADR-0016, task 5.3) searches with an
  item's content, up to 8000 characters; this ADR bounds the cost of
  each term there too, not their number (#137).

### Not verified

- Quality and speed on real items (#14, as in ADR-0036); the
  measurement used generated items, 12 queries and one machine.

## Pros and cons of the options

The numbers come from `spikes/search/` (`variants.mjs`, `bench.mjs`,
`cost.mjs`, 2026-11-28): quality on the 12 queries of ADR-0036 at
300 and 3,000 items; search time of the worst accepted queries on
5,000 items of 80 words from `/usr/share/dict/words`; and whether a
word of an item with one letter changed finds the item in the first
10 (40 cases).

### Option 1: as ADR-0036

- Good: 11/12 and MRR 0.92 at 300 items, 10/12 and 0.88 at 3,000;
  15 of 40 changed words found.
- Bad: 64 short terms took 228 ms and 47 terms of 20 letters 124 ms;
  with a larger index in the review of PR #171, up to 2.3 s.

### Option 2: at most 2 letters

- Good: quality as Option 1; 47 terms of 20 letters took 7 ms.
- Bad: 64 short terms still took 197 ms: the prefix match is the cost
  there, not the fuzzy one.

### Option 3: prefix from 3, fuzzy 0.3 from 5, at most 2

- Good: quality as Option 1; 0 ms for 64 short terms, 6 ms for 47
  terms of 20 letters, 9 ms for 64 words of 8 letters; 15 of 40
  changed words found.
- Bad: the losses named under Consequences.

### Option 4: as Option 3 with fuzzy 0.2

- Good: the same cost as Option 3.
- Bad: loses the question in a full sentence: 10/12 and MRR 0.85 at
  300 items. ADR-0036 had chosen 0.3 over 0.2 for this reason.

### Option 5: no fuzzy matching

- Good: no measurable search time.
- Bad: 10/12 and MRR 0.83; no word with a changed letter found (0 of
  40).

## Links

- Amends ADR-0036 (MiniSearch for the full-text search of recall)
- ADR-0017 (fetch per request, nothing kept), ADR-0016 (the check
  before a write)
- #137 (limit size and time of answers), #33 (latency), PR #155
  (review that found the cost), PR #171 (the bound of 64 terms and
  its review)
- `spikes/search/README.md`, section "Tolerance of MiniSearch"
