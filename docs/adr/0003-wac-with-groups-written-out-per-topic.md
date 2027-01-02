---
summary: Access control uses Web Access Control (WAC); the readers of a topic are groups and individual people, both written as acl:agent lines into the ACL of the topic container, one authorization block per group; a group document states who is a member and is readable by the owner only; acl:agentGroup is the described alternative with a condition for switching.
read_when:
  - Writing or reading ACLs or group documents.
  - Choosing or configuring the Solid server (WAC or ACP, behaviour of acl:agentGroup).
  - Proposing a finer grant than a topic.
---

# 0003. WAC with groups written out per topic

- Status: accepted, amended by ADR-0079, ADR-0080 and ADR-0087
- Date: 2026-11-15
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #9

## Context and problem statement

Solid offers two access control mechanisms, Web Access Control (WAC)
and Access Control Policy (ACP). Both grant access per WebID. Our
sharing rules are stated per group ("health is shared with family"), so
groups must map to grants. Who is a member of which group is itself
personal information.

## Decision drivers

- Enforcement in the Pod, by the Solid server, not only in prompts
- Group membership stays private
- Works on the local development server (Community Solid Server)
- A change of membership is made in one place
- Extensible to finer grants later without a redesign

## Considered options

1. WAC with `acl:agentGroup` pointing to one group document per group
2. WAC with every group written out as `acl:agent` lines in each ACL
3. ACP with one policy per group

## Decision outcome

Chosen option: "Option 2", because it keeps group membership private
and works the same on every WAC server. Option 1 is the standard way to
grant access to a group, but the development server reads the group
document without credentials, so the document would have to be public
(see Option 1 below).

Rules:

- The readers of a topic are groups and individual people. Topics are
  the unit of sharing (ADR-0002).
- The ACL of a topic container states who reads the topic. It is what
  the Solid server enforces on every request.
- There is one group document per group, for example
  `/owner/groups/family.ttl` (relative to the app folder, ADR-0035): a `vcard:Group` with one `vcard:hasMember` per
  WebID. It lists members only and records which person each agent
  WebID belongs to. (Amended by ADR-0087: contact grants and the
  address book come first where they say otherwise.) It is readable by the owner and by nobody else.
  (Amended by ADR-0079: for a personal group; a shared group's
  document is readable by its owners, the owners of its Pod and the
  people they granted it to.) The Solid server never reads it.
- The ACL of a topic has one authorization block per group that reads
  the topic. The block carries one `acl:agent` line per member,
  `acl:Read`, `acl:default` so that the items in the container inherit
  the grant, and a reference to the group document it was written
  from.
- Grants to individual people stand in a block of their own, with
  `acl:agent` lines.
- A WebID can stand in several blocks. It loses access only when it is
  in none.
