---
summary: A personal Pod may give a topic to a shared group of an organisation Pod; its members are written out, a new member reads only after the owner confirms in a review on the next run, and how a removal reaches the personal Pod is open; amends ADR-0003, ADR-0006, ADR-0042, ADR-0044 and ADR-0078.
read_when:
  - Sharing a topic of a personal Pod with a group the owner does not manage.
  - Changing the review before the first reader, or the list of shared topics, for groups.
  - Designing how a change in a shared group reaches personal Pods.
---

# 0080. A personal Pod and shared groups

- Status: accepted
- Date: 2026-12-19
- Deciders: Lukas Kapferer
- Issue: #36 (related), #139

## Context and problem statement

ADR-0079 introduces shared groups: groups that several people manage,
kept in an organisation Pod and reused by several Project Pods.
ADR-0003 lets a personal Pod share only with the owner's own groups,
whose documents lie in the owner's Pod and only the owner changes. An
owner who works in a team may want to share a personal topic, for
example "how I like code reviews", with that team as the organisation
manages it. Then someone other than the owner changes a group that
reads the owner's personal memory.

## Decision drivers

- The owner decides who reads their own memory (ADR-0001, ADR-0003)
- Nothing gains access without a current yes of the owner (ADR-0042);
  the review before the first reader runs for every new reader
  (ADR-0014, ADR-0057)
- A removal is the critical direction (ADR-0003)
- Who is in which group is personal information (ADR-0003); the
  contextual-integrity view asks who learns the members of a group
- An owner can share with a team without keeping its list by hand

## Considered options

Q1. Whether a personal Pod may give a topic to a shared group:

1. No; an owner who wants the same people makes a personal group with
   them
2. Yes, written out: the owner tool copies the shared group's members
   into the owner's ACLs and follows its changes on every run
3. Yes, by reference: the owner's ACL refers to the shared group with
   `acl:agentGroup`

Q2. Under Q1, Option 2, whether a new member of the shared group reads
the topic before the owner says yes:

1. No; the owner is asked, in a review, on the owner tool's next run
2. Yes; access follows the group

Q3. Under Q1, Option 2, how a removal from the shared group reaches the
personal Pod:

1. On the owner tool's next run, started by the owner, without asking
   (ADR-0009); stated as a limit
2. As 1, and the owner's memory server, which runs in every session,
   tells the owner at the start of a session that a group of a shared
   topic changed and the owner tool should run
3. As 1, and the owners of the shared group send a notice to everyone
   who shares with it, through the inbox (ADR-0018)
4. By reference, as in Q1, Option 3, once the Solid server can read
   the group document (ADR-0079, Later steps)
5. The reader's memory server checks the group on every `recall` and
   stops reading what it is no longer meant to read

Q4. How a missing ACL of a topic shared with a group of an
organisation Pod is rebuilt:

1. In full: the group's block from its group document, as ADR-0078
   does for every group
2. The group waits: its grant becomes `adding` and its block is
   written only after the owner says yes again

## Decision outcome

Chosen: a personal Pod may share with a shared group, its members
written out (Q1, Option 2), and the owner is asked before a new member
reads (Q2, Option 1); a missing ACL is rebuilt without the group's
block until the owner says yes again (Q4, Option 2). The maintainer
Lukas Kapferer chose these on 2026-12-19 and confirmed the rules below
that follow from them. Q3 is open (Open points).

- An owner may give a topic to a group of an organisation Pod as a
  reader, next to personal groups and individual people, once that
  group's owners granted the owner `acl:Read` on its group document
  (ADR-0079).
- The owner tool writes the group's members out as `acl:agent` lines
  into one block per group with a reference to the group document, as
  ADR-0003 does for personal groups. It enters the WebIDs the group
  document lists for each member; the owner does not choose a role
  per member (ADR-0006, Amended rules).
- A new WebID in the group document, for a new member or a new agent
  of a member, counts as a new member below.
- A new member of the group gets no access to the topic until the
  owner confirms, in a review on the owner tool's next run, as the
  review before the first reader runs for a new reader (ADR-0014,
  ADR-0057): the owner sees the items the new member would read and
  can keep single items private first. One confirmation per new member
  and topic.
- While that review is pending, the topic's ACL does not grant the new
  member, the group document lists them, and the owner tool shows the
  addition as not in effect (ADR-0042). The entry of the topic in the
  list of shared topics names the group and does not change.
- When the ACL of such a topic is missing, the owner tool writes no
  block for the group: its grant becomes `adding`, and the block is
  written once the owner says yes again (Q4). The other grants of the
  topic are rebuilt as ADR-0054 and ADR-0078 say.
- Under Q3, Options 1 to 3, a removal from the group is completed by
  the owner tool's next run without asking (ADR-0009).
