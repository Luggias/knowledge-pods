---
summary: Only the owner tool, signed in as the user and started by the user, changes group documents, ACLs and the documents derived from them; the group document is the desired state for membership; on every run the owner tool brings ACLs and derived documents in line with it; writes are conditional on the version read; the owner tool works as a web app and as a local app.
read_when:
  - Changing who reads what, or building anything that writes an ACL or a group document.
  - Building the owner interface or the CLI commands of the owner.
  - Handling a change of access that stopped half-way, or two devices changing access at once.
---

# 0009. The owner tool is the only writer of access

- Status: accepted, amended by ADR-0028, ADR-0042, ADR-0054, ADR-0078,
  ADR-0079 and ADR-0086
- Date: 2026-11-15
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #25

## Context and problem statement

Who reads a topic stands in the ACL of its container, and who is in a
group stands in a group document (ADR-0003). Several further documents
follow from these: grant directories (ADR-0004), role views (ADR-0007)
and the list of shared topics (ADR-0014). Something has to write all of
them, and a change that touches several documents can stop half-way.

The memory server receives text from other people's memory (ADR-0012).
It must not be the component that changes access.

## Decision drivers

- The owner decides who reads what, and nothing else can
- One state that holds: no second description of access that an ACL
  is generated from
- A change that stopped half-way is completed or shown, never silent
- Two devices of one owner do not overwrite each other
- Not bound to one way of running the tool

## Considered options

Who changes access:

1. The memory server, with `acl:Control`
2. A tool of the owner, signed in as the user
3. A generator that writes ACLs from a policy file

How a change that touches several documents stays right:

1. The group document is the desired state; ACLs are brought in line
   with it
2. A journal of ordered changes in the Pod; the ACL is the only truth
3. Differences are reported and the owner decides each one

How two devices are kept apart:

1. Conditional writes
2. A lock document in the Pod
3. Named as a limitation

## Decision outcome

Chosen: a tool of the owner (Option 2), the group document as the
desired state (Option 1), and conditional writes (Option 1).

The owner tool:

- The owner tool is the owner interface, and the CLI commands of the
  owner until that exists. It is signed in with the user's own WebID
  and started by the user. (Amended by ADR-0028: the command line is
  a permanent interface, next to the web app and the local app.)
- It is not reachable through a tool call. The memory server has
  neither its credentials nor a tool for what it does (ADR-0012).
- It works as a web app and as an app installed on the user's machine.
  Nothing in the design depends on one of the two. A local app that
  shows its interface in a browser on the same machine counts as a
  local app.

What only the owner tool does:

- It creates and removes topics (ADR-0002), groups and their members,
  and the readers of a topic (ADR-0003, ADR-0006).
- It writes group documents and ACLs, and the documents that follow
  from them: grant directories (ADR-0004) and the list of shared
  topics (ADR-0014).
- It keeps the address book and writes the role views (ADR-0007).
- It creates the agents of the user and their credentials (ADR-0005,
  ADR-0008).
- It reviews a topic before the topic gets its first readers
  (ADR-0014), confirms items that wait (ADR-0015), and withdraws or
  deletes items (ADR-0016).

Source of truth:

- Group documents and ACLs are the source of truth for access. The
  group document states who is a member of a group. The ACL of a topic
  states which groups and which people read it. (Amended by ADR-0054:
  the sharing record states which individual grants the owner tool
  made or is making. Amended by ADR-0078: and which group grants.)
- Groups, members and readers are entered as structured data, in forms
  or commands, not as free text: a mistyped WebID would be an error of
  access.

A change of membership:

- The group document is the desired state. A change writes the group
  document first, then every ACL that has a block for the group, and
  reads every one of them back. Only then does the change count as
  done.
- A removal whose write fails is retried at once, in the same run.
  Only what still fails is left for the next run. A removal is the
  critical direction (ADR-0003).
- Until then the owner tool shows it as not in effect yet, for example
  "removal of Lukas from family not in effect in 2 of 5 topics", and
  completes it on its next run without asking again, because the owner
  already ordered it.
- A change that gives a topic its first readers passes the review of
  ADR-0014, also when it is completed on a later run.
- The group blocks of an ACL belong to the owner tool. A change made
  to one by hand is overwritten by the next run. The block for
  individual grants is not touched by that.
- When the ACL of a topic is missing, the owner tool writes it in full
  from the group documents and the readers of the topic, and reads it
  back. A condition does not protect this write: a PUT with `If-Match`
  on a missing ACL creates it (spike 5, #43). (Amended by ADR-0054: the
  block for individual grants is not written back; its grants become
  `adding`. Amended by ADR-0078: the group blocks are written from the
  group grants `granted` and their group documents. Amended by
  ADR-0079: in a Project Pod a group of an organisation Pod gets no
  block until an owner says yes again.)

On every run the owner tool compares and corrects:

- each group block with its group document; (amended by ADR-0042: a
  correction that adds a reader is asked first)
- each grant directory with the ACLs;
- the list of shared topics with the ACLs. A topic that has readers
  and is missing from the list is entered and reported, since items
  may have reached it without being held back;
