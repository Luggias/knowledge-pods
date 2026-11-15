---
summary: remember classifies an item and writes it into the caller's own Pod, or in stage 2 directly into the Project Pod when that target is named; promote passes an existing item on; every write into the Project Pod is confirmed by the user; the memory server classifies with its own LLM call; confirmation is asked from the user directly (MCP elicitation), never taken from the model.
read_when:
  - Implementing or changing remember or promote.
  - Deciding where a new memory item is written or how it reaches others.
  - Changing who classifies an item or which LLM endpoint is used.
  - Changing when or how the user is asked to confirm.
---

# 0006. Write path: remember, promote, classification and confirmation

- Status: proposed
- Date: 2026-11-10
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: none of its own yet; refines #11, touches #10

## Context and problem statement

ADR-0005 names the tools an agent calls but not what they do. Three
questions were open. Where does a new item go, in particular when
personal memory and team memory exist side by side (ADR-0001)? Who
assigns topic and sensitivity, on which every access rule depends
(ADR-0003)? And how does the user confirm when a rule says "ask", so
that the confirmation is more than an instruction to the model?

## Decision drivers

- Privacy and access rules are enforced in code, not only in prompts
- Nothing reaches other readers by accident; a write into memory that
  others read or own is hard to take back
- The same input is treated the same way in every harness
- Each fact is stored once within a Pod (ADR-0003)
- Works without a harness, through the CLI, for the evaluation
  (ADR-0005)
- Free tiers first; no recurring cost without explicit approval

## Considered options

Where a write goes:

1. Explicit scope parameter, `remember(content, scope)`: the calling
   model chooses personal or team on every call
2. Classification decides everything: the topic determines the
   destination, team memory included
3. Two steps: `remember` always writes into the caller's own Pod; a
   separate `promote` passes an item on
4. Jointly writable memory that every member's agent edits in place

Who classifies an item (topic, sensitivity, confidence):

1. The memory server calls an LLM itself, through a configurable
   endpoint
2. MCP sampling: the memory server asks the harness's model
3. The calling model passes topic and sensitivity as tool parameters;
   the memory server only validates them

How the user's confirmation is obtained:

1. Through the model: the tool returns "ask the user", the model asks
   and calls the tool again stating that the user agreed
2. Directly: the memory server asks the user through the MCP client
   (elicitation), bypassing the model

## Decision outcome

Where a write goes: "Option 3" in the prototype; in stage 2 of ADR-0001
it is combined with a named target (Option 1) for writes into the
Project Pod. Who classifies: "Option 1". How the confirmation is
obtained: "Option 2".

### remember(content)

Called by the model in the harness, on its own judgement from the tool
description or because the user asked. The memory server then:

1. classifies the content: one topic from the owner's topic list, a
   sensitivity and a confidence, plus the remaining fields of ADR-0004;
2. builds the item as JSON-LD with its provenance (ADR-0004);
3. chooses the container: the topic's container, or `/memory/private/`
   if the item has to be held back (rule in ADR-0003: the topic has
   readers and the item meets a rule for confirmation);
4. writes the item into the caller's own Pod and returns its URL and
   whether it was held back.

In the prototype `remember` never writes outside the caller's own Pod.

In stage 2 of ADR-0001 it takes an optional target,
`remember(content, target)`. If the target is a container in the
Project Pod, the item is written there directly and no copy is kept in
the caller's own Pod: a fact that belongs to the team from the start
has one place. Without a target nothing changes. The target is never
derived from the classification; the caller has to name it.

### promote(item, target)

Passes one existing item on. `item` is the URL of an item in the
caller's own Pod; items of other owners cannot be promoted. `target` is
a container.

- Target in the caller's own Pod (prototype): the item is moved, not
  copied, so that the fact stays stored once. The typical case is
  releasing a held-back item from `/memory/private/` into its topic
  container.
- Target in the Project Pod (stage 2 of ADR-0001): the item is copied.
  The copy names the promoting agent in `prov:wasAttributedTo` and the
  original item in `prov:wasDerivedFrom`; the original stays in the
  member's Pod.

