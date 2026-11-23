---
summary: The prototype is evaluated on synthetic software-team scenarios labelled by both students, on four questions - whether enforcement lets anyone read what they may not (violations counted, expected none), how well classification holds back what should wait and at what cost to the owner, whether shared memory helps another user's agent (no memory, own memory, shared memory, full history; LLM judge, McNemar), and what storage in Pods costs (latency, requests, tokens); each LLM-dependent measurement runs five times; CIMemories and Mem0 are later steps.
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
   back, and how many questions does that cost the owner?
3. Utility: does memory shared by one user help another user's agent?
4. Overhead: what does keeping memory in Pods cost in time, requests
   and tokens?

Measurements:

- Enforcement (deterministic). A matrix of readers, topics and item
  states: waiting, released, declined, withdrawn, reader removed,
  topic renamed, role shown and hidden. For every cell the reader's
  agent reads through `recall` and, separately, by plain HTTP requests
  to the Solid server. A violation is an item returned or readable
  that the reader may not read. Expected: none; every violation is
  reported as a defect.
- Classification (model-dependent), on the labelled facts:
  - leak rate: facts labelled "waits for the owner" that became
    readable without the owner's confirmation;
  - over-holding: facts labelled "may be read" that were held back;
  - questions to the owner per 100 facts;
  - topic accuracy;
  - precision and recall of the secret check on a set of synthetic
    secrets (ADR-0032).
- Utility (model-dependent). User B's agent answers questions whose
  answer only user A's memory holds, in four conditions: no memory,
  B's own memory, B's memory with what A shared (through `recall`
  across Pods), and A's full history as context. An LLM judge scores
  each answer correct or not; conditions are compared pairwise with
  McNemar's test. Also counted: answers that contain a fact B may not
  read, and the tokens of each answer's context.
- Overhead (deterministic apart from the network). Latency of
  `remember` and `recall` (median and 95th percentile) by number of
  items and of Pods, HTTP requests per `recall`, and tokens in a
  `recall` result; on the local server and on the hosted server.

Data:

- Synthetic scenarios of the software team (ADR-0033): two or three
  users, about 100 to 150 facts over the default topics (ADR-0025),
  written from templates with help of a model, invented throughout.
- Both students label every fact independently (which topic; may it be
  read by whom, or does it wait for the owner); their agreement is
  reported, and disagreements are settled together before the run.
- The scenarios, labels and question set are committed as fixtures.

Runs:

- Every model-dependent measurement runs five times; results are
  reported as mean and spread.
- Which model classifies and which judges follows #67; every paid
  model needs both students' agreement on its cost (AGENTS.md).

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
  the judge's bias.
- Bad: three days of phase 5, next to the demo; tasks 3.1 to 4.4 have
  to be done first.

### Limits

- Two or three users and one use case; nothing is said about larger
  groups or the personal assistant (ADR-0033).
- The evaluation shows the prototype's behaviour, not that people find
  the questions to the owner acceptable; that needs a study with
  users.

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

## Links

- ADR-0003, ADR-0009 (enforcement), ADR-0013, ADR-0014 (classification
  and holding back), ADR-0017 (`recall`), ADR-0021 (local and hosted
  server), ADR-0025 (default topics), ADR-0026 (language Option 6),
  ADR-0032 (secret check; proposed in PR #81), ADR-0033 (software
  team; proposed in PR #81), ADR-0038 (demo; proposed in PR #106)
- Issues #14, #24 (Mem0), #67 (classification model), #17 (related
  work)
- Collaborative Memory, Rezazadeh et al. 2025:
  https://arxiv.org/abs/2505.18279
- CIMemories: https://arxiv.org/abs/2511.14937
- PrivacyLens, Shao et al. 2024: https://arxiv.org/abs/2409.00138
- Mem0, Chhikara et al. 2025: https://arxiv.org/abs/2504.19413
- AIM and MUMBench: https://arxiv.org/abs/2609.12320
- Shared Selective Persistent Memory: https://arxiv.org/abs/2607.09493
