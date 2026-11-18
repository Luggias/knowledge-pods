---
summary: After the prototype two people become contacts of each other through an invitation link that carries a one-time code; the link holds data only, is opened by the invited person's own owner tool and is confirmed on both sides; no link ever signs anyone in.
read_when:
  - Building an invitation, or anything that makes two people contacts of each other.
  - Putting anything into a link that is sent to another person.
  - Deciding where a person confirms or signs in.
---

# 0019. Contacts by invitation

- Status: proposed
- Date: 2026-11-15
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #42

## Context and problem statement

A contact agent can send a message to another user only after that
user confirmed its owner as a contact, because the inbox has one
container per contact (ADR-0018). A request from someone who is not
yet a contact is refused by the Solid server, and it cannot be made
through the inbox, because that needs the container that does not
exist yet. In the prototype two people enter each other by hand
(ADR-0007); one of them can forget, and the other sees only a refusal.

## Decision drivers

- Contacts on both sides, without a step that one side can forget
- No central service and no place that everyone may write to for good
- No link that signs anyone in: a link read from a message is
  untrusted
- Works whether the owner tool is a web app or a local app (ADR-0009)

## Considered options

1. Both enter each other by hand; the owner tool shows whether a
   contact is one-sided or mutual
2. A container for contact requests that every signed-in WebID may
   append to, read by the person only
3. An invitation link with a one-time code

## Decision outcome

Chosen option: "Option 3". It is built after the core prototype; until
then contacts are entered by hand (ADR-0007).

The invitation, step by step:

1. Lukas starts an invitation in his owner tool. It creates a
   container with an address that cannot be guessed in his Pod, with
   `acl:Append` for every signed-in WebID on the container itself,
   never inherited by what lies in it (as in ADR-0018), and builds a
   link from it.
2. The link carries data only: Lukas's WebID, the WebID of his contact
   agent and the address of that container. The address is the
   one-time code. Lukas sends the link to Amelia over any channel.
3. Amelia opens the link in her own owner tool, where she is signed in
   as herself already. Her owner tool loads Lukas's profile and shows
   who is asking.
4. She confirms and chooses which of her roles Lukas may see. Her
   owner tool enters Lukas in her address book, creates his container
   in her inbox, writes his role view and appends her answer to the
   container of the invitation: her WebID and the WebID of her contact
   agent.
5. Lukas's owner tool shows which WebID accepted. He confirms that
   this is the person he invited and chooses which of his roles she
   may see. His owner tool enters her in his address book, creates her
   container in his inbox, writes her role view and removes the
   container of the invitation.

Rules:

- The code is a permission that the inviting person gives and that
  holds in their Pod only: whoever presents it may leave one answer.
  It is not a sign-in.
- Nothing in a link signs a person in or carries a token for their
  identity. A person signs in to their own Pod and nowhere else.
- The link is opened by the invited person's own owner tool. A page
  served by the inviting side is never where a person confirms or
  signs in.
- Both people confirm, each in their own owner tool. No agent takes
  part; the contact agent reads nothing of an invitation.
- An invitation ends when it is used, and after a period the inviting
  person sets.

### Consequences

- Good: contacts are mutual from the first step.
- Good: neither side has a place that everyone may write to for
  longer than an invitation lasts.
- Good: no central service. The link points into one Pod, the answer
  lies there, and the state is kept in two Pods.
- Good: choosing which roles the other sees is part of becoming
  contacts (ADR-0007).
- Bad: a mechanism of its own, with a link that has to reach the
  right person.

### Limits

- A link can be intercepted or passed on. Whoever redeems it can leave
  one answer, which the inviting person sees with its WebID and
  refuses. A contact can only send structured requests (ADR-0018), so
  a wrong confirmation costs little, and it can be undone by removing
  the contact.
- WAC has no right that can be used once. The one-time code is the
  secrecy of an address.
- An answer in the container of the invitation does not prove its
  sender, since every signed-in WebID may append there. The inviting
  person confirms the WebID, and the container for messages is
  created for that WebID's contact agent, so someone who named a wrong
  WebID gains nothing.

### Open points

- How long an invitation lasts by default (#42).
- How a link reaches a local app: a link scheme of its own, or
  pasting it (#65).

### Not verified

- That a container which every signed-in WebID may append to behaves
  as `acl:Append` for one WebID did in spike 4 (#43); re-run locally
  on 7.3.0 for one WebID (#61); not tested for every signed-in WebID
  (#70).

## Pros and cons of the options

### Option 1: Both by hand

- Good: nothing new to build beyond showing the state.
- Bad: two steps on two sides; a contact stays one-sided when one
  person forgets, and the system offers no way to ask.

### Option 2: A container for contact requests

- Good: first contact through the system.
- Bad: a place every signed-in WebID may write to, for good; unwanted
  requests; the sender is not proven there.

### Option 3: An invitation link with a one-time code

- Good: one step for both sides; open for writing only while an
  invitation lasts; fits how a WebID is passed on anyway.
- Bad: a mechanism of its own; the link has to reach the right person.

## Links

- Related issues: #25 (owner tool), #12 (Solid server)
- ADR-0007 (address book and role views), ADR-0009 (owner tool in two
  forms), ADR-0018 (contact agent and inbox)