- A group without members keeps its block in every ACL of its topics,
  with no `acl:agent` line. The block grants nothing, and the topics
  stay assigned to the group (tested in spike 6, #43). Without the
  block, the ACLs would no longer record which topics the group reads.
- An ACL refers only to group documents in the owner's own Pod.
  (Amended by ADR-0079: an ACL of a Project Pod refers to group
  documents of the Project Pod or of an organisation Pod; amended by
  ADR-0080: an ACL of a personal Pod also to a group of an
  organisation Pod, written out.)
- Which WebIDs are entered for a person is ADR-0006. Who writes group
  documents and ACLs, and how the two are kept in line, is ADR-0009.
- A reader cannot read an ACL: that needs `acl:Control`, the right
  that also allows changing it. How a reader learns what it may read is
  ADR-0004.

### Consequences

- Good: works on every WAC server and costs the Solid server no extra
  request per check.
- Good: the Solid server learns lists of WebIDs per topic, not the
  names and members of groups.
- Good: a further reader of a topic is one more line in one ACL.
- Bad: adding or removing a member rewrites every ACL that has a block
  for the group. The driver "a change of membership is made in one
  place" is not met. A removal can be in effect in some topics and not
  yet in others (ADR-0009 says how that is handled).
- Bad: membership stands in two places, the group document and the
  group blocks, and the two can differ.
- Bad: ACLs grow with the size of a group.
- Bad: there is no single file that shows all rules. The owner tool
  renders that overview from group documents and ACLs.

### Limits

- A finer grant below a topic is not additive. WAC does not merge
  ACLs: the Solid server uses the ACL closest to the resource and
  ignores every ACL above it. An item with an ACL of its own no longer
  inherits from its topic, and that ACL has to restate every grant,
  including the owner's.

### Later steps

Switching to Option 1. The design is built so that the switch is a
different way of writing an ACL and not a new architecture: the group
document is the source of membership in both options, and every group
has a block of its own.

What Option 1 does better. An ACL under Option 1 refers to the group;
under Option 2 it holds a copy of the member list. Example: the group
"family" reads five topics and one member is removed.

| | Option 1 | Option 2 |
|---|---|---|
| Writes for the removal | 1 (group document) | 6 (group document, 5 ACLs) |
| In effect | at once in all topics | topic by topic |
| Stop after the third write | cannot happen | member still reads 2 topics |

The number of writes grows with the topics of a group, not with its
members. The removal is the critical direction: an addition that stops
half-way is noticed by the person who cannot read; a removal that
stops half-way is noticed by nobody. Option 2 answers this by reading
every ACL back and showing the owner what is not in effect yet
(ADR-0009). That makes a half-done removal visible; it does not make
the removal one step.

The same block in both forms (illustration; the property for the
reference belongs to the specification):

```turtle
# Option 2
<#family> a acl:Authorization ;
    acl:agent <https://anna.example/profile/card#me> ,
              <https://anna.example/knowledge-pods/agents/default#id> ,
              <https://ben.example/profile/card#me> ,
              <https://ben.example/knowledge-pods/agents/default#id> ;
    rdfs:seeAlso </knowledge-pods/owner/groups/family.ttl#group> ;
    acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read .

# Option 1
<#family> a acl:Authorization ;
    acl:agentGroup </knowledge-pods/owner/groups/family.ttl#group> ;
    acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read .
```

What the Solid server has to do. Community Solid Server 7.1.9 fetches
the group document over HTTP without credentials on every check, so it
can read only a public document; its check for `acl:agentGroup` has no
access to the server's own storage (found in the spike and in the
server's source, #9). Needed instead: for a group document in the same
Pod, the server reads it from its own storage with its own
authorization, whatever the ACL of the group document says.

Condition for switching: the Solid server does that. It can come from
a later version of the server, from another server, or from an
extension of the check that we write ourselves. The test below is
repeated when the server or its version changes (#70).

Test before switching, against the server in question:

1. A group document readable by the owner only, an ACL with
   `acl:agentGroup`, and a member reads the topic.
2. A member is removed from the group document; the member's next
   request is refused without any change to an ACL.
3. Someone who is not a member cannot read the group document.

What changes with the switch:

- The part of the owner tool that turns groups into ACLs writes one
  `acl:agentGroup` line per group block. Nothing else knows the
  difference.
- A change of membership writes the group document and no ACL.
  Comparing group blocks with group documents, reading ACLs back and
  the status "not in effect yet" are no longer needed for membership.
  An ACL is still written when a group gains or loses a topic.
- All ACLs of a Pod are written anew in one run. There is no mixed
  state to support; the project has no live users.

What does not change:

- Group documents, their address, their content and who can read them.
- One block per group and a block for individual grants.
- Individual grants stay `acl:agent` lines.
- Conditional writes and the check of entered agents on every run
  (ADR-0009).
- The grant directory (ADR-0004). It is still rewritten for every
  agent concerned by a change of membership, so it can still lag
  behind. Access cannot: the directory decides nothing.
- ACLs refer only to group documents in the owner's own Pod.
  (Amended by ADR-0079 and ADR-0080, as above.)

What Option 1 costs: the server reads the group document on every
check, a cost per request unless the server caches it, and it sees the
names and members of groups.

### Not verified

- Tested on Community Solid Server 7.1.9, locally and on the hosted
  server of the supervisors, with the spikes in `spikes/css/` (#43):
  with `acl:agentGroup` and a group document readable by the owner
  only, a member is refused; with `acl:agent` lines a member reads the
  container and its items, a non-member is refused, a removed member
  is refused on the next request, and nobody without `acl:Control`
  reads the ACL. One block per group with a reference to the group
  document is accepted, and a WebID that stands in two blocks loses
  access only when it is in none (spike 5). Re-run locally on 7.3.0,
  the version of ADR-0021, with the same results (#61); not re-run on
  the hosted server, whose version is not visible (#70). To repeat
  when the server or its version changes.
- That ACLs are not merged, on the chosen server (#70).

## Pros and cons of the options

### Option 1: WAC with `acl:agentGroup`

- Good: the standard mechanism; membership in one place; small ACLs; a
  change of membership is one write and takes effect everywhere at
  once.
- Bad: the server fetches the group document on every check. Community
  Solid Server 7.1.9 does so without credentials, so the document has
  to be public, which exposes who is in which group. The WAC
  specification does not say how a server obtains the document, so
  servers differ.
- Bad: an ACL could point to a group document in another Pod; whoever
  controls that Pod would decide who reads the owner's memory.

### Option 2: WAC with groups written out

- Good: no fetch of a group document; works on every WAC server;
  membership stays private.
- Bad: a change of membership rewrites every ACL of the group and can
  stop half-way; ACLs grow with the group.

### Option 3: ACP

- Good: policies can be reused across resources; some servers default
  to ACP.
- Bad: no group concept in ACP either; another vocabulary for no gain
  in our setting; the development server defaults to WAC. Whether one
  policy for several resources would keep a removal in one place was
  not tested.

How the owner tool knows which lines of an ACL belong to which group
was considered in three forms: one block per group with a reference
to the group document (chosen); a list of topics in the group document
(the assignment would stand in two places, and individual grants could
not be told apart in the ACL); a separate assignment document from
which the ACLs are generated (a third place that can differ, close to
generating ACLs from `privacy.md`, which ADR-0010 rejects).

Other ways to keep a removal in one place were rejected: a public group
document under an address that is hard to guess (protection hangs on a
URL); a parent container per group of readers (breaks when a topic has
two groups, against ADR-0002); a WebID for the group whose credentials
the members share (a removal means new credentials for everyone); a
service in front of the Pod that checks groups (has to run always,
against ADR-0001).

## Links

- Amended by ADR-0079 (shared groups in a Project Pod) and ADR-0080
  (a personal Pod shares with a group of an organisation Pod)
- Amended by ADR-0087 (who says whose agent it is)
- Issue #9; related #12 (Solid server)
- ADR-0002 (topics), ADR-0004 (how a reader learns its grants),
  ADR-0006 (which WebIDs are entered for a person), ADR-0009 (who
  writes access and how it is kept in line)
- Figure: `assets/0003-group-document-before-now.png`
- Supervisor reply 2026-11-05: groups via `acl:agentGroup`, keep the
  system extensible to more granular access
- Spike results and proposal:
  https://github.com/Luggias/knowledge-pods/issues/9#issuecomment-6837286523
- WAC: https://solidproject.org/TR/wac
- ACP: https://solidproject.org/TR/acp
