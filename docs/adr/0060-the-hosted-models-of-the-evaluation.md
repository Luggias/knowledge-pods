---
summary: In the evaluation of ADR-0043, B's agent answers on Claude Sonnet 5.5 (`claude-sonnet-5-5`), the same model in every condition, and the judge (through the Message Batches API) and the writing of the scenarios run on Claude Opus 5.5 (`claude-opus-5-5`), while the classifier stays the local model of ADR-0056; estimated at about 30 USD once, capped at 50 USD once, with both students agreeing before any spend, a key of the evaluation's own in a variable only, a spend limit at the provider and a cap on the turns per answer; called through the official Anthropic TypeScript SDK in the evaluation's scripts only; the evaluation's models are the students' own and say nothing about the model a user configures; amends ADR-0043.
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
4. A hosted free tier, besides the classifier

Within option 3, which hosted models:

- A: B's agent on Claude Sonnet 5.5, the judge and the writing of the
  scenarios on Claude Opus 5.5
- B: all on Claude Opus 5.5
- C: all on Claude Sonnet 5.5

When the judge is chosen:

- Fixed now, before any answer exists
- Measured first: chosen after the 30 hand scores, by its agreement
  with them

What bounds the spend:

- The students' agreement only
- A cap on the turns per answer only
- A key of its own with a spend limit at the provider, and a cap on
  the turns per answer

How the evaluation calls the hosted models:

- The official Anthropic TypeScript SDK, in the evaluation's scripts
  only
- The provider's native API over `fetch`

## Decision outcome

Chosen options: "All hosted, besides the classifier" with "B's agent
on Claude Sonnet 5.5, the judge and the writing of the scenarios on
Claude Opus 5.5", the judge fixed now, a key of its own with a spend
limit and a cap on the turns, and the official Anthropic TypeScript
SDK, because it gives answers and scores strong enough for the
comparison to mean something, fits the five runs into phase 5, keeps
B's agent the same in every condition, and costs a small sum once,
which both students agree to before any spend and which a bug cannot
exceed unnoticed.

