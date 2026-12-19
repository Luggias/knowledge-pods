---
summary: A Project Pod has members of its own, shared groups and individual people, each with a membership level (owner, admin, contributor, reader); owners and admins are people, several of each; shared groups live in organisation Pods and in the Project Pod; admins hold acl:Control only where they manage members, and what they may not do there is a rule of the owner tool; a personal Pod shares only with its own groups; amends ADR-0001 and ADR-0003.
read_when:
  - Designing the Project Pod, its members or who manages it (stage 2 of ADR-0001).
  - Designing shared groups, an organisation Pod, or a group that more than one person manages.
  - Changing who holds acl:Control in a Pod that is not one person's own.
---

# 0078. Members and membership levels of a Project Pod

- Status: proposed
- Date: 2026-12-19
- Deciders: the maintainer who accepts it (`AGENTS.md` section 3)
- Issue: #36 (question 3), related #10, #23

## Context and problem statement

ADR-0001 gives the Project Pod, after the prototype, "the team" as its
readers and writers: the team gets `acl:Read` and `acl:Append`, and
`acl:Control` is held by all members. Three requirements of the
maintainers (2026-12-19) do not fit that picture:

- A Project Pod does not belong to exactly one group. A project can
  concern a whole organisation or single teams, so a Project Pod has
  members of its own, made of groups and of individual people.
  Individual people are always possible next to groups.
- There are levels of management: who manages a Project Pod, who is an
  admin, who is an owner. A Project Pod and a shared group can each
  have several owners and several admins.
- Admins may add and remove members, of the Project Pod and of a
  shared group.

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

1. "membership level" (level for short)
2. "permission level"
3. "standing"

Q2. Which levels exist and who can hold them:

1. Four levels: owner, admin, contributor, reader; owner and admin
   only for individual people, contributor and reader for people and
   groups alike
2. As 1, but a group can also be an admin
3. Three levels: owner, contributor, reader; no admin distinct from an
   owner

Q3. How the admin level is enforced, given the four modes of WAC:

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

1. Not before an owner or admin of the Project Pod says yes
2. Yes, the Project Pod follows the group in both directions

Q8. Who carries a removal from a group of an organisation Pod into the
Project Pods that have that group as a member:

1. The owner tool of an owner or admin of each Project Pod, on its
   next run
2. The owner tool of the organisation's admin, at once, in every
   Project Pod that has the group

Q9. Whether a personal Pod may share a topic with a shared group
(ADR-0003 allows only group documents in the owner's own Pod):

1. No; an owner who wants the same people makes a personal group with
   them
2. Yes, written out: the owner tool copies the shared group's members
   into the owner's ACLs and follows its changes on every run
3. Yes, by reference: the owner's ACL refers to the shared group with
   `acl:agentGroup`

## Decision outcome

Chosen: "membership level" (Q1, Option 1); four levels with
management by people only (Q2, Option 1); admins hold `acl:Control`
and their limit is a rule of the owner tool (Q3, Option A), with
`acl:agentGroup` as a later step (Q3, Option C); admins hold it only
where they manage members (Q4, Option 1); shared groups in
organisation Pods now (Q5, Option 2) and in the Project Pod as well
(Q6, Option 1); an addition needs a yes of the Project Pod (Q7, Option
1); a removal is carried over by the Project Pod's next run (Q8,
Option 1); a personal Pod shares only with its own groups (Q9, Option
1). The maintainers chose each option on 2026-12-19, the
recommendation in each case except Q5, where they chose the
organisation Pod now over the Project Pod with an organisation Pod
later.

Members and levels:

- A Project Pod has members. A member is a shared group or an
  individual person; individual people are always possible next to
  groups.
- Every member has one membership level:
  - Owner: appoints and removes owners and admins, and does everything
    an admin does. A Project Pod has one or more owners. The person
    who creates a Project Pod is its first owner. The last owner can
    neither leave nor be removed.
  - Admin: adds and removes contributors and readers, and adds shared
    groups to the Project Pod as members or removes them; creates and
    removes the Project Pod's own shared groups and manages their
    members. A Project Pod has none, one or several admins.
  - Contributor: reads the memory of the Project Pod and adds items to
    it.
  - Reader: reads the memory of the Project Pod.
