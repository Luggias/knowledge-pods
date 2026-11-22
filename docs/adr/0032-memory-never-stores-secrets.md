---
summary: remember checks its content against fixed patterns for secrets (passwords, keys and tokens, card numbers, IBANs) before any LLM call; on a match it writes nothing and returns an error naming the kind, never the value; the check is tested for precision and recall on a fixed set of synthetic examples; amends ADR-0013.
read_when:
  - Implementing remember or its secret check.
  - Writing the MCP tools specification (1.4).
  - Adding, changing or testing a pattern for secrets.
---

# 0032. Memory never stores secrets

- Status: accepted
- Date: 2026-11-21
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #62

## Context and problem statement

`remember` stores every fact it is given (ADR-0013). Nothing keeps it
from storing a password, an API key, a card number or an account
number as a fact; once stored, the classifier may file it under a topic
with readers. Olson et al. 2004 rate this cluster lowest of all (credit
card number), and ADR-0025 leaves it out of the topics on purpose. A
leaked secret does more harm than a missed memory, and cannot be taken
back. Any detector is itself an estimate: it refuses harmless facts
(false positives) and misses unusual secrets (false negatives).

## Decision drivers

- A leaked secret is worse than a missed memory
- A detector is an estimate: speed, false positives, missed secrets
- Works in every harness, without the model's cooperation (ADR-0013)
- The secret must not reach the classification provider either
- Testable with a fixed set of examples; effort before M3

## Considered options

1. Never store: a pattern check refuses such facts and reports it
2. Store only in `/memory/private/`, never in a topic
3. No rule; the hold-back rules of ADR-0014 apply as for any item
4. Refuse when the detector is sure, store in `/memory/private/` when
   it is unsure
5. Let the classification call (ADR-0013) recognise secrets

## Decision outcome

Chosen option: "Option 1", because it is simple, deterministic, needs
no model, and errs on the safe side: a refused fact can be said again
without the secret, a stored secret cannot be taken back.

What counts as a secret:

- a password, PIN or passphrase introduced as such ("password:",
  "Passwort", "PIN", "pw" followed by a value);
- a key or token in a known form: well-known prefixes of providers
  (for example `sk-`, `AKIA`, `ghp_`, `github_pat_`, `xoxb-`,
  `glpat-`), private key blocks (`-----BEGIN ... PRIVATE KEY-----`),
  and JSON Web Tokens;
- a card number: 13 to 19 digits, spaces or dashes allowed, that
  passes the Luhn check;
- an IBAN that passes its check digits (ISO 13616).

The exact patterns are part of specification 1.4 and live in one
module of our own code, without a dependency.

What `remember` does:

- It runs the check on the whole content it received, before it splits
  and classifies (ADR-0013, step 1), so that no secret reaches the
  classification provider.
- On a match it writes nothing from this call and returns an error
  that names the kind of secret found (for example "card number") and
  says that the call can be repeated without it. The error never
  contains the value, and neither does any log.
- Without a match `remember` continues as in ADR-0013.

How the check is tested:

- A fixed set of examples in the repository: secrets of every kind
  above, and harmless look-alikes (order numbers, phone numbers, ISBNs,
  UUIDs, dates, sentences about passwords without a value). Every
  value is synthetic: test card numbers published by payment
  providers, keys made up in the documented form. No real secret, no
  personal data.
- The tests report precision and recall on that set. The results go
  into the evaluation (#14).

Replaced rule of ADR-0013 (amended):

> 1. splits the content into single facts and classifies each

is now preceded by the check for secrets; on a match no step of
ADR-0013 runs.

### Consequences

- Good: a secret in a recognisable form never reaches the Pod, a
  reader or the classification provider.
- Good: the check needs no model, adds no cost and no dependency, and
  gives the same answer in every harness.
- Good: precision and recall are measured, not assumed.
- Bad: one secret refuses the whole call, so the harmless facts in the
  same content are not stored until the model calls again without it.
- Bad: false positives: a harmless number that passes the Luhn check
  is refused.
- Bad: the example set contains strings that look like secrets.
  gitleaks, which the pre-commit hook and CI run, may reject them; the
  set needs an allowlist entry limited to its file.

### Limits

- A secret without a recognisable form is not found: "the door code is
  4711", a password named without the word "password", an account
  number that is not an IBAN. They are stored like any fact and the
  hold-back rules of ADR-0014 apply.
- The check covers `remember`. An item the owner enters by hand in the
  owner tool is not checked; the owner chose to store it.
- What the model already passed in a conversation has reached the
  provider of the harness before `remember` is called (ADR-0012).

### Later steps

- A stronger detector with a confidence per match, which would allow
  Option 4: one that also recognises secrets by their randomness, or a
  classification model. A candidate to look at is Jev by TypeSafe AI
  (announced 2026, early access), a hosted model that returns typed,
  probabilistic decisions and is offered for guardrails. Its
  announcement describes no secret detection and gives no precision or
  recall; and as a hosted service it would receive the content before
  the check, which this ADR rules out, unless it runs after the
  pattern check or locally. Condition: after the project deadline.

## Pros and cons of the options

### Option 1: Never store, pattern check

- Good: fast, deterministic, no model, no cost; the secret reaches no
  one; testable on a fixed set.
- Bad: misses secrets without a known form; refuses some harmless
  numbers; one match refuses the whole call.

### Option 2: Store only in `/memory/private/`

- Good: nothing is lost; the owner can still look the value up.
- Bad: the secret lies in the Pod, readable by every agent of the
  owner that reads `/memory/private/`, and reaches the classification
  provider first; a later `promote` or release could move it out.

### Option 3: No rule

- Good: no code.
- Bad: a secret is filed like any fact and can reach readers when its
  topic is shared and no hold-back rule matches.

### Option 4: Refuse when sure, private when unsure

- Good: the most nuanced: fewer refused facts, and unsure cases kept
  away from readers.
- Bad: needs a confidence per match, which patterns do not give (a
  pattern matches or it does not); in practice a model-based detector,
  too much for M3. Unsure cases have the drawbacks of Option 2.

### Option 5: Recognition in the classification call

- Good: no patterns to maintain; the model recognises secrets in any
  form.
- Bad: the secret is sent to the classification provider before it is
  recognised; the result is an estimate that changes with the model;
  harder to test reproducibly.

## Links

- Issue #62; related #14 (evaluation), #67 (classification provider)
- Amends ADR-0013 (steps of `remember`)
- ADR-0012 (what reaches the harness's provider), ADR-0014 (hold-back
  rules), ADR-0025 (topics leave secrets out)
- Olson, Grudin and Horvitz 2004, Microsoft Research MSR-TR-2004-138
- Luhn check: ISO/IEC 7812-1; IBAN: ISO 13616
- gitleaks: https://github.com/gitleaks/gitleaks
- Jev: https://typesafe.ai/blog/introducing-system-one-models-and-jev
  (vendor announcement)
