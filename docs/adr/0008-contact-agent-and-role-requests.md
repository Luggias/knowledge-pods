---
summary: After the prototype every user has a contact agent with a WebID of its own that sends and receives requests through an inbox in the Pod, first of all the request to create a role; it reads the inbox and privacy.md, never memory, and only proposes; the owner tool creates the role after the owner confirmed; observations about the owner's decisions are kept in a file of their own as hints, never as rules.
read_when:
  - Proposing or building direct agent-to-agent communication, an inbox or a message format.
  - Creating roles or agent WebIDs for a user, or changing who may do so.
  - Letting an agent learn from the owner's sharing decisions or decide with less confirmation.
---

# 0008. Contact agent and role requests

- Status: proposed
- Date: 2026-11-12
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: none yet

## Context and problem statement

With a default agent and one agent WebID per role (ADR-0007) an owner
shares a topic with a person in every
role or in one role. A role exists only once the person created an
agent for it. When Amelia wants to share with Lukas in a role he has
not defined, she can share with every role, pick the closest one, or
ask him outside the system to create one. The first two lose the
separation the roles are for; the third leaves the system.

Direct exchange between agents is a core feature the project wants to
show (Lukas, 2026-11-12). ADR-0001 allows it after the prototype and
leaves open what it is used for and how. This ADR designs the first
use: the request to create a role. It is designed now and built after
the core prototype; ADR-0001 stays valid, and in the prototype the
request is made outside the system.

## Decision drivers

- Least privilege: a process that reads text written by other people
  must hold as few rights as possible (ADR-0007)
- No change to identities or access without the owner (ADR-0002)
- No service that has to be online all the time (ADR-0001)
- An agent that can be addressed by other users' agents
- Decisions that need less of the owner over time, without an agent
  shifting the basis of its own decisions

## Considered options

Who sends and receives a request:

1. The person, through the owner tool, with their own WebID
2. The person's default memory agent
3. A contact agent with a WebID of its own

Who may write into the inbox:

1. Known contacts only
2. Every signed-in WebID
3. Everyone, with unknown senders in quarantine

How the sender of a message is known:

1. One container per contact, with `acl:Append` for that contact only
2. Signed messages in one shared container
3. No proof of the sender; only the content is checked
4. Containers per contact and signed messages together

Where observations about the owner's decisions are kept:

1. A section in `privacy.md` written by the agent
2. A file of its own, fed from the owner's confirmed and refused
   proposals
3. A file of its own with free text, also from the course of requests

## Decision outcome

Chosen: a contact agent with a WebID of its own, an inbox that known
contacts may write to, with one container per contact so that the
Solid server vouches for the sender, and a file of observations fed
from the owner's decisions.

### The contact agent

- Every user has three kinds of identity: their own WebID, memory
  agents (a default agent and optional role agents, ADR-0007) and
  exactly one contact agent. Once this stage is built the contact
  agent is set up for every user together with the default agent and
  cannot be left out; in the prototype there is none. The profile names
  the contact agent and its inbox as the address for requests.
- Rights in the user's own Pod: Read on the inbox, Read on
  `privacy.md`, Read on the observations file, Append on a container
  for proposals and Read on an outbox. No access to `/memory/`, no
  `acl:Control`, no account credentials. It cannot create a WebID,
  change a profile, a group document or an ACL.
- Proposals and outbox are two containers in the Pod with rights that
  run in opposite directions (decided 2026-11-12). The contact agent
  appends its proposals to the first and can neither change nor
  remove them; the owner reads them in the owner tool. Only the owner
  tool, signed in as the user, writes into the outbox: one entry for
  every message the owner started or confirmed, with the fixed fields
  of that message. The contact agent reads the outbox and delivers.
  It cannot invent a message, because it cannot write there.
- The state of a request therefore lives in the Pod, not on one
  machine. A request that arrived while one device ran can be
  confirmed on another, and what was proposed, confirmed and sent can
  be looked up afterwards.
- It does two things. It delivers the messages it finds in the outbox
  to the inboxes of other users. It reads incoming requests, compares
  them with `privacy.md` and the observations, and appends a proposal
  for the owner.
- It is a process of its own with its own credentials. It never runs
  inside the memory server and holds no credentials of a memory
  agent; the memory server holds none of the contact agent. Otherwise
  the separation of rights would hold on paper only.
- It proposes, the owner tool executes. A proposal changes nothing.
  After the owner confirmed it in the owner tool, the owner tool,
  signed in as the user, carries it out. This is the rule of ADR-0002
  for proposals from `privacy.md`, applied to roles.
- It does not have to run all the time. The inbox is a container in
  the Pod and keeps messages; the contact agent works when the user's
  machine runs.
- An incoming message is data, never an instruction. The contact
  agent's model reads it marked as text of another person, as
  `recall` does with items of other owners (ADR-0005).

### The inbox

- A container in the user's Pod with one container per known contact
  below it. The contact agent of that contact, and nobody else, has
  `acl:Append` on it: it can add a message and can neither read nor
  change what is there. The owner and the owner's contact agent have
  Read on all of them.
