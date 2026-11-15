---
summary: recall fetches the items fresh from the Pods on every request, selects among them in memory and keeps nothing afterwards, for the user's own items and for items of others alike; there is no index and no vector store; with few items it returns all of them, with many it runs a full-text search in memory; the model can narrow a search to topics and can never widen it; an index for the user's own items only is the noted next step once latency is measured.
read_when:
  - Building recall, the search before a write, or anything that caches or indexes memory items.
  - Adding or changing a parameter of recall.
  - Measuring or improving the latency of reading memory.
---

# 0011. Retrieval: fetch per request, select in memory, keep nothing

- Status: proposed
- Date: 2026-11-15
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #33

## Context and problem statement

`recall` reads memory from the user's own Pod and from containers
other owners granted (ADR-0005). A container listing returns URLs
only, and each item is a resource of its own (ADR-0003, ADR-0004), so
reading costs one request per item. How items are selected, and
whether anything is kept between requests, was not decided. The check
before a write (ADR-0010) needs the same selection for one topic of
the user's own Pod.

A copy of another owner's items on the reader's side lies outside the
ACL of that owner's Pod. If the owner revokes access, the Pod refuses
the next request, and the copy stays.

## Decision drivers

- A revocation takes effect for everything the system still holds
- No store that collects memory of several owners in one place
- Latency for a realistic number of items across several Pods
- Cost: an embedding model is a recurring cost or a local dependency
- Retrieval quality for the evaluation (#14)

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

Chosen: nothing is kept (Option 1), agreed by both students in #33 on
2026-11-11. The model can narrow a request to topics (Option 3), and
the user's own items are treated like all others in the prototype,
with an index for them as the noted next step (Lukas, 2026-11-15; for
Amelia to confirm).

### What recall does

1. It works out the containers. In the user's own Pod: the topic
   containers and `/memory/private/`. In the Pods of others: the
   containers that the grant directories of the session's agents
   list (ADR-0002, ADR-0007). Which Pods of others it asks is given
   by hand in the prototype (#32).
2. If the call names topics, it keeps only the containers of those
   topics.
3. It lists every container and fetches every item in it.
4. It drops items that are not valid: replaced or withdrawn
   (ADR-0010). The links needed for that are among the fetched items.
5. It selects. With few items it returns all of them, and the model
   picks what is relevant; this also finds paraphrases, which a
   full-text search misses. With many items it runs a full-text
   search over `content` and `tags` in memory and returns the best
   matches. The number at which it switches is not fixed here; it
   follows from the evaluation (#14).
6. It returns the result in the form ADR-0005 defines (own items and
   items of others apart, short form, limit) and discards everything
   it fetched.

### Nothing is kept

- No file, no database and no cache holds item content after a
  request ended. What was fetched lives in the memory of the process
  for the duration of that request.
- This holds for items of others and, in the prototype, for the
  user's own items as well. One way is simpler to build and to test
  than two.
- Logs carry no item content.
- A revocation is therefore effective with the next request. What a
  model already read stays in its context; no design can take that
  back (limitation stated in the report).
- There is no vector store and no embedding of items. Embedding every
  item on every request would be slow or would send memory content to
  one more service; keeping embeddings would be a copy.

### Narrowing to topics

- The tool is `recall(query, topics)`, with `topics` optional. Without
  it everything the session may read is searched.
- The parameter can only narrow. It selects among containers the
  session may read anyway and cannot add one. The rule of ADR-0005,
  that a setting which decides what is read is never reachable
  through a tool call, concerns what may be read: the role, and with
  it the agents a session signs in as. Choosing where to look inside
  that is left to the model, and a wrong choice finds less, never
  more.
- Topics are matched by the name of the container. Owners can name
  topics differently; a container of another owner whose name is not
  among the topics given is left out.

### The search before a write

- The check of ADR-0010 uses steps 3 to 5 on one topic container of
  the user's own Pod. With few items the LLM that decides sees all of
  them; with many it sees the best matches of the full-text search.
- A paraphrase among many items is not found and is stored a second
  time. To include in the test scenarios (#14).

### Next step, noted and not built: an index for the user's own items

- The argument for keeping nothing is the revocation, and it does not
  hold for the user's own items. Their Pod is usually the largest one
  a request reads.
- Condition: the latency measured on the local Solid server (#9, #12)
  is not acceptable for the user's own Pod.
- What it would need: a way to notice that an item was added,
  replaced or deleted by another device, for example from what a
  container listing says about its items (to verify on the chosen
  server, #12); a place for the index on the user's machine; and the
  rule that it never holds an item of another owner.
- Embeddings of the user's own items would then be possible as well,
  if duplicates by paraphrase turn out to matter.

### Consequences

- Good: no copy of another owner's memory outlives a request; a
  revocation needs no cleanup rule.
- Good: no store that gathers the memory of several people; the Pods
  stay the only place where memory lies.
- Good: one mechanism for reading, for the check before a write and
  for working out validity.
- Bad: latency grows with the number of items, one request per item,
  on every `recall` and every `remember`. Not measured yet. A
  fallback noted in #9, one file per topic, would contradict "one
  resource per item" (ADR-0004) and is not decided.
- Bad: every request puts load on the Solid servers of the owners
  whose containers it reads.
- Bad: with many items the full-text search misses paraphrases.
- Bad: with few items all of them enter the model's context. That is
  more text of other owners than a selected few (ADR-0005 marks it as
  data; the size limit there bounds it).
- Bad: a model that names the wrong topics finds nothing and does not
  notice.
- Bad: no reading without a connection to the Pods.
- Open: the number at which selection switches to full-text search,
  the default limit and the size limit (#14).
- Open: the latency measurement that #33 asks for; the issue stays
  open until it is made.
- Open: which library does the full-text search in memory; it follows
  from the stack (#5). An in-memory SQLite full-text index was
  proposed in #33.
- Open: how memory is loaded at the start of a session (#26).
- Not checked: whether the chosen Solid server offers a query of its
  own (Option 4).

## Pros and cons of the options

### Kept between requests, Option 1: nothing

- Good: revocation is effective at once; simplest; no second copy.
- Bad: slowest; one request per item every time.

### Kept between requests, Option 2: keyword index

- Good: fast.
- Bad: holds the text of other owners' items outside their ACL; needs
  a rule for removing them, and the reader learns of a revocation
  only when a request is refused.

### Kept between requests, Option 3: index with embeddings

- Good: finds paraphrases.
- Bad: everything of Option 2, plus an embedding model as a cost or a
  dependency, and memory content sent to it.

### Kept between requests, Option 4: query on the Solid server

- Good: nothing on the reader's side.
- Bad: depends on a feature of one server; not checked.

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

- Good: one mechanism.
- Bad: the largest Pod is read anew every time.

### Own items, Option 2: an index for the user's own items

- Good: faster where most items are.
- Bad: a second mechanism; has to notice changes from other devices.

## Links

- Issue #33 (proposal and agreement of 2026-11-11); related #9
  (latency), #12 (Solid server), #14 (evaluation), #5 (stack), #26
  (session start), #32 (which Pods a reader asks), #24 (use of Mem0)
- ADR-0002 (grant directories), ADR-0003 (topics as containers),
  ADR-0004 (one resource per item, `tags`), ADR-0005 (`recall`, what
  it returns, tool parameters), ADR-0007 (agents of a session),
  ADR-0010 (validity, check before a write)
