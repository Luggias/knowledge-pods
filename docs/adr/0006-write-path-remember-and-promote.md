---
summary: remember classifies an item and writes it into the caller's own Pod, or in stage 2 directly into the Project Pod when that target is named; promote passes an existing item on; every write into the Project Pod is confirmed by the user; the memory server classifies with its own LLM call; confirmation is asked from the user directly, inside the tool call through MCP elicitation where the client supports it and in the owner tool otherwise, never taken from the model; elicitation in URL mode, pointing to the owner tool, is described as the step to take once harnesses support it.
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
- Issue: none of its own yet; refines #11; write semantics are
  ADR-0010 (#10)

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
3. In the owner tool only: `remember` never asks; held-back items
   wait and are confirmed in the owner tool
4. Option 2 where the client supports it, with Option 3 as the net
   below it
5. Elicitation in URL mode: the question points to a page of the
   owner tool, and the user confirms there

## Decision outcome

Where a write goes: "Option 3" in the prototype; in stage 2 of ADR-0001
it is combined with a named target (Option 1) for writes into the
Project Pod. Who classifies: "Option 1". How the confirmation is
obtained: "Option 4" (2026-11-15; Option 2 before), with Option 5
described in full as the step to take once harnesses support it.

### remember(content)

Called by the model in the harness, on its own judgement from the tool
description or because the user asked. The memory server then:

1. splits the content into single facts and classifies each: one
   topic from the owner's topic list, a sensitivity and a confidence,
   plus the remaining fields of ADR-0004. Both happen in one LLM
   call. Every fact becomes an item of its own, and the steps below
   run once per fact;
2. checks whether a similar item exists in that topic and decides to
   add, to replace or to do nothing (ADR-0010, search in ADR-0011);
   if nothing is to be done it reports the existing item;
3. builds the item as JSON-LD with its provenance (ADR-0004);
4. chooses the container: the topic's container, or `/memory/private/`
   if the item has to be held back (rule in ADR-0003: the topic has
   readers and the item meets a rule for confirmation);
5. writes the item into the caller's own Pod.

It returns, for every fact, the identifier of the item, what happened
(added, replaced, unchanged) and whether it was held back.

Why the memory server splits (decided 2026-11-15; an earlier draft
assumed that the calling model passes one fact per call): topic and
sensitivity are properties of a fact, not of a sentence. "I eat
vegetarian, and my brother has diabetes" as one item would get one
topic and one sensitivity; either the harmless half is held back or
the sensitive half goes out with it. Left to the calling model, the
result would depend on the harness, which the classification by the
memory server is meant to prevent. The memory server sees only what
the model passes as `content`, not the conversation.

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
  copied, so that the fact stays stored once. A move writes at the
  target first and deletes at the source afterwards, and the item
  keeps its identifier (ADR-0010). The typical case is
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

Otherwise the write happens without asking. An item that needs
confirmation is written to `/memory/private/` first and asked about
afterwards, so nothing is lost if the user does not answer.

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

How it is obtained. Two ways lead to a confirmation, and the tools
offer no third. When one call yields several facts that need
confirmation, they are asked about in one question with one answer
per fact:

1. In the conversation. If the client declared the elicitation
   capability, the memory server asks the user through MCP
   elicitation (form mode), inside the tool call that wrote the item,
   and waits for the answer. On `accept` it moves the item to its
   topic container and marks it as released. On `decline` the item
   stays in `/memory/private/` and is not asked about again. On
   `cancel`, or when the call ends before an answer came, the item
   stays there as waiting.
2. In the owner tool. Every waiting item appears in the owner tool,
   in the list that also holds the items to review before a grant
   (ADR-0003). The owner confirms or declines there. This is the only
   way when the client does not support elicitation, and the net
   below the first way otherwise.

Rules:

- The item is written before the question is sent. A tool call can
  run into a time limit of the harness while the user thinks; the
  item is then stored and waiting, not lost.
- An earlier draft said that `remember` "does not block on the
  answer". That could be read as: the tool returns and the question
  comes later. The specification describes elicitation as nested
  inside other server features and no form-mode flow in which a tool
  returns first and asks afterwards (read in the versions of
  2025-06-18 and 2025-11-25). The tool call therefore waits, and what
  does not depend on the answer is that the item is kept.
- The memory server does not send an elicitation request to a client
  that did not declare the capability; the specification forbids it.
- The tools have no parameter by which a caller can state that the
  user agreed. A statement of the model is never accepted as
  confirmation.
- Whether the model sees the question or the answer is not settled
  by the specification; it is up to the client. What the design
  relies on is narrower: the answer reaches the memory server through
  the protocol and not through a tool call, so the model cannot give
  it.
- If no answer can be obtained, the item stays in `/memory/private/`.
  The write path fails closed.

Elicitation in URL mode (Option 5), not built in the prototype. The
specification of 2025-11-25 adds a second mode next to the form. It
is recorded here in full because it fits this design better than the
form and should replace it when harnesses support it.

- What it is: the server sends the client a message, a URL and an
  identifier for the elicitation. The client shows the full URL,
  asks the user for consent and opens it in a browser. The
  specification describes the mode as meant for interactions that
  must not pass through the MCP client.
- How we would use it: the URL is a page of the owner tool that
  shows the waiting item. The user confirms or declines there,
  signed in as themselves, and the owner tool carries the decision
  out. The memory server learns the outcome from the Pod.
- Flow: `remember` writes the item to `/memory/private/` and answers
  with the error the specification defines for this case
  (`URLElicitationRequiredError`, code -32042), which lists the
  elicitation to complete. The client opens the page after the user
  consented. An `accept` from the client only says that the user
  agreed to open the page, not that the item was confirmed. When the
  owner tool is done, the memory server may send
  `notifications/elicitation/complete`; the client may then repeat
  the tool call, which finds the item released or declined.
- What it gains over the form:
  - The answer does not pass through the client. Neither the model
    nor a harness that answers questions by itself can produce a
    confirmation.
  - The confirmation is made where the owner changes access anyway,
    by the identity that is allowed to (ADR-0007). With the next
    step noted there, agents without write access to shared topics,
    the owner tool has to carry out the move in any case.
  - The page can show more than a form: the item, its topic, who
    reads the topic, and the other waiting items.
  - It works with both forms of the owner tool (ADR-0009): a web app
    has a URL, and a local app shows its interface in a browser on
    the user's machine.
- What it requires of us, from the specification:
  - The URL carries no content of the item and nothing about the
    user, only a reference. It is not signed in already; the user
    signs in to the owner tool as usual.
  - The owner tool checks that the person who opens the page is the
    owner of the Pod the item is in. The specification requires the
    server to make sure that the user who completes the flow is the
    user who started it.
  - HTTPS outside development.
- What it requires of the client: the capability `elicitation` with
  `url`; showing the full URL before consent; not opening or
  fetching it without consent.
- What it costs and what is not known:
  - The mode is new in 2025-11-25, and the specification says that
    its design may change in later revisions.
  - Whether Claude Code, Codex and Gemini CLI support it is not
    checked (#26). Until then the form stays the first way.
  - The user leaves the conversation for a browser, for every item
    that needs confirmation unless the page handles several at once.
  - The completion notice is optional and the client need not repeat
    the call, so the conversation may not learn the outcome. The
    item itself is not affected.
  - It needs an owner tool with a page per waiting item (#25); the
    CLI alone cannot be the target of a URL.
- Condition for switching: #26 shows that the harnesses used for the
  prototype and the demo declare the URL mode. The switch replaces
  the first way above; the second way and the rules stay.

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
- Good: a harness without elicitation no longer leaves items private
  for good. They wait and are confirmed in the owner tool; in the
  prototype that is the CLI, which is operated by the user and not by
  a model (#25).
- Bad: two ways to build and to test.
- Bad: with the form the answer passes through the client. A harness
  that runs unattended could answer an elicitation by itself; an
  `accept` produced that way would be a confirmation without a
  person. To verify for Claude Code, Codex and Gemini CLI in #26: that
  the form is shown to a person and never answered automatically. If
  that cannot be shown for a harness, the first way is switched off
  there and only the owner tool confirms.
- Bad: a tool call that waits for the user lasts as long as the user
  takes, and the model waits with it.
- An item in `/memory/private/` shows that it is waiting, or that
  the owner declined it, in the field `confirmation` (ADR-0004,
  ADR-0010); an item there without the field is simply private.
- Bad: the question shows the content of the item in the client. No
  new exposure: the model passed that content to `remember` itself.
- Bad: rules 2 and 3 can ask often; how often is unknown until the
  classifier runs on real conversations (evaluation, #14).
- Bad: two tools instead of one. In the prototype an item reaches
  readers only if the model calls `promote` or the classification puts
  it into a shared topic container.
- Moving an item changes its URL. Links between items therefore name
  the identifier, which a move keeps (ADR-0010); an earlier draft
  accepted broken links.
- Bad: a copy in the Project Pod does not follow later changes of the
  original (#10).
- Bad: splitting is one more thing the LLM call can get wrong: it can
  cut a fact in two, merge two, or drop one. Invalid output holds
  everything back, as with classification.
- Bad: one `remember` can now write several items and ask about
  several of them.
- Changing, withdrawing and deleting an item are ADR-0010. How Mem0
  is used beyond its approach to writing is #24.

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
- Bad: as the only way, items stay private wherever the client lacks
  elicitation.

### Confirmation, Option 3: in the owner tool only

- Good: no dependency on elicitation; the answer cannot be produced
  by a model or a harness.
- Bad: every confirmation is a separate trip to the owner tool; the
  user is not asked at the moment the question arises.

### Confirmation, Option 4: elicitation with the owner tool below it

- Good: asks in the conversation where that is possible and loses
  nothing where it is not.
- Bad: two ways; the form still passes through the client.

### Confirmation, Option 5: elicitation in URL mode

- Good: asked in the conversation, answered outside the client, in
  the owner tool; see the section above.
- Bad: new in the specification and not checked in the harnesses;
  needs an owner tool with pages.

## Links

- ADR-0001 (stages of team memory), ADR-0003 (containers, hold-back
  rule, review before a grant), ADR-0004 (item format), ADR-0005
  (tools and where they run), ADR-0007 (owner tool), ADR-0009 (forms
  of the owner tool)
- Issues #10 (write semantics), #11 (agent integration), #24 (use of
  Mem0), #26 (harness research: elicitation and sampling support), #5
  (stack, LLM provider), #14 (evaluation)
- Model Context Protocol specification (elicitation, sampling):
  https://modelcontextprotocol.io/specification
- Elicitation, read on 2026-11-15 in the versions of 2025-06-18 and
  2025-11-25 (form and URL mode):
  https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation
- Chhikara et al. 2025, Mem0, arXiv:2504.19413
- Rezazadeh et al. 2025, Collaborative Memory, arXiv:2505.18279
- Letta (shared memory blocks): https://docs.letta.com/
- The comparison with these systems is from our reading so far and is
  to be checked against the sources in #17 before this ADR is accepted.
