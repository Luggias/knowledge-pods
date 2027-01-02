---
summary: Where every document of the framework lies in a Pod (the app folder /knowledge-pods/ grouped by access), its format and its ACL - topic containers, the topic list, the list of shared topics, the sharing record (ADR-0054), privacy.md, group documents, topic ACLs with one block per group, grant directories and role views at addresses derived from a WebID by SHA-256, the address book, the source list (ADR-0055) and agent documents.
read_when:
  - Reading or writing any document in a Pod, or an ACL.
  - Implementing the owner tool's writes, the memory server's reads, or a reader's discovery.
  - Writing tests that set up a Pod.
---

# Pod layout and documents

Specification 1.2 of the plan. It defines paths, formats and
ACLs within the ADRs below and decides nothing of its own
(`docs/agents/documentation.md`).

Rests on: ADR-0002 (topics), ADR-0003 (groups written out per topic),
ADR-0005 (rights of agents), ADR-0006 (sharing per role), ADR-0007
(role views, address book), ADR-0009 (owner tool), ADR-0014 (list of
shared topics), ADR-0024 (`privacy.md`), ADR-0030 (namespace),
ADR-0035 (the app folder; the whole layout rests on it), ADR-0004
(grant directories), ADR-0039 (the preferences document), ADR-0040
(topic proposals kept nowhere), ADR-0041 (removing and renaming a
topic), ADR-0044 (the reading groups in the list of shared topics),
ADR-0054 (a sharing record for individual grants), all accepted; and
ADR-0055 (the Pods of others in a source list), accepted 2026-12-05;
and ADR-0077 (a second look owed, `kp:secondLookOwed`,
`kp:keepPrivate`), accepted 2026-12-19; and ADR-0078 (group grants
in the sharing record, `kp:group`, and the entries of the list of
shared topics written from the record), accepted 2026-12-19; and
ADR-0087 (contact grants and the address book say whose an agent is),
accepted 2027-01-02. Proposed, not accepted: ADR-0073 (the handle in the source list,
`kp:sourceHandle`).

What the prototype builds: the app folder, `memory/`, `settings/`,
`agents/`, topic containers and their ACLs with group blocks and
individual grants, group documents, the topic list, the list of shared
topics, `privacy.md`, the preferences document, grant directories, the
address book, the sharing record (ADR-0054) and the source list (ADR-0055). Role views belong to role agents, which the plan
puts after the prototype; they are specified here so that the layout
does not change later.

Choices made while drafting (Lukas, 2026-11-22): addresses of grant
directories and role views are derived by SHA-256; every document
except `privacy.md` is Turtle.

## Prefixes

| Prefix | IRI |
|---|---|
| `kp:` | `https://knowledge-pods.example/vocab#` (placeholder, ADR-0030) |
| `acl:` | `http://www.w3.org/ns/auth/acl#` |
| `foaf:` | `http://xmlns.com/foaf/0.1/` |
| `vcard:` | `http://www.w3.org/2006/vcard/ns#` |
| `rdfs:` | `http://www.w3.org/2000/01/rdf-schema#` |
| `prov:` | `http://www.w3.org/ns/prov#` |

## Layout

`<pod>` is the Pod's root, `<kp>` the app folder `<pod>knowledge-pods/`
(ADR-0035).

```text
<kp>                              owner only, inherited
  memory/                         owner + own agents: read, write
    <topic>/                      inherits, or own ACL once it has readers
    private/                      inherits
  settings/                       owner: all; own agents: read
    privacy.md
    topics.ttl
    shared-topics.ttl
    preferences.ttl
    sources.ttl
  owner/                          owner only (inherited from <kp>)
    contacts.ttl
    sharing.ttl
    groups/<group>.ttl
  grants/                         owner only; each document its own ACL
    <sha256 of an agent WebID>.ttl
  role-views/                     owner only; each document its own ACL
    <sha256 of a person WebID>.ttl
  agents/                         documents public, not listable (spec 1.3)
    default, <uuid>, contact
```

Items in `memory/` are specification 1.1; agent documents in `agents/`
are specification 1.3.

## Names

- **Topic identifier:** 1 to 40 characters, lowercase `a` to `z`,
  digits and `-`, starting with a letter. It is the name of its
  container (`memory/health/`) and the value in `privacy.md`
  (ADR-0024). `private` is reserved and is never a topic.
- **Group identifier:** the same characters; the file name of the
  group document without `.ttl`. It lies in `owner/`, which only the
  owner can list, so it may be readable (`family`).
