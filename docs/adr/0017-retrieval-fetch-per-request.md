---
summary: recall fetches the items fresh from the Pods on every request, selects among them in memory and keeps nothing afterwards, for the user's own items and for items of others alike; there is no index and no vector store; with few items it returns all of them, with many it runs a full-text search; the model can narrow a search to topics and can never widen it.
read_when:
  - Building recall, the search before a write, or anything that caches or indexes memory items.
  - Adding or changing a parameter of recall.
  - Measuring or improving the latency of reading memory.
---

# 0017. Retrieval: fetch per request, select in memory, keep nothing

- Status: accepted
- Date: 2026-11-15
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #33

## Context and problem statement

`recall` reads memory from the user's own Pod and from containers
other owners granted (ADR-0012). A container listing returns addresses
only, and each item is a resource of its own (ADR-0002, ADR-0011), so
reading costs one request per item. The check before a write
(ADR-0016) needs the same selection for one topic of the user's own
Pod.

A copy of another owner's items on the reader's side lies outside the
ACL of that owner's Pod. If the owner revokes access, the Pod refuses
the next request, and the copy stays.

## Decision drivers

- A revocation takes effect for everything the system still holds
- No store that collects memory of several owners in one place
- Latency for a realistic number of items across several Pods
- Cost: an embedding model is a recurring cost or a local dependency
- Quality of retrieval for the evaluation

## Considered options

What is kept between requests:

1. Nothing: fetch the items on every request and select in memory
2. A keyword index in the memory server, refreshed from listings
3. An index with embeddings
4. A query on the Solid server, if the server offers one

Which containers a request covers:

1. Everything the session may read
2. The memory server assigns the query to topics with an LLM call
3. The model can name topics as an optional parameter

Whether the user's own items are treated differently:

1. No: one way for everything
2. An index for the user's own items only

## Decision outcome

Chosen: nothing is kept (Option 1); the model can narrow a request to
topics (Option 3); the user's own items are treated like all others
(Option 1).

What `recall(query, topics)` does:

1. It works out the containers. In the user's own Pod: the topic
   containers and `/memory/private/`. In the Pods of others: the
   containers that the grant directories of the session's agents list
   (ADR-0004, ADR-0005).
2. If the call names topics, it keeps only the containers of those
   topics.
3. It lists every container and fetches every item in it.
4. It drops items that are not valid: replaced or withdrawn
   (ADR-0016). The links needed for that are among the fetched items.
5. It selects. With few items it returns all of them, and the model
   picks what is relevant; this also finds paraphrases, which a
   full-text search misses. With many items it runs a full-text search
   over `content` and `tags` in memory and returns the best matches.
6. It returns the result in the form ADR-0012 defines and discards
   everything it fetched.

Nothing is kept:

- No file, no database and no cache holds item content after a request
  ended. What was fetched lives in the memory of the process for the
  duration of that request.
- This holds for items of others and for the user's own items.
- Logs carry no item content.
- There is no vector store and no embedding of items.

Narrowing to topics:

- `topics` is optional. Without it, everything the session may read
  is searched.
- The parameter can only narrow. It selects among containers the
  session may read anyway and cannot add one. It is therefore not a
  setting that decides what is read (ADR-0012): a wrong choice finds
  less, never more.
- Topics are matched by the name of the container. A container of
  another owner whose name is not among the topics given is left out.

The search before a write:

- The check of ADR-0016 uses steps 3 to 5 on one topic container of
  the user's own Pod. With few items the LLM that decides sees all of
  them; with many it sees the best matches of the full-text search.

### Consequences

- Good: no copy of another owner's memory outlives a request. A
  revocation is effective with the next request and needs no rule for
  cleaning up.
- Good: no store gathers the memory of several people; the Pods stay
  the only place where memory lies.
- Good: one mechanism for reading, for the check before a write and
  for working out validity.
