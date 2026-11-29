---
summary: remember splits what it is given into single facts, classifies each with the memory server's own LLM call and writes each as an item into the caller's own Pod; promote moves an own item to a named topic under the same checks; with a Project Pod, remember can name it as a target and promote copies into it.
read_when:
  - Changing what remember or promote do, or adding a place memory can be written to.
  - Changing who splits or classifies an item, or the LLM used for it.
  - Writing into the Project Pod.
---

# 0013. Write path: remember and promote

- Status: accepted, amended by ADR-0030 and ADR-0032
- Date: 2026-11-15
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #11

## Context and problem statement

ADR-0012 names the tools an agent calls. This ADR says what the two
writing tools do. Three questions have to be answered. Where does a
new item go, in particular when personal memory and team memory exist
side by side (ADR-0001)? Who turns what a model passes into single
facts? And who assigns topic and sensitivity, on which every rule for
sharing depends (ADR-0002, ADR-0014)?

## Decision drivers

- Nothing reaches other readers by accident; a write into memory that
  others read or own is hard to take back
- The same input is treated the same way in every harness
- Topic and sensitivity are right per fact
- Each fact is stored once within a Pod
- Works without a harness, through the CLI, for the evaluation
- Free tiers first; no recurring cost without explicit approval

## Considered options

Where a write goes:

1. An explicit scope parameter: the calling model chooses personal or
   team on every call
2. The classification decides the destination, team memory included
3. Two steps: `remember` writes into the caller's own Pod; a separate
   `promote` passes an item on
4. Jointly writable memory that every member's agent edits in place

Who splits content into single facts:

1. The calling model; the tool asks for one fact per call
2. The memory server

Who classifies an item:

1. The memory server calls an LLM itself, through a configurable
   endpoint
2. MCP sampling: the memory server asks the harness's model
3. The calling model passes topic and sensitivity as parameters; the
   memory server only validates them

## Decision outcome

Chosen: two steps (where a write goes, Option 3), combined with a named
target for the Project Pod; the memory server splits (Option 2) and
classifies with its own LLM call (Option 1).

### remember(content)

The model calls it on its own judgement from the tool description, or
because the user asked. The memory server then:

   (Amended by ADR-0032: before this step, the content is checked for
   secrets; on a match nothing below runs.)
1. splits the content into single facts and classifies each: one
   topic from the owner's list (ADR-0002), a sensitivity and a
   confidence, and the remaining fields of ADR-0011. Both happen in
   one LLM call. Every fact becomes an item of its own, and the steps
   below run once per fact;
2. checks whether a similar item exists in that topic and decides to
   add, to replace or to do nothing (ADR-0016);
3. builds the item with its provenance (ADR-0011);
4. chooses the container: the container of the topic, or
   `/memory/private/` if the item has to be held back (ADR-0014);
5. writes the item into the caller's own Pod.

It returns, for every fact, the identifier of the item, what happened
(added, replaced, unchanged) and whether the item was held back.

The memory server sees only what the model passes as `content`, not
the conversation.

### promote(item, target)

Passes one existing item on. `item` is an item in the caller's own
Pod; items of other owners cannot be promoted. `target` is a container.

- With a topic container of the caller's own Pod as the target, the
  item is moved there (ADR-0016 says how a move is made). This is how
  a user has an item filed under another topic from the conversation.
- `promote` passes the same checks as `remember`: if the target has
  readers and the item meets a rule for confirmation, it is held back
  and the user is asked (ADR-0014, ADR-0015). It has no rights that
  `remember` lacks, and it is not the way a confirmation is given.
- An item in `/memory/private/` lies there because the owner put it
  there, declined it or has not answered yet. A `promote` from there
  into a topic with readers therefore always asks the owner, whatever
  the four rules say: an estimate must not overrule the owner.
- An item marked as declined cannot be promoted. The memory server
  refuses the call; only the owner releases such an item, in the owner
  tool (ADR-0015).

### Classification

- The memory server classifies with its own LLM call. The harness's
  model is not involved, so the same content gets the same treatment
  whether `remember` is called from Claude Code, Codex, another MCP
  client or the CLI.
- Endpoint, model and key are configuration of the memory server,
  documented in `.env.example`. A user can point it at a hosted model
  or at a model that runs locally.
- The result is validated in code. A topic that is not in the owner's
  list, a close call between topics, or an output that cannot be
  parsed counts as an uncertain classification, and the item is held
  back (ADR-0014).

### With a Project Pod

In stage 2 of ADR-0001 the Project Pod is one more place to write to.

- `remember(content, target)` takes an optional target. If the target
  is a container in the Project Pod, the item is written there
  directly and no copy is kept in the caller's own Pod: a fact that
  belongs to the team from the start has one place. Without a target
  nothing changes.
- The target is never derived from the classification; the caller has
  to name it.
- `promote` with a target in the Project Pod copies the item. The copy
  names the promoting agent as its author and the original item as
  its source; the original stays in the member's Pod. (Amended by
  ADR-0030: the copy names no source.)
- Every write into the Project Pod is confirmed by the user
  (ADR-0014).

### Consequences

- Good: who may read an item does not depend on which harness wrote
  it. Agents on different models share memory under the same rules.
- Good: topic and sensitivity are assigned per fact. "I eat
  vegetarian, and my brother has diabetes" becomes two items; as one
  item, either the harmless half would be held back or the sensitive
  half would go out with it.