- **Group name** (ADR-0044; the exact rules: #139): the owner tool
  takes the name as typed and stores it in this form: white space
  (the Unicode property `White_Space`) removed at both ends, each run
  of white space inside replaced by one space (U+0020), then
  normalised to NFC; case stays as typed. It refuses a name that is
  empty after that (`group-name-empty`), longer than 100 characters
  (code points), or holding a control, format or separator character
  other than that space (general categories `Cc`, `Cf`, `Zl`, `Zp`),
  a surrogate, a private-use or unassigned code point, or the quotation
  mark `"` (U+0022), which the question uses to quote names
  (specification 1.4) (`group-name-invalid`). Two names are the same
  when their stored forms match caselessly and canonically (Unicode
  Standard, section 3.13, D145: `NFD(toCasefold(NFD(x)))` equal, with
  full case folding, statuses C and F of `CaseFolding.txt`), so
  `Team`, `team`, `TEAM` and a decomposed `Café` and a precomposed
  `café` are one name. A name is unique among the owner's groups under
  this comparison (ADR-0044). **Confirmed** (Lukas Kapferer, 2026-12-19, #139): the collapsing of white space,
  the 100 characters, the refused characters and the refused `"`.
- **Derived name:** the SHA-256 of a WebID, taken over the exact
  WebID string in UTF-8 (fragment included, nothing normalised),
  written as 64 lowercase hex digits, followed by `.ttl`.

## ACLs of the containers

The app folder, `<kp>.acl`:

```turtle
@prefix acl: <http://www.w3.org/ns/auth/acl#> .

<#owner> a acl:Authorization ;
  acl:agent <https://server.example/lukas/profile/card#me> ;
  acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read, acl:Write, acl:Control .
```

`owner/`, `grants/` and `role-views/` have no ACL of their own and
inherit it: only the owner lists or reads them.

`memory/.acl`: the owner block above, and one block for the owner's
agents (ADR-0005):

```turtle
<#agents> a acl:Authorization ;
  acl:agent <https://server.example/lukas/knowledge-pods/agents/default#id> ,
            <https://server.example/lukas/knowledge-pods/agents/0b7f3c2e-5a41-4d8e-9c16-2e8f7a4b9d03#id> ;
  acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read, acl:Write .
```

`settings/.acl`: the owner block, and the same agents block with
`acl:mode acl:Read` only.

When an agent of the owner is added or removed (specification 1.3,
step 8 of "Creating an agent", and "Removing an agent"), the owner
tool changes exactly these ACLs: the `#agents` block of `memory/.acl`,
the `#agents` block of `settings/.acl`, and the `#agents` block of
every topic container that has an ACL of its own (a topic with
readers). It reads each back.

Every ACL the owner tool writes names the owner with `acl:Control`:
ACLs are not merged, so an ACL without the owner locks the owner out
of the content (spike 1). The owner of the Pod can still read and
rewrite the ACL itself, since CSS lets the Pod's owner control its
ACLs (measured on CSS 7.3.0, 2026-11-23: 200 and 205); that is how the
owner tool repairs such an ACL (Errors).

## Topic containers and their ACL

A topic without readers has no ACL and inherits `memory/.acl`. A topic
with readers has an ACL of its own with these blocks, in this order
(ADR-0003, ADR-0005):

1. `#owner`: the owner, `acl:Read`, `acl:Write`, `acl:Control`;
2. `#agents`: the owner's agents, `acl:Read`, `acl:Write`, restating
   `memory/.acl`;
3. one block per group that reads the topic, `#group-<group>`: one
   `acl:agent` per WebID of the group document, `acl:Read`, and
   `rdfs:seeAlso` naming the group (the reference property of
   ADR-0003; CSS keeps it, spike 5);
4. `#individual`: the WebIDs of individual grants, `acl:Read`, without
   `rdfs:seeAlso`. Absent when there are none.

Every block has `acl:accessTo <./>` and `acl:default <./>`.

```turtle
@prefix acl: <http://www.w3.org/ns/auth/acl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .

<#owner> a acl:Authorization ;
  acl:agent <https://server.example/lukas/profile/card#me> ;
  acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read, acl:Write, acl:Control .
<#agents> a acl:Authorization ;
  acl:agent <https://server.example/lukas/knowledge-pods/agents/default#id> ;
  acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read, acl:Write .
<#group-team> a acl:Authorization ;
  acl:agent <https://server.example/amelia/profile/card#me> ,
            <https://server.example/amelia/knowledge-pods/agents/default#id> ;
  rdfs:seeAlso <../../owner/groups/team.ttl#group> ;
  acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read .
```

- A group without members keeps its block, without `acl:agent`
  (ADR-0003; grants nothing, spike 6).
- The owner tool identifies a group block by its `rdfs:seeAlso`, not by
  the fragment; the fragment is for people reading the ACL.
- Every write of an ACL is conditional on the version read
  (`If-Match`, ADR-0009); a missing ACL is written as specification
  1.5, "Sharing", says: its group blocks in full (ADR-0009; under the
  ADR-0078 those of the group grants `kp:granted`), its block
  for individual grants only through `kp share add` (ADR-0054).

## Group documents

`<kp>owner/groups/<group>.ttl`, readable by the owner only (inherited):

```turtle
@prefix vcard: <http://www.w3.org/2006/vcard/ns#> .
@prefix prov: <http://www.w3.org/ns/prov#> .

<#group> a vcard:Group ;
  vcard:fn "Team" ;
  vcard:hasMember <https://server.example/amelia/profile/card#me> ,
                  <https://server.example/amelia/knowledge-pods/agents/default#id> .

<https://server.example/amelia/knowledge-pods/agents/default#id>
  prov:actedOnBehalfOf <https://server.example/amelia/profile/card#me> .
```

- `vcard:hasMember` lists every WebID entered for the group: the
  person's own WebID and the agent of the chosen way of sharing
  (ADR-0006).
- For every agent among the members, one `prov:actedOnBehalfOf` names
  the person it belongs to, so that the owner tool shows people
  (ADR-0003), with the same term as the agent document
  (specification 1.3).
- `vcard:fn` is the name the owner gave the group, in the stored form
  of "Names".
- A group document is valid when it holds exactly one `<#group> a
  vcard:Group`, exactly one `vcard:fn` on it, a string that is a group
  name in its stored form ("Names") and that no other group document
  of the owner holds under the comparison there, `vcard:hasMember`
  only with IRIs, and for every member that is an agent exactly one
  `prov:actedOnBehalfOf` naming a member that is a person. A group
  document that is missing while the sharing record or a block names
  it, that cannot be read, or that is not valid makes the group
  invalid, and two group documents with the same name make both
  invalid; what follows is specification 1.5 ("Invalid groups";
  ADR-0044, invariant 3).

## The topic list

`<kp>settings/topics.ttl`, written by the owner tool, read by the
owner's agents:

```turtle
@prefix kp: <https://knowledge-pods.example/vocab#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .

<#health> a kp:Topic ; kp:topicIdentifier "health" ; rdfs:label "Health" .
<#food> a kp:Topic ; kp:topicIdentifier "food" ; rdfs:label "Food" .
```

- One `kp:Topic` per topic, with the fragment equal to its identifier,
  which `kp:topicIdentifier` also holds as a string. The term is not
  `kp:identifier`: in specification 1.1 `identifier` is the
  `urn:uuid:` IRI of an item, and one term has one kind of value.
- A topic is in the list if and only if its container exists in
  `memory/`, once a run of the owner tool is complete. In between, the
  order is that of ADR-0024, so that `always_ask` never names a topic
  missing from the list: adding creates the container, then the entry;
  removing deletes the container first, then the identifier from
  `always_ask`, then the entry; renaming enters the new name first and
  removes the old name last (ADR-0024, ADR-0041).
- A rename that is pending is recorded on the old topic with
  `kp:renamedTo`, naming the new one, from the first step of the
  rename to its last (ADR-0041):
  `<#health> a kp:Topic ; kp:topicIdentifier "health" ; kp:renamedTo <#medical> .`
  The memory server never chooses a topic that carries `kp:renamedTo`,
  and `promote` refuses it as a target. The term name `kp:renamedTo`:
  confirmed by Lukas on 2026-11-25.
- When a Pod is set up, the list holds the ten topics of ADR-0025.

## The list of shared topics

`<kp>settings/shared-topics.ttl` (ADR-0014):

```turtle
@prefix kp: <https://knowledge-pods.example/vocab#> .

<> kp:sharedTopic "project-x", "food" .

<#project-x> kp:readingGroupName "Team", "Design" ;
  kp:individualReaders 1 .
<#food> kp:readingGroupName "Family" ;
  kp:individualReaders 0 .
```

- It names topics and, per topic, the groups that read it by the names
  the owner gave them (`kp:readingGroupName`, the group document's
  `vcard:fn`) and the number of individual people who read it
  (`kp:individualReaders`, an `xsd:integer`). It names no member, no
  WebID and no handle (ADR-0044; before it, ADR-0014: "names
  topics, not readers").
- The fragment of each topic node is its identifier, as in the topic
  list. The memory server shows these entries in the confirmation
  question (specification 1.4); a topic without them is shown as
  "shared, readers not known".
- A topic is entered before the ACL that gives it readers is written,
  and removed only after the last reader is gone and the ACL was read
  back (ADR-0014).
- Each entry is written from the sharing record (below; ADR-0054, and
  for groups ADR-0078): `kp:readingGroupName` holds a
  group's name in the stored form of "Names". Which groups it names,
  what `kp:individualReaders` counts, and when the owner tool removes
  an entry's statements so that the topic reads as "readers not known"
  is specification 1.5 ("How an entry is kept" and "How an entry is
  kept, for groups").
- An entry is in this form when it holds either nothing (readers not
  known) or exactly one `kp:individualReaders`, a non-negative
  `xsd:integer`, and any number of `kp:readingGroupName`, each a string
  that is a group name in its stored form ("Names"), no two of them the
  same under the comparison there. An entry of another form is invalid
  for its own topic only: the question shows that topic as "shared,
  readers not known" (ADR-0044), and the rule below, for statements
  outside the form of the list, does not apply to it.
- If the memory server cannot read it, or finds any statement outside
  this form (a `kp:sharedTopic` that is not a topic identifier as a
  string on `<>`, another term, or readers of a topic the list does not
  name), it treats every topic as shared (ADR-0014).

## `privacy.md`

`<kp>settings/privacy.md`, content type `text/markdown`, format of
ADR-0024, written by the owner tool, read by the owner's agents.

## The preferences document (ADR-0039)

`<kp>settings/preferences.ttl`, written by the owner tool, read by the
owner's agents when a memory server starts. It holds the user settings
of specification 1.4, one triple each, all optional:

```turtle
@prefix kp: <https://knowledge-pods.example/vocab#> .

<> kp:recallReturnAllUpTo 30 ;
   kp:recallDefaultLimit 10 ;
   kp:recallMaxLimit 50 ;
   kp:recallMaxResultChars 8000 ;
   kp:classificationEndpoint <https://classifier.example/v1> ;
   kp:classificationModel "example-model-1" .
```

- Each value is an `xsd:integer` in the range of specification 1.4; a
  missing triple means its default.
- A document that cannot be read, cannot be parsed, or holds a value
  out of range means the defaults for all of them, reported as the
  warning `settings-defaults` (specification 1.4).
- `kp:classificationEndpoint` (an IRI) and `kp:classificationModel` (a
  string) repeat the start values of the same name. The owner tool
  writes both places together; the memory server compares them, and
  on a difference every topic counts as in `always_ask`, so every item
  for a topic others read is held back (ADR-0039, specification 1.4). They are not defaults: a missing one counts as a difference.
  `kp init` writes them from the start values; `kp config set`
  replaces one and keeps every other statement, though not the
  document's comments or prefixes, as it writes the document anew
  (specification 1.5).
- The other start values (the owner's WebID and Pod, the agent's
  name) and every secret never lie here; they lie on the machine
  (ADR-0039).

## Grant directories (ADR-0004)

One per agent WebID entered as a reader:
`<kp>grants/<sha256 of the agent WebID>.ttl` in the owner's Pod.

A WebID is hashed, and stored by the owner tool, in its normal form:
scheme and host in lower case, a default port removed, path and
fragment as written (RFC 3986, section 6.2.2). Otherwise
`https://Server.example/...` and `https://server.example/...`, one
WebID, give two names, and the reader finds nothing. Role views use
the same rule.

```turtle
@prefix kp: <https://knowledge-pods.example/vocab#> .

<> kp:grantedContainer
  <https://server.example/lukas/knowledge-pods/memory/project-x/> ,
  <https://server.example/lukas/knowledge-pods/memory/food/> .
```

Its ACL, `<name>.ttl.acl`:

```turtle
@prefix acl: <http://www.w3.org/ns/auth/acl#> .

<#owner> a acl:Authorization ;
  acl:agent <https://server.example/lukas/profile/card#me> ;
  acl:accessTo <./3f1a...e9.ttl> ;
  acl:mode acl:Read, acl:Write, acl:Control .
<#reader> a acl:Authorization ;
  acl:agent <https://server.example/amelia/knowledge-pods/agents/default#id> ,
            <https://server.example/amelia/profile/card#me> ;
  acl:accessTo <./3f1a...e9.ttl> ;
  acl:mode acl:Read .
```

- It names containers only, no groups and no other readers
  (ADR-0004).
- A reader's memory server finds it from the owner's Pod and its own
  agent WebID; the owner's Pod is named in the reader's source list
  (below, ADR-0055).
- A directory with no container left is deleted, not left empty. An
  agent without grants then gets 403 when signed in and 401 when not,
  since the missing document falls under the owner-only ACL of `<kp>`
  (measured on CSS 7.3.0, 2026-11-23). An existing directory answers
  the same to anyone who may not read it, so the answer does not show
  whether a document for a WebID exists.
- The reader's memory server reads 403 and 404 as "no grants in that
  Pod"; 401 counts as unreachable (specification 1.4). It is that
  server's answer and need not mean that the reader's sign-in failed:
  for a Pod on another server the reader does not sign in again for
  it (specification 1.3).
- The owner tool rewrites it with every change to groups or readers
  and compares it with the ACLs on every run (ADR-0009).
- A new directory is written before its ACL. Until then it falls under
  the owner-only ACL of `<kp>`, unless a hand edit gave `grants/` an
  ACL of its own, which then applies. A run stopped between the two
  writes leaves the reader without its directory. The ACL is therefore
  written where it is missing when a grant of a contact or of a valid
  group is completed, and on every run for each agent that such a grant,
  `granted`, lets read a topic. **Confirmed** (Amelia, 2026-12-28, review of PR #315): when
  the comparison of every run completes or compares a grant, it enters
  nothing in the directory of an agent that a hand edit ties to the
  owner; nor, for a group, of an agent that the group document ties to a
  person whom the topic's group block does not name, or when only other
  people have the agent in a contact grant or as default agent in the
  address book. While the address book is missing, not valid or cannot be
  read, that holds for every agent of a group that no contact grant
  names. The run reports the group and the topic, except for an agent
  tied to the owner. Whether the person of a group's agent is confirmed
  is not checked yet by the steps of `kp share add --group` and `kp group
  member add` themselves, also when a run completes a member addition
  after a yes.
- **Assumption** (agent, to confirm): an agent passed over this way keeps
  its access to the topic. Where the group document ties it to a contact
  with another default agent or none, that holds only while a person whom
  a contact grant or the address book names for the agent is a member of
  the group too; otherwise it counts as an old agent of that contact,
  which a run removes without this report (specification 1.5, "A changed
  default agent of a member").
- When a group, a member or an old agent loses a topic, when the
  comparison of every run takes a topic out of a directory, and when a
  topic is renamed, the person who reads the directory with the agent is
  the one whom the contact grants and the address book name for it
  (ADR-0087). The topic leaves the directory whomever a group document
  ties the agent to, the owner included. **Assumption** (agent, to
  confirm), the details: no group document says who reads the directory,
  also where contact grants and address book name nobody; where the
  agents of a group lose a topic, one directory that cannot be read or
  written holds back no other. Where contact grants and address book, or
  the one of them that can be used, name nobody but the owner for the
  agent, or more than one person, the directory's ACL stays as it is, so
  that a removal goes through and gives the directory no new reader;
  whoever that ACL lets read already, a person entered by hand or by an
  earlier run included, still sees the names of the topics left. A rename
  puts the new name in place of the old one in a directory that names the
  old one, and enters it in no other. `kp share remove --contact` and an
  addition of a contact taken back write the ACL for that contact.
- A directory's ACL that is there but differs, such as one edited by
  hand, is not compared or reported yet (#114); it is replaced when the
  directory is written again (**Assumption**, agent, to confirm: except
  where it stays as it is, above).

## Role views

One per contact to whom the owner shows a role:
`<kp>role-views/<sha256 of the contact's person WebID>.ttl` in the
owner's Pod (ADR-0007).

```turtle
@prefix kp: <https://knowledge-pods.example/vocab#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .

<> kp:roleAgent <https://server.example/lukas/knowledge-pods/agents/0b7f3c2e-5a41-4d8e-9c16-2e8f7a4b9d03#id> .
<https://server.example/lukas/knowledge-pods/agents/0b7f3c2e-5a41-4d8e-9c16-2e8f7a4b9d03#id>
  rdfs:label "Work: the knowledge-pods project" .
```

- `kp:roleAgent` lists the role agents this contact may see;
  `rdfs:label` says what each role stands for (ADR-0007). This is the
  only place that says it (specification 1.3).
- Its ACL is that of a grant directory with the contact's person
  WebID as the only reader: the contact's owner tool reads it, signed
  in as the person (ADR-0007).
- Nothing is shown by default: no role view exists for a contact
  until the owner shows a role.

## The sharing record

`<kp>owner/sharing.ttl`, readable by the owner only (ADR-0054; group grants: ADR-0078; specification 1.5, "Sharing"; part of #139):

```turtle
@prefix kp: <https://knowledge-pods.example/vocab#> .

<#g-5f0c9b1e> a kp:Grant ;
  kp:topic "food" ;
  kp:person <https://server.example/amelia/profile/card#me> ;
  kp:grantedAgent <https://server.example/amelia/knowledge-pods/agents/default#id> ;
  kp:grantState kp:granted .

<#g-9a3d2c71> a kp:Grant ;
  kp:topic "project-x" ;
  kp:group <groups/team.ttl#group> ;
  kp:grantState kp:adding .
```

- One `kp:Grant` per topic and contact the owner tool shares it with,
  and one per topic and group (ADR-0078); its fragment is
  free, unique in the document.
- A grant names exactly one of `kp:person` (a contact's grant) or
  `kp:group` (a group grant; ADR-0078): the `<#group>` of a group document in
  `<kp>owner/groups/`, written relative to the record, or, for a group
  of an organisation Pod, its absolute address (ADR-0080; specification
  [Project Pod and shared groups](project-pod.md), "A personal topic
  shared with an org group", not built until #289 point 16 and #284 are
  decided). A group grant
  names no member and has no `kp:grantedAgent`: its members are those
  of the group document (ADR-0009). Two grants for one topic and
  group, a grant with both terms or neither, or a `kp:group` that is
  no such address make the record invalid.
- `kp:topic` is a topic identifier; `kp:person` the contact's WebID
  as in the address book; `kp:grantedAgent` each agent of theirs the
  topic's ACL grants or is about to grant, a replaced default agent
  included until it is out of the ACL.
- `kp:grantState` is `kp:adding`, `kp:granted` or `kp:removing`.
- `kp:secondLookOwed true` (an `xsd:boolean`; ADR-0077) marks a grant `kp:adding`
  (of a contact, or of a group, ADR-0078)
  whose reader joined a review not finished and still owes the owner
  the second look (ADR-0077; specification 1.5, "A review that
  stopped"); absent otherwise. A grant in another state, or with any
  other value, makes the record invalid.
- `kp:keepPrivate` (ADR-0077), any number of times, names by
  its identifier (a lowercase `urn:uuid`, as an IRI) an item the owner
  answered keep private on that look whose move to `/memory/private/`
  has not finished; on a grant in any state. Any other value makes the
  record invalid.
- Only the owner tool writes it, with `If-Match`, or `If-None-Match: *`
  when it does not exist yet; no agent reads it. It
  names readers, which the list of shared topics never does
  (ADR-0044), and so lies in `owner/`, not in `settings/`.

## The address book

`<kp>owner/contacts.ttl`, readable by the owner only:

```turtle
@prefix vcard: <http://www.w3.org/2006/vcard/ns#> .
@prefix kp: <https://knowledge-pods.example/vocab#> .

<#amelia> a vcard:Individual ;
  vcard:fn "Amelia Example" ;
  vcard:nickname "amelia" ;
  vcard:url <https://server.example/amelia/profile/card#me> .

<https://server.example/amelia/profile/card#me>
  kp:defaultAgent <https://server.example/amelia/knowledge-pods/agents/default#id> .
```

- The fragment and `vcard:nickname` are the contact's handle, unique
  in the address book, with the characters of a topic identifier
  (ADR-0024).
- `vcard:url` is the person's WebID, entered once (ADR-0007).
- `kp:defaultAgent` is the default agent the owner confirmed when the
  contact was entered; it hangs on the person's WebID, as in
  specification 1.3. The owner tool compares it with the profile on
  every run (ADR-0009).
- For an individual grant, the owner tool knows which agent belongs to
  which person from here (the default agent) and, for a role agent,
  from the agent document, whose `prov:actedOnBehalfOf` names the
  person and is checked both ways (specification 1.3). The overview
  shows people this way (ADR-0006).

## The source list

`<kp>settings/sources.ttl`, readable by the owner and the owner's
agents, as the other documents of `settings/` (the **proposed**
ADR-0055; it amends ADR-0004). It names the Pods of others that the
owner's agents read from. The memory server reads it on every
`recall` (specification 1.4):

```turtle
@prefix kp: <https://knowledge-pods.example/vocab#> .

<> kp:source
  [ kp:sourceOwner <https://server.example/lukas/profile/card#me> ;
    kp:sourcePod <https://server.example/lukas/> ] ,
  [ kp:sourceOwner <https://other.example/amelia/profile/card#me> ;
    kp:sourcePod <https://other.example/amelia/> ;
    kp:sourceHandle "amelia" ] .
```

- One entry per contact the owner chose to read from and whose Pod
  the owner confirmed (specification 1.5, `kp contact add`); a contact
  the owner only shares with has none. `kp:sourceOwner`
  is the contact's WebID as in the address book, in the normal form of
  "Grant directories"; `kp:sourcePod` is the root of the contact's Pod,
  in the same normal form, ending with a slash. The app folder of that
  Pod is `<kp:sourcePod>knowledge-pods/` (ADR-0035).
- Of a Pod it names, only containers inside that Pod are read: the
  topic containers of its app folder that its grant directory lists
  ("Grant directories"). The memory server takes from each container
  the grant directory names only the last non-empty path segment, reads it only
  when it is a topic identifier, and builds the address it reads
  itself, as `<kp:sourcePod>knowledge-pods/memory/<topic>/`. A listed
  container must equal that address after parsing (with the parser of
  the signed-in fetch); a container in another form is skipped. Whatever else a grant
  directory names is not read.
- A Pod root is an `https:` address, `http:` only for a server on this
  machine, without a user name, a password, a query or a fragment: the
  rule of the `pod` start value (specification 1.5). The agent's
  signed-in requests go there. Its path holds no dot segment (`.` or
  `..`), no percent escape at all (`%2e`, `%2F`, `%61` and every
  other: the Solid server may read `%61melia` as `amelia`, and no real
  Pod root needs one), no backslash, no empty segment (`//`) and none
  of the characters the Solid server encodes otherwise (`;`, `:`,
  `+`, `@`).
  Its host ends with no dot and is no IP address, except a server on
  this machine, so that one server is not compared under two names.
  A server on this machine means exactly `localhost`, `127.0.0.1` and
  `[::1]`; any other IP address is refused. On this machine `localhost`, `127.0.0.1` and `[::1]` count as one
  host when Pod roots are compared, and the own Pod is compared in the
  spelling of the `pod` start value, so that a list naming
  `http://127.0.0.1:3000/amelia/` as someone else's Pod cannot bring
  the owner's own items back as theirs (specification 1.4,
  invariant 4).
  Other aliases of a host (a second name for the same server) are not
  caught: that is a limit of the comparison.
- At most 20 entries, so that what one `recall` reads stays bounded
  (specification 1.4; Lukas, 2026-12-06, #97). A list with more is
  unusable as a whole, and the owner tool refuses a 21st entry
  (specification 1.5, `contact-pod-invalid`).
- At most one entry per WebID. No Pod root of an entry lies inside
  another's or contains it, and none lies inside the owner's own Pod
  or contains it: compared in the normal form, by path prefix, not
  only for equality, after each address was parsed with the same URL
  parser that the signed-in fetch uses, so that the address compared
  is the address fetched.
- No entry names the owner: `kp:sourceOwner` is neither the owner's
  WebID nor an address inside the owner's Pod, so that no item of a
  foreign Pod comes back as the owner's own (ADR-0055).
- `kp:sourceOwner` is held to the same refused forms as a Pod root
  (beyond them it may carry a fragment, as a WebID does) and is
  parsed with the parser of the signed-in fetch before every
  comparison, with `localhost`, `127.0.0.1` and `[::1]` as one host
  and the owner's WebID in the spelling of the `webid` start value, so
  that two spellings of one WebID do not pass "at most one entry per
  WebID" and a path such as `/lukas/%2e%2e/amelia/` does
  not pass "names the owner".
- An entry carries no name. It may carry one `kp:sourceHandle`, the
  contact's handle as in the address book, by which the owner's agents
  name the person in what `recall` returns (the **proposed** ADR-0073;
  specification 1.4, "recall"): a plain string literal (no language
  tag, no other datatype) with the characters of a topic identifier
  (ADR-0024). A handle of another form, two in one entry, or the same
  handle in two entries make the list unusable, as any other statement
  out of this form does: the handle is printed unquoted into the text
  a model reads, and the same handle would name two people; this form keeps
  it from reading as a sentence or a quote. The address book itself
  stays unread by the agents (ADR-0007); the handle is the one word of
  it they learn.
- Only the owner tool writes it, with `If-Match`, or `If-None-Match: *`
  when it does not exist yet, and reads it back. `kp init` does not
  create it: a Pod without contacts has none.
- It decides nothing about access: what the agent may read in a Pod it
  names is decided by that Pod's grant directory and ACLs.

## Invariants

1. Every document of the framework lies in `<kp>` (ADR-0035).
2. Every ACL the owner tool writes names the owner with
   `acl:Control`.
3. No agent holds `acl:Control` anywhere, nor write access outside
   `memory/` (ADR-0005).
4. A topic is in `topics.ttl` exactly when its container exists,
   after every completed run of the owner tool (ADR-0009, ADR-0024).
5. A topic with readers is in `shared-topics.ttl`; a topic in the list
   may have no readers (out of date, holds back too much, ADR-0014).
6. A grant directory names exactly the containers whose ACL grants its
   agent `acl:Read`, after the owner tool's run (ADR-0004, ADR-0009),
   except for the agents a run passes over ("Grant directories").
7. Group blocks are identified by `rdfs:seeAlso`, and every group
   document is named by the blocks of the topics it reads, also when
   it has no members.
8. After every completed run of the owner tool, a topic's ACL has the
   block of every group whose grant for the topic in the sharing
   record is `kp:granted`, and no other group block, except every
   block the run left because the sharing record could not be read or
   was invalid (ADR-0078).

## Errors

| Situation | Behaviour |
|---|---|
| `shared-topics.ttl` cannot be read, or names a topic in another form | Memory server treats every topic as shared (ADR-0014) |
| `topics.ttl` cannot be read | No topic can be chosen, so `remember` holds the whole content back as one waiting item in `memory/private/`, as for an uncertain classification (ADR-0013, ADR-0014; specification 1.4) |
| `privacy.md` missing, unreadable or invalid | Every topic counts as in `always_ask`, reported as `privacy-unusable` (ADR-0024; specification 1.4) |
| `preferences.ttl` missing, unreadable or invalid | The defaults of specification 1.4, reported as `settings-defaults` |
| A topic name breaks the character rule | The owner tool refuses it |
| A topic ACL has no `#owner` block | The owner cannot read the items but can still rewrite the ACL; the owner tool rewrites it in full (ADR-0009) |
| `sources.ttl` is missing | The memory server reads no Pod of others; no warning, since a Pod without contacts has none (ADR-0055) |
| `sources.ttl` cannot be read, is no Turtle, holds more than 20 entries, or holds an entry outside its form (two entries for one WebID, Pod roots of which one lies inside another, a Pod root inside or around the owner's own Pod, a Pod root or a `kp:sourceOwner` not in the normal form or no address as above, with a dot segment, a percent escape, a backslash, an empty segment or one of `;`, `:`, `+`, `@` in its path, an entry that names the owner, a `kp:sourceHandle` that is no handle, two of them in one entry or one handle in two entries, a statement of another kind) | The memory server reads no Pod of others and every result of `recall` carries the warning `sources-unusable`: one entry it cannot trust makes the whole list unusable, as for the list of shared topics (ADR-0055). (specification 1.4, Warnings) |
| Grant directory answers 403 or 404 | The reader has no grants in that Pod |
| Grant directory answers 401 | The Pod is listed as unreachable (specification 1.4); the reader does not sign in again for the 401 of another server (specification 1.3) |
| A group block without `rdfs:seeAlso` and not `#individual` | The owner tool reports it and does not guess the group |
| A group document missing while a block or a grant names it, unreadable, or not valid ("Group documents"), or two with the same name | The group is invalid (specification 1.5, "Invalid groups"; for a grant naming it, ADR-0078) |
| A group block for a group the sharing record holds no grant of for that topic | A change made by hand (specification 1.5, "A group block without a grant"; ADR-0078) |
| `owner/sharing.ttl` missing while a topic ACL grants an individual reader or has a group block, unreadable, or invalid (an unknown state, two grants for one topic and contact or for one topic and group, a grant with both or neither of `kp:person` and `kp:group`, a `kp:secondLookOwed` or `kp:keepPrivate` not as above) | The owner tool fails closed: every topic with an individual reader or a group block becomes "readers not known", no command grants anything new, removals go on from the ACL (specification 1.5; ADR-0054; for groups ADR-0078) |

## Open points

- **Confirmed** (Lukas, 2026-11-29, review of the pull request of
  ADR-0055): the name `sources.ttl` and the terms
  `kp:source`, `kp:sourceOwner` and `kp:sourcePod`; entries as blank
  nodes, so that no handle reaches the agents (changed by the proposed
  ADR-0073: an entry may carry the handle); at most one entry per
  WebID, and the prefix rule for Pod roots against each other and the
  own Pod; the normal form and the address rule of a Pod root; a
  missing list is no warning, an unusable one is `sources-unusable`
  and reads no Pod of others (alternative, not taken: skip only the
  entry that is wrong); `kp init` does not create the list; the list
  read on every `recall`. Of these, "a missing list is no warning"
  was confirmed by him in his approval of the pull request. Decided in
  that approval: every percent escape and the characters `;`, `:`, `+`,
  `@` refused in a Pod root and in `kp:sourceOwner`, `kp:sourceOwner`
  parsed before every comparison, and `localhost`, `127.0.0.1` and
  `[::1]` as one host. Asked by him in the same review and added:
  the refused path forms of a Pod root, the comparison after parsing,
  the container address built from a topic identifier, and no entry
  that names the owner.

- Proposals of a new topic are kept nowhere in the Pod in the
  prototype; they stand only in the result of `remember` (ADR-0040; specification 1.4).
- **Confirmed** (Lukas and Amelia, 2026-11-24): the preferences
  document in Turtle with the four `kp:recall...` terms above, as for
  every document but `privacy.md`.
- The layout of a Project Pod and of an organisation Pod (stage 2 of
  ADR-0001, ADR-0079) is in the specification of the Project Pod
  (`project-pod.md`), with its own open points.
- Setting up a Pod in this layout is done by the owner tool, which
  writes every ACL (ADR-0009): the app folder, `memory/`, `settings/`,
  `agents/` and their ACLs, the default topics, an empty list of
  shared topics, the `privacy.md` template and the preferences
  document with the defaults, in that order (task 2.0
  of the plan, decided by Lukas on 2026-11-22). The command is
  specification 1.5; the library function is `setUpPod` of the owner
  tool.

## Verified

Built as one Pod in this layout on CSS 7.3.0 in memory
(`memory-pod.json`) by Amelia on 2026-11-23, review of PR #84:

- The app folder is closed; a grant directory with its own ACL and a
  topic with a group block work: the reader reads the shared topic
  (200), another account does not (403), and the reader can neither
  read the group document nor list `memory/` (403).
- A relative `rdfs:seeAlso` (`<../../owner/groups/team.ttl#group>`) is
  kept as written: PUT 201, read back unchanged.
- An existing and a missing grant directory answer the same to anyone
  who may not read them (403 signed in, 401 not). Role views have the
  same ACL form, which answers the "Not verified" point of ADR-0007 for
  the local server.
- A topic ACL without the owner: the owner loses the items (403) but
  still reads and rewrites the ACL (200, 205).

## Not verified

- The same on the hosted server (#70).

## Links

- ADR-0002, 0003, 0004, 0005, 0006, 0007, 0009, 0014, 0024, 0025,
  0030, 0035, 0039, 0040, 0044, 0054, 0077, 0078
- Specifications 1.1 (items, PR #83), 1.3 (agents, PR #82) and 1.4
  (settings, PR #100)
- Spikes in `spikes/css/` (1, 2, 5, 6, 7)
- WAC: https://solid.github.io/web-access-control-spec/
- vCard ontology: https://www.w3.org/TR/vcard-rdf/
