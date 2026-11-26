---
summary: How the demo runs for the recording and the presentation - a thin adapter instead of a model in the chat calls remember and recall directly; the classification on the day of the recording is the model of task 5.2, not the placeholder, so 5.2 (after #67) is a precondition of the recording; the story plays as one continuous run from which the video is cut, with a reset script; amends ADR-0038 on the placeholder.
read_when:
  - Building the demo's chat, its adapter or its reset script (tasks D.2, D.3).
  - Planning or recording the presentation video (task D.4), or deciding what happens if task 5.2 is late.
---

# 0051. How the demo runs

- Status: proposed
- Date: 2026-11-26
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #125

## Context and problem statement

ADR-0038 decides that the demo's core flow runs live, and plans for
the placeholder classification until task 5.2: "Until task 5.2 the
placeholder holds every item back (ADR-0014); the story says so". The
design of the demo (specification `docs/spec/demo-design.md`) shows a
chat in which Julia speaks to her agent, a story in which memories
reach their topic and some are reviewed, and a 90-second video. That
leaves open what answers in the chat, which classification the
recording runs on, and whether the story is recorded in one run.

The placeholder of task 3.2 holds every item back without choosing a
topic. With it, no memory reaches its topic container and none is
marked as about another person, so the story of the specification
cannot be shown as live.

## Decision drivers

- Every movement is a real event of the core flow (ADR-0038)
- Reliable on camera; no surprises during the live presentation
- No second model call and no cost beyond the classification; the
  one key in the page is the classification's (ADR-0038, conditions)
- Recording on about 2026-11-30, video due 2026-12-02, presentation on
  2026-12-08

## Considered options

What answers in the chat:

1. A thin adapter: sending calls `remember` or `recall` directly; the
   reply is filled from the result
2. A model in the page that reads the message and decides to call the
   tools
3. A real harness with the memory server in the background; the demo
   shows its events

Which classification the recording runs on:

4. The model of task 5.2
5. The placeholder of task 3.2, with the story saying so (ADR-0038 as
   written)
6. Both, so the story works either way

How the story is recorded:

7. One continuous run of the whole story; the video is cut from it
8. Scenes recorded one by one; the demo can jump to each step
9. One take, not cut

## Decision outcome

Chosen options: "Option 1", "Option 4" and "Option 7", because they
show the core flow as live calls without a second model, keep the
story the specification describes, and serve both the video and the
live presentation with one build.

This amends one rule of ADR-0038 (Data). It replaces:

> Until task 5.2 the placeholder holds every item back (ADR-0014); the
> story says so, since an unlabelled screen would otherwise show it as
> a classification.

The rules that hold instead:

- **The adapter.** The demo's chat has no model behind it. Sending
  Julia's message calls `remember` with its text; the reply and its
  memory chip are filled from the result. Jonas's message calls
  `recall` for the topic and with the message as the query. The chat
  stands in for a harness and says so (specification, Principle 4).
- **The classification.** The recording and the presentation run on
  the model of task 5.2. Task 5.2 is a precondition of the recording;
  it needs the provider and its cost agreed by both students first
  (#67, ADR-0038 condition 5).
- **If 5.2 is not ready.** This is a rule of this ADR, not of ADR-0038,
  whose rule on deciding together covers the core flow only: if task
  5.2 is not done on 2026-11-30, both students decide together that
  day what the video shows. They may choose to record on the
  placeholder; if the demo runs on the placeholder, the story says so,
  since an unlabelled screen would otherwise show it as a
  classification.
- **The prepared memories** are stored through `remember` before each
  run, so their classification comes from the library, not from a
  hand-written value.
- **The run.** The story plays as one continuous run, as the live
  presentation needs. The video is cut from such runs to remove waiting
  (classification, writes to the Pod). Before each run a reset script
  removes the memories, Jonas's access to Work and its entry in the
  list of shared topics, keeps everything else (profiles, agents,
  topics, `privacy.md`, contacts) and stores the prepared memories
  again. It runs only against the local Solid server, signed in with
  the demo's test accounts. The three sign-ins are made before the
  run, off camera.

Everything else in ADR-0038 holds. The three parts are one decision,
how the demo is run for the recording and the presentation, as
ADR-0038 decides its own parts together.

### Consequences

- Good: every step on screen is a real call of the libraries; the
  adapter fixes only the wording of the reply and the topic Jonas asks
  about.
- Good: no second model, no second key, no cost beyond the
  classification.
- Good: one build serves the video and the live presentation.
- Bad: the recording depends on task 5.2 and on #67, both open at the
  time of writing; without them the story of the specification cannot
  be recorded as live, and a recording on the placeholder shows much
  less.
- Bad: the chat has no agent that reasons; a viewer could take the
  stand-in for one. The chat says that it stands in for a harness.
- Bad: a model is not deterministic; it may type or mark a memory
  differently from run to run, and the reset script classifies the
  prepared memories again each time.
- Bad: a reset script and some video editing are needed.

### Limits

- The demo does not show how a real harness decides to call
  `remember`; that is the harness's part (ADR-0012).

### Not verified

- That the model of task 5.2 types and marks the story's memories as
  the specification needs (#126).

## Pros and cons of the options

### Option 1: A thin adapter

- Good: reliable; every step a real library call; no second model.
- Bad: no reasoning agent behind the chat.

### Option 2: A model in the page

- Good: feels like a real agent.
- Bad: a second key in the page, running cost, latency, and answers
  that differ on camera.

### Option 3: A real harness in the background

- Good: the most authentic picture of the product.
- Bad: needs a bridge from the memory server to the page, which does
  not exist; not realistic before 2026-12-02.

### Option 4: The model of task 5.2

- Good: the story as designed: topics, "about another person", the
  review of two memories.
- Bad: depends on 5.2 and #67 in time; not deterministic.

### Option 5: The placeholder, as ADR-0038 plans

- Good: no dependency on 5.2.
- Bad: every memory is held back without a topic; the story of the
  specification cannot be shown, and the video shows little.

### Option 6: Both

- Good: works either way.
- Bad: about twice the story states, texts and tests in the steps
  that store and review.

### Option 7: One continuous run, cut

- Good: one build for the video and the presentation; waiting cut
  from the video.
- Bad: a reset script and editing.

### Option 8: Scenes one by one

- Good: each take is easy.
- Bad: the live presentation needs a second way to run the story.

### Option 9: One take, not cut

- Good: the most authentic recording.
- Bad: real waiting in the video; 90 seconds become tight.

## Links

- Amends ADR-0038 (the placeholder until task 5.2)
- ADR-0012 (tools and harnesses), ADR-0013 (classification), ADR-0014
  (rules), ADR-0029 (procedural items), ADR-0050 (the review in the
  demo is a sheet, proposed)
- Specification: `docs/spec/demo-design.md`
- Issues #67 (classification provider), #125 (D.2), #126 (D.2b),
  #127 (D.3)
