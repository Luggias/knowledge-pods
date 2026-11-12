---
summary: Two people become contacts through an invitation link that carries a one-time code, opened by the invited person's own owner tool and confirmed on both sides; the roles of a person are not public but shown per contact in a role view that the person chooses when accepting; the public profile names the default agent and the contact agent only; the owner tool has to work as a web app and as a locally deployed app.
read_when:
  - Building the address book, adding or removing a contact, or an invitation.
  - Deciding what a profile shows publicly, or who sees which roles of a person.
  - Building the owner interface or choosing how it is deployed (web app, local app).
---

# 0009. Contacts by invitation, roles shown per contact

- Status: proposed
- Date: 2026-11-12
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: none yet

## Context and problem statement

The inbox of the contact agent has one container per contact
(ADR-0008). A contact can therefore only send a message once the
receiver confirmed them as a contact. Nothing said how two people
become contacts of each other: a request from someone who is not yet a
contact is refused by the Solid server, and it cannot be made through
the system, because that needs the container that does not exist yet.

ADR-0007 puts the list of a person's agents, with the role each one
stands for, into the public profile. Which areas of life a person
keeps apart is itself information whose appropriateness depends on who
asks. A design that claims contextual integrity should not publish it
to everyone.

Both questions meet at the moment two people become contacts.

## Decision drivers

- Contacts on both sides, without a step that one side can forget
- No central service and no place that everyone may write to
- No link that signs anyone in: a link read from a message is
  untrusted
- What a person shows of their roles is decided per relationship
- The owner tool has to work as a web app and as a locally deployed
  app that may use a local browser (Lukas, 2026-11-12)

## Considered options

How two people become contacts:

1. Both enter each other by hand; the owner tool shows whether the
   contact is one-sided or mutual
2. A container for contact requests that every signed-in WebID may
   append to, read by the person only
3. An invitation link with a one-time code

Who sees the roles of a person:

1. Everyone: the public profile lists all agents with their roles
2. Contacts only, the same list for every contact
3. Contacts only, chosen per contact

## Decision outcome

Chosen: an invitation link with a one-time code, and roles shown per
contact. Like the rest of ADR-0008 the invitation is built after the
core prototype. Roles shown per contact hold from the prototype on.

### The invitation

1. Lukas starts an invitation in his owner tool. It creates a
   container with an address that cannot be guessed in his Pod, with
   `acl:Append` for every signed-in WebID, and builds a link from it.
2. The link carries data only: Lukas's WebID, the WebID of his contact
   agent and the address of that container. The address is the
   one-time code. Lukas sends the link to Amelia over any channel.
3. Amelia opens the link in her own owner tool, where she is signed in
   as herself already. Her owner tool loads Lukas's profile and shows
   who is asking.
4. She confirms and chooses which of her roles Lukas may see. Her
   owner tool enters Lukas in her address book, creates his container
   in her inbox, writes his role view (below) and appends her answer
   to the container of the invitation: her WebID and the WebID of her
   contact agent.
5. Lukas's owner tool shows which WebID accepted. He confirms that
   this is the person he invited and chooses which of his roles she
   may see. His owner tool enters her in his address book, creates her
   container in his inbox, writes her role view and removes the
   container of the invitation.

Rules:

- The code is a permission that Lukas gives and that holds in his Pod
  only: whoever presents it may leave one answer. It is not a sign-in.
  Nothing in a link signs a person in or carries a token for their
  identity; a person signs in to their own Pod and nowhere else.
- The link is opened by the invited person's own owner tool. A page
  served by the inviting side is never where a person confirms or
  signs in.
- Both people confirm, each in their own owner tool. No agent takes
  part; the contact agent reads nothing of an invitation.
- An invitation ends when it is used and after a period the inviting
  person sets.
- Because the link carries data only, it works whether the owner tool
  is a web app or a local app. How a link reaches a local app (a link
  scheme of its own, or pasting it) belongs to #25.

### Role views

- The public profile names the default agent and, once that stage is
  built, the contact agent. It lists no role agents and no roles.
- For every contact the owner tool writes one role view: a document in
  the owner's Pod that lists the role agents this contact may see,
  each with what the role stands for. Only that contact can read it.
  Its address follows from the contact's WebID, as with the grant
  directory (ADR-0002).
- Nothing is preselected except the default agent, which every contact
  sees through the profile. The owner can change a role view at any
  time in the owner tool.
