---
summary: A Project Pod has members of its own, shared groups and individual people; several owners, always people, hold acl:Control and the last cannot leave; contributors read and append, readers read; shared groups live in organisation Pods, reused by several Project Pods, and in the Project Pod itself; an addition to an organisation's group needs a Project Pod owner's yes, a removal is carried over on the next run; there is no admin level now; the levels are called "membership level", in German "Verwaltungsrecht"; an admin level built on acl:agentGroup is the recommended later step; amends ADR-0001, ADR-0003, ADR-0006, ADR-0009 and ADR-0042.
read_when:
  - Designing the Project Pod, its members or who manages it (stage 2 of ADR-0001).
  - Designing shared groups, an organisation Pod, or a group that more than one person manages.
  - Changing who holds acl:Control in a Pod that is not one person's own.
---

# 0079. Members and owners of a Project Pod and of shared groups

- Status: accepted
- Date: 2026-12-19
- Deciders: Lukas Kapferer
- Issue: #36 (question 3), related #23

## Context and problem statement

ADR-0001 gives the Project Pod, after the prototype, "the team" as its
readers and writers: the team gets `acl:Read` and `acl:Append`, and
`acl:Control` is held by all members. Three requirements of the
maintainers (2026-12-19) do not fit that picture:

- A Project Pod does not belong to exactly one group. A project can
  concern a whole organisation or single teams, so a Project Pod has
  members of its own, made of groups and of individual people.
  Individual people are always possible next to groups.
- There are levels of management, and a Project Pod and a shared group
  can each have several people who manage them.
- Groups are reusable beyond a single project.

Personal groups (ADR-0003) are private: a group document in the
owner's Pod, readable by the owner only, written out as `acl:agent`
lines into each ACL. A group that several people manage, here called a
shared group, needs rules of its own. The core difficulty is that Web
Access Control knows four modes only, `acl:Read`, `acl:Append`,
`acl:Write` and `acl:Control`. Whoever may change an ACL holds
`acl:Control` on it and can then change every line of it, an owner's
included. "May add members but may not remove an owner" is not a mode
of WAC.

## Decision drivers

- Access is decided by the owner and enforced by the Solid server, not
  by our code (`docs/architecture/overview.md`, principles)
- No single member owns the team's memory (ADR-0001)
- Membership stays as private as the setting allows; who is in which
  group is personal information (ADR-0003)
- Nothing gains access without a current yes of someone who decides
  it (ADR-0042); a removal is the critical direction (ADR-0003)
- One rule for a Project Pod and for a shared group where the two do
  not differ
- Works on the Solid server of ADR-0021, locally and hosted
- No agent holds `acl:Control` (ADR-0005)
- Effort: the Project Pod is after the prototype (ADR-0001); nothing
  here may block the prototype

## Considered options

Q1. What the levels are called (the word "role" is taken: a role is an
area of life with a role agent, ADR-0005, glossary):

1. "membership level" (German "Mitgliedsstufe")
2. "access level"
3. "management right" (German "Verwaltungsrecht")
4. "permission level"
5. "standing"

Q2. Which levels exist and who can hold them:

1. Four levels: owner, admin, contributor, reader; owner and admin
   only for individual people, contributor and reader for people and
   groups alike
2. As 1, but a group can also be an admin
3. Three levels: owner, contributor, reader; everyone who manages is
   an owner; owner only for individual people

Q3. If an admin level exists, how it is enforced, given the four modes
of WAC:

- A. Owners and admins hold `acl:Control`; what an admin may not do
  (remove an owner, appoint an admin or an owner) is a rule of the
  owner tool
