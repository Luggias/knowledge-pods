---
summary: In the evaluation of ADR-0043, B's agent answers on Claude Sonnet 5.5 (`claude-sonnet-5-5`), the same model in every condition with no fallback, and the judge (through the Message Batches API) and the writing of the scenarios run on Claude Opus 5.5 (`claude-opus-5-5`), while the classifier stays the local model of ADR-0056; estimated at about 30 USD once before B's agent's thinking, which a pilot measures before both students agree to the full spend (the pilot and the writing of the scenarios together under 2 USD), capped at 50 USD once; spend bounded by a key of the evaluation's own in `KP_EVALUATION_KEY` only, a spend limit at the provider, a cost counter in code and a turn cap per answer; an answer cut off or refused counts as incorrect; called through the official Anthropic TypeScript SDK in a folder of its own outside the npm workspace; the evaluation's models say nothing about the model a user configures; amends ADR-0043.
read_when:
  - Building or running the evaluation (plan task 5.4), its scenarios, the answers of B's agent or the judge.
  - Spending money on a model for the evaluation, or checking its cost.
  - Adding the evaluation's scripts or the Anthropic SDK, or changing the lint rules of the packages.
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
alone gives about 1,100 answers (50 questions in four conditions and
10 in two, five runs), each over several calls, since it runs tool
calls over several turns, and many with the full history as context.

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
- No recurring cost and no spend without both students' agreement;
  free tiers first (`AGENTS.md`, "Costs").
- Phase 5 leaves about three days for the evaluation (ADR-0043); five
  runs of every model-dependent measurement must fit.
- The content sent is invented throughout (ADR-0033), so it may leave
  the machine.
- Results that can be repeated (ADR-0043).
- The product stays free of a provider SDK (ADR-0026).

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
- D: B's agent as in A, the judge on a model of another provider

Thinking of B's agent:

- With thinking, as Claude Sonnet 5.5 runs by default
- Without thinking

When the judge is chosen:

- Fixed now, before any answer exists
- Measured first: chosen after the 30 hand scores, by its agreement
  with them

How the spend is agreed:

- A pilot measures the token counts, both students re-estimate and
  agree within the cap
- A pilot, a re-estimate, and the cap raised to fit it

What bounds the spend:

- The students' agreement only
- A cap on the turns per answer only
- A key of its own with a spend limit at the provider, a cost counter
  in code, and a cap on the turns per answer

How the evaluation calls the hosted models:

- The official Anthropic TypeScript SDK
- The provider's native API over `fetch`

Where the evaluation's scripts and the SDK live:

- A folder of its own outside the npm workspace, with its own
  `package.json`, like `demo/`
- Under `test/`, with the SDK as a development dependency of the root
- A package `packages/evaluation` in the workspace

## Decision outcome

Chosen options: "All hosted, besides the classifier" with "B's agent
on Claude Sonnet 5.5, the judge and the writing of the scenarios on
Claude Opus 5.5", B's agent with thinking, the judge fixed now, a pilot
before the agreement within the cap, a key of its own with a spend
limit, a cost counter and a turn cap, the official Anthropic TypeScript
SDK, in a folder of its own outside the npm workspace, because it gives
answers and scores strong enough for the comparison to mean something,
fits the five runs into phase 5, keeps B's agent the same in every
condition, costs a small sum once that both students agree to on
measured numbers and that a bug cannot exceed, and keeps the provider
SDK out of the product.

Models:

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
- The effort and thinking settings of each role are fixed before run 1,
  B's agent with thinking on; they are stored with the results.
- The judge is still checked against the 30 answers scored by hand,
  as ADR-0043 says.
- The utility runs use the local Solid server (ADR-0021), so no hosted
  Pod address and no WebID of a test account reaches the provider.

Answers:

- B's agent takes at most a fixed number of turns per answer (for
  example 8). The number is fixed before run 1, the same in every
  condition, and stored with the results.
