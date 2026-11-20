---
summary: A new Pod starts with ten topics (work-contact, work, about-me, health, beliefs, finances, personal, food, hobbies, education); health, finances and personal are in always_ask by default; seven topics and the always_ask defaults rest on Olson, Grudin and Horvitz 2004, three are our own choice; the owner changes all of it; no readers are suggested per topic.
read_when:
  - Setting up a new Pod or its default privacy.md.
  - Adding, renaming or removing a default topic.
  - Citing the research behind the topics in the report.
---

# 0025. Default topic list

- Status: accepted
- Date: 2026-11-17
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #29

## Context and problem statement

Every item has exactly one topic from the owner's list, and a new Pod
starts from a default list (ADR-0002). ADR-0002 leaves that list open:
Mem0's categories are the working list until research on which kinds
of personal data people share with whom gives a better one. The list
also decides which topics are in `always_ask` when a Pod is set up
(ADR-0024), and so which items wait for the owner from the start. Which
topics does a new Pod get, and on what basis?

## Decision drivers

- Covers everyday personal memory, so few facts end up without a topic
- Rests on studies of what people share with whom, where such studies
  exist
- The `always_ask` defaults follow from data, not from our taste
- Names work as container names and do not clash with other terms
- The owner can change everything; the list is a starting point

## Considered options

1. Mem0's memory categories (the working list of ADR-0002)
2. Topics from the information clusters of Olson, Grudin and Horvitz
   2004, with three everyday topics of our own
3. The information domains of the CIMemories benchmark
4. No default list; the owner creates every topic

## Decision outcome

Chosen option: "Option 2", because it is the only study that rates
kinds of personal information against kinds of recipients, and its
clusters map onto topics with a threshold for `always_ask`.

The list:

| Identifier | Example items | In `always_ask` | Basis |
|---|---|---|---|
| `work-contact` | work email, desk phone | no | Olson |
| `work` | work in progress, documents, availability | no | Olson |
| `about-me` | private phone numbers, age, marital status, successes | no | Olson |
| `health` | health status, pregnancy, allergies | yes | Olson, our decision |
| `beliefs` | religion, politics | no | Olson |
| `finances` | salary, other income | yes | Olson |
| `personal` | failures, regrets, opinions about other people | yes | Olson |
| `food` | preferences, favourite dishes | no | our choice |
| `hobbies` | interests, sports, media | no | our choice |
| `education` | courses, grades, study plans | no | our choice |

- The identifier is the container name (`/memory/<identifier>/`,
  ADR-0002, ADR-0024).
- A topic is in `always_ask` by default when its kinds of information
  were rated below 2.5 on average (1 = never share, 5 = always share)
  in Olson et al.: salary 2.08, a large personal failure 2.17, a small
  one 2.48. `health` is added by decision: Olson rates health status
  2.86 and pregnancy 3.03, but 55 % of U.S. adults call their health
  and the medicines they take very sensitive (Pew Research Center
  2014), and a wrong share cannot be taken back.
- The defaults apply when a Pod is set up. The owner adds, renames and
  removes topics in the owner tool and changes `always_ask` in
  `privacy.md` (ADR-0002, ADR-0024).
- Not in the default list: a topic per project (the owner adds one,
  for example `project-x`), and `housing`, `legal` and `relationships`
  (the owner adds them when needed).
- The list suggests no readers. Who reads a topic is decided only by
  the owner, through the owner tool (ADR-0009, ADR-0010).

### Consequences

- Good: the starting topics and the `always_ask` defaults can be traced
  to data, with a stated threshold.
