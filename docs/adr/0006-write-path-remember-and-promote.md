---
summary: remember classifies an item and writes it only into the caller's own Pod; promote moves a held-back item to its topic container or, later, copies it into the Project Pod; there is no automatic write into team memory.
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

## Decision outcome

Where a write goes: "Option 3".

### remember(content)

Called by the model in the harness, on its own judgement from the tool
description or because the user asked. The memory server then:

1. classifies the content: one topic from the owner's topic list, a
   sensitivity and a confidence, plus the remaining fields of ADR-0004;
2. builds the item as JSON-LD with its provenance (ADR-0004);
3. chooses the container: the topic's container, or `/memory/private/`
   if the item has to be held back (rule in ADR-0003);
4. writes the item into the caller's own Pod and returns its URL and
   whether it was held back.

`remember` never writes outside the caller's own Pod, in no stage of
ADR-0001.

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

In the prototype only targets in the caller's own Pod exist. Moving to
the Project Pod later changes the target, not the tool.

### Consequences

- Good: team memory never receives an item as a side effect of
  classification; reaching others is always a separate, visible step.
- Good: the step from the prototype to the Project Pod replaces a
  target and adds no concept.
- Good: `promote` gives the confirmation of ADR-0003 a defined action:
  confirming a held-back item means promoting it.
- Bad: two tools instead of one; the model has to call `promote`, and
  team memory stays empty if it never does.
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

### Where a write goes, Option 4: jointly writable memory

- Good: one shared state, as with memory blocks attached to several
  agents in Letta.
- Bad: needs the conflict handling ADR-0001 avoids; no owner per item.

## Links

- ADR-0001 (stages of team memory), ADR-0003 (containers, hold-back
  rule), ADR-0004 (item format), ADR-0005 (tools and where they run)
- Issues #10 (write semantics), #11 (agent integration), #24 (use of
  Mem0)
- Chhikara et al. 2025, Mem0, arXiv:2504.19413
- Rezazadeh et al. 2025, Collaborative Memory, arXiv:2505.18279
- Letta (shared memory blocks): https://docs.letta.com/
- The comparison with these systems is from our reading so far and is
  to be checked against the sources in #17 before this ADR is accepted.