- B. A project agent with a WebID of its own holds `acl:Control`
  alone; owners and admins ask it, and it checks their level (#23)
- C. Membership in one place: ACLs refer to group documents with
  `acl:agentGroup` (ADR-0003, Option 1); admins get `acl:Write` on the
  group documents of members, owners hold `acl:Control`; needs a Solid
  server that reads a group document from its own storage
- D. Owners are the owners of the Pod on the Solid server (Community
  Solid Server's own record of who owns a Pod); admins hold
  `acl:Control`, and the server always gives the owners `acl:Control`
  back
- E. Access Control Policy (ACP) instead of WAC, with a management
  right narrower than `acl:Control`

Q4. Under Option A, where admins hold `acl:Control`:

1. Only where they manage members: the memory containers and the
   group documents they manage
2. Everywhere an owner does

Q5. Where shared groups live:

1. In the Project Pod; each Project Pod has its own shared groups
2. In an organisation Pod, referred to by several Project Pods
3. In the Project Pod now; an organisation Pod as a later step

Q6. Whether a Project Pod may also have shared groups of its own next
to those of an organisation Pod:

1. Yes, both
2. No, shared groups only in an organisation Pod

Q7. Whether a person added to a group of an organisation Pod gains
access to a Project Pod that has that group as a member:

1. Not before an owner of the Project Pod says yes
2. Yes, the Project Pod follows the group in both directions

Q8. Who carries a removal from a group of an organisation Pod into the
Project Pods that have that group as a member:

1. The owner tool of an owner of each Project Pod, on its next run
2. The owner tool of an owner of the organisation Pod, at once, in
   every Project Pod that has the group

Q9. Whether a group agent, a third actor next to the members, is part
of the design now (#23):

1. No; a later step
2. Yes, as the project agent of Q3, Option B

## Decision outcome

Chosen: shared groups in organisation Pods (Q5, Option 2) and in the
Project Pod as well (Q6, Option 1); an addition needs a yes of the
Project Pod (Q7, Option 1); a removal is carried over by the Project
Pod's next run (Q8, Option 1); no group agent now (Q9, Option 1);
owners only, no admin level (Q2, Option 3); the term "membership
level" in English (Q1, Option 1) and "Verwaltungsrecht" in German
(Q1, Option 3). The maintainer Lukas Kapferer chose these on
2026-12-19 and confirmed the rules below that follow from them. Q3
and Q4 apply to the admin level of the later step below, for which
Q3 has a recommendation.

Members:

- A Project Pod has members. A member is a shared group or an
  individual person; individual people are always possible next to
  groups.
- Every member has one level: owner, contributor or reader. There is
  no admin level: everyone who manages a Project Pod or a shared group
  is an owner.
  - Owner: appoints and removes owners, adds and removes members and
    sets their levels, creates and removes the Project Pod's own
    shared groups and manages their members. A Project Pod has one or
    more owners. The last owner can neither leave nor be removed. Who
    becomes the first owner is ADR-0081.
  - Contributor: reads the memory of the Project Pod and adds items to
    it.
  - Reader: reads the memory of the Project Pod.
- Owner is held by individual people only. A shared group is a
  contributor or a reader; it is never an owner.
- A person who is a member individually and through a group, or
  through two groups, holds the highest of these levels.

Rights in the Project Pod:

- Contributors get what ADR-0001 gave the team: `acl:Read` on the
  memory containers, inherited by the items (`acl:default`), and
  `acl:Append` on each container itself only (`acl:accessTo`, not
  inherited), never `acl:Write`. Readers get `acl:Read` only.
- Owners hold the rights of a contributor and `acl:Control` on the
  whole Project Pod: its root, every memory container and its own
  shared groups. Whether they also hold `acl:Write`, which a delete
  for good needs (ADR-0081), permanently or only for a delete, is open.
- Owners manage through the owner tool, signed in as themselves
  (ADR-0009). Only a person's own WebID is entered where a level
  manages, never an agent (ADR-0005). For reading and adding, an
  owner, an individual contributor and an individual reader are each
  entered as ADR-0006 says: the person's WebID and the agent of every
  role or of one role; for `acl:Control` only the owner's own WebID is
  entered. A shared group's members are entered with the WebIDs its
  group document lists for them; the group's owners chose those, as
  ADR-0006 says, when they added the member (Amended rules).
- When a container ACL is missing, a group of an organisation Pod gets
  no block back until an owner of the Project Pod says yes again, as
  in ADR-0080 (Q4) for a personal Pod; rebuilding it in full from its
  group document was rejected, since members nobody confirmed would
  read. The maintainer Lukas Kapferer chose this on 2026-12-19
  (Amended rules).
- The last owner rule rests on conditional writes (ADR-0009): the owner
  tool removes an owner only by a write of the root ACL conditional on
  the version in which it counted more than one owner, so two owners
  who remove each other at once cannot both succeed. It writes the
  root ACL first and rewrites the container ACLs only after that write
  succeeded, so that the owner who stays is not taken out of the
  containers by the removal that failed.
- The ACLs of the Project Pod are the record of its individual members
  and their levels, as the ACL of a topic is for individual readers
  (ADR-0003, ADR-0009); group blocks refer to their group documents.
  No separate document lists members and levels for the ACLs to be
  generated from (ADR-0003 rejected such an assignment document).

Shared groups:

- A shared group lives in an organisation Pod or in the Project Pod.
  An organisation Pod is a Pod of its own that holds shared groups and
  no memory. Its owners, several, people only, the last unable to
  leave, create and remove its groups. They stand in the ACL of every
  group document of the organisation Pod and can read and change it;
  since a group document has an ACL of its own, the group's owners,
  who hold `acl:Control` on it, can take them out (WAC has no joint
  decision).
- A group of an organisation Pod has owners of its own, with the same
  meaning for that group: they appoint its owners and add and remove
  its members. They hold `acl:Control` on its group document, which
  lets them grant `acl:Read` on it. A group of the Project Pod is
  managed by the Project Pod's owners. The members of a shared group
  hold no level in the group; what they may do in a Project Pod is the
  level the Project Pod gives the group.
- A group of an organisation Pod is a member of a Project Pod only
  once its owners granted the owners of that Project Pod `acl:Read` on
  its group document, so that their owner tool can write its members
  out. A group document is readable by the group's owners, by the
  owners of the Pod it lies in, and by the people they granted it to,
  and by nobody else.
- A new WebID in a shared group's document, for a new member or a new
  agent of a member, counts as an addition.
- Members of a shared group are written out as `acl:agent` lines into
  the ACLs of the Project Pod, with a reference to its group document,
  as ADR-0003 does for personal groups: one block per group for a
  reader; for a contributor, group or person, a block with `acl:Read`
  inherited by the items and a block with `acl:Append` on the
  container only, since one block grants all its modes to all its
  targets (Rights in the Project Pod).
- An addition to a group of an organisation Pod gives access in a
  Project Pod only once an owner of that Project Pod says yes in the
  owner tool (ADR-0042). Until then the owner tool shows it as an
  addition not in effect.
- A removal from a group of an organisation Pod is carried over by the
  owner tool of any owner of each Project Pod that has the group as a
  member, on its next run, without asking (ADR-0009).
- An ACL of a Project Pod refers only to group documents of the
  Project Pod or of an organisation Pod. A personal Pod stays under
  ADR-0003, except where ADR-0080 lets it share with a group of an
  organisation Pod.

### Consequences

- Good: a project can have a whole organisation, single teams and
  single people as members, and several people manage it.
- Good: a team is kept once, in its organisation Pod, and reused by
  every Project Pod it works in; a project without an organisation
  still has groups, in the Project Pod.
- Bad: the English and the German term differ: "Verwaltungsrecht"
  fits owners only, since readers and contributors manage nothing, and
  "membership level" is not its translation.
- Good: with owners only, WAC expresses every level: no read or write
  right rests on a rule of our code, and it works on every WAC server;
  only the last owner rule does (Limits).
- Good: fewer people hold `acl:Control` than under ADR-0001: owners,
  not every member.
- Good: an organisation's owners cannot give anyone access to a
  Project Pod; the Project Pod's owners say yes to every addition.
- Bad: with owners only there is no restricted manager: whoever may
  add a member can also remove the other owners or delete every item
  and container. Acceptable for a small team whose managers trust
  each other.
- Bad: a person removed from a group of an organisation Pod keeps
  reading every Project Pod that has the group until an owner of that
  Project Pod runs the owner tool. The critical direction lags behind,
  Project Pod by Project Pod, and a run can stop half-way (ADR-0009
  completes it on the next run).
- Bad: a shared group's membership stands in two places, its group
  document and the blocks of the ACLs of every Project Pod that has it
  (ADR-0003). The comparison on every run keeps them in line.
- Bad: everyone a group document is granted to sees the group's
  members; the more Project Pods use a group, the more people know who
  is in it.
- Bad: an organisation Pod is one more Pod, with an identity, a host
  and owners of its own; shared groups stand in two kinds of place.

### Limits

- WAC has no joint decision (ADR-0001). Several owners can each act
  alone; no change waits for a second owner. Any owner can remove
  every other owner from the ACLs. On Community Solid Server the
  account that created the Pod keeps a list of owners on the server,
  by default the WebID made with the Pod, and can change it; every
  listed owner always gets `acl:Control` back (ADR-0081).
- The rule that the last owner cannot leave is enforced by the owner
  tool, not by the Solid server.
- The owners of an organisation Pod decide which people stand in a
  group, and so, after the Project Pod's yes to each addition, who
  reads the Project Pod. A Project Pod trusts the organisation Pod of
  every group it has as a member.
- An owner of a Project Pod who cannot read a group's document, being
  appointed after the grant or because the organisation withdrew it,
  cannot carry a removal over; the group's block stays as it was until
  an owner who can read it runs the owner tool (Open points).
- The ACLs are the only record of individual members and levels, and
  an owner stands in the root ACL and in every memory container's ACL.
  Until the open point on a stopped change is settled, a removal of an
  owner, an individual member or a group, or a lowered level, that
  stops half-way is not reliably completed or shown by the next run,
  short of ADR-0009 ("completed or shown, never silent"): the removed
  person or group keeps the rights they held (an owner `acl:Control`)
  on the containers not yet rewritten. For the same reason a container
  ACL deleted with another client, or lost between a delete and a
  create, cannot be rebuilt in full from a record: the individual
  members and the owners are not held anywhere else; meanwhile the
  container falls back to the nearest ancestor ACL with `acl:default`
  (Open points).
- A read grant on a group document outlives its reason: when a person
  stops being an owner of the Project Pod or the Project Pod drops the
  group, they keep reading who is in the group until the group's
  owners withdraw the grant by hand (Open points).
- The levels and the read grants are self-asserted where nothing else
  checks them: the Solid server enforces the ACL as written, whoever
  wrote it.

### Later steps

An admin level, recommended in a form the Solid server enforces: a
manager who adds and removes members but cannot remove an owner (Q2,
Option 1). Condition and recommendation:

- Recommended: Option C. Admins hold `acl:Write` on the group
  documents they manage and no `acl:Control`; the ACLs refer to the
  groups with `acl:agentGroup`; owners keep `acl:Control`. An admin can
  then change members and nothing else, from any client, and a removal
  is one write, in effect at once in every Project Pod. The condition
  is ADR-0003's for personal groups: the Solid server reads a group
  document from its own storage, whatever its ACL says, and passes
  ADR-0003's test. For a group of an organisation Pod on the same
  server the server reads a document of another Pod from its own
  storage, and only when the WebIDs that hold `acl:Control` on the
  referring ACL may read that document under its ACL; otherwise
  anyone with a Pod on the server could point `acl:agentGroup` at a
  private group and learn its members from the answers. Across two
  servers it would need credentials of its own, which no server we
  know has, so such groups stay written out. The
  same server behaviour lets personal groups switch (ADR-0003, Later
  steps). The addition rule (Q7) then needs a form of its own, since a
  group the server reads gives access as soon as it changes. Adding or
  removing a whole group, or an individual person, still changes an
  ACL, so it stays with owners unless each level keeps a group
  document of its own for individual members.
- Not recommended: Option B, a project agent that alone holds
  `acl:Control` (the group agent of #23, Q9). It needs a shared server
  that is always running whenever members change, and whoever runs it
  holds its credentials and is a hidden super owner. Condition: a host
  the team trusts more than any single owner.
- Not recommended: Option E, ACP. Community Solid Server 7.3.0 reads
  policies and matchers only from the access control resource itself,
  and whoever may write that resource controls all of it; ACP has no
  group concept either (ADR-0003, Option 3). It offers no right
  narrower than `acl:Control` on this server.
- Interim, if an admin level is needed before Option C's condition
  holds: Option A with admins holding `acl:Control` only where they
  manage members (Q4, Option 1), the limit named as a rule of the
  owner tool.
- Option D (the server's own record of Pod owners) can back the owner
  level on Community Solid Server under any of these; it is not WAC,
  and only the account that created the Pod changes that record.

A group agent (Q9): a later step, when a shared server that is always
running is available to the team (#23).

### Open points

- Whether the owner tool asks the owners of a group to withdraw a read
  grant on its group document that is no longer needed, from a former
  owner of a Project Pod or a personal Pod that stopped sharing with
  the group (#289, point 10).
- Whether the members of a Project Pod or of a shared group may read
  its member list, or only its owners (#289, point 6).
- What a no to an addition through an organisation's group means: an
  owner of the Project Pod cannot take the person out of that group,
  as ADR-0042 does for a personal group, so the owner tool would ask
  again on every run; whether it records the no, and where (#289,
  point 7).
- What the owner tool does when it cannot read a group document it
  wrote out: report it on every run, offer to remove the group's
  block, or ask the group's owners for a grant (#289, point 8).
- Whether ADR-0042's question applies when one owner's tool completes
  an addition another owner began (#289, point 9).
- How a lost container ACL of a Project Pod gets its individual members
  and owners back: from the root ACL's members and levels, or from a
  record of its own (#289, point 3).
- Whether owners hold `acl:Write` permanently or only for a delete for
  good (#289, point 4).
- Where a Project Pod keeps a stopped change of a member or a group,
  next to its ACLs; for a personal Pod the sharing record does it
  (ADR-0054; groups: ADR-0078, accepted in PR #280) (#289, point 5).

### Not verified

- Option D rests on the source of Community Solid Server 7.3.0
  (`OwnerPermissionReader`): it gives `acl:Control` on every ACL of a
  Pod to the WebIDs its account store records as the Pod's owners;
  only the account that created the Pod adds or removes owners, and
  the last owner cannot be removed. Option E rests on the same source
  (`AcpUtil`): policies and matchers are read from the access control
  resource only. Neither tested with a spike; not known for the hosted
  server, whose version is not visible (#70).
- Under Option A with Q4, Option 1: that Community Solid Server lets
  an admin with `acl:Control` on a memory container and none on the
  root remove the owners from that container's ACL, and that an owner
  without `acl:Control` there is refused (#70).

## Pros and cons of the options

### Q1, term: "membership level" (chosen in English)

- Good: says what it is, a level of a member, for every level; no
  clash with "role" or "group".
- Bad: long; "level" alone could be confused with a sensitivity level.

### Q1, term: "access level"

- Good: short and familiar.
- Bad: suggests a WAC mode; an owner's level is more than access.

### Q1, term: "management right" (German "Verwaltungsrecht", chosen in German)

- Good: names what an owner holds.
- Bad: fits owners (and admins) only; a reader or a contributor
  manages nothing.

### Q1, term: "permission level"

- Good: familiar from file sharing and chat tools.
- Bad: suggests that the level is a WAC permission, which for an admin
  under Options A, B and D it is not.

### Q1, term: "standing"

- Good: short; free in this repository.
- Bad: unusual in English for this meaning; translates badly.

### Q2, Option 1: four levels, management by people only

- The admin: several or none; adds and removes contributors and
  readers, adds shared groups as members or removes them, creates and
  removes the Project Pod's own shared groups and manages their
  members; appoints and removes no owner and no admin. The owner does
  this as well.
- Good: meets the requirement of a manager who cannot remove owners;
  management stays with named people, so a change of a group's members
  never changes who manages.
- Bad: four levels to explain and to show; WAC cannot express the
  admin level (Q3).

### Q2, Option 2: groups can be admins

- Good: "the team leads manage the project" in one entry.
- Bad: who manages then changes with a group's members, possibly a
  group the admins themselves change; a loop of delegation that is
  hard to show and to check.

### Q2, Option 3: owners only (chosen)

- Good: WAC expresses it: every manager holds `acl:Control`, and Q3
  does not arise; works on every server.
- Bad: no restricted manager; every manager can remove every other
  one or delete every item and container; it rests on trust between
  the managers.

### Q3, Option A: admins hold `acl:Control`, the limit is in the owner tool

- Good: works on every WAC server today; nothing new to run or to
  host; the owner tool already checks and corrects ACLs on every run
  (ADR-0009).
- Bad: against the principle that access is enforced by the Solid
  server, not by our code. An admin who uses another Solid client can
  remove an owner, appoint an admin or lock the owners out of a
  container, as far as Q4 lets them hold `acl:Control`. The owner tool
  of an owner who lost `acl:Control` notices it (it can no longer read
  the ACL) and can report it; it cannot undo it.
- Bad: who is owner and who is admin stands in the ACL of the root,
  which the admins can also change if they hold `acl:Control` on it
  (Q4, Option 2).

### Q3, Option B: a project agent holds `acl:Control` alone

- Good: the levels are checked in one place, by one identity; the
  Solid server enforces that nobody else changes an ACL.
- Good: gives the group agent of #23 a first job.
- Bad: someone runs the agent and holds its credentials, and that
  person can do everything the agent can: a hidden super owner. Hosted
  elsewhere, the host is.
- Bad: a component that has to run whenever a member is added or
  removed, on a shared server; ADR-0003 rejected "a service in front
  of the Pod that checks groups" for this reason.
- Bad: owners and admins need a way to ask it (an inbox, ADR-0018) and
  a way for it to tell who asked; much to build after the prototype.

### Q3, Option C: membership in group documents, admins write them

- Good: the Solid server enforces the levels: an admin can change
  members and nothing else; an owner keeps `acl:Control`. A change of
  membership is one write, in effect at once (ADR-0003, Option 1).
- Good: the same server behaviour lets personal groups switch to
  `acl:agentGroup` (ADR-0003, Later steps); one extension serves both.
- Bad: Community Solid Server 7.3.0 fetches a group document without
  credentials, so it has to be public, which publishes the members,
  or the server has to be extended to read it from its own storage.
  An extension is code of ours inside the Solid server: it runs only
  on a server we run, not on the hosted server of ADR-0021 unless its
  operators install it.
- Bad: the server reads the group document on every check (ADR-0003).
- Bad: a group in an organisation Pod on another server cannot be read
  this way at all.
- Bad: an admin without `acl:Control` cannot add or remove a whole
  group or an individual person, since that changes an ACL and WAC has
  no nested groups; only members of existing groups.

### Q3, Option D: owners are the Pod's owners on the server

- Good: on Community Solid Server the owner level holds against
  admins: whatever an admin writes into an ACL, the server lets an
  owner read and rewrite it, and refuses to remove the last owner.
  Nothing to build in the server.
- Bad: not WAC; a feature of one server, reached through its account
  interface, not through the Solid protocol.
- Bad: only the account that created the Pod adds or removes owners.
  "Owners appoint owners" then holds for one person, the creator, or
  for an account whose password several owners share (rejected for a
  group WebID in ADR-0003, and in ADR-0081).
- Bad: admins still hold `acl:Control`; between owners and admins
  everything of Option A applies, except that an owner can always
  repair it.

### Q3, Option E: ACP

- Good: some servers default to ACP; policies can be reused across
  resources in the specification.
- Bad: on Community Solid Server 7.3.0 policies and matchers are read
  from the access control resource only, and writing that resource is
  all or nothing: no narrower management right than `acl:Control`.
- Bad: no group concept; another vocabulary for no gain (ADR-0003,
  Option 3); the development server defaults to WAC.

Where the members and levels of a Project Pod are recorded was
weighed in two forms: in its ACLs, with group blocks referring to group
documents (taken, as ADR-0003 does for a topic); or in a document of
members and levels that the ACLs are generated from (a third place
that can differ, rejected by ADR-0003 for an assignment document and
against ADR-0009's "no second description of access that an ACL is
generated from").

### Q4, Option 1: admins hold `acl:Control` only where they manage

- Good: an admin cannot change who is owner or admin in the root ACL,
  from any client: the Solid server refuses it.
- Bad: on a memory container where the admin holds `acl:Control`, the
  admin can still give a third person `acl:Control` there.
- Bad: an admin can still lock an owner out of a memory container.
- Bad: two sets of ACLs to keep apart, those with admins and those
  without.

### Q4, Option 2: admins hold `acl:Control` where owners do

- Good: one kind of manager for WAC; simpler to build.
- Bad: an admin with another client can remove owners, appoint
  admins and owners, and change the ACL of the root.

### Q5, Option 1: shared groups in the Project Pod

- Good: an ACL refers only to group documents of its own Pod, as
  ADR-0003 requires; the owners of the Project Pod manage its groups;
  nothing across Pods.
- Bad: a team that works on three projects is kept three times, and a
  change has to be made in each.

### Q5, Option 2: an organisation Pod (chosen)

- Good: "Team Backend" is kept once and reused; matches "a project
  can concern a whole organisation" and groups that are reusable
  beyond one project.
- Bad: an ACL of the Project Pod then depends on a document in another
  Pod: whoever manages the organisation Pod decides who reads the
  project's memory (ADR-0003 rejected this for personal Pods). Written
  out, a removal in the organisation Pod is in effect in a Project Pod
  only when that Project Pod's owner tool runs; by reference, the
  server has to read a document of another Pod, which Community Solid
  Server does only without credentials.
- Bad: one more Pod, with an identity, a host and owners of its own.

### Q5, Option 3: in the Project Pod now, an organisation Pod later

- Good: as Option 1 now, and the organisation Pod stays open, with the
  condition under which it is taken.
- Bad: as Option 1 until then; groups are not reusable now.

### Q6, Option 1: groups in the Project Pod as well (chosen)

- Good: a project without an organisation, for example among friends,
  needs no organisation Pod to have groups.
- Bad: shared groups stand in two kinds of place, and the owner tool
  handles both.

### Q6, Option 2: groups only in an organisation Pod

- Good: one kind of place for every shared group.
- Bad: a project that wants groups needs an organisation Pod first;
  otherwise it has individual people only.

### Q7, Option 1: an addition needs the Project Pod's yes (chosen)

- Good: as ADR-0042 for a personal Pod: what gives access is decided
  by someone who manages the Pod it gives access to.
- Bad: a new team member waits until an owner of each Project Pod
  says yes.

### Q7, Option 2: the Project Pod follows the group

- Good: nothing to confirm; the team in the project is the team in the
  organisation.
- Bad: the owners of the organisation Pod decide alone who reads the
  project's memory.

### Q8, Option 1: the Project Pod's next run removes (chosen)

- Good: the organisation's owners need no rights in any Project Pod.
- Bad: the removed person reads on until an owner of each Project Pod
  runs the owner tool; the critical direction lags.

### Q8, Option 2: the organisation's owner removes everywhere at once

- Good: a removal is in effect at once in every Project Pod that the
  owner tool reaches.
- Bad: the organisation's owners need `acl:Control` on every Project
  Pod that has their group, and with it the power to change everything
  there.
- Bad: the organisation Pod has to know every Project Pod that has its
  group.

### Q9, Option 1: no group agent now (chosen)

- Good: nothing has to run on a shared server; no identity whose
  credentials someone else holds.
- Bad: the collaborative agent of the project proposal stays an
  outlook.

### Q9, Option 2: a group agent now

- Good: covers the proposal's collaborative agent; could check levels
  (Q3, Option B).
- Bad: has to run on a shared, always running server, which the team
  does not have; its host holds its credentials.

## Amended rules

This ADR amends ADR-0001, ADR-0003, ADR-0006, ADR-0009 and
ADR-0042. It replaces these rules:

- ADR-0009: "When the ACL of a topic is missing, the owner tool writes
  it in full from the group documents and the readers of the topic".
  Now, for a container of a Project Pod: a group of an organisation
  Pod gets no block until an owner of the Project Pod says yes again
  (Members).

- ADR-0001: "The team gets `acl:Read` on the memory containers of the
  Project Pod, inherited by the items (`acl:default`), and
  `acl:Append` on each container itself only (`acl:accessTo`, not
  inherited), never `acl:Write`." Now: contributors get these rights,
  readers `acl:Read` only (Rights in the Project Pod).
- ADR-0001: "`acl:Control` on the Project Pod is held by all members,
  so that no single member owns the team's memory." Now: owners hold
  it (Rights in the Project Pod).
- ADR-0003: "An ACL refers only to group documents in the owner's own
  Pod." and, in its Later steps, "ACLs refer only to group documents
  in the owner's own Pod." Now: this holds for a personal Pod; an ACL
  of a Project Pod refers only to group documents of the Project Pod
  or of an organisation Pod (Shared groups).
- ADR-0003, of the group document: "It is readable by the owner and by
  nobody else." Now: this holds for a personal group; a shared group's
  document is readable by its owners, the owners of the Pod it lies in and
  the people they granted it to (Shared groups).
- ADR-0001: "There is one such Pod per team, not one service for all
  teams." Now: there is one such Pod per project, hosted where its
  owners choose, not one service for all teams.
- ADR-0006: "For every person the owner chooses, with nothing
  preselected, between two ways of sharing". Now, for a member of a
  shared group in a Project Pod: the group's owners made that choice
  when they added the member, and the Project Pod enters the WebIDs
  the group document lists.
- ADR-0042: "On no it is taken back: the owner tool removes the
  addition from the group document, so that the desired state and the
  ACLs agree again." Now, for a group of an organisation Pod: an owner
  of the Project Pod cannot change the group document; what a no means
  is an open point.

## Links

- Amends ADR-0001 (the team's rights, who holds `acl:Control` in the
  Project Pod, one Pod per team), ADR-0003 (which group documents an
  ACL refers to, and who reads a group document), ADR-0006 (who chooses
  the agents of a shared group's member), ADR-0009 (rebuilding a
  missing ACL) and ADR-0042 (taking a no back)
- ADR-0080 (a personal Pod shares with a shared group), ADR-0081
  (lifecycle and write rules of the Project Pod)
- ADR-0005 (no agent holds `acl:Control`; roles), ADR-0006 (who is
  entered for a person), ADR-0009 (the owner tool writes access, the
  desired state, every run compares), ADR-0018 (inbox), ADR-0021
  (Solid server), ADR-0042 (a change that gives access is asked again)
- Issues #36 (lifecycle of the Project Pod), #23 (group agent), #70
  (hosted server version)
- Community Solid Server 7.3.0: `OwnerPermissionReader`, the pod owner
  interface of its account API, `AcpReader` and `AcpUtil`
- WAC: https://solidproject.org/TR/wac
- ACP: https://solidproject.org/TR/acp
- Solid Protocol, storage owner:
  https://solidproject.org/TR/2022/protocol-20221231#server-storage-track-owner