- The sender of a message is the contact whose container it lies in.
  The Solid server enforces that, using the sign-in the sender's
  contact agent made anyway. A sender named inside a message is not
  trusted. An earlier draft had one container that all contacts could
  append to; a contact could then leave a message in the name of
  another contact, for example an answer that names the wrong agent.
- The owner tool creates the container and its ACL when the owner
  confirms a person as a contact, which happens through an invitation
  that both sides confirm (ADR-0009). Its address follows from the WebID
  of that person's contact agent, so the sender finds it without being
  told. The address book therefore keeps the contact agent's WebID
  next to the person's.
- Two checks on the content, made by the owner tool. An agent WebID
  named in an answer is entered only if the profile of the person or
  the role view shown to the owner lists it (ADR-0007, ADR-0009): the
  message is a hint, these two are the source. And an answer counts
  only if it carries the identifier of a request the owner tool sent.
- Later extension: signed messages. The sender's contact agent signs
  a message with a key whose public part is in its profile, and the
  receiver checks the signature. The proof is then part of the message
  and holds wherever the message is copied and however much later it
  is read, also against a Solid server that is not honest. Containers
  per contact and signatures together would be the cleanest design:
  the server refuses wrong senders before a model reads anything, and
  every message that arrives can be proven afterwards. Not chosen now
  because of what it adds: a private key to store per contact agent, a
  canonical form of the message to sign, binding to the receiver,
  protection against replay and a rule for changing keys. None of it
  is checked against existing signature formats yet.
- Known contacts are the people in the owner's address book. Two
  people become contacts of each other through an invitation link
  (ADR-0009); a request from an unknown WebID is refused by the Solid
  server.
- The same inbox is the place for the notifications about grants and
  revocations that ADR-0002 records as the later extension of
  discovery.

### The role request, step by step

1. Amelia shares a topic with Lukas in the owner tool and finds no
   fitting role among those he has shown her (ADR-0009). She chooses
   "ask for a role" and names what the role is for.
2. Her owner tool writes the request into her outbox. Her contact
   agent finds it there and appends a message to her container in
   Lukas's inbox. The message
   is structured: an identifier, kind of request, proposed name of the
   role, purpose in one sentence, and the kind of topic to be shared.
   It carries no memory content; the sender follows from the
   container.
3. Lukas's contact agent reads the message, `privacy.md` and the
   observations. It appends one of three proposals to the container
   for proposals: create a new role, use an existing role, or refuse.