- the agents entered as readers with the profile and the role view of
  the person they belong to. An agent that no longer exists or was
  replaced is reported, and the owner confirms removing or replacing
  the entry; removing is preselected. (Amended by ADR-0086: keeping is
  preselected for an agent whose document is gone or names someone
  else, and some states are only reported.) A role view that the person
  withdrew is reported in the same way for the agents it listed
  (ADR-0007). A new role agent changes nothing (ADR-0006).

Two devices:

- Every write to a group document or an ACL is conditional on the
  version the owner tool read (`If-Match`). If another device changed
  the document in between, the Solid server refuses, and the owner
  tool reads and compares again.

### Consequences

- Good: a memory server that is mistaken or manipulated cannot change
  who reads what (ADR-0005).
- Good: no policy file that ACLs are generated from, so there is no
  generator that can leave old and new rights mixed.
- Good: a change that stopped half-way is visible and is completed.
- Good: one pass does all the comparing, and every document that
  follows from the ACLs is corrected by it.
- Bad: membership stands in two places, the group document and the
  group blocks. The comparison on every run is what keeps them in
  line.
- Bad: a removal is in effect topic by topic and counts as done only
  after every ACL was read back (ADR-0003).
- Bad: an unfinished change that gives access is completed on the next
  run without asking again. Accepted: the owner ordered it. (Amended
  by ADR-0042: it is asked again.)
- Bad: every run reads all group documents, ACLs and derived
  documents.
- Bad: there is no single file that shows all rules. The owner tool
  renders that overview.
- Bad: a second component to build next to the memory server, in two
  forms.

### Limits

- An owner who changes access with another Solid client, signed in as
  themselves, bypasses the owner tool: no review runs, and the derived
  documents are wrong until the owner tool runs again.
- A group block deleted by hand is not noticed. Only the ACLs record
  which topics a group reads, so the comparison has nothing to compare
  it with. It fails closed: the members lose that topic without a
  report (spike 6, #43). (Amended by ADR-0078: it is noticed, since
  the sharing record holds the group's grant.)

### Open points

- What differs between the web app and the local app: who serves a web
  app and whom its users therefore trust; how a web app hands the
  credentials of the agents to the machine they run on; how a local
  app opens a link (#65). (Settled by ADR-0063; the web app's part
  stays with its later step.)
- Whether only removals should be completed without asking again, and
  changes that give access asked again (#69). (Settled by ADR-0042.)

### Not verified

- Tested on Community Solid Server 7.1.9, locally and on the hosted
  server, and locally on 7.3.0, the version of ADR-0021, with the
  spikes in `spikes/css/` (spike 5, #43, #61): `If-Match` is honoured
  on ACL documents and on group documents; a second writer is refused
  with 412. Not re-run on the hosted server, whose version is not
  visible (#70).
- Found in the same test: a PUT with `If-Match` on an ACL that does
  not exist creates it (201). Hence the rule above for a missing
  ACL.

## Pros and cons of the options

### Who changes access, Option 1: the memory server

- Good: one component; sharing could be done from the conversation.
- Bad: the process that reads text of other people could change who
  reads what.

### Who changes access, Option 2: a tool of the owner

- Good: the right to change access lies with the user's own identity;
  enforced by the Solid server.
- Bad: a second component; sharing means leaving the conversation.

### Who changes access, Option 3: a generator from a policy file

- Good: one file shows all rules.
- Bad: two states; a generator that stops half-way leaves old and new
  rights mixed, and a revocation can fail unnoticed (ADR-0010).

### Several documents, Option 1: the group document as desired state

- Good: an interrupted change is completed by itself; no further
  document.
- Bad: a hand-made change to a group block is overwritten.

### Several documents, Option 2: a journal

- Good: the ACL is the only truth.
- Bad: one more document, and logic of its own for resuming.

### Several documents, Option 3: report and let the owner decide

- Good: nothing happens without the owner.
- Bad: an interrupted removal stays open until the owner acts.

### Two devices, Option 1: conditional writes

- Good: no further document; the Solid server refuses the second
  writer.
- Bad: depends on the server honouring the condition.

### Two devices, Option 2: a lock document

- Good: independent of that feature.
- Bad: a lock left by a stop needs a rule for when it expires.

### Two devices, Option 3: a limitation

- Good: nothing to build.
- Bad: one device silently undoes the change of the other.

## Links

- Issue #25; related #12 (Solid server)
- Amended by ADR-0028 (the owner tool's command line is permanent)
- Amended by ADR-0042 (an unfinished change that gives access is asked
  again)
- Amended by ADR-0054 (a sharing record for individual grants)
- Amended by ADR-0078 (group grants in the sharing record)
- Amended by ADR-0079 (a missing ACL in a Project Pod)
- Amended by ADR-0086 (an agent that may still be in use is not
  removed by Return)
- ADR-0002 (topics), ADR-0003 (ACLs and group documents), ADR-0004
  (grant directories), ADR-0005 (agents), ADR-0006 (who is entered),
  ADR-0007 (address book, role views), ADR-0008 (credentials),
  ADR-0010 (proposals from `privacy.md`), ADR-0012 (memory server),
  ADR-0014 (review, list of shared topics), ADR-0015 (confirming),
  ADR-0016 (withdrawing and deleting), ADR-0021 (Solid server)
