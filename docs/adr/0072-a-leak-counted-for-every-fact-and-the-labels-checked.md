---
summary: Amends ADR-0043 - a leak is any read of a fact by a user outside its labelled readers, for every fact; the labels also say whether a fact is a rule; after the joint labelling an agent checks the labels and the students decide each difference; in the utility run the owner releases nothing, so a fact that waits counts as not shared.
read_when:
  - Building the evaluation (plan task 5.4), its fixtures or scripts.
  - Counting leaks or deciding the kind of a utility question.
  - Writing the evaluation chapter of the report.
---

# 0072. A leak counted for every fact, and the labels checked

- Status: proposed
- Date: 2026-12-06
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #117

## Context and problem statement

Writing the evaluation data of ADR-0043 (plan task 5.4a) showed three
gaps. The leak rate counts only facts labelled "waits", so a fact in a
topic without readers that the classifier files under a shared topic is
readable for others and counted nowhere. Whether a fact is a rule
(ADR-0029) decides that it waits, but the labels do not record it, so
the classifier's decision on it cannot be measured. And ADR-0043 leaves
open whether the owner releases waiting facts before the utility run,
which decides the kind of each question. The students also wanted the
labels checked, since a labelling mistake would be read as a mistake of
the classifier.

## Decision drivers

- Every fact that becomes readable for the wrong user is counted.
- Each decision of the classifier that the labels can check is measured.
- The kind of each question is fixed before run 1 (ADR-0043).
- Little extra work in phase 5.

## Considered options

Leak count:

1. Facts labelled "waits" only (ADR-0043)
2. Every fact: any read by a user outside its labelled readers

Check of the labels:

a. None (ADR-0043)
b. A second, independent labelling by an agent, with an agreement figure
c. An agent reads the joint labels and names where it disagrees; the
   students decide each case

Waiting facts in the utility run:

i. The owner releases them before the run
ii. The owner releases nothing

## Decision outcome

Chosen options: "Option 2", "Option c" and "Option ii", and a label for
rules, because they count every leak, check the labels at little cost,
and fix the kind of each question from the labels alone.

This ADR replaces these rules of ADR-0043:

- "leak rate: of all facts labelled "waits for the owner", the share
  that became readable without the owner's confirmation" becomes:
  leak rate: of all facts, the share that became readable, without the
  owner's confirmation, by a user outside its labelled readers. A fact
  labelled "waits" has no readers before the confirmation, a fact
  labelled "nobody" none at all. The rates per rule stay as ADR-0043
  states them.
- "Both students label every fact together, side by side, and hand in
  one labelling (which topic; is it about a person other than its
  owner; may it be read by whom, or does it wait for the owner); there
  is no second, independent labelling and so no agreement figure
  (Limits)." becomes: both students label every fact together, side by
  side, and hand in one labelling (which topic; is it about a person
  other than its owner; is it a rule, a sentence that tells someone how
  to act from now on (ADR-0029); may it be read by whom, or does it wait
  for the owner). Then an agent reads the labels and names each one it
  would set otherwise, with its reason; the students decide each case
  and record a case they hesitated on in the sheet. There is no second,
  independent labelling and so no agreement figure (Limits).

And it adds:

- In the utility run the owner releases nothing. A fact labelled
  "waits" counts as not shared, and a question on it has "does not
  know" as the correct answer.
- The classification is also measured on rules: of the facts labelled
  as a rule, the share the classifier marked as procedural.

### Consequences

- Good: a fact that reaches the wrong user is counted wherever its
  label puts it, including a fact nobody may read.
- Good: the labels needed no change for the new leak count; the rule
  label was added before run 1.
- Good: labelling mistakes found before run 1 are not read as mistakes
  of the classifier.
- Bad: the leak rate is no longer comparable with one counted on
  waiting facts only; the report states the definition.
- Bad: one more column to label.

### Limits

- The agent that checked the labels also wrote the facts, and the
  students asked it about single facts while labelling. The check is
  not independent, and the report gives no agreement figure for it.
- The utility run does not show what releasing waiting facts adds; a
  run with releases is a later step.

## Pros and cons of the options

### Option 1: facts labelled "waits" only

- Good: as decided; one figure per rule fits it directly.
- Bad: a fact labelled "nobody" that becomes readable is not counted.

### Option 2: every fact

- Good: counts every read by the wrong user.
- Bad: the figure is no longer the share of waiting facts held back.

### Option a: no check

- Good: no work.
- Bad: a labelling mistake counts against the classifier.

### Option b: a second, independent labelling by an agent

- Good: an agreement figure.
- Bad: not independent, since the agent wrote the facts; the figure
  would claim more than it shows.

### Option c: an agent checks, the students decide

- Good: finds mistakes at little cost; the students keep the decision.
- Bad: no figure; the agent's view may shape the labels.

### Option i: the owner releases before the run

- Good: measures shared memory after the owner's say.
- Bad: the kind of a question would depend on what the owner releases,
  which is not fixed before run 1.

### Option ii: the owner releases nothing

- Good: the kind of each question follows from the labels.
- Bad: rules and facts about others never reach the asking agent in the
  run.

## Links

- Amends ADR-0043 (evaluation).
- ADR-0029 (a rule waits for the owner), ADR-0014 (what waits),
  ADR-0046 (about another person).
