---
summary: In the evaluation of ADR-0043, B's agent answers on Claude Sonnet 5.5 (`claude-sonnet-5-5`), the same model in every condition, and the judge (through the Message Batches API) and the writing of the scenarios run on Claude Opus 5.5 (`claude-opus-5-5`), while the classifier stays the local model of ADR-0056; estimated at about 30 USD once, capped at 50 USD once, with both students agreeing before any spend; the evaluation's models are the students' own and say nothing about the model a user configures; amends ADR-0043.
read_when:
  - Building or running the evaluation (plan task 5.4), its scenarios, the answers of B's agent or the judge.
  - Spending money on a model for the evaluation, or checking its cost.
  - Writing the evaluation chapter of the report.
---

# 0060. The hosted models of the evaluation

- Status: proposed
- Date: 2026-11-29
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #198

## Context and problem statement

The evaluation (ADR-0043) calls a model in four roles: it helps write
the synthetic scenarios, it classifies what `remember` is given, it
answers the utility questions as user B's agent through `recall`, and
it judges each answer correct or not and marks a leak against the
labelled facts. ADR-0043 leaves the models to #67 and requires both
students' agreement on the cost of each. ADR-0056 (#67, PR #199)
decides the classifier only: a local `qwen3:14b` through Ollama,
thinking switched off. The other three roles have no model. B's agent
alone makes about 1,100 calls (50 questions in four conditions and 10
in two, five runs), many with the full history as context, and runs
tool calls over several turns.

In the product, each user configures the classification (ADR-0013,
ADR-0056). The evaluation is the students' own experiment, so its
models are fixed by them, and what they choose there says nothing about
which model a user should run.

## Decision drivers

- A fair comparison: the differences between the conditions of
  ADR-0043 must come from the memory, not from the model, so B's agent
  is the same in every condition.
- The judge has to agree with the 30 answers both students score by
  hand (ADR-0043); its errors are the measurement's errors.
- No recurring cost and no spend without both students' agreement
  (`AGENTS.md`, "Costs").
- Phase 5 leaves about three days for the evaluation (ADR-0043); five
  runs of every model-dependent measurement must fit.
- The content sent is invented throughout (ADR-0033), so it may leave
  the machine.
- Results that can be repeated (ADR-0043).

## Considered options

Where the models run:

1. All local: the model of ADR-0056 in every role
2. B's agent local, the judge hosted
3. All hosted, besides the classifier

Within option 3, which hosted models:

- A: B's agent on Claude Sonnet 5.5, the judge and the writing of the
  scenarios on Claude Opus 5.5
- B: all on Claude Opus 5.5
- C: all on Claude Sonnet 5.5

When the judge is chosen:

- Fixed now, before any answer exists
- Measured first: chosen after the 30 hand scores, by its agreement
  with them

## Decision outcome

Chosen options: "All hosted, besides the classifier" with "B's agent
on Claude Sonnet 5.5, the judge and the writing of the scenarios on
Claude Opus 5.5", the judge fixed now, because it gives answers and
scores strong enough for the comparison to mean something, fits the
five runs into phase 5, keeps B's agent the same in every condition,
and costs a small sum once, which both students agree to before any
spend.

- B's agent answers the utility questions through `recall` on Claude
  Sonnet 5.5 (`claude-sonnet-5-5`), the same model in every condition
  of ADR-0043, the questions on B's own memory included.
- The judge runs on Claude Opus 5.5 (`claude-opus-5-5`) through the
  Message Batches API, at half the price. B's agent is called
  directly, since it runs tool calls over several turns.
- The model that helps write the scenarios is Claude Opus 5.5
  (`claude-opus-5-5`).
- The classifier is the model of ADR-0056, unchanged: a local
  `qwen3:14b` through Ollama, thinking switched off.
- The judge is still checked against the 30 answers scored by hand,
  as ADR-0043 says.
- Cost: estimated at about 30 USD once, at the list prices of
  2026-11-03 (Claude Opus 5.5 4 USD per million input tokens and 20 USD
  per million output tokens, Claude Sonnet 5.5 2 and 10, the Message
  Batches API half of that): B's agent about 21 USD at full price, the
  judge about 10 USD through the Message Batches API, its thinking
  tokens included, the writing of the scenarios under 1 USD.
- The cap is 50 USD once, so that a repeated run is covered. Both
  students agree before any spend, and the prices are checked again
  before spending.
- The model identifiers and settings of each role are stored with the
  run's results, next to the answers and the judge's scores of
  ADR-0043.
- These are the evaluation's models. They say nothing about the model
  a user configures for the classification (ADR-0013, ADR-0056) or the
  model of a reader's harness (ADR-0012).

Amendment of ADR-0043. This ADR replaces two passages of ADR-0043. The
first, a rule under "Decision outcome", "Runs":