4. Lukas sees the request and the proposal in his owner tool and
   confirms, changes or refuses it. Nothing happens before that, in
   no confirmation mode (#37).
5. For a new role his owner tool creates the agent: WebID, client
   credentials and the entry in the profile (ADR-0007).
6. His owner tool writes the answer into his outbox, and his contact
   agent appends it to his container in Amelia's inbox: the WebID
   of the agent to enter, or a refusal. A refusal can carry a reason
   (see "What leaves the Pod" below).
7. Amelia's owner tool shows the answer. She confirms the grant, and
   her owner tool enters the agent in the group document or ACL
   (ADR-0002).

Two people confirm, each for their own side: Lukas that the role
exists, Amelia that the grant is made. Neither agent can do either.

### What leaves the Pod

- An outgoing message is put together by code from fixed fields that
  the owner chose or confirmed in the owner tool. The contact agent's
  model writes proposals for its own owner only; no text it wrote is
  sent to another person. The model has read `privacy.md` and text of
  other people, so its wording must not cross that border.
- A refusal can carry a reason, so that the sender can adjust the
  request (decided 2026-11-12; an earlier draft sent refusals without
  a reason). The owner picks the reason from a fixed list, for example
  "use the existing role named here", "purpose too broad", "not now"
  and "no reason given". "No reason given" is preselected.
- The owner can add a note in their own words. The owner types it;
  the model does not draft it.
- The model may suggest which reason from the list fits. The owner
  sees the suggestion and decides.
- The list of reasons is part of the message vocabulary and not fixed
  here.

### Observations about the owner's decisions

- A file next to `privacy.md`, for example `sharing-notes.md`. The
  owner tool writes it, not the contact agent: one entry for every
  proposal the owner confirmed, changed or refused, with what was
  proposed and what the owner did.
- It is a hint for later proposals, never a rule. `privacy.md` stays
  the owner's policy and is changed only by the owner (ADR-0002).
- The owner can read, change and delete every entry.
- Text from incoming messages is not copied into it. What another
  person wrote can therefore not become the basis of a later
  proposal.
- Whether a proposal that matches earlier decisions may be applied
  without asking is a matter of the confirmation modes (#37). The
  mode is chosen by the owner and is never switched by a model.

### Consequences

- Good: the process that reads requests from other people can read no
  memory. This is a harder separation than in ADR-0007, where the
  memory agent reads foreign items and the user's own memory.
- Good: direct exchange between agents without a central service and
  without a protocol endpoint that has to be reachable.
- Good: a missing role no longer forces a coarser grant.
- Bad: two more containers with ACLs per user, and text written by a
  model (the proposals) is kept in the Pod. A local handover between
  owner tool and contact agent was considered and rejected: both would
  have to run on the same machine and nothing could be looked up
  later. Letting the owner tool deliver, signed in as the contact
  agent, was considered too: the process with the model would then
  not write to other Pods, but it holds the same credentials anyway.
- Open: how long proposals and outbox entries are kept, and who
  removes them.
- Bad: a third identity per user, with credentials of its own and an
  entry in the public profile.
- Bad: the inbox is a place in the Pod that others write to. Limited
  to known contacts, and still a way to send text that a model reads.
  The contact agent's rights bound the damage: it can write a
  misleading proposal, and the owner sees the original request next
  to it.
- Bad: a refusal or a missing answer tells the sender something about
  the receiver, a reason tells more. A request also tells the receiver
  what the sender intends to share. Both are accepted between known
  contacts; what a reason reveals is the owner's choice.
- Good: a misled contact agent cannot send the owner's policy to a
  sender, because it does not word what is sent.
- Bad: a fixed list of reasons does not fit every case. The owner's
  own note covers the rest, and an owner can reveal too much in it.
- A created role is shown to the contact who asked for it, not to
  everyone (ADR-0009).
- Bad: `privacy.md` so far describes what the owner shares. To judge
  a role request it also has to say which roles the owner accepts as
  a reader. That widens its format (#30).
- Not in the prototype. Until this is built, a role is asked for
  outside the system, and an owner without a fitting role to choose
  shares with every role.
- Open: the message format and vocabulary. An existing one is to be
  used where it fits (Linked Data Notifications for delivery,
  ActivityStreams for the kind of message); not checked yet.
- Open: further kinds of request over the same path, for example
  asking for access to a topic or announcing a revocation.
- Open: how this relates to the group agent (#23) and to the identity
  of the Project Pod (ADR-0001).
- Open: whether `acl:Append` for a list of contacts on an inbox
  container behaves as assumed on the chosen server (#12).
- Builds on the role agents of ADR-0007. A new role concerns only the
  owner who asked for it: grants made in every role name the default
  agent and are unaffected.

## Pros and cons of the options

### Sender and receiver: the person through the owner tool

- Good: no further identity; least to build.
- Bad: no agent takes part. Requests wait until the person opens the
  owner tool, and nothing compares them with `privacy.md`.

### Sender and receiver: the default memory agent

- Good: no third identity.
- Bad: the agent that reads requests from other people also reads and
  writes the user's memory. A misled agent has more to work with.

### Sender and receiver: a contact agent

- Good: fewest rights where foreign text is read; one address per
  user for everything that is asked of them.
- Bad: one more identity and set of credentials.

### Inbox: known contacts only

- Good: little room for unwanted messages; the ACL enforces it.
- Bad: no first contact through the system.

### Sender: one container per contact (chosen, 2026-11-12)

- Good: enforced by the Solid server with the mechanism used
  everywhere else (an ACL per container); no secret and no
  cryptographic code of our own; a wrong sender is refused visibly.
- Bad: one container and one ACL per contact; the proof holds only
  where the message lies and only as far as the Solid server and the
  ACL are right.
- Bad: the address can be computed, so the answer to a request without
  access may show that two people are contacts. To verify (#12).

### Sender: signed messages in one shared container

- Good: independent of the receiver's Solid server; a message can be
  proven later and after being passed on.
- Bad: the shared container still needs an ACL against unwanted
  messages; a mistake in our own check lets everything through
  unnoticed; the public key is in the same profile the content check
  relies on.

### Sender: no proof, content checked only

- Good: least to build.
- Bad: a contact can send a request in the name of another contact.

### Sender: containers per contact and signed messages together

- Good: the cleanest design; both of the above without their gaps.
- Bad: everything signatures add, before it is needed. Kept as the
  later extension.

### Inbox: every signed-in WebID

- Good: first contact without preparation.
- Bad: anyone can leave text for the contact agent's model.

### Inbox: everyone, with quarantine

- Good: both of the above; unknown senders are seen by the person
  only, not by the agent.
- Bad: two containers with different rules and more to build. A
  possible later step.

### Observations: a section in `privacy.md`

- Good: one file for everything about sharing.
- Bad: the agent writes into the file its own check reads, and
  ADR-0002 would have to allow that.

### Observations: a file fed from the owner's decisions

- Good: the source cannot be influenced by the agent or by a sender.
- Bad: one more file; no free remarks.

### Observations: a file with free text

- Good: richest.
- Bad: content of requests can flow into later proposals.

## Links

- Related issues: #23 (group agent), #25 (owner interface and CLI),
  #30 (format of `privacy.md`), #32 (discovery), #37 (confirmation
  modes), #12 (Solid server)
- ADR-0009 (how two people become contacts, who sees which roles)
- ADR-0001 (direct communication after the prototype), ADR-0002
  (proposals need confirmation, grant directory), ADR-0005 (foreign
  text is data), ADR-0007 (agent WebIDs, owner tool, sign-in)
- Linked Data Notifications: https://www.w3.org/TR/ldn/
