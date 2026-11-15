---
summary: Access control uses Web Access Control (WAC); readers of a topic are groups or individual WebIDs, both written as acl:agent lines, one authorization block per group; the group document states who is a member and the owner tool brings the ACLs in line with it, signed in as the owner, never as the memory server; acl:agentGroup is kept as the described alternative with a condition for switching; a person is entered with their own WebID and either their default agent (every role) or one role agent, as the owner chooses; a reader learns its grants from a grant directory the owner tool writes per agent, derived from the ACLs and deciding nothing; privacy.md holds policy and can only propose changes to them.
read_when:
  - Writing or generating ACLs, group documents or privacy.md.
  - Mapping roles or contexts to who may read a container.
  - Choosing or configuring the Solid server (WAC vs ACP support).
---

# 0002. WAC with groups written out per topic

- Status: proposed
- Date: 2026-11-13
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #9

## Context and problem statement

Solid offers two access control mechanisms, Web Access Control (WAC) and
Access Control Policy (ACP). Both grant access per WebID. Our sharing
rules are stated per role or social group ("health is shared with
family"), so roles must map to grants. The same person can act in several
roles (Lukas as team member and as family member), and membership changes
must not require touching every ACL.

## Decision drivers

- One place where the owner decides who sees what
- Membership changes without rewriting every ACL
- Enforcement in the Pod (hard guardrail), not only in prompts
- Supported by the local development server (#12, likely Community Solid
  Server)
- Extensible to finer grants later without redesign

## Considered options

1. WAC with `acl:agentGroup` pointing to one group document per group
2. WAC with the group expanded into a list of `acl:agent` WebIDs per ACL
3. ACP with one policy per group, members expanded into `acp:agent`
   matchers

## Decision outcome

Chosen option: "Option 2", because it is the one that was tested and
keeps group membership private. Option 1 was chosen first (2026-11-05):
`acl:agentGroup` is the standard way to grant access to a group and was
suggested by the supervisor. A spike on Community Solid Server 7.1.9
(#9, 2026-11-12) showed that this server reads the group document
without credentials, so `acl:agentGroup` only works when the group
document is publicly readable. That would expose who is in which group.
The WAC specification does not say how a server obtains the group
document, so other servers may behave differently.

Option 1 is not discarded. It stays the described alternative, and the
design is built so that switching to it is a different way of writing
the ACL, not a new architecture:

- The group document is the source of membership in both options.
- The translation from groups to ACLs is one module of the owner tool.
  Nothing else knows how a group appears in an ACL.
- Every group has an authorization block of its own in the ACL (see
  below). Switching replaces the `acl:agent` lines of that block by one
  `acl:agentGroup` line.
- Condition for switching: the Solid server reads a group document that
  is not publicly readable, with an authorization of its own, when the
  document lies in the owner's Pod. The test is check 1 of the spike
  (#9), run against the server in question. It is repeated when the
  Solid server or its version changes (#12), or after we extend the
  server ourselves.

Two servers are involved and are kept apart in this ADR: the Solid
server hosts the Pod and enforces ACLs on every request; the memory
server is our own component (the MCP server of ADR-0005), runs on behalf
of one user and talks to Solid servers over HTTP.

Two kinds of identity are involved on the owner's side (ADR-0007).
The memory server signs in with the user's agent WebIDs, the default
agent and the role agent of the session. They have no `acl:Control`:
the memory server can neither read nor change an ACL or a group
document. The owner tool is the owner interface, or the CLI until that
exists (#25), signed in with the user's own WebID. Only the owner tool
changes access.

Concretely:

- Group documents and ACLs in the owner's Pod are the source of truth
  for access, with separate tasks. The group document states who is a
  member of a group. The ACL of a topic states which groups and which
  individuals read that topic, and it is what the Solid server
  enforces. The Solid server never reads a group document. What is
  derived from both, the grant directory below, never decides access.
- The group blocks of an ACL follow from the group documents, so the
  two can differ, for example after a change that stopped half-way.
  The group document is the desired state: on every run the owner
  tool compares each group block with its group document and brings
  the block in line. A change to a group writes the group document
  first, then every ACL that has a block for the group, and reads
  every one of them back. Only then does the change count as done.
  Until then the owner tool shows it as not in effect yet ("removal
  of Lukas from family not in effect in 2 of 5 topics") and completes
  it on its next run without asking again, because the owner already
  ordered it. A change that gives a topic its first readers passes
  the review of ADR-0003 first, and passes it again when it is
  completed on a later run.
- The group blocks belong to the owner tool. A change made to one by
  hand is overwritten by the next run; individual grants have a block
  of their own and are never touched by that comparison.
- Every write to a group document or an ACL is conditional on the
  version the owner tool read (`If-Match`). If another device of the
  owner changed the document in between, the Solid server refuses,
  and the owner tool reads again and compares again.
- The owner defines groups, their members and the readers of each topic
  in the owner interface, or with CLI commands until that exists (#25).
  These are structured data: a form is safer than free text, where a
  mistyped WebID would be an access error. The owner tool writes the
  result straight into the Pod.
- The owner names people. For every person the owner chooses, with
  nothing preselected, whether to share in every role or in one role.
  The owner tool looks up the person's default agent in the person's
  profile and the role agents in the role view the person showed to
  the owner (ADR-0009), and enters the person's own WebID and, for
  every role, the person's default agent, or, for one role, the agent
  of that role (ADR-0007). The group document records which person
  each agent WebID belongs to.
- `privacy.md` (readable by the owner and the owner's agents, changed
  only by the owner) holds policy: what the owner wants in their own
  words, the topics that require confirmation and the confidence
  threshold (ADR-0003). It is input for the policy check, not an access
  rule. Its format is #30.
- The owner tool can turn `privacy.md` into a proposal for groups,
  members and readers. A proposal changes nothing by itself. Once the
  owner confirmed it, it is applied exactly as if the owner had entered
  it in the owner interface or the CLI; from then on the ACLs hold, and
  `privacy.md` is not compared against them again.
- No change to access that comes from a proposal is applied without the
  owner's confirmation, in no confirmation mode (#37). That holds for a
  change that gives someone access and for one that takes access away.
  The two are presented differently: the button that confirms removing
  access is marked as recommended; the button that confirms giving
  access carries no such mark. The owner is nudged towards the safer
  answer and still decides both.
- When `privacy.md` is changed after a proposal was applied, the owner
  tool derives a new proposal and shows only the differences to the
  current state in the ACLs, grouped by topic. Every change is one line
  that the owner can untick or edit; one action then applies all lines
  that are still ticked. The list has to be shown before that action is
  available, and the CLI has no switch that confirms unseen.
- The owner tool writes one group document per group, e.g.
  `/groups/family.ttl` containing a `vcard:Group` with
  `vcard:hasMember` per WebID (each person and each of their agents),
  and one ACL per topic container. The ACL has one authorization block
  per group that reads the topic. The block carries one `acl:agent`
  line per member, `acl:Read`, `acl:default` so that contained memory
  items inherit the grant, and a reference to the group document it
  was written from. The reference is how the owner tool knows which
  lines belong to which group; the property used for it belongs to
  the specification. It tells readers nothing, because an ACL can
  only be read with `acl:Control`.
- A topic can also be granted to a single person. The ACL then has a
  further block for individual grants, with `acl:agent` lines for the
  WebID of that person and of the agent chosen as above. A WebID can
  stand in several blocks; it loses access only when it is in none.
  Topics are the unit of sharing; groups and individuals are both
  just readers of a topic.
- On every run the owner tool also compares the agents entered as
  readers with the profile and the role view of the person they
  belong to. An agent that no longer exists or was replaced is
  reported, and the owner confirms removing or replacing the entry. A
  new role agent changes nothing: a grant in every role names the
  default agent. A message through the contact agent (ADR-0008) is
  the later extension.
- A reader learns what is shared with it from a grant directory. For
  every agent WebID entered as a reader the owner tool writes one
  document in the owner's Pod that lists the containers granted to
  that agent. Only that agent and the person it belongs to can read
  it. Its address follows from the agent's WebID, so a
  reader that knows the owner's Pod finds it without being told; the
  exact scheme belongs to the specification. A reader needs neither
  the ACLs nor `privacy.md`: `privacy.md` is the owner's alone, and an
  ACL can only be read with `acl:Control`, the right that also allows
  changing it.
- The grant directory is derived from the group documents and ACLs and
  decides nothing. The Solid server checks the ACL on every request. A
  container listed by mistake is refused; a container missing from the
  directory is not found by the reader. The owner tool rewrites the
  directories concerned with every change to groups or readers. On
  every run it also works out from the ACLs what each directory has
  to list, compares and rewrites what differs (decided 2026-11-15),
  in the same pass in which it compares the group blocks with the
  group documents. A directory left out of date by a stop is
  therefore corrected by the next run.
- A group document lists members only and is readable by the owner, not
  by the members and not by the public.
- Roles: the role a reader acts in is the role agent the reader's
  session signs in as, next to the reader's default agent (ADR-0007).
  The session reads the grant directories of these two agents and
  nothing else: a grant in one role is out of reach of a session in
  another role, because that session holds no credentials for it. A
  grant in every role names the default agent and is read by every
  session. This holds for grants to a group and to an individual
  alike. Which role a session uses is a setting that the user
  chooses, for example per project folder. The model cannot pass or
  change it (ADR-0005).

### Consequences

- Good: works the same on every WAC server, costs the Solid server no
  extra request per check, and the Solid server learns lists of
  WebIDs per topic, not the names and members of groups.
- Bad: adding or removing a member rewrites every ACL that has a
  block for the group. The decision driver "membership changes
  without rewriting every ACL" is not met. With `acl:agentGroup` a
  removal would be one write that takes effect everywhere at once;
  here it can be in effect in some topics and not in others until
  the owner tool has finished. That is why a removal counts as done
  only after every ACL was read back, and why an unfinished one is
  shown to the owner.
- Bad: two states instead of one for group membership, the group
  document and the group blocks. An earlier draft made `privacy.md`
  the source and generated the ACLs from it, which was rejected
  because a generator that stops half-way leaves old and new rights
  mixed and a revocation can fail unnoticed. The same risk exists
  here on a smaller scale. It is accepted because the group document
  is structured data written by the same tool, the comparison runs
  on every start, and an unfinished change is visible.
- Bad: an unfinished change that gives access is completed on the
  next run without asking again. Accepted: the owner ordered it, and
  it comes from the owner's own entry, not from a proposal.
- Considered for the case that group document and ACL differ: the
  group document as desired state (chosen); a journal of ordered
  changes in the Pod with the ACL as the only truth (one more
  document and logic of its own for resuming); only reporting the
  difference and letting the owner decide each one (an interrupted
  removal stays open until the owner acts).
- Considered for marking which lines belong to a group: one block
  per group with a reference to the group document (chosen); a list
  of topics in the group document (the assignment would stand in two
  places, and individual grants could not be told apart in the ACL);
  a separate assignment document from which the ACLs are generated
  (a third place that can differ, close to the rejected `privacy.md`
  draft).
- Considered for two devices changing access at once: conditional
  writes (chosen); a lock document in the Pod (stale locks after a
  stop need an expiry rule); naming it as a limitation. To verify on
  the chosen server (#12): that `If-Match` is honoured for ACL
  documents.
- Other ways to keep a removal in one place were considered and
  rejected (2026-11-13): a group document that is public under an
  address that is hard to guess (protection hangs on a URL); a
  parent container per group of readers with `acl:default` (breaks
  when a topic has two groups, against ADR-0003); a WebID for the
  group whose credentials the members share (a removal means new
  credentials for everyone); a service in front of the Pod that
  checks groups itself (has to run always, against ADR-0001). ACP
  might allow one policy for several resources; whether the server
  evaluates that was not tested.
- Bad: there is no single file that shows all rules at a glance. The
  owner interface and the CLI have to render that overview from the
  group documents and ACLs, which the owner can read.
- Bad: a removal that waits for confirmation leaves the access open
  until the owner answers. Accepted: a proposal is derived by an LLM,
  and a wrong removal would cut off a reader without the owner knowing.
  An owner who wants to revoke at once does it directly in the owner
  interface or the CLI, where it takes effect immediately.
- Confirming a changed proposal was considered in three forms: one
  action for everything (fast, invites waving it through), a list with
  one line per change that can be unticked or edited (chosen), and one
  dialog per change (safe, tiring with many changes).
- Good: a further reader of a topic is additive: one more line in the
  topic's ACL, no change to the model.
- Bad: a finer grant below a topic (per item) is not additive. WAC does
  not merge ACLs: the Solid server uses the ACL closest to the resource
  and ignores every ACL above it. An item with its own ACL no longer
  inherits the topic's `acl:default`; its ACL has to restate every
  grant, including the owner's. Per-item overrides (ADR-0003, Option 4)
  therefore replace the topic rule for that item and must be generated
  as complete ACLs.
- Good: a reader does not have to guess from refused requests what it
  may read. The grant directory names no group: the role is carried
  by the agent the grant was made to, so a reader needs no mapping
  between an owner's group names and its own roles.
- Good: a reader sees its own grants only. Members of a group no longer
  see who else is in it, which an earlier draft had accepted.
- Bad: the grant directory is a second description of access next to
  the ACLs and can be out of date, for example when the owner tool
  stops half-way through rewriting several directories. Accepted
  because it decides nothing, and because the comparison on every run
  corrects it. Until that run a reader may not find a container it
  may read, or be refused one that is still listed. The price is that
  every run reads all directories.
- Bad: the address of a directory can be computed by anyone who knows
  the reader's WebID. Depending on the Solid server, the answer to a
  request without access may show whether the document exists, and so
  whether an owner shares anything with a given person. Reported for
  Community Solid Server 7.1.9 from a spike (#9, spike 2): the answer
  is the same, 403, for a directory that exists and one that does
  not. The spike is not in the repository; to repeat when the server
  or its version changes (#12).
- How a reader learns of its grants (#32) was considered in three
  forms, 2026-11-12:
  1. A list of containers in the group document, readable by the
     members (earlier draft). Least effort; the reader would still have
     to know the addresses of the group documents, and members see each
     other.
  2. A grant directory per reader (chosen).
  3. A notification into the reader's inbox for every grant and every
     revocation (Linked Data Notifications); the reader's memory server
     keeps its own directory from them. It also tells a reader which
     Pods concern it and when something changed, which Option 2 does
     not. It needs an inbox that others may write to, a message format
     and a second message for a revocation. Kept as the later
     extension: the grant directory stays, and a notification then only
     says that it changed. The inbox is the one of the contact agent
     (ADR-0008).
- The choice of Option 2 is made with reservations (Lukas, 2026-11-12)
  and is put to the supervisors as a question before the ADR is
  accepted: whether a directory per reader is the fitting way in Solid,
  or whether notifications or an existing discovery mechanism such as
  type indexes should be used from the start.
- Open: which Pods a reader asks. In the prototype the reader's memory
  server is given the Pods of its collaborators by hand (#32).
- How the owner's group ("my family") relates to the role the reader
  acts in was open in an earlier draft. It is settled by one agent
  WebID per role (ADR-0007, 2026-11-12): the owner enters the agent of
  the fitting role when the grant is made.
- A public list of grants under pseudonymous identifiers was considered
  and rejected: WebIDs are known, so anyone can compute and compare the
  pseudonym of a given person, and the list would still reveal how many
  topics and readers an owner has.
- Contextual integrity is supported on three levels, and guaranteed
  only on the first:
  1. Who may read at all: the ACL of the topic, enforced by the Solid
     server. Hard.
  2. In which role a reader acts: the owner grants to the agent of a
     role, and the Solid server enforces that only this agent reads.
     A session in another role cannot reach the grant (no family
     memory in a work session), also when its model is misled. Hard
     between sessions, not against the person: the reader holds the
     credentials of all their roles and can read as themselves, so an
     owner is not protected from a reader who chooses another role on
     purpose.
  3. What happens to an item after it was read: `onwardSharing` and
     derived items (ADR-0003, ADR-0005, #34). Soft.
  WAC itself has no notion of role; the role is an identity.

## Switching to Option 1

Recorded so that the switch can be made without a new design, and so
that the report can show what Option 2 gives up.

What Option 1 does better. An ACL under Option 1 refers to the group;
under Option 2 it holds a copy of the member list. A copy has to be
updated in every place it stands. Example: the group "family" reads
five topics and one member is removed.

| | Option 1 | Option 2 (now) |
|---|---|---|
| Writes for the removal | 1 (group document) | 6 (group document, 5 ACLs) |
| In effect | at once in all topics | topic by topic |
| Stop after the third write | cannot happen | member still reads 2 topics |

The number of writes grows with the topics of a group, not with its
members. The removal is the critical direction: an addition that
stops half-way is noticed by the person who cannot read, a removal
that stops half-way is noticed by nobody. Option 2 answers this with
the read-back and the status shown to the owner; that makes a
half-done removal visible, it does not make the removal one step.

The same block today and after the switch (illustration; the
property for the reference belongs to the specification):

```turtle
# Option 2 (now)
<#family> a acl:Authorization ;
    acl:agent <https://anna.example/profile/card#me> ,
              <https://anna.example/agents/default#id> ,
              <https://ben.example/profile/card#me> ,
              <https://ben.example/agents/default#id> ;
    rdfs:seeAlso </groups/family.ttl#group> ;
    acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read .

# Option 1 (after the switch)
<#family> a acl:Authorization ;
    acl:agentGroup </groups/family.ttl#group> ;
    acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read .
```

What the Solid server has to do. On CSS 7.1.9 the access check
fetches the group document over HTTP without credentials on every
request, so only a public document can be read (found in the spike,
#9, and in the server's source: the checker for `acl:agentGroup` has
no access to the server's own storage). Needed instead: for a group
document in the same Pod, the server reads it from its own storage
with its own authorization, whatever the ACL of the group document
says. This can come from a later version, from another server, or
from an extension of the checker that we write ourselves.

Test before switching, against the server in question:

1. Check 1 of the spike (#9): a group document readable by the owner
   only, an ACL with `acl:agentGroup`, a member reads the topic.
2. A member is removed from the group document; the member's next
   request is refused, without any change to an ACL.
3. A request by someone who is not a member cannot read the group
   document.

What changes in our design:

- The module of the owner tool that translates groups to ACLs writes
  one `acl:agentGroup` line per group block. Nothing else knows the
  difference.
- A membership change writes the group document and no ACL. The
  comparison of group blocks with group documents, the read-back and
  the status "not in effect yet" are no longer needed for membership.
  An ACL is still written when a group gains or loses a topic.
- All ACLs of a Pod are written anew in one run. There is no mixed
  state to support (no live users).

What does not change:

- Group documents, their address, their content and who can read them.
- One block per group and a block for individual grants.
- Individual grants stay `acl:agent` lines.
- Conditional writes and the check of entered agents on every run.
- The grant directory. It is still rewritten for every agent
  concerned by a membership change, so it can still lag behind. Access
  cannot: the directory decides nothing.
- ACLs refer only to group documents in the owner's own Pod. A group
  document in another Pod would let someone else decide who reads the
  owner's memory.

What Option 1 costs, to weigh at the time of the switch: the server
reads the group document on every check (a cost per request unless
the server caches it), and the server sees the names and members of
groups, not only lists of WebIDs per topic.

## Pros and cons of the options

### Option 1: WAC with `acl:agentGroup`

- Good: standard mechanism, membership in one place, small ACLs; a
  membership change is one write and takes effect everywhere at once.
- Bad: the server fetches the group document on every check. On CSS
  7.1.9 it does so without credentials, so the document has to be
  public (#9). How a server obtains it is not specified, so behaviour
  differs between servers.
- Bad: an ACL could point to a group document in another Pod; whoever
  controls that Pod would then decide who reads the owner's memory.

### Option 2: WAC with expanded `acl:agent` lists

- Good: no group fetch; works on every WAC server; group membership
  stays private; tested in the spike (#9).
- Bad: every membership change rewrites every ACL of that group and can
  stop half-way; ACLs grow with group size.

### Option 3: ACP with expanded matchers

- Good: policies are reusable across resources; ESS defaults to ACP.
- Bad: no group concept in ACP 1.0 either; another vocabulary to learn for
  no gain in our setting; CSS defaults to WAC.

## Links

- Issue #9 (mechanism part); #32 (discovery); ADR-0001 (where memory
  lives); ADR-0003 (granularity, topics, review before a grant);
  ADR-0005 (acting context); ADR-0007 (agent WebIDs, owner tool);
  ADR-0008 (contact agent, inbox); ADR-0009 (role views)
- Supervisor reply 2026-11-05: groups via `acl:agentGroup`, keep the
  system extensible to more granular access, as nice-to-have
- Spike on group documents (CSS 7.1.9), result and proposal:
  https://github.com/Luggias/knowledge-pods/issues/9#issuecomment-6837286523
- WAC: https://solidproject.org/TR/wac
- ACP: https://solidproject.org/TR/acp
