---
summary: Memory is organised by topic, one container per topic with one ACL; a memory item has exactly one topic and therefore exactly one set of readers; exceptions go to /private/.
read_when:
  - Deciding where a new memory item is stored (remember).
  - Changing the topic list, the classification step or the confidence
    threshold.
  - Proposing per-item exceptions, aggregated views or granularity levels.
---

# 0003. One container per topic, one ACL per topic

- Status: proposed
- Date: 2026-11-05
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #9

## Context and problem statement

Access in Solid is granted per resource or per container, never for a
part of a resource: the Solid server decides whether a WebID may read a
URL and does not look inside the file. Facts that are shared differently
must therefore be in different resources, and a resource is in exactly
one container. An ACL per memory item allows arbitrary sharing but needs
one ACL per item and scatters the rules. An ACL per container keeps
rules in one place, but the question is what a container stands for: a
social context (family, team) or a topic (health, food, project-x).

## Decision drivers

- Sharing rules are naturally stated per topic ("health is shared with
  family"), following contextual integrity
- Each fact stored exactly once; a rule change edits one ACL, not copies
- Few HTTP requests per retrieval
- Simple model that fits the M3 timeline; room for refinement later

## Considered options

1. One container per topic; readers per topic (one ACL per container)
2. One container per social context; an item is copied into every context
   it is shared with
3. One resource per item with its own ACL
4. Option 1 plus per-item overrides (finer grants inside a topic)

## Decision outcome

Chosen option: "Option 1", because it stores each fact once, keeps one
rule per topic, and lets a reader find all items of a topic with one
container listing.

Concretely:

- Layout: `/memory/<topic>/` per topic, for example `/memory/health/`,
  `/memory/food/`, `/memory/project-x/`, and `/memory/private/` readable
  by the owner and the owner's agent only. Topics are containers inside
  one Pod, not one Pod per topic.
- `/memory/` itself carries an ACL that grants access to the owner and
  to the owner's agent only (the agent without `acl:Control`,
  ADR-0007), with `acl:default`. A topic container without readers, and
  `/memory/private/`, inherit it; a topic container with readers gets
  its own ACL, which also restates the rights of the owner and of the
  owner's agent (ADR-0002: ACLs are not merged).
- The readers of a topic are groups and individual WebIDs (for example
  health: family; food: family and friends). The owner sets them in the
  owner interface or the CLI, and they are stored as the topic
  container's ACL (ADR-0002). `privacy.md` holds policy only: the
  topics that require confirmation and the confidence threshold
  (initially 0.7).
- On `remember`, the memory server classifies the item (ADR-0006): it
  picks one topic from a predefined list (starting from Mem0's default
  categories) and assigns a sensitivity and a confidence (ADR-0004). The
  topic decides the container.
- `privacy.md` can mark a topic as requiring confirmation. An item is
  held back in `/memory/private/` and the user is asked before it
  reaches a container with readers if at least one of these holds:
  1. its topic is marked as requiring confirmation in `privacy.md`,
  2. its sensitivity is `medium` or `high`,
  3. the classification is uncertain (confidence below the threshold),
  4. the item is about a person other than the owner (its `subject`,
     ADR-0004, is a third party).
  Rule 1 is the hard rule, because the topic list is fixed and written
  by the owner; rules 2 to 4 are additional triggers that rest on the
  classifier's estimate. After the user confirmed, the item is moved to
  its topic container (`promote`, ADR-0006).
- No exceptions inside a topic: an item that must not follow its topic's
  rule goes to `/memory/private/` (for example therapy notes do not go to
  `/memory/health/`).

### Consequences

- Good: one dimension (topic) explains every grant; easy to show in the
  report and to reason about.
- Good: a rule change edits one ACL; no copies to keep in sync.
- Bad: a container listing returns the URLs of the items, not their
  content. With one resource per item (ADR-0004), reading a topic costs
  one request for the listing plus one per item. What the topic layout
  saves is ACL lookups and rules, not item requests. Whether this is
  fast enough is the latency measurement still open in #9.
- Bad: all items of a topic share the same readers. Two known cases need
  more flexibility and are deliberately out of scope for the prototype:
  aggregated data (a summary such as "trains three times a week" may be
  shared more widely than the entries it was derived from) and different
  granularities of the same information ("doctor's appointment" versus
  "therapy appointment because of X"). If time allows, Option 4 can be
  added as a later ADR without changing the layout.
- Policy is applied when an item is written, not when it is read. A
  reader's memory server reads the owner's Pod directly, so at read time
  only the Solid server's ACL check runs on the owner's side; any
  further check would run in the reader's software, which the owner
  does not control. A check "on the owner's side" at read time would
  need a service of the owner that is always online, which contradicts
  ADR-0001. What a reader may see must therefore already exist as its
  own resource in a container the reader may read.
- It follows that the two cases above are not solved by a view on an
  existing item but by a derived item: the owner's memory server writes
  the coarser statement ("not available on Friday") as a separate item
  into a topic with wider readers and links it to its source
  (`prov:wasDerivedFrom`, ADR-0004). When such items are produced is
  not decided here and stays out of scope for the prototype.
- If Option 4 is added later: a container listing shows the names of
  all contained items to everyone who may read the container, including
  items they may not open (hence opaque item names, ADR-0004), and an
  item's own ACL replaces the topic's ACL instead of adding to it
  (ADR-0002).
- Bad: an item that fits several topics has no rule yet (open point, to
  settle before M3: most restrictive topic, or primary topic plus links).
  Placing it in two topics is not possible, because a resource is in
  exactly one container; a second placement would be a copy.
- Bad: rule 4 only reduces a risk it cannot remove. An owner can store
  and share what they know about someone else, and that person's own
  rules never apply; as between people. The trigger makes the owner
  decide knowingly. To be stated as a limitation in the report.
- Bad: rules 2 to 4 depend on values an LLM assigns. Confidence
  values stated by language models are often poorly calibrated, so the
  threshold of 0.7 is a starting value without evidence. Marking a topic
  in `privacy.md` is the dependable way to force a confirmation.
- Open: the topic list should ideally rest on research about which kinds of
  personal data people share with which groups; until a suitable source is
  found the Mem0 categories are a working list.

## Pros and cons of the options

### Option 1: Per topic

- Good: each fact once; rules per topic; one listing finds all items of
  a topic.
- Bad: no per-item exceptions except `/private/`.

### Option 2: Per social context

- Good: a reader's container is exactly what they may see.
- Bad: items shared with several contexts are copied; copies drift; a rule
  change moves or deletes nodes.

### Option 3: Per item

- Good: any sharing pattern possible.
- Bad: one ACL per item to generate and keep in sync; rules scattered
  over hundreds of ACLs; hard to audit. (The item requests themselves
  are the same as in Option 1.)

### Option 4: Per topic with per-item overrides

- Good: handles aggregation and granularity cases.
- Bad: two mechanisms to explain and test; not needed for the first use
  case. Candidate for a later ADR.

## Links

- Issue #9 (granularity part); ADR-0001; ADR-0002; ADR-0007 (rights of
  the owner's agent)
- Supervisor reply 2026-11-05: keep it simple for now, aggregated data and
  granularity levels as special cases later; base the categories on
  privacy perception research where possible
- Nissenbaum, Contextual Integrity (privacy as appropriate information
  flow per context)
- Mem0 default categories (working topic list)
