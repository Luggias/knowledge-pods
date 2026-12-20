---
summary: The product has a chat of its own in the owner tool's app; the chat is a small harness of ours whose model chooses `remember`, `recall` and `promote` by tool calling and reaches memory only through the memory server over MCP, never by calling the memory library; the chat's model is a start value of its own (documented setup qwen3:14b through Ollama); its `recall` has no `topics`, so a guessed topic cannot hide what it should find; the conversation lives only in the open window; questions of the memory server are shown to the person as a form the model never sees; the app is built now, before the core prototype is complete, amending ADR-0012, ADR-0027, ADR-0028 and ADR-0039.
read_when:
  - Building or changing the chat of the app, its model or its tools.
  - Deciding what the app's chat may call, see or keep.
  - Adding a harness of our own or another front end over memory.
---

# 0062. The app has a chat that reaches memory through MCP

- Status: accepted, amended by ADR-0083
- Date: 2026-12-05
- Deciders: Lukas Kapferer
- Issue: #149

## Context and problem statement

In the prototype the conversation belongs to an existing harness
(Claude Code, Codex) that calls the memory server's tools (ADR-0012).
The product is to show in one place what is said, what is remembered,
what is held back and what is shared, and the final presentation on
2026-12-08 is to show it live as a user would work with it, in the app
the project film showed. That needs a chat of the product's own: a
harness that we build, and a rule for how it reaches memory, which
model drives it, what it keeps, and when it is built. The run on two
laptops (task A.6) added one more: whether the chat's model narrows
`recall` to topics, after a small model's guessed topic found nothing.

## Decision drivers

- Harness-agnostic (project brief): memory must stay reachable from
  every harness, and the app's chat must not become the only way in.
- The guarantees of ADR-0012 and ADR-0028 hold for every harness: no
  owner action through a tool call, no setting that decides what is
  read or released reachable through a tool call, classification and
  checks of policy only in the memory server.
- The agent never signs in as the person and holds no `acl:Control`
  (ADR-0005); its credentials stay on the machine (ADR-0022, ADR-0023).
- A confirmation comes from the person, never from a model (ADR-0015).
- Nothing the user said leaves the machine unless the user chose a
  hosted model (ADR-0056).
- The app is needed live on 2026-12-08 (Lukas, 2026-12-05).

## Considered options

How the product gets a chat:

1. No chat of our own: the app is the owner tool only; the
   conversation stays in Claude Code or another harness.
2. A chat in the app: a small harness of ours that reaches memory
   through the memory server over MCP, like any other harness.
3. A chat that hosts an existing harness and shows our views beside
   it.
4. A chat in the browser page that calls the memory library directly,
   with the agent signed in in the page (the variant built on the
   branch `feat/demo-free-use`, 2026-12-05).

Who chooses whether a message is remembered or recalled:

- a. The chat's model, by tool calling, as in every harness.
- b. Code in the app, by the form of the message (a question is
  recalled, everything else remembered).

Which model drives the chat:

- i. A start value of its own, next to the classification's.
- ii. Always the model of the classification (ADR-0056).
- iii. Left open.

What is kept of the conversation:

- x. Nothing beyond the open window.
- y. A document in the Pod, readable by the owner only.
- z. A file on the machine.

Whether the chat's model narrows `recall` to topics:

- p. Yes, with `topics` as the memory server lists it.
- q. Yes, with the user's topic identifiers in the chat's system text.
- r. No: the chat offers `recall` without `topics`.
- s. Yes, and `recall` reports a topic that does not exist, so that the
  model can search again without it.
- t. Yes, with a sentence in the system text to leave `topics` out
  unless the user names one of their topics.

## Decision outcome

Chosen: "Option 2" with "a", "i", "x" and "r", because it is the only
way to a chat of the product's own that keeps every guarantee the ADRs
give for harnesses: the chat is one more MCP client of the memory
server and gets no path to memory or access that Claude Code does not
have. "r", because a wrong topic finds nothing without the model
noticing (ADR-0017), and the small model the chat runs on guesses
topics: no wording the probe tried kept it from it.

The chat:

- The app has a chat. It is a harness of ours: a loop that sends the
  conversation to a model, runs the tool calls the model asks for and
  returns their results to the model.
- Its tools are those of the memory server and only those:
  `remember`, `recall` and `promote` (ADR-0012), with the descriptions
  the memory server gives. No action of the owner tool is a tool of
  the chat; the person takes those through the app's own controls,
  signed in as the person (ADR-0009, ADR-0028).
- The chat's `recall` has no `topics` (Option r). The chat leaves the
  parameter out of the schema the model gets, and out of a call that
  names it all the same, also in the history the model reads;
  `recall` then searches everything the agent may read (ADR-0017). The
  memory server is unchanged: other harnesses keep `topics`, the
  description of `recall` still says it can be narrowed to topics, and
  a chat context, once built, narrows every call on the server
  (ADR-0071).
