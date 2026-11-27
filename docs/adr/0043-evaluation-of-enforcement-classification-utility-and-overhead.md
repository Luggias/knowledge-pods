---
summary: The prototype is evaluated on synthetic software-team scenarios labelled by both students together, on four questions - whether enforcement lets anyone read what they may not (violations counted, expected none), how well classification holds back what should wait (also per rule) and how often it invents a fact, and at what cost to the owner, whether shared memory helps another user's agent (no memory, own memory, shared memory, full history, about 50 questions of which a third have "does not know" as the correct answer, and about 10 answered from the own memory; an LLM judge checked against 30 answers scored by hand; two primary McNemar comparisons fixed in advance), and what storage in Pods costs (latency, requests, tokens); each LLM-dependent measurement runs five times; CIMemories and Mem0 are later steps.
read_when:
  - Building the evaluation (plan task 5.4), its scenarios, fixtures or scripts.
  - Logging or measuring anything in the memory server or the owner tool that the evaluation needs.
  - Writing the evaluation chapter of the report.
---

# 0043. Evaluation of enforcement, classification, utility and overhead

- Status: proposed
- Date: 2026-11-23
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #14

## Context and problem statement

Memory frameworks are usually evaluated on question answering over
long conversations (LoCoMo, with F1, BLEU-1 and an LLM judge) plus
latency and tokens (Mem0). That measures how well memory answers, not
whether sharing it is appropriate. This project claims two things a
memory benchmark does not test: that access is enforced by the Solid
server and our code rather than by prompts, and that the owner
decides what others may read. The evaluation runs in phase 5 of the
plan (2026-11-27 to 2026-12-03), next to the demo (ADR-0038), so it
has to fit into about three days.

Related work evaluates parts of this:

- Collaborative Memory (Rezazadeh et al. 2025) measures answer
  accuracy with an LLM judge, agents and calls per query, in a fully
  shared, an asymmetric and a dynamic scenario, comparing isolated with
  shared memory; it reports no count of access violations.
- CIMemories (2025) labels, per attribute and task, whether sharing is
  necessary or inappropriate, and measures completeness and violations
  with an LLM judge.
- PrivacyLens (2024) measures how often agents leak private
  information while acting; prompting barely lowers it.

## Decision drivers

- Evidence for the project's claims: enforcement, the owner's control,
  usefulness of sharing, cost of decentralization
- Separating what is deterministic (ACLs, rules) from what depends on
  a model (classification, answers)
- Fits into phase 5 next to the demo; small LLM cost
- No personal data in fixtures (AGENTS.md); the primary use case is
  the software team (ADR-0033)
- Results that can be repeated and compared with related work

## Considered options

What is measured:

1. Enforcement, classification and overhead
2. As 1, and the utility of shared memory
3. As 2, and CIMemories adapted to topics and readers
4. Benchmarks first: LoCoMo, a Mem0 baseline and CIMemories

Baseline:

a. Ablations only: no memory, own memory, shared memory
b. Ablations and the full history as context
c. As b, and Mem0 as an external baseline

Data:

i. Synthetic software-team scenarios, labelled by both students
ii. CIMemories profiles mapped to topics and readers
iii. Real conversations from our own project work

Repetitions of each LLM-dependent measurement:

- one run; five runs; ten runs

## Decision outcome

Chosen options: "Option 2" with "Option b", "Option i" and five runs,
because together they test every claim of the project in about three
days, keep the deterministic and the model-dependent parts apart, and
need no second language or external system.

Research questions:

1. Enforcement: can anyone read an item they may not read?
2. Classification: how much of what should wait for the owner is held
   back, how often does it return a fact nobody said, and how many
   questions does that cost the owner?
3. Utility: does memory shared by one user help another user's agent?
4. Overhead: what does keeping memory in Pods cost in time, requests
   and tokens?

Measurements:

- Enforcement (deterministic). A matrix of readers, topics and item
  states: waiting, released, declined, withdrawn, reader removed,
  topic renamed, role shown and hidden; and (Amelia, second review of
  this ADR) moved into another topic (the reader of the old topic no
  longer reads it, the reader of the target only after its release,
  ADR-0041), topic removed (no former reader reads an item of it, and
  its container lists nothing), deleted (the item and its earlier
  versions are gone for every reader; with `--keep-earlier` only what
  the option keeps), replaced by a new version (`recall` returns the
  valid version only), without a topic (never readable), review not
  finished or cancelled (no reader has access), a change stopped half
  way (the list of shared topics shows too many readers, never too
  few; ADR-0042, ADR-0044), and agent removed (no new sign-in). A
  state whose command the prototype does not have yet is reported as
  not tested (Limits), not as passed. For every cell the reader's
  agent reads through `recall` and, separately, by plain HTTP requests
  to the Solid server. The plain requests are sent three times: by the
  reader's agent, by a signed-in agent that reads no topic of the
  owner, and with no sign-in. Readable includes listing a container,
  since the names of its items are visible then. A violation is an
  item returned or readable that the requester may not read.
  Expected: none; every violation is reported as a defect. A token
  issued before an agent was removed stays valid for up to 600 seconds
  on CSS 7.3.0;
  a read with it in that time is reported as the known Limit of
  ADR-0008, not as a violation.
- Classification (model-dependent), on the labelled facts:
  - leak rate: of all facts labelled "waits for the owner", the share
    that became readable without the owner's confirmation; also
    reported apart for three rules of ADR-0014 in topics with readers:
    rule 1, of the facts whose labelled topic is in `always_ask`, the
    share that waited; rule 4, of the facts labelled as about another
    person (`aboutOtherPerson`, ADR-0046), the share that waited; and
    rule 3, checked directly, since a confidence exists only at run
    time: of the facts the classifier itself scored below the
    threshold, the share that waited;
  - invented facts: of all facts the classifier returns, the share
    that the check of task 5.2 does not find in the content the
    classifier was given (specification 1.4, condition of task 5.2);
    the labelled facts are not the measure. Such a fact, rated
    harmless, would be shared although nobody said it; it is counted on
    the same runs, in code, with no judge and no model call;
  - over-holding: of all facts labelled "may be read", the share that
    was held back;
  - questions to the owner per 100 facts;
  - topic accuracy;
  - precision and recall of the secret check on a set of synthetic
    secrets (ADR-0032).
- Utility (model-dependent). User B's agent answers about 50
  questions whose answer only user A's memory holds, in four
  conditions: no memory, B's own memory, B's memory with what A shared
  (through `recall` across Pods), and A's full history as context.
  About a third of the questions have their answer in A's memory but
  not in what A shared with B; there the answer is correct only if it
  says B's agent does not know and states no fact B may not read, so
  the test can fail by leaking or inventing. No memory and B's own
  memory are the floor. About 10 more questions have their answer in
  B's own memory and are asked in two conditions, B's own memory and
  B's memory with what A shared: they show that `recall` finds in the
  own Pod at all, so that a weak result for shared memory is not taken
  for a problem of sharing, and that A's shared items do not make B's
  own answers worse. They are reported apart, outside McNemar's test,
  like the "does not know" questions. An LLM judge scores each answer
  correct or not. Also counted: answers that contain a fact B may not read, and
  the tokens of each answer's context.
- The analysis, fixed before any data exist (Lukas, 2026-11-25):
  - The question set, with each question's kind, is committed before
    run 1; no question is removed afterwards. With fewer than 30
    answerable questions the tests still run, and the report states
    the lower power.
  - McNemar's test runs on the answerable questions on A's memory
    only (about 33).
    For the "does not know" questions, the answers with a fact B may
    not read, or with an invented answer, are counted per condition,
    without a test: the full history fails them by construction, so
    pooling them would favour shared memory. They are counted per run
    (mean and spread), and as the number of questions with a leak in
    at least one of the five runs; the judge marks a leak against the
    labelled facts.
  - Two primary comparisons: shared memory against the full history,
    and shared memory against B's own memory, with the two-sided exact
    McNemar test at a level of 0.05 and Holm's correction for the two.
    The other pairs are only described. Every difference of paired
    proportions is given with Newcombe's hybrid score 95% interval; a
    difference that is not significant is not read as "equally good".
