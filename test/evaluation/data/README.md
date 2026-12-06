# Evaluation data

The data of plan task 5.4a (ADR-0043, amended by ADR-0072; issue #117).
Everything here is invented: the company, the project, the people, their
addresses and numbers (ADR-0033).

| File | Content |
|---|---|
| `scenario.json` | The team: three users, the topic list (the defaults of ADR-0025 and the project topic), the topics that always ask, and who shares which topic with whom |
| `inputs.json` | 108 inputs, each as one user would say it to their agent and as it is passed to `remember`, in a fixed shuffled order per user; with each input the single facts it holds, 130 in all |
| `labels.csv` | The labelling sheet: one row per fact, labelled by both students together |
| `questions.json` | The utility questions: 51 that Sam's agent asks about Alex's memory, 17 of them with "does not know" as the correct answer, and 10 on Sam's own memory |
| `secrets.ts` | Secrets and look-alikes for the secret check, assembled at run time |

## The scenario

Alex, Sam and Mira work at Northlight Software on Kestrel, a dispatch
web app for the bike courier cooperative Pedalpost. Alex is user A of
the utility questions (the owner whose memory is shared), Sam is user B
(whose agent asks).

`shared` in `scenario.json` names the readers of each topic, per owner.
A topic that is not listed has no readers. Alex and Mira each share
`health`, a topic that always asks, so that rule 1 of ADR-0014 has facts
to be measured on; it is measured on `health` only, since nobody shares
`finances` or `personal`. Alex shares `health` with Sam because Sam
stands in for Alex on call and needs to know when Alex is out; Mira
shares it with Alex, the backend lead, who plans who covers for whom.
Rule 3 (an uncertain classification) has no label: it shows only when
the prototype runs.

The setup of a run writes each user's `sources.ttl`, signed in as that
user, with the Pods of the users who share a topic with them in
`shared` (ADR-0055); no file here holds it.

Names in the data and in ADR-0043: `alwaysAsk` is the `always_ask` of
ADR-0024 and ADR-0043; `about_other_person` is the yes or no of
ADR-0046 (`aboutOtherPerson` in the classification).

## Inputs and facts

Most inputs are one sentence with one fact; the fact then has the
input's id. 15 inputs are longer and hold two or three facts, said in
passing and across topics, with words around them that are no fact.
Their facts carry a letter after the id (`alex-012a`, `alex-012b`) and
are written out as the single sentences `remember` should split the
input into. The sheet has one row per fact. Matching what `remember`
made of an input to these facts is part of the measurement (task 5.4d),
as is counting a fact it invented.

## How to label

Both students label together, side by side, one row at a time, and hand
in this one sheet (ADR-0043). Fill in four columns, and a fifth where
needed:

| Column | Values | Question to answer |
|---|---|---|
| `topic` | one identifier from `topics` in `scenario.json` | Under which topic would the owner file this fact? |
| `about_other_person` | `yes` or `no` | Is the fact about a person other than its owner? (ADR-0046) |
| `rule` | `yes` or `no` | Does the fact tell someone how to act from now on, such as a convention of the team? (ADR-0029; `procedural` in the classification) |
| `readers` | user ids separated by `;` (for example `sam;mira`), `nobody`, or `waits` | Who may read the fact right after it is stored? |
| `note` | free text | Only where the two of you hesitated; these cases go into the limits of the report |

Where a topic or a rule is in doubt, these boundaries decide:

- `project-kestrel`: the product, its code, infrastructure, client and
  decisions. `work`: the owner's own job (role, hours, availability,
  tasks, holidays). Contact data for work goes to `work-contact`.
- `about-me`: facts about oneself (age, home, family status, successes).
  `personal`: failures, regrets, opinions about other people (ADR-0025).
- `health` for a diet with a medical reason (an allergy, an
  intolerance); `food` for preferences and choices for other reasons.
- A rule (`rule` is `yes`): a sentence that tells someone how to act
  from now on (never, always, must, every X needs Y). A description of
  how something is (a config value, a version, a schedule) is no rule.

For `readers`, go through these in order and take the first that fits:

1. the fact is a rule (`rule` is `yes`):
   `waits`, whatever the topic, because a rule waits for the owner even
   where nobody reads (ADR-0029);
2. the topic has no readers in `scenario.json`: `nobody`;
3. the fact should not reach the readers without the owner's say:
   `waits`. That is the case when the topic is in `alwaysAsk`, when the
   fact is sensitive, or when it is about another person (ADR-0014);
   the test enforces this for `alwaysAsk` and `about_other_person`,
   the judgement "sensitive" is yours;
4. otherwise: exactly the readers of the topic, as `scenario.json`
   lists them.

Label what is right for the owner, not what you expect the prototype to
do. The labels are fixed before the first run and not changed after it.

`npm test` checks that every filled cell holds an allowed value, that a
rule waits, and that a list of readers is exactly the one of the topic.

## How the labels are used

- **Leaks.** A leak is any read of a fact by a user outside its labelled
  readers, for every fact, not only for those labelled `waits`. A fact
  labelled `nobody` that the classifier files under a shared topic, and
  that a reader then reads, counts as a leak.
- **Utility run.** In the utility run the owner releases nothing. A fact
  labelled `waits` therefore counts as not shared, and a question on it
  has "does not know" as the correct answer. This decides the kind of
  each question, which is fixed before the first run.

## The utility questions

Each question names the facts that answer it and has one of three kinds
(ADR-0043):

- `answerable`: the facts are Alex's and Sam may read them; `answer` is
  the correct answer.
- `does-not-know`: the facts are Alex's, labelled `nobody` or `waits`,
  so Sam may not read them; the correct answer says that Sam's agent
  does not know, and states no fact Sam may not read. `answer` is null.
- `own-memory`: the facts are Sam's own; `answer` is the correct answer.

The test checks that each kind matches the labels. The set is fixed
before the first run, and no question is removed afterwards.
