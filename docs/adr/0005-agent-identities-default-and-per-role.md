---
summary: The memory server never signs in as the user; every user has a default agent with a WebID of its own and can add one agent per role; the role of a session is the role agent it signs in as, next to the default agent, chosen by the user and never by the model; agents read and write the user's memory and hold no acl:Control.
read_when:
  - Deciding under which WebID a component signs in or what it may do in a Pod.
  - Creating roles or choosing the role a session acts in.
  - Proposing a group agent, an agent per harness or a second Pod per user.
---

# 0005. Agent identities: a default agent and one per role

- Status: accepted, amended by ADR-0035
- Date: 2026-11-15
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #31

## Context and problem statement

A Solid server knows neither harness nor model nor memory server. It
sees a request with a token, the token names exactly one WebID, and
access is checked against that WebID. Under which WebID the memory
server makes its requests decides what it can do in the owner's Pod,
whose WebID is entered where something is shared, and what the
provenance of an item says.

The same person acts in several roles, for example at work and in the
family. What was shared with them in one role should not turn up in
the other.

## Decision drivers

- Least privilege: text from other people's memory enters the model's
  context. The process the model talks to must not be able to change
  who reads what, even when it is misled.
- The separation of roles is enforced by the Solid server, not by a
  setting on the reader's side
- Provenance that tells an agent's write from the user's own
- Every agent has an address, for direct exchange after the prototype
- Effort: every identity needs credentials

## Considered options

1. The memory server signs in with the user's own WebID
2. One agent WebID per user
3. One agent WebID per harness
4. A default agent per user plus one agent per role the user acts in

## Decision outcome

Chosen option: "Option 4", built so that Option 3 can be added later.

Identities:

- Every user has their own WebID, which stands for the person, and
  agent WebIDs, which stand for the software acting for them.
- Every user has exactly one default agent. It is set up with the Pod
  and cannot be left out.
- A user can add role agents, one per role the user acts in, for
  example a work agent and a family agent. Roles are optional.
- Every actor that is not a person has a WebID of its own: a user's
  agents, the Project Pod (ADR-0001), a group agent (#23) and the
  contact agent (ADR-0018).

Sessions:

- The memory server signs in with agent WebIDs and holds only their
  credentials, never the user's (ADR-0008).
- The memory server runs once per session of a harness.
- A session without a role signs in as the default agent. A session
  with a role signs in as that role agent and as the default agent.
  No session signs in as two role agents.
- A memory server therefore holds the credentials of the default agent
  and of at most one role agent.
- Which role a session uses is a setting that the user chooses, for
  example per project folder. The model cannot pass or change it
  (ADR-0012).
- A reader's memory server makes its requests to other owners' Pods
  under the agents its session is signed in as.

Rights of the agents in the user's own Pod:

- `/memory/` carries an ACL that grants access to the owner and to the
  owner's agents and to nobody else, with `acl:default`. (Amended by
  ADR-0035: this is `/knowledge-pods/memory/`.) A topic
  container without readers and `/memory/private/` inherit it. A topic
  container with readers has an ACL of its own, which restates these
  rights (ADR-0003).
- Every agent, the default agent and each role agent alike, gets
  `acl:Read` and `acl:Write` on `/memory/` and everything below it.
- Every agent gets `acl:Read` on `privacy.md` (ADR-0010) and on the
  list of shared topics (ADR-0014).
- No agent gets `acl:Control` anywhere. An agent can neither read nor
  change an ACL or a group document; only the owner tool does
  (ADR-0009).
- Roles separate what others shared with the user. They do not
  separate the user's own memory.

### Consequences

- Good: a memory server that is mistaken or manipulated cannot grant or
  remove access. "The owner decides who reads what" is enforced by the
  Solid server, not by our code.
- Good: the role a memory item is shared for is part of the grant
  (ADR-0006). A session in another role holds no credentials that read
  it, also when its model is misled.
