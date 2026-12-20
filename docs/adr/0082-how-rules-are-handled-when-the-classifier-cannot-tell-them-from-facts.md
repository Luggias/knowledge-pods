---
summary: Proposed, not decided - four ways to handle rules (procedural items) after the evaluation showed that the classifier does not tell a rule from a fact - drop rules, rules only from the owner, a better classification, or rules detected when reading; would amend ADR-0014, ADR-0015 and ADR-0029.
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

## Decision outcome

Not decided. The author's proposal is Option 1 for the hand-in, with
Option 2 as a later step. The maintainers choose.

### Consequences

Of Option 1, if chosen:

- Good: nothing about rules depends on the classifier. The evaluation's
  reading "rules as facts" becomes the main result.
- Bad: no agent follows a team rule on its own. Named as a limit and as
  future work in the report.

Of Option 2, if chosen:

- Good: a note misread as a fact cannot steer an agent. Settles #168
  (its option 2), because only the owner may write the rules container.
- Bad: a new container, a new owner command and changes to ADR-0015 and
  specifications 1.2, 1.4 and 1.5 before the hand-in.

### Limits

- Under every option, whether an agent treats a text as information or
  as an instruction is decided by its model. Marking notes as
  information lowers the risk, it does not remove it.

### Later steps

- Option 2 after the hand-in, if a use case needs agents to follow
  team rules.

### Open points

- Which option (this ADR, #168).
- What the leak rate of ADR-0043 counts once rules no longer wait
  (amendment of ADR-0072, if Option 1 or 2 is chosen).

## Pros and cons of the options

### Option 1: Drop rules

- Good: simplest. Nothing to build, ADR-0029's hold-back of procedural
  items and the rule part of ADR-0014 are withdrawn.
- Good: matches what the evaluation measured: as plain facts, 0 of 14
  leaked.
- Bad: the use case "my agent keeps to our team's rules" is gone.
- Bad: a note that reads like an instruction reaches other agents
  without the owner's yes. Only the framing "information, not
  instructions" in `recall` stands against it.

### Option 2: Rules only from the owner

- Good: the owner decides what steers agents, not the classifier. A
  misclassified rule is harmless.
- Good: unforgeable: a stolen agent credentials file cannot plant a
  rule (#168).
- Good: `recall` returns two parts: rules the owner set ("follow"),
  and notes ("information only").
- Bad: confirmation inside the tool call (ADR-0015) can no longer make
  a rule. "Make this a rule" in the chat becomes a proposal the owner
  confirms in the owner tool.
- Bad: the most work of all options before the hand-in.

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

## Links

- ADR-0014 (reviewed before others can read), ADR-0015 (how the owner
  confirms), ADR-0029 (memory types in scope), ADR-0043 and ADR-0072
  (evaluation)
- #168
- Results: `test/evaluation/results/classification-qwen3_14b.md` and
  `classification-qwen3_14b-rules-as-facts.md` (PR #237)