- Owner and admin are held by individual people only. A shared group
  is a contributor or a reader; it is never an owner or an admin.
- A person who is a member individually and through a group, or
  through two groups, holds the highest of these levels.
- A shared group of an organisation Pod has owners and admins of its
  own, with the same meaning for that group: owners appoint owners and
  admins of the group, admins add and remove its members. A shared
  group of the Project Pod is managed by the Project Pod's owners and
  admins. The members of a shared group hold no level in the group;
  what they may do in a Project Pod is the level the Project Pod gives
  the group.

Rights in the Project Pod:

- Contributors get what ADR-0001 gave the team: `acl:Read` on the
  memory containers, inherited by the items (`acl:default`), and
  `acl:Append` on each container itself only (`acl:accessTo`, not
  inherited), never `acl:Write`. Readers get `acl:Read` only.
- Owners hold `acl:Control` on the Project Pod: its root, every memory
  container, the document of members and levels, and its own shared
  groups.
- Admins hold `acl:Control` only where they manage members: on the
  memory containers and on the group documents of the Project Pod's
  own shared groups. They hold none on the root of the Project Pod and
  none on the document of members and levels. What an admin may not do
  where they hold `acl:Control`, remove an owner's entry or enter a
  manager, is a rule of the owner tool.
- Owners and admins manage through the owner tool, signed in as
  themselves (ADR-0009). Only a person's own WebID is entered where a
  level manages, never an agent (ADR-0005). Contributors and readers
  are entered as ADR-0006 says: the person's WebID and the agent of
  every role or of one role.
- The document of members and levels lists every member and their
  level. It is the desired state, as a group document is for a
  personal group (ADR-0009): the owner tool of an owner or admin
  brings the ACLs of the Project Pod in line with it on every run.

Shared groups:

- A shared group lives in an organisation Pod or in the Project Pod.
  An organisation Pod is a Pod of its own that holds shared groups and
  is managed by owners and admins with the meanings above; it holds no
  memory.
- A group of an organisation Pod is a member of a Project Pod only
  once its owners or admins granted the owners and admins of that
  Project Pod `acl:Read` on its group document, so that their owner
  tool can write its members out.
- Members of a shared group are written out as `acl:agent` lines into
  the ACLs of the Project Pod, one block per group with a reference to
  its group document, as ADR-0003 does for personal groups.
- An addition to a group of an organisation Pod gives access in a
  Project Pod only once an owner or admin of that Project Pod says yes
  in the owner tool (ADR-0042). Until then the owner tool shows it as
  an addition not in effect.
- A removal from a group of an organisation Pod is carried over by the
  owner tool of any owner or admin of each Project Pod that has the
  group as a member, on its next run, without asking (ADR-0009).
- An ACL of a Project Pod refers only to group documents of the
  Project Pod itself or of an organisation Pod.

Personal Pods:

- A personal Pod shares only with the owner's personal groups and with
  individual people (ADR-0003). An owner who wants the people of a
  shared group makes a personal group with them; it does not follow
  the shared group.

### Consequences

- Good: a project can have a whole organisation, single teams and
  single people as members, and several people manage it.
- Good: a team is kept once, in its organisation Pod, and reused by
  every Project Pod it works in.
- Good: works on every WAC server today, with nothing new to run or to
  host; the owner tool already compares and corrects ACLs on every run
  (ADR-0009).
- Good: fewer people hold `acl:Control` than under ADR-0001, and no
  admin holds it where the levels stand: an admin cannot make anyone
  an owner or admin, nor remove one, from any client.
- Good: an organisation's admin cannot give anyone access to a Project
  Pod; the Project Pod's managers say yes to every addition.