- Good: an item shows whether an agent or the user wrote it (ADR-0011).
- Good: an agent is addressable; the Project Pod and a group agent
  need no special case.
- Bad: at least two identities and two sets of credentials per user,
  and one more of each per role.
- Bad: several memory servers of one user can run at once and write at
  the same time (ADR-0016 says what happens to two copies).

### Limits

- The separation of roles holds between sessions, not against the
  person. A person holds the credentials of all their roles and can
  start a session in another role.
- It holds only if a session cannot reach the credentials of the other
  roles, which depends on where credentials are stored.
- Least privilege covers the access rules, not the content. Every
  agent reads and writes all of the user's own memory. A work session
  can read the user's own family memory, and that memory reaches the
  model provider of the session.
- That an item is held back or reviewed before others can read it
  (ADR-0014) is enforced by the memory server's code and by the owner
  tool, not by the Pod. The Solid server would accept a direct write
  of any agent into a topic that has readers.

### Later steps

- Agents with read access only in topics that have readers. They write
  into `/memory/private/` and into topics without readers; moving an
  item into a topic with readers is done by the owner tool, signed in
  as the user. "Reviewed before shared" is then enforced by the Solid
  server. The owner tool writes the ACL of such a topic anyway and
  would set the agents' rights there. The cost: an item for a shared
  topic, also a harmless one, waits until the owner tool runs.
- One agent per harness (Option 3). ACLs and provenance can then tell
  harnesses apart, and an owner can share with one agent of a person
  and not with another. The cost is one more identity per harness.
- The memory of a role in another Pod, for example a work Pod hosted
  by an employer. Nothing in the design assumes that a user has one
  Pod only.

### Open points

- Where the agents run, on the user's machine or hosted, and where
  their credentials are stored, so that a session reaches only its
  own. Never in the repository (settled: ADR-0022, ADR-0023).
- Whether a session may combine roles, and how many roles a person
  can sensibly keep (#31).
- What happens to grants when a role is renamed or deleted, beyond the
  report in ADR-0009 (#31).

## Pros and cons of the options

### Option 1: The user's own WebID

- Good: one identity, one sign-in.
- Bad: the memory server can do everything the user can, including
  changing ACLs, in a process that receives text from other people.
- Bad: an agent's write cannot be told from the user's own, and an
  agent has no address; messages for it would arrive in the person's
  own inbox.

### Option 2: One agent WebID per user

- Good: rights smaller than the user's, enforced by the Solid server;
  provenance and an address for the agent.
- Bad: roles can only be a setting of the reader's memory server. An
  owner cannot share with a person in one role, and the separation of
  roles rests on the reader's software.

### Option 3: One agent WebID per harness

- Good: "share with this agent" can be expressed; provenance names the
  harness.
- Bad: one identity and one entry in every grant per harness. Says
  nothing about roles.

### Option 4: A default agent plus one agent per role

- Good: everything of Option 2; in addition the role is part of the
  grant and enforced by the Solid server.
- Bad: more identities and credentials.

One memory server per user that serves all sessions was considered
instead of one per session. It would be a single process to run, but
it would hold the credentials of all roles, and the separation of
roles would then hold only in its code.

Ways to separate the user's own memory by role were considered and not
pursued: assigning own topics to roles (needs an assignment per topic,
takes rights from the default agent that every session uses, and
leaves open where the private items of a role go), and one Pod per role
(on the same Solid server a Pod boundary is an ACL boundary under
another address, while groups, address book and directories would
exist once per Pod).

## Links

- Issue #31; related #23 (group agent), #25 (owner tool), #40 (where
  agents run)
- ADR-0003 (ACLs), ADR-0006 (sharing in a role), ADR-0008 (sign-in),
  ADR-0009 (owner tool), ADR-0011 (provenance), ADR-0012 (settings and
  tool parameters), ADR-0014 (review before sharing)
- WAC: https://solidproject.org/TR/wac