- Sharing in one role (ADR-0007) therefore needs the reader to have
  shown that role to the owner. With a person who is not a contact, or
  who showed no role, an owner shares in every role.
- The check of ADR-0008 changes accordingly: an agent WebID named in
  an answer is entered only if the public profile or the role view
  shown to the owner lists it.
- A role request (ADR-0008) is made when the owner finds no fitting
  role among those shown. The answer "use this existing role" shows
  that role to the asking contact; like every answer it needs the
  confirmation of the person whose role it is.
- In the prototype there are no invitations. Two people exchange
  WebIDs outside the system and enter each other by hand, and each
  chooses in the owner tool which roles the other sees.

### The owner tool as web app and as local app

- The owner tool has to work in both forms. Nothing in this ADR or in
  ADR-0008 may depend on one of them.
- What differs between the forms is recorded for #25 and not decided
  here: who serves a web app and whom its users therefore trust; how
  a web app hands the credentials of the agents to the machine the
  memory server and the contact agent run on; how a local app opens a
  link.
- A local app that shows its interface in a browser on the user's own
  machine counts as a local app.

### Consequences

- Good: contacts are mutual from the first step, and neither side has
  a place that everyone may write to for longer than an invitation
  lasts.
- Good: which roles a person has is no longer public. Showing a role
  is a decision per relationship, like sharing memory.
- Good: no central service. The link points into one Pod, the answer
  lies there, and the state is kept in two Pods.
- Bad: less is hidden than it seems. To our knowledge a Solid server
  has to read the WebID document of an agent that signs in, so the
  document of a role agent stays readable. Hidden are the list and
  what a role stands for, not that the WebID exists. Not checked
  against the Solid-OIDC specification yet.
- Bad: the WebID of a role agent appears as the author of the items it
  wrote (ADR-0004). Whoever may read such an item sees it.
- Bad: sharing in one role needs a contact. Without one only "every
  role" is possible.
- Bad: one more document with an ACL per contact, to be kept up to
  date when a role is added, renamed or removed.
- Bad: more to decide: for every new contact and every new role, who
  sees it.
- Bad: taking a role out of a role view works for the future only. A
  grant another owner made to that role agent stays until that owner
  removes it.
- Bad: a link can be intercepted or passed on. Whoever redeems it can
  leave one answer, which the inviting person sees with its WebID and
  refuses. A contact can only send structured requests (ADR-0008), so
  a wrong confirmation costs little, and it can be undone by removing
  the contact.
- Bad: WAC has no right that can be used once. The one-time code is
  the secrecy of an address; that a container which every signed-in
  WebID may append to behaves as assumed is to verify on the chosen
  server (#12).
- Bad: an answer in the container of the invitation does not prove
  its sender, since every signed-in WebID may append there. Accepted:
  the inviting person confirms the WebID, and the container for
  messages is created for that WebID's contact agent, so someone who
  named a wrong WebID gains nothing.
- Open: whether removing a contact tells the other side, and what
  happens to grants and role views then.
- Open: how long an invitation lasts by default.

## Pros and cons of the options

### Contacts: both by hand

- Good: nothing new to build beyond showing the state.
- Bad: two steps on two sides; a contact stays one-sided when one
  person forgets, and the system offers no way to ask.

### Contacts: a container for contact requests

- Good: first contact through the system.
- Bad: a place every signed-in WebID may write to, for good; unwanted
  requests; the sender is not proven there.

### Contacts: an invitation link with a one-time code

- Good: one step for both sides; open for writing only while an
  invitation lasts; fits how a WebID is passed on anyway.
- Bad: a mechanism of its own; the link has to reach the right person.

### Roles: public

- Good: simplest; an owner can share in one role with anyone.
- Bad: publishes which areas of life a person keeps apart.

### Roles: contacts only, the same list for every contact

- Good: one protected document instead of one per contact.
- Bad: a colleague sees the same roles as a family member.

### Roles: contacts only, chosen per contact

- Good: showing a role follows the relationship.
- Bad: one document per contact and more decisions; see Consequences.

## Links

- Related issues: #25 (owner interface and CLI), #32 (discovery), #12
  (Solid server)
- ADR-0002 (grant directory, same pattern of an address that follows
  from a WebID), ADR-0007 (default agent and role agents, address
  book), ADR-0008 (contact agent, inbox per contact, role requests)
- Solid-OIDC: https://solidproject.org/TR/oidc