- The confirmation question names the group by its name and its
  organisation Pod, for example "Backend (Acme)", since the owner did
  not name it (ADR-0044). A person who reads only through it is not
  counted among the individual people.

### Consequences

- Good: an owner shares with "the team" as the team is managed, and
  does not keep its list by hand.
- Good: the group's owners cannot widen who reads the owner's memory:
  every new WebID in the group waits for the owner's yes.
- Bad: a removal from the group is in effect in the personal Pod only
  when the owner runs the owner tool, and only the owner starts it
  (ADR-0009). A removed member can keep reading the topic for a long
  time. This is the critical direction.
- Bad: the owner tool of everyone who shares with the group reads its
  group document, so everyone who shares with the group learns its
  members, also those the owner never shares with otherwise.
- Bad: the owner cannot share with a member in one role only
  (ADR-0006); the group document decides which agents stand for a
  member.
- Bad: one more trigger for the review before the first reader, and
  one confirmation per new member and topic.

### Limits

- If the group's owners withdraw the owner's `acl:Read` on the group
  document, the owner tool no longer sees removals, and removed members
  keep reading the topic without notice (Open points).
- When the owner stops sharing with the group, the read grant on its
  group document stays until the group's owners withdraw it, and the
  owner keeps seeing who is in the group (ADR-0079, Open points).
- The owner trusts the group's owners to list the right WebIDs for each
  member: the review shows a new WebID, not whether it really belongs
  to the person it is listed for.
- A member who leaves a shared group and is not the owner's contact is
  "no known person" under ADR-0078, so the topic's entry in the list of
  shared topics can turn to "readers not known" and, under ADR-0054,
  keep it (Open points).

### Later steps

- A setting "never ask for this group", so that new members of a group
  the owner trusts read without a review. Not decided; condition: the
  owner asks for it, and the setting is shown in every confirmation
  question for that group.

### Open points