- An answer cut off by the turn cap or by the output limit
  (`max_tokens`), or refused by the model, counts as incorrect.
- A call that fails at the provider even after its retries is run
  again and never scored as incorrect; that it was run again is stored
  with the results.

Cost:

- Estimated at about 30 USD once, at the list prices of 2026-11-03
  (Claude Opus 5.5 4 USD per million input tokens and 20 USD per
  million output tokens, Claude Sonnet 5.5 2 and 10, the Message
  Batches API half of that):
  - B's agent about 21 USD at full price: about 1,100 answers of about
    8,000 input and 300 output tokens each, over several calls. Its
    thinking tokens, billed as output, are not in this figure: they
    are unknown until the pilot, and so is the size of the condition
    with the full history.
  - The judge about 10 USD through the Message Batches API: about
    1,100 calls of about 1,500 input and 200 output tokens each, and
    about 400 thinking tokens each assumed.
  - The writing of the scenarios under 1 USD.
  - Prompt caching of the prefix the calls share (instructions, tool
    definitions, A's full history) can lower it.
- The writing of the scenarios (task 5.4a) and a pilot come first,
  together under 2 USD; both students agree to these small spends when
  they accept this ADR. The pilot is a few answers per condition that
  measure the real token counts, the thinking tokens of B's agent and
  the size of the condition with the full history among them. Both
  students then estimate again and agree to the full spend before it
  starts, and the prices are checked again before spending.
- The cap is 50 USD once, the writing of the scenarios and the pilot
  included. Its margin above the estimate covers repeating some runs
  and the error of the estimate, not a full second evaluation, which
  would cost about 31 USD more and exceed it.

What bounds the spend:

- The evaluation uses a key of its own, used for nothing else, with a
  spend limit of 50 USD at the provider where the account offers one.
- A cost counter in the evaluation code sums the `usage` of every
  response at the list prices and stops the evaluation at 50 USD, so
  the cap holds where the account offers no spend limit. Its total
  covers everything the cap covers (the writing of the scenarios, the
  pilot, the five runs and every repeated run). Every paid call is
  made from one machine, which keeps the total in the evaluation's
  git-ignored results folder, together with the worst case of every
  call and batch sent but not yet answered. Before a call or a batch
  is sent, the total, plus the worst case of those still open, plus
  its own worst case, is checked against 50 USD, and its own worst
  case is written to the file with that check, one call or batch at a
  time across all scripts (for example under a lock file); what does
  not fit is not sent, and a batch that does not fit may be split.
  After the response, its worst case is replaced by the usage. A
  worst case left by a script that stopped stays counted until it is
  removed by hand. A worst case is its input tokens (counted with
  `messages.countTokens`) at the price of a cache write of the longest
  cache lifetime the call uses where caching is on (a write for one
  hour costs more than one for five minutes), and at the input price
  otherwise, plus its `max_tokens` at the output price, which includes
  thinking. Each request of a batch
  carries its own `max_tokens`. Calls through the Message Batches API
  are priced at half, as the provider bills them. The counter's price
  list holds the input, output and cache-read prices of each model and
  the cache-write prices of both cache lifetimes, and the usage it
  sums includes the cache tokens the provider reports, the writes
  split by lifetime.
- The scripts read the key from the variable `KP_EVALUATION_KEY` only,
  and stop before any call if it is unset or empty, or if any variable
  whose name starts with `ANTHROPIC_` is set. They pass the key
  (`apiKey`), no token (`authToken: null`) and the provider's address
  (`baseURL`) to the SDK explicitly. In `@anthropic-ai/sdk` 1.14.0, the
  latest stable release on 2026-11-30, a credential passed in code stops
  the SDK from reading credentials from the environment; version
  0.133.0, given only `apiKey`, read `ANTHROPIC_AUTH_TOKEN` as well and
  sent it as a second credential. Both read `ANTHROPIC_CUSTOM_HEADERS`
  and apply its headers after the key, so that variable could replace or
  add a credential, and `ANTHROPIC_BASE_URL` would send the calls
  elsewhere. Stopping on every `ANTHROPIC_` variable closes these and
  any `ANTHROPIC_` variable a later version reads; checked again at the
  health check.
- The key is set only for the evaluation's command, for example from a
  git-ignored env file, never in the shell profile. It is never in a
  file of the repository, in the results or in a log.
- What is stored with the results is the model identifier and the
  effort, thinking and turn settings of each role, never a credential.

Code:

- The evaluation calls the hosted models through the official
  Anthropic TypeScript SDK (`@anthropic-ai/sdk`; 1.14.0, Apache-2.0,
  the latest stable release according to the npm registry on
  2026-11-30), a dependency of the evaluation recorded here
  (`AGENTS.md`, section 5). The version the health check finds is
  recorded in the PR that adds it.
- The evaluation's scripts and the SDK live in a folder of their own,
  `evaluation/`, outside the npm workspace, with their own
  `package.json`, as `demo/` does (ADR-0038, ADR-0049). Unlike
  `demo/`, CI checks it: `evaluation/` has a `tsconfig.json` that the
  root lint finds. CI installs the folder
  (`npm ci --prefix evaluation`) before the root lint, which then
  covers it, and runs its type check and unit tests, with no call to
  a provider and no key; a local `npm run lint` needs the folder
  installed as well. The root Prettier check covers it.
- A lint rule (`no-restricted-imports`) forbids `@anthropic-ai/sdk` in
  `packages/*`, added to the entries of that rule the packages have
  already, since a later entry of the same rule replaces an earlier
  one. The product stays on ADR-0026: the classification
  calls an OpenAI-compatible API over `fetch`, with no provider SDK.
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
cost (`AGENTS.md`); ADR-0060 states the estimate, the pilot and the
cap. B's agent alone gives about 1,100 answers, each over several
calls, many with the full history as context. The passages "written
from templates with help of a model" and "An LLM judge scores each
answer correct or not" keep their wording; the models they mean follow
from this reading.

The second, a consequence under "Consequences":

> - Good: no second language, no external service; it runs on the
>   libraries of the prototype.

It now reads: no second language and no external system to compare
with; the evaluation runs on the libraries of the prototype, and calls
one hosted service, the provider of Claude Sonnet 5.5 and Claude Opus
5.5, for B's agent, the judge and the writing of the scenarios. The
sentence "need no second language or external system" under "Decision
outcome" keeps its wording: "external system" there means a system to
compare with, as in this reading.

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
- Good: both students agree to the full spend on measured token
  counts, not on a guess.
- Good: a loop of tool calls or a bug that repeats calls cannot spend
  more than the turn cap, the cost counter and the spend limit allow,
  and a key used for nothing else shows the evaluation's spend alone.
- Good: the SDK never enters the workspace's lock file, and the lint
  rule keeps it out of the product.
- Bad: about 30 USD once before B's agent's thinking, up to 50 USD,
  which needs both students' agreement before any spend; the pilot
  adds a step before run 1.
- Bad: everything B's agent and the judge are given leaves the
  machine: the scenarios, the questions, what `recall` returns, A's full
  history, the answers and the labelled facts; the provider may keep
  it. This is acceptable only because all of it is invented
  (ADR-0033).
- Bad: an answer that needs more turns than the cap, or more output
  than `max_tokens`, is cut off and counts as incorrect, as does a
  refused one; all three lower the score of the condition they fall
  in. A call that fails at the provider is run again instead, which
  costs again.
- Bad: a key for the hosted provider is needed to run the evaluation,
  one more secret to keep out of the repository, the results, the logs
  and the shell profile.
- Bad: one more dependency, `@anthropic-ai/sdk`, for the evaluation
  only, a second folder with its own install next to `demo/`, and two
  ways of calling a model in one repository: the SDK in the
  evaluation, an OpenAI-compatible API over `fetch` in the product
  (ADR-0026).
- Bad: CI installs the SDK and runs the evaluation's checks, a little
  more CI time; fixtures committed under `evaluation/` must pass the
  Prettier check.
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
- The estimate leaves out the thinking tokens of B's agent until the
  pilot; the pilot measures a few answers, so the full run can still
  differ. The cost counter and the cap bound it.
- The cost counter counts at the list prices from the usage the
  provider reports. A price that changes between the check and the
  bill, a paid call made from a second machine against the rule above,
  a retry of the SDK after a timeout the provider still billed
  (counted once), a total that is deleted or reset in the git-ignored
  folder or lost with a fresh clone (the count starts at 0), and an
  input count of `messages.countTokens`, an estimate, below the tokens
  billed are bounded only by the spend limit at the provider.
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
  (recent release, commit activity, adoption, licence), with its exact
  version and release date, recorded in the PR that adds it
  (ADR-0026). Condition: task 5.4a, the first task that calls the SDK.
- `.env.example` names `ANTHROPIC_API_KEY` "for evaluation"; that
  comment is corrected to `KP_EVALUATION_KEY` in the PR that adds the
  evaluation's scripts. Condition: the same PR.

### Not verified

- The token counts behind the estimate: about 8,000 input and 300
  output tokens per answer of B's agent over several calls and its
  thinking tokens, the size of the condition with the full history,
  about 1,500 input, 200 output and 400 thinking tokens per call of
  the judge, and how much prompt caching saves; measured by the pilot
  (#120).
- That Claude Sonnet 5.5 calls `recall` reliably over several turns
  in every condition (#120).

## Pros and cons of the options

### Option 1: all local

- Good: no cost; nothing leaves the machine; no provider can change
  the model between runs.
- Bad: a 14B model as the judge may not agree with the hand scores,
  and then the utility measurement rests on a weak judge.
- Bad: hours per run: about 1,100 answers of B's agent, each over
  several calls, many with the full history as context, five runs, on
  one machine.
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
- Bad: a cost of about 30 USD once and more; everything the agent and
  the judge are given leaves the machine; the results depend on hosted
  models the project does not control.

### Option 4: a hosted free tier

- Good: no cost; free tiers first (`AGENTS.md`, "Costs"); no local
  model on long histories.
- Bad: rate limits against about 1,100 answers of several calls each
  per run, five runs.
- Bad: terms or models that may change between runs, and answers that
  may differ between runs for that reason; content leaves the machine
  as in Option 3.

### Option A: Sonnet agent, Opus judge and scenarios

- Good: the strongest model where an error falls on the measurement
  (the judge) and on the data (the scenarios); a cheaper model where
  the answers are many (B's agent); about 30 USD.
- Bad: B's agent is not the strongest model; the agent and the judge
  are different models of one family.

### Option B: all on Claude Opus 5.5

- Good: the strongest agent as well.
- Bad: about 53 USD by the figures above (B's agent about 42 USD, the
  judge about 10 USD, the scenarios under 1 USD), above the cap of
  50 USD before B's agent's thinking and before any run is repeated; a
  stronger agent lifts every condition alike, so the comparison
  between conditions gains little for the price.

### Option C: all on Claude Sonnet 5.5

- Good: the cheapest hosted mix, about 25 USD.
- Bad: a weaker judge, whose errors are the measurement's errors; it
  saves about 5 USD against Option A.

### Option D: a judge of another provider

- Good: a judge that does not share the family of B's agent, so it
  cannot prefer its own family's answers.
- Bad: a second key, a second SDK and more cost; the preference it
  would avoid is checked by the 30 hand scores anyway.

### B's agent with thinking

- Good: the model as it runs by default, stronger over several turns
  of tool calls.
- Bad: its thinking tokens are billed as output and unknown until the
  pilot.

### B's agent without thinking

- Good: fewer output tokens, a cost known in advance.
- Bad: a weaker agent over several turns of tool calls, which may hide
  the effect of sharing, as a weak local agent would.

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

### A pilot, a re-estimate and an agreement within the cap

- Good: the full spend is agreed on measured numbers; the cap stays
  what both students set in advance.
- Bad: a step before run 1; a re-estimate above the cap needs a new
  agreement.

### A pilot, a re-estimate and the cap raised to fit it

- Good: the evaluation never stops for lack of budget.
- Bad: the cap no longer bounds anything set in advance; the spend
  follows the estimate, whatever it is.

### The students' agreement only

- Good: nothing to set up.
- Bad: a loop of tool calls or a bug that repeats calls spends before
  anyone notices; nothing stops it at the cap.

### A cap on the turns per answer only

- Good: bounds each answer of B's agent in code.
- Bad: bounds neither the number of answers nor repeated runs nor a
  batch of the judge sent twice; the spend is seen only on the bill.

### A key of its own, a spend limit, a cost counter and a turn cap

- Good: the gains under Consequences: the spend stops at the limit or
  at the counter, each answer at the cap, and the key shows the
  evaluation's spend alone.
- Bad: a key, a limit and a counter to set up; not every account
  offers a spend limit; an answer that needs more turns is cut off;
  paid calls must all run from the one machine that keeps the total,
  never from the other student's, and one large batch may have to be
  split to fit.

### The official Anthropic TypeScript SDK

- Good: batches, polling, retries, typed tool calls and the reported
  model come from the provider's own library.
- Bad: one more dependency, for the evaluation only; a second way of
  calling a model next to ADR-0026; its fallbacks to other variables
  and a login profile have to be closed by passing the key and the
  address explicitly and by stopping on any `ANTHROPIC_` variable,
  one of them perhaps set in the shell for something else. Weighed:
  stopping only on `ANTHROPIC_AUTH_TOKEN` (and
  `ANTHROPIC_CUSTOM_HEADERS`), less in the way, but a variable a later
  version reads would not be covered.

### The provider's native API over `fetch`

- Good: no new dependency; the same style as the classification
  (ADR-0026).
- Bad: batches, polling, retries and parsing of tool calls written by
  hand, in the three days of phase 5.

### A folder of its own outside the workspace

- Good: the SDK is never in the workspace's lock file or in the
  dependency tree of a package; the same pattern as `demo/`.
- Bad: a second install and its own type check, as for `demo/`; the
  scripts cannot be type-checked together with the packages. Weighed:
  CI checking only its style, with its type check and tests run by
  hand, which installs less in CI; rejected because the root lint is
  type-aware and fails on a folder CI never installed, and because
  the cost counter and the key check would go untested.

### Under `test/`, with the SDK as a root development dependency

- Good: no second install; next to the tests against the Solid server
  (ADR-0021).
- Bad: the SDK is in the root's dependency tree and reachable from
  every package; only the lint rule would keep it out of the product.

### A package `packages/evaluation`

- Good: built and checked with the other packages.
- Bad: amends ADR-0027, whose packages are the product; the SDK in
  the workspace's lock file.

## Links

- Amends ADR-0043 (the evaluation)
- ADR-0056 (the classifier, a local `qwen3:14b`; #67, PR #199),
  ADR-0013 (each user configures the classification), ADR-0033
  (invented content of the software team), ADR-0012 (the model of a
  reader's harness), ADR-0021 (the local Solid server), ADR-0026 (the
  product calls an OpenAI-compatible API over `fetch`, no provider
  SDK; dependencies recorded in the PR that adds them), ADR-0027 (the
  packages of the workspace), ADR-0038 and ADR-0049 (`demo/` outside
  the workspace)
- Issues #198 (this decision), #67 (the classification model), #120
  (task 5.4d, classification and utility runs)
- `AGENTS.md`, "Costs" and section 6
- Claude pricing: https://platform.claude.com/docs/en/about-claude/pricing
- Message Batches API:
  https://platform.claude.com/docs/en/build-with-claude/batch-processing
- Anthropic TypeScript SDK:
  https://github.com/anthropics/anthropic-sdk-typescript