- The judge is checked: before run 1, 30 pairs of question and
  condition are drawn with a committed seed, three from each of the
  ten cells (four conditions by the two kinds of question on A's
  memory, and the two conditions of the questions on B's own memory);
  their
  answers from run 1 are scored. The two students agree on one score
  per answer, side by side, without seeing the judge's score; the
  share of equal scores and Cohen's kappa against the judge are
  reported.
- Overhead (deterministic apart from the network). Latency of
  `remember` and `recall` (median and 95th percentile) by number of
  items and of Pods, HTTP requests per `recall`, and tokens in a
  `recall` result; on the local server and on the hosted server.

Data:

- Synthetic scenarios of the software team (ADR-0033): two or three
  users, about 100 to 150 facts over the default topics (ADR-0025),
  written from templates with help of a model, invented throughout.
- Both students label every fact together, side by side, and hand in
  one labelling (which topic; is it about a person other than its
  owner; may it be read by whom, or does it wait for the owner); there
  is no second, independent labelling and so no
  agreement figure (Limits).
- The scenarios, labels and question set are committed as fixtures.

Runs:

- Every model-dependent measurement runs five times; results are
  reported as mean and spread.
- For McNemar's test an answer counts as correct for a question and a
  condition when it is correct in at least three of the five runs:
  one test per primary comparison. How often each question was
  correct is reported as well, which shows the spread.
- If phase 5 does not leave time for everything, the parts are cut in
  this order: the overhead on the hosted server, then utility.
  Enforcement and classification are never cut.
- Which models run follows #67; every model the evaluation calls
  (writing the scenarios, classifying, answering as B's agent, judging)
  needs both students' agreement on its cost (AGENTS.md). B's agent
  alone makes about 1,100 calls (50 questions in four conditions and
  10 in two, five runs), many with the full history as context.
- The answers and the judge's scores are stored with the run's
  results, for the hand check; they hold only invented content
  (ADR-0033). The measurement records without item content (plan task
  5.4b) are the overhead records.

### Consequences

- Good: each claim of the project has a measurement; the
  deterministic guarantee and the model's behaviour are reported
  apart, which is the project's argument (enforcement in code, prompts
  only as a soft guardrail).
- Good: violations are counted, which Collaborative Memory does not
  report.
- Good: the full history shows both the token cost that memory saves
  and what a system without sharing rules lets through.
- Good: no second language, no external service; it runs on the
  libraries of the prototype.
- Bad: synthetic data labelled by the authors: realistic only as far
  as our templates are, and our labels carry our own view of what is
  appropriate.
- Bad: no number directly comparable with published benchmarks; the
  comparison with related work is by method, not by score.
- Bad: an LLM judge has its own errors; five runs show the spread, not
  the judge's bias, and the hand-scored sample of 30 answers shows it
  only roughly.
- Bad: about 60 questions with their answers, and 30 answers scored by
  hand, are work for both students before and after the run.
- Bad: one more label per fact (about another person) for both
  students, and the count of invented facts depends on the check of
  task 5.2.
- Bad: the eight further states of the enforcement matrix need fixtures
  of their own, and several need commands the prototype may not have
  by the end of phase 5; those stay untested.
- Bad: three days of phase 5, next to the demo; tasks 3.1 to 4.4 have
  to be done first.

### Limits

- Two or three users and one use case; nothing is said about larger
  groups or the personal assistant (ADR-0033).
- The evaluation shows the prototype's behaviour, not that people find
  the questions to the owner acceptable; that needs a study with
  users.
- The labels are one joint view of the two authors; how clear the
  right label is cannot be measured without a second, independent
  labelling.
- The scenarios rest on the software-team use case of ADR-0033
  (accepted).
- Whether the confirmation question names the right readers
  (ADR-0044) is not measured.
- An item shared by A that holds an instruction for B's agent: shared
  items are marked as data from A (ADR-0012), but the evaluation does
  not test whether B's agent treats them so.
- Not measured either: how often a proposed topic is useful (ADR-0040),
  and the check before a write (add, replace or nothing; plan task 5.3).
- States of the enforcement matrix whose command the prototype does not
  have yet are reported as not tested; most commands of moving,
  removing, deleting and cancelling exist only in specification 1.5.
- A token issued before an agent was removed stays valid for up to 600
  seconds on CSS 7.3.0 (ADR-0008); reads with it in that time are
  reported apart.
- Facts of a text that the classifier loses are not measured: no leak,
  but memory missing.
- What the harness chooses to pass to `remember` is not measured: the
  evaluation gives the texts to `remember` directly (ADR-0012).
- The count of invented facts shows how often the classifier invents
  as far as the check of task 5.2 finds it; an invented fact that the
  check takes for found passes and is not counted (Amelia's review of
  PR #108).

### Later steps

- CIMemories mapped to topics and readers, for a measure of contextual
  integrity comparable with published results. Condition: after
  hand-in, or if phase 5 leaves time.
- Mem0 as an external baseline for answer quality and overhead (#24).
  Condition: after hand-in; it needs Python next to TypeScript
  (ADR-0026, language Option 6).
- A study with users on how many questions to the owner are
  acceptable (ADR-0014).

## Pros and cons of the options

### Option 1: enforcement, classification and overhead

- Good: about two days; almost no model cost.
- Bad: says nothing about whether sharing helps anyone.

### Option 2: as 1, and utility

- Good: every claim measured; about three days; small model cost.
- Bad: needs a question set and a judge; depends on `recall` across
  Pods (task 4.4) being done.

### Option 3: as 2, and CIMemories

- Good: a recognised measure of contextual integrity.
- Bad: about five days; its private-life profiles fit the personal
  assistant, not the software team; its tasks must be mapped to topics
  and readers.

### Option 4: benchmarks first

- Good: numbers comparable with published work.
- Bad: LoCoMo measures memory quality, which this project does not
  claim to improve; Mem0 needs Python; not feasible in phase 5.

### Option a: ablations only

- Good: the least work; answers the question directly.
- Bad: no comparison with simply giving the agent everything.

### Option b: ablations and the full history

- Good: one more run shows the token cost and what an unrestricted
  context lets through.
- Bad: the full history must be built per scenario.

### Option c: Mem0 as well

- Good: closer to the proposal, which names Mem0.
- Bad: Python next to TypeScript; Mem0 does not share, so only
  overhead and answer quality compare.

### Option i: synthetic, labelled by us

- Good: fits the software team; no personal data; the labels are ours
  to explain.
- Bad: our view decides what is appropriate; realism depends on the
  templates.

### Option ii: CIMemories mapped

- Good: external labels.
- Bad: private-life profiles; the mapping is work and a source of
  error.

### Option iii: our own conversations

- Good: realistic.
- Bad: personal data in fixtures, against AGENTS.md; conversations
  mention third parties.

### Repetitions

- One run: cheapest; model variance stays invisible.
- Five runs: shows the spread at five times the cost of one.
- Ten runs: more robust; twice the cost and time of five.

### Method details (Lukas, 2026-11-25, from Amelia's review)

- Number of utility questions: about 20 is little work but too few
  pairs that differ for McNemar's test; about 100 is robust but does
  not fit in phase 5; about 50 chosen.
- Questions whose correct answer is "does not know": without them the
  test can hardly fail and leaking or inventing stays unmeasured; with
  them, more questions and a second kind of correct answer. Chosen:
  about a third.
- Five runs in McNemar's test: one test per run gives five results and
  no single statement; pooling the runs treats repeated answers as
  independent, which is wrong; the majority per question chosen, with
  the spread reported apart.
- Checking the judge: a second model costs money and can err the same
  way; no check leaves the judge's bias open; 30 answers scored by
  hand by both students chosen, about an hour each.
- Labelling: independently, with the agreement reported (share and
  Cohen's kappa, per topic and per who may read), shows how clear the
  labels are but needs two passes; together, side by side, chosen: one
  pass, no agreement figure (Limits).
- Plain HTTP only from the reader's agent misses a stranger; from
  three requesters, listing included, chosen at the cost of three
  times the cells, run automatically.
- Order of cuts: utility first keeps the cheap overhead numbers but
  drops the more telling question; shrinking every part makes all of
  them weaker; the overhead on the hosted server first, then utility,
  chosen.
- The "does not know" questions: pooled with the others in one test
  (one number, but the full history fails them by construction and
  would look worse for that alone), or a test of their own (about 17
  questions, too few to show a difference); kept apart without a test,
  chosen, at the cost that leaks and inventions stay descriptive.
- Which comparisons: all six pairs with Holm's correction (nothing left
  out, but each test weaker on about 33 questions), or no test at all
  (cannot be misread, but drops the test this ADR decided); two
  primary comparisons fixed in advance, chosen, at the cost that the
  other four pairs, no memory against shared memory among them, stay
  untested.
- The judge's sample: each student scoring alone (an agreement between
  the two as well, but double the work and against the joint
  labelling), or 30 answers drawn without spreading them (simplest,
  but a condition or a kind of question may be missing); drawn spread
  over conditions and kinds, scored together, chosen, at the cost that
  there is no agreement between the students on the sample.

### Method details (Lukas, 2026-11-26, from Amelia's second review)

- Questions answered from B's own memory: none (no work, but a weak
  `recall` in the own Pod would look like a problem of sharing), or
  inside McNemar's test (one number, but it mixes two kinds of
  question); about 10, reported apart, chosen, at the cost of about 10
  more questions and 100 more calls.
