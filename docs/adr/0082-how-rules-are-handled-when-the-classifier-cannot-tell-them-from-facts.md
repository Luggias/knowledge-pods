---
summary: Proposed - a rule (procedural item) exists only if the owner makes it one in the owner tool, and an item for a shared topic is confirmed by the owner whatever its type, at first in the topics the owner marks as "always ask"; because the classifier does not tell a rule from a fact; would amend ADR-0015 and ADR-0029.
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
The line between a rule and a fact is unclear in language itself ("we
review pull requests before 10" is both). A writer with the agent's
credentials can also put a procedural item straight into a topic
container (#168).

## Decision drivers

- Another person's note never steers an agent without the owner's yes
  (ADR-0014)
- Nothing that protects the owner may depend on a value an LLM assigns
  alone (ADR-0014, "Rules 2 to 4 depend on values an LLM assigns")
- Effort within the BP timeline (documentation due 2027-01-15)
- A result the evaluation can measure and the report can state honestly

## Considered options

1. Drop rules: every item is a fact, and `recall` returns everything
   from other Pods as information, not as instructions
2. Rules only from the owner: `remember` stores facts only, a rule
   exists only if the owner makes it one in the owner tool, in a
   container agents may read but not write
3. Improve the classification and keep the current design
4. Detect rules when reading: the reading side classifies on each
   `recall`
5. Confirm by topic, not by type: every item that goes into a topic
   with readers waits for the owner's confirmation, whatever its type.
   Either for every topic with readers (5a), or only for the topics the
   owner marks as "always ask" in `privacy.md` (5b, rule 1 of ADR-0014)
6. Bias the classifier to hold back (a variant of Option 3): anything
   phrased as an instruction ("always", "never", an imperative, "we do
   X") counts as procedural

Options 1 to 4 and 6 say how a rule is recognised or whether rules
exist. Option 5 says when the owner is asked, and can be combined with
each of them.

## Decision outcome

Chosen: Option 2 together with Option 5. Which form of Option 5 holds
is an open point; proposed is 5b.

The two close different gaps, and neither replaces the other:

- Option 2 secures what steers an agent. Only the owner can make a
  rule, so neither the classifier nor a process with the agent's
  credentials can.
- Option 5 secures what others can read. The measured leaks were notes
  stored as facts in a shared topic. Option 2 alone does not stop
  them, because such a note is still a fact that nobody asks about.

Rules:

- `remember` and `promote` never create a rule.
- A rule exists only if the owner makes it one in the owner tool. It
  lies in a container the owner's agents may read but not write.
- `recall` returns the rules the owner set apart from all other items.
  Everything else is information, not an instruction.
- An item for a topic with readers that Option 5 covers waits for the
  owner's confirmation, whatever type, sensitivity or confidence the
  classifier gave it. The question is the one of ADR-0015, in the
  conversation or in the owner tool.

Option 1 is not chosen because agents that keep to a team's
conventions are the use case that sets the project apart (ADR-0029).
Options 3, 4 and 6 are not chosen because each still rests on a
model's estimate.

### Consequences

- Good: a note misread as a fact does not become a rule. Settles #168
  (its option 2), because only the owner may write the rules container.
- Good: in the topics Option 5 covers, whether the owner is asked does
  not depend on how a model reads the note, only on the topic.
- Bad: a new container, a new owner command and changes to ADR-0015 and
  specifications 1.2, 1.4 and 1.5 before the hand-in.
- Bad: the owner is asked more often (numbers under Option 5).

### Limits

- Under every option, whether an agent treats a text as information or
  as an instruction is decided by its model. Marking notes as
  information lowers the risk, it does not remove it.
- Option 5 depends on the topic the classifier chose. With 5b, an item
  filed under a shared topic that is not marked is not asked about: 1
  of the 7 leaked rules was about the project and was filed under
  `work`.
- A confirmation makes the decision a person's, not a safe one. An
  owner who is asked often may confirm without reading.
- Marking a topic later does not reach items that were released before
  (ADR-0014).
- That an item waits is enforced by the memory server's code. A process
  with the agent's credentials can still write a fact straight into a
  shared topic (ADR-0014, ADR-0005).

### Later steps

- From 5b to 5a, if the owner's marks turn out to miss too much and the
  number of questions is acceptable.

### Open points

- Whether Option 5 holds for every topic with readers (5a) or only for
  the topics the owner marks (5b). Proposed: start with 5b, which needs
  no new code, and measure how often it asks (#168).
- What happens to the answer "adopt as rule" of the confirmation
  question (ADR-0058, ADR-0083, specification 1.4). Under Option 2 it
  can no longer make a rule; it could store a proposal that the owner
  confirms in the owner tool (#168).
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
- Good: unforgeable: a stolen agent credentials file cannot plant a
  rule (#168).
- Good: `recall` returns two parts: rules the owner set ("follow"),
  and notes ("information only").
- Bad: confirmation inside the tool call (ADR-0015) can no longer make
  a rule. "Make this a rule" in the chat becomes a proposal the owner
  confirms in the owner tool.
- Bad: the most work of all options before the hand-in.
- Bad: against the measured leak it is as weak as Option 1. A rule-like
  note stored as a fact still reaches the readers of a shared topic
  without a question; only the framing in `recall` stands against it.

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
- Good: catches more than rules. The one leak that was not a rule, a
  personal note filed under the shared topic `work`, would be asked
  about too under 5a.
- Bad: more questions. In the first evaluation run 38 of 125 stored
  facts were held back. With 5a it would be 87 of 125. With 5b and only
  the project topic marked it would be 62 of 125. (Computed from the
  results of the run, not a run of its own; how often it asks in real
  use is not measured.)
- Bad: sharing without a question, which a shared topic was meant to
  allow, loses some of its point.
- Bad, 5b only: it protects only where the owner thought of marking the
  topic. With only the project topic marked, 6 of the 7 leaked rules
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

- ADR-0014 (reviewed before others can read), ADR-0015 (how the owner
  confirms), ADR-0029 (memory types in scope), ADR-0043 and ADR-0072
  (evaluation), ADR-0012 (adopting rules of others), ADR-0024 (the
  topics that always ask), ADR-0058 (the answers to the question)
- #168
- Results: `test/evaluation/results/classification-qwen3_14b.md` and
  `classification-qwen3_14b-rules-as-facts.md` (PR #237)