- Good: the cluster Olson's participants were least willing to share
  as topics (failures, opinions about others, salary and other income)
  is in `always_ask` from the start. The one rated lower still (all
  email content, card numbers, transgressions) is not a topic; whether
  such data is stored at all is open (#62).
- Bad: three topics and all names are our own choice.
- Bad: the study is small and old (30 participants, US, 2004); no newer
  study rates kinds of information against kinds of recipients.
- Bad: `about-me` and `personal` are close in meaning; the
  classification has to tell "facts about me" from "my failures and my
  opinions about others".

### Limits

- A rating says how willing people are to share, not what anyone may
  read. The defaults are a starting point; the owner decides every
  grant.
- Whether credentials, card or account numbers may be stored at all is
  not decided here (#62).
- A topic is shared with groups and people, but how close the owner
  feels to a person predicts willingness to share better than the
  group the person belongs to (Wiese et al. 2011). Groups approximate
  closeness; sharing with a single person covers the rest (ADR-0006).

### Not verified

- Of the recipient ratings in Lovato et al. 2026, those for friend
  (2.2) and stranger (5.9) were read in Fig. 2; those for relative,
  employer, co-worker and acquaintance stem from a summary of Table 4
  and agree with it, but were not read in the table itself (#29). The
  study asks about personally identifiable data in general, not per
  kind of information.
- The nine information domains of CIMemories; only the abstract was
  read (#14).

## Pros and cons of the options

### Option 1: Mem0's categories

- Good: used by a widely known memory framework.
- Bad: made for personalising one user's assistant, not for sharing;
  says nothing about what is sensitive or with whom it is shared.

### Option 2: Olson's clusters and three everyday topics

- Good: rests on ratings of information against recipients; gives a
  threshold for `always_ask`.
- Bad: 30 participants, US, 2004, a workplace sample; three topics are
  not covered by any study.

### Option 3: CIMemories domains

- Good: made for contextual integrity of LLM memory; a candidate for
  the evaluation (#14).
- Bad: a benchmark of synthetic users, not a study of people; says
  nothing about whom people share with.

### Option 4: No default list

- Good: nothing imposed.
- Bad: every new owner starts with an empty list, so every item is
  held back until topics exist (ADR-0014); unusable at the start.

Suggesting readers per topic was considered and dropped: a table of
groups per topic (for example family and friends for `health`), drawn
from Olson's recipient clusters and Lovato's recipient ratings, from
which the owner tool would propose readers when a topic is shared.
Dropped because it would be a second source of proposals next to
`privacy.md` (ADR-0010), and the groups it names do not exist until
the owner creates them. Questions it raised and that fall away with
it: a default group for a partner (rated highest by Olson), whether
acquaintances are ever suggested (rated far behind friends by Lovato),
and whether personal details are suggested for colleagues (the highest
disagreement in Olson).

## Links

- Issue #29; related #14 (evaluation), #62 (storing secrets)
- ADR-0002 (topics; this ADR settles its open point on the default
  list), ADR-0010 (proposals), ADR-0014 (rules), ADR-0024 (`always_ask`)
- Olson, J. S., Grudin, J., Horvitz, E. (2004). Toward Understanding
  Preferences for Sharing and Privacy. Microsoft Research,
  MSR-TR-2004-138. Figure 5 (clusters of information), Figure 7
  (mean ratings).
  https://www.microsoft.com/en-us/research/wp-content/uploads/2016/02/tr-2004-138.pdf
- Lovato, J., Hébert-Dufresne, L., et al. (2026). Taste for Privacy:
  How Context, Identity, and Lived-Experience Shape Information Sharing
  Preferences. ACM FAccT 2026. doi:10.1145/3805689.3812311,
  arXiv:2604.22025. 782 students, 2023 and 2024.
- Madden, M. (2014). Public Perceptions of Privacy and Security in the
  Post-Snowden Era, chapter "Americans Consider Certain Kinds of Data
  to be More Sensitive than Others". Pew Research Center, 12 November
  2014. https://www.pewresearch.org/internet/2014/11/12/americans-consider-certain-kinds-of-data-to-be-more-sensitive-than-others/
- Wiese, J., Kelley, P. G., Cranor, L. F., Dabbish, L., Hong, J. I.,
  Zimmerman, J. (2011). Are You Close with Me? Are You Nearby?
  Investigating Social Groups, Closeness, and Willingness to Share.
  UbiComp 2011, 197 to 206. doi:10.1145/2030112.2030140
- Liu, C., Huang, H.-Y., Albarracín, D., Bashir, M. (2019). Who Shares
  What with Whom? Information Sharing Preferences in the Online and
  Offline Worlds. AHFE 2018, AISC 782, 149 to 158.
  doi:10.1007/978-3-319-94782-2_15. 201 U.S. participants; its
  clusters of information keep health and finances apart, as the
  topics here do.
- Mireshghallah, N., Mangaokar, N., et al. (2025). CIMemories: A
  Compositional Benchmark for Contextual Integrity of Persistent Memory
  in LLMs. arXiv:2511.14937.
