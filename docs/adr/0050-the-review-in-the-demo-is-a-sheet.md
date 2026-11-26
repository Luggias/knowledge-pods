---
summary: In the demo's animation the review before the first reader is a glass sheet beside the Pod and a waiting memory is a ring on its dot, not a station on the path where a held memory stops; the memory server stays a node on the path, where a memory pauses while it is classified; amends the visualisation of ADR-0038.
read_when:
  - Building or changing the demo's animation (tasks D.2, D.2b).
  - Changing how the demo shows the review before the first reader or the classification.
---

# 0050. The review in the demo is a sheet

- Status: proposed
- Date: 2026-11-25
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #126

## Context and problem statement

ADR-0038 has memory items travel as particles along paths between five
actors, one of them the review before the first reader, and an item
held back for review "stops at the review and moves on only when the
owner releases it". The design of the demo (specification
`docs/spec/demo-design.md`) shows the review differently: as a sheet
beside the Pod that lists the memories that met a rule, with their
stored values, when a topic gets its first reader (ADR-0014). A
specification cannot override an accepted ADR.

In the story of the demo, the memories that need a review were written
while the topic had no readers, so they already lie in the topic
container (ADR-0014). They do not travel to a review; the review comes
to them when the topic is shared.

## Decision drivers

- The picture shows what happens (ADR-0038): no path a memory does not
  take
- What the classification stored is visible, since it decides what is
  held back, the core of the project
- Calm: few actors, one movement per step (ADR-0038)
- The building blocks carry over to the owner tool's interface

## Considered options

1. A reduced stage: no memory server node, the review as a sheet
2. The memory server as a node on the path, the review as a sheet
3. ADR-0038 as written: the memory server and a review station on the
   path, where held memories wait

## Decision outcome

Chosen option: "Option 2", because it shows both the classification
and the review where they happen, with no path that the memories do
not take.

This amends one rule of ADR-0038 (The visualisation). It replaces:

> Memory items travel as visible particles along paths between the
> actors: user A's agent, the memory server, A's Pod and its topic
> containers, the review before the first reader, and user B's agent.

and

> An item held back for review stops at the review and moves on only
> when the owner releases it;

The rules that hold instead:

- Memory items travel along paths between user A's agent, the memory
  server, A's Pod and its topic containers, the memory server on user
  B's side, and user B's agent. The review before the first reader is
  not a station on a path.
- At the memory server a memory pauses while it is classified; what
  the stored item says appears there: its topic and, if
  `aboutOtherPerson` is true, that it is about another person. The
  demo evaluates no rule of ADR-0014 itself (ADR-0038).
- The review before the first reader is a sheet beside the Pod, opened
  when the owner shares a topic: it lists the memories the owner
  tool's review returns (ADR-0014), each with its stored values, and
  the owner decides for each.
- A memory that waits for the owner's decision is marked by a ring on
  its dot in its topic's row; a released one loses the ring, a declined
  one gets a lock and stays shown in its topic's row.

Everything else in ADR-0038 holds.

### Consequences

- Good: the classification, which decides what is held back, becomes
  visible in the picture.
- Good: no memory moves along a path it does not take in the core flow.
- Good: the review sheet is the same building block the owner tool
  needs, so the demo tries it out.
- Bad: the review is a surface rather than a place; the movement "held
  back, then released" is shown by a ring that closes, not by a
  particle that waits and moves on.
- Bad: one more actor on the stage than with Option 1.
- Bad: an item held back at writing is not part of the demo's story:
  one in a topic that already has readers (ADR-0014), and a procedural
  item, which is always held back (ADR-0029); how either is shown is
  left to a later step.
- Bad: the review returns no reason, so neither the memory server nor
  the sheet can say which rule held a memory back; they show stored
  values only.

### Later steps

- An item held back at writing, in a topic that already has readers or
  because it is procedural, could be shown by the drop stopping at the
  memory server and the item appearing in the topic's row with a ring.
  Condition: the demo's story needs that case.

## Pros and cons of the options

### Option 1: A reduced stage

- Good: the calmest picture; the fewest actors.
- Bad: the classification is invisible, although it decides what is
  held back.
- Bad: needs an amendment of ADR-0038 as well (no memory server).

### Option 2: Memory server node, review as a sheet

- Good: what the classification stored is visible; the sheet shows
  the listed items and the owner's decisions; no invented path.
- Bad: one more actor; the release is a ring that closes, not a
  movement.

### Option 3: ADR-0038 as written

- Good: no amendment; every actor of ADR-0038 on the stage.
- Bad: memories already in the topic container would have to travel to
  a review station and back, a path they do not take.
- Bad: the busiest picture; the review would need a new design.

## Links

- Amends ADR-0038 (the visualisation)
- ADR-0014 (review before the first reader, the four rules), ADR-0013
  (classification), ADR-0029 (procedural items), ADR-0046 (about
  another person, proposed), ADR-0051 (how the demo runs, proposed)
- Specification: `docs/spec/demo-design.md`
- Issues #125 (D.2), #126 (D.2b)