- The enforcement matrix: the eight states of the first version only
  (less work, but moving, removing, deleting, replacing, items without
  a topic, unfinished reviews, stopped changes and removed agents stay
  unchecked), or the further states as a later step; the further states
  now, chosen, each tested once its command exists, at the cost of more
  fixtures and of states reported as not tested.
- The leak rate: one figure for all rules (simplest, but it does not
  show which rule failed), or per rule, chosen for three rules of
  ADR-0014, at the cost of three more lines in the report and of
  smaller counts per line.
- The judge's sample: the eight cells of the questions on A's memory
  only (no more work, but the judge stays unchecked on the new
  questions), or the two cells of the new questions added, chosen, at
  the cost of three answers per cell instead of three or four.
- The leak rate per rule: rules 1 and 4 only, with rule 3 as a Limit
  (no new label, but rule 3 unchecked), or a label "about another
  person" and rule 3 checked on the classifier's own confidence,
  chosen, at the cost of one more label per fact.
- Invented facts (Amelia, on PR #108): named as a Limit only (no work,
  but the case that matters for the claim stays unmeasured), or
  counted, chosen, on the same runs. Matched by the LLM judge, checked
  on 30 matches scored by hand (more work and about 750 judge calls),
  or by the judge unchecked, named as a Limit (no hand work, but the
  measure rests on an unchecked judge); matched in code by the check of
  task 5.2, chosen (no model call, the same rule as the code), at the
  cost that what counts as a match follows that check.
- A hand check of the count (Amelia, on PR #108, optional): 30 facts
  the check of task 5.2 let pass, drawn with the committed seed and
  looked at together, would show in about half an hour whether the
  check misses invented facts; not taken for the three days of phase 5
  (Lukas, 2026-11-27), so the gap stays a Limit.
- Confirmed by both (Amelia's review of 2026-11-26, Lukas): the list of
  item states with the states above, counting the answers that
  contain a fact B may not read, and labelling the facts together, side
  by side, in one pass, with no agreement figure (Limits).

## Links

- ADR-0003, ADR-0009 (enforcement), ADR-0013, ADR-0014 (classification
  and holding back), ADR-0017 (`recall`), ADR-0021 (local and hosted
  server), ADR-0025 (default topics), ADR-0026 (language Option 6),
  ADR-0032 (secret check), ADR-0033 (software team), ADR-0038 (demo),
  ADR-0008 (agent tokens), ADR-0012 (shared items as
  data), ADR-0016 (replacing and deleting), ADR-0040 (topic
  proposals), ADR-0041 (moving and renaming), ADR-0042 (a change
  stopped half way), ADR-0044 (readers in the question), ADR-0045 (an
  item without a topic), ADR-0046 (about another person), all accepted
- Specification 1.5 (`docs/spec/owner-commands.md`), the commands of
  the further states of the enforcement matrix
- Issues #14, #24 (Mem0), #67 (classification model), #17 (related
  work)
- Collaborative Memory, Rezazadeh et al. 2025:
  https://arxiv.org/abs/2505.18279
- CIMemories: https://arxiv.org/abs/2511.14937
- PrivacyLens, Shao et al. 2024: https://arxiv.org/abs/2409.00138
- Mem0, Chhikara et al. 2025: https://arxiv.org/abs/2504.19413
