---
summary: The Pods of others that a user's agents read from are named in a source list, a document in settings/ of the user's own Pod with the WebID and Pod root of each contact the owner chose to read from, written by the owner tool when a contact is added (the Pod proposed from the profile and confirmed by the owner) and read by the owner's agents; amends ADR-0004, which had them entered by hand, and shows the agents a part of the address book that ADR-0044 kept from them.
read_when:
  - Building how the memory server learns which Pods of others to read (recall across Pods, task 4.4).
  - Adding or removing a contact in the owner tool.
  - Proposing a start value or a variable that names a Pod of someone else.
---

# 0055. The Pods of others in a source list

- Status: proposed
- Date: 2026-11-28
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #182 (decision), #97

## Context and problem statement

ADR-0004 lets a reader find what is shared with it through a grant
directory in the owner's Pod, whose address follows from the reader's
agent WebID. It leaves open how the reader knows that Pod at all: "The
Pods of the collaborators are given to the reader's memory server by
hand." No document and no start value holds them. `recall` across Pods
(task 4.4, #97) needs, per Pod, its root and its owner's WebID
(specification 1.4, `others[].owner`). The address book
(`owner/contacts.ttl`) is readable by the owner only (ADR-0007), so the
agent the memory server signs in as cannot take them from there.

## Decision drivers

- Nothing that a project's configuration can change decides which
  server the agent's signed-in requests go to (threat model, the row on
  changed start values; ADR-0039)
- What the agents read in `settings/` has one writer, the owner tool
  (ADR-0035, ADR-0039), and what decides where the agent's requests
  go is entered only with the owner's confirmation, as the default
  agent of a contact (ADR-0007)
- The same on every machine of the user (ADR-0039: what the agents
  read lies in the Pod)
- The owner's agents learn as little as possible about the owner's
  social graph: "group members and the address book stay owner-only"
  (ADR-0044), and the address book is the owner's only (ADR-0024);
  and "no new way for agents to read access data" (ADR-0044, after
  ADR-0005)
- Effort before the recording of 2026-11-30: the core flow of the demo
  (task D.2) needs a reader's `recall`

## Considered options

1. A source list: a document in `settings/` of the own Pod with the
   WebID and Pod root of each contact the owner chose to read from,
   written by the owner tool and read by the owner's agents
2. A source list as in Option 1, with an entry for every contact whose
   Pod the owner confirmed
3. A start value on the machine: a key of the configuration file, or a
   variable
4. The Pod taken from each contact's profile (`pim:storage`) whenever
   the memory server starts

## Decision outcome

Chosen option: "Option 1". A source list in the own Pod is the only
way in which neither a variable on the machine nor a profile that
someone else writes decides where the agent's requests go, and it
holds on every machine; both students chose it on 2026-11-28 (#182,
there in the form of Option 2: "one entry per contact"). That only the
contacts the owner chose to read from get an entry (Option 1 over
Option 2) is Amelia's choice of the same day, after a review of this
ADR showed the conflict with ADR-0044 (below); **Lukas confirms it in
the review of this ADR**. The two rules on `kp contact add` and
removing a contact are Lukas's points in #182 ("could propose" taken
as a rule), which Amelia agreed to.

- The Pods of others that the owner's agents read from are named in
  the source list, a document in `settings/` of the owner's own Pod.
  Each entry holds the WebID of a contact the owner chose to read from
  and the root of that contact's Pod. A contact the owner only shares
  with has no entry. Its format is specification 1.2.
- Only the owner tool writes it, signed in as the person; the owner's
  agents read it, as they read the other documents of `settings/`
  (ADR-0035), and cannot change it.
- `kp contact add` asks whether the owner's agents shall read what the
  contact shares. On a yes it enters the contact's Pod: it proposes
  the Pod root that the contact's profile names (`pim:storage`), and
  the owner confirms it or gives another, as for the default agent
  (ADR-0007). Nothing is entered without that confirmation.
- Removing a contact removes its entry from the source list in the
  same run, so that the address book and the source list stay in step.
- The memory server reads the Pods of others from the source list and
  from nowhere else: no start value and no variable names one.
- The source list decides nothing about access. Whether the agent may
  read anything in a Pod it names is decided there, by that Pod's
  grant directory and ACLs (ADR-0004).

