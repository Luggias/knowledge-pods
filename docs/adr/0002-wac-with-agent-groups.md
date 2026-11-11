---
summary: Access control uses Web Access Control (WAC); readers of a topic are groups (acl:agentGroup) or individual WebIDs (acl:agent); group documents and ACLs are the source of truth for access, written by the owner tool signed in as the owner, never by the memory server; a person is entered with their own WebID and their agent's; privacy.md holds policy and can only propose changes to them.
read_when:
  - Writing or generating ACLs, group documents or privacy.md.
  - Mapping roles or contexts to who may read a container.
  - Choosing or configuring the Solid server (WAC vs ACP support).
---

# 0002. WAC with agent groups

- Status: proposed
- Date: 2026-11-05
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

Chosen option: "Option 1", because WAC's `acl:agentGroup` is the standard
way to grant access to a group, keeps membership in exactly one document
per group, and was suggested by the supervisor as the fitting mechanism.

Two servers are involved and are kept apart in this ADR: the Solid
server hosts the Pod and enforces ACLs on every request; the memory
server is our own component (the MCP server of ADR-0005), runs on behalf
of one user and talks to Solid servers over HTTP.

Two identities are involved on the owner's side (ADR-0007). The memory
server signs in with the user's agent WebID, which has no
`acl:Control`: it can neither read nor change an ACL or a group
document. The owner tool is the owner interface, or the CLI until that
exists (#25), signed in with the user's own WebID. Only the owner tool
changes access.

Concretely:

- Group documents and ACLs in the owner's Pod are the source of truth
  for access. There is no second description of who may read what that
  they are derived from, so the two cannot drift apart.
- The owner defines groups, their members and the readers of each topic
  in the owner interface, or with CLI commands until that exists (#25).
  These are structured data: a form is safer than free text, where a
  mistyped WebID would be an access error. The owner tool writes the
  result straight into the Pod.
- The owner names people. For every person the owner tool looks up the
  person's agents in the person's profile and enters the person's own
  WebID and the agent WebIDs as members or readers (ADR-0007). The
  group document records which person each agent WebID belongs to.
- `privacy.md` (readable by the owner and the owner's agent, changed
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
  and one ACL per topic container whose authorization uses
  `acl:agentGroup` with `acl:Read` and `acl:default` so that contained
  memory items inherit the grant.
- A topic can also be granted to a single person. The ACL then carries
  `acl:agent` lines for the WebID of that person and of that person's
  agent next to the `acl:agentGroup` lines. Topics are the unit of
  sharing; groups and individuals are both just readers of a topic.
- A group document is readable by the members of its group. Besides the
  members it lists the containers granted to the group. A reader's
  memory server learns from it through which group it has access and to
  which containers. It needs neither the ACLs nor `privacy.md` for
  that: `privacy.md` is the owner's alone, and an ACL can only be read
  with `acl:Control`, the right that also allows changing it. For a
  grant to an individual the owner tool writes a document of the same
  form that only that person and their agent can read.
- Roles: when an agent acts for a user in a given role (for example as a
  team member), the memory server searches only the containers granted
  to that role's group, even if the same WebID is also a member of other
  groups. A grant to an individual WebID belongs to no role; containers
  granted that way are searched in every acting context. The role is a
  setting of the reader's memory server that the user chooses, for
  example per project folder. The model cannot pass or change it
  (ADR-0005).

### Consequences

- Good: adding or removing a member changes one group document.
- Good: one state instead of two. An earlier draft made `privacy.md`
  the source and generated the ACLs from it; a generator that stops
  half-way would have left old and new rights mixed, and a revocation
  could have failed unnoticed.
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
- Bad: the Solid server must be able to read the group document when
  checking access. To verify on the chosen server (#12): whether the
  group document must be publicly readable, which would expose group
  membership. If so, fall back to Option 2 for the generated ACLs.
- Good: a reader does not have to guess from refused requests what it
  may read, and role scoping becomes possible on the reader's side: the
  group document tells it which containers belong to which group.
- Bad: members of a group see who else is in it and which containers
  the group may read. Accepted: they could observe the second by trying,
  and a group whose members must not know of each other is out of scope.
- Open: how a reader finds the group documents that concern it (#32),
  and how the owner's group ("my family") relates to the role the
  reader acts in (`acting_context`, ADR-0005). A public list of grants
  under pseudonymous identifiers was considered and rejected: WebIDs are
  known, so anyone can compute and compare the pseudonym of a given
  person, and the list would still reveal how many topics and readers
  an owner has.
- Contextual integrity is supported on three levels, and guaranteed
  only on the first:
  1. Who may read at all: the ACL per group, enforced by the Solid
     server. Hard.
  2. In which role a reader acts: enforced by the reader's memory
     server from a setting the model cannot change. This keeps a
     reader's contexts apart (no family memory in a work session). It
     is the reader's own software, so it does not protect an owner from
     a reader who chooses another role; for the owner the ACL remains
     the only bound.
  3. What happens to an item after it was read: `onwardSharing` and
     derived items (ADR-0003, ADR-0005, #34). Soft.
  WAC itself has no notion of role.

## Pros and cons of the options

### Option 1: WAC with `acl:agentGroup`

- Good: standard mechanism, membership in one place, small ACLs.
- Bad: server-side group fetch; visibility of the group document to verify.

### Option 2: WAC with expanded `acl:agent` lists

- Good: no group fetch; works on every WAC server.
- Bad: every membership change rewrites every ACL of that group; ACLs grow
  with group size. Acceptable as a fallback since ACLs are generated.

### Option 3: ACP with expanded matchers

- Good: policies are reusable across resources; ESS defaults to ACP.
- Bad: no group concept in ACP 1.0 either; another vocabulary to learn for
  no gain in our setting; CSS defaults to WAC.

## Links

- Issue #9 (mechanism part); ADR-0001 (where memory lives); ADR-0003
  (granularity, topics); ADR-0007 (agent WebID, owner tool)
- Supervisor reply 2026-11-05: groups via `acl:agentGroup`, keep the
  system extensible to more granular access, as nice-to-have
- WAC: https://solidproject.org/TR/wac
- ACP: https://solidproject.org/TR/acp
