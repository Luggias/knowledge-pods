---
# Read by the memory server. Everything below this block is read by
# language models and the owner tool, never as a rule.
confidence_threshold: 0.7    # below it, an item in a shared topic waits for my confirmation
always_ask:                  # topics whose items always wait for my confirmation once the topic is shared
  - health
  - finances
  - personal
---

# My privacy policy

This file describes in my own words how I want my memory to be
treated. My agents read it when they decide whether to ask me first,
and the owner tool reads it when it proposes changes. It grants and
removes no access: who reads what is set in the owner tool, and every
change it proposes from this file needs my confirmation.

## My data

Topics are created in the owner tool. Nothing is held back in a topic
that nobody else reads. In a topic that others read, an item waits for
my confirmation if its topic is listed under `always_ask` above, if
the system rates it as medium or high sensitivity, if it is unsure,
or if it is about someone other than me. Before a topic gets its first
reader, the owner tool shows me what it holds. Here I explain why I
treat topics as I do, and any nuance.

Health data is private. Allergies may be shared with anyone I cook
with; diagnoses never.

## People

Whom I feel comfortable sharing which kinds of data with: groups
(family, close friends, colleagues, acquaintances), people from my
address book (@name), and kinds of people (doctors, other software
engineers, clients). These names describe my wishes; they do not have
to match the groups in the owner tool, and mentioning someone grants
them nothing.

The closer someone is to me, the more I share. @anna may know about
my health; colleagues only about work.

## Contexts

What is appropriate depends on the setting, not on the data alone:

- My role: in which role I act (developer, team lead, family member).
- Their role: in which role the other person acts (client, colleague,
  doctor, friend).
- The project: what we work on together.
- The kind of project: client project, internal tool, open source.
- Confidentiality: which parts are confidential and which are public.

Confidential work belongs in a topic of its own, because sharing is
decided per topic.

In a client project, nothing about other clients and nothing about my
private life. In open-source work, technical decisions are public;
discussions about people are not.

## In general

This section covers everything the sections above do not. When a
situation is not addressed there, my agents follow what I write here.
These are wishes the model reads; the system enforces none of them by
itself.

- My general stance: I am open about work and discreet about my
  private life.
- When in doubt: keep it private and ask me later in the owner tool,
  not in the middle of my work.
- People I have not described: treat them like acquaintances.
- Contexts I have not described: a new project is confidential until I
  say otherwise.
- New topics: private until I share them.
- Information about others: never share health information about my
  family members.
- Passing on: what I share with colleagues stays within the team.
- Time: once a client project ends, its details are confidential.
- Combining: my calendar and my location together reveal my routine;
  ask me before sharing both with the same person.
- Inferred information: do not store guesses about my health or my
  relationships.
- How often to ask me: as rarely as possible; collect questions where
  you can.
- Exceptions: none yet.