Against ADR-0044 and ADR-0024. ADR-0044 keeps contacts from the
owner's agents on purpose: its list of shared topics names individual
readers only as a number, and it says "members and contacts stay
owner-only; the address book is never copied". The source list copies
a part of the address book, the WebID and the Pod of each contact the
owner reads from, to where every agent of the owner reads. That
cannot be avoided for a contact that shares something: `recall` names
the owner of every item of someone else (specification 1.4,
`others[].owner`), so the agents and the model learn that contact
anyway. It can be avoided for every other contact, which is why an
entry needs the owner's choice to read from that contact. The source
list is no access data in the sense of ADR-0044's driver "no new way
for agents to read access data": it decides nothing about access and
names nobody who reads the owner's Pod, only Pods the owner reads
from. ADR-0044's rules stay as decided; this ADR does not amend them.
Its summary ("the owner's agents learn group names, never members or
contacts") is no longer true in its last word once this ADR is
accepted, and is not changed by it; ADR-0035's table of what
`settings/` holds is not either. The costs stand under Consequences
and Limits.

For the recording of 2026-11-30, as agreed in #182: until `kp contact
add` writes the source list, the owners of the demo Pods write theirs
by hand, signed in as themselves, in the format of specification 1.2.
This is the one exception to the rule that only the owner tool writes
it, and it ends with the command.

Amendment of ADR-0004. This ADR replaces two rules of ADR-0004, under
"Decision outcome". The sentence after the chosen option:

> Which Pods a reader asks is entered by hand in the prototype.

and the last rule:

> The Pods of the collaborators are given to the reader's memory
> server by hand.

They now read: which Pods a reader asks is named in the reader's
source list, which the owner tool writes for each contact the owner
chose to read from, with the Pod the owner confirmed (and, for the
recording of 2026-11-30 only, the owner by hand, as stated above).
Every other rule of ADR-0004
stays as decided; its open point on how a reader learns which Pods
concern it beyond that (#152) stays open.

On acceptance of this ADR, ADR-0004's status becomes `accepted,
amended by ADR-0055`, and each of the two replaced rules there gets a
one-line note pointing here (`docs/agents/adr-workflow.md`, rule 7).
Rule 7 lets nothing else change there, so the summary of ADR-0004 and
the open point of ADR-0017 that names "entering them by hand" keep
their words; the status and the notes say where the rule now stands.

### Consequences

- Good: a variable in a project's MCP configuration cannot point the
  memory server at a foreign Pod, whose items would come back as a
  contact's data and which would receive the agent's requests.
- Good: one list for every machine and every agent of the user; a
  second machine reads the Pods of others without being set up for it.
- Good: the Pod comes from the profile as a proposal only; the profile
  is not trusted again at every start.
- Bad: one more document that the owner tool keeps in step with the
  address book, and one more step in `kp contact add`.
- Bad: every agent of the owner, and whatever sees what it sees,
  learns the WebID and the Pod of every contact with an entry, against
  the driver of ADR-0044. A WebID leads to a public profile with the
  name. With role agents (after the prototype) a session in one role
  learns the contacts the owner reads from in every area of life; the
  list has one level, not one per role.
- Bad: one more question in `kp contact add`, and a contact that
  starts to share later is not read until the owner says yes for it.
- Bad: a contact that moves its Pod is not read until the owner enters
  the new root; nothing tells the owner.

### Limits

- Nothing ties an entry's WebID to its Pod beyond the owner's
  confirmation: neither the contact's profile nor the Pod is asked
  whether the Pod is that contact's (a check when the Pod is entered
  was not weighed; Later steps). An entry with one person's WebID and
  another server's root makes that server's items come back as that
  person's data, under the trust that person's name carries. They stay
  marked as data of someone else (ADR-0012), and only containers
  inside that entry's own Pod are read (specification 1.2): a wrong
  entry cannot make the agent read the owner's own Pod or a third
  Pod's containers as that contact's.
- A list written by hand (the recording) or through a shell never
  passes the check that each Pod is a Pod root; when it is read, only
  its form is checked.
- Every Pod in the list receives the signed-in requests of the agent
  the session runs as, on every `recall`. The access token is bound to
  the session's key and cannot be used elsewhere (ADR-0008), and the
  signed-in fetch follows no redirect (ADR-0048). The server of each
  listed contact learns that agent's WebID, also a role agent's that
  the contact was never shown (ADR-0007), and when the user recalls.
- The Pod and the WebID of a listed contact whose Pod cannot be read
  reach the tool result of `recall` (`unreachable`, in the form that
  #184 gives specification 1.4), and with it the model and its provider, also when that contact
  shares nothing. ADR-0044 keeps its entries out of tool results; this
  list cannot, without hiding that an answer is missing.
- A session with a shell can enter a Pod: the person's secret lies in
  the keychain, so it can run `kp contact add` with the flags that
  stand for the owner's answers (ADR-0031; ADR-0039 says the same of
  `kp config set`). Code that a project's MCP configuration runs in a
  server (for example through `NODE_OPTIONS`, threat model) can do the
  same. Unlike a variable, such an entry holds on every machine; the
  boundary is the harness, which asks before it starts a server from a
  project's configuration. That the agents themselves cannot write the list is
  enforced by the Solid server, through the ACL of `settings/`.
- A contact's profile can name the Pod of someone else. The owner
  confirms an address, not whose Pod it is; the check that the address
  is a Pod root catches mistakes on an honest server only.
- The list names where to ask, not what is shared: a contact that
  never granted anything is asked on every `recall` and answers that
  nothing is shared (ADR-0004).

### Later steps

- A check when a Pod is entered: the owner tool asks the contact's
  profile whether it names that Pod (`pim:storage`), and the Pod
  whether its owner is that WebID, and warns when not. Condition: the
  evaluation shows wrong entries, or the source list is filled from
  something else than the owner's typing.
- The contact agent (after the prototype, ADR-0018) reads `settings/`
  as every agent of the owner does, so it would learn the source list
  while it handles requests of others. Condition: when the contact
  agent is built, its rights on `settings/` are weighed.
- Notifications (ADR-0004, Later steps): the owner's side tells a
  reader that a grant directory changed, and with it which Pods
  concern the reader. Condition: after the prototype, with the inbox
  of the contact agent (ADR-0018). The source list could then be
  filled from confirmed notifications.

### Open points

- When the memory server reads the source list: on every `recall`, so
  that a removed contact is not read on the next call, on any machine
  (ADR-0017), or once when it starts, as the preferences (ADR-0039),
  so that a running server keeps reading a removed contact's Pod until
  it restarts. It belongs to specification 1.4 with the memory
  server's side (#97).

### Not verified

- That the profiles of the hosted Community Solid Server name the Pod
  root in `pim:storage`; Community Solid Server 7.3.0 marks a Pod root
  with a `Link` header (specification 1.5), which `kp owner login`
  already checks (#97).

## Pros and cons of the options

### Option 1: a source list, only the contacts the owner reads from

- Good: written by the one writer of the Pod's settings, with the
  owner's confirmation; no variable can change it.
- Good: the same on every machine.
- Good: a contact the owner only shares with stays unknown to the
  agents, as ADR-0044 wants.
- Bad: one more document to keep in step with the address book.
- Bad: the agents still learn the contacts that have an entry, against
  the driver of ADR-0044.
- Bad: one more question in `kp contact add`; a contact that starts to
  share later is not read until the owner says yes for it.

### Option 2: a source list with every confirmed contact

- Good: as Option 1, without the question; a contact that starts to
  share is read at once.
- Bad: every agent, and the model behind it, learns every contact
  whose Pod was confirmed, also one that shares nothing, against the
  driver of ADR-0044 for no gain.
- Bad: every `recall` asks the Pod of every such contact, and its
  address reaches the tool result whenever it does not answer.

### Option 3: a start value on the machine

- Good: the least to build: one key and one variable.
- Bad: kept per machine; a second machine reads nothing of others
  until it is set up.
- Bad: a variable in a project's MCP configuration could point the
  memory server at a foreign Pod; the start check of the memory server
  covers the own Pod only (specification 1.4).
- Bad: changes the start values that ADR-0039 lists.

### Option 4: the Pod from the contact's profile at every start

- Good: nothing to keep; a contact that moves its Pod is followed.
- Bad: the agent cannot read the address book, so it needs a list of
  contacts all the same.
- Bad: a profile names any Pod its owner likes, at any time; where the
  agent's requests go would change without the owner of the agent.

## Links

- Amends ADR-0004 (discovery through a grant directory)
- ADR-0044 (the readers in the list of shared topics; contacts stay
  owner-only) and ADR-0024 (the address book is the owner's only):
  weighed under "Decision outcome", not amended
- ADR-0005 (agents), ADR-0007 (the address book, roles shown per
  contact), ADR-0008 (sign-in, the token bound to a key), ADR-0009
  (the owner tool is the only writer), ADR-0012 (items of others are
  data), ADR-0017 (fetch per request), ADR-0018 (the contact agent's
  inbox), ADR-0031 (the person's sign-in), ADR-0035 (the app folder),
  ADR-0039 (settings in the Pod, start values on the machine),
  ADR-0048 (no redirect)
- #182 (decision), #97 (task 4.4), #152 (discovery after the
  prototype)
- Specification 1.2, "The source list"; specification 1.5, `kp contact
  add` and `kp contact remove`
