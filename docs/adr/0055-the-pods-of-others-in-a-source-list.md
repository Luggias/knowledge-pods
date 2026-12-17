---
summary: The Pods of others that a user's agents read from are named in a source list, a document in settings/ of the user's own Pod with the WebID and Pod root of each contact the owner chose to read from, written by the owner tool when a contact is added (the Pod proposed from the profile and confirmed by the owner) and read by the memory server on every recall; amends ADR-0004, which had them entered by hand, ADR-0044, which kept contacts from the agents, ADR-0035 (what settings/ holds) and ADR-0039 (every further preference in one document).
read_when:
  - Building how the memory server learns which Pods of others to read (recall across Pods, task 4.4).
  - Adding or removing a contact in the owner tool.
  - Proposing a start value or a variable that names a Pod of someone else.
---

# 0055. The Pods of others in a source list

- Status: accepted (Lukas and Amelia, 2026-12-05, review of PR #188)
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
5. The entries in the preferences (`preferences.ttl`, ADR-0039) instead
   of a document of their own

In #182, Options 1 and 2 are its option 1, and its options 2 and 3 are
Options 3 and 4 here. Option 5 was not weighed there.

## Decision outcome

Chosen option: "Option 1", by both students (#182; review of PR
#188). Only a source list in the own Pod holds on every machine and
keeps where the agent's requests go out of reach of a variable on the
machine; a profile that someone else writes only proposes a Pod, it
does not decide. Of the source lists, only the one with an entry per
contact the owner chose to read from keeps the other contacts from
the agents.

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
- Run again for a contact that exists, `kp contact add` enters,
  changes or removes the entry. In a terminal the current answer is
  preselected. Without a terminal, an entry is removed only on the
  flag that stands for the no; a run without either flag leaves the
  entry as it is and reports it, so that confirming a new default
  agent never drops a source.
- No entry names the owner, by the owner's WebID or by one inside the
  owner's Pod: `kp contact add` refuses it, and a list that holds one
  is unusable. Otherwise items of a foreign Pod would come back as the
  owner's own. The WebID of an entry gets the same refused forms and
  the same one host on this machine as a Pod root (specification 1.2).
- Of a Pod in the list, only the topic containers of that Pod's own
  app folder are read, at an address the memory server builds from a
  topic identifier, never at an address taken as written from the
  grant directory; a Pod root that could lead elsewhere (a dot
  segment, a percent escape) is refused, and a listed container in
  another form is skipped (specification 1.2).
- Removing a contact removes its entry from the source list in the
  same run, so that the address book and the source list stay in step.
- Each run of the owner tool (`kp sync`, ADR-0009) compares the source
  list with the address book: an entry without a contact is reported
  and removed.
- The memory server reads the source list on every `recall`, so that a
  removed contact is not read on the next call, on any machine
  (ADR-0017), not once at the start as the preferences (weighed, not
  taken). It reads the Pods of others from there and from nowhere
  else: no start value and no variable names one, also not for tests
  or the evaluation.
- One entry outside the form of specification 1.2 makes the whole list
  unusable: the memory server reads no Pod of others and says so.
- The source list decides nothing about access. Whether the agent may
  read anything in a Pod it names is decided there, by that Pod's
  grant directory and ACLs (ADR-0004).

For the demo, as agreed in #182: until `kp contact add` writes the
source list, the owners of the demo Pods write theirs by hand, signed
in as themselves, in the format of specification 1.2, for tasks D.2 to
D.4 (the rehearsals, the recording and the run on 2026-12-08). The
same exception covers the demo's prepare script
(`demo/scripts/prepare.ts`), which writes each list signed in as each
person (ADR-0051), so that every reset reproduces them. Each list is
checked with one `recall` before the recording. This is the one
exception to the rule that only the owner tool writes it, and it ends
with the command.

Against ADR-0024. The source list copies a part of the address book,
the WebID and the Pod of each contact the owner reads from, to where
every agent of the owner reads. That cannot be avoided for a contact
that shares something: `recall` names the owner of every item of
someone else (specification 1.4, `others[].owner`), so the agents and
the model learn that contact anyway. It can be avoided for every other
contact, which is why an entry needs the owner's choice to read from
that contact. The address book itself stays the owner's only; ADR-0024
is not amended. The source list is no access data in the sense of
ADR-0044's driver "no new way for agents to read access data": it
decides nothing about access and names nobody who reads the owner's
Pod, only Pods the owner reads from. The costs stand under
Consequences and Limits.

Amendment of ADR-0004. This ADR replaces two rules of ADR-0004, under
"Decision outcome". The sentence after the chosen option:

> Which Pods a reader asks is entered by hand in the prototype.

and the last rule:

> The Pods of the collaborators are given to the reader's memory
> server by hand.

They now read: which Pods a reader asks is named in the reader's
source list, which the owner tool writes for each contact the owner
chose to read from, with the Pod the owner confirmed (and, for the
demo only, the owner by hand, as stated above). Every other rule of
ADR-0004 stays as decided; its open point on how a reader learns which
Pods concern it beyond that (#152) stays open.

Amendment of ADR-0044. This ADR replaces the clause of its summary:

> the owner's agents learn group names, never members or contacts

and, under "Consequences":

> Good: members and contacts stay owner-only; the address book is
> never copied.

They now read: the owner's agents learn group names, never members;
of the contacts, they learn the WebID and the Pod of those the owner
chose to read from (the source list), and the address book itself is
never copied. Every rule of ADR-0044 stays as decided.

Amendment of ADR-0035. This ADR replaces the row of its table:

> | `settings/` | `privacy.md`, the topic list, the list of shared
> topics, the preferences (ADR-0039) | The owner's agents (ADR-0005,
> ADR-0014) | The owner tool |

It now reads: `settings/` holds `privacy.md`, the topic list, the
list of shared topics, the preferences (ADR-0039) and the source list
(ADR-0055); readable by the owner's agents and written by the owner
tool as before.

Amendment of ADR-0039. This ADR replaces the rule:

> Every further preference that bounds what a tool reads or releases
> is added there.

It now reads: every further preference that bounds what a tool reads
or releases is added there, except the source list, which is a
document of its own: it is read on every `recall`, not once at the
start, and `kp contact add` writes it per contact, not one value at a
time (Option 5).

On acceptance of this ADR, the status of ADR-0004, ADR-0035, ADR-0039
and ADR-0044 becomes `accepted, amended by ADR-0055`, and each replaced
rule there gets a one-line note pointing here
(`docs/agents/adr-workflow.md`, rule 7). A summary takes no note: the
summaries of ADR-0004 and ADR-0044 keep their words, and the note for
ADR-0044's clause stands at the replaced Consequence. Rule 7 lets
nothing else change there, so the open point of ADR-0017 that names
"entering them by hand" keeps its words too; the status and the notes
say where the rule now stands.

### Consequences

- Good: a variable in a project's MCP configuration cannot point the
  memory server at a foreign Pod, whose items would come back as a
  contact's data and which would receive the agent's requests.
- Good: one list for every machine and every agent of the user; a
  second machine reads the Pods of others without being set up for it.
- Good: the Pod comes from the profile as a proposal only; the profile
  is not trusted again at every start.
- Good: a removed contact is not read on the next `recall`, on any
  machine.
- Bad: one more document that the owner tool keeps in step with the
  address book, and one more question in `kp contact add`; a contact
  that starts to share later is not read until the owner says yes for
  it.
- Bad: every agent of the owner, and whatever sees what it sees,
  learns the WebID and the Pod of every contact with an entry, against
  the driver of ADR-0044. A WebID leads to a public profile with the
  name. With role agents (after the prototype) a session in one role
  learns the contacts the owner reads from in every area of life; the
  list has one level, not one per role.
- Bad: a contact that moves its Pod is not read until the owner enters
  the new root; nothing tells the owner.
- Bad: ADR-0039's "scripted runs and the evaluation set start values
  through variables alone" no longer holds for the Pods of others: the
  setup of a scripted run, a test or the evaluation writes
  `sources.ttl` as each person.
- Bad: every `recall` reads one more document before it reads any Pod
  of others.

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
- A list written by hand (the demo, its prepare script) or with
  another Solid client never passes
  the check that each Pod is a Pod root; when it is read, only its
  form is checked.
- The check that an address is a Pod root is sent without signing in.
  A Pod whose root is not readable by the public answers 401 without
  the header that marks a Pod root (measured on Community Solid Server
  7.3.0), so the check cannot tell; the owner is told that it was not
  checked and enters the Pod on confirmation.
- Every Pod in the list receives the signed-in requests of the agent
  the session runs as, on every `recall`. The access token is bound to
  the session's key and cannot be used elsewhere (ADR-0008), and the
  signed-in fetch follows no redirect (ADR-0048). The server of each
  listed contact learns that agent's WebID, also a role agent's that
  the contact was never shown (ADR-0007), and when the user recalls.
- The Pod and the WebID of a listed contact whose Pod cannot be read
  reach the tool result of `recall` (`unreachable`, specification
  1.4), and with it the model and its provider, also when that contact
  shares nothing. ADR-0044 keeps its entries out of tool results; this
  list cannot, without hiding that an answer is missing.
- A session with a shell can enter a Pod: the person's secret lies in
  the keychain, so it can run `kp contact add` with the flags that
  stand for the owner's answers (ADR-0031; ADR-0039 says the same of
  `kp config set`). Code that a project's MCP configuration runs in a
  server (for example through `NODE_OPTIONS`, threat model) can do the
  same. Unlike a variable, such an entry holds on every machine; the
  boundary is the harness, which asks before it starts a server from a
  project's configuration. That the agents themselves cannot write the
  list is enforced by the Solid server, through the ACL of `settings/`.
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
- Role agents (after the prototype): per entry, the agents of the
  owner that ask that Pod, taken from the role views, so that a
  contact's server learns only the agents it was shown and a session
  in one role learns only the contacts of that role. Condition: when
  role agents are built.
- The contact agent (after the prototype, ADR-0018) gets `settings/`
  per document, not as a whole (ADR-0044, Limits, decided 2026-11-24).
  It gets the source list only if that is weighed when it is built.
  Condition: when the contact agent is built.
- Notifications (ADR-0004, Later steps): the owner's side tells a
  reader that a grant directory changed, and with it which Pods
  concern the reader. Condition: after the prototype, with the inbox
  of the contact agent (ADR-0018). The source list could then be
  filled from confirmed notifications.

### Not verified

- That the profiles of the hosted Community Solid Server name the Pod
  root in `pim:storage`; Community Solid Server 7.3.0 marks a Pod root
  with a `Link` header (specification 1.5), which `kp owner login`
  already checks (#70).
- Whether the hosted server, like a local Community Solid Server
  7.3.0, sends the header that marks a Pod root only to a request that
  may read the root, and how it answers a request without sign-in to a
  root that is not public (401 or 403) (#70). Measured locally on
  2026-11-29: a root readable by the public carries the header; a
  private root answers 401 without it.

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
- Good: scripted runs, tests and the evaluation set it through a
  variable, as the other start values (ADR-0039).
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

### Option 5: the entries in the preferences

- Good: no new document; ADR-0035 and ADR-0039 stay as they are.
- Bad: the preferences are read once when the memory server starts
  (ADR-0039); a removed contact would be read until it restarts, or
  the preferences would be read on every `recall` too.
- Bad: `kp contact add` and `kp contact remove` would rewrite the
  document that holds the limits of `recall`, so one invalid entry
  would also put every limit back to its default
  (`settings-defaults`), and one invalid limit would make the source
  list unusable.
- Bad: `kp config set` and `kp contact add` would write the same
  document, and each has to keep the other's values on a conditional
  write.

## Links

- Amends ADR-0004 (discovery through a grant directory), ADR-0035 (the
  app folder, what `settings/` holds), ADR-0039 (settings in the Pod,
  start values on the machine) and ADR-0044 (the readers in the list
  of shared topics; contacts kept from the agents)
- ADR-0024 (the address book is the owner's only): weighed under
  "Decision outcome", not amended
- ADR-0005 (agents), ADR-0007 (the address book, roles shown per
  contact), ADR-0008 (sign-in, the token bound to a key), ADR-0009
  (the owner tool as the only writer of access), ADR-0012 (items of
  others are data), ADR-0017 (fetch per request), ADR-0018 (the
  contact agent's inbox), ADR-0031 (the person's sign-in), ADR-0048
  (no redirect), ADR-0051 (how the demo runs)
- #182 (decision), #97 (task 4.4), #70 (Solid server points to verify),
  #152 (discovery after the prototype)
- Specification 1.2, "The source list"; specification 1.4, `recall`;
  specification 1.5, `kp contact add` and `kp contact remove`