- Good: a personal Pod keeps ADR-0003 unchanged; nobody else's change
  of a group widens who reads personal memory.
- Bad: the admin's limit inside the memory containers is enforced by
  our code, not by the Solid server, against the principle in
  `docs/architecture/overview.md`. An admin who uses another Solid
  client can remove an owner from a memory container's ACL. The owner
  tool of that owner notices that it can no longer read that ACL and
  reports it; it cannot undo it.
- Bad: a person removed from a group of an organisation Pod keeps
  reading every Project Pod that has the group until an owner or admin
  of that Project Pod runs the owner tool. The critical direction lags
  behind, Project Pod by Project Pod.
- Bad: membership stands in three places: the group document, the
  document of members and levels, and the blocks of the ACLs. The
  comparison on every run keeps them in line.
- Bad: an organisation Pod is one more Pod, with an identity, a host
  and managers of its own; shared groups stand in two kinds of place.
- Bad: an owner who wants to share personal memory with a team keeps
  a personal copy of the team by hand.

### Limits

- WAC has no joint decision (ADR-0001). Several owners can each act
  alone; no change waits for a second owner.
- An owner can remove every other owner, as under ADR-0001 every
  member could. The rule that the last owner cannot leave is enforced
  by the owner tool, not by the Solid server.
- An admin can lock an owner out of a memory container (see Bad
  above). The owner keeps `acl:Control` on the root and on the
  document of members and levels, so the admin can be removed as an
  admin there; the ACL of that container stays as the admin left it
  until someone who still holds `acl:Control` on it corrects it.
- The managers of an organisation Pod decide which people stand in a
  group, and so, after the Project Pod's yes to each addition, who
  reads the Project Pod. A Project Pod trusts the organisation Pod of
  every group it has as a member.

### Later steps

- `acl:agentGroup` for shared groups (Q3, Option C): admins then hold
  `acl:Write` on the group documents they manage and no `acl:Control`;
  a removal is one write, in effect at once in every Project Pod. The
  condition is the one of ADR-0003 for personal groups: the Solid
  server reads a group document from its own storage, whatever its
  ACL says, and passes ADR-0003's test. For a group of an organisation
  Pod the server also has to read a document of another Pod; across
  two servers that needs credentials of the server, which no server
  we know has. Until then such groups stay written out. The addition
  rule (Q7) then needs its own form, since a group the server reads
  gives access as soon as it changes; it is decided when the step is
  taken.

### Open points

