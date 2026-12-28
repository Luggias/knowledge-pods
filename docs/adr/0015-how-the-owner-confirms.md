---
summary: A confirmation is given by the user and never taken from the model; the memory server stores the item first and then asks inside the tool call through MCP elicitation where the client supports it; an item that got no answer waits and is confirmed in the owner tool; elicitation in URL mode, with the owner tool as the page, is the described alternative.
read_when:
  - Changing when or how the user is asked to confirm.
  - Adding a parameter or a tool that could carry a confirmation.
  - Checking what a harness does with an elicitation request.
---

# 0015. How the owner confirms

- Status: accepted, amended by ADR-0058
- Date: 2026-11-15
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #11

## Context and problem statement

Some items need the owner's confirmation before others can read them
(ADR-0014). The memory server is called by a model, and the model may
have text of other owners in its context (ADR-0012). If a confirmation
could be passed by the model, a mistaken or manipulated model could
release an item by claiming that the user agreed.

## Decision drivers

- A confirmation comes from a person
- Enforced in code, not by an instruction to the model
- Nothing is lost when no answer comes
- Works in a harness that cannot show a question, and without a
  harness

## Considered options

1. Through the model: the tool returns "ask the user", the model asks
   and calls the tool again stating that the user agreed
2. Directly: the memory server asks the user through the MCP client
   (elicitation, form mode)
3. In the owner tool only: the tools never ask; items wait and are
   confirmed in the owner tool
4. Option 2 where the client supports it, with Option 3 below it
5. Elicitation in URL mode: the question points to a page of the
   owner tool, and the user confirms there

## Decision outcome

Chosen option: "Option 4". Option 5 is described under "Later steps"
as the alternative to switch to.

Two ways lead to a confirmation, and the tools offer no third:

1. In the conversation. If the client declared the elicitation
   capability, the memory server asks the user through MCP elicitation
   in form mode, inside the tool call that wrote the item, and waits
   for the answer.
   - `accept`: the item is moved to its topic container and marked as
     released (ADR-0014).
   - `decline`: the item stays in `/memory/private/`, is marked as
     declined and is not asked about again. (Amended by ADR-0058: the
     item keeps waiting; only the owner tool declines for good.)
   - `cancel`, or the call ends before an answer came: the item stays
     there and waits.
2. In the owner tool. Every waiting item appears in the owner tool, in
   the list that also holds the items to review before a grant
   (ADR-0014). The owner confirms or declines there. This is the only
   way when the client does not support elicitation, and the net below
   the first way otherwise.

Rules:

- The item is written to `/memory/private/` before the question is
  sent. A tool call can run into a time limit of the harness while the
  user thinks; the item is then stored and waiting, not lost.
- The tool call waits for the answer. The memory server asks no
  question after a tool returned.
- When one call yields several facts that need confirmation, they are
  asked about in one question with one answer per fact.
- The memory server sends no elicitation request to a client that did
  not declare the capability.
- The tools have no parameter by which a caller can state that the
  user agreed. A statement of the model is never accepted as a
  confirmation.
- If no answer can be obtained, the item stays private. The write path
  fails closed.
- How confirmation is obtained is a setting of the memory server and
  not reachable through a tool call (ADR-0012).
- If it cannot be ruled out for a harness that it answers an
  elicitation request by itself, the first way is switched off for
  that harness and only the owner tool confirms. (Amended by
  ADR-0058: only for a harness that may answer `accept` by itself.)

### Consequences

- Good: the confirmation is enforced in code. A model that is mistaken
  or manipulated cannot release an item by claiming the user agreed.
- Good: a harness without elicitation does not leave items private
  for good; they are confirmed in the owner tool, which a person
  operates.
- Good: the user is asked at the moment the question arises, where
  that is possible.
- Bad: two ways to build and to test.
- Bad: a tool call that waits for the user lasts as long as the user
  takes, and the model waits with it.
- Bad: the question shows the content of the item in the client. No
  new exposure: the model passed that content to the tool itself.

### Limits

- With the form, the answer passes through the client. Whether the
  model sees the question or the answer is not settled by the MCP
  specification; it is up to the client. What the design relies on is
  narrower: the answer reaches the memory server through the protocol
  and not through a tool call, so the model cannot give it.
- A harness that runs unattended could answer an elicitation request
  by itself. An `accept` produced that way would be a confirmation
  without a person.
- A client can show less of an item than the item holds (Claude Code:
  2000 characters, in its fullscreen view one line). The question then
  says before the item that a yes covers the whole item and where to
  read it. An owner who answers yes all the same releases text they
  did not see. (Limit added by Amelia Gasser, 2026-12-28, #308; no rule
  of this ADR changes.)

### Later steps

Elicitation in URL mode (Option 5). The MCP specification of
2025-11-25 adds a second mode next to the form. It fits this design
better than the form and should replace the first way when harnesses
support it.