- The chat reaches memory only through the memory server, over MCP.
  It never calls the `memory` library itself, and it never holds a
  connection signed in as an agent. Where the memory server runs and
  how the app starts it is decided with the app (ADR-0063).
- The memory server the chat talks to signs in as the agent the
  person chose for the chat, never one the model chose (ADR-0005). In
  the prototype that is the default agent.
- The model chooses whether to call `remember`, `recall` or nothing,
  as in any harness. The app does not route a message by its form.
- The app shows what each tool call did: what was remembered and
  where, what was held back, which memories `recall` returned and from
  whom. Items of other owners are shown and passed to the model as data
  from someone else, as `recall` marks them (ADR-0012).
- Other owners' memory reaches the chat's model only through `recall`.
  What the app reads signed in as the person, such as what others share
  with them (ADR-0006, ADR-0063), is shown to the person and never
  passed to the model, since nothing marks it there as someone else's.

The model:

- The chat's model is a start value of its own: an OpenAI-compatible
  endpoint and a model, set like the classification's (ADR-0039), with
  an environment variable overriding the file. It needs tool calling.
- The setup the project documents, tests and uses for the presentation
  is a local model through Ollama, qwen3:14b with thinking switched
  off, the model of ADR-0056, at no cost and without sending anything
  off the machine.
- A hosted model is the user's choice and cost; its key is an
  environment variable only (as ADR-0056 for the classification). When
  the chat's endpoint is not on the machine, the app says so before the
  first message: the conversation and every memory `recall` returns,
  others' memories included, go to that provider. It names the
  provider's host, and nothing is sent until the person has confirmed
  that they read it (specification of the app, "The views").
- The chat's model is not a setting that decides what is read or
  released; the classification's model is (ADR-0039). A different chat
  model therefore holds nothing back.

Questions of the memory server:

- The app declares the elicitation capability. When the memory server
  asks (ADR-0015), the app shows the question to the person as a form
  inside the chat and returns the person's answer through the
  protocol. The model never sees the question or the answer, and no
  tool result carries it.
- An unanswered question leaves the item waiting; the app's review
  lists it (ADR-0015).

The conversation:

- The conversation lives only in the open window. It is not written
  to the Pod, to a file or to a log. What is to last is stored through
  `remember`, in the Pod.

When:

- The app with its chat is built now, in parallel with the remaining
  tasks of the core prototype. How it is shown at the presentation is
  decided in ADR-0064.

Amendment of ADR-0012. This ADR adds to one rule of ADR-0012, under
"Harness and CLI":

> The prototype and the demo run on Claude Code and Codex connected to
> the MCP server.

It now reads: the prototype runs on Claude Code and Codex connected to
the MCP server, and on the chat of the app, which connects to it in
the same way. "Harness, Option 2: Own minimal loop", rejected there for
the prototype, is taken here for the product's chat. Every other rule
of ADR-0012 stays in force.

Amendment of ADR-0027. This ADR replaces one sentence of ADR-0027,
under "The packages":

> After the prototype, new packages next to these: `web` (the owner
> tool in a browser, over `owner-tool` and `memory`) and
> `contact-agent` (over `core`, ADR-0018).

It now reads: new packages next to these: `app` (the owner tool's app
with its chat, over `owner-tool` and `signin`, reaching memory only
through the memory server, ADR-0062, ADR-0063) and, after the
prototype, `contact-agent` (over `core`, ADR-0018). `app` is an entry
package, as `memory-server` and `cli` are: it starts a server and is
not imported by a library. The owner tool in a browser, for which
ADR-0027 named `web`, is now the hosted web app of ADR-0063's later
steps; in which package it lives (a package of its own, or `app`
served another way) is not decided here and is decided with it. Every
other rule of ADR-0027 stays in force, with these additions to its
rules on dependencies:

- `app` never imports `memory` or `memory-server`. It starts the
  memory server's executable as a child process (ADR-0063) and
  declares `memory-server` as a dependency for that executable only.
- `cli` depends on `app`, to start it (`kp app`); `app` never depends
  on `cli`. It is the one place where an entry package depends on
  another. (Amended by ADR-0083: `cli` also uses `app` to reach the
  memory server for the memory commands.)
- The sequence of an owner command (the comparison of ADR-0009 first,
  a decision needed, the result and its errors) lives in `owner-tool`,
  so that `cli` and `app` run the same steps and neither has logic of
  its own (ADR-0028).

Amendment of ADR-0039. This ADR adds to one rule of ADR-0039, under
"Start values":

