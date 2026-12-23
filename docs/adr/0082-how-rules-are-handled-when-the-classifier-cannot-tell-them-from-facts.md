---
summary: Proposed - a rule (procedural item) exists only if the owner makes it one in the owner tool, and every other note is information; when the owner is asked before others can read a note stays as ADR-0014 decides it; because the classifier does not tell a rule from a fact; would amend ADR-0029 and ADR-0058.
read_when:
  - Deciding how rules are written, held back or returned by recall.
  - Reading the classification results of the evaluation (ADR-0072).
  - Working on #168 (a confirmed rule told apart from one an agent wrote).
---

# 0082. How rules are handled when the classifier cannot tell them from facts

- Status: proposed
- Date: 2026-12-20
- Deciders: the maintainer who accepts it (`AGENTS.md` section 3)
- Issue: #168

## Context and problem statement

ADR-0029 holds back every procedural item (a rule) from `remember`
until the owner confirms it, and only confirmed rules are returned by
`recall` as rules. Rules are held back because they change how another
agent behaves, not only what it knows. The design rests on the
classifier setting the type. In the first evaluation run (`qwen3:14b`,
ADR-0072) the classifier marked 0 of 9 labelled rules as procedural.
All 7 leaks of the leak rate (7 of 23) were rules that went into a
shared topic as plain facts. Counted as plain facts, 0 of 14 leaked.
The wider count of ADR-0072 (every fact that someone outside its
labelled readers can read) gives 8 of 130: the 7 rules and a personal
note filed under the shared topic `work`.
The line between a rule and a fact is unclear in language itself ("we
review pull requests before 10" is both). A writer with the agent's
credentials can also put a procedural item straight into a topic
container (#168).

## Decision drivers

- Another person's note never steers an agent without the owner's yes
  (ADR-0012, ADR-0029)
- Nothing that protects the owner may depend on a value an LLM assigns
  alone (ADR-0014, "Rules 2 to 4 depend on values an LLM assigns")
- Effort within the BP timeline (documentation due 2027-01-15)
- A result the evaluation can measure and the report can state honestly

## Considered options

1. Drop rules: every item is a fact, and `recall` returns everything
   from other Pods as information, not as instructions
2. Rules only from the owner: `remember` stores no rules, a rule
   exists only if the owner makes it one in the owner tool, in a
   container agents may read but not write
3. Improve the classification and keep the current design
4. Detect rules when reading: the reading side classifies on each
   `recall`
5. Confirm by topic, not by type: every item that goes into a topic
   with readers waits for the owner's confirmation, whatever its type.
   Either for every topic with readers (5a), or only for the topics the
   owner marks as "always ask" in `privacy.md` (5b, which is rule 1 of
   ADR-0014 as it stands today)
6. Bias the classifier to hold back (a variant of Option 3): anything
   phrased as an instruction ("always", "never", an imperative, "we do
   X") counts as procedural

Options 1 to 4 and 6 say how a rule is recognised or whether rules
exist. Option 5 says when the owner is asked, and can be combined with
each of them.

## Decision outcome

Chosen: Option 2. The owner is asked before others can read a note by
the four rules of ADR-0014 as they stand today, with "always ask" for
the topics the owner marks (5b). Only the extra hold-back of procedural
items (ADR-0029) goes. 5a is not chosen (proposed
by the author, not yet agreed, see "Open points").

Two questions are kept apart:

- What steers an agent? Only a rule the owner made. It is written with
  the owner's credentials, so neither the classifier nor a process that
  holds only the agent's credentials can make one.
- What can others read? What the owner shared, after the check of
  ADR-0014. A note that reads like a rule is treated like every other
  note. It was held back only because it could have become a rule for an
  agent, and under Option 2 it cannot.

Rules:

- `remember` and `promote` never create a rule.
- A rule exists only if the owner makes it one in the owner tool. It
  lies in a container the owner's agents may read but not write.
- `recall` returns the rules the owner set apart from all other items.
  Everything else is information, not an instruction.
- The four rules of ADR-0014 hold as before, for every note. An item for
  a topic with readers that the owner marked as "always ask" waits
  whatever its type, sensitivity or confidence.

Option 1 is not chosen because agents that keep to a team's
conventions are the use case that sets the project apart (ADR-0029).
Options 3, 4 and 6 are not chosen because each rests on a model's
estimate of whether a note is a rule. 5a is not chosen because it asks
about every note in every shared topic, although under Option 2 the
notes it was meant to stop no longer need to wait: the 7 leaked rules
are team conventions about the shared project, which the team may read.

Amendment of ADR-0029. This ADR replaces these rules, under "Types",
"Procedural items" and "`recall`":

> `remember` writes semantic, episodic and procedural items.

> The type does not decide where an item lies. The topic does
> (ADR-0002).

> A procedural item from `remember` is always held back: it is written
> to `/memory/private/` with its topic and marked as waiting
> (ADR-0011), and the owner is asked (ADR-0015), whether or not its
> topic has readers.

> `promote` passes the same check (ADR-0013): a procedural item does
> not reach a topic container without the owner's confirmation.

> Returns the owner's own procedural items from topic containers as
> rules, apart from facts and episodes.

> Returns the owner's own waiting procedural items as proposed rules,
> marked as not in effect.

`remember` and `promote` write no procedural items any more, rules lie
in the rules container whatever their topic, and `recall` returns as
rules only what lies there. The exception for procedural items that
ADR-0029 made in ADR-0014 ("Both now hold for every item except a
procedural one") has nothing left to apply to.

Amendment of ADR-0058. This ADR replaces this rule where it concerns
procedural items:

> An `accept` that answers an item "release" or "adopt as rule" has the
> effect ADR-0015 and ADR-0029 give it, also for an item whose topic is
> in `always_ask` (ADR-0024; ADR-0014, rule 1).

An answer in the conversation no longer makes a rule. What replaces it
is an open point. For every other item the rule stays.

### Consequences

- Good: a note misread as a fact does not become a rule. Answers the
  question of #168 (its option 2), because the agent may not write the
  rules container. #168 stays open for the open points below.
- Good: the four rules of ADR-0014 stay, so the owner is not asked more
  often, and an owner who wants to see every note of a topic can mark
  it.
- Bad: a new container, a new owner command and changes to
  specifications 1.1, 1.2, 1.4 and 1.5 before the hand-in.
- Bad: if only the owner's own agents can read the rules container, a
  team cannot share its rules, and the use case Option 1 was rejected
  for is met for one person only (open point below).
- Bad: a protection is given up. Today a note the classifier marks as a
  rule waits in every topic (ADR-0029). In a topic that is not marked
  it no longer waits for that reason, and if the topic gets its first
  readers later, the review does not list it for that reason either.
  The first run marked no note as a rule, so what this costs is not
  measured.
- Bad: rule-like notes keep reaching the readers of a shared topic
  without a question, unless the topic is marked. That the 7 measured
  cases no longer count as leaks follows from the new definition, not
  from a better protection; the report has to say so.

### Limits

- Under every option, whether an agent treats a text as information or
  as an instruction is decided by its model. Marking notes as
  information lowers the risk, it does not remove it.
- A process that holds only the agent's credentials cannot make or edit
  a rule. It could still put one out of effect with an item that names
  the rule in `supersedes` (ADR-0052), unless only items in the rules
  container may replace a rule (open point below).
- A process that acts as the owner can make a rule. A harness with a
  shell can read the person's secret from the keychain and run owner
  commands (ADR-0031).
- What others can read depends on the topic the classifier chose. A note
  filed under the wrong shared topic is not asked about if it meets none
  of the four rules, like the personal note filed under `work` in the
  first run (1 of 130 facts).
- A confirmation makes the decision a person's, not a safe one. An
  owner who is asked often may confirm without reading.
- A hook in the user's own settings can answer `accept` without a
  person, also for a marked topic (ADR-0058).
- Marking a topic later does not reach items that others can already
  read (ADR-0014).
- That an item waits is enforced by the memory server's code. A process
  with the agent's credentials can still write a fact straight into a
  shared topic (ADR-0014, ADR-0005).

### Later steps

- 5a, if real use shows that notes reach readers the owner did not want
  and marking topics does not prevent it. 5a must also extend the review
  before the first readers (step 2 of ADR-0014), which lists only items
  that meet one of the four rules. Otherwise a rule-like note stored
  while the topic had no readers becomes readable without a question.

### Open points

- Whether the confirmation stays as it is. The maintainers agree on
  Option 2. For shared topics one maintainer asked for a confirmation
  that does not depend on the type, starting with rule 1 of ADR-0014;
  the author proposes to keep the four rules unchanged (PR #287). To be settled before
  acceptance.
- What replaces "adopt as rule" and "release" for a procedural item in
  the confirmation question (ADR-0058, ADR-0083, specification 1.4). It
  could store a proposal that the owner confirms in the owner tool
  (#168).
- Who can read the rules container: only the owner's agents, or also
  the readers of a topic, so that a team can share its rules (#168).
- What happens to rules that were confirmed before and lie in topic
  containers (#168).
- Whether only an item in the rules container may replace a rule, which
  would narrow ADR-0052 (#168).
- What type `remember` stores when the classifier still returns
  procedural, and whether it is asked for that type at all (#168).
- How a rule of another owner is adopted (ADR-0012, ADR-0029), since
  adoption ends in the same confirmation (#168).
- What the leak rate of ADR-0043 counts once rules no longer wait
  because of their type (amendment of ADR-0072, #168).

## Pros and cons of the options

### Option 1: Drop rules

- Good: simplest. Nothing to build, ADR-0029's hold-back of procedural
  items and the rule part of ADR-0014 are withdrawn.
- Good: matches what the evaluation measured: as plain facts, 0 of 14
  leaked.
- Good: the evaluation's reading "rules as facts" would become the main
  result.
- Bad: the use case "my agent keeps to our team's rules" is gone; the
  report would name it as a limit and as future work.
- Bad: a note that reads like an instruction reaches other agents
  without the owner's yes. Only the framing "information, not
  instructions" in `recall` stands against it.

### Option 2: Rules only from the owner

- Good: the owner decides what steers agents, not the classifier. A
  misclassified rule steers nothing.
- Good: a stolen agent credentials file cannot plant a rule (#168).
- Good: `recall` returns two parts: rules the owner set ("follow"),
  and notes ("information only").
- Bad: confirmation inside the tool call (ADR-0015) can no longer make
  a rule. "Make this a rule" in the chat becomes a proposal the owner
  confirms in the owner tool.
- Bad: the most work of all options before the hand-in.
- Bad: against the measured leak it is as weak as Option 1. A rule-like
  note stored as a fact still reaches the readers of a shared topic
  without a question; only the framing in `recall` stands against it.
  Whether that is still a leak depends on whether such a note has to
  wait at all once it can no longer become a rule.

### Option 3: Improve the classification

- Good: no design change.
- Bad: no guarantee it gets much better, because the line between rule
  and fact is unclear in language. 0 of 9 leaves little to build on.
- Bad: #168 stays open.

### Option 4: Detect rules when reading

- Bad: the same weakness as Option 3.
- Bad: the owner can no longer confirm before others read, because the
  note is already with the reader.
- Bad: classification on every `recall` instead of once per write:
  more latency and tokens.

### Option 5: Confirm by topic, not by type

- Good: the only option that closes the measured leak by construction
  in the topics it covers, because no judgement of a model about the
  type decides it.
- Good: exists in part. Rule 1 of ADR-0014 asks for every item in a
  marked topic, and the question is one click in the chat.
- Good: catches more than rules. The personal note among the 8
  leaks of ADR-0072's count would be asked about too under 5a.
- Bad: more questions. In the first evaluation run 38 of 125 stored
  facts were held back, with `health`, `finances` and `personal`
  marked. With 5a it would be 87 of 125. With 5b and the project topic
  marked as well it would be 62 of 125. (Computed from the results of
  the run, not a run of its own; how often it asks in real use is not
  measured.)
- Bad: of the 8 leaks 5a would stop, 7 are team conventions the team may
  read, and 1 is a personal note. That is 49 more questions for 1 note.
- Bad: an owner who is asked about every note may confirm without
  reading, which weakens the question where it matters.
- Bad: sharing without a question, which a shared topic was meant to
  allow, loses some of its point.
- Bad, 5b only: it protects only where the owner thought of marking the
  topic. With the project topic marked as well, 6 of the 7 leaked rules
  would have waited.

### Option 6: Bias the classifier to hold back

- Good: fewer leaks than today for notes that are phrased as an
  instruction, without a new container or flow.
- Good: measurable with the existing evaluation data.
- Bad: still an estimate, no guarantee.
- Bad: more false positives; a fact phrased with "always" waits too.
- Bad: rules are often not phrased as one. Of the 7 leaked rules, 2
  contain "always" or "never" and 2 "must"; the other 3 are plain
  statements ("Commits in the Kestrel repository follow Conventional
  Commits.").

## Links

- Amends ADR-0029 (memory types in scope) and ADR-0058 (the answers to
  the confirmation question)
- Depends on ADR-0014 (reviewed before others can read), ADR-0015 (how
  the owner confirms), ADR-0024 (the topics that always ask) and
  ADR-0005 (what an agent's credentials allow)
- ADR-0012 (adopting rules of others), ADR-0031 (the owner's sign-in),
  ADR-0052 (a fact never replaces a rule), ADR-0083 (the memory
  commands), ADR-0043 and ADR-0072 (evaluation)
- #168
- Results: `test/evaluation/results/classification-qwen3_14b.md` and
  `classification-qwen3_14b-rules-as-facts.md` (PR #237, not merged
  yet)
