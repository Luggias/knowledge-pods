---
summary: The memory server signs in to Solid servers with an agent WebID of its own, not with the user's WebID; every user has a default agent and can add one agent per role, so an owner shares with a person in every role or in one role and the Solid server enforces it; agents hold no acl:Control, so group documents and ACLs are changed only by the owner tool signed in as the user; sign-in uses client credentials behind one sign-in module; one WebID per harness is a possible later extension.
read_when:
  - Implementing sign-in of the memory server, the CLI or the owner interface.
  - Writing group documents or ACLs (whose WebID is entered as a reader).
  - Proposing agent-to-agent communication, a group agent or sharing with a single agent.
  - Creating roles, choosing the role a session acts in, or sharing with a person in one role.
---

# 0007. Agent WebIDs for the memory server: a default agent and one per role

- Status: proposed
- Date: 2026-11-11
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #31

## Context and problem statement

A Solid server knows neither harness nor model nor memory server. It
sees an HTTP request with a token, the token names exactly one WebID,
and the ACL is checked against that WebID. Under which WebID the memory
server (the MCP server of ADR-0005) makes its requests was not decided.
The ADRs assumed different answers: the examples in ADR-0004 name an
agent WebID as the author of an item, ADR-0002 builds groups from
"members", and ADR-0001 speaks of read access for other users' agents.

The answer decides whose WebIDs are entered in group documents and
ACLs, what the memory server is able to do in the owner's Pod, what the
provenance of an item says, and whether an agent can be addressed at
all.

## Decision drivers

- Least privilege: text from other people's memory enters the model's
  context (ADR-0005). The process the model talks to must not be able
  to change who reads what, even when it is misled.
- Provenance that tells an agent's write from the user's own
- The project goal names sharing with people, groups or agents
- Room for direct agent-to-agent communication after the prototype
- Effort within the prototype: every identity needs credentials and has
  to be entered wherever something is shared

## Considered options

Identity:

1. The memory server signs in with the user's own WebID
2. One agent WebID per user, separate from the user's WebID
3. One agent WebID per harness (Claude Code, Codex and so on)
4. A default agent WebID per user plus one agent WebID per role the
   user acts in

Sign-in without a browser:

1. Client credentials: an id and a secret bound to the agent WebID
2. Sign-in in a browser once, then a stored refresh token

## Decision outcome

Identity: "Option 4" (2026-11-12; Option 2 was chosen on 2026-11-11
and is its case without roles), built so that Option 3 is an extension
and not a redesign. Sign-in: "Option 1", behind one sign-in module so that
Option 2 can be added later.

Concretely:

- Every user has their own WebID, which stands for the person, and
  agent WebIDs, which stand for the software acting for them.
- Every user has exactly one default agent. It is set up with the Pod
  and cannot be left out.
- A user can add role agents: one agent WebID per role the user acts
  in, for example a work agent and a family agent. Roles are optional;
  a user without roles has the default agent only.
- The user's public profile names the default agent. Role agents and
  what each role stands for are not public: the user shows them per
  contact in a role view (ADR-0009; an earlier draft listed all agents
  in the profile). The properties are part of the vocabulary and not
  named here. After the prototype the profile also names a contact
  agent (ADR-0008), which is not a memory agent and reads no memory.
- The memory server signs in with agent WebIDs and holds only their
  credentials, never the user's.
- The role a session acts in is the role agent it signs in as. This is
  the acting context of ADR-0005: a setting of the memory server that
  the user chooses, never reachable through a tool call. A session
  with a role signs in as that role agent and as the default agent; a
  session without a role signs in as the default agent only. No
  session signs in as two role agents.
- In the user's own Pod the default agent gets `acl:Read` and `acl:Write`
  on `/memory/` and everything below it, and `acl:Read` on
  `privacy.md` and on the list of shared topics (ADR-0003). It gets
  `acl:Control` nowhere. It can therefore neither read nor change an
  ACL, and it cannot change a group document.