> The start values lie in one file in the configuration folder of
> ADR-0023 (for example `~/.config/knowledge-pods/config.json`), the
> same for the memory server and the command line: the owner's WebID
> and Pod, the endpoint and model of the classification, the name of
> the default agent, and the name of this machine's owner credentials
> (specification 1.5).

It now reads as before, with the endpoint and model of the app's chat
added to the list, and the file the same for the app as for the
memory server and the command line. The chat's values are not kept in
the Pod and are not compared with it, since they decide nothing that
is read or released. Every other rule of ADR-0039 stays in force.

Amendment of ADR-0028. This ADR replaces one rule of ADR-0028, under
"Interfaces":

> The owner tool also works as a web app and as a local app, as
> ADR-0009 requires. Both are built after the prototype; the command
> line is built first.

It now reads: the owner tool also works as a web app and as a local
app, as ADR-0009 requires. The local app is built now, in parallel
with the remaining tasks of the core prototype (ADR-0063); the web app
after the prototype. Every other rule of ADR-0028 stays in force.

### Consequences

- Good: the chat gets nothing Claude Code does not get. The rules that
  keep a misled model away from access (no owner action and no
  deciding setting through a tool, ADR-0012, ADR-0028), the agent
  without `acl:Control` (ADR-0005) and the confirmation by a person
  (ADR-0015) hold for it as for any harness: they are enforced in the
  memory server and by the agent's access, not in the chat.
- Good: the memory server stays the one place where classification
  and policy run; the app implements no rule of memory.
- Good: no token of an agent ever reaches the browser.
- Good: the model decides when to remember and when to recall, so the
  chat behaves like the harnesses the evaluation uses.
- Good: nothing of the conversation is kept, so the chat adds no store
  of personal data beside the Pod.
- Bad: a harness of our own to build and keep: the loop, tool calling,
  elicitation, errors of the model. ADR-0012 rejected it for the
  prototype as "weeks of work"; the reuse of the MCP SDK the memory
  server already uses and of the library functions makes it smaller,
  not small.
- Bad: a small local model chooses tools less reliably than the models
  of Claude Code or Codex; a message can be remembered that was meant
  as a question, or the reverse. The app shows every tool call, so the
  person sees it.
- Bad: the app is built before the core prototype is complete (tasks
  3.4, 4.1, 4.4, 4.5, 5.1, 5.3); it follows the library as those tasks
  change it, and what they have not built yet the app cannot show.
- Bad: the conversation is gone when the window closes.
- Bad: one more start value pair to document and to set.
- Good: a topic the model guesses can no longer hide what the user
  has or what others shared.
- Bad: the chat never narrows. With more items than `recall` returns
  whole, it searches all of them, and the `limit` the model sets cuts
  what comes back.
- Bad: every `recall` can pass items of topics unrelated to the
  question to the chat's model, also to a hosted one, where a
  well-chosen topic would have kept them out, until a chat context
  narrows it on the server (ADR-0071). Who may read what does not
  change.

### Limits

- The chat's model sees the conversation and what `recall` returns,
  including the memories of others. With a hosted model that leaves
  the machine; the app says so, and the owner of those memories has no
  say over the reader's model. This is the limit the report already
  names for every harness (ADR-0012, `docs/report-notes.md`).
- Text from another person's memory enters the model's context. It is
  marked as data, which is a soft guardrail; a model can still follow
  an instruction inside it (memory poisoning, ADR-0012).
- Until task 3.4 builds the question inside the call, the memory server
  does not ask, and every held-back item waits for the app's review.
- The chat's loop runs in the app's server, the process that is signed
  in as the person (ADR-0063). That the loop reaches memory only
  through the memory server is a rule of our code: it is given the MCP
  client and the model's endpoint and nothing else, and `app` never
  imports `memory`. The Solid server does not enforce it, since the
  process holds the person's sign-in; a defect in `app` could let the
  loop act as the person. Running the loop in a process of its own
  without that sign-in would close it and is not built.
- The notice before the first message with a hosted model is shown by
  the page. The server does not refuse a chat request that was made
  without it.

### Later steps

- Keeping the conversation (Option y). Condition: users ask for it;
  it needs a place and an ACL in specification 1.2 and its own review
  of what it exposes.
- Elicitation in URL mode with the app as the page (ADR-0015, later
  steps). Condition: as in ADR-0015.

## Pros and cons of the options

### Option 1: No chat of our own

- Good: no harness to build; the least new architecture; ADR-0012
  unchanged.
- Bad: two windows, the harness and the app; the person cannot see in
  one place what was said and what became of it.
- Bad: what the project film showed, and the presentation is to show,
  is not the product.

### Option 2: A chat that reaches memory through MCP

