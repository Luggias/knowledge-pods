---
summary: Anyone creates a Project Pod with the owner tool on a server the team chooses and becomes its first owner; nobody signs in as the project in daily work, and only the creator holds the account's credentials, for setup and recovery; a member's items stay when the member leaves; a member replaces and withdraws only their own items, each by a new item; contradicting items both stay and recall returns both, the newer first; only owners delete for good, an item in the middle of a chain with its earlier versions.
read_when:
  - Creating a Project Pod, or handling its credentials.
  - A member joins or leaves a Project Pod.
  - Writing, replacing, withdrawing or deleting items in a Project Pod, or reading contradicting items there.
---

# 0081. Lifecycle and write rules of a Project Pod

- Status: accepted
- Date: 2026-12-19
- Deciders: Lukas Kapferer
- Issue: #36 (questions 1, 2 and 4), #10

## Context and problem statement

ADR-0001 makes a dedicated, append-only Project Pod the place of team
memory after the prototype, and ADR-0079 says who its members and
owners are. Still open are how a Project Pod comes into being, who
holds its credentials, what happens to a member's items when the
member leaves (#36), and the write rules that an append-only Pod
leaves open: who may replace whose item, what holds when two valid
items contradict each other, and how an author takes back an item they
cannot remove (ADR-0001, ADR-0016, #10).

## Decision drivers

- No single member owns the team's memory (ADR-0001)
- Owners act under their own WebIDs; no shared secret (ADR-0003
  rejected a group WebID with shared credentials)
- What a model decides must be reversible; content is never
  overwritten (ADR-0016)
- A member's agent never changes memory of another person (ADR-0016)
- Private data written by mistake can be removed for good
- Effort after the prototype; no live users, no migration

## Considered options

Q1. Who creates a Project Pod:

1. Anyone, with the owner tool, on a Solid server the team chooses;
   the creator is the first owner
2. Only an organisation, from its organisation Pod

Q2. Who holds the credentials of the Project Pod's account:

1. Only its creator, for setup and recovery; nobody signs in as the
   project in daily work, owners act with their own WebIDs
2. All owners share them

Q3. What happens to a member's items when the member leaves:

1. They stay, with the author named; before leaving, the member can
   withdraw them
2. They are removed

Q4. Who may replace whose item:

1. A member replaces only their own items; others add a new item that
   says the fact changed
2. Any member replaces any item

Q5. What holds when two valid items contradict each other:

1. Both stay; `recall` returns both with author and date, the newer
   first, and the model points out the contradiction
2. The newer one replaces the older one automatically

Q6. How an item is taken back:

1. Its author withdraws it by a new item, which is an append; only
   owners delete for good
2. Only owners withdraw or delete

Q7. What happens to the earlier versions when an owner deletes an item
in the middle of a chain in a Project Pod, where only their author can
withdraw them:

1. The owner tool deletes them as well
2. The owner tool shows them and asks whether to delete them too

## Decision outcome

Chosen: Option 1 for every question. The maintainer Lukas Kapferer
chose these on 2026-12-19 and confirmed the rules below that follow
from them.

Lifecycle:

- Anyone can create a Project Pod with the owner tool, on a Solid
  server the team chooses. The person who creates it is its first
  owner (ADR-0079).
- Nobody signs in as the project in daily work. Owners act with their
  own WebIDs (ADR-0079, ADR-0009). The credentials of the Project Pod's
  account on its Solid server are held only by its creator, and used
  only for setup and recovery.
- When a member leaves, their items stay, with the author named,
  because the team owns them (ADR-0001). Before leaving, the member can
  withdraw their items.

Write rules:

- The author of an item, for these rules, is the person whose agent or
  own WebID wrote it; the item itself names the agent or the person's
  own WebID (ADR-0011, ADR-0030).
- A member replaces only their own items (ADR-0016). A `supersedes`
  link in an item of one person to an item of another person has no
  effect. A member who knows that someone else's fact changed adds a
  new item that says so.
- When two valid items contradict each other, both stay. `recall`
  returns both, each with author and date, the newer first, and the
  model points out the contradiction.
- The author takes an item back by withdrawing it. In the Project Pod,
  where an item cannot be changed (ADR-0001), the withdrawal is a new
  item that names the withdrawn one; it is an append. A withdrawal by
  anyone but the author has no effect. A withdrawn item is no longer
  returned by `recall`.
- Only owners delete an item for good, through the owner tool, for
  emergencies such as private data shared by mistake. When the item
  stands in the middle of a chain, the owner tool deletes the earlier
  versions as well, since they would become valid again and the owner
  cannot withdraw them; when it is a withdrawal, it deletes the
  withdrawn item with it, and that item's earlier versions, for the
  same reason. The owner tool shows what it deletes before it does.
- Whether an item replaces or withdraws another is worked out when it
  is read, from the authors of both; the Solid server cannot check it,
  since `acl:Append` lets every contributor add any item.
- These rules answer the open points of ADR-0001 on who may replace
  whose item, on contradictions and on deletion, and the open points
  of ADR-0016 for the Project Pod.

### Consequences

- Good: no shared secret; every action in the Project Pod is made
  under the WebID of the person who made it.
- Good: the team's memory survives a member who leaves, and still
  names who wrote what.
- Good: a member's agent that follows these rules does not make
  another person's item invalid; a wrong replacement is undone by its
  own author.
- Good: a contradiction is shown, not resolved by a model's estimate
  of which fact holds.
- Bad: the creator holds the account's credentials, a power over the
  Pod the other owners do not have (Limits).
- Bad: items of a member who left stay unless they withdrew them
  first; a member who leaves in a hurry leaves everything.
- Bad: two contradicting items stand until their authors act; a reader
  sees both.
- Bad: whether a replacement or a withdrawal counts is decided by the
  reader's software, not by the Solid server.

### Limits

- Deleting an item in the middle of a chain also deletes the earlier
  versions, harmless ones included; an owner who wants to keep one has
  to ask its author to write it again.
- The creator, holding the credentials of the Project Pod's account,
  can act outside every rule of ADR-0079 and this ADR, for example
  change the Pod's owners on the server or delete every item and
  container. On Community Solid Server that account keeps the Pod's
  list of owners on the server, by default the WebID made with the
  Pod, the Project Pod's own (ADR-0001), and can change it; every
  listed owner always gets `acl:Control` back, and whoever holds the
  account can sign in as the Project Pod's WebID. The other owners
  cannot take that away. Shared credentials among the owners were
  rejected because they are less secure (see Q2, Option 2).
- "The newer first" orders by the date an item carries, which comes
  from the author's machine and is not reliably comparable across
  members (ADR-0001, #10).
- That the model points out a contradiction is a soft guardrail.
- A withdrawal hides an item from `recall`; the item still lies in the
  Pod, readable by every member who reads the container, until an
  owner deletes it.
- A withdrawal made before leaving counts only while a reader can map
  the withdrawing agent to the author; after the member has left this
  may fail (Open points).
- The author an item names is written by its writer (ADR-0011); under
  `acl:Append` the Solid server records no creator. A contributor or
  an agent can therefore add an item that claims another person as
  author and replaces or withdraws that person's item. The rules above
  hold against members who follow them, not against one who forges an
  author (Open points).
- Deleting a withdrawal also deletes the item it names, and deleting
  an item in the middle of a chain its earlier versions. A mistaken or
  forged withdrawal therefore cannot be undone by deleting it, and a
  forged withdrawal, or a forged replacement in the middle of a chain,
  steers what the owner tool deletes (Open points, forged authorship).
- An agent holds `acl:Append` in the Project Pod, so a misled agent
  can add a withdrawal of its own person's item; the Solid server does
  not stop it (ADR-0016 keeps withdrawing with the owner tool; Open
  points).
- `recall` ranks by relevance (ADR-0036) and does not detect a
  contradiction; how "the newer first" combines with that ranking is
  open (Open points).
- In the Project Pod a withdrawal cannot be edited; whether a mistaken
  one can be withdrawn in turn is open (Open points).

### Later steps

- Owners configure such rules per project, for example who may replace
  or withdraw which items, or whether a write needs a confirmation. Not
  decided; condition: a project whose needs the rules above do not
  meet (#10).

### Open points

- Whether the same rules hold for an organisation Pod: who creates it
  and who holds its credentials (#289, point 13).
- Whether the user can have an item withdrawn from the conversation,
  with a confirmation; this point of #10 is not answered here (#10).
- How a reader tells forged authorship: for example one container per
  member that only that member may append to, so that the Solid server
  vouches for the author, or only items written under the person's own
  WebID counting for a withdrawal (#10).
- How a reader maps an agent to its person, when members may not read
  the member list (ADR-0079, Open points), including after the author
  has left, when nothing in the Project Pod lists their WebIDs any
  more; until then a withdrawal made before leaving may stop counting
  (#10).
- With which tool and under which WebID a withdrawal is written: the
  owner tool under the person's own WebID, as ADR-0016 has it for a
  personal Pod, or also the memory server (#10).
- How "the newer first" is ordered within `recall`'s relevance ranking
  (ADR-0036) (#10).
- Whether a mistaken withdrawal can be withdrawn in turn (#10).
- What happens when the creator leaves the team or hands over the
  account's credentials (#289, point 14).

## Pros and cons of the options

### Q1, Option 1: anyone creates it (chosen)

- Good: no organisation needed; a team on any server can start one.
- Bad: nothing stops two Project Pods for the same project.

### Q1, Option 2: only an organisation

- Good: one place knows every Project Pod of the organisation.
- Bad: a project without an organisation cannot have one.

### Q2, Option 1: only the creator holds the credentials (chosen)

- Good: no shared secret; one person, known to all, for setup and
  recovery.
- Bad: that person holds a power the other owners lack.

### Q2, Option 2: all owners share them

- Good: no single person holds more power than the other owners.
- Bad: less secure: one leak exposes the Pod; nothing tells which
  owner acted; removing an owner means new credentials for all
  (ADR-0003 rejected a group WebID with shared credentials for this).

### Q3, Option 1: items stay (chosen)

- Good: the team owns what was given to it (ADR-0001); its memory does
  not lose facts when people change.
- Bad: a member cannot take their items with them, only withdraw them
  before leaving.

### Q3, Option 2: items are removed

- Good: a member's contributions leave with them.
- Bad: the team loses facts it relies on; contradicts ADR-0001's "the
  team owns them".

### Q4, Option 1: own items only (chosen)

- Good: matches ADR-0016; no agent can make another person's item
  invalid.
- Bad: an outdated item of a member who is away stays valid next to
  the new one.

### Q4, Option 2: any member replaces any item

- Good: the team keeps its memory current without waiting for the
  author.
- Bad: one member's agent, misled or wrong, can make everyone's items
  invalid; against ADR-0016.

### Q5, Option 1: both stay, the newer first (chosen)

- Good: nothing is decided by an estimate; the reader sees both.
- Bad: the order rests on dates from different machines.

### Q5, Option 2: the newer replaces the older

- Good: one answer for the reader.
- Bad: a replacement of another person's item (against Q4); a wrong
  date decides which fact holds.

### Q6, Option 1: the author withdraws, owners delete (chosen)

- Good: an author can take back a mistake without an owner; deleting
  for good stays an emergency.
- Bad: a withdrawn item still lies in the Pod until an owner deletes
  it.

### Q6, Option 2: only owners withdraw or delete

- Good: one kind of person changes what is valid.
- Bad: an author depends on an owner to take back their own mistake.

### Q7, Option 1: delete them as well (chosen)

- Good: a delete for an emergency cannot bring private data back
  through an earlier version.
- Bad: harmless earlier versions go too.
- Bad: deleting a forged or mistaken withdrawal takes the real item it
  names with it; deleting a forged replacement in the middle of a chain
  takes the real earlier versions.

### Q7, Option 2: ask

- Good: the owner keeps what is harmless, and can delete a forged
  withdrawal without losing the item it names.
- Bad: one more question in an emergency; an owner who keeps the wrong
  version brings the data back.

## Amended rules

This ADR amends ADR-0016 for the Project Pod. It replaces
these rules there:

- "The owner tool therefore shows the chain; by default it deletes the
  earlier versions as well, and otherwise it withdraws them." Now, in
  a Project Pod: it shows the chain and always deletes them (Write
  rules).
- "Withdrawing marks an item as no longer valid (`invalidatedAt`) and
  leaves it where it is. It changes no content. The owner does it in
  the owner tool." Now, in a Project Pod: the author withdraws an item
  by a new item that names it (Write rules). That needs a link
  ADR-0011's item format does not have yet; how it is added is open
  (#10).
- "Only the owner's own items are replaced." Now, in a Project Pod:
  only the author's own items, the author being a person (Write
  rules).

## Links

- Amends ADR-0016 (write rules in the Project Pod)
- ADR-0001 (Project Pod, append-only), ADR-0003 (shared credentials
  rejected), ADR-0009 (owner tool), ADR-0011 and ADR-0030 (provenance),
  ADR-0016 (replace, never overwrite; withdraw and delete), ADR-0017
  (retrieval), ADR-0036 (ranking in `recall`), ADR-0079 (members and
  owners)
- Issues #36 (lifecycle of the Project Pod), #10 (write rules)