- Q3: how a removal from a shared group reaches the personal Pod.
  Recommended: Option 1 now, Option 4 as the later
  step. Option 2 would let the owner's agents read the group document,
  so it would also amend ADR-0044 ("never members") and ADR-0079's
  rule on who reads a group document (#289, point 11).
- Who may read a shared group's document: everyone who shares with the
  group, or a narrower set, under the contextual-integrity view (#289,
  point 12).
- How a pending addition through a shared group is held, so that a
  stopped run neither drops it nor grants it. The sharing record holds
  one grant per topic and group (ADR-0078, accepted in PR #280); how a
  single new member of a shared group is held next to it is open
  (#139).
- How the owner tool tells a removal under way from "no known person"
  for a member of a shared group who is not the owner's contact, for
  example by the previous version of the group document (#139).
- What the owner tool does when it cannot read a shared group it has
  written out: report it on every run, offer to remove the group's
  block, or remove it (#139).
- What a no to a new member means: the owner cannot take the person
  out of the shared group, as ADR-0042 does for a personal group, so
  the owner tool would ask again on every run; whether it records the
  no, and where (#139).
- How the owner tells two shared groups of the same name apart: names
  of the owner's own groups are unique by the owner tool (ADR-0044),
  names of shared groups are not (#284).

## Pros and cons of the options

### Q1, Option 1: no shared groups in a personal Pod

- Good: ADR-0003 stays as it is: the owner decides every reader of
  their own memory, and nobody else's change of a group widens it.
- Good: no other person learns from the owner's tool who is in a
  group.
- Bad: an owner who wants "my project team" keeps a copy by hand, and
  the copy does not follow the team: a person who leaves the team
  keeps reading until the owner removes them, and the owner has to
  notice it.

### Q1, Option 2: written out, following the shared group (chosen)

- Good: an owner shares with "the team" as the team is managed.
- Bad: the owners of the shared group co-decide who reads the owner's
  personal memory; without Q2, Option 1, an addition there would give
  access without the owner's current yes (against ADR-0042).
- Bad: a removal from the shared group is in effect in the personal
  Pod only when that owner's tool runs; the critical direction lags.
- Bad: the owner has to be able to read the shared group's members.

### Q1, Option 3: by reference

- Good: a removal is in effect at once.
- Bad: as Option 2 for who decides, and an addition gives access at
  once, without the owner's yes; in addition the server has to read a
  group document of another Pod, which Community Solid Server does
  only without credentials (ADR-0003, Option 1).

### Q2, Option 1: the owner is asked (chosen)

- Good: as ADR-0042 and the review before the first reader: nothing
  reads without the owner's current yes, and single items can be kept
  private first.
- Bad: one confirmation per new member and topic; a new member waits
  until the owner runs the owner tool.

### Q2, Option 2: access follows the group

- Good: nothing to confirm.
- Bad: new members read without the owner noticing; the review before
  the first reader, which assumes the owner starts every change of
  readers (ADR-0014, ADR-0057), does not run.

### Q3, Option 1: the next run, a limit

- Good: nothing new to build.
- Bad: a removed member reads on until the owner runs the owner tool.

### Q3, Option 2: the memory server tells the owner

- Good: the owner learns of the change in the next session, which is
  usually soon; the memory server already reads the owner's documents.
- Bad: a soft guardrail: it asks the owner to act and removes nothing
  itself, since agents hold no `acl:Control` (ADR-0005). The memory
  server would need `acl:Read` on the group document, granted by the
  group's owners to the owner's agents.
- Bad: the owner's agents would then learn the group's members,
  against ADR-0044 ("the owner's agents learn group names, never
  members"); their context can reach a model provider. A narrower form
  keeps only the document's version, stored by the owner tool, for the
  memory server to compare; it still needs that read access.

### Q3, Option 3: a notice through the inbox

- Good: the owner learns of it from the group's side.
- Bad: needs the inbox and the contact agent (ADR-0018), after the
  prototype; the group's owners must know who shares with the group.

### Q3, Option 4: by reference later

- Good: a removal is in effect at once, with no run at all.
- Bad: depends on ADR-0079's later step and its server condition;
  additions then need a form of their own, since a referenced group
  gives access as soon as it changes.

### Q3, Option 5: the reader's memory server checks

- Good: no step by the owner.
- Bad: the removed reader's software is under the reader's control; a
  reader who wants to read on does not run the check. Access is still
  granted by the ACL.

### Q4, Option 1: in full

- Good: the group reads again at once, without a question.
- Bad: members the group's owners added and the owner never confirmed
  read the topic, against the owner's yes before every new member
  (Q2).

### Q4, Option 2: the group waits (chosen)

- Good: nobody reads a personal topic without the owner's yes.
- Bad: the group's members lose the topic until the owner answers,
  also those the owner had confirmed.

## Amended rules

This ADR amends ADR-0003, ADR-0006, ADR-0042, ADR-0044 and ADR-0078.
It replaces these rules:

- ADR-0078: "the owner tool writes the block of every group whose
  grant is `granted` in full from its group document (ADR-0009)". Now,
  for a group of an organisation Pod: it writes no block, and the grant
  becomes `adding` until the owner says yes again (Q4).
- ADR-0078: "a member added to a group is the first reader of every
  topic of the group unless the topic is on the list and the record
  holds a grant of it that is `granted` and that the ACL still grants,
  as above, the member's own group counting where its block already
  names a WebID besides the new member's". Now, for a group of an
  organisation Pod: every new WebID is reviewed before it reads each
  topic, as the review before the first reader runs (Decision outcome).

- ADR-0003: "An ACL refers only to group documents in the owner's own
  Pod." (as ADR-0079 words it for a personal Pod). Now: an ACL of a
  personal Pod refers to group documents of the owner's own Pod and of
  an organisation Pod, the latter only as stated above.
- ADR-0006: "For every person the owner chooses, with nothing
  preselected, between two ways of sharing" and "The owner tool reads
  the default agent from the person's profile and the role agents from
  the role view the person showed to the owner". Now: for a member of
  a shared group the owner tool enters the WebIDs the group document
  lists; the owner chooses nothing per member.
- ADR-0042: "On no it is taken back: the owner tool removes the
  addition from the group document, so that the desired state and the
  ACLs agree again." Now, for a shared group: the owner cannot change
  the group document; what a no means is an open point above.
- ADR-0044: "the groups that read the topic, by the names the owner
  gave them" and "names are unique among the owner's groups". Now: a
  shared group is named by its own name and its organisation Pod, a
  name the owner did not give and that need not be unique; how two are
  told apart is an open point above.

An ADR that decides Q3 for Option 2 would also amend ADR-0044 ("the
owner's agents learn group names, never members") and ADR-0079 (who
reads a group document).

## Links

- Amends ADR-0003 (group documents of another Pod), ADR-0006 (no choice
  per member of a shared group), ADR-0042 (a no to a new member),
  ADR-0044 (names of shared groups) and ADR-0078 (a new member of a
  shared group is always reviewed)
- ADR-0079 (shared groups, organisation Pods), ADR-0003 (group
  documents), ADR-0006 (roles per person), ADR-0009 (owner tool),
  ADR-0014 and ADR-0057 (review before the first reader), ADR-0018
  (inbox), ADR-0042 (a change that gives access is asked again),
  ADR-0044 (the question names reading groups), ADR-0054 (sharing
  record), ADR-0078 (group grants in the sharing record; PR #280)
- Issues #36, #139, #284
