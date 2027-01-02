---
summary: An owner shares with a person, not with an agent, and chooses with nothing preselected whether the person reads in every role (the person's default agent is entered) or in one role (the agent of that role); the person's own WebID is entered in both cases.
read_when:
  - Entering a person as a member of a group or as a reader of a topic.
  - Deciding which WebIDs stand for a person in an ACL or a group document.
  - Building the dialog in which an owner shares something.
---

# 0006. Sharing with a person in every role or in one

- Status: accepted, amended by ADR-0079, ADR-0080 and ADR-0087
- Date: 2026-11-15
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #32

## Context and problem statement

A person has their own WebID, a default agent and possibly role agents
(ADR-0005). An ACL grants access per WebID (ADR-0003). When an owner
shares a topic with a person, it has to be decided which of that
person's WebIDs are entered.

An owner shares "health" with the family and "project-x" with the team.
A person who is in both groups should not find family memory in a work
session. The owner names their groups in their own words; the reader
names their roles in theirs.

## Decision drivers

- Sharing is a statement about people; an owner should not have to
  think in agents
- The role something is shared for is decided by the owner when the
  grant is made and enforced by the Solid server
- No mapping between an owner's group names and a reader's role names
- A grant needs no follow-up when the reader adds a role
- A person can read what was shared with them, signed in as themselves

## Considered options

1. Only the person's own WebID is entered
2. The person's own WebID and all of their agents are entered
3. One agent per person is entered; the role is a setting of the
   reader's memory server, which matches it against the owner's groups
4. The owner chooses: the person in every role, or in one role
5. As 4, but only agents are entered, never the person's own WebID

## Decision outcome

Chosen option: "Option 4".

Rules:

- The owner names a person from their address book (ADR-0007).
- For every person the owner chooses, with nothing preselected, between
  two ways of sharing (amended by ADR-0079 and ADR-0080: for a member
  of a shared group, the group's owners chose, and the WebIDs its group
  document lists are entered):
  - In every role: the owner tool enters the person's own WebID and
    the person's default agent.
  - In one role: the owner tool enters the person's own WebID and the
    agent of that role.
- This holds for a member of a group and for a grant to an individual
  person alike (ADR-0003).
- The owner tool reads the default agent from the person's profile and
  the role agents from the role view the person showed to the owner
  (ADR-0007). (Amended by ADR-0080: not for a member of a shared
  group.) An owner can therefore share in one role only if the
  person has shown that role.
- When no fitting role is shown, the owner shares in every role or
  asks the person for a role. In the prototype that request is made
  outside the system (afterwards: ADR-0018).
- The group document records which person each agent WebID belongs
  to, so that the owner's overview shows people. (Amended by ADR-0087:
  contact grants and the address book come first where they say
  otherwise.)

What follows for the reader (ADR-0005):

- Every session signs in as the default agent, so a grant in every
  role is read by every session of the person.
- A grant in one role is read only by a session that signs in as that
  role agent. A session in another role, or in none, holds no
  credentials for it.
- A role the person adds later changes nothing for grants in every
  role.
- The person, signed in as themselves, for example in a browser, reads
  what was shared with them in both cases.

### Consequences

- Good: the role is part of the grant. The owner decides it once, when
  sharing, and the Solid server enforces it.
- Good: a reader's memory server needs no rule for how an owner's
  group "family" relates to the reader's role "private".
- Good: a grant in every role does not grow with the reader's roles.
- Bad: an owner has to understand the roles of the person they share
  with. A wrong choice shares too widely (every role) or is not found
  by the session that needs it.
- Bad: a grant names agent WebIDs. When a person replaces an agent,
  every owner who shares with that person has to replace the entry
  (ADR-0009 reports such agents).
- Bad: the owner tool trusts the profile and the role view of the
  person it shares with. Accepted: the person controls both, and
  naming a wrong agent there harms only themselves.

### Limits

- The choice binds sessions, not the person. Whoever holds the
  credentials of several roles can read in any of them.
- A person who reads signed in as themselves does so outside their
  memory server. Nothing marks what they read as text of someone else,
  and no role applies; only the ACL does.
- An owner can decide who may read, and not in which role that person
  then uses what they read. Three ways lead around the role, and only
  the first exists because the person's own WebID is entered: reading
  as the person in a browser; starting a session in another role;
  reading with an agent's credentials outside the memory server.
- Taken together, the design supports contextual integrity on three
  levels and guarantees only the first:
  1. Who may read at all: the ACL of the topic, enforced by the Solid
     server (ADR-0003).
  2. In which role a reader acts: the owner grants to the agent of a
     role, and the Solid server enforces that only this agent reads.
     This holds between sessions, also when a model is misled, and not
     against the person.
  3. What happens to an item after it was read: `onwardSharing` and
     derived items (ADR-0002, ADR-0012). Not enforced.
  WAC has no notion of role; the role is an identity.

## Pros and cons of the options

### Option 1: Only the person's own WebID

- Good: ACLs and group documents list people and nothing else.
- Bad: the memory server would have to sign in as the user to read,
  against ADR-0005.

### Option 2: The person and all of their agents

- Good: no choice for the owner.
- Bad: no way to share in one role; every grant has to be extended
  when the reader adds an agent.

### Option 3: The role as a setting of the reader's memory server

- Good: one agent per person; the owner need not know the reader's
  roles.
- Bad: nothing defines how an owner's group relates to a reader's
  role. The separation is enforced only by the reader's own software;
  the session holds credentials that read everything shared with the
  person.

### Option 4: The owner chooses every role or one role

- Good: the owner decides; the Solid server enforces; no mapping.
- Bad: the owner has to choose and has to understand the reader's
  roles.

### Option 5: As Option 4, without the person's own WebID

- Good: a person cannot read in a browser what was shared with one of
  their roles; one of the three ways around the role is closed.
- Bad: a person cannot read what was shared with them except through
  an agent. The other two ways stay open, since the person holds the
  credentials of all their agents.

What is preselected when an owner shares with a person who has several
roles was considered in three forms: nothing, the owner has to choose
(chosen); one role, suggested from the group (needs roles to be named
alike on both sides); every role (shares most by default).

What "every role" means when the person adds a role later was
considered before the default agent existed: asking the owner to enter
the new agent, entering it automatically (the reader could widen their
own access by creating roles), or keeping the agents of the time of
the grant. With a default agent that every session signs in as, the
question does not arise.

## Links

- Amended by ADR-0079 and ADR-0080 (members of a shared group)
- Amended by ADR-0087 (who says whose agent it is)
- Issue #32; related #25 (owner tool)
- ADR-0003 (ACLs and group documents), ADR-0005 (agents and sessions),
  ADR-0007 (address book and role views), ADR-0009 (owner tool),
  ADR-0018 (asking for a role)