- Good: every guarantee of ADR-0005, ADR-0012, ADR-0015 and ADR-0028
  holds as for any harness.
- Good: agent credentials stay with the memory server on the machine.
- Bad: a loop, tool calling and elicitation to build; the memory server
  has to run where the app runs (ADR-0063).
- Bad: depends on a model that calls tools well enough.

### Option 3: Host an existing harness

- Good: a mature loop and model.
- Bad: binds the product to one harness and its embedding interface,
  against the harness-agnostic brief.
- Bad: the hosted harness brings its own memory, which competes with
  the Pod (`docs/report-notes.md`, limits).

### Option 4: The page calls the memory library directly

- Good: no transport; the library already runs in a browser
  (ADR-0027); built and running on 2026-12-05.
- Bad: the agent signs in in the page, through the browser, against
  ADR-0008, ADR-0022 and ADR-0023; the page then holds the person's
  session, which can change access, and the agent's session together,
  and one cross-site scripting flaw takes both.
- Bad: harnesses reach memory through the MCP server only (ADR-0028);
  the page would be a harness that does not.
- Bad: the review of that branch found the check of ADR-0039 switched
  off and messages routed by their form.

### a. The model chooses the tool

- Good: as in every harness; the evaluation's behaviour.
- Bad: a small model errs; shown, not prevented.

### b. Code routes by the form of the message

- Good: predictable.
- Bad: a rule of the app that no harness has; "remember that we meet
  at 3?" is a question by its form. Rejected.

### i. A start value of its own

- Good: the chat's model can change without touching what decides
  holding back.
- Bad: one more pair of values.

### ii. Always the classification's model

- Good: one value.
- Bad: changing the chat's model would change the classification, and
  with it what is held back (ADR-0039).

### iii. Left open

- Bad: the presentation needs a model. Rejected.

### x. Nothing kept

- Good: no new store of personal data; nothing to protect or delete.
- Bad: the conversation is gone when the window closes.

### y. In the Pod, owner only

- Good: under the owner's control, on every device.
- Bad: a new document in specification 1.2, a new ACL, and a record of
  everything said, which `remember` deliberately reduces to facts.

### z. A file on the machine

- Good: simple.
- Bad: personal data outside the Pod, against the principle that
  nothing that matters lies only on the local disk (ADR-0022).

### p. `topics` as the memory server lists it

- Good: the chat gets the tools exactly as any harness; a model that
  chooses well reads fewer containers.
- Bad: the chat's model does not know the user's topics and guesses:
  in a probe with qwen3:14b (2026-12-06) it sent `["Essen"]` for food,
  `["work"]` for the product and the person's name as a topic, and
  found nothing or the wrong items.

### q. The user's topics in the system text

- Good: the model maps "Essen" to `food` and the product to
  `product`; the memory server is unchanged.
- Bad: with the list before it, the model narrows every question to
  some topic: for "has Jonas shared a memory with us?" it sent
  `["personal"]` and found nothing of Jonas's, in four of five runs of
  the probe. A further sentence to leave topics out for a question
  about a person made it ignore the list.
- Bad: the user's topic names go to the chat's model with every
  message, also to a hosted one.

### r. `recall` without `topics`

- Good: the model cannot narrow wrongly; every question of the probe
  found what it should.
- Bad: the chat never narrows, and the tool differs from the one the
  memory server lists (see Consequences).
- Bad: items of unrelated topics reach the chat's model, also a hosted
  one (see Consequences).

### s. `recall` reports an unknown topic

- Good: the model learns that a topic does not exist and can search
  again.
- Bad: changes the result of `recall` for every harness
  (specification 1.4), costs a further round of the model, and does
  not help when the model picks a topic that exists but is the wrong
  one, as `personal` above.

### t. A sentence to leave `topics` out

- Good: one line in the system text; the memory server is unchanged.
- Bad: the model still has to judge what a topic is without knowing
  the user's topics, and the probe showed that a sentence of this kind
  moves its errors rather than ending them (Option q). Not probed on
  its own.

## Links

- Amends ADR-0012 (harness), ADR-0027 (packages), ADR-0028 (when the
  local app is built), ADR-0039 (start values).
- ADR-0005 (agents), ADR-0008 and ADR-0023 (agent credentials),
  ADR-0009 (owner tool), ADR-0015 (confirmation), ADR-0022 (memory
  server runs locally), ADR-0056 (local
  model), ADR-0063 (the local app), ADR-0064 (the presentation).
- ADR-0017 (retrieval; a wrong topic finds nothing), ADR-0071 (the
  chat context, narrowing on the server); specification 1.4 (`recall`).
- Issue #149; #26 (harness support for elicitation); task 3.4 (#91).
- Amended by ADR-0083 (`cli` also uses `app` to reach the memory
  server for the memory commands).
