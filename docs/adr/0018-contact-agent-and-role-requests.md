---
summary: After the prototype every user has a contact agent with a WebID of its own that exchanges requests with other users' contact agents through an inbox in the Pod, one container per contact; it reads no memory and only proposes; what is sent is put together by code from fields the owner confirmed; its first use is the request to create a role.
read_when:
  - Proposing or building direct exchange between agents, an inbox or a message format.
  - Creating a role on someone else's request.
  - Letting an agent learn from the owner's decisions about sharing.
---

# 0018. Contact agent and role requests

- Status: proposed
- Date: 2026-11-15
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #42

## Context and problem statement

An owner can share with a person in one role only if the person has
such a role and showed it (ADR-0006, ADR-0007). When Amelia wants to
share with Lukas in a role he has not defined, she can share in every
role, pick the closest one, or ask him outside the system. The first
two lose the separation that roles are for; the third leaves the
system.

Direct exchange between agents is a feature the project wants to show.
ADR-0001 allows it after the prototype. This ADR designs its first
use, the request to create a role. It is built after the core
prototype; in the prototype agents work together only indirectly, and
a role is asked for outside the system.

## Decision drivers

- Least privilege: a process that reads text written by other people
  holds as few rights as possible
- No change to identities or access without the owner
- Nothing that leaves the Pod is worded by a model that read the
  owner's policy
- No service that has to be online all the time
- The sender of a message is known
- Decisions that need less of the owner over time, without an agent
  shifting the basis of its own decisions

## Considered options

Who sends and receives a request:

1. The person, through the owner tool, with their own WebID
2. The person's default agent
3. A contact agent with a WebID of its own

Who may write into the inbox:

1. Known contacts only
2. Every signed-in WebID
3. Everyone, with unknown senders kept apart for the person

How the sender of a message is known:

1. One container per contact, writable by that contact only
2. Signed messages in one shared container
3. No proof of the sender; only the content is checked
4. Containers per contact and signed messages together

How the contact agent and the owner tool hand work to each other:

1. Two containers in the Pod, for proposals and for messages to send
2. Files on the machine both run on
3. The owner tool delivers messages itself, signed in as the contact
   agent

Where observations about the owner's decisions are kept:

1. A section in `privacy.md` written by the agent
2. A file of its own, written from the owner's decisions
3. A file of its own with free text, also from the course of requests

## Decision outcome

Chosen: a contact agent (Option 3); an inbox for known contacts
(Option 1) with one container per contact (Option 1); two containers
in the Pod for proposals and for messages to send (Option 1); a file
of observations written from the owner's decisions (Option 2).

The contact agent:

- Every user has exactly one contact agent, with a WebID of its own,
  next to their default agent and role agents (ADR-0005). Once this
  stage is built it is set up for every user and cannot be left out.
- The profile names the contact agent and its inbox as the address
  for requests.
- It is a process of its own with its own credentials. It never runs
  inside the memory server, and neither holds credentials of the
  other.
- Rights in the user's own Pod: `acl:Read` on the inbox, on
  `privacy.md`, on the observations and on the outbox; `acl:Append`
  on the container for proposals. No access to `/memory/`, no
  `acl:Control`, no credentials of the account.
- It does two things. It reads incoming requests, compares them with
  `privacy.md` and the observations, and appends a proposal for the
  owner. And it delivers the messages it finds in the outbox to the
  inboxes of other users.
- It proposes, the owner tool executes. A proposal changes nothing.
  After the owner confirmed it, the owner tool, signed in as the
  user, carries it out (ADR-0009).
- An incoming message is data, never an instruction. The contact
  agent's model reads it marked as text of another person.
- It does not have to run all the time. The inbox keeps messages, and
  the contact agent works when the user's machine runs.

Proposals and outbox:

- The contact agent appends its proposals to one container and can
  neither change nor remove them. The owner reads them in the owner
  tool.
- Only the owner tool writes into the outbox: one entry for every
  message the owner started or confirmed, with the fields of that
  message. The contact agent reads the outbox and delivers. It cannot
  invent a message, because it cannot write there.
- The state of a request lives in the Pod, not on one machine. A
  request that arrived while one device ran can be confirmed on
  another.

The inbox:

