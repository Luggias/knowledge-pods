---
summary: A reader learns which containers are shared with it from a grant directory, one document per reading agent in the owner's Pod, written by the owner tool, derived from the ACLs and deciding nothing; which Pods a reader asks is entered by hand in the prototype.
read_when:
  - Building how a reader finds what is shared with it, or how it notices a grant or a revocation.
  - Writing or reading a grant directory.
  - Proposing notifications about grants, or a list of grants that others can read.
---

# 0004. Discovery through a grant directory

- Status: accepted, amended by ADR-0055
- Date: 2026-11-15
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #32

## Context and problem statement

Sharing is a read grant on a topic container in the owner's Pod
(ADR-0001, ADR-0002). The grant stands in an ACL, and an ACL can only
be read with `acl:Control` (ADR-0003). A reader can list neither the
owner's ACLs nor the owner's containers. Nothing tells a reader's
memory server which containers in a Pod it may read, or that a grant
was added or revoked.

## Decision drivers

- No central registry
- Someone who is not a reader learns nothing about what an owner
  shares, and readers learn nothing about each other
- A revocation reaches the reader
- Effort within the prototype

## Considered options

1. The reader tries the known layout `/memory/<topic>/` and learns from
   refusals
2. A list of the granted containers in the group document, readable by
   the members
3. A grant directory per reader
4. A notification into the reader's inbox for every grant and every
   revocation
5. A public list of grants under pseudonymous identifiers

## Decision outcome

Chosen option: "Option 3". Which Pods a reader asks is entered by hand
in the prototype. (Amended by ADR-0055: named in the reader's source list.)

Rules:

- For every agent WebID that is entered as a reader (ADR-0006), there
  is one grant directory in the owner's Pod: a document that lists the
  containers granted to that agent.
- Only that agent and the person it belongs to can read it.
- Its address follows from the agent's WebID, so a reader that knows
  the owner's Pod finds it without being told. The scheme belongs to
  the specification.
- It names containers and no groups. A reader does not learn through
  which group it has access or who else reads.
- It is derived from the ACLs and decides nothing. The Solid server
  checks the ACL on every request: a container listed by mistake is
  refused, and a container missing from the directory is not found.
- The owner tool writes it, rewrites it with every change to groups or
  readers, and compares it with the ACLs on every run (ADR-0009).
- A reader's memory server reads the grant directories of the agents
  its session is signed in as (ADR-0005) and reads the containers they
  list (ADR-0017).
- A reader learns of a new grant or of a revocation the next time it
  reads the directory.
- The Pods of the collaborators are given to the reader's memory
  server by hand. (Amended by ADR-0055: named in the reader's source
  list, written by the owner tool.)

### Consequences

- Good: a reader does not have to guess from refused requests what it
  may read.
- Good: a reader sees its own grants only, not the other readers and
  not the owner's groups.
- Good: no inbox, no message format and no service that has to run.
- Bad: the grant directory is a second description of access next to
  the ACLs and can be out of date until the owner tool runs again.
  Until then a reader may not find a container it may read, or be
  refused one that is still listed. Access itself is not affected.
- Bad: one document per reading agent, rewritten with every change
  that concerns it.
- Bad: nothing tells a reader that something changed; it has to read
  the directory again.
- Bad: nothing tells a reader which Pods concern it.

### Limits

- The address of a directory can be computed by anyone who knows the
  reader's WebID. Whether the answer to a request without access shows
  that the document exists depends on the Solid server.

### Later steps

- Notifications (Option 4): the owner's side leaves a message in the
  reader's inbox when a grant directory changed. The directory stays;
  the message only says that it is worth reading again, and it tells a
  reader which Pods concern it. The inbox is the one of the contact
  agent (ADR-0018).

### Open points

- The choice of a grant directory was made with reservations. It is
  accepted for the prototype; the question to the supervisors has not
  been answered and stays open for after the prototype: whether a
  directory per reader is the fitting way in Solid, or whether
  notifications or an existing discovery mechanism such as type
  indexes should be used (#152).
- How a reader learns which Pods to ask, beyond entering them by hand
  (#152).

### Not verified

- Tested on Community Solid Server 7.1.9 with the spikes in
  `spikes/css/` (spike 2, #43): a request without access gets the same
  answer, 403, for a directory that exists and one that does not. Re-run
  locally on 7.3.0, the version of ADR-0021, with the same result
  (#61); not re-run on the hosted server (#70). To repeat when the
  server or its version changes.

## Pros and cons of the options

### Option 1: Try the layout

- Good: nothing to write on the owner's side.
- Bad: one refused request per topic that is not shared; topic names
  differ between owners; the reader learns nothing it cannot guess.

### Option 2: List in the group document

- Good: least effort; the list lies where the membership lies.
- Bad: members see who else is in the group; the reader has to know
  the addresses of the group documents; the group document would have
  to be readable by others, against ADR-0003.

### Option 3: Grant directory per reader

- Good: each reader sees its own grants; found without being told.
- Bad: a document per reader that can be out of date.

### Option 4: Notifications

- Good: tells a reader which Pods concern it and when something
  changed.
- Bad: needs an inbox that others may write to, a message format and a
  second message for a revocation. Too much for the prototype.

### Option 5: Public list under pseudonyms

- Good: no document per reader.
- Bad: WebIDs are known, so anyone can compute and compare the
  pseudonym of a given person; the list still shows how many topics and
  readers an owner has.

## Links

- Issue #32; related #12 (Solid server)
- Amended by ADR-0055 (the Pods a reader asks, in a source list)
- ADR-0003 (ACLs), ADR-0005 (agents of a session), ADR-0006 (who is
  entered as a reader), ADR-0009 (owner tool), ADR-0017 (reading),
  ADR-0018 (inbox of the contact agent)
- Linked Data Notifications: https://www.w3.org/TR/ldn/
