---
summary: The app's chat works in a chat context the person chooses at the top of the chat; a chat context is a named set of the owner's topics, kept in the owner's Pod by the owner tool; in it, `recall` reads only those topics and `remember` offers the classification only those topics; the chat context is set for the session when the memory server starts, by the app or a harness, never by the model through a tool argument, and the memory server narrows every call to it.
read_when:
  - Changing the chip at the top of the chat or what the chat recalls and remembers.
  - Adding chat contexts, their document in the Pod or how a session of the memory server is given one.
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

1. The app's chat, in code, first, passing the topics as a tool
   argument on every call; the memory server for every harness later.
2. The memory server, per session, from the start: the app or a
   harness sets the chat context when it starts the session.

Where chat contexts are kept:

1. In the owner's Pod, by the owner tool.
2. In the app, on this machine.

## Decision outcome

Chosen: a chat context, as a named set of topics; it limits `recall`
and `remember`; the memory server enforces it per session; it is kept
in the owner's Pod. Each is the option that makes the chip carry the
idea of contextual integrity while building on what exists: topics,
`recall` narrowed to topics, and a session that already belongs to one
agent (ADR-0023). Set for the session, the chat context is something
the person chose, outside every tool call, so no model and no prompt
in a memory can widen it (ADR-0012).

- A chat context is a name and a set of the owner's topics, for
  example "Founder at Merrin" with Work, Product and Investors, and
  "Private" with Health and Family. A topic may be in several.
- The owner tool keeps the chat contexts in a document in the owner's
  Pod and writes it, as it writes the topic list (ADR-0009). No agent
  can write it. The command line and every device see the same ones.
- The chip at the top of the chat shows the chosen chat context and
  opens the list of them.
- In a chat context, the chat's `recall` reads only its topics, in the
  owner's Pod and in what others share (by the name of the topic, as
  `topics` narrows today, specification 1.4).
- In a chat context, `remember` offers the classification only its
  topics. A fact that fits none of them is stored without a topic and
  waits, as a fact that fits no topic does today (ADR-0045).
- The chat context is set for a session of the memory server when the
  session starts, by whoever starts it: the app's chat for the chip's
  choice, a harness from its configuration. It is no tool argument,
  so the model never fills it in. Choosing another chat context in the
  chip starts a new session.
- The memory server narrows every call of the session to the chat
  context: the `topics` a call of `recall` names are intersected with
  it, and `remember` offers the classification only its topics. An
  intersection that is empty finds nothing; it never means "every
  topic". `promote` into a topic outside the chat context is refused.
  A session without a chat context works as today, over every topic.

### Consequences

- Good: what the agent recalls as a founder does not come from the
  private topics, and what it remembers there does not land in them.
- Good: built on topics and on a parameter `recall` already has.
- Good: every harness can work in a chat context, in the same way,
  enforced in the memory server, not in each harness.
- Bad: a harness that sets no chat context reads every topic, as
  today: Claude Code with the memory server, until its configuration
  names one.
- Bad: the memory server's start values (ADR-0022, ADR-0023) may
  change before the chat context is tried (how a session gets its
  chat context is open), and switching the chip restarts the session.
- Bad: one more document in the Pod, with owner commands and a view to
  keep it.
- Bad: a fact said in the wrong chat context waits without a topic
  instead of landing where it belongs.

### Limits

- Offered only the chat context's topics, the classification may fit
  a fact into one of them rather than answer "none": a private fact
  said in a work context can land in a work topic that others read.
  Only the rules of ADR-0014 stand behind it (the sensitivity, a
  person not in the topic, an uncertain classification); the chat
  context does not.
- The chat context is enforced by the memory server's code alone. The
  agent's access in the Pod is the same in every chat context
  (ADR-0005): the Solid server would let the agent read and write
  every topic, so a defect in the memory server, or another program
  with the agent's credentials, is not held by it.

### Later steps

- A chat context in the configuration of other harnesses (for example
  one per project in Claude Code's MCP configuration). Condition: the
  app's chat context works.

### Open points

- Whether the chip offers "All topics" and which chat context is
  chosen at first; how chat contexts are created and changed (owner
  commands, the app); the document's place and form in the Pod
  (specification 1.2); what the chip shows besides the chat context
  (the role from the profile) (#149).
- How a session is given its chat context (a start value of the memory
  server, an argument, or a request over MCP after the start, as the
  agent's WebID is reported), and with it who reads the document: the
  memory server, signed in as the agent, reads it like `settings/`
  (specification 1.2), or the app or harness passes the topics
  themselves and the agent never reads it. Also what the memory server
  answers when the chat context names a topic the owner removed (#149).
- What happens to the conversation when the person chooses another
  chat context. The page holds the conversation and sends it with
  every message (ADR-0062), so after a switch the model would still
  see what it recalled and was told in the context before, and could
  `remember` it into the new context's topics. Whether a switch
  starts an empty conversation, or keeps it and says so, is open
  (#149).
- How a chat context relates to the agent's role (ADR-0005): whether a
  role names the topics an agent may reach and a chat context narrows
  within them, or the two stay apart (#149).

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
  `remember` changes too, and a misplaced fact waits.
- `recall` only: no change to `remember`. Bad: a private fact said in
  the founder's chat can still land in a work topic.

### Who enforces it

- The app's chat first, as a tool argument: the topics are set by code
  the person runs, quickly built. Bad: other harnesses are not limited
  yet; the tool's `topics` is a parameter the model fills, which the
  app would overwrite on every call, and `remember` would need a new
  parameter the model sees.
- The memory server per session from the start (chosen): every harness
  at once, and no tool parameter the model could widen. Bad: may
  change the memory server's start values and ADR-0022 before the chat
  context is tried in the app (how a session gets its chat context is
  open).

### Where chat contexts are kept

- In the Pod (chosen): the same on every device and in the command
  line, under the owner's control. Bad: a document, its form and its
  commands to specify.
- In the app: nothing to specify for the Pod. Bad: outside the Pod,
  on one machine only, against the principle of decentralization.

## Links

- ADR-0002 (one container per topic), ADR-0025 (the default topics),
  ADR-0005 (roles), ADR-0012 (what a model may not decide), ADR-0023
  (the session's agent),
  ADR-0009 (the owner tool writes), ADR-0022 (the memory server's
  start values), ADR-0045 (a fact without a topic), ADR-0062 (the
  chat).
- Specification 1.4 (`recall`'s `topics`).
- Issue #149.
