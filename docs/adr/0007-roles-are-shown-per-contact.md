---
summary: A person's public profile names the default agent only; the roles of a person and the agents that stand for them are shown per contact in a role view, with nothing shown by default; contacts are kept in an address book in the owner's Pod, and their WebIDs are passed on by hand.
read_when:
  - Deciding what a profile shows publicly, or who sees which roles of a person.
  - Building the address book, or adding or removing a contact.
  - Reading the agents of a person in order to share with them.
---

# 0007. Roles are shown per contact

- Status: accepted
- Date: 2026-11-15
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #32

## Context and problem statement

To share with a person in one role, an owner has to know the agent of
that role (ADR-0006). Somewhere the person has to say which roles they
have. Which areas of life a person keeps apart is itself information
whose appropriateness depends on who asks: a colleague need not learn
that a role "therapy" exists.

An owner also has to learn the WebID of the person in the first place.
Solid has no directory of users.

## Decision drivers

- What a person shows of their roles is decided per relationship, like
  sharing memory
- No central directory of users or of roles
- An owner can check whom they are about to share with

## Considered options

Who sees the roles of a person:

1. Everyone: the public profile lists all agents with their roles
2. Contacts only, the same list for every contact
3. Contacts only, chosen per contact

How an owner learns the WebID of a person:

1. A directory in which people are looked up by name
2. The person passes it on outside the system
3. Through people the owner already knows: profiles point to other
   people
4. A document of a team that lists its members

## Decision outcome

Chosen: roles are shown per contact (Option 3), and WebIDs are passed
on outside the system (Option 2).

Contacts:

- The owner tool keeps an address book in the owner's Pod. A contact
  is a person with their WebID.
- A person passes their WebID on outside the system. The owner enters
  it once in the owner tool, which loads the profile and shows the
  name and the default agent for confirmation.
- Two people who want to share with each other in a role each enter
  the other. There is no directory of users.

The profile and the role views:

- The public profile of a person names their default agent. It lists
  no role agents and no roles.
- For every contact the owner tool writes one role view: a document
  in the owner's Pod that lists the role agents this contact may see,
  each with what the role stands for.
- Only that contact can read it. Its address follows from the
  contact's WebID, as with the grant directory (ADR-0004).
- Nothing is shown by default. The default agent is visible to
  everyone through the profile.
- The owner can change a role view at any time in the owner tool. A
  person who withdraws a role view from a contact makes that contact's
  owner tool report the agents it listed like agents that are gone
  (ADR-0009); grants to them stay until that owner removes them.
- An owner who shares with a person reads the default agent from that
  person's profile and the role agents from the role view the person
  showed them (ADR-0006).

### Consequences

- Good: which roles a person has is not public. Showing a role is a
  decision per relationship.
- Good: no central place knows people or their roles.
- Bad: sharing in one role needs a contact who showed that role. With
  anyone else an owner can share in every role only.
- Bad: one more document with an ACL per contact, to be kept up to
  date when a role is added, renamed or removed.
- Bad: more to decide: for every new contact and every new role, who
  sees it.
- Bad: the WebID has to reach the right person outside the system, and
  the owner confirms it by looking at a profile.

### Limits

- Less is hidden than it seems. To our knowledge a Solid server has to
  read the WebID document of an agent that signs in, so the document
  of a role agent stays readable. Hidden are the list of roles and
  what a role stands for, not that the WebID exists.
- The WebID of a role agent appears as the author of the items it
  wrote (ADR-0011). Whoever may read such an item sees it.
- Taking a role out of a role view works for the future only. A grant
  another owner made to that role agent stays until that owner removes
  it.

### Later steps

- Contacts by invitation: one link makes two people contacts of each
  other, and each chooses what the other sees (ADR-0019).
- After the prototype the profile also names the contact agent
  (ADR-0018), and the address book keeps the contact agent of every
  contact.

### Open points

- Whether removing a contact tells the other side, and what happens to
  the grants and the role view then (#25).

### Not verified

- That a Solid server has to read the WebID document of an agent that
  signs in, against the Solid-OIDC specification (#12).
- Whether the answer to a request without access shows that a role
  view exists. The grant directory, which follows the same pattern,
  was reported not to show it (ADR-0004); the role view was not tested
  (#12).

## Pros and cons of the options

### Roles, Option 1: public

- Good: simplest; an owner can share in one role with anyone.
- Bad: publishes which areas of life a person keeps apart.

### Roles, Option 2: contacts only, the same list

- Good: one protected document instead of one per contact.
- Bad: a colleague sees the same roles as a family member.

### Roles, Option 3: contacts only, chosen per contact

- Good: showing a role follows the relationship.
- Bad: one document per contact and more decisions.

### WebIDs, Option 1: a directory

- Good: people are found by name.
- Bad: a central place that knows all users, against the aim of the
  project.

### WebIDs, Option 2: passed on outside the system

- Good: no central place; this is how a WebID is meant to be used.
- Bad: a step by hand per person; who the WebID belongs to is checked
  by a person looking at a profile.

### WebIDs, Option 3: through people the owner already knows

- Good: no central place and no step by hand.
- Bad: profiles would have to list whom a person knows, which
  publishes relationships; too much for the prototype.

### WebIDs, Option 4: a document of a team

- Good: fits the software team: one place lists the members.
- Bad: only for groups that have a common place. It belongs with the
  Project Pod (ADR-0001); until that exists it would lie in one
  member's Pod.

## Links

- Issue #32; related #25 (owner tool), #12 (Solid server)
- ADR-0004 (grant directory, same pattern of address), ADR-0005
  (default agent and role agents), ADR-0006 (sharing in a role),
  ADR-0009 (owner tool), ADR-0018 (contact agent), ADR-0019
  (invitation)
- Solid-OIDC: https://solidproject.org/TR/oidc
