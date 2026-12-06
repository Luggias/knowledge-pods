---
summary: Everything the framework keeps in a Pod lies in one folder, /knowledge-pods/, grouped inside by who may read it (memory, settings, owner, grants, role views, agents); every path written as /memory/... in the ADRs is relative to that folder; amends ADR-0002 and ADR-0005.
read_when:
  - Writing or reading any path in a Pod, or specifying the Pod layout (specification 1.2).
  - Creating an agent WebID, a container or an ACL.
  - Deciding where a new document of the framework lies.
---

# 0035. One app folder, grouped by access

- Status: accepted, amended by ADR-0055
- Date: 2026-11-22
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: none; raised while drafting specification 1.2

## Context and problem statement

The ADRs place items under `/memory/` at the root of the Pod (ADR-0002,
ADR-0005) and name other documents without a place: `privacy.md`, the
topic list, the list of shared topics, group documents, grant
directories, role views, the address book and agent WebID documents.
A Pod is shared by every Solid application its owner uses, so generic
names at the root (`/memory/`, `/settings/`, `/agents/`) can collide
with another application's. Access in WAC is mostly inherited per
container (`acl:default`); where documents lie therefore decides how
many ACLs have to be right. Agent WebIDs end up in other people's
ACLs, group documents and grant directories, and in every item an
agent writes, so where they lie is hard to change later.

## Decision drivers

- No collision with other applications in the same Pod
- As few ACLs of our own as possible, each inherited by a container
- Identifiers that never have to move (agent WebIDs above all)
- Export, backup and removal of everything of ours in one place
- Effort this week: accepted ADRs and open specifications change paths

## Considered options

Where the documents start:

1. At the root of the Pod
2. In one folder of the application, `/knowledge-pods/`
3. The same with a short name, `/kp/`

How they are grouped:

A. By who may read them: one container per kind of access
B. One container or file per kind of document

## Decision outcome

Chosen options: "Option 2" with "Option A", because a folder of our own
removes collisions and lets every identifier be fixed once, and
grouping by access lets one inherited ACL per container carry the
rules of ADR-0005.

The folder:

- Everything the framework keeps in a Pod lies in `/knowledge-pods/`.
- Every path the ADRs write as `/memory/...`, `/memory/private/` or
  `/memory/<topic>/` is relative to it: `/memory/health/` is
  `<pod>knowledge-pods/memory/health/`.
- The folder's ACL grants the owner `acl:Read`, `acl:Write` and
  `acl:Control` with `acl:default`, and nobody else anything. A
  container inside without an ACL of its own is therefore readable by
  the owner only.

Inside, grouped by who may read:

| Container | Holds | Who reads | Who writes |
|---|---|---|---|
| `memory/` | Topic containers and `private/` (ADR-0002) | The owner's agents; readers of a topic per its own ACL (ADR-0003) | The owner's agents (ADR-0005) |
| `settings/` | `privacy.md`, the topic list, the list of shared topics, the preferences (ADR-0039); amended by ADR-0055: and the source list | The owner's agents (ADR-0005, ADR-0014) | The owner tool |
| `owner/` | Group documents, the address book | The owner only (ADR-0003, ADR-0007) | The owner tool |
| `grants/` | One grant directory per reading agent (ADR-0004) | Each document: that agent and its person | The owner tool |
| `role-views/` | One role view per contact (ADR-0007) | Each document: that contact | The owner tool |
| `agents/` | WebID documents of the owner's agents | Each document: everyone (ADR-0007, Limits); the listing of the container: the owner only, so that the list of role agents stays hidden (specification 1.3) | The owner tool |

- File names, formats and the address scheme of grant directories and
  role views belong to specification 1.2.

Replaced rules of ADR-0002 (amended):

> - `/memory/<topic>/` per topic, for example `/memory/health/`,
>   `/memory/food/`, `/memory/project-x/`.
> - `/memory/private/` for items that nobody else is to read.

now: the same paths, relative to `/knowledge-pods/`.

Replaced rule of ADR-0005 (amended):

> `/memory/` carries an ACL that grants access to the owner and to the
> owner's agents and to nobody else, with `acl:default`.

now: `/knowledge-pods/memory/` carries that ACL.

### Consequences

- Good: no collision with another application's `/memory/` or
  `/agents/`; everything of ours can be exported or removed as one
  folder.
- Good: a container we forget to give an ACL is closed, not open.
- Good: three containers (`memory/`, `settings/`, `owner/`) carry the
  access rules of ADR-0005 by inheritance; only grant directories and
  role views need an ACL per document.
- Good: agent WebIDs and item addresses are fixed before any exist in
  other people's documents.
- Bad: longer paths in items, WebIDs, examples and logs.
- Bad: ADR examples (ADR-0003, ADR-0011, ADR-0030) and specifications
  1.1 and 1.3 change their paths; ADR-0002 and ADR-0005 are amended.
- Bad: the folder name is fixed by convention; a reader derives the
  address of its grant directory from it (ADR-0004), so it cannot be
  chosen per Pod.

### Limits

- The folder name is a convention of this framework, not a Solid
  standard. Another application finds our data only by knowing it, or
  later through a type index.

### Later steps

- Register the containers in the owner's type index, so that other
  Solid applications can discover them. Condition: after the
  prototype, together with discovery beyond the grant directory (#32).

## Pros and cons of the options

### Option 1: At the root

- Good: short paths; matches the ADR examples as written; no ADR
  changes.
- Bad: generic names that another application in the same Pod may
  use; our data spread over five or more containers among others';
  moving later breaks agent WebIDs in other people's ACLs, group
  documents and items.

### Option 2: `/knowledge-pods/`

- Good: no collision; one folder to export or remove; one umbrella
  ACL closed by default; a name that says whose data it is.
- Bad: longer paths; amends two accepted ADRs and changes examples.

### Option 3: `/kp/`

- Good: as Option 2 with shorter paths.
- Bad: a short name is more likely to collide, and says nothing to a
  person browsing the Pod.

### Option A: Grouped by access

- Good: one inherited ACL per container; access follows the folder
  structure, so a document is protected by where it lies.
- Bad: documents of one subject can lie apart (the list of shared
  topics in `settings/`, the groups in `owner/`).

### Option B: One container or file per kind

- Good: matches the ADR examples (`/groups/family.ttl`) literally.
- Bad: about seven ACLs of their own; each one forgotten or wrong is a
  gap, since a file without an ACL inherits the one above.

## Links

- Amended by ADR-0055 (`settings/` also holds the source list)
- Amends ADR-0002 (layout) and ADR-0005 (ACL of `/memory/`)
- ADR-0003 (group documents), ADR-0004 (grant directory),
  ADR-0007 (role views, agent documents), ADR-0014 (list of shared
  topics), ADR-0024 (`privacy.md`)
- Specifications 1.1 (PR #83), 1.2 (to be written), 1.3 (PR #82)
- Solid Application Interoperability: https://solid.github.io/data-interoperability-panel/specification/
- Type indexes: https://solid.github.io/type-indexes/
