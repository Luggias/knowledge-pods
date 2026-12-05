---
summary: A no from the elicitation form (decline, cancel or "keep private") is never final - the item keeps waiting and only the owner tool declines it for good; an accept still counts, except for a topic in always_ask, where it only marks the waiting item as ready and the owner tool gives the release; Claude Code keeps the question in the conversation; the project's permission rules forbid agents to write Claude Code's settings files and `.mcp.json`, and a hook in the user's own settings stays a limit, as does a model that asks again after a no; amends ADR-0015 and ADR-0011.
read_when:
  - Changing what an answer to the confirmation question does (tasks 3.4, 3.5), or the owner commands that release or decline a waiting item.
  - Deciding whether the question in the conversation stays on for a harness, or checking what a harness or a hook answers by itself.
  - Changing Claude Code's settings files or permission rules of the repository.
---

# 0058. Answers a harness gives by itself

- Status: proposed
- Date: 2026-11-29
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #145

## Context and problem statement

ADR-0015 lets the memory server ask the owner inside the tool call,
through MCP elicitation in form mode, and treats every answer as the
owner's: `accept` releases the item, `decline` marks it declined for
good, `cancel` leaves it waiting. It also says that the first way is
switched off for a harness that may answer by itself.

Task 2.3 (PR #144, results on #26) tested Claude Code 2.1.330 with a
spike server on `@modelcontextprotocol/sdk` 1.32.2:

- in the terminal, interactive, the form is shown and only the
  person's answer reaches the server;
- `claude -p` answers `cancel` by itself within seconds;
- the desktop app (one call) showed no form and answered `decline` by
  itself, which ADR-0015 would take as the owner's no and never ask
  again;
- an `Elicitation` hook given with `--settings` answered `accept` with
  content, without a person and without a dialog.

All three variants declare the same capability, so the memory server
cannot tell them apart, and it cannot tell a hook's answer from a
person's. Under ADR-0015 as written, the first way would be switched
off for Claude Code as a whole, also in the terminal where it works.

## Decision drivers

- A confirmation is never given or taken without a person (ADR-0015,
  ADR-0014)
- Enforced in code, not only in prompts (`AGENTS.md`)
- Nothing is lost or decided for good when an answer did not come from
  the owner; the write path fails closed (ADR-0015)
- The question in the conversation stays where a person answers it
  (the terminal), since it asks at the moment the question arises
  (ADR-0015)
- Marking a topic in `privacy.md` is the dependable rule (ADR-0014,
  rule 1), so the topics the owner marked deserve the strongest
  protection
- Little to build for the prototype

## Considered options

What a harness that answers by itself changes:

1. Switch the first way off for Claude Code; only the owner tool
   confirms
2. A no from the form is never final: the item keeps waiting, and only
   the owner tool declines for good; an accept still counts
3. A setting per harness, on only for the terminal

Hooks that answer by themselves:

- a. A Limit only: hooks are the user's own configuration
- b. A Limit, and the project's permission rules forbid agents to
  write Claude Code's settings files (`.claude/settings*.json`) and
  `.mcp.json`, so that an agent cannot add a hook or change the memory
  server's launch command there unnoticed; hooks in the user's own
  settings stay possible
- c. Switch the first way off (as Option 1)

The topics in `always_ask` (proposed by Amelia in #145):

- A. An accept from the form counts only as "ready" for an item whose
  topic is in `always_ask`; the owner tool gives the release
- B. A Limit only: an accept counts in every topic

A model that asks again after a no in the conversation (Amelia, review
of #207):

- i. A Limit only: the item keeps waiting, and the person sees every
  question
- ii. A mark "answered no in the conversation" on the waiting item, so
  that `promote` does not ask about it again until the owner tool
  decides

## Decision outcome

Chosen options: "Option 2", "Option b", "Option A" and "Option i",
because they keep the question in the conversation for the terminal,
make the desktop app's own decline harmless, close the settings files and `.mcp.json`, the known path inside
this repository by which an agent could add a hook unnoticed, and take
the topics the owner marked as sensitive off the one path that is left
where an item could be released without the owner. A model that asks
again after a no is stated as a Limit (Lukas, 2026-12-05): the person
sees every question, and no answer in the conversation releases an
item of a topic in `always_ask`.

Amendment of ADR-0015. This ADR replaces, under "Decision outcome",
two answers of the first way:

> - `accept`: the item is moved to its topic container and marked as
>   released (ADR-0014).
> - `decline`: the item stays in `/memory/private/`, is marked as
>   declined and is not asked about again.

under "Rules":

> - If it cannot be ruled out for a harness that it answers an
>   elicitation request by itself, the first way is switched off for
>   that harness and only the owner tool confirms.

and, under "Not verified", in the point on unattended answers:

> What follows for the rule that switches the first way off is open
> (#26).

Amendment of ADR-0011. This ADR adds a mark to the state of a waiting
item, which the row of `confirmation` under "The state of the item"
does not hold:

> | `confirmation` | `waiting`, `declined` | Optional. On an item in
> `/memory/private/` that was held back: it waits for the owner's
> confirmation, or the owner declined it. An item there without this
> field is simply private (ADR-0014, ADR-0015) |

The rules that hold instead:

- **A no from the form is never final.** `decline`, `cancel`, the call
  ending before an answer came, and an `accept` in which an item is
  answered "keep private" all leave the item where it is, in
  `/memory/private/`, waiting. None marks it declined. Whether the
  harness or a person gave the answer makes no difference.
- **Only the owner tool declines for good.** An item is marked
  declined only by the owner tool, signed in as the person
  (`kp item keep-private` and the review before the first reader,
  specification 1.5). A person's no in the conversation is therefore
  asked again in the owner tool.
- **An accept still counts, outside `always_ask`.** An `accept` that
  answers an item "release" or "adopt as rule" has the effect ADR-0015
  and ADR-0029 give it, if the item's topic is not in `always_ask`.
- **In `always_ask`, an accept counts only as ready.** For an item
  whose topic is in `always_ask` (ADR-0024; ADR-0014, rule 1), an
  `accept` that answers it "release" or "adopt as rule" moves and
  releases nothing: the item stays in `/memory/private/`, waiting, and
  is marked as ready. The release is given in the owner tool, one item
  at a time, as for any waiting item (`kp item release`, specification
  1.5). A topic counts as in `always_ask` also where ADR-0024 and
  ADR-0039 make every topic count so (an unusable `privacy.md`, or a
  classification that differs from the preferences).
- **The ready mark.** It is new: `confirmation` holds only `waiting`
  and `declined`, and no other field of an item says that the form was
  answered. Without the mark the question would change nothing for
  these items. The mark lies only on a waiting item in
  `/memory/private/`, never on a declined or released one, and gives
  no access. Any writer with the agent's rights can set it, so the
  owner tool shows it as "accepted in the conversation" and never takes
  it as the owner's decision. Whether it is a third value of
  `confirmation` or a key of its own, and its name, is for
  specification 1.1.
- **When the first way is switched off.** A harness that answers
  `decline` or `cancel` by itself keeps the first way, since neither
  answer is final. The first way is switched off for a harness only if
  it cannot be ruled out that the harness answers `accept` by itself.
  A hook that the user configured is the user's own configuration, not
  the harness answering by itself; what it leaves open is under
  "Limits". Claude Code keeps the first way in all three variants
  tested in task 2.3 (terminal, `claude -p`, desktop app).
  **Assumption:** this rests on the variants not tested, or tested
  once, not answering `accept` by themselves either: the VS Code
  extension (not tested), the desktop app (one call) and the terminal
  in another permission mode, such as auto mode or bypassing
  permissions (not tested). To be confirmed by #26; if one of them
  does, the rule switches the first way off for Claude Code.
- **Agents do not write Claude Code's settings files.** The project's
  permission rules (`.claude/settings.json`) forbid agents to write
  `.claude/settings*.json` and `.mcp.json`, so that an agent working in
  this repository cannot add an `Elicitation` hook there, or start a
  session with another memory server, unnoticed. Hooks
  in the user's own settings stay possible. The rule is made in a pull
  request of its own (Later steps).
- **The same table for the terminal question.** The question that
  `kp remember` and `kp promote` ask on the terminal instead of
  through elicitation (specification 1.5) follows the same rules, so
  that one question has one table of effects.

Everything else in ADR-0015 holds: the item is written before the
question is sent, the tools have no parameter for a confirmation, the
second way through the owner tool, and the URL mode as the later step.
Everything else in ADR-0011 holds.

On acceptance of this ADR, the status of ADR-0015 becomes `accepted,
amended by ADR-0058`, that of ADR-0011 `accepted, amended by ADR-0030,
ADR-0037, ADR-0045, ADR-0046 and ADR-0058` (with ADR-0059 in the list
once it is accepted), and each passage quoted
above gets a one-line note pointing here (`docs/agents/adr-workflow.md`,
rule 7), and an "Amended by ADR-0058" line is added under "Links" of
ADR-0011 and of ADR-0015. The notes: the `accept` answer (an accept
for a topic in `always_ask` only marks the item ready), the `decline`
answer (the item keeps
waiting; only the owner tool declines), the rule that switches the
first way off (only for a harness that may answer `accept` by itself),
the open sentence under "Not verified" (settled by ADR-0058), and the
`confirmation` row of ADR-0011 (a waiting item may carry the ready
mark).

### Consequences

- Good: the desktop app's own `decline` and `claude -p`'s `cancel` do
  no harm; the item waits and is confirmed in the owner tool.
- Good: the terminal keeps the question in the conversation, where a
  person answers it.
- Good: no answer from the form, whoever gave it, can decline an item
  for good; a decline nobody gave cannot, through the form, keep an
  item from its readers for ever (an agent with a shell still can,
  Limits).
- Good: an item of a topic the owner marked in `privacy.md` is never
  released by an answer that passes through the client while it stays
  in that topic; a hook in the user's settings that accepts everything,
  set up by the user for convenience or by an agent, releases nothing
  there. The protection is the topic's, not the content's (Limits).
- Good: in this repository, an agent cannot add a hook to the
  project's settings with its file tools without the person seeing the
  change.
- Bad: a person's real no in the conversation is asked again in the
  owner tool; one more step for the owner.
- Bad: a no in the conversation is not remembered as a no. The item
  is waiting, not declined, so a model may `promote` it and the owner
  is asked again; only after the owner tool's decline does `promote`
  refuse it (`item-declined`, ADR-0013).
- Bad: a procedural item answered "keep private" in the conversation
  stays waiting, so `recall` keeps returning it in `proposedRules`
  until the owner tool declines it.
- Bad: for topics in `always_ask`, the confirmation in the
  conversation only prepares the release; every such item needs a
  trip to the owner tool. While `privacy.md` is unusable or the
  classification differs from the preferences, this holds for every
  topic, so no answer in the conversation releases anything.
- Bad: the ready mark is a new state of an item: specification 1.1
  gains a value or a key and its checks, and the owner tool shows one
  more kind of waiting item.
- Bad: after the permission rule, an agent cannot change Claude Code's
  project settings even when the person asks it to; the person edits
  them by hand.
- The demo is not touched: it runs without a harness and without
  elicitation (ADR-0051), its memories are written while Product has no
  readers and so ask nothing (ADR-0014), its review is the owner tool's
  sheet (ADR-0050), and Product is not in `always_ask` (specification
  `docs/spec/demo-design.md`).

### Limits

- Option b covers the project's settings files only. An agent with
  shell access can still write a hook into the user's own settings
  (`~/.claude/settings.json`), which lie outside the project and
  outside its permission rules (Amelia, #145).
- The permission rule binds Claude Code in this repository. Another
  harness, or any process the agent starts, is not bound by it
  (Amelia, #145). Nor does it reach a user of the published memory
  server who works in a repository of their own.
- Outside `always_ask`, an `accept` from a hook still releases an item
  without a person, and the memory server cannot tell. On Claude Code,
  "a confirmation is never given without a person" therefore holds
  against the model, not against an agent that was talked into
  changing the user's settings, and not against a hook the user set up.
  This holds for an `Elicitation` hook, which answers in the person's
  place, and for an `ElicitationResult` hook, which can rewrite a
  person's real answer before it reaches the memory server.
- `always_ask` protects the topic, not the content. A model can
  `promote` a waiting item of an `always_ask` topic into a topic
  outside `always_ask`, or store its content again with `remember`;
  there an `accept` from a hook releases it. This ADR adds no rule to
  `promote` for it (Lukas, 2026-11-29); as before, `promote` out of
  `/memory/private/` into a topic with readers always asks (ADR-0013).
- The release and the decline in the owner tool are a person's only as
  far as ADR-0031 holds: a harness with a shell can run owner
  commands, `kp item release` and `kp item keep-private` among them,
  with the person's credentials from the keychain (ADR-0031, Limits),
  so it can also decline an item for good. The ready rule moves the
  release of an `always_ask` item off the hook path, not out of reach
  of an agent with a shell on a machine where the person is signed in.
- The Solid server accepts a direct write of any of the owner's agents
  into a topic with readers (ADR-0005). An agent with a shell and its
  credentials file can therefore put an item into a topic in
  `always_ask` without any question, or mark a waiting item declined,
  past the memory server and its ready rule; only our code, not the
  Solid server, keeps declining for good in the owner tool.
- A model that asks again. A no in the conversation leaves the item
  waiting, so a misled model can `promote` it, or `remember` its
  content again, as often as it likes; in every topic outside
  `always_ask`, without a hook, the item is released once a person
  tired of the question answers "release". The person sees every
  question, and the owner tool lists every waiting item (Option i).
- The memory server still cannot tell the three variants of Claude
  Code apart; the rules above make that unnecessary, not possible.

### Later steps

Each on the condition that this ADR is accepted:

- The permission rule (Option b) in `.claude/settings.json`: agents
  may not write `.claude/settings*.json` or `.mcp.json`. It changes a hard guardrail,
  so it is made in a pull request of its own, with the reviews
  `AGENTS.md` section 4 asks for (a code review, a security review and
  the guardrail read), and tested as #145 asks. Whether a write
  through the shell needs a hook beside the permission rule, as `.env*`
  has (`.claude/hooks/block-env.sh`), is for that pull request, and so
  is the wording in `AGENTS.md` and `CLAUDE.md`. That pull request also
  decides whether `.claude/agents/`, `.claude/skills/` and
  `.claude/commands/` are covered too, since files there may carry
  hooks (Not verified). The rule covers `.mcp.json` as well, which
  holds the memory server's launch command, so that an agent cannot
  start a session with another memory server or other arguments
  unnoticed.
- Specification 1.4 (`docs/spec/mcp-tools.md`) follows: the table of
  answers under "The confirmation question" (`decline`, `cancel` and
  "keep private" leave the item waiting; an accept for a topic in
  `always_ask` leaves it waiting and marks it ready), the wording of
  the question and of its choices for such an item, the lines and
  `facts[].state` of `remember`, the result of `promote` and the
  `state` of own items in `recall` (no `declined` from the question
  any more; how a ready item is shown is for the specification), the
  example, the open point of task 3.4
  (#91) and the point under "Not verified".
- Specification 1.1 (`docs/spec/memory-item.md`) follows: the ready
  mark, its form and name, the JSON-LD context, and its checks (only
  with `confirmation` `waiting`, only in `/memory/private/`, never
  with `releasedAt`); all for the specification.
- Specification 1.5 (`docs/spec/owner-commands.md`) follows: `kp item
  list` and `kp status` show ready items apart from other waiting ones
  (how is for the specification); `kp item release` and `kp item
  keep-private` act on a ready item as on any waiting item, one
  identifier each; the ready mark is shown as "accepted in the
  conversation (not checked)"; since any writer with the agent's
  rights can set it, a ready item is shown no more prominently than
  other waiting items, nothing is preselected, and ready items are not
  released as one batch; `kp item release` names the topic's readers
  in full (ADR-0044); the question of `kp remember` and `kp promote` on
  the terminal takes the table of specification 1.4.
- The plan (`docs/plan/prototype.md`): the "Tests first" of task 3.4
  ("decline marks declined") follows; a test for an accept in an
  `always_ask` topic is added. The test of task 3.5 ("a declined item
  cannot be promoted") holds for an item the owner tool declined, and
  task 5.4c gains the state "ready".
- Option ii, the mark "answered no in the conversation", if the
  evaluation or use shows models asking again. Condition: such a
  case observed.
- The status changes and notes in ADR-0015 and ADR-0011 named above,
  and the architecture documents and the glossary drop "proposed".

### Not verified

- That an `Elicitation` hook in the user settings
  (`~/.claude/settings.json`) or in the project settings answers as
  the hook given with `--settings` did. The spike tested only
  `--settings`; the other places are taken from Claude Code's
  documentation (#26).
- Which project files beyond the settings files can carry an
  `Elicitation` or `ElicitationResult` hook: the frontmatter of a skill
  or of a subagent, a command, the hooks of a plugin (#26). Not read in
  Claude Code's documentation and not tested.
- That Claude Code answers `accept` by itself in no other variant. The
  VS Code extension and the terminal in another permission mode (auto
  mode, bypassing permissions) were not tested, and the desktop app
  only once (task 2.3, #26); a `decline` or `cancel` there would do no
  harm under the rules above. The switch-off rule rests on it
  (Assumption under "When the first way is switched off").
- Whether Claude Code asks before an agent writes
  `.claude/settings*.json`, and whether a hook added during a session
  acts without a restart; both are tested with the permission rule
  (Later steps, #26).
- What Codex and Gemini CLI answer by themselves stays as ADR-0015
  lists it (#26); the rule above on when the first way is switched off
  applies to them once tested.

## Pros and cons of the options

### Option 1: switch the first way off for Claude Code

- Good: no answer that passes through the client confirms or declines
  anything; nothing to build beyond the rule ADR-0015 already has.
- Bad: no question in the conversation anywhere in Claude Code, also
  in the terminal where task 2.3 showed that it works; every
  confirmation is a trip to the owner tool.
- Bad: the first way would be built and tested only for harnesses not
  yet checked (#26).

### Option 2: a no from the form is never final

- Good: the desktop app's own decline does no harm, the terminal keeps
  the question, and the change is small: the effect of two answers.
- Good: it errs towards waiting, as the write path does (ADR-0015).
- Bad: a person's real no is asked again in the owner tool, and a
  model may `promote` the item and ask again.
- Bad: an accept from a hook still counts; on its own, this option
  leaves that open.

### Option 3: a setting per harness, on only for the terminal

- Good: precise in theory: the question where a person sees it, none
  where nobody does.
- Bad: the server cannot tell the variants apart, since all three
  declare the same capability; the setting rests on the owner setting
  it right for each way they start Claude Code, and a wrong setting is
  silent.
- Bad: where it is on, a decline nobody gave is final again.

### Option a: a Limit only

- Good: nothing to build; hooks are the user's own configuration, as
  any other setting the user makes.
- Bad: an agent with file access can write a hook into the project's
  settings unnoticed, and the memory server cannot tell its accept
  from the person's.

### Option b: a Limit, and no agent writes the settings files

- Good: closes the path by which an agent in this repository adds a
  hook with its file tools; cheap, and a guardrail of the kind the
  repository already has for `.env*`.
- Bad: covers the project's files only; the user's own settings, other
  harnesses, processes the agent starts and users of the product in
  their own repositories are not covered (Limits).
- Bad: changes a hard guardrail, so it needs a pull request and
  reviews of its own; afterwards every change to the project's settings
  is made by a person.

### Option c: switch the first way off

- Good: as Option 1, no hook can confirm.
- Bad: as Option 1, and for a threat that needs the user's own
  configuration, which the person can see and change.

### Option A: an accept in `always_ask` counts only as ready

- Good: takes the topics the owner marked, the dependable rule of
  ADR-0014, off the one path where an item could still be released
  without the owner; enforced in code.
- Good: keeps the question in the conversation for every other topic.
- Bad: for those topics the question only prepares; the release is one
  more step in the owner tool, and when every topic counts as in
  `always_ask` it is so for all.
- Bad: needs a new mark on the item (ADR-0011, specification 1.1).
- Bad: protects against a hook, not against an agent with a shell that
  runs `kp item release` itself (ADR-0031, Limits).

### Option B: a Limit only

- Good: nothing to build; an accept releases in every topic.
- Bad: a hook in the user's settings can release items of the most
  sensitive topics without the owner, and the memory server cannot
  tell.

### Option i: a Limit only, for a model that asks again

- Good: nothing to build; no further state of an item.
- Good: the person sees every question and can answer no again; no
  answer in the conversation releases an item of a topic in
  `always_ask`, and the owner tool lists every waiting item.
- Bad: a misled model can wear the person down with the same question
  until they answer "release", in every topic outside `always_ask`.

### Option ii: a mark "answered no in the conversation"

- Good: after one no, `promote` does not ask about the item again until
  the owner tool decides; cheap in code.
- Bad: one more state of an item beside the ready mark (specification
  1.1, its checks), and code in tasks 3.4 and 3.5, for a case the person sees
  rather than a silent release.
- Bad: does not stop `remember` from storing the same content as a new
  item, which asks again.
- Rejected for now because the case is visible to the person and the
  owner tool decides every waiting item anyway; a Later step if it is
  observed.

## Links

- Amends ADR-0015 (the answers of the first way; when it is switched
  off) and ADR-0011 (the state of a waiting item)
- Issue #145; related #26 (harness research), #91 (task 3.4), #37
  (confirmation modes); PR #144 (task 2.3, the spike in
  `spikes/elicitation/`)
- ADR-0005 (agents write `memory/` directly), ADR-0044 (the readers
  the owner tool names)
- ADR-0013 (`promote` refuses a declined item), ADR-0014 (rule 1, the
  review before the first reader), ADR-0024 (`always_ask`; every topic
  counts as in it when `privacy.md` is unusable), ADR-0029 (procedural
  items, "adopt as rule"), ADR-0031 (the person's credentials and a
  harness with a shell), ADR-0038, ADR-0050 and ADR-0051 (the demo),
  ADR-0039 (a classification that differs from the preferences)
- Specifications 1.1 (`docs/spec/memory-item.md`), 1.4
  (`docs/spec/mcp-tools.md`) and 1.5 (`docs/spec/owner-commands.md`)
- The spike of task 2.3 and its results: `spikes/elicitation/README.md`
- MCP specification, elicitation:
  https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation
