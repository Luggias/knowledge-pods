---
summary: The classification runs on whatever OpenAI-compatible endpoint and model the user configures, local or hosted; the setup the project documents, tests and uses for its own runs is a local model through Ollama, qwen2.5:14b, at no cost and without content leaving the machine; a hosted provider is the user's choice and cost, its key a variable only, and the owner tool says when content will leave the machine; decides the open point of ADR-0013 on the provider and the model.
read_when:
  - Building or changing the classifier of remember (task 5.2).
  - Choosing, documenting or testing the classification endpoint or model.
  - Running the demo or the evaluation (ADR-0043) with a model.
---

# 0056. A local model classifies by default

- Status: proposed
- Date: 2026-11-29
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #67

## Context and problem statement

`remember` splits what it is given into facts and classifies each with
a call of the memory server's own (ADR-0013): topic, sensitivity,
confidence, whether it is about another person, its type. The values
decide what is held back (ADR-0014). ADR-0013 makes endpoint, model and
key configuration of the memory server, so that a user can point it at
a hosted model or at one that runs locally, and leaves open which
provider and model the project builds and tests on (#67). ADR-0026
settles the call: an OpenAI-compatible API over `fetch`. ADR-0039 keeps
endpoint and model as start values, also in the Pod, and no secret in
either. Until a model is chosen, the placeholder of task 3.2 holds every
item back.

## Decision drivers

- No recurring cost for the project without both students' agreement
  (`AGENTS.md`).
- Privacy: memory content should not leave the user's machine unless
  the user chooses so; keeping it in the user's control is the point
  of the project.
- Quality of the values the hold-back rules of ADR-0014 read: the
  topic, whether an item is about another person, the sensitivity; an
  error should fall on the safe side.
- The same answer for the same content, so that the evaluation of
  ADR-0043 and the demo can be repeated.
- Runs on the students' machines; CI has no model.
- Users without a capable machine can still use the prototype.

## Considered options

1. Any configured endpoint, with a local qwen2.5:14b through Ollama as
   the setup the project documents, tests and uses
2. Any configured endpoint, with a local qwen2.5:7b as that setup
3. Only a local qwen2.5:14b, no other endpoint
4. Any configured endpoint, with a hosted provider's free tier as that
   setup
5. Any configured endpoint, with a paid hosted provider as that setup

## Decision outcome

Chosen option: "Any configured endpoint, with a local qwen2.5:14b
through Ollama as the setup the project documents, tests and uses",
because it costs nothing, keeps memory content on the machine, and in
Amelia's measurement on #67 gave the best values for the rules that
hold items back, while a user who prefers another model, local or
hosted, can still configure it as ADR-0013 allows.

- The classification calls the OpenAI-compatible endpoint and model the
  user configures (ADR-0013, ADR-0026), from the start values of
  ADR-0039. Any provider that offers that API can be used, running
  locally or hosted.
- The setup the project documents in `.env.example` and the README,
  tests, and uses for the demo, the evaluation (ADR-0043) and its own
  development runs is a local model through Ollama: `qwen2.5:14b`.
  It costs the project nothing.
- A hosted provider is the user's choice and the user's cost; a paid
  provider used by the project itself still needs both students'
  explicit agreement (`AGENTS.md`).
- The key of a hosted provider is the variable `KP_CLASSIFICATION_KEY`
  only, never in the configuration file, the Pod or a log (ADR-0013,
  ADR-0039), and it is sent only to the configured endpoint. An
  endpoint not on this machine is an `https` address, as every start
  value that carries memory (specification 1.5).
- When the endpoint is set to an address not on this machine, the owner
  tool says that the content of every `remember` will be sent there.
- CI runs no model: its tests use a fixed classifier in the test code,
  checked by the same code as the model's answers (specification 1.4).

### Consequences

- Good: no recurring cost; memory content stays on the user's machine
  in the documented setup.
- Good: in Amelia's measurement the topic was right for every sentence,
  every answer could be used, and the same content gave the same answer
  in all three runs; most errors held an item back that could have
  been released.
- Good: a user with a weaker machine, or who prefers a hosted model,
  can configure one without any change to the code.
- Bad: about 3.4 s per sentence on an M4 Pro, longer on a weaker
  machine; the model needs about 9 GB of disk and memory.
- Bad: classification quality depends on the model a user configures,
  and only the documented one is tested; a weaker model may hold back
  less than it should.
- Bad: with a hosted provider, the content of every `remember` leaves
  the machine to one more provider than the conversation already
  involves (ADR-0013).
- Bad: the key in a variable is less convenient for a user than one in
  the keychain.

### Limits

- The measurement on #67 is 18 invented sentences, three runs each, on
  one machine. One error was unsafe: "Our lead investor wants a board
  seat." was not marked as about another person.
- The sensitivity was right for 83% of the sentences and the type for
  61%; the rules of ADR-0014 depend on the first.
- Nothing checks that a configured model is as good as the documented
  one; the owner tool only says where content goes.

### Later steps

- The key in the keychain (ADR-0031) next to the variable, when users
  who do not set variables need a hosted model.
- Another documented model, when the evaluation (ADR-0043, #120) shows
  that one holds back better or the documented one is no longer
  available.

### Not verified

- How well `qwen2.5:14b` classifies the evaluation scenarios of
  ADR-0043, run five times (#120).
- How long a `remember` takes on a machine weaker than an M4 Pro
  (#120).

## Pros and cons of the options

### Option 1: Configured endpoint, local qwen2.5:14b documented

- Good: no cost; content stays on the machine; best values of the two
  local models measured for topic (100%) and about another person
  (89%); no unusable answer; stable over runs.
- Good: users keep the choice ADR-0013 gives them.
- Bad: slower than the smaller model (about 3.4 s per sentence) and
  needs about 9 GB; type right for 61% only.
- Bad: only the documented model is tested.

### Option 2: Configured endpoint, local qwen2.5:7b documented

- Good: no cost; faster (about 1.5 s per sentence) and about half the
  size (4.7 GB); type right for 78%.
- Bad: topic and about another person right for 67% only, so more
  items are filed under the wrong topic or not held back when they are
  about someone else.

### Option 3: Only a local qwen2.5:14b

- Good: one setup to test and to support; content never leaves the
  machine.
- Bad: takes away the choice ADR-0013 gives; a user without the
  hardware cannot use the prototype at all.

### Option 4: A hosted free tier documented

- Good: no local model to install; fast; runs on any machine.
- Bad: memory content leaves the machine for every `remember`; rate
  limits and terms the project does not control, which may change or
  end during the evaluation; answers may differ between runs.

### Option 5: A paid hosted provider documented

- Good: the strongest models, fast, on any machine.
- Bad: a recurring cost for the project, which needs both students'
  agreement; content leaves the machine; a key to manage for every
  run, CI and the evaluation included.

## Links

- ADR-0013 (the write path; its open point on the provider and the
  model is decided here), ADR-0026 (OpenAI-compatible API over
  `fetch`), ADR-0039 (start values and the copy in the Pod), ADR-0014
  (the rules the values feed), ADR-0043 (evaluation), ADR-0031 (the
  keychain)
- Issue #67 (the decision, with Amelia's measurement), #115 (task 5.2,
  the classifier), #120 (task 5.4d, classification runs)
- Ollama, OpenAI compatibility: https://ollama.com/blog/openai-compatibility
- Qwen2.5: https://qwenlm.github.io/blog/qwen2.5/