> - Which models run follows #67; every model the evaluation calls
>   (writing the scenarios, classifying, answering as B's agent, judging)
>   needs both students' agreement on its cost (AGENTS.md). B's agent
>   alone makes about 1,100 calls (50 questions in four conditions and
>   10 in two, five runs), many with the full history as context.

It now reads: the classifier is the model of ADR-0056; B's agent runs
on Claude Sonnet 5.5, the judge (through the Message Batches API) and
the writing of the scenarios on Claude Opus 5.5 (ADR-0060). Every
model the evaluation calls still needs both students' agreement on its
cost (`AGENTS.md`); ADR-0060 states the estimate and the cap. B's
agent alone still makes about 1,100 calls, many with the full history
as context. The passages "written from templates with help of a model"
and "An LLM judge scores each answer correct or not" keep their
wording; the models they mean follow from this reading.

The second, a consequence under "Consequences":

> - Good: no second language, no external service; it runs on the
>   libraries of the prototype.

It now reads: no second language and no external system to compare
with; the evaluation runs on the libraries of the prototype, and calls
one hosted service, the provider of Claude Sonnet 5.5 and Claude Opus
5.5, for B's agent, the judge and the writing of the scenarios.

On acceptance of this ADR, ADR-0043's status becomes `accepted,
amended by ADR-0060`, and each of the two passages gets a one-line
note pointing here (`docs/agents/adr-workflow.md`, rule 7). Nothing
else in ADR-0043 changes.

### Consequences

- Good: B's agent and the judge are strong models, so a weak result of
  shared memory is less likely to come from an agent that cannot use
  `recall` or a judge that cannot score.
- Good: the same agent in every condition keeps the comparison fair; a
  stronger or weaker agent would lift or lower every condition alike.
- Good: the five runs fit into phase 5; nothing waits for a local
  model on long histories.
- Good: the classification is measured on the setup the project
  documents (ADR-0056).
- Bad: about 30 USD once, up to 50 USD, which needs both students'
  agreement before any spend.
- Bad: everything B's agent and the judge are given leaves the
  machine: the scenarios, the questions, what `recall` returns, A's full
  history, the answers and the labelled facts; the provider may keep
  it. This is acceptable only because all of it is invented
  (ADR-0033).
- Bad: a key for the hosted provider is needed to run the evaluation;
  like every secret it stays out of the repository (`AGENTS.md`).
- Bad: B's agent and the judge come from one provider and one family
  of models; a judge that prefers answers of its own family would
  prefer them in every condition alike, and only the 30 hand scores
  would show it.

### Limits

- The results hold for these models. A hosted model can change or be
  retired by its provider, so a later run may not repeat the results;
  a local model kept as a file would.
- The utility result is that of a strong hosted agent; how a weaker
  agent, for example a local model a user runs, uses `recall` is not
  measured.
- The judge is fixed before its agreement with the hand scores is
  known. The agreement is reported as ADR-0043 says; this ADR does not
  say what follows a low agreement.
- The cost is an estimate from list prices and expected token counts;
  the turns of B's agent and the judge's thinking tokens vary. The cap
  bounds it.
- A real fact in a fixture, against ADR-0033, would leave the machine
  with the rest.

### Later steps

- A repeated run within the cap. Condition: both students agree to it
  and the prices are checked again.
- Any spend beyond 50 USD. Condition: a new agreement of both students
  on its cost (`AGENTS.md`).

### Not verified

- The token counts behind the estimate: how many turns B's agent
  takes per question and how many thinking tokens the judge uses
  (#120).
- That Claude Sonnet 5.5 calls `recall` reliably over several turns
  in every condition (#120).

## Pros and cons of the options

### Option 1: all local

- Good: no cost; nothing leaves the machine; no provider can change
  the model between runs.
- Bad: a 14B model as the judge may not agree with the hand scores,
  and then the utility measurement rests on a weak judge.
- Bad: hours per run: about 1,100 calls of B's agent, many with the
  full history as context, five runs, on one machine.
- Bad: a 14B agent may use `recall` poorly over several turns, so a
  weak result for shared memory may say more about the agent than
  about sharing.

### Option 2: B's agent local, the judge hosted

- Good: a small cost, the judge only; a stronger judge.
- Bad: B's agent has the drawbacks of Option 1: slow on long
  histories, and a weak agent may hide the effect of sharing.
- Bad: the judged answers and the labelled facts leave the machine;
  invented content only (ADR-0033).

### Option 3: all hosted, besides the classifier

- Good: the strongest answers and scores; fast enough for five runs;
  the classifier stays the documented local one.
- Bad: a cost of about 30 USD once; everything the agent and the
  judge are given leaves the machine; the results depend on hosted
  models the project does not control.

### Option A: Sonnet agent, Opus judge and scenarios

- Good: the strongest model where an error falls on the measurement
  (the judge) and on the data (the scenarios); a cheaper model where
  the calls are many (B's agent); about 30 USD.
- Bad: B's agent is not the strongest model; the agent and the judge
  are different models of one family.

### Option B: all on Claude Opus 5.5

- Good: the strongest agent as well.
- Bad: about 60 to 70 USD; a stronger agent lifts every condition
  alike, so the comparison between conditions gains little for the
  price.

### Option C: all on Claude Sonnet 5.5

- Good: the cheapest hosted mix, about 25 USD.
- Bad: a weaker judge, whose errors are the measurement's errors; it
  saves about 5 USD against Option A.

### The judge fixed now

- Good: fixed before any data exist, like the analysis of ADR-0043;
  the hand scoring stays one pass against one judge.
- Bad: if the judge agrees poorly with the hand scores, that is only
  reported, and the utility results carry it.

### The judge measured first

- Good: the judge is chosen on evidence, by its agreement with the 30
  hand scores.
- Bad: several judges score the same 30 answers, which costs more
  calls and waits for the answers of run 1; a judge chosen after
  seeing its agreement with our own scores is a choice made on the
  data, which ADR-0043 avoids for the analysis. Lukas chose to fix the
  judge now.

## Links

- Amends ADR-0043 (the evaluation)
- ADR-0056 (the classifier, a local `qwen3:14b`; #67, PR #199),
  ADR-0013 (each user configures the classification), ADR-0033
  (invented content of the software team), ADR-0012 (the model of a
  reader's harness)
- Issues #198 (this decision), #67 (the classification model), #120
  (task 5.4d, classification and utility runs)
- `AGENTS.md`, "Costs"
- Claude pricing: https://platform.claude.com/docs/en/about-claude/pricing
- Message Batches API:
  https://platform.claude.com/docs/en/build-with-claude/batch-processing