- What it is: the server sends the client a message, a URL and an
  identifier for the elicitation. The client shows the full URL, asks
  the user for consent and opens it in a browser. The specification
  describes the mode as meant for interactions that must not pass
  through the MCP client.
- How we would use it: the URL is a page of the owner tool that shows
  the waiting item. The user confirms or declines there, signed in as
  themselves, and the owner tool carries the decision out. The memory
  server learns the outcome from the Pod.
- Flow: the tool writes the item to `/memory/private/` and answers
  with the error the specification defines for this case
  (`URLElicitationRequiredError`, code -32042), which lists the
  elicitation to complete. The client opens the page after the user
  consented. An `accept` from the client says only that the user
  agreed to open the page, not that the item was confirmed. When the
  owner tool is done, the memory server may send
  `notifications/elicitation/complete`; the client may then repeat
  the tool call, which finds the item released or declined.
- What it gains over the form:
  - The answer does not pass through the client. Neither the model
    nor a harness that answers by itself can produce a confirmation.
  - The confirmation is made where the owner changes access anyway,
    by the identity that is allowed to (ADR-0009). With the later step
    of ADR-0005, agents without write access to shared topics, the
    owner tool has to carry out the move in any case.
  - The page can show more than a form: the item, its topic, who
    reads the topic, and the other waiting items.
  - It works with both forms of the owner tool (ADR-0009): a web app
    has a URL, and a local app shows its interface in a browser on
    the user's machine.
- What the specification requires of us: the URL carries no content
  of the item and nothing about the user, only a reference; it is not
  signed in already; the owner tool checks that the person who opens
  the page is the owner of the Pod the item is in; HTTPS outside
  development.
- What it requires of the client: the capability `elicitation` with
  `url`; showing the full URL before consent; not opening or fetching
  it without consent.
- What it costs: the user leaves the conversation for a browser, for
  every item that needs confirmation unless the page handles several
  at once; the
  notice of completion is optional and the client need not repeat the
  call, so the conversation may not learn the outcome; it needs an
  owner tool with a page per waiting item, which the CLI alone cannot
  be; and the specification says that the design of the mode may
  change in later revisions.
- Condition for switching: the harnesses used for the prototype and
  the demo declare the URL mode. The switch replaces the first way
  above; the second way and the rules stay.

### Not verified

- Whether Codex and Gemini CLI support MCP elicitation in form mode
  (#26). Claude Code 2.1.330 declares it (spike in
  `spikes/elicitation/`, task 2.3, 2026-11-25).
- That each of them shows the form to a person and never answers it by
  itself when it runs unattended (#26). Tested for Claude Code 2.1.330
  on 2026-11-25 (spike, task 2.3): in the terminal the form is shown
  and only the person's answer reaches the server; `claude -p` answers
  `cancel` by itself; the desktop app showed no form and answered
  `decline` by itself (one call); an `Elicitation` hook in the
  settings answers `accept` without a person. What follows for the
  rule that switches the first way off is open (#26). (Settled by
  ADR-0058.)
- Whether they support elicitation in URL mode (#26).
- The statements about elicitation were read in the MCP specification
  in the versions of 2025-06-18 and 2025-11-25: elicitation is
  described as nested inside other server features, with no form-mode
  flow in which a tool returns first and asks afterwards; a server
  must not send a mode the client did not declare (#26). Tested since
  on `@modelcontextprotocol/sdk` 1.32.2 (spike, task 2.3): a form
  request nested inside a tool call works. The SDK's source refuses to
  send a form to a client that declared only the URL mode (read, not
  run). Not tested: a tool that returns first and asks afterwards.

## Pros and cons of the options

### Option 1: Through the model

- Good: works in every harness; nothing beyond tool calls.
- Bad: the rule lives in the prompt. The model can call the tool again
  and state an agreement that was never given; the server cannot tell.

### Option 2: Directly, by elicitation

- Good: the answer comes from the user through the client, not from
  the model; enforceable and testable.
- Bad: needs support in the client; as the only way, items stay
  private wherever it is missing.

### Option 3: In the owner tool only

- Good: no dependency on elicitation; the answer cannot be produced by
  a model or a harness.
- Bad: every confirmation is a separate trip to the owner tool; the
  user is not asked at the moment the question arises.

### Option 4: Elicitation with the owner tool below it

- Good: asks in the conversation where that is possible and loses
  nothing where it is not.
- Bad: two ways; the form still passes through the client.

### Option 5: Elicitation in URL mode

- Good: asked in the conversation, answered outside the client, in the
  owner tool.
- Bad: new in the specification and not checked in the harnesses;
  needs an owner tool with pages.

## Links

- Amended by ADR-0058 (the answers of the first way; when it is
  switched off)
- Issue #11; related #26 (harness research), #37 (confirmation modes),
  #25 (owner tool)
- ADR-0009 (owner tool), ADR-0011 (fields `confirmation` and
  `releasedAt`), ADR-0012 (tools and settings), ADR-0013 (the tools
  that write), ADR-0014 (when a confirmation is needed)
- MCP specification, elicitation:
  https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation
