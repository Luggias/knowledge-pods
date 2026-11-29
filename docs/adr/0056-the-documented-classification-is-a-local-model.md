---
summary: The classification runs on whatever OpenAI-compatible endpoint and model the user configures, local or hosted; the setup the project documents, tests and uses for the demo and the classification in the evaluation is a local model through Ollama, qwen3:14b with thinking switched off, at no cost and without sending anything off the machine; a hosted provider is the user's choice and cost, its key a variable only, and the owner tool says when content will leave the machine; decides the open point of ADR-0013 on the provider and the model.
read_when:
  - Building or changing the classifier of remember (task 5.2).
  - Choosing, documenting or testing the classification endpoint or model.
  - Running the demo or the classification of the evaluation (ADR-0043).
---

# 0056. The documented classification is a local model

- Status: proposed
- Date: 2026-11-29
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #67

## Context and problem statement

`remember` splits what it is given into facts and classifies each with
a call of the memory server's own (ADR-0013): topic, sensitivity,
confidence, type, whether it is about another person. The values
decide what is held back (ADR-0014, ADR-0029). The same endpoint
compares a fact with similar items before it is written (ADR-0016).
ADR-0013 makes endpoint, model and key configuration of the memory
server, so that a user can point it at a hosted model or at one that
runs locally, and leaves open which provider and model the project
builds and tests on (#67). ADR-0026 settles the call: an
OpenAI-compatible API over `fetch`, its base URL, model and key from
configuration. ADR-0039 keeps endpoint and model as start values, also
in the Pod, and no secret in either. Until a model is chosen, the
placeholder of task 3.2 holds every item back.

Amelia measured three local models through Ollama on 18 invented
sentences she labelled, three runs each, through the `classify` check
of `main`, on an Apple M4 Pro with 24 GB (#67):

| | qwen2.5:7b | qwen2.5:14b | qwen3:14b, thinking off |
|---|---|---|---|
| Topic right | 67% | 100% | 100% |
| About another person right | 67% | 89% | 89% |
| Sensitive right | 83% | 83% | 89% |
| Type right | 78% | 61% | 83% |
| Answers the check could not use | 0 | 0 | 0 |
| Same answer in all three runs | 18 of 18 | 18 of 18 | 18 of 18 |
| Time per sentence | about 1.5 s | about 3.4 s | about 4 s |
| Size | 4.7 GB | 9.0 GB | 9.3 GB |

## Decision drivers

- No recurring cost for the project without both students' agreement
  (`AGENTS.md`).
- Privacy: what the classification is given (memory content, similar
  items, the topic list) should not leave the user's machine unless
  the user chooses so; keeping memory in the user's control is the
  point of the project.
- Quality of the values the hold-back rules read: the topic, whether
  an item is about another person, the sensitivity (ADR-0014) and the
  type, since a procedural item is always held back (ADR-0029) and a
  fact never replaces a rule (ADR-0052); an error should fall on the
  safe side.
- The same answer for the same content, so that the evaluation of
  ADR-0043 and the demo can be repeated.
- Runs on the students' machines; CI has no model.
- Users without a capable machine can still use the prototype.

## Considered options

1. Any configured endpoint, with a local qwen3:14b through Ollama,
   thinking switched off, as the setup the project documents, tests
   and uses
2. Any configured endpoint, with a local qwen2.5:14b as that setup
3. Any configured endpoint, with a local qwen2.5:7b as that setup
4. Only a local model, no other endpoint
5. Any configured endpoint, with a hosted provider's free tier as that
   setup
6. Any configured endpoint, with a paid hosted provider as that setup

## Decision outcome

Chosen option: "Any configured endpoint, with a local qwen3:14b
through Ollama, thinking switched off, as the setup the project
documents, tests and uses", because it costs nothing, sends nothing
off the machine, and gave the best values of the three models measured
for the rules that hold items back, while a user who prefers another
model, local or hosted, can still configure it as ADR-0013 allows. A
local model meets the aim of no cost that ADR-0013 served by trying a
free tier first, and keeps the content on the machine as well.

- The classification calls the OpenAI-compatible endpoint and model the
  user configures (ADR-0013, ADR-0026), from the start values of
  ADR-0039. Any provider that offers that API can be used, running
  locally or hosted.
- The setup the project documents in `.env.example` and the README,
  tests, and uses for the demo and for the classification in the
  evaluation (ADR-0043) is a local model through Ollama: `qwen3:14b`,
  with its thinking switched off, as in the measurement. It costs the
  project nothing.
- A hosted provider is the user's choice and the user's cost; a paid
  provider used by the project itself still needs both students'
  explicit agreement (`AGENTS.md`).
- The key of a hosted provider is the variable `KP_CLASSIFICATION_KEY`
  only, never in the configuration file, the Pod or a log (ADR-0013,
  ADR-0039).
- When the endpoint is set to an address not on this machine, the owner
  tool says that what the classification is given will be sent there.
- CI runs no model: its tests use a fixed classifier in the test code,
  checked by the same code as the model's answers (specification 1.4).

### Consequences

- Good: no recurring cost; nothing the classification is given leaves
  the user's machine in the documented setup.
- Good: in Amelia's measurement the topic was right for every sentence,
  every answer could be used, and the same content gave the same answer
  in all three runs; most errors held an item back that could have
  been released, and two of its three type errors called a fact an
  event, which changes nothing that is held back.
- Good: a user with a weaker machine, or who prefers a hosted model,
  can configure one without any change to the code.
- Bad: about 4 s per sentence on an Apple M4 Pro with 24 GB, longer on
  a weaker machine, and a `remember` also calls the endpoint for the
  check before a write (ADR-0016); the model is about 9 GB.
- Bad: the thinking has to be switched off for every call, or the
  model is slower and its answers may differ from the measurement.
- Bad: classification quality depends on the model a user configures,
  and only the documented one is tested; a weaker model may hold back
  less than it should.
- Bad: with a hosted provider, the content of every `remember` and
  `promote`, the similar items it is compared with and the topic list
  leave the machine to one more provider than the conversation already
  involves (ADR-0013).
- Bad: the key in a variable is less convenient for a user than one in
  the keychain.

### Limits

- The measurement on #67 is 18 invented single sentences, three runs
  each, on one machine (Apple M4 Pro, 24 GB). One error was unsafe for
  every model measured: "Our lead investor wants a board seat." was
  not marked as about another person.
- The sensitivity was right for 89% of the sentences and the type for
  83%; both decide what is held back (ADR-0014, ADR-0029). The one
  rule the model missed, "Always answer me in German.", came back
  without a topic and was held back anyway.
- Three models of one family were measured; models of other families
  were not.
- Nothing checks that a configured model is as good as the documented
  one; the owner tool only says where content goes.
- A hosted provider may log or keep what it is sent beyond the request,
  against the principle that nothing holding memory content outlives a
  request outside a Pod (ADR-0017); the owner tool cannot see or stop
  it.
- The warning judges the address when `kp config set` sets it: a
  variable that overrides the endpoint, a project's MCP configuration
  among them, gives none; a local address can still forward off the
  machine (a local proxy, or a model the local server fetches from a
  hosted service); and a session the person does not watch may be the
  one that reads it (ADR-0039, Limits).

### Later steps

- The key in the keychain (ADR-0031) next to the variable, when users
  who do not set variables need a hosted model.
- Another documented model, when a measurement shows that one holds
  back better, or the documented one is no longer available.

### Open points

- An endpoint from a project's MCP configuration would receive what
  the classification is given, and with it the user's key, which comes
  from the user's environment; the comparison with the Pod holds the
  items back but does not stop the call. Ways to settle it with task
  5.2, for the students to choose: no call while the start values and
  the Pod differ; the key sent only to the endpoint the Pod names
  (#115).
- Whether the classification call follows a redirect, which would send
  the request and the key to another address; Solid access follows
  none (ADR-0048) (#115).

### Not verified

- How well `qwen3:14b` classifies the evaluation scenarios of
  ADR-0043, run five times (#120).
- How it splits content of several facts, how it compares a fact with
  similar items (ADR-0016), whether a fact it returns can always be
  found in the content given (the condition of task 5.2), how its
  thinking is switched off through the OpenAI-compatible API, and how
  long a `remember` takes on a machine weaker than an M4 Pro (#115).
- Whether the demo page can call the local server from its origin
  (ADR-0038) (#125).

## Pros and cons of the options

### Option 1: Configured endpoint, local qwen3:14b documented

- Good: no cost; nothing leaves the machine; the best values of the
  three models measured: topic (100%), about another person (89%),
  sensitivity (89%) and type (83%); no unusable answer; stable over
  runs.
- Good: users keep the choice ADR-0013 gives them.
- Good: Ollama is MIT-licensed and Qwen3-14B Apache-2.0-licensed, so
  both can be used and documented freely.
- Bad: the slowest of the three (about 4 s per sentence) and about
  9 GB; its thinking has to be switched off on every call.
- Bad: only the documented model is tested.

### Option 2: Configured endpoint, local qwen2.5:14b documented

- Good: no cost; slightly faster (about 3.4 s per sentence); no
  thinking to switch off; the same topic (100%) and about another
  person (89%) as Option 1.
- Bad: sensitivity right for 83% and type for 61%; six of its seven
  type errors called a fact an event, one missed a rule.
- Bad: an older model (2024).

### Option 3: Configured endpoint, local qwen2.5:7b documented

- Good: no cost; the fastest (about 1.5 s per sentence) and about half
  the size (4.7 GB); type right for 78%.
- Bad: topic and about another person right for 67% only, so more
  items are filed under the wrong topic or not held back when they are
  about someone else.

### Option 4: Only a local model

- Good: one setup to test and to support; content never leaves the
  machine.
- Bad: takes away the choice ADR-0013 gives; a user without the
  hardware cannot use the prototype at all.

### Option 5: A hosted free tier documented

- Good: no local model to install; fast; runs on any machine; the
  route ADR-0013 named first for no cost.
- Bad: what the classification is given leaves the machine for every
  call; rate limits and terms the project does not control, which may
  change or end during the evaluation; answers may differ between runs.

### Option 6: A paid hosted provider documented

- Good: the strongest models, fast, on any machine.
- Bad: a recurring cost for the project, which needs both students'
  agreement; content leaves the machine; a key to manage for the demo
  and every run of the evaluation.

## Links

- ADR-0013 (the write path; its open point on the provider and the
  model is decided here), ADR-0026 (OpenAI-compatible API over
  `fetch`), ADR-0039 (start values and the copy in the Pod), ADR-0014
  (the rules the values feed), ADR-0016 (the check before a write on
  the same endpoint), ADR-0029 and ADR-0052 (the type), ADR-0038 and
  ADR-0051 (the demo and its classification; with a local model no key
  lies in the page), ADR-0043 (evaluation), ADR-0031 (the keychain),
  ADR-0048 (no redirect for Solid access)
- `docs/architecture/threat-model.md`
- Issue #67 (the decision, with Amelia's measurements), #115 (task
  5.2, the classifier), #120 (task 5.4d, classification runs), #125
  (task D.2, the demo's core flow)
- Ollama, OpenAI compatibility: https://ollama.com/blog/openai-compatibility
- Qwen3: https://qwenlm.github.io/blog/qwen3/