- Group documents and ACLs are changed only by the owner tool: the
  owner interface, or the CLI until that exists (#25), signed in with
  the user's own WebID. The owner tool is started by the user. It is
  not reachable through a tool call, following the rule of ADR-0005 for
  settings that decide what is read or released.
- A role agent gets the same rights in the user's own Pod as the
  default agent (decided 2026-11-15 for the prototype). Roles separate
  what others shared with the user, not the user's own memory.
- Sharing stays a statement about people. The owner names a person
  from their address book and chooses, with nothing preselected,
  whether to share with that person in every role or in one role:
  - In every role: the owner tool enters the person's own WebID and
    the person's default agent. Every session of that person reads it,
    because every session also signs in as the default agent. A role
    the person adds later needs no change on the owner's side.
  - In one role: the owner tool enters the person's own WebID and the
    agent of that role. A session in another role, or in none, holds
    no credentials that read it.
  The owner tool reads the default agent from the person's profile
  and the role agents from the role view the person showed to the
  owner. Sharing in one role therefore needs a role the person has
  shown; otherwise the owner shares in every role. The group
  document records which person each agent WebID belongs to, so that
  the owner's overview shows people.
- What is shared with a person is readable by the person signed in as
  themselves, for example in a browser, in both cases.
- How an owner learns the WebID of a person: the person passes it on
  outside the system. The owner enters it once in the owner tool,
  which loads the profile and shows the name and the agents for
  confirmation, and then keeps the person as a contact in an address
  book in the owner's Pod. There is no directory of users. After the
  prototype two people become contacts through an invitation link
  (ADR-0009).
- A reader's memory server makes its requests to other owners' Pods
  under the agent WebIDs the session is signed in as.
- `prov:wasAttributedTo` (ADR-0004) carries the agent WebID for an item
  the memory server wrote and the user's WebID for an item the user
  entered by hand.
- Every actor that is not a person follows the same pattern and has a
  WebID of its own: a user's agent, the Project Pod (ADR-0001) and a
  group agent (#23).

Agent-to-agent communication: in the prototype agents work together
only indirectly, through shared memory (ADR-0001). An agent WebID gives
an agent an address of its own, which direct communication needs. After
the prototype, agents may communicate directly over an existing
protocol. Which protocol, and where messages arrive, is not decided
here. ADR-0008 designs the first use: a contact agent per user, a
third kind of identity next to the user and the memory agent, that
asks for and proposes roles through an inbox in the Pod.

Later extension to Option 3: the list of agents in the profile gets
one entry per harness, each with its own credentials. ACLs and
provenance can then tell harnesses apart, and an owner can share with
one agent of a person and not with another. Nothing in the structure
changes; the cost is one more identity to set up and to enter per
harness.

Why roles are agents (decided 2026-11-12, noted as the preferred
direction the day before): an earlier draft kept the role as a setting
of the reader's memory server and matched it against the names of the
owner's groups. Nothing said how an owner's group "family" relates to
a reader's role "private", and the separation was enforced only by the
reader's own software. With one agent per role the owner decides the
role when the grant is made, and the Solid server enforces it. A grant
directory (ADR-0002, #32) exists per agent.

When an owner finds no fitting role among those a person has shown, the owner
shares with every role or asks the person for a role. The request is
made outside the system in the prototype and through the contact agent
afterwards (ADR-0008).

### Sign-in

- The memory server signs in with client credentials: an id and a
  secret that the Solid server issued for the agent WebID. It
  exchanges them for a short-lived access token and renews that token
  itself. No browser is involved, so the CLI and scripted evaluation
  runs (ADR-0005) work without a person.
- The user creates the client credentials once, in the owner tool,
  signed in to their account. The memory server never sees the
  account's own login.
- Every agent WebID has its own client credentials. Deleting them on
  the Solid server ends that agent's access without touching the user
  or other agents.
- Sign-in lives in one module of the memory server. The module hands
  out a connection that is signed in as a given WebID; nothing else in
  the memory server knows how the token was obtained. Client
  credentials are its only implementation in the prototype.

What a later change to Option 2 (stored refresh token) would need.
Recorded so that the change stays possible; none of it is built now:

1. A second implementation of the sign-in module: the Solid-OIDC
   sign-in in a browser, a local address that receives the answer, and
   a key pair for DPoP that is created and kept by the memory server.
2. A way for the memory server to identify itself as a client to the
   Solid server (a client identifier document or a registration).
3. A login of its own for the agent WebID at the Solid server. With
   client credentials the agent needs none.
4. Handling of expiry: a refresh token ends at some point. The tools
   then have to fail with a message that names the cause and asks the
   user to sign in again; nothing is written or read until then.
5. Storage for the refresh token and the DPoP key, under the same
   rules as for the secret.
6. For scripted evaluation runs a valid sign-in has to exist before
   the run starts; a run cannot sign in by itself.

Unchanged by such a change: the WebIDs, the group documents and ACLs,
the tools and everything else in the memory server.

### Consequences

- Good: a memory server that is mistaken or manipulated cannot grant or
  remove access. The rule "the owner decides who reads what" is
  enforced by the Solid server, not by our code.
- Bad: least privilege covers the access rules, not the content. The
  agent WebID still reads everything below `/memory/` and can write an
  item into a topic container that has readers. That the hold-back
  rule (ADR-0003, ADR-0006) is followed remains a matter of the memory
  server's code.
- Good: an item shows whether an agent or the user wrote it.
- Good: an agent is addressable; the group agent and the Project Pod
  need no special case.
- Good: the role a memory item is shared for is part of the grant and
  is enforced by the Solid server, not by a setting of the reader.
- Good: a grant in every role does not grow with the reader's roles
  and needs no follow-up when the reader adds one.
- Bad: at least two identities and two sign-ins to set up per user,
  and one more of each per role.
- Bad: the separation of roles holds between sessions, not against the
  person. All credentials of a person are on that person's machine; a
  person who wants to read family memory during work can start a
  session in the other role or read as themselves. It also holds only
  if a session cannot reach the credentials of the other roles, which
  depends on where credentials are stored (open, below).
- The roles a person has defined are not public; who sees which role
  is decided per contact (ADR-0009). What stays visible, and what that
  costs, is listed there.
- Bad: an owner has to understand the roles of the person they share
  with. A wrong choice shares too widely (every role) or is not found
  by the session that needs it.
- Bad: in the user's own Pod every agent reads and writes all memory.
  A work session can read the user's own family memory, and it
  reaches the model provider of that session. Accepted for the
  prototype: it is the user's own memory in a session the user
  started.
- Bad: that an item is held back or reviewed before others can read
  it (ADR-0003, ADR-0006) is enforced by the memory server's code and
  by the owner tool, not by the Pod. The Solid server would accept a
  direct write of any agent into a topic that has readers.
- Next step, noted and not built in the prototype: in a topic that
  has readers the agents get `acl:Read` only. They write into
  `/memory/private/` and into topics without readers; moving an item
  into a topic with readers is done by the owner tool, signed in as
  the user. The rule "reviewed before shared" is then enforced by the
  Solid server, and a memory server that was misled by text of other
  people cannot share anything. The owner tool writes the ACL of such
  a topic anyway (ADR-0002) and would set the agents' rights there.
  The cost: an item for a shared topic, also a harmless one, waits
  until the owner tool runs, which a team that collects project
  memory would notice.
- Considered and not pursued for separating the user's own memory by
  role: assigning own topics to roles, so that a role agent reads
  only those (needs an assignment per topic, takes rights from the
  default agent that every session uses, and leaves open where
  private items of a role go); and one Pod per role (on the same
  Solid server a Pod boundary is an ACL boundary under another
  address, while groups, address book, inbox and directories would
  exist once per Pod; it makes sense only where a role is to live
  with another provider, for example a work Pod at an employer).
  Nothing in the design assumes that a user has one Pod only.
- Open: whether a session may combine roles, what happens to grants
  when a role is renamed or deleted, and how many roles a person can
  sensibly keep.
- Bad: a grant names an agent WebID. When a person replaces their
  agent, every owner who shares with that person has to enter the new
  WebID. The owner tool can read the profiles again; when it does so is
  open.
- Bad: the owner tool trusts the profile of the person it shares with.
  Accepted: the person controls their own profile, and naming a wrong
  agent there only harms themselves.
- Bad: a person who reads shared memory signed in as themselves does
  so outside their memory server. Role scoping (ADR-0002) and the
  marking of foreign items (ADR-0005) do not apply there; only the ACL
  does.
- Bad: client credentials are a feature of the Solid server, described
  for the Community Solid Server, and not something every Solid server
  offers. The prototype runs only against a server that has them. This
  narrows the choice in #12; the sign-in module keeps the dependency in
  one place.
- Bad: the secret does not expire. Whoever copies it from the user's
  machine acts as the agent until the user deletes it; they cannot
  change access, since the agent holds no `acl:Control`.
- Read in the documentation of the Community Solid Server, not tested:
  one account can have several WebIDs linked to it, and client
  credentials are issued per linked WebID. To test on the chosen
  server (#12). If it does not hold there, this ADR has to be
  revisited before it is accepted.
- Open, not answered by that documentation: whether the WebID document
  of an agent can live at any path inside the Pod, and whether
  deleting client credentials ends access at once or only when the
  issued token expires.
- Open: where the credentials of the agent WebID are stored on the
  user's machine. Never in the repository.

## Pros and cons of the options

### Option 1: the user's own WebID

- Good: one identity, one sign-in; groups list people directly.
- Bad: the memory server can do everything the user can, including
  changing ACLs, in a process that receives text from other people.
- Bad: an agent's write cannot be told from the user's own.
- Bad: an agent has no address; messages for it would arrive in the
  person's own inbox.

### Option 2: one agent WebID per user

- Good: rights of the agent are smaller than the user's and are
  enforced by the Solid server.
- Good: provenance and an address for the agent.
- Bad: a second identity per user; grants depend on it.

### Option 4: a default agent plus one agent WebID per role

- Good: everything of Option 2; in addition "share with this person in
  this role" can be expressed and is enforced by the Solid server.
- Good: no mapping between an owner's group names and a reader's role
  names is needed.
- Bad: more identities and credentials; roles are public; owners have
  to choose a role.

### Option 3: one agent WebID per harness

- Good: the only option in which "share with this agent" can be
  expressed and enforced; provenance names the harness.
- Bad: one identity, one set of credentials and one entry in every
  group per harness, on the owner's side and on the side of everyone
  who shares with them. Too much for the prototype.

### Sign-in, Option 1: client credentials

- Good: no browser, ever, for the memory server; scripted runs work.
- Good: the agent needs no login of its own; credentials can be
  deleted per agent.
- Bad: depends on a feature of the Solid server; a secret without
  expiry on the user's machine.

### Sign-in, Option 2: browser sign-in with a stored refresh token

- Good: the standard Solid-OIDC way; works on every Solid server that
  follows the specification.
- Bad: the agent WebID needs a login of its own; the refresh token
  ends, and tools then fail in the middle of work until the user signs
  in again; scripted evaluation runs become fragile.

## Links

- Issue #31; related #12 (Solid server), #23 (group agent), #25 (owner
  interface and CLI), #32 (discovery)
- ADR-0001 (indirect collaboration in the prototype, Project Pod),
  ADR-0002 (who writes group documents and ACLs, grant directory),
  ADR-0004 (provenance), ADR-0005 (memory server, one instance per
  user, acting context), ADR-0008 (contact agent, role requests),
  ADR-0009 (contacts by invitation, role views)
- Solid-OIDC: https://solidproject.org/TR/oidc
- WAC: https://solidproject.org/TR/wac