- Bad: latency grows with the number of items, one request per item,
  on every `recall` and every `remember`.
- Bad: every request puts load on the Solid servers of the owners
  whose containers it reads.
- Bad: with few items all of them enter the model's context. That is
  more text of other owners than a selected few; the size limit of
  ADR-0012 bounds it.
- Bad: no reading without a connection to the Pods.

### Limits

- What a model already read stays in its context after a revocation.
  No design can take that back.
- With many items the full-text search misses paraphrases. In the
  check before a write a paraphrase is then stored a second time.
- A model that names the wrong topics finds nothing and does not
  notice. Owners can name topics differently.

### Later steps

- An index for the user's own items only. The argument for keeping
  nothing is the revocation, and it does not hold for the user's own
  items; their Pod is usually the largest one a request reads.
  Condition: the measured latency is not acceptable for the user's own
  Pod. It would need a way to notice that an item was added, replaced
  or deleted from another device, for example from what a container
  listing says about its items (to verify, #70), a place for the
  index on the user's machine, and the rule that it never holds an
  item of another owner. Embeddings of the user's own items would
  then be possible as well.

### Open points

- The number of items at which selection switches to full-text
  search, the default limit and the size limit (#14).
- Which library does the full-text search in memory; it follows from
  the stack. An in-memory SQLite full-text index was proposed
  (settled: ADR-0036, MiniSearch).
- What to do if the measured latency is not acceptable for items of
  others. One file per topic was noted as a fallback; it would
  contradict one resource per item (ADR-0011) (#33).
- Which Pods of others a reader asks, beyond entering them by hand
  (#32).

### Not verified

- Measured with the spikes in `spikes/css/` (#43), one Pod: locally
  100 items in 0.25 to 0.5 s and 500 items in 2.4 to 3.7 s; on the
  hosted server 100 items in 2.6 s in parallel and 6.2 s one by one.
  Not yet measured: reading across two Pods (#33, #70).
- Whether the chosen Solid server offers a query of its own
  (Option 4) (#70).

## Pros and cons of the options

### Kept between requests, Option 1: nothing

- Good: a revocation is effective at once; simplest; no second copy.
- Bad: slowest; one request per item every time.

### Kept between requests, Option 2: keyword index

- Good: fast.
- Bad: holds the text of other owners' items outside their ACL; needs
  a rule for removing them, and the reader learns of a revocation only
  when a request is refused.

### Kept between requests, Option 3: index with embeddings

- Good: finds paraphrases.
- Bad: everything of Option 2, plus an embedding model as a cost or a
  dependency, and memory content sent to it. Embedding every item on
  every request instead would be slow.

### Kept between requests, Option 4: query on the Solid server

- Good: nothing on the reader's side.
- Bad: depends on a feature of one server.

### Containers, Option 1: everything the session may read

- Good: complete; no parameter.
- Bad: every request reads every item.

### Containers, Option 2: the memory server assigns topics

- Good: the model needs to know nothing about topics.
- Bad: an LLM call per `recall`; a wrong assignment finds nothing.

### Containers, Option 3: topics as an optional parameter

- Good: no extra call; the model knows what it is looking for.
- Bad: a wrong choice finds nothing; topic names differ between
  owners.

### Own items, Option 1: one way for everything

- Good: one mechanism to build and to test.
- Bad: the largest Pod is read anew every time.

### Own items, Option 2: an index for the user's own items

- Good: faster where most items are.
- Bad: a second mechanism; has to notice changes from other devices.

## Links

- Issue #33; related #9 (latency), #12 (Solid server), #14
  (evaluation), #5 (stack), #32 (which Pods a reader asks)
- ADR-0002 (topics as containers), ADR-0004 (grant directories),
  ADR-0005 (agents of a session), ADR-0011 (one resource per item,
  `tags`), ADR-0012 (`recall`, what it returns, parameters), ADR-0016
  (validity, check before a write)
