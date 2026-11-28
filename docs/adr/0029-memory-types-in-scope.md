---
summary: The prototype writes and reads semantic, episodic and procedural items (CoALA); the classifier sets the type; episodic items are only ever added, never replaced; a procedural item from remember is held back until the owner confirms it, whether or not its topic has readers, and only confirmed procedural items are returned as rules; amends ADR-0014 and ADR-0016.
read_when:
  - Writing, classifying or returning an item by its memory type.
  - Changing what remember, promote or recall do with episodic or procedural items.
  - Deciding when an agent follows a rule from memory.
---

# 0029. Memory types in scope

- Status: accepted, amended by ADR-0044 and ADR-0052
- Date: 2026-11-19
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #7

## Context and problem statement

CoALA (Sumers et al. 2024) divides the memory of a language agent into
working memory and three kinds of long-term memory: semantic
(knowledge, "Lukas does not eat nuts"), episodic (experiences at a
point in time, "on 2026-11-03 the team decided to store items as
JSON-LD") and procedural (how to act: rules, conventions, skills). It
calls writing procedural memory riskier than the others, because it
changes how the agent behaves.

ADR-0011 gives every item a field `memoryType` with these three values
and an `occurredAt` for episodes, and leaves open which types are in
scope. ADR-0012 already decides that procedural memory of other owners
takes effect only after the user adopted it. Nothing decides what the
type changes for the user's own items: whether an episode can be
replaced like a fact, and whether a rule taken from the user's own
conversation steers the user's agent at once. The hold-back of
ADR-0014 protects other readers only; a topic without readers takes
every item.

## Decision drivers

- Fit with the use cases (#13), above all a software team sharing
  conventions across harnesses
- Effort before M3 (#39)
- A rule changes what the agent does; nothing should become a rule
  without the owner (ADR-0012 for rules of others)
- Every decision of a model stays reversible (ADR-0016)
- Reuse what exists: the classifier call (ADR-0013), the hold-back and
  the confirmation (ADR-0014, ADR-0015)

## Considered options

Which types the prototype writes and reads:

1. Semantic only ("facts only")
2. Semantic and episodic
3. Semantic, episodic and procedural, with procedural items of others
   only after adoption (ADR-0012)
4. All three treated alike, without a rule for adoption

When a procedural item from `remember` takes effect for the owner's own
agent:

1. After the owner confirmed it
2. Never through `remember`: only the owner tool writes procedural
   items
3. At once; it follows the rules of ADR-0014 like any item

Whether an episodic item can be replaced:

1. Never; the check before a write only adds or does nothing
2. The same check as for every item (add, replace or nothing)
3. Decided later

## Decision outcome

Chosen: types Option 3, procedural Option 1 and episodic Option 1,
because shared conventions are what sets the software-team use case
apart from existing memory frameworks, and the rules for them reuse the
hold-back and the confirmation that exist, so that nothing becomes a
rule, and no past event is rewritten, without the owner.

Types:

- `remember` writes semantic, episodic and procedural items. The
  classifier sets `memoryType` in the call that also sets topic,
  sensitivity and confidence (ADR-0013); no further call is made.
- The type does not decide where an item lies. The topic does
  (ADR-0002).

Semantic items: no change. The check before a write may add, replace
or do nothing (ADR-0016).

Episodic items:

- Every episodic item has `occurredAt`. If the content names no time,
  it is the time the item was written.
- The check before a write only adds or does nothing; it never
  replaces an episodic item. An episode that is wrong is withdrawn in
  the owner tool (ADR-0016), and a corrected one is added.

Procedural items:

- A procedural item from `remember` is always held back: it is written
  to `/memory/private/` with its topic and marked as waiting
  (ADR-0011), and the owner is asked (ADR-0015), whether or not its
  topic has readers. When the owner confirms, it is moved to its topic
  container. If the topic has readers, the confirmation is also the
  release of ADR-0014, and the question names the readers. (Amended
  by ADR-0044: the memory server's question names reading groups and
  counts individual people.)
- `promote` passes the same check (ADR-0013): a procedural item does
  not reach a topic container without the owner's confirmation.
- A procedural item that the owner enters in the owner tool is
  confirmed by entering it.
- Adopting a procedural item of another owner (ADR-0012) stores it as
  an item of the user's own through the same confirmation.

`recall`:

- Returns the owner's own procedural items from topic containers as
  rules, apart from facts and episodes.
- Returns the owner's own waiting procedural items as proposed rules,
  marked as not in effect.
- Returns procedural items of other owners with the other items of
  others, marked as data, and as something the user can adopt
  (ADR-0012). They are never returned as rules.
- Can order episodic items by `occurredAt`.

Amendment of ADR-0014. This ADR replaces two rules of ADR-0014, under
"When an item is written":

> If the topic has no readers, the item goes into the topic container,
> also when it meets a rule.

> If the topic has readers and the item meets no rule, it goes into
> the topic container.

Both now hold for every item except a procedural one, which is held
back as above. The four rules, the review before the first readers and
the list of shared topics stay as decided.

Amendment of ADR-0016. This ADR replaces one rule of ADR-0016, under
"The check before a write":

> replace: an existing item says the same thing differently or is out
> of date; the new item is written with `supersedes`;

It now holds for semantic and procedural items (amended by ADR-0052:
a semantic item never replaces a procedural one). For an episodic item
the check chooses only between add and nothing. Every other rule of
ADR-0016 stays as decided.

### Consequences

- Good: nothing becomes a rule for the owner's agent without the
  owner, whether it came from the owner's conversation or from someone
  else; the two paths end in the same confirmation.
- Good: a misclassification errs towards the safe side. A fact taken
  for a rule is only asked about; a rule taken for a fact is returned
  as data and steers nothing.
- Good: a team's conventions travel between harnesses through the
  Pod; this is the case the software-team use case shows.
- Good: a past decision cannot be hidden by a model that judges it
  out of date; the timeline of episodes only grows.
- Good: no new field, container or flow; the hold-back, the waiting
  state and the confirmation are reused.
- Bad: the classifier has to tell three types apart, and a wrong type
  changes what happens to an item. How often it errs is not known
  (#14).
- Bad: every rule the agent picks up asks the owner, also in a topic
  nobody reads. An agent that proposes many rules asks often.
- Bad: `/memory/private/` holds waiting procedural items for topics
  without readers too, which ADR-0014 had kept free of waiting items.
- Bad: a rule confirmed while its topic had no readers is not asked
  about again when the topic gets readers, unless it meets one of the
  four rules of ADR-0014. The owner confirmed it as a rule, not for
  those readers.
- Bad: episodes accumulate. Two items that record the same event
  differently both stay valid until the owner withdraws one.
- Bad: `recall` returns three groups instead of one list; its result
  and its tool description get longer (ADR-0012).

### Limits

- A confirmed rule is text the model is asked to follow. Whether it
  does is up to the model and the harness; the memory server only
  decides what is returned as a rule.
- When rules reach the model depends on the harness. Without a hook
  that loads memory at the start of a session, rules arrive only when
  the model calls `recall` (ADR-0012).
- The owner can confirm a harmful rule. The confirmation makes the
  decision a person's, not a safe one.

### Open points

- How rules are loaded at the start of a session; automatic loading
  needs hooks that differ per harness (#26).
- How often the classifier sets the wrong type, and how often
  procedural items are asked about, on real conversations (#14).
- The assumption that the software team is the primary use case
  (#13; settled: ADR-0033). If the personal assistant is chosen, procedural memory
  matters less, and Option 2 of the types would suffice.

## Pros and cons of the options

### Types, Option 1: semantic only

- Good: the smallest prototype; one type to classify and to test.
- Bad: an episode is stored as a fact and loses its time; "the team
  decided X on 03.11" can be replaced as out of date.
- Bad: shared conventions, the strongest point of the software-team
  use case, are not shown.
- Bad: the field `memoryType` and the adoption rule of ADR-0012 stay
  unused.

### Types, Option 2: semantic and episodic

- Good: a timeline of decisions, at the cost of one rule (episodes are
  only added).
- Bad: procedural memory stays out although ADR-0012 already designs
  its adoption; the software-team use case loses shared conventions.

### Types, Option 3: all three, procedural of others after adoption

- Good: covers both use cases; shared conventions across harnesses.
- Good: little more effort than Option 2, since the adoption rule
  exists and the type comes from the existing classifier call.
- Bad: three types to classify, and a wrong type has more effect for
  procedural items.
- Bad: `recall` has to return rules apart from data.

### Types, Option 4: all three alike, no adoption rule

- Good: the simplest rules.
- Bad: a rule written into another person's Pod would steer the
  reader's agent (memory poisoning, ADR-0012).
- Bad: contradicts ADR-0012, which is accepted.

### Procedural, Option 1: after the owner confirmed

- Good: no rule acts without the owner; the same confirmation as for
  rules of others.
- Good: reuses the hold-back and the confirmation of ADR-0014 and
  ADR-0015.
- Bad: asks for every rule, also in a topic without readers.
- Bad: amends ADR-0014.

### Procedural, Option 2: only the owner tool writes procedural items

- Good: the safest; `remember` never creates a rule.
- Bad: the agent cannot propose a convention from the conversation;
  the owner has to type every rule.
- Bad: the classifier still has to decide what to do with a fact it
  takes for a rule.

### Procedural, Option 3: at once, the rules of ADR-0014 only

- Good: no further rule; the least effort.
- Bad: ADR-0014 protects other readers only; a rule taken from the
  conversation, a misclassified fact or a planted instruction steers
  the owner's agent until the owner notices.
- Bad: the user's own rules are trusted less carefully than rules of
  others, which need adoption.

### Episodic, Option 1: never replaced

- Good: an event that happened does not become out of date; the
  timeline cannot be rewritten by a model.
- Bad: duplicates of one event both stay valid; correcting an episode
  needs the owner tool.
- Bad: amends ADR-0016.

### Episodic, Option 2: the same check as every item

- Good: no rule per type.
- Bad: a model can judge a past decision out of date and hide it from
  `recall`.

### Episodic, Option 3: decided later

- Good: no commitment now.
- Bad: the check before a write is built in M3 and would have to
  change later.

## Links

- Issue #7; related #13 (use cases), #14 (evaluation), #26 (harnesses)
- Amends ADR-0014 (procedural items are always held back) and ADR-0016
  (episodic items are never replaced)
- Amended by ADR-0044 (whom the question names)
- ADR-0002 (topics), ADR-0011 (`memoryType`, `occurredAt`,
  `confirmation`), ADR-0012 (adoption of rules of others), ADR-0013
  (classification, `promote`), ADR-0015 (confirmation), ADR-0017
  (retrieval)
- Sumers, Yao, Narasimhan, Griffiths: Cognitive Architectures for
  Language Agents. Transactions on Machine Learning Research, 2024.
  arXiv:2309.02427
