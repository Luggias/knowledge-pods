---
summary: Where contact grants or the address book name an agent for a person, they say whose agent it is, before a personal group's document; a removal goes by them also when the document says something else; amends ADR-0003 and ADR-0006.
read_when:
  - Changing how the owner tool removes a member, an agent or a topic of a group.
  - Deciding which person reads a grant directory.
  - Reading or checking the agents a group document names.
---

# 0087. Contact grants and the address book say whose an agent is

- Status: accepted
- Date: 2027-01-02
- Deciders: Amelia Gasser
- Issue: none; found by the agent reviews of #315, decided for #324

## Context and problem statement

A group document records which person each agent WebID belongs to
(ADR-0003, ADR-0006). The contact grants in the sharing record
(ADR-0054) and the default agent in the address book (ADR-0007) say
the same about a contact's agents, as the owner confirmed them. A group
document can be edited by hand, and then tie a member's agent to
someone else. Going by it, the owner tool stopped a removal half-way,
let the wrong person read the agent's grant directory, or took access
from an agent its own person had been given. Which of them counts when
they disagree?

## Decision drivers

- A removal is the critical direction and has to take access away
  (ADR-0003)
- Nobody gains access without a current yes of the owner (ADR-0042)
- A wrong line in one document should not decide about access alone

## Considered options

1. The group document decides, as before
2. The contact grants and the address book come before the group
   document
3. The owner tool refuses every change of a group whose document
   disagrees with them, until the owner puts it right

## Decision outcome

Chosen option: "The contact grants and the address book come before the
group document", because they hold what the owner confirmed, and a
removal then works whatever the group document says.

This replaces, for a personal group, in ADR-0003 (Decision outcome):
"It lists members only and records which person each agent WebID
belongs to", and in ADR-0006 (Decision outcome): "The group document
records which person each agent WebID belongs to, so that the owner's
overview shows people." In both, the group document still records it;
new is what counts when the documents disagree:

- Where a contact grant or the address book names an agent for a
  person, that says whose agent it is, whatever the group document
  says.
- Who is removed from a group loses what they read through it, together
  with the agents that contact grants and the address book name for
  them, also when the group document ties those agents to someone else.

What happens where contact grants and the address book name nobody, or
more than one person, is in the specifications (1.2, "Grant
directories", and 1.5, "A changed default agent of a member").

Who is a member of a group is still what its group document says
(ADR-0003, ADR-0009).

### Consequences

- Good: a removal does not depend on a document that was edited by
  hand.
- Good: a wrong line in a group document makes nobody the reader of a
  grant directory when access is taken away.
- Bad: whose agent it is stands in three places, and the owner tool
  reads the sharing record and the address book to answer it.
- Bad: a wrong entry in the address book or in a contact grant now
  counts more than a right one in the group document.

### Limits

- Adding does not check it everywhere yet: `kp share add --group` and
  `kp group member add` still take the person from the group document
  (specification 1.2, "Grant directories").
- A removal or a replacement of a default agent that stopped after its
  first step cannot be completed by a run in some cases, since nothing
  says any more whose the old agent was (specification 1.5, "A changed
  default agent of a member").
- A removal still takes out the agents the group document ties to the
  removed person as well, as before. A wrong line there can therefore
  cost another member's agent the group's access; it gives nobody
  access.
- A group of an organisation Pod is not covered: its members need not
  be contacts of the owner (ADR-0079, ADR-0080).

### Open points

- When the address book cannot be read during a removal, and no contact
  grant names the agent, a removal can be reported although the agent
  still reads (#327).

## Pros and cons of the options

### The group document decides

- Good: one place, and no further document to read.
- Bad: one wrong line stops a removal, or hands the list of an agent's
  topics to the wrong person.

### The contact grants and the address book come first

- Good: goes by what the owner confirmed.
- Good: a removal goes on without a question.
- Bad: more reads, and more cases to build and to test.
- Bad: the group document can stay wrong; the run reports it only in
  some cases.

### Refuse until the document is put right

- Good: the documents never disagree for long.
- Bad: a removal waits for a correction by hand while the removed
  person still reads, against ADR-0003.

## Links

- Amends ADR-0003 (groups written out per topic) and ADR-0006 (sharing
  with a person): what counts when a group document and the contact
  grants or the address book disagree about an agent
- ADR-0004 (grant directories), ADR-0007 (address book), ADR-0009
  (owner tool), ADR-0042 (a current yes), ADR-0054 (contact grants)
- Specification 1.2 ("Grant directories") and specification 1.5
  ("Removing a member", "A changed default agent of a member")
- #315, #324, #327
