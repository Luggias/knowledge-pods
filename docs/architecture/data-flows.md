---
summary: The main flows of the system step by step, with the component and the identity of each step - remember, recall, sharing a topic, confirming, replacing and withdrawing, and the flows after the prototype.
read_when:
  - Building or changing remember, recall, promote, the review before a grant or a confirmation.
  - Checking which identity performs a step and what happens when a step stops half-way.
---

# Data flows

> **Status:** describes ADR-0001 to ADR-0019. ADR-0001 to ADR-0017 are
> accepted.
> ADR-0018 and ADR-0019 (contact agent, invitation) are still proposed;
> ADR-0054 (the sharing record) is named where it applies;
> ADR-0057 (a first reader in doubt) is named where it applies;
> ADR-0078 (group grants in the sharing record) is named where it
> applies;
> ADR-0084 (an item can replace several) is named where it applies;
> ADR-0086 (an agent that may still be in use) is named where it applies;
> ADR-0074 (the check before a write also compares with items that
> wait) is proposed; what rests on it can still change. Each flow names the ADR that
> decides it; the ADR is authoritative.

Notation: each step names the component and, in brackets, the WebID it
acts as.

## Remember

Decided in ADR-0013, ADR-0014, ADR-0015, ADR-0016, ADR-0029; ADR-0074
(proposed).

1. The harness calls `remember(content)`.
2. Memory server: splits `content` into single facts and classifies each
   (topic from the owner's list, memory type, sensitivity, confidence) in
   one LLM call.
   For every fact:
3. Memory server: looks for similar valid items in the topic container
   and for items that wait with that topic (ADR-0017; ADR-0074,
   proposed) and lets the LLM decide: add, replace, or nothing. An
   episodic item is never replaced, only added (ADR-0029), and an item
   that is not procedural never replaces a procedural one (ADR-0052).
4. Memory server (default or role agent): reads the list of shared
   topics. If it cannot, every topic counts as shared.
5. Memory server: chooses the container.
   - No topic fits: `/memory/private/`, waiting for the owner to assign
     one.
   - A procedural item: `/memory/private/`, marked as waiting, whether
     or not the topic has readers (ADR-0029).
   - The topic has no readers: the topic container.
   - The topic has readers and the item meets no rule: the topic
     container.
   - The topic has readers and the item meets a rule: `/memory/private/`,
     marked as waiting.
6. Memory server (agent): writes the item; with `supersedes` if it
   replaces one.
7. If the item waits and the client supports elicitation: the memory
   server asks the user inside the call and waits. On an `accept` that
   releases the item it moves it to its topic container and marks it
   as released, and on one that adopts a rule it moves it without the
   mark (ADR-0029); on any other answer the item keeps waiting, and
   only the owner tool declines it for good (ADR-0058). What happens
   when the topic, its readers or the item changed while the question
   was open is in specification 1.4 ("The confirmation question").
8. The tool returns, per fact, the identifier, what happened and whether
   the item was held back.

If the call stops at any point, every item written so far is stored, and
an item that needs confirmation lies in `/memory/private/`.

## Recall

Decided in ADR-0012, ADR-0017, ADR-0029.

1. The harness calls `recall(query, topics)`.
2. Memory server (default agent and role agent): works out the
   containers: its own topic containers and `/memory/private/`, and the
   containers listed in the grant directories of its agents in the Pods
   it was given (ADR-0004: by hand; ADR-0055: named in the
   source list of its own Pod, which the owner tool writes and the
   memory server reads on every `recall`).
3. Memory server: keeps only the containers of the named topics, if any.
4. Memory server: lists the containers and fetches every item.
5. Memory server: drops replaced and withdrawn items; a `supersedes`
   link from an item that is not procedural to a procedural one has
   no effect (ADR-0052).
6. Memory server: returns all items if they are few, or the best matches
   of a full-text search; own items and items of others apart, items of
   others marked as data with author, Pod and `onwardSharing`. Own
   confirmed procedural items come back as rules, own waiting ones as
   proposed rules; procedural items of others only as data the user can
   adopt (ADR-0029).
7. Memory server: discards everything it fetched.

## Sharing a topic for the first time

Decided in ADR-0003, ADR-0004, ADR-0006, ADR-0009, ADR-0014.

1. Owner tool (person): the owner names a person or group and, per
   person, every role or one role.
2. Owner tool: enters the topic in the list of shared topics. For an
   individual reader, the reader's grant enters the sharing record
   before (ADR-0054); for a group, the group's grant (proposed
   ADR-0078).
3. Owner tool: lists the items in the topic that meet a rule and are not
   released, including earlier versions; offers to delete earlier
   versions.
4. Owner tool: moves every declined item to `/memory/private/` and reads
   it back.
5. Owner tool: marks every accepted item as released.
6. Owner tool: writes the ACL of the topic container, conditional on the
   version read.
7. Owner tool: searches once more and moves any item that arrived in
   between and meets a rule.
8. Owner tool: rewrites the grant directories of the agents concerned.