- Good: team memory never receives an item as a side effect of
  classification; the Project Pod is reached only through a named
  target and the user's confirmation.
- Good: the step from the prototype to the Project Pod adds a target
  to both tools; the tools, the classification and the checks stay
  the same.
- Good: the evaluation can run through the CLI with a fixed
  classifier.
- Bad: a recurring cost per `remember`, and a key to manage.
- Bad: memory content is sent to one more LLM provider than the
  conversation already involves. A model that runs locally avoids
  this.
- Bad: one `remember` can write several items and ask about several
  of them.
- Bad: with a named target the model chooses where a fact goes. A
  wrong choice is caught only by the confirmation.
- Bad: a copy in the Project Pod does not follow later changes of the
  original.

### Limits

- Classification is an estimate whoever makes it. This ADR decides who
  controls the estimate, the owner's memory server, not that it is
  correct.
- Splitting is one more thing the LLM call can get wrong: it can cut a
  fact in two, merge two, or drop one.

### Open points

- The provider and the model for classification. They follow the stack
  decision. A provider with a free tier is tried first; a paid
  provider is a recurring cost and needs the students' explicit
  approval before it is introduced (#67). Decided by ADR-0056
  (a note on acceptance; this ADR's rules are unchanged).
- How Mem0 is used beyond its approach to writing (#24).

## Pros and cons of the options

### Where a write goes, Option 1: explicit scope parameter

- Good: simple; one tool. Mem0 scopes memory this way: every call
  passes identifiers (`user_id`, `agent_id`, `app_id`, `run_id`) that
  decide where a memory belongs and where a search looks (Mem0
  documentation, "Add Memory").
- Bad: the model decides on every call; one wrong argument puts a
  private item into team memory.

### Where a write goes, Option 2: classification decides everything

- Good: no extra step for the user or the model.
- Bad: an estimate decides about a write into memory others own.

### Where a write goes, Option 3: remember, then promote

- Good: private by default, passing on is explicit; close to a pull
  request, and to Collaborative Memory, which keeps private and shared
  memory apart, records the provenance of every fragment and applies a
  write policy to what enters shared memory (Rezazadeh et al. 2025,
  sections 3.2 and 3.4). There the write policy transforms content,
  for example by redacting it; it does not decide who may write.
- Bad: an extra tool and an extra step. As the only way into the
  Project Pod it would mean two calls and two copies for every team
  fact; the copies drift apart, and a reader who may read both places
  finds the fact twice. Hence the named target.

### Where a write goes, Option 4: jointly writable memory

- Good: one shared state, as with memory blocks attached to several
  agents in Letta: an edit by one agent is seen by all.
- Bad: needs the conflict handling ADR-0001 avoids; no owner per item.
  Letta shows the cost: a block has no owner and no per-agent rights,
  concurrent rewrites lose updates (last write wins), and its
  documentation advises designating one agent as owner by convention.
  Letta itself no longer recommends shared blocks for new work.

### Who splits, Option 1: the calling model

- Good: nothing to build.
- Bad: a sentence with two facts gets one topic and one sensitivity;
  the result depends on the harness.

### Who splits, Option 2: the memory server

- Good: the rules for sharing apply per fact, the same way in every
  harness.
- Bad: a more demanding LLM call; several items per call.

### Who classifies, Option 1: the memory server's own LLM call

- Good: the same treatment in every harness; works from the CLI.
- Bad: a cost per call, a key, one more provider that sees content.

### Who classifies, Option 2: MCP sampling

- Good: no key of our own and no extra cost; the model the user
  already uses.
- Bad: depends on the client supporting sampling, which is not
  verified (#26); the CLI has no client to sample from, so a second
  way would be needed anyway; the model that classifies differs per
  harness.

### Who classifies, Option 3: the calling model passes the values

- Good: no further LLM call.
- Bad: the same sentence can land in different topics depending on
  the harness, and with it who may read it; text in the conversation
  can steer the values.

Whether `promote` belongs in the prototype was considered. Without a
Project Pod its first purpose, moving a held-back item after a
confirmation, is done by the memory server and the owner tool
(ADR-0015). Dropping it until the Project Pod exists would leave two
tools, but the user could then have nothing filed under another topic
from the conversation, and the set of tools would change between the
stages. It stays, with the job defined above.

## Links

- Issue #11; related #5 (stack, LLM provider), #24 (use of Mem0), #14
  (evaluation), #17 (comparison with other memory systems)
- ADR-0001 (stages of team memory), ADR-0002 (topics), ADR-0011 (item
  format), ADR-0012 (tools), ADR-0014 (when an item is held back),
  ADR-0015 (confirmation), ADR-0016 (check before a write, moving)
- Model Context Protocol, sampling:
  https://modelcontextprotocol.io/specification
- Chhikara et al. 2025, Mem0, arXiv:2504.19413
- Rezazadeh et al. 2025, Collaborative Memory, arXiv:2505.18279
- Mem0 documentation, "Add Memory":
  https://docs.mem0.ai/core-concepts/memory-operations/add
- Letta documentation, memory blocks and shared memory (v1 SDK):
  https://docs.letta.com/v1-sdk/memory/shared-memory/
- Sources checked on 2026-11-17 (#17).