In the prototype only targets in the caller's own Pod exist. In stage 2
`promote` is the way to pass on an item that started as personal; team
facts are written directly with `remember(content, target)`.

### Classification

The memory server classifies with its own LLM call. The harness's model
is not involved, so the same content gets the same treatment whether
`remember` is called from Claude Code, Codex, another MCP client or the
CLI.

- Endpoint, model and key are configuration of the memory server
  (documented in `.env.example`). A user can point it at a hosted model
  or at a model running locally.
- The result is validated in code: a topic that is not in the owner's
  topic list, or an output that cannot be parsed, counts as an uncertain
  classification and the item is held back (ADR-0003, rule 3).
- The provider and model are not chosen here. They follow the stack
  decision (#5). A provider with a free tier is tried first; a paid
  provider is a recurring cost and needs the students' explicit
  approval before it is introduced.

### Confirmation

When confirmation is needed. Before an item reaches a container that
others can read, whether through `remember` or through `promote`, the
user confirms if at least one of these holds (same rule as ADR-0003):

1. the item's topic is marked as requiring confirmation in
   `privacy.md`,
2. its sensitivity is `medium` or `high`,
3. its classification is uncertain,
4. it is about a person other than the owner.

Otherwise the write happens without asking. `remember` does not block
on the answer: it writes the item to `/memory/private/` first, so
nothing is lost if the user does not answer.

A topic without readers is not a container that others can read: an
item goes there directly, also when it meets a rule above. The check
for such items is made later, by the owner tool, before the topic
gets its first readers (ADR-0003). A confirmed item is marked as
released (`releasedAt`, ADR-0004), whoever obtained the confirmation,
so that it is not asked again.

A write into the Project Pod is always confirmed, whatever the topic
and the sensitivity, through `remember` with a target as well as
through `promote`. The Project Pod is append-only (ADR-0001): the
author cannot take an item back, so the rule above is not enough there.
If no confirmation is obtained, a direct write is stored in
`/memory/private/` of the caller's own Pod instead.

How it is obtained. The memory server asks the user itself, through
MCP elicitation: the client shows the question to the user and returns
the answer to the server. The model does not see or relay the answer.

- The tools have no parameter by which a caller can state that the
  user agreed. A statement of the model is never accepted as
  confirmation.
- If no answer can be obtained (the client does not support
  elicitation, the user declines or does not respond), the item stays
  in `/memory/private/`. The write path fails closed.

### Consequences

- Good: team memory never receives an item as a side effect of
  classification; the Project Pod is reached only through a named
  target and the user's confirmation.
- Good: the step from the prototype to the Project Pod adds a target to
  `remember` and to `promote`; the tools, the classification and the
  way confirmation is obtained stay the same.
- Good: a team fact is stored once. Always going through the personal
  Pod would have cost a second tool call and a duplicate per fact.
- Bad: with a named target the model chooses where a fact goes. A wrong
  choice is caught only by the confirmation, which is why it is
  required for every write into the Project Pod.
- Open: a setting that lets the user relax or tighten when confirmation
  is asked, for example an automatic and a manual mode in the owner
  interface (#25). Not decided; until then the rules in this ADR are
  the only behaviour.
- The memory server has to know whether a topic has readers and can
  read no ACL. It reads the list of shared topics that the owner tool
  keeps (ADR-0003). If it cannot read the list, it treats every topic
  as shared and holds back.
- Good: `promote` gives the confirmation of ADR-0003 a defined action:
  confirming a held-back item means promoting it.
- Good: who may read an item does not depend on which harness wrote
  it. This is the project's claim that agents on different models share
  memory under the same rules.
- Good: the evaluation can run through the CLI with a fixed classifier.
- Bad: a recurring cost per `remember`, and a key to manage.
- Bad: memory content is sent to one more LLM provider than the
  conversation already involves. A locally running model avoids this.
- Bad: classification stays an estimate whoever makes it. Option 1
  decides who controls the estimate (the owner's memory server), not
  that it is correct.
- Good: the confirmation is enforced in code. A model that is mistaken
  or manipulated cannot release an item by claiming the user agreed.
- Bad: depends on the harness supporting elicitation. To verify for
  Claude Code, Codex and Gemini CLI in #26. Where it is missing, items
  that need confirmation stay private.
- Open: the way to confirm without elicitation. Candidate: the CLI
  lists held-back items and promotes them on the user's command, since
  the CLI is operated by the user and not by a model. Not decided.
- Bad: rules 2 and 3 can ask often; how often is unknown until the
  classifier runs on real conversations (evaluation, #14).
- Bad: two tools instead of one. In the prototype an item reaches
  readers only if the model calls `promote` or the classification puts
  it into a shared topic container.
- Bad: moving an item changes its URL. Items that point to it through
  `prov:wasDerivedFrom` then point to nothing. Accepted for the
  prototype; write semantics (#10) decide whether links are updated.
- Bad: a copy in the Project Pod does not follow later changes of the
  original (#10).
- Not decided here: who turns a conversation into single facts. This
  ADR assumes the calling model passes one fact as `content`; whether
  the memory server extracts facts itself depends on how Mem0 is used
  (#24). Update and delete are #10.

## Pros and cons of the options

### Where a write goes, Option 1: explicit scope parameter

- Good: simple; one tool. Mem0 scopes memory this way through
  identifiers passed on each call.
- Bad: the model decides on every call; one wrong argument puts a
  private item into team memory.

### Where a write goes, Option 2: classification decides everything

- Good: no extra step for the user or the model.
- Bad: an estimate decides about a write into memory others own, which
  cannot be undone by the writer alone.

### Where a write goes, Option 3: remember, then promote

- Good: private by default, passing on is explicit; close to the
  private and shared memory with write rules in Collaborative Memory,
  and to a pull request.
- Bad: an extra tool and an extra step.
- Bad: as the only way into the Project Pod it means two tool calls
  and two copies for every team fact; the copies drift apart, and a
  reader who may read both places finds the fact twice. Hence the named
  target in stage 2.

### Where a write goes, Option 4: jointly writable memory

- Good: one shared state, as with memory blocks attached to several
  agents in Letta.
- Bad: needs the conflict handling ADR-0001 avoids; no owner per item.

### Who classifies, Option 1: the memory server's own LLM call

- Good: one classifier for all harnesses and for the CLI; behaviour is
  reproducible in the evaluation.
- Bad: cost, key management, content goes to a further provider.

### Who classifies, Option 2: MCP sampling

- Good: no key and no extra cost; the model the user already uses.
- Bad: depends on the harness supporting sampling (not verified, #26);
  the CLI has no client to sample from, so a second path is needed
  anyway; results differ per harness.

### Who classifies, Option 3: the calling model passes the values

- Good: no extra call, no cost, works in every harness.
- Bad: the same sentence can land in different topics depending on the
  harness, and with it who may read it; text in the conversation can
  steer the values (prompt injection).

### Confirmation, Option 1: through the model

- Good: works in every harness; nothing beyond tool calls.
- Bad: the rule lives in the prompt. The model can call the tool again
  and state an agreement that was never given; the server cannot tell.

### Confirmation, Option 2: directly, by elicitation

- Good: the answer comes from the user through the client, not from
  the model; enforceable and testable.
- Bad: needs client support; adds an interruption for the user.

## Links

- ADR-0001 (stages of team memory), ADR-0003 (containers, hold-back
  rule), ADR-0004 (item format), ADR-0005 (tools and where they run)
- Issues #10 (write semantics), #11 (agent integration), #24 (use of
  Mem0), #26 (harness research: elicitation and sampling support), #5
  (stack, LLM provider), #14 (evaluation)
- Model Context Protocol specification (elicitation, sampling):
  https://modelcontextprotocol.io/specification
- Chhikara et al. 2025, Mem0, arXiv:2504.19413
- Rezazadeh et al. 2025, Collaborative Memory, arXiv:2505.18279
- Letta (shared memory blocks): https://docs.letta.com/
- The comparison with these systems is from our reading so far and is
  to be checked against the sources in #17 before this ADR is accepted.
