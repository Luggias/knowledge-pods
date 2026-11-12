---
summary: The memory server signs in to Solid servers with an agent WebID of its own, one per user, not with the user's WebID; it holds no acl:Control, so group documents and ACLs are changed only by the owner tool signed in as the user; it signs in with client credentials behind one sign-in module; one WebID per harness or per role is a possible later extension.
read_when:
  - Implementing sign-in of the memory server, the CLI or the owner interface.
  - Writing group documents or ACLs (whose WebID is entered as a reader).
  - Proposing agent-to-agent communication, a group agent or sharing with a single agent.
---

# 0007. One agent WebID per user for the memory server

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

Sign-in without a browser:

1. Client credentials: an id and a secret bound to the agent WebID
2. Sign-in in a browser once, then a stored refresh token

## Decision outcome

Identity: "Option 2", built so that Option 3 is an extension and not a
redesign. Sign-in: "Option 1", behind one sign-in module so that
Option 2 can be added later.

Concretely:

- Every user has two identities: their own WebID, which stands for the
  person, and an agent WebID, which stands for the software acting for
  them.
- The user's profile lists the user's agents. The list has exactly one
  entry in the prototype. The property that links person and agent is
  part of the vocabulary and not named here.
- The memory server signs in with the agent WebID and holds only the
  credentials of that WebID, never the user's.
- In the user's own Pod the agent WebID gets `acl:Read` and `acl:Write`
  on `/memory/` and everything below it, and `acl:Read` on
  `privacy.md`. It gets `acl:Control` nowhere. It can therefore neither
  read nor change an ACL, and it cannot change a group document.
- Group documents and ACLs are changed only by the owner tool: the
  owner interface, or the CLI until that exists (#25), signed in with
  the user's own WebID. The owner tool is started by the user. It is
  not reachable through a tool call, following the rule of ADR-0005 for
  settings that decide what is read or released.
- Sharing stays a statement about people. The owner names a person; the
  owner tool looks up that person's agents in the person's profile and
  enters the person's own WebID and the agent WebIDs as members of the
  group (ADR-0002). What is shared with a person is therefore readable
  by the person signed in as themselves, for example in a browser, and
  by their agent. The group document records which person each agent
  WebID belongs to, so that the owner's overview shows people.
- A reader's memory server makes its requests to other owners' Pods
  under the reader's agent WebID.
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

Noted, not decided: the list of agents can also be ordered by role
instead of by harness, one agent WebID per role a person acts in (for
example a work agent and a family agent). An owner then enters only
the agent of the fitting role in a group, and the Solid server
enforces the separation of roles that ADR-0002 leaves to a setting of
the reader's memory server: a work session does not hold the
credentials that read family memory. This is the preferred direction
(Lukas, 2026-11-11). How a reader finds what is shared with it is
settled apart from it, by a grant directory per reader (ADR-0002,
#32); with one agent WebID per role there would be one directory per
agent.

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
- Bad: two identities and two sign-ins to set up per user.
- Bad: a grant names an agent WebID. When a person replaces their
  agent, every owner who shares with that person has to enter the new
  WebID. The owner tool can read the profiles again; when it does so is
  open.
- Bad: the profile is public, so the list of a person's agents is
  public too.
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
  ADR-0002 (who writes group documents and ACLs), ADR-0004
  (provenance), ADR-0005 (memory server, one instance per user)
- Solid-OIDC: https://solidproject.org/TR/oidc
- WAC: https://solidproject.org/TR/wac