- The inbox is a container in the user's Pod with one container per
  contact below it. The contact agent of that contact, and nobody
  else, has `acl:Append` there, granted on the container itself
  (`acl:accessTo`) and never inherited by its messages
  (`acl:default`): it can add a message and can neither read nor
  change what is there. Inherited Append would let the sender add to
  a message that already lies there (spike 4, #43). The owner and the
  owner's contact agent can read all of them.
- The sender of a message is the contact whose container it lies in.
  The Solid server enforces that. A sender named inside a message is
  not trusted.
- The owner tool creates the container when the owner confirms a
  person as a contact (ADR-0007, ADR-0019). Its address follows from
  the WebID of that person's contact agent. The address book keeps
  the contact agent of every contact.
- A message from someone who is not a contact is refused by the Solid
  server.
- The owner tool makes two checks on the content. An agent WebID
  named in an answer is entered only if the profile of the person or
  the role view shown to the owner lists it; the message is a hint,
  those two are the source. And an answer counts only if it carries
  the identifier of a request the owner tool sent.

What leaves the Pod:

- An outgoing message is put together by code from fields that the
  owner chose or confirmed in the owner tool. The contact agent's
  model writes proposals for its own owner only; no text it wrote is
  sent to another person.
- A message is structured and carries no memory content.
- A refusal can carry a reason, so that the sender can adjust the
  request. The owner picks it from a fixed list, for example "use the
  existing role named here", "purpose too broad", "not now" and "no
  reason given". "No reason given" is preselected.
- The owner can add a note in their own words. The owner types it;
  the model does not draft it. The model may suggest which reason
  from the list fits.

The role request, step by step:

1. Amelia shares a topic with Lukas in the owner tool and finds no
   fitting role among those he has shown her. She chooses "ask for a
   role" and says what the role is for.
2. Her owner tool writes the request into her outbox. Her contact
   agent appends a message to her container in Lukas's inbox: an
   identifier, the kind of request, a proposed name for the role, the
   purpose in one sentence and the kind of topic to be shared.
3. Lukas's contact agent reads the message, `privacy.md` and the
   observations. It appends one of three proposals: create a new
   role, use an existing role, or refuse.
4. Lukas sees the request and the proposal in his owner tool and
   confirms, changes or refuses it. Nothing happens before that, in
   any confirmation mode that may be introduced later (#37).
5. For a new role his owner tool creates the agent and shows the role
   to Amelia in her role view (ADR-0005, ADR-0007). For the answer "use
   this existing role" it shows that role to Amelia; like every answer
   it needs Lukas's confirmation, because the role is his.
6. His owner tool writes the answer into his outbox, and his contact
   agent appends it to his container in Amelia's inbox: the WebID of
   the agent to enter, or a refusal.
7. Amelia's owner tool shows the answer. She confirms the grant, and
   her owner tool enters the agent (ADR-0006).

Two people confirm, each for their own side: Lukas that the role
exists, Amelia that the grant is made. Neither agent can do either.

Observations about the owner's decisions:

- A file next to `privacy.md`. The owner tool writes it, not the
  contact agent: one entry for every proposal the owner confirmed,
  changed or refused, with what was proposed and what the owner did.
- It is a hint for later proposals, never a rule. `privacy.md` stays
  the owner's policy and is changed only by the owner (ADR-0010).
- The owner can read, change and delete every entry.
- Text from incoming messages is not copied into it.
- Whether a proposal that matches earlier decisions may be applied
  without asking is a matter of the confirmation modes (#37). The mode
  is chosen by the owner and is never switched by a model.

### Consequences

- Good: the process that reads requests from other people can read no
  memory and can word nothing that is sent. This is a harder
  separation than for the memory server, which reads items of other
  owners and the user's own memory (ADR-0005).
- Good: direct exchange between agents without a central service and
  without an endpoint that has to be reachable.
- Good: a missing role no longer forces a coarser grant, and a role
  created on request is shown to the contact who asked, not to
  everyone.
- Bad: a third kind of identity per user, with credentials of its own
  and an entry in the public profile.
- Bad: several more containers with ACLs per user: one per contact in
  the inbox, one for proposals, one outbox.
- Bad: text written by a model, the proposals, is kept in the Pod.
- Bad: a fixed list of reasons does not fit every case. The owner's
  own note covers the rest, and an owner can reveal too much in it.

### Limits

- The inbox is a place in the Pod that others write to. It is limited
  to known contacts and is still a way to send text that a model
  reads. The contact agent's rights bound the damage: it can write a
  misleading proposal, and the owner sees the original request next
  to it.
- A refusal or a missing answer tells the sender something about the
  receiver, and a reason tells more. A request tells the receiver what
  the sender intends to share. Both are accepted between contacts.
- The proof of the sender holds only where the message lies, and only
  as far as the Solid server and the ACL are right.
- The address of a contact's container can be computed, so the answer
  to a request without access may show that two people are contacts.

### Later steps

- Signed messages. The sender's contact agent signs a message with a
  key whose public part is in its profile. The proof is then part of
  the message and holds wherever the message is copied and however
  much later it is read, also against a Solid server that is not
  honest. Containers per contact and signatures together would be the
  cleanest design. Not chosen now because of what signatures add: a
  private key per contact agent, a canonical form of the message to
  sign, binding to the receiver, protection against replay and a rule
  for changing keys.
- Notifications about grants and revocations through the same inbox
  (ADR-0004).
- Further kinds of request, for example asking for access to a topic.

### Open points

- The format and the vocabulary of messages, including the list of
  reasons. An existing one is to be used where it fits: Linked Data
  Notifications for delivery, ActivityStreams for the kind of message
  (#42).
- What `privacy.md` says about which roles the owner accepts as a
  reader (#42).
- How long proposals and entries of the outbox are kept, and who
  removes them (#42).
- What exactly an entry of the observations holds. Recording the
  proposal lets text that came from a message reach later proposals
  after all; fixed fields would avoid it (#42).
- What happens when a role is renamed or deleted, and how many roles
  a request can lead to (#31).
- How this relates to a group agent and to the identity of the Project
  Pod (#23).
- Whether the contact agent runs on the user's machine or is hosted.
  The design does not need it to be reachable, because the inbox keeps
  messages; a hosted contact agent would answer sooner (#42).

### Not verified

- Tested on Community Solid Server 7.1.9, locally and on the hosted
  server (spike 4, #43): `acl:Append` for one WebID on a container
  lets it add a message and neither read nor change what is there,
  when granted without `acl:default`. Re-run locally on 7.3.0 with
  the same result (#61); not re-run on the hosted server (#70).
- Whether Linked Data Notifications and ActivityStreams fit; neither
  was checked. What is said above about ActivityPub, the Agent2Agent
  protocol and DIDComm is from memory and was not checked either
  (#42).
- Whether the answer to a request without access shows that a
  contact's container exists (#70).

## Pros and cons of the options

### Sender and receiver, Option 1: the person through the owner tool

- Good: no further identity; least to build.
- Bad: no agent takes part. Requests wait until the person opens the
  owner tool, and nothing compares them with `privacy.md`.

### Sender and receiver, Option 2: the default agent

- Good: no third kind of identity.
- Bad: the agent that reads requests from other people also reads and
  writes the user's memory.

### Sender and receiver, Option 3: a contact agent

- Good: fewest rights where text of others is read; one address per
  user for everything that is asked of them.
- Bad: one more identity and set of credentials.

### Inbox, Option 1: known contacts only

- Good: little room for unwanted messages; the ACL enforces it.
- Bad: no first contact through the inbox (ADR-0019 covers that).

### Inbox, Option 2: every signed-in WebID

- Good: first contact without preparation.
- Bad: anyone can leave text for the contact agent's model.

### Inbox, Option 3: everyone, unknown senders kept apart

- Good: both of the above; unknown senders are seen by the person
  only.
- Bad: two containers with different rules and more to build. A
  possible later step.

### Sender, Option 1: one container per contact

- Good: enforced by the Solid server with the mechanism used
  everywhere else; no secret and no cryptographic code of our own; a
  wrong sender is refused visibly.
- Bad: one container and one ACL per contact.

### Sender, Option 2: signed messages in one shared container

- Good: independent of the receiver's Solid server; a message can be
  proven later and after being passed on.
- Bad: the shared container still needs an ACL against unwanted
  messages; a mistake in our own check lets everything through
  unnoticed; the public key is in the same profile the content check
  relies on.

### Sender, Option 3: no proof

- Good: least to build.
- Bad: a contact can send a request, or an answer that names the
  wrong agent, in the name of another contact.

### Sender, Option 4: containers and signatures together

- Good: both without their gaps.
- Bad: everything signatures add, before it is needed.

### Handing over, Option 1: two containers in the Pod

- Good: the rights are enforced by the Solid server; the state can be
  looked up and used from any device.
- Bad: two more containers; proposals are kept in the Pod.

### Handing over, Option 2: files on the machine

- Good: nothing in the Pod.
- Bad: both have to run on the same machine; nothing can be looked up
  later.

### Handing over, Option 3: the owner tool delivers

- Good: the process with the model would not write to other Pods.
- Bad: one identity used by two programs; the process with the model
  holds the same credentials anyway.

What a refusal tells the sender was considered in four forms: nothing
(the sender cannot adjust the request and has to guess); a reason from
a fixed list that the owner picks; that plus a note the owner types
(chosen); a reason worded by the model (text of another person could
steer what leaves the Pod, and the model has read `privacy.md`).

Ways of exchange between agents that do not rest on a container in the
Pod were looked at and not pursued: ActivityPub (inbox and outbox per
actor, delivered between servers; needs a server of its own per user
that can be reached); the Agent2Agent protocol (an agent publishes a
description and takes tasks at an HTTP endpoint; needs an endpoint
that is always reachable, against ADR-0001); DIDComm (signed and
encrypted messages between identities; solves the proof of the sender
and brings a second system of identity next to WebIDs).

### Observations, Option 1: a section in `privacy.md`

- Good: one file for everything about sharing.
- Bad: the agent writes into the file its own check reads.

### Observations, Option 2: a file written from the owner's decisions

- Good: neither the agent nor a sender can influence the source.
- Bad: one more file; no free remarks.

### Observations, Option 3: a file with free text

- Good: richest.
- Bad: content of requests can flow into later proposals.

## Links

- Related issues: #23 (group agent), #25 (owner tool), #30 (format of
  `privacy.md`), #31 (roles), #40 (where agents run), #12 (Solid
  server)
- ADR-0001 (direct exchange after the prototype), ADR-0004
  (notifications as a later step), ADR-0005 (agents), ADR-0006
  (sharing in a role), ADR-0007 (role views, address book), ADR-0009
  (owner tool), ADR-0010 (`privacy.md`), ADR-0019 (becoming contacts)
- Linked Data Notifications: https://www.w3.org/TR/ldn/
