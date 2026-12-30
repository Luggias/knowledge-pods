---
summary: The Project Pod and shared groups after the prototype - layout and ACLs of a Project Pod and of an organisation Pod, the shared group document and the read grant on it, members and membership levels written into the ACLs, the owner commands that create a Project Pod and manage owners, members and groups, the run that carries removals over and asks before additions, writing into and reading from a Project Pod, and a personal topic shared with a group of an organisation Pod; every point the ADRs leave open is marked with its issue.
read_when:
  - Implementing anything of the Project Pod, an organisation Pod or a shared group (plan `docs/plan/project-pod.md`).
  - Writing or reading an ACL or a group document of a Pod that is not one person's own.
  - Changing remember, promote or recall for a Project Pod.
---

# Project Pod and shared groups

The specification of the Project Pod (plan `docs/plan/project-pod.md`).
It defines layout, documents, ACLs, commands and tool behaviour within
the ADRs below and decides nothing of its own
(`docs/agents/documentation.md`). Where an ADR leaves a question open,
this document says so as an **Open point** with its issue, and the plan
keeps every task that rests on it blocked.

Rests on: ADR-0001 (stage 2: a dedicated Project Pod with a WebID of
its own, append-only), ADR-0003 (groups written out per topic, the
reference property), ADR-0005 (no agent holds `acl:Control`), ADR-0006
(the WebIDs entered for a person), ADR-0009 (the owner tool is the only
writer of access, conditional writes, the run), ADR-0013 (`remember`
with a target, `promote` copies), ADR-0014 (every write into the
Project Pod is confirmed), ADR-0016 (replace, never overwrite), ADR-0030
(the copy names no source), ADR-0035 (the app folder), ADR-0042 (an
addition is asked again), ADR-0044 (the question names the Project
Pod), ADR-0048 (no redirect followed), ADR-0078 (group grants in the
sharing record), all accepted; and ADR-0079 (members and owners of a
Project Pod and of shared groups), ADR-0080 (a personal Pod and shared
groups) and ADR-0081 (lifecycle and write rules of a Project Pod),
accepted 2026-12-19.

It extends specifications 1.1 to 1.5 and does not repeat them: the
format of a group document (specification 1.2, "Group documents"), the
stored form of a group name (specification 1.2, "Names"), the sign-in
of the person and of agents (specification 1.3), the tools
(specification 1.4) and the global rules of the command line, its exit
codes and `--json` (specification 1.5) hold here as there unless this
document says otherwise.

What is specified here and what is blocked:

| Part | State |
|---|---|
| Layout and ACLs of a Project Pod, its members and levels | Specified; the topics of a Project Pod and how members find it are open (#289) |
| Creating a Project Pod, owners, the last owner | Specified |
| Shared groups of a Project Pod | Specified |
| Organisation Pod and its groups, the read grant | Group document and its ACL specified; creating an organisation Pod is open (#289) |
| A group of an organisation Pod as a member of a Project Pod | Specified as far as decided; finding owned Project Pods (#283), a no to an addition, an unreadable group document and the addition another owner began are open (#289) |
| Writing into and reading from a Project Pod | Contract specified; where an item waits for the confirmation, the withdrawal link and the order of contradicting items are open (#289, #10) |
| Deleting for good | Open: `acl:Write` of owners (#289), the withdrawal link (#10) |
| A personal topic shared with a group of an organisation Pod | Specified as far as decided; the name in the question (#284) and how a pending member is held (#139) are open |

## Terms

Membership level, owner, contributor, reader, shared group,
organisation Pod, author: `docs/glossary.md`. In this document:

- `<project>` is the root of a Project Pod, `<org>` the root of an
  organisation Pod, each ending with a slash; `<kp>` is the app folder
  of the Pod in question, `<pod>knowledge-pods/` (ADR-0035).
- An **individual member** is a person who is a member of a Project Pod
  on their own, not through a group.
- **The WebIDs of a person** at a level are the person's own WebID and
  the agent of every role or of one role (ADR-0006); for `acl:Control`
  only the person's own WebID (ADR-0005, ADR-0079).

Prefixes as in specification 1.2.

## Addresses of a Project Pod and of an organisation Pod

A Project Pod or an organisation Pod is named on the command line by
its root (`--project <url>`, `--org <url>`). The root follows the rule
of a Pod root in the source list (specification 1.2, "The source
list"): `https:`, `http:` only on this machine, no user name, password,
query or fragment, no dot segment, percent escape, backslash or empty
segment, in the normal form, ending with a slash. A root in another
form is refused (`project-address-invalid`, `org-address-invalid`).

**Confirmed** (Lukas, 2026-12-21; proposed by an agent): the flag names
`--project` and `--org`, and that every Project Pod command names the
Project Pod on each call; the names and flags of every command in this
document (`kp project show`, `sync`, `owner`, `member`, `group`, `kp
org group`, `kp share add --org-group`), `--keep-as` and the default
that a removed owner keeps no level; and the error codes of "Errors"
that specification 1.5 does not have. How the owner tool finds the Project Pods its
person owns on a run without such a flag is open (#283).

## Layout of a Project Pod

```text
<project>                          root ACL: the server's block, #owners; the profile
  knowledge-pods/                  owners: read, control (inherited)
    memory/                        owners: read, control
      <topic>/                     own ACL: owners, contributors, readers, groups
    groups/                        owners: read, write, control
      <group>.ttl                  a shared group of this Project Pod
```

- Every document of the framework lies in `<kp>` (ADR-0035,
  specification 1.2, invariant 1). The Project Pod's profile, at the
  address the Solid server gave it when the Pod was made, stays as the
  server wrote it (ADR-0001: the Project Pod has a WebID of its own).
- `<kp>memory/<topic>/` are the memory containers. Items are those of
  specification 1.1, written as `acl:Append` allows: one new resource
  per item, never changed (ADR-0001).
- There is no list of shared topics, no address book, no `privacy.md`
  and no preferences document in a Project Pod: its readers are its
  members, and every write into it is confirmed (ADR-0014, ADR-0044).
  No document lists members and levels besides the ACLs (ADR-0079).
  **Open point:** whether a record of stopped changes and lost ACLs is
  kept, and where (#289, points 3 and 5).
- **Open point:** who creates, renames and removes the topics of a
  Project Pod, and whether it has a topic list (#289, point 2).
  Until then the layout names `<kp>memory/<topic>/` and the rules of a
  topic identifier (specification 1.2, "Names") and nothing about how
  a topic comes to be. Under the ACLs below no owner holds `acl:Append`
  or `acl:Write` on `<kp>memory/`, so only the Project Pod's own account
  could create a memory container until #289 points 2 and 4 are
  decided; the tests of the plan set memory containers up by hand.
- **Open point:** how a member's memory server learns that a Project
  Pod exists and which memory containers it has (#289, point 1). No
  member but an owner can list `<kp>memory/` under the ACLs below.

## ACLs of a Project Pod

The ACLs of a Project Pod are the record of its individual members and
their levels; group blocks refer to their group documents. No other
document lists members and levels (ADR-0079).

### The root, the app folder and `memory/`

The root ACL, `<project>.acl`, holds the blocks the Solid server wrote
when the Pod was made and one block `#owners`:

```turtle
@prefix acl: <http://www.w3.org/ns/auth/acl#> .

<#owners> a acl:Authorization ;
  acl:agent <https://server.example/lukas/profile/card#me> ,
            <https://other.example/amelia/profile/card#me> ;
  acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read, acl:Control .
```

- `#owners` of the root ACL holds the own WebID of every owner, and
  nothing else (ADR-0079). It is the one place that says who is an
  owner, and the write the last owner rule rests on ("Removing an
  owner, and the last owner"); `acl:Control` there covers the root
  (ADR-0079, "Rights in the Project Pod").
- `<kp>.acl`, `<kp>memory/.acl` and `<kp>groups/.acl` restate
  `#owners`, since ACLs are not merged (specification 1.2, "ACLs of
  the containers"). `<kp>groups/.acl` adds `acl:Write` to it
  (below).
- **Open point:** whether owners also hold `acl:Write` on `<kp>` and
  `<kp>memory/`, permanently or only for a delete for good (ADR-0079;
  #289, point 4). Until then no ACL of the Project Pod grants owners
  `acl:Write` outside `<kp>groups/`, and nothing in this document
  deletes an item.
- **Confirmed** (Lukas, 2026-12-21; proposed by an agent): owners
  hold `acl:Write` on `<kp>groups/` and its documents, since writing a
  group document is how they manage the Project Pod's shared groups
  (ADR-0079); open point 4 of #289 is read as being about memory
  containers and items.
- **Confirmed** (Lukas, 2026-12-21; proposed by an agent): the blocks the
  Solid server wrote into the root ACL for the Pod's own WebID stay;
  the owner tool only adds and rewrites `#owners`. Recovery by the
  creator rests on that block and on the server's own record of the
  Pod's owners (Community Solid Server: the account that made the Pod,
  ADR-0081, Limits). No container of `<kp>` inherits the root ACL,
  since each has an ACL of its own.

### A memory container

`<kp>memory/<topic>/.acl`, blocks in this order:

1. `#owners`: the own WebID of every owner, `acl:Read`, `acl:Control`,
   `acl:accessTo` and `acl:default`.
2. `#contributors-read`: the WebIDs of every owner and of every
   individual contributor (ADR-0006), `acl:Read`, `acl:accessTo` and
   `acl:default`.
3. `#contributors-append`: the same WebIDs, `acl:Append`,
   `acl:accessTo` only, never `acl:default` (ADR-0001: append inherited
   by the items would let a member add to an item of someone else).
4. `#readers`: the WebIDs of every individual reader, `acl:Read`,
   `acl:accessTo` and `acl:default`. Absent when there are none.
5. Per shared group that is a contributor, two blocks with
   `rdfs:seeAlso` naming its group document: `#group-<group>-read`
   (`acl:Read`, `acl:accessTo` and `acl:default`) and
   `#group-<group>-append` (`acl:Append`, `acl:accessTo` only), each
   with one `acl:agent` per WebID of the group document that is in
   effect (below).
6. Per shared group that is a reader, one block `#group-<group>` with
   `rdfs:seeAlso`, `acl:Read`, `acl:accessTo` and `acl:default`.

No block holds `acl:Write`. A block grants all its modes to all its
agents, so the read and the append rights of a contributor stand in two
blocks (ADR-0079, "Shared groups").

```turtle
@prefix acl: <http://www.w3.org/ns/auth/acl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .

<#owners> a acl:Authorization ;
  acl:agent <https://server.example/lukas/profile/card#me> ;
  acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read, acl:Control .
<#contributors-read> a acl:Authorization ;
  acl:agent <https://server.example/lukas/profile/card#me> ,
            <https://server.example/lukas/knowledge-pods/agents/default#id> ,
            <https://other.example/amelia/profile/card#me> ,
            <https://other.example/amelia/knowledge-pods/agents/default#id> ;
  acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read .
<#contributors-append> a acl:Authorization ;
  acl:agent <https://server.example/lukas/profile/card#me> ,
            <https://server.example/lukas/knowledge-pods/agents/default#id> ,
            <https://other.example/amelia/profile/card#me> ,
            <https://other.example/amelia/knowledge-pods/agents/default#id> ;
  acl:accessTo <./> ;
  acl:mode acl:Append .
<#group-backend> a acl:Authorization ;
  acl:agent <https://third.example/kim/profile/card#me> ,
            <https://third.example/kim/knowledge-pods/agents/default#id> ;
  rdfs:seeAlso <https://org.example/acme/knowledge-pods/groups/backend.ttl#group> ;
  acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read .
```

- The owner tool reads the level of an individual member from the
  blocks that hold the person's own WebID: in `#owners`, an owner; in
  `#contributors-append` and not `#owners`, a contributor; in
  `#readers` only, a reader. It identifies a group block by its
  `rdfs:seeAlso`, never by its fragment, as in specification 1.2.
  **Confirmed** (Lukas, 2026-12-21; proposed by an agent): the four blocks
  without `rdfs:seeAlso` are told apart by their fixed fragments
  (`#owners`, `#contributors-read`, `#contributors-append`,
  `#readers`), since `#contributors-read` and `#readers` hold the same
  mode; and a group block's fragment is `#group-<group>` (with `-read`
  or `-append`) unless a block of another group document already uses
  it in that ACL, in which case the owner tool appends `-2`, `-3` and
  so on until it is free. Groups of the same name in different Pods
  (ADR-0080) so never share a block.
- A group's level is contributor when its group document is named by
  an `acl:Append` block, reader otherwise.
- A person who is a member individually and through a group, or through
  two groups, holds the highest of these levels (ADR-0079): every block
  that names them stays, and the rights add up as WAC adds them.
- A group without members in effect keeps its blocks without
  `acl:agent` (specification 1.2).
- `rdfs:seeAlso` names a group document of this Project Pod
  (`<kp>groups/<group>.ttl#group`) or of an organisation Pod, and
  nothing else (ADR-0079). The owner tool refuses, with
  `group-not-shared`, a group document that lies inside the person's
  own Pod: a personal group is readable by its owner only (ADR-0003).
  **Open point:** how the owner tool recognises that a document lies in
  an organisation Pod, and not in a personal Pod of someone else or in
  another Project Pod (#289, point 16). Until then `join` and
  `--org-group` with a group of an organisation Pod are not built.
  **Confirmed** (Lukas, 2026-12-21; proposed by an agent): a block
  naming another address is a change made by hand; the owner tool
  reports it and writes no member into it.
- Every ACL write is conditional on the version read (`If-Match`) and
  read back (ADR-0009).
- Every memory container has an ACL of its own: no container inherits
  the rights of another.
- **Confirmed** (Lukas, 2026-12-21; proposed by an agent): the split of
  individual members into `#owners`, `#contributors-read`,
  `#contributors-append` and `#readers`, and that an owner's
  contributor rights stand in the contributor blocks.

### What a level grants

| Level | Entered as | Memory containers | `<kp>`, `<kp>memory/` | `<kp>groups/` |
|---|---|---|---|---|
| Owner | own WebID with `acl:Control`; the WebIDs of the person (ADR-0006) with the rights of a contributor | Read, Append, Control | Read, Control | Read, Write, Control |
| Contributor | the WebIDs of the person, or of the group's member | Read, Append | nothing | nothing |
| Reader | the WebIDs of the person, or of the group's member | Read | nothing | nothing |

No agent holds `acl:Control` (ADR-0005). An agent of a contributor
holds `acl:Append` and can add any item, also one that names another
author (ADR-0081, Limits).

Measured by the tests of task P.2 against Community Solid Server 7.3.0
(2026-12-21): with `acl:Append` on a memory container, not inherited, a
contributor's agent creates an item by `POST` with `Slug`, the server
keeps the name the `Slug` asks for, and `PUT`, `PATCH` and `DELETE` on
the item are refused (`403`); a reader's `POST`, as person or agent, is
refused (`403`). An owner in `#owners` of the root ACL and of a
container ACL, with `acl:Control` and no `acl:Write`, rewrites the root
ACL and the ACLs of `<kp>`, `<kp>memory/`, `<kp>groups/` and of every
memory container; group document ACLs are rewritten too, where owners
hold `acl:Write` as well.

## Shared group documents

A shared group's document has the format of a personal group's
(specification 1.2, "Group documents"): exactly one `<#group> a
vcard:Group`, one `vcard:fn`, `vcard:hasMember` with IRIs, and for every
agent among the members one `prov:actedOnBehalfOf` naming a member that
is a person. Its address is `<kp>groups/<group>.ttl` in the Project Pod
or in an organisation Pod; `<group>` is a group identifier
(specification 1.2, "Names").

- `vcard:hasMember` lists, for every member, the WebIDs the group's
  owners chose when they added the member, as ADR-0006 says (ADR-0079,
  Amended rules).
- `vcard:fn` is in the stored form of a group name (specification 1.2,
  "Names"). **Confirmed** (Lukas, 2026-12-21; proposed by an agent): it
  is unique among the groups of the Pod it lies in, under the comparison
  of specification 1.2, so that the owner tool of that Pod refuses a
  second group of the same name (`group-name-taken`). Names of groups in
  different Pods need not differ (ADR-0080); how an owner tells two of
  them apart is open (ADR-0080; #139, #284).
- A document out of this form makes the group invalid, with the
  consequences of specification 1.5 ("Invalid groups") in a personal
  Pod. **Confirmed** (Lukas, 2026-12-21; proposed by an agent): in a
  Project Pod its blocks are left as they are and reported, never
  filled from it.

### Who reads and writes it

Its ACL, `<group>.ttl.acl`, `acl:accessTo` the document only:

| Block | Who | Modes |
|---|---|---|
| `#pod-owners` | the owners of the Pod it lies in: of the Project Pod, or of the organisation Pod | Read, Write, Control |
| `#group-owners` | in an organisation Pod only: the group's own owners, people only | Read, Write, Control |
| `#readers` | the people the group's owners granted it to, each by their own WebID | Read |

- A group of a Project Pod is managed by the Project Pod's owners
  (ADR-0079): its ACL has `#pod-owners` and no `#group-owners`.
- A group of an organisation Pod has owners of its own, who appoint
  its owners and add and remove its members; the organisation Pod's
  owners stand in `#pod-owners` and can read and change it, and the
  group's owners, holding `acl:Control`, can take them out (ADR-0079;
  WAC has no joint decision). The last owner of a group cannot leave
  (ADR-0079): the owner tool removes a group owner only by a write of
  this ACL conditional on the version in which it counted more than
  one name in `#group-owners`.
- **Confirmed** (Lukas, 2026-12-21; proposed by an agent): the owner
  tool tells `#pod-owners` and `#group-owners` apart by their fragments,
  since both hold the same modes; these two fragments are fixed.
- A group document is readable by the group's owners, by the owners of
  the Pod it lies in and by the people they granted it to, and by nobody
  else (ADR-0079). **Open point:** whether the members of a shared group
  or of a Project Pod may read its member list (ADR-0079; #289, point
  6). Until then nothing grants them that: the ACLs and group documents
  above are readable by owners and granted people only. No agent is entered in `#readers`: the owner's
  agents learn group names, never members (ADR-0044).

### The read grant

A group of an organisation Pod is a member of a Project Pod only once
its owners granted every owner of that Project Pod `acl:Read` on its
group document, so that their owner tool can write its members out
(ADR-0079). A personal Pod's owner may give a topic to it only once the
group's owners granted them the same (ADR-0080).

- A grant is the person's own WebID in `#readers`, written by an owner
  of the group or of the organisation Pod with `kp org group grant`
  (below).
- A grant outlives its reason until the group's owners withdraw it
  (ADR-0079, Limits). **Open point:** whether the owner tool asks them
  to (#289, point 10).
- **Open point:** who may read a shared group's document beyond those
  ADR-0079 names, under the contextual-integrity view (ADR-0080; #289,
  point 12).

## Layout of an organisation Pod

```text
<org>
  knowledge-pods/                  organisation owners: read, write, control
    groups/
      <group>.ttl                  a shared group, its ACL as above
```

- An organisation Pod holds shared groups and no memory (ADR-0079).
- The root ACL, `<org>.acl`, has, next to the server's block, one
  block `#owners` with the own WebID of every owner of the organisation
  Pod. Its owners are people; there are one or more, and the last
  cannot leave (ADR-0079). **Confirmed** (Lukas, 2026-12-21; proposed
  by an agent): the block grants `acl:Read`, `acl:Write` and
  `acl:Control` with `acl:accessTo` and `acl:default`. No command of
  this document changes the owners of an organisation Pod; how they
  are added and removed belongs to open point 13 of #289 (below).
- **Open point:** who creates an organisation Pod and who holds its
  account's credentials (ADR-0081; #289, point 13). Until then this
  document specifies no command that creates one; a test sets one up
  by hand in this layout.

## Creating a Project Pod

`kp project create --server <url> --name <name>` (ADR-0081):

1. Ask for the email and a new password of the Project Pod's own
   account on the Solid server at `<url>`, hidden, as specification 1.3
   asks for an account's password; keep them in memory for this
   procedure only, never store or log them. The creator keeps them
   (ADR-0081: only the creator holds them, for setup and recovery).
2. Create the account and its password login on that server
   (Community Solid Server's account interface, `<url>.account/`, as
   specification 1.3, step 4, signs in to one).
3. Create the Pod in it with the name given
   (`controls.account.pod`); the server makes the Pod and its WebID
   (ADR-0001).
4. Create client credentials for the Pod's WebID, sign in with them,
   create the containers `<kp>`, `<kp>memory/` and `<kp>groups/`
   (`PUT`, each before its ACL, as `kp init` does for a personal Pod),
   and write, in this order, each read back: the root ACL with the
   creator's own WebID in `#owners`, conditional on the version the
   server wrote (`If-Match`); then `<kp>.acl`, `<kp>memory/.acl` and
   `<kp>groups/.acl`, each conditional on its absence
   (`If-None-Match: *`). The creator becomes the first owner (ADR-0079,
   ADR-0081).
5. Delete the client credentials of step 4 and log out of the account.
   Nobody signs in as the project in daily work (ADR-0081).
6. Print the Project Pod's root; from then on the creator acts with
   their own WebID (`--project <root>`).

A stop before step 4 leaves an account or a Pod without ACLs of ours;
running the command again with the same email signs in to that account
and continues with the Pod of that name. A stop in step 4 is completed
by running it again: what exists is read and kept. A stop before step 5
leaves the credentials of step 4 in the account; the next run deletes
every set it made (named `knowledge-pods project setup`) before it
creates another.

- **Confirmed** (Lukas, 2026-12-27; proposed by an agent after the
  agent review): when the delete of step 5 fails, the command
  names the credentials and exits 3 (`incomplete`) instead of printing
  the root, also after a stop in step 4; the next run deletes them as
  above.
- **Confirmed** (Lukas, 2026-12-27; proposed by an agent after the
  agent review): an account that holds the creator's own
  WebID, as when someone types their personal email and password, is
  refused with `project-pod-own` before a Pod is made or anything is
  written (ADR-0081: a Project Pod has an account of its own).
- **Confirmed** (Lukas, 2026-12-30; proposed by an agent after the
  agent review): a `--name` with other characters than
  lowercase letters, digits, hyphens and underscores, and a `--server`
  with a path, are refused with `usage` before anything is asked.
  Community Solid Server 7.3.0 changes such a name (`Acme` becomes
  `acme`), so the command would not find the Pod it made; and its
  account interface lies at the server's root.

- **Not verified:** that the hosted server of ADR-0021 lets an account
  be created through its account interface (#70); locally Community
  Solid Server 7.3.0 does, as the tests' setup does.
- **Confirmed** (Lukas, 2026-12-21; proposed by an agent): the command's
  name and flags, the order of step 4, how a stopped run is resumed
  (the paragraph above) and the name of the credentials set.
- **Confirmed** (Lukas, 2026-12-21; proposed by an agent): a
  name that another account on the server holds is refused with
  `project-name-taken`, and an account that holds a Pod of that name
  but no single WebID in it with `project-pod-unclear`; an email that
  has a login with another password is refused with `login-refused`
  (specification 1.5). Each changes nothing in a Pod.
- **Open point:** what happens when the creator leaves the team or
  hands the account's credentials over (ADR-0081; #289, point 14).

## Owners and members

Every command below runs signed in as the person (ADR-0009), checks
first that the person's own WebID is in `#owners` of the Project Pod
(otherwise `project-not-owner`), and runs steps 1 to 4 of "The run of
a Project Pod" before it changes anything; step 5 is the run's own
(`kp project sync`). Removals (step 3) are completed first. Before a
command other than `kp project sync`, `join` and `confirm`, step 4 only
reports additions through a group of an organisation Pod and asks
nothing, so a pending addition never holds up a removal or the
command itself. An addition to a group of the Project Pod that stopped
holds up no removal either (step 4).

| Command | Does |
|---|---|
| `kp project show --project <url>` | Owners, individual members with their levels, groups with their levels and members, and every addition through a group not in effect yet; for owners only, since only they read the ACLs (whether members may read the member list: #289, point 6) |
| `kp project owner add <webid> --project <url> (--every-role \| --role <agent>)` | Makes a person an owner: their own WebID into `#owners` of the root ACL first, then of `<kp>.acl`, `<kp>memory/.acl`, `<kp>groups/.acl` and every memory container ACL, and into `#pod-owners` of every group document ACL of this Project Pod; their WebIDs into the contributor blocks of every memory container |
| `kp project owner remove <webid> --project <url>` | Takes a person's owner level away (below); they keep no level unless `--keep-as contributor\|reader` |
| `kp project member add <webid> --project <url> --level contributor\|reader (--every-role \| --role <agent>)` | Adds an individual member at that level to every memory container |
| `kp project member level <webid> --project <url> --level contributor\|reader` | Changes an individual member's level |
| `kp project member remove <webid> --project <url>` | Takes an individual member out of every memory container |

- The WebIDs of a person are found as for a contact (specification
  1.5, `kp contact add`): the profile is loaded, its default agent shown
  and confirmed by the owner, and the agent's document checked both ways
  (specification 1.3). Until role agents exist (ADR-0005, ADR-0006)
  `--role` is refused with `role-agents-later`, as for `kp share add`.
- **Confirmed** (Lukas, 2026-12-21; proposed by an agent): without a
  terminal, `owner add`, `member add` and `group member add` take
  `--confirm-default-agent <webid>`, the default agent the owner
  checked, as `kp contact add` does; without it they exit 2 and name
  themselves with it.
- **Confirmed** (Lukas, 2026-12-21; proposed by an agent): which
  WebIDs in the member blocks are the agents of a person is read from
  each agent's public document (`prov:actedOnBehalfOf`); a document that
  cannot be read is reported and its WebID left in place (exit 3).
- **Confirmed** (Lukas, 2026-12-21; proposed by an agent after the
  security review of task P.2): an agent goes with a person to a
  level, or stays with `--keep-as`, only when it is tied both ways as
  for a contact (specification 1.3): the person's profile names it as
  default agent and its document names the person. One whose document
  names the person but which the profile does not name back leaves with
  the person, gets no level and is reported (exit 3 where a level was
  to be kept). A WebID that only the person's profile names stays where
  it is and is reported, since a profile can name anyone, another
  member's own WebID among them.
- **Confirmed** (Lukas, 2026-12-30; proposed by an agent after the
  agent review): when the person's profile cannot be read,
  an agent whose document names the person leaves with them on `member remove` and `owner
  remove` and becomes a reader with them in the containers it was in,
  so that a member cannot keep an agent's rights by taking their own
  profile offline; it is never raised: with the level `contributor` it
  is left in place. Either change of level reports it (exit 3), with
  the command to run once the profile can be read. An agent not
  written as a WebID (specification 1.3), which grants nobody
  anything, is always taken out and reported.
- **Open point:** how the owner tool knows which agent belongs to which
  person without trusting a document the member controls (#289, point
  17). Until then a member who rewrites their agent's document before
  an owner removes them, lowers their level or removes them as owner
  keeps that agent at its old level in the memory containers; and two
  members whose profile and document name each other move together, so
  a member's own WebID can rise with another's level. Every WebID moved
  or kept with the person is named in a report line (**Confirmed**,
  Lukas, 2026-12-27; proposed by an agent after the agent review).
- **Confirmed** (Lukas, 2026-12-27; proposed by an agent after the
  agent review): `kp project show` lists every WebID that
  holds a level, besides the owners' own (an owner's agents with the
  owner), either with the person it is
  tied to both ways or, when that is not known or the person holds no
  level, as an individual member with a report line; `member remove`
  with its WebID takes it out.
- Nothing is preselected between every role and one role (ADR-0006);
  without either option the command asks, or exits 2 without a
  terminal.
- A level is `owner`, `contributor` or `reader`; another value is
  refused with `project-level-invalid`. A group is never an owner
  (ADR-0079): `kp project group` commands refuse `owner` with
  `project-group-owner`.
- Every change writes the ACLs one by one, conditional on the version
  read, and reads each back. A change not in effect in every container
  exits 3 and names what is missing (specification 1.5, global rules).
- **Confirmed** (Lukas, 2026-12-21; proposed by an agent): `member add`
  for a person who is an owner, or an individual member at another
  level, is refused with `project-member-exists`; `member level` and
  `member remove` for an owner are refused with `project-member-owner`;
  `owner add` takes the person's WebIDs out of `#readers`.
- **Confirmed** (Lukas, 2026-12-21; proposed by an agent):
  `member add` at the level the person holds already completes the
  containers where they are missing and writes nothing else; `member
  level`, `member remove` and `owner remove` for a person without such
  a level are refused with `project-member-unknown`; with no memory
  container yet, `member add` writes nothing and says so.
- **Confirmed** (Lukas, 2026-12-30; proposed by an agent after the
  agent review): a person whose removal as an owner stopped,
  so that an ACL other than the root's still names them in `#owners` or
  `#pod-owners`, is refused by `member add` (`project-member-exists`)
  and by `member level` and `member remove` (`project-member-owner`),
  naming `kp project owner remove`, which completes the removal: the
  member commands would leave them `acl:Control`. `member add` is also
  refused when the person's agent holds another level.
- **Confirmed** (Lukas, 2026-12-30; proposed by an agent after the
  agent review): `member remove` for a person who is in no
  block any more still takes out an agent whose document names them, as
  the first run would have; `project-member-unknown` names the ACLs and
  the agents that could not be read. A person another owner takes out
  while `member level` or `owner remove --keep-as` runs is given no
  level from the moment the command sees it, and it says so (exit 3).
  `member level` for a person of whom only an agent is still named
  gives both the level.
- **Confirmed** (Lukas, 2026-12-30; proposed by an agent after the
  agent review): a **limit**. Each ACL has a version of its
  own and nothing locks a Project Pod, so two commands on the same
  person whose reads and writes overlap can still leave that person a
  level in a container that did not name them before, with both
  commands reporting success. `kp project show` lists them, and
  `member remove` takes them out.
- **Confirmed** (Lukas, 2026-12-30; proposed by an agent after the
  agent review): `kp project show` reports a
  member's agent that holds another level than the member, and asks for
  the profile an agent's document names only at an https address, or on
  this machine when the agent's document lies there too, as for a
  contact (specification 1.3).

### Removing an owner, and the last owner

ADR-0079: the last owner can neither leave nor be removed, and the
rule rests on conditional writes.

1. Read the root ACL and its version. If `#owners` names one WebID, refuse
   with `project-last-owner`.
2. Write the root ACL without the WebID, conditional on that version
   (`If-Match`). On 412, start again at step 1: another owner changed
   it, perhaps by removing an owner too, so the count is read again.
3. Read it back. Only after this write succeeded, rewrite `<kp>.acl`,
   `<kp>memory/.acl`, `<kp>groups/.acl`, every memory container's ACL
   without that WebID in `#owners`, and every group document ACL of
   this Project Pod without it in `#pod-owners`, and without its
   contributor rights unless `--keep-as` keeps them.

So two owners who remove each other at once cannot both succeed, and
the owner who stays is not taken out of the containers by the removal
that failed (ADR-0079).

Measured by the tests of task P.2 against Community Solid Server 7.3.0
(2026-12-21): when two owners remove each other at once, the server
checks the second write's rights only after the first one is stored, so
the second write gets `403`, not `412`: its author holds no
`acl:Control` any more. The owner tool reports `project-not-owner` and
changes nothing else. A `412` comes when both authors keep their
`acl:Control`, as when two owners remove the same third owner at once;
the owner tool then reads the root ACL again, finds the WebID gone, and
writes the other ACLs again, which changes nothing.

- **Confirmed** (Lukas, 2026-12-27; proposed by an agent after the
  agent review): an owner may remove themselves while another
  owner stays. Reading an ACL needs `acl:Control`, so after each write
  that took them out of every block giving them `acl:Control`, the read
  back of step 3 is refused; the owner tool takes that refusal (`401`
  or `403`) as the write in effect, and only then, and goes on with the
  next ACL.

- **Limit** (ADR-0079): a removal that stops after step 2 leaves the
  removed owner with `acl:Control` on the containers not yet rewritten.
  **Open point:** where a Project Pod keeps a stopped change, so that
  the next run completes or shows it (#289, point 5). Until then the
  next run of any owner finds a WebID in `#owners` of a container that
  the root ACL does not name and reports it as "removal not in effect";
  completing it without a record is not specified.
- **Limit** (ADR-0079): the rule holds against the owner tool only. An
  owner with another client can remove every other owner.
- **Limit** (ADR-0079): the same holds for `member remove`, a lower
  level by `member level`, `group leave` and `group member remove`: a
  change that stops half-way leaves the person or group the rights they
  held on the containers not yet rewritten, and the next run does not
  reliably show it until a stopped change is kept somewhere (#289,
  point 5).

## Shared groups of a Project Pod

| Command | Does |
|---|---|
| `kp project group add <id> --name <text> --project <url>` | Creates an empty group of the Project Pod: its document with `If-None-Match: *`, then its ACL with `#pod-owners`, each read back |
| `kp project group member add <id> <webid> --project <url> (--every-role \| --role <agent>)` | Adds a person to the group document, then writes the WebIDs into every block that names the group, for a contributor group the read block before the append block |
| `kp project group member remove <id> <webid> --project <url>` | Takes the person's WebIDs out of every block that names the group first, read back, then out of the group document |
| `kp project group join <group-url> --project <url> --level contributor\|reader` | Makes a group, of this Project Pod or of an organisation Pod, a member at that level: its blocks into every memory container |
| `kp project group level <group-url> --project <url> --level contributor\|reader` | Changes a group's level |
| `kp project group confirm <group-url> <webid> --project <url>` | The yes to one addition not in effect through a group of an organisation Pod: writes the member's WebIDs into the group's blocks ("The run of a Project Pod", step 4) |
| `kp project group leave <group-url> --project <url>` | Takes the group's blocks out of every memory container |
| `kp project group remove <id> --project <url>` | Deletes a group of the Project Pod; refused with `group-has-topics` while a block names it or the ACL of a memory container cannot be read |

- An addition to a group of the Project Pod is made by one of its
  owners and is in effect at once: it is their own yes (ADR-0042 asks
  again only for an addition that stopped).
- The write order is that of a personal group (specification 1.5, "How
  an entry is kept, for groups"), without the steps of the list of
  shared topics and the sharing record, which a Project Pod does not
  have: an addition writes the group document before the blocks; a
  removal writes the blocks before the group document, so that a stop
  leaves too few readers, never too many.
- **Assumption** (proposed by an agent after the agent review; a
  maintainer confirms it): a memory container whose ACL cannot be read
  does not hold up `group member remove` or a no to an addition that
  stopped: the group document is written all the same, and the command
  names the container and exits 3. The next
  command that can read that ACL takes the person out of its blocks
  without a question ("The run of a Project Pod", step 3). Until then
  the person may keep the group's access there, and running the removal
  again is refused with `project-member-unknown`, which names the ACL.
- **Confirmed** (Lukas, 2026-12-21; proposed by an agent): until it is
  decided how the owner tool recognises a group document of an
  organisation Pod (#289, point 16), `join`, `level` and `leave` with
  a group of an organisation Pod are refused with `org-groups-later`.
- **Confirmed** (Lukas, 2026-12-27; proposed by an agent after the
  agent review): `group remove` is refused while the ACL of a
  memory container cannot be read, since it may name the group; `group
  leave` with a group of the Project Pod whose document is gone takes
  the blocks that name its IRI out all the same, so that blocks left by
  a document deleted by hand, or by a remove that raced a `join`, can
  be taken out; when one run takes several people out of a group, the
  group document is read again before each write.
- **Confirmed** (Lukas, 2026-12-21; proposed by an agent):
  `join` for a group that is a member at another level is refused with
  `project-member-exists` (`level` changes it); `group member remove`
  completes a removal that stopped without asking about it as an
  addition; `group add` for a group whose document exists without an
  ACL of its own writes the ACL.
- **Confirmed** (Lukas, 2026-12-30; proposed by an agent after the
  agent review): `group leave` for a group no block names is
  refused with `project-member-unknown`, unless the ACL of a memory
  container cannot be read; `join` with no memory container yet writes
  nothing and says so; a no to an addition that stopped (step 4 of the
  run) holds for the `join` or `group level` it was asked in, also
  when the person could not be taken out of the group document. `group level` names the
  containers that hold no block of the group (exit 3), which `join` at
  that level completes; an addition to a group that stopped is not
  reported by the `leave` of that group.
- `kp project group join` with a group of an organisation Pod reads its
  group document as the person (the read grant above); a document it
  cannot read is refused with `group-unreadable`. The group's members
  at that moment are additions not in effect until an owner of the
  Project Pod says yes ("The run of a Project Pod"): the command shows
  them and asks for that yes one addition at a time, as the run and
  `confirm` do.

## The run of a Project Pod

`kp project sync --project <url>`, and the comparison every command of
this document runs first (ADR-0009). Signed in as an owner, in this
order:

1. Read the root ACL. A WebID in `#owners` of another ACL of the
   Project Pod that the root ACL does not name, or the reverse, is reported
   ("Removing an owner").
2. For every group block of every memory container, read the group
   document it names.
3. **Removals.** A WebID in a group block that the group document no
   longer lists is taken out of every block of that group, without
   asking, read back (ADR-0009, ADR-0079 Q8). For a group of an
   organisation Pod any owner's run does it.
4. **Additions.** A WebID the group document lists that is missing
   from at least one block of the group (for a contributor group, the
   read block or the append block) is an addition:
   - in a group of the Project Pod, an addition that stopped: asked
     again before it is written (ADR-0042); yes writes the missing
     blocks, no takes the person out of the group document and every
     block of the group, as specification 1.5 does for a personal group
     ("Removing a member"). **Confirmed** (Lukas, 2026-12-27; proposed
     by an agent): a command that only takes away (`owner remove`,
     `member remove`, `group member remove`, `group leave`, and `member
     level` from contributor to reader) asks nothing, with a terminal
     either: it does its own change, reports the addition with the two
     commands that complete it or take the person out, leaves it open
     and exits 3. Any other command asks, and without a terminal exits
     2 before it makes its own change, naming the same two commands;
     `group member add` does not ask about the person it adds.
     **Confirmed** (Lukas, 2026-12-30; proposed by an agent):
     the result lists such additions in `openAdditions`, apart from
     `notInEffect`, since the command's own change is in effect and
     running it again would not complete them;
   - in a group of an organisation Pod: shown as an addition not in
     effect, and written into the group's blocks only after an owner of
     the Project Pod says yes, one addition at a time (ADR-0079 Q7).
     A no leaves it not in effect (open point 7 below). Without a
     terminal the run exits 2 after every removal is done and names
     `kp project group confirm <group-url> <webid> --project <url>`,
     which is that yes.
5. **Missing container ACL.** A memory container without an ACL is
   reported, and the run writes none: no record says which owners,
   individual members and groups it had, or at which level (ADR-0079,
   Limits). Meanwhile the container falls back to `<kp>memory/.acl`,
   which grants the owners only. A group of an organisation Pod gets no
   block until an owner says yes again in any case (ADR-0079, Amended
   rules).

Open points of the run:

- **Open point:** where the owners, the individual members, the
  groups of the Project Pod and their levels of a lost container ACL
  come from: from the root ACL and another container, or from a record
  of its own (ADR-0079; #289, point 3). Until then step 5 writes
  nothing.
- **Open point:** what a no to an addition through a group of an
  organisation Pod means, and whether and where it is recorded
  (ADR-0079; #289, point 7). Until then a no leaves the addition not in
  effect and the next run asks again.
- **Open point:** what the run does when it cannot read a group
  document it wrote out (ADR-0079; #289, point 8). Until then it
  reports the group on every run and leaves its blocks as they are
  (ADR-0079, Limits).
- **Open point:** whether ADR-0042's question applies when one owner's
  run completes an addition another owner began (#289, point 9).
- **Open point:** how an owner's tool finds the Project Pods its person
  owns, so that a removal from a group of an organisation Pod reaches
  every Project Pod on the person's next run (#283). Until then a
  removal reaches a Project Pod when an owner runs `kp project sync`
  for it.

## Groups of an organisation Pod

Signed in as a person in `#owners` of the organisation Pod (`org-not-owner`
otherwise) or, for the commands that change one group (`owner`,
`member`, `grant`, `revoke`), in `#group-owners` of that group
(`group-not-owner` otherwise):

| Command | Does |
|---|---|
| `kp org group add <id> --name <text> --org <url> --owner <webid>...` | Creates a group: its document, then its ACL with `#pod-owners` and the named group owners in `#group-owners` (one or more) |
| `kp org group owner add\|remove <id> <webid> --org <url>` | Changes `#group-owners`; the last cannot be removed (`group-last-owner`) |
| `kp org group member add <id> <webid> --org <url> (--every-role \| --role <agent>)` | Adds a member, with the WebIDs the group's owner chooses (ADR-0006) |
| `kp org group member remove <id> <webid> --org <url>` | Takes a member out of the document |
| `kp org group grant\|revoke <id> <webid> --org <url>` | Adds or removes a person's own WebID in `#readers` |
| `kp org group remove <id> --org <url>` | Deletes the group and its ACL; only for a person in `#owners` of the organisation Pod, who creates and removes its groups (ADR-0079) |

- A change in an organisation's group writes only that group's
  document and ACL. It reaches a Project Pod or a personal Pod on the
  next run there: a removal without asking, an addition after the yes
  of that Pod's owner (ADR-0079, ADR-0080).
- Every write is conditional on the version read and read back.
- **Confirmed** (Lukas, 2026-12-21; proposed by an agent): the command
  names; and that `kp org group remove` does not look for Project Pods
  or personal Pods that still name the group, which it cannot find
  (#283); their runs then report a group document they cannot read.

## Writing into a Project Pod

`remember` (specification 1.4) takes an optional `target`, `promote` a
target in a Project Pod (ADR-0013):

| Parameter | Type | Meaning |
|---|---|---|
| `target` of `remember` | string, the address of a memory container of a Project Pod, `<project>knowledge-pods/memory/<topic>/` | Without it nothing changes. With it, every fact is written there, and no copy is kept in the caller's own Pod |
| `target` of `promote` | as above, or a topic identifier of the own Pod (specification 1.4) | An address copies the item into that container |

- The target is never derived from the classification; the caller names
  it (ADR-0013). An address out of this form, or one that is not a
  memory container of a Project Pod the member's own configuration
  names (#289, point 1), is refused with `target-invalid`, so that a
  misled model cannot name a container on a host of its choosing.
- **Confirmed** (Lukas, 2026-12-21; proposed by an agent): the question
  names the Project Pod by the root address the member's own
  configuration holds, never by a name read from the target's server
  (compare #284).
- Every write into a Project Pod is confirmed by the user (ADR-0014),
  whatever the topic and the rules of ADR-0014 say. The question names
  the Project Pod, not entries of the owner's list (ADR-0044). The
  confirmation never comes from the model (ADR-0015).
- The item is written as specification 1.1 says, with
  `prov:wasAttributedTo` the agent that writes it. A copy by `promote`
  names the promoting agent as its author and names no source: no
  `prov:wasDerivedFrom` (ADR-0013 as amended by ADR-0030). The original
  stays in the member's Pod.
- The write is one `POST` to the container with the item's file name
  as `Slug`, the way spike 4 created a resource under `acl:Append`
  (#43); nothing in a Project Pod is overwritten (ADR-0001, ADR-0016).
  A redirect is not followed (ADR-0048). **Confirmed** (Lukas,
  2026-12-21; proposed by an agent): `POST` with `Slug`, and that a
  `Location` in the answer other than the address asked for is
  reported as `write-incomplete`, since the identifier names the file
  (specification 1.1).
- The secret check, the split and the classification run as in
  specification 1.4.
- **Open point:** which Project Pods and containers a member's memory
  server may name as a target, that is how it learns them (#289,
  point 1). Until then `target` is specified and not built.
- **Open point:** where an item waits until the user confirms a write
  into a Project Pod. ADR-0015 stores an item first and asks then;
  ADR-0013 keeps no copy in the caller's own Pod; writing it into the
  Project Pod before the yes would let its members read it (#289,
  point 15).

## Reading from a Project Pod

`recall` (specification 1.4) reads the memory containers of the
Project Pods its agent may read, fresh on every call (ADR-0017), and
returns their items apart from the own items, marked as data, with
author and date, as it returns the items of others.

Which item counts (ADR-0081):

- **Author.** The author of an item is the person whose agent or own
  WebID wrote it: `prov:wasAttributedTo` names either the person's own
  WebID or an agent whose document names the person in
  `prov:actedOnBehalfOf`, checked both ways as specification 1.3 says.
  An item whose author cannot be found this way has an unknown author.
  **Open point:** whether the mapping through the agent document
  above holds, also after the author has left and when the agent
  document is gone (ADR-0081, Open points; #10). Until then P.7 is
  not built.
- **Replacing.** An item with `supersedes` replaces an item it names
  only when both have the same author; otherwise the link has no
  effect and both items count. **Confirmed** (Lukas, 2026-12-21;
  proposed by an agent): an item of an unknown author replaces
  nothing.
- **Contradictions.** Two valid items that contradict each other both
  stay and are both returned, each with its author and date; the
  model points out the contradiction (a soft guardrail, ADR-0081).
  `recall` detects no contradiction itself.
- **Withdrawing.** A withdrawn item is not returned. **Open point:**
  the term by which a withdrawal names the withdrawn item, which
  specification 1.1 does not have yet, and which tool writes it under
  which WebID (ADR-0081; #10). Until then no item counts as withdrawn
  in a Project Pod.
- **Order.** **Open point:** how "the newer first" is ordered within
  `recall`'s relevance ranking (ADR-0036; #10). Until then the order
  of specification 1.4 holds.
- These are worked out when an item is read; the Solid server cannot
  check them, since `acl:Append` lets every contributor add any item
  (ADR-0081).
- **Limit** (ADR-0081): an item can name another person as author; the
  rules above hold against members who follow them, not against one
  who forges an author (#10).
- **Limit** (ADR-0081): "the newer" orders by the date an item carries,
  from the author's machine.
- **Open point:** how `recall` learns which Project Pods to read (#289,
  point 1).

## Deleting for good

Only owners delete an item of a Project Pod for good, through the owner
tool; an item in the middle of a chain takes its earlier versions with
it, a withdrawal the withdrawn item and that item's earlier versions,
and the owner tool shows what it deletes before it does (ADR-0081).

**Open point:** whether owners hold `acl:Write` for this permanently or
only for a delete (#289, point 4), and the withdrawal link (#10). No
command is specified until both are decided.

## A personal topic shared with a group of an organisation Pod

ADR-0080, in a personal Pod. It extends specification 1.5 ("Sharing",
"How an entry is kept, for groups") and the sharing record of
specification 1.2:

- `kp share add <topic> --org-group <group-url>` gives the topic to a
  group of an organisation Pod as a reader, once the group's owners
  granted the owner `acl:Read` on its group document (otherwise
  `group-unreadable`).
- The sharing record holds one grant for the topic and that group,
  `kp:group` naming the group document's `<#group>` by its absolute
  address (ADR-0078, ADR-0080; specification 1.2, "The sharing record",
  which allows that form for a group of an organisation Pod).
- The topic's ACL gets one block `#group-<group>`, with a free
  fragment chosen as for a Project Pod (above), with `rdfs:seeAlso`
  naming that address, `acl:Read`, and an `acl:agent` for every WebID
  of the group document that the owner confirmed for this topic
  (ADR-0080). The owner chooses no role per member (ADR-0080, amending
  ADR-0006).
- **A new member.** A WebID the group document lists and the block does
  not name, also a new agent of a member, is a new member. It reads
  nothing until the owner confirms it in a review on the next run, as
  the review before the first reader runs for a new reader
  (specification 1.5, "Sharing"; ADR-0014, ADR-0057): the owner sees the
  items it would read and can keep single items private first. One
  confirmation per new member and topic. While it waits, the ACL does
  not grant it, the run shows it as not in effect, and the topic's
  entry in the list of shared topics names the group and does not
  change (ADR-0080).
- **A removal.** A WebID the block names and the group document no
  longer lists is taken out of the block on the next run without
  asking (ADR-0009, ADR-0080).
- **A missing ACL.** The group gets no block; its grant becomes
  `kp:adding`, and the block is written once the owner says yes again;
  the topic's other grants are rebuilt as specification 1.5 says
  (ADR-0080, Q4).
- **Counting.** A person who reads only through such a group is not
  counted among the individual people of the entry (ADR-0080).

Open points of this part:

- **Open point:** how the confirmation question names such a group so
  that a name like "Family" or "Only me", written by someone else, does
  not mislead (#284). ADR-0080 shows it as its name and its organisation
  Pod, "Backend (Acme)"; where the organisation's name is read from is
  open with it.
- **Open point:** how a pending new member is held next to the group's
  grant, so that a stopped run neither drops nor grants it (ADR-0080;
  #139).
- **Open point:** how the owner tool tells a removal under way from "no
  known person" for a member who is not the owner's contact (ADR-0080;
  #139).
- **Open point:** what a no to a new member means, and what the run does
  when it cannot read the group document (ADR-0080; #139).
- **Open point:** how a removal reaches the personal Pod beyond the
  owner's next run (ADR-0080, Q3; #289, point 11). The next run removes
  it under every option ADR-0080 still weighs but the reference, so that
  is what is specified.

## Invariants

1. Apart from the server's blocks for the Pod's own WebID (ADR-0081,
   Limits), only people hold `acl:Control` in a Project Pod or an
   organisation Pod, and only by their own WebID (ADR-0005, ADR-0079).
2. `#owners` of the root ACL of a Project Pod names at least one WebID
   after every write the owner tool makes.
3. No ACL of a Project Pod grants `acl:Write` on a memory container or
   an item (ADR-0001; #289, point 4).
4. No block grants `acl:Append` with `acl:default` (ADR-0001).
5. A group block of a Project Pod names by `rdfs:seeAlso` a group
   document of that Project Pod or of an organisation Pod (ADR-0079).
6. No WebID added to a group of an organisation Pod is in a block of a
   Project Pod or of a personal topic before an owner of that Pod said
   yes to it (ADR-0079, ADR-0080).
7. An item in a Project Pod is never changed or overwritten by the
   framework (ADR-0001, ADR-0016).

## Errors

| Code | Situation |
|---|---|
| `project-address-invalid`, `org-address-invalid` | The root given is out of the form of "Addresses" |
| `project-not-owner` | The person's own WebID is not in `#owners` of the Project Pod, or the root ACL cannot be read though the server answers |
| `project-last-owner` | The command would remove the last owner |
| `project-level-invalid` | A level other than `owner`, `contributor` or `reader` |
| `project-group-owner` | A group was to be made an owner |
| `project-name-taken` | `kp project create`: another account on the server holds a Pod of that name |
| `project-pod-unclear` | `kp project create`: the account holds a Pod of that name, but no single WebID in it |
| `project-pod-own` | `kp project create`: the account holds the creator's own WebID |
| `project-member-exists` | The person is an owner, also one whose removal is not in effect everywhere, or they or their agent are a member at another level; or the group is a member at another level |
| `project-member-owner` | `member level` or `member remove` for an owner, or for a person whose removal as an owner is not in effect everywhere |
| `project-member-unknown` | The person or group holds no such level, or is no member of the group |
| `org-groups-later` | A group of an organisation Pod, while #289, point 16, is open |
| `group-unreadable` | The group document of an organisation Pod cannot be read by the person |
| `group-not-shared` | The group document lies inside the person's own Pod |
| `group-not-owner`, `org-not-owner` | The person is not an owner of the group, or of the organisation Pod |
| `group-last-owner` | The command would remove a group's last owner |
| `group-name-taken`, `group-name-empty`, `group-name-invalid`, `group-exists`, `group-has-topics`, `group-unknown`, `group-invalid` | As in specification 1.5, for the groups of the Pod in question |
| `target-invalid` | `target` is not the address of a memory container of a Project Pod |
| `role-agents-later` | `--role` in the prototype, as in specification 1.5 |

A refused read, `401` or `403`, of a Project Pod's ACL or group
document is reported as such and changes nothing (ADR-0009: completed
or shown, never silent).

## Example

Lukas creates a Project Pod and is its first owner. He adds Amelia as
a contributor in every role: her WebID and her default agent go into
`#contributors-read` and `#contributors-append` of every memory
container. The owners of the organisation Pod `https://org.example/acme/`
made a group `backend` and granted Lukas `acl:Read` on its document;
`kp project group join https://org.example/acme/knowledge-pods/groups/backend.ttl#group
--project https://server.example/project-x/ --level reader` shows Kim
as an addition and writes Kim's WebIDs into `#group-backend` after
Lukas's yes. A week later the group's owners add Lena and remove Kim.
Lukas runs `kp project sync`: Kim's WebIDs leave the block without a
question; Lena is shown as an addition not in effect until he says yes.
Amelia, made an owner in the meantime, could not have carried the
removal over: the group's owners never granted her `acl:Read` on its
document (ADR-0079, Limits).

## Not verified

- Community Solid Server 7.3.0 allows creating an account, its password
  login and a Pod through the account interface, as the tests' setup
  does locally; on the hosted server it is not known (#70).
- Which blocks the hosted server of ADR-0021 writes into a new Pod's
  root ACL (Community Solid Server 7.3.0 writes one for the Pod's
  WebID and may write others, such as a public read of the root), and
  that the owner tool can rewrite `#owners` next to them (#70).

## Links

- ADR-0001, ADR-0013, ADR-0014, ADR-0016, ADR-0079, ADR-0080, ADR-0081
- Specifications 1.1 to 1.5 (`docs/spec/`)
- Plan: `docs/plan/project-pod.md`
- Issues #289, #283, #284, #10, #139, #70
- WAC: https://solidproject.org/TR/wac