- Question 1 of #36 (who creates the Project Pod and the organisation
  Pod, and on which server), question 2 (who holds the credentials of
  their WebIDs) and question 4 (what happens to a member's items after
  they leave) stay open (#36).
- Who may replace whose item, and whether admins can set write rules,
  stays with #10.
- Whether members may read the member list of the Project Pod and of
  a shared group, or only its owners and admins (#36).
- Whether the group agent of #23 takes on a part of managing the
  Project Pod (#23).

### Not verified

- That Community Solid Server lets an admin with `acl:Control` on a
  memory container and none on the root remove the owners from that
  container's ACL, and that an owner without `acl:Control` there is
  refused (#36).
- Option D rests on the source of Community Solid Server 7.3.0
  (`OwnerPermissionReader`): it gives `acl:Control` on every ACL of a
  Pod to the WebIDs its account store records as the Pod's owners;
  only the account that created the Pod adds or removes owners, and
  the last owner cannot be removed. Not tested with a spike; not
  known for the hosted server, whose version is not visible (#70).

## Pros and cons of the options

### Q1, term: "membership level" (chosen)

- Good: says what it is, a level of a member; reads well in German
  ("Mitgliedsstufe"); no clash with "role" or "group".
- Bad: long; "level" alone could be confused with a sensitivity level.

### Q1, term: "permission level"

- Good: familiar from file sharing and chat tools.
- Bad: suggests that the level is a WAC permission, which for an admin
  under Options A, B and D it is not.

### Q1, term: "standing"

- Good: short; free in this repository.
- Bad: unusual in English for this meaning; translates badly.

### Q2, Option 1: four levels, management by people only (chosen)

- Good: meets the requirements; management stays with named people,
  so a change of a group's members never changes who manages.
- Bad: four levels to explain and to show; the admin level is the
  hard part of Q3.

### Q2, Option 2: groups can be admins

- Good: "the team leads manage the project" in one entry.
- Bad: who manages then changes with a group's members, possibly a
  group the admins themselves change; a loop of delegation that is
  hard to show and to check.

### Q2, Option 3: no admin level

- Good: WAC expresses it: every manager holds `acl:Control`, and Q3
  disappears.
- Bad: does not meet the requirement of a separate admin level; every
  manager can remove every other one.

### Q3, Option A: admins hold `acl:Control`, the limit is in the owner tool (chosen)

- Good: works on every WAC server today; nothing new to run or to
  host; the owner tool already checks and corrects ACLs on every run
  (ADR-0009).
- Good: smaller than ADR-0001: only managers hold `acl:Control`, not
  every member.
- Bad: against the principle that access is enforced by the Solid
  server, not by our code. An admin who uses another Solid client can
  remove an owner, appoint an admin or lock the owners out of a
  container, as far as Q4 lets them hold `acl:Control`. The owner tool
  of an owner who lost `acl:Control` notices it (it can no longer read
  the ACL) and can report it; it cannot undo it.
- Bad: who is owner and who is admin stands in a document the admins
  can also change, if they hold `acl:Control` on it (Q4, Option 2).

### Q3, Option B: a project agent holds `acl:Control` alone

- Good: the levels are checked in one place, by one identity; the
  Solid server enforces that nobody else changes an ACL.
- Good: gives the group agent of #23 a first job.
- Bad: someone runs the agent and holds its credentials, and that
  person can do everything the agent can: a hidden super owner. Hosted
  elsewhere, the host is.
- Bad: a component that has to run whenever a member is added or
  removed; ADR-0003 rejected "a service in front of the Pod that
  checks groups" for this reason.
- Bad: owners and admins need a way to ask it (an inbox, ADR-0018) and
  a way for it to tell who asked; much to build after the prototype.

### Q3, Option C: membership in group documents, admins write them (later step)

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
  group WebID in ADR-0003).
- Bad: admins still hold `acl:Control`; between owners and admins
  everything of Option A applies, except that an owner can always
  repair it.

### Q4, Option 1: admins hold `acl:Control` only where they manage (chosen)

- Good: an admin cannot change who is owner or admin, from any client:
  the Solid server refuses it.
- Bad: an admin can still lock an owner out of a memory container.
- Bad: two sets of ACLs to keep apart, those with admins and those
  without.

### Q4, Option 2: admins hold `acl:Control` where owners do

- Good: one kind of manager for WAC; simpler to build.
- Bad: an admin with another client can remove owners, appoint
  admins and owners, and change the document of members and levels.

### Q5, Option 1: shared groups in the Project Pod

- Good: an ACL refers only to group documents of its own Pod, as
  ADR-0003 requires; the managers of the Project Pod manage its
  groups; nothing across Pods.
- Bad: a team that works on three projects is kept three times, and a
  change has to be made in each.

### Q5, Option 2: an organisation Pod (chosen)

- Good: "Team Backend" is kept once and reused; matches "a project
  can concern a whole organisation".
- Bad: an ACL of the Project Pod then depends on a document in another
  Pod: whoever manages the organisation Pod decides who reads the
  project's memory (ADR-0003 rejected this for personal Pods). Written
  out, a removal in the organisation Pod is in effect in a Project Pod
  only when that Project Pod's owner tool runs; by reference, the
  server has to read a document of another Pod, which Community Solid
  Server does only without credentials.
- Bad: one more Pod, with an identity, a host and managers of its own.

### Q5, Option 3: in the Project Pod now, an organisation Pod later

- Good: as Option 1 now, and the organisation Pod stays open, with the
  condition under which it is taken.
- Bad: as Option 1 until then.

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
- Bad: a new team member waits until a manager of each Project Pod
  says yes.

### Q7, Option 2: the Project Pod follows the group

- Good: nothing to confirm; the team in the project is the team in the
  organisation.
- Bad: the managers of the organisation Pod decide alone who reads the
  project's memory.

### Q8, Option 1: the Project Pod's next run removes (chosen)

- Good: the organisation's admins need no rights in any Project Pod.
- Bad: the removed person reads on until a manager of each Project Pod
  runs the owner tool; the critical direction lags.

### Q8, Option 2: the organisation's admin removes everywhere at once

- Good: a removal is in effect at once in every Project Pod that the
  admin's owner tool reaches.
- Bad: the organisation's admins need `acl:Control` on every Project
  Pod that has their group, and with it the power to change everything
  there.
- Bad: the organisation Pod has to know every Project Pod that has its
  group.

### Q9, Option 1: no shared groups in a personal Pod (chosen)

- Good: ADR-0003 stays as it is: the owner decides every reader of
  their own memory, and nobody else's change of a group widens it.
- Bad: an owner who wants "my project team" keeps a copy by hand, and
  the copy does not follow the team.

### Q9, Option 2: written out, following the shared group

- Good: an owner shares with "the team" as the team is managed.
- Bad: the managers of the shared group decide who reads the owner's
  personal memory; an addition there gives access without the owner's
  current yes (against ADR-0042).
- Bad: a removal from the shared group is in effect in the personal
  Pod only when that owner's tool runs; the critical direction lags.
- Bad: the owner has to be able to read the shared group's members.

### Q9, Option 3: by reference

- Good: a removal is in effect at once.
- Bad: as Option 2 for who decides; in addition the server has to read
  a group document of another Pod, which Community Solid Server does
  only without credentials (ADR-0003, Option 1).

## Amended rules

On acceptance this ADR amends ADR-0001 and ADR-0003. It replaces these
rules:

- ADR-0001: "The team gets `acl:Read` on the memory containers of the
  Project Pod, inherited by the items (`acl:default`), and
  `acl:Append` on each container itself only (`acl:accessTo`, not
  inherited), never `acl:Write`." Now: contributors get these rights,
  readers `acl:Read` only (Rights in the Project Pod).
- ADR-0001: "`acl:Control` on the Project Pod is held by all members,
  so that no single member owns the team's memory." Now: owners hold
  it, admins only where they manage members (Rights in the Project
  Pod).
- ADR-0003: "An ACL refers only to group documents in the owner's own
  Pod." Now: this holds for a personal Pod; an ACL of a Project Pod
  refers to group documents of the Project Pod or of an organisation
  Pod (Shared groups).
- ADR-0003, of the group document: "It is readable by the owner and by
  nobody else." Now: this holds for a personal group; a shared group's
  document is readable by its owners and admins and by the owners and
  admins of the Project Pods it was granted to (Shared groups).

## Links

- Amends ADR-0001 (the team's rights and who holds `acl:Control` in
  the Project Pod) and ADR-0003 (which group documents an ACL refers
  to, and who reads a group document)
- ADR-0005 (no agent holds `acl:Control`; roles), ADR-0006 (who is
  entered for a person), ADR-0009 (the owner tool writes access, the
  desired state, every run compares), ADR-0013 and ADR-0014 (writing
  into the Project Pod), ADR-0016 (replace, never overwrite), ADR-0018
  (inbox), ADR-0021 (Solid server), ADR-0042 (a change that gives
  access is asked again)
- Issues #36 (lifecycle of the Project Pod), #10 (write rules), #23
  (group agent), #70 (hosted server version)
- Community Solid Server 7.3.0, `OwnerPermissionReader` and the pod
  owner interface of its account API
- WAC: https://solidproject.org/TR/wac
- Solid Protocol, storage owner:
  https://solidproject.org/TR/2022/protocol-20221231#server-storage-track-owner