A stop at any step is completed on the next run, starting again at step
2 (ADR-0009). For an individual reader (ADR-0054), a stop
before step 6 is completed only when the owner names the reader again
(`kp share add`); a stop after it is completed by any run, which first
runs step 7 and then starts again at step 2, or, where it cannot ask,
stops after step 7 and reports the review as not finished. ADR-0057
replaces this: where the ACL grants the WebID and every agent of the
grant, any run completes such a stop without the review again (it puts
the topic back on the list, runs step 7 and removes source addresses),
and the review runs whenever the owner tool cannot rule out a first
reader; this flow follows with #205. Under ADR-0078 a
group's grant is completed as ADR-0057 says: a stop before step 6 only
by the owner naming the group again, a stop after it by any run,
without the review again.

## Changing a group

Decided in ADR-0003, ADR-0009.

1. Owner tool (person): writes the group document.
2. Owner tool: rewrites every ACL that has a block for the group, each
   conditional on the version read, and reads each back. A removal
   whose write fails is retried at once. A group without members keeps
   an empty block, so its topics stay assigned. A missing ACL gets its
   group blocks in full (under ADR-0078, those of the
   group grants that are granted); its block for individual grants
   follows specification 1.5 (ADR-0054).
3. Owner tool: rewrites the grant directories concerned.
4. Until every ACL was read back, the change is shown as not in effect.
   A new member who makes a topic readable for the first time passes the
   review above.

The entries of the list of shared topics are written before an ACL
write that takes a member out of a group block and after one that puts
a member in, so that a stop names too many readers, never too few
(ADR-0044; specification 1.5). Taking a topic away from a group is a
removal of its grant (ADR-0078): the grant becomes removing,
the ACL is written without the group's block and read back, the entry
follows, and only then the grant leaves the sharing record; any run
completes a stopped one.

## Confirming a waiting item later

Decided in ADR-0015.

1. Owner tool (person): shows waiting items.
2. The owner confirms or declines each.
3. Owner tool: moves confirmed items to their topic container and marks
   them released; marks declined items.

## Replacing, withdrawing, deleting

Decided in ADR-0016, amended by ADR-0029, ADR-0052 and ADR-0084.

- Replace: a new item with `supersedes`, written by `remember` (above),
  or an item that `promote` moves, which may replace several
  (ADR-0084). The old one stays; it is no longer valid for a reader
  who can read the new one.
- Withdraw: owner tool (person) sets `invalidatedAt`.
- Delete: owner tool (person) removes the resource; by default with the
  earlier versions in its chain, but none that is still valid
  (ADR-0084).
- Move (`promote` or after a confirmation): write at the target, read
  back, delete at the source. Two copies after a stop: the one in
  `/memory/private/` stays; otherwise the one at the source stays, the
  move counts as not done, and the owner tool reports it.
- `promote` makes the check before a write as `remember` does (step 3
  above): it moves nothing if the target holds the same already, and
  the moved item may replace an earlier one (specification 1.4, "The
  check before a write in `promote`").
- `promote` out of `/memory/private/` into a topic with readers always
  asks the owner; an item the owner declined cannot be promoted
  (ADR-0013).

## Each run of the owner tool

Decided in ADR-0009, ADR-0014; step 1 as amended by ADR-0042 and by
ADR-0054.

1. Complete removals that stopped half-way; ask the owner again
   before completing a change that stopped half-way and would add a
   reader. An individual grant that stopped before its ACL write is
   not asked: only the owner naming the reader again completes it
   (ADR-0054); under ADR-0078 the same holds for a group
   grant.
2. Compare group blocks with group documents.
3. Compare grant directories and the list of shared topics with the
   ACLs; report a shared topic missing from the list.
4. Compare entered agents with profiles and role views; report agents
   that are gone or replaced, and the agents of a role view the person
   withdrew. Removing them is preselected; the owner confirms. An
   agent whose document is gone or names someone else is asked about
   with keeping preselected; a profile with more than one agent, a
   profile naming another agent whose document does not name the
   contact, and an agent server that does not answer are only reported
   (ADR-0086).
5. Compare the source list with the address book; report and remove an
   entry without a contact (ADR-0055).

A group block deleted by hand is noticed: the sharing record holds the
group's grant, so the run reports it as an addition not finished, and
the members read the topic again only after `kp share add --group`
(ADR-0078, which amends the limit of ADR-0009).

## After the prototype

- Role request: seven steps between two owner tools and two contact
  agents (ADR-0018).
- Invitation: five steps between two owner tools (ADR-0019).
- Writing into the Project Pod: `remember(content, target)` or
  `promote` with a target there, always confirmed (ADR-0013, ADR-0014).
- Members of a Project Pod: its owners add and remove shared groups
  and individual people and set their level in the Project Pod's ACLs;
  a new WebID in a group of an organisation Pod gets access only after
  a Project Pod owner's yes, and a removal is carried over on the next
  run of the owner tool (ADR-0079).
- Sharing a personal topic with a group of an organisation Pod: the
  owner tool writes its members out; a new member reads only after the
  owner confirms in a review on the next run (ADR-0080).
- Replacing, withdrawing and deleting in the Project Pod: a member
  replaces or withdraws only their own items, each by a new item; only
  owners delete for good, an item in the middle of a chain with its
  earlier versions (ADR-0081).

## Links

- `docs/architecture/overview.md`, `docs/architecture/threat-model.md`
