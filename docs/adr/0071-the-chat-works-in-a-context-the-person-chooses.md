---
summary: The app's chat works in a chat context the person chooses at the top of the chat; a chat context is a named set of the owner's topics, kept in the owner's Pod by the owner tool; in it, `recall` reads only those topics and `remember` offers the classification only those topics; the app's chat enforces it in code, passing the topics on every call so that the model cannot change them; enforcing it for every harness in the memory server is a later step.
read_when:
  - Changing the chip at the top of the chat or what the chat recalls and remembers.
  - Adding chat contexts, their document in the Pod or the parameter that narrows `remember`.
---

# 0071. The chat works in a context the person chooses

- Status: proposed
- Date: 2026-12-06
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #149

## Context and problem statement

The project film shows a chip at the top of the chat with the person
and a role ("Richard · Founder") and a chevron. What choosing there
does is decided nowhere. A person speaks to the same agent as a
founder of a company and as a private person; what the agent recalls
in one should not come from the other, and what it remembers in one
should not land in the other. Contextual integrity says that whether
a flow of information is appropriate depends on its context. The
topics already separate subjects (ADR-0002, ADR-0025), and `recall`
can already be narrowed to topics (specification 1.4). Whether the
chip chooses something, what it chooses, what that limits and who
enforces it have to be decided.

## Decision drivers

- Contextual integrity visible and working in the product, not only
  in the sharing.
- Easy to use: one choice at the top of the chat, as the film shows.
- Privacy rules are enforced in code, not by a prompt (AGENTS.md,
  section 6).
- Decentralization: what the person sets up lives in the person's Pod.
- Harness-agnostic in the end: every harness can work in a chat
  context.

## Considered options

What the chip does:

1. It chooses a chat context.
2. It shows the person's name and role only.
3. It chooses which of the person's agents the chat speaks to.

What a chat context is:

1. A named set of topics the owner defines; a topic may be in several.
2. One per organisation in the person's profile, and "Private".
3. One topic.

What it limits:

1. `recall` and `remember`.
2. `recall` only.

Who enforces it:

1. The app's chat, in code, first; the memory server for every
   harness later.
2. The memory server, per session, from the start.

Where chat contexts are kept:

1. In the owner's Pod, by the owner tool.
2. In the app, on this machine.

## Decision outcome

Chosen: a chat context, as a named set of topics; it limits `recall`
and `remember`; the app's chat enforces it first; it is kept in the
owner's Pod. Each is the option that makes the chip carry the idea of
contextual integrity while building on what exists: topics, and
`recall` narrowed to topics.

- A chat context is a name and a set of the owner's topics, for
  example "Founder at Merrin" with Work, Product and Investors, and
  "Private" with Health and Family. A topic may be in several.
- The owner tool keeps the chat contexts in a document in the owner's
  Pod, readable by the owner only, as it keeps the topic list
  (ADR-0009). The command line and every device see the same ones.
- The chip at the top of the chat shows the chosen chat context and
  opens the list of them.
- In a chat context, the chat's `recall` reads only its topics, in the
  owner's Pod and in what others share (by the name of the topic, as
  `topics` narrows today, specification 1.4).
- In a chat context, `remember` offers the classification only its
  topics. A fact that fits none of them is stored without a topic and
  waits, as a fact that fits no topic does today (ADR-0045).
- `remember` gets a parameter that narrows the topics it offers, as
  `recall` has one (specification 1.4).
- The app's chat passes the topics of the chosen chat context on every
  call itself, in code. They are not a tool argument the model fills
  in, so the model cannot widen them.

### Consequences

- Good: what the agent recalls as a founder does not come from the
  private topics, and what it remembers there does not land in them.
- Good: built on topics and on a parameter `recall` already has.
- Bad: a harness other than the app's chat is not limited until the
  later step: Claude Code with the memory server still reads every
  topic.
- Bad: one more document in the Pod, with owner commands and a view to
  keep it.
- Bad: a fact said in the wrong chat context waits without a topic
  instead of landing where it belongs.

### Later steps

- The memory server enforces a chat context for every harness, for
  example as a start value of the session, so that Claude Code and
  other harnesses work in one too. Condition: the app's chat context
  works, and the start values of the memory server (ADR-0022) are
  changed for it.

### Open points

- Whether the chip offers "All topics" and which chat context is
  chosen at first; how chat contexts are created and changed (owner
  commands, the app); the document's place and form in the Pod
  (specification 1.2); what the chip shows besides the chat context
  (the role from the profile) (#149).

## Pros and cons of the options

### What the chip does

- A chat context (chosen): contextual integrity in the chat itself.
  Bad: a new concept with its document, commands and checks.
- Name and role only: nothing new to build. Bad: a chevron that
  chooses nothing; the film's chip becomes decoration.
- An agent: the person speaks to one of several agents. Bad: the app's
  chat has exactly one agent today.

### What a chat context is

- A named set of topics (chosen): fits any life, and a topic can be in
  several. Bad: the owner sets them up.
- An organisation and "Private": nothing to set up. Bad: rigid; a
  person with one employer and a side project, or a family, has no
  fitting context.
- One topic: the simplest. Bad: a founder works in several topics at
  once.

### What it limits

- `recall` and `remember` (chosen): both directions of the flow. Bad:
  `remember` needs a new parameter, and a misplaced fact waits.
- `recall` only: no change to `remember`. Bad: a private fact said in
  the founder's chat can still land in a work topic.

### Who enforces it

- The app's chat first (chosen): the topics are set by code the
  person runs, quickly built. Bad: other harnesses are not limited yet.
- The memory server per session from the start: every harness at
  once. Bad: changes the memory server's start values and ADR-0022
  before the chat context is tried in the app.

### Where chat contexts are kept

- In the Pod (chosen): the same on every device and in the command
  line, under the owner's control. Bad: a document, its form and its
  commands to specify.
- In the app: nothing to specify for the Pod. Bad: outside the Pod,
  on one machine only, against the principle of decentralization.

## Links

- ADR-0002 (one container per topic), ADR-0025 (the default topics),
  ADR-0009 (the owner tool writes), ADR-0022 (the memory server's
  start values), ADR-0045 (a fact without a topic), ADR-0062 (the
  chat).
- Specification 1.4 (`recall`'s `topics`).
- Issue #149.