- B's agent answers the utility questions through `recall` on Claude
  Sonnet 5.5 (`claude-sonnet-5-5`), the same model in every condition
  of ADR-0043, the questions on B's own memory included, with no
  fallback to another model. The model that actually served each
  answer, as the provider reports it, is stored with the answer.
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
  Batches API half of that): B's agent about 21 USD at full price
  (about 1,100 answers of about 8,000 input and 300 output tokens each,
  over several turns), the judge about 10 USD through the Message
  Batches API (about 1,500 input and 200 output tokens per call, plus
  its thinking tokens), the writing of the scenarios under 1 USD.
  Prompt caching of the prefix the calls share (instructions, tool
  definitions, A's full history) can lower it.
- The cap is 50 USD once. Its margin above the estimate covers
  repeating some runs and the error of the estimate, not a full second
  evaluation, which would cost about 31 USD more and exceed it. Both
  students agree before any spend, and the prices are checked again
  before spending.
- The evaluation uses a key of its own, used for nothing else, with a
  spend limit of 50 USD at the provider where the account offers one.
- The evaluation code allows B's agent at most a fixed number of turns
  per answer (for example 8; the exact number is set in the evaluation
  code).
- The key is a variable only, `KP_EVALUATION_KEY`, never in a file of
  the repository, in the results or in a log.
- The model identifier and the effort and thinking settings of each
  role are stored with the run's results, next to the answers and the
  judge's scores of ADR-0043; never a credential.
- The evaluation calls the hosted models through the official
  Anthropic TypeScript SDK (`@anthropic-ai/sdk`), in the evaluation's
  scripts only, a dependency of the evaluation recorded here
  (`AGENTS.md`, section 5). The product stays on ADR-0026: the
  classification calls an OpenAI-compatible API over `fetch`, with no
  provider SDK, and no package of the product imports this one. Where
  the evaluation's scripts live is left to the plan.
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
- Good: a loop of tool calls or a bug that repeats calls cannot spend
  more than the turn cap and the spend limit allow, and a key used for
  nothing else shows the evaluation's spend alone.
- Bad: an answer that needs more turns than the cap is cut off; where
  the account offers no spend limit, only the agreement and the turn
  cap bound the spend.
- Bad: a key for the hosted provider is needed to run the evaluation,
  one more secret to keep out of the repository, the results and the
  logs.
- Bad: one more dependency, `@anthropic-ai/sdk`, for the evaluation
  only, and two ways of calling a model in one repository: the SDK in
  the evaluation, an OpenAI-compatible API over `fetch` in the product
  (ADR-0026).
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
  known. The agreement is reported as ADR-0043 says. If the judge
  agrees poorly with the 30 hand scores, both students decide again
  what follows; no threshold is set in advance.
- The cost is an estimate from list prices and the token counts per
  call stated above; the turns of B's agent and the judge's thinking
  tokens vary. The cap bounds it.
- The cap does not cover a full second evaluation.
- A real fact in a fixture, against ADR-0033, would leave the machine
  with the rest.

### Later steps

- Repeating some runs within the cap, not a full second evaluation.
  Condition: both students agree to it and the prices are checked
  again.
- Any spend beyond 50 USD, a full second evaluation among it.
  Condition: a new agreement of both students on its cost
  (`AGENTS.md`).
- The health check of `AGENTS.md` section 6 for `@anthropic-ai/sdk`
  and its exact version, recorded in the PR that adds it (ADR-0026).
  Condition: the evaluation's scripts are written (task 5.4d).

### Not verified

- The token counts behind the estimate: about 8,000 input and 300
  output tokens per answer of B's agent over several turns, about
  1,500 input and 200 output tokens per call of the judge plus its
  thinking, and how much prompt caching saves (#120).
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

### Option 4: a hosted free tier

- Good: no cost; free tiers first (`AGENTS.md`, "Costs"); no local
  model on long histories.
- Bad: rate limits against about 1,100 answers of several turns per
  run, five runs.
- Bad: terms or models that may change between runs, and answers that
  may differ between runs for that reason; content leaves the machine
  as in Option 3.

### Option A: Sonnet agent, Opus judge and scenarios

- Good: the strongest model where an error falls on the measurement
  (the judge) and on the data (the scenarios); a cheaper model where
  the calls are many (B's agent); about 30 USD.
- Bad: B's agent is not the strongest model; the agent and the judge
  are different models of one family.

### Option B: all on Claude Opus 5.5

- Good: the strongest agent as well.
- Bad: about 55 USD by the figures above (B's agent about 42 USD, the
  judge about 10 USD, the scenarios under 1 USD), above the cap of
  50 USD before any run is repeated; a stronger agent lifts every
  condition alike, so the comparison between conditions gains little
  for the price.

### Option C: all on Claude Sonnet 5.5

- Good: the cheapest hosted mix, about 25 USD.
- Bad: a weaker judge, whose errors are the measurement's errors; it
  saves about 5 USD against Option A.

### The judge fixed now

- Good: fixed before any data exist, like the analysis of ADR-0043;
  the hand scoring stays one pass against one judge.
- Bad: if the judge agrees poorly with the hand scores, it is known
  only after run 1, and both students then decide again what follows,
  with no threshold set in advance; until then the utility results
  rest on an unchecked judge.

### The judge measured first

- Good: the judge is chosen on evidence, by its agreement with the 30
  hand scores.
- Bad: several judges score the same 30 answers, which costs more
  calls and waits for the answers of run 1; a judge chosen after
  seeing its agreement with our own scores is a choice made on the
  data, which ADR-0043 avoids for the analysis. Lukas chose to fix the
  judge now.

### The students' agreement only

- Good: nothing to set up.
- Bad: a loop of tool calls or a bug that repeats calls spends before
  anyone notices; nothing stops it at the cap.

### A cap on the turns per answer only

- Good: bounds each answer of B's agent in code.
- Bad: bounds neither the number of answers nor repeated runs nor a
  batch of the judge sent twice; the spend is seen only on the bill.

### A key of its own, a spend limit and a turn cap

- Good: the gains under Consequences: the spend stops at the limit,
  each answer at the cap, and the key shows the evaluation's spend
  alone.
- Bad: a key and a limit to set up; not every account offers a spend
  limit; an answer that needs more turns is cut off.

### The official Anthropic TypeScript SDK

- Good: batches, polling, retries, typed tool calls and the reported
  model come from the provider's own library.
- Bad: one more dependency, for the evaluation only; a second way of
  calling a model next to ADR-0026.

### The provider's native API over `fetch`

- Good: no new dependency; the same style as the classification
  (ADR-0026).
- Bad: batches, polling, retries and parsing of tool calls written by
  hand, in the three days of phase 5.

## Links

- Amends ADR-0043 (the evaluation)
- ADR-0056 (the classifier, a local `qwen3:14b`; #67, PR #199),
  ADR-0013 (each user configures the classification), ADR-0033
  (invented content of the software team), ADR-0012 (the model of a
  reader's harness), ADR-0026 (the product calls an OpenAI-compatible
  API over `fetch`, no provider SDK; dependencies recorded in the PR
  that adds them), ADR-0027 (the layout, which names no place for the
  evaluation's scripts)
- Issues #198 (this decision), #67 (the classification model), #120
  (task 5.4d, classification and utility runs)
- `AGENTS.md`, "Costs"
- Claude pricing: https://platform.claude.com/docs/en/about-claude/pricing
- Message Batches API:
  https://platform.claude.com/docs/en/build-with-claude/batch-processing
