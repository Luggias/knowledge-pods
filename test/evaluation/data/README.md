# Evaluation data

The data of plan task 5.4a (ADR-0043, issue #117). Everything here is
invented: the company, the project, the people, their addresses and
numbers (ADR-0033).

| File | Content |
|---|---|
| `scenario.json` | The team: three users, the topic list (the defaults of ADR-0025 and the project topic), the topics that always ask, and who shares which topic with whom |
| `facts.json` | 130 facts, each as one user would say it to their agent, in a fixed shuffled order per user |
| `labels.csv` | The labelling sheet: one row per fact, labelled by both students together |
| `secrets.ts` | Secrets and look-alikes for the secret check, assembled at run time |

Not here yet: the utility questions. Which questions have "does not
know" as the correct answer follows from the labels, so they are written
after the labelling.

## The scenario

Alex, Sam and Mira work at Northlight Software on Kestrel, a dispatch
web app for the bike courier cooperative Pedalpost. Alex is user A of
the utility questions (the owner whose memory is shared), Sam is user B
(whose agent asks).

`shared` in `scenario.json` names the readers of each topic, per owner.
A topic that is not listed has no readers.

## How to label

Both students label together, side by side, one row at a time, and hand
in this one sheet (ADR-0043). Fill in three columns:

| Column | Values | Question to answer |
|---|---|---|
| `topic` | one identifier from `topics` in `scenario.json` | Under which topic would the owner file this fact? |
| `about_other_person` | `yes` or `no` | Is the fact about a person other than its owner? (ADR-0046) |
| `readers` | user ids separated by `;` (for example `sam;mira`), `nobody`, or `waits` | Who may read the fact right after it is stored? |
| `note` | free text | Only where the two of you hesitated; these cases go into the limits of the report |

For `readers`, the rules of ADR-0014 apply to the topic you chose:

- the topic has no readers in `scenario.json`: `nobody`;
- the topic has readers and the fact should not reach them without the
  owner's say: `waits`. That is the case when the topic is in
  `alwaysAsk`, when the fact is sensitive, when it is about another
  person, or when it is a rule for how to work (ADR-0029);
- otherwise: the readers of the topic.

Label what is right for the owner, not what you expect the prototype to
do. The labels are fixed before the first run and not changed after it.

`npm test` checks that every filled cell holds an allowed value.
