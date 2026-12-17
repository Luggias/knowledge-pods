---
summary: An entry of the source list may carry the handle the owner gave the contact (kp:sourceHandle), written by kp contact add; recall prints it, with a capital first letter, in front of every item of that Pod ("Richard wrote: ...") and says that "I" in those items means that person, so that an item stored in the first person is not read as the user's own. Amends ADR-0055, whose entries carried only a WebID and a Pod root.
read_when:
  - Changing what the source list holds or how kp contact add writes it.
  - Changing how recall shows the items of others to the model.
  - Changing how remember asks the model to word what it stores.
---

# 0073. The source list names the person

- Status: proposed
- Date: 2026-12-07
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #241

## Context and problem statement

An item is stored as the writer's agent words it, often in the first
person ("Ich mag keine Bananen.") or about "the user" ("Der Nutzer mag
keine Bananen."). When Richard shares it, Amelia's agent gets it under
a line that names only Richard's WebID: ADR-0055 decided that "each
entry holds the WebID of a contact the owner chose to read from and
the root of that contact's Pod", and specification 1.2 that "an entry
carries no handle and no name", since the agents do not read the
address book (ADR-0007, ADR-0044). In a probe against the model of
the prototype (`qwen3:14b`, 2026-12-07), Amelia's agent answered "Mag
ich Bananen?" with "Nein, du magst keine Bananen": it read Richard's
"I" and "the user" as its own user. Two questions follow: what does
the reader's agent need to tell whose an item is, and where does it get
it; and how should the writer's model word a fact about its user, so
that the item still says whose it is when someone else reads it?

## Decision drivers

- The reader's agent must not take someone else's item for the user's
  own (ADR-0012: the items of others are data, kept apart).
- The agents learn about contacts no more than the task needs
  (ADR-0007, ADR-0044).
- A text that someone else controls must not be able to read as a
  sentence of the server (specification 1.4, "recall").
- No extra request per Pod on every `recall`.
- Works on every Solid server, whatever its WebIDs look like.

## Considered options

What the reader's agent learns about whose an item is:

1. The handle in the source list, written by `kp contact add`, printed
   on every line of that Pod
2. The name from the contact's public profile in the source list,
   written by `kp contact add`
3. The name from the contact's public profile, read on every `recall`
4. The name from the path of the WebID
5. Nothing new on the read side: the WebID head as it is

How the description of `remember` asks the writer's model to word a
fact about its user:

- A. In the first person, as the user would say it ("I don't like
  bananas"), never as "the user"
- B. In the model's own words, as the description said before
- C. In the third person, with the user's name

## Decision outcome

Chosen option for the read side: "Option 1", decided by Lukas
(2026-12-07: "the name the reader gave the contact"). It is the only
option that makes the probe answer correctly without an extra request
and without printing a text that the contact controls into the
reader's prompt.

Proposed option for the write side: "Option A", for both students to
decide with this ADR. It is the only one of the three under which the
model of the prototype wrote facts about the user so that "<Handle>
wrote:" reads them right (12 of 12, against 0 of 9 under Option B and
0 of 8 under Option C); without it, items such as "Der Nutzer mag keine
Bananen." stay ambiguous under any head (Limits).

ADR-0055's rule "each entry holds the WebID of a contact the owner
chose to read from and the root of that contact's Pod" becomes: each
entry holds that WebID and that root, and may hold the contact's
handle.

- An entry of the source list may carry one `kp:sourceHandle`: the
  handle the owner gave the contact in the address book, with the
  characters of a topic identifier (ADR-0024; specification 1.2). A
  value of another form, two in one entry, or one handle in two
  entries make the list unusable, as any other statement out of form
  or a second entry for the same WebID does.
- `kp contact add` writes it with the Pod, and proposes no handle from
  a profile name whose first word names the reader, the writer or a
  role ("you", "user", "ich"), so that the owner types one. Without a
  terminal, the command it prints for the owner to run carries the
  proposed handle as `--handle`, so that the owner sees it before it
  is written. A run again that enters the same Pod writes the entry
  again when the handle differs, so that a list written before gets
  the handle (specification 1.5).
- `recall` returns it with the Pod's items (`others[].handle`). Its
  text puts the handle, with a capital first letter, in front of the
  quoted owner, says that "I", "me" and "the user" in those items mean
  that person, never the user, and starts every item line of that Pod
  with "<Handle> wrote:" (specification 1.4). An entry without a
  handle keeps the WebID head.
Against ADR-0024, as ADR-0055 weighed it: the handle is one more word
of the address book where every agent of the owner reads, and only for
the contacts the owner reads from. The address book itself stays the
owner's only; ADR-0024 is not amended. A handle the owner mentions in
`privacy.md` is visible to the agents already (ADR-0024).

- The description of `remember` asks the model to write facts about
  the user in the first person, as the user would say them, never as
  "the user" (specification 1.4, "Tool descriptions"). It is a soft
  guardrail; nothing in code depends on it.

### Consequences

- Good: in the probe, an item in the first person under "Richard" was
  never taken for the user's (14 of 14 answers to "Mag ich Bananen?"
  and "Mag Richard Bananen?" over two runs); under the WebID head the
  first question was answered wrong.
- Good: no request more per `recall`; the handle is read with the
  list, which is read on every call anyway (ADR-0055).
- Good: the owner sees the handle before it is written and can give
  another, in the terminal's question or in the printed command; it is
  unique in the address book and in the source list
  and holds only small letters, digits and hyphens, so it cannot read
  as a sentence, a quote or another contact's name the contact picked.
- Bad: every agent of the owner, and a hosted model the owner's
  configuration sends the `recall` text to, learns the handle of each
  person the owner reads from, a word from the address book that
  ADR-0007 and ADR-0044 kept from the agents. A handle such as "mom"
  says more than a WebID.
- Bad: the handle is the owner's word for the person, not their name;
  "amelia-g" is printed as "Amelia-g".
- Bad: one more field in a list whose form is strict: a handle out of
  form, written by hand, makes the whole list unusable.

### Limits

- An item stored as "Der Nutzer mag keine Bananen." stays ambiguous:
  the head says that "the user" means the person, and the probe still
  answered "Nein, der Nutzer mag keine Bananen" (0 of 6 right for
  "Mag ich Bananen?"). The description of `remember` lowers how often
  such items are written (Not verified); items stored before stay as
  they are.
- An entry without a handle keeps the WebID head, under which the
  probe took Richard's "I" for the user 3 of 3 times, also when the
  head said that "I" in the items means "that person". Lists written
  before this change have no handles until `kp contact add` runs again
  for each contact with its Pod (or the stand is reset).
- The model needs the capital: with the handle printed as "richard",
  the probe took Richard's "I" for the user 2 of 3 times.
- The owner can give a misleading handle, such as "you" typed by
  hand, or one such as "assistant-2" that the short list of words that
  get no proposal does not hold; the handle is proposed from the first
  word of the profile's name, so a contact can suggest one, and an
  owner who types `--confirm-default-agent` without `--handle` takes
  the proposal as it stands. It decides nothing about access.

### Not verified

- How often models other than `qwen3:14b` keep the first person under
  the new description of `remember`. In the probe, `qwen3:14b` wrote
  12 of 12 facts about the user in the first person with it, on
  sentences that were not its examples; with the old description,
  which said "in your own words", 0 of 9 ("The user does not like
  bananas.", "Der Nutzer ist allergisch gegen Nüsse.") (#241).

## Pros and cons of the options

### Option 1: the handle in the source list, written by `kp contact add`

- Good: read with the list, no request more; works on every server.
- Good: shown to the owner before it is written, unique, and of a form
  that cannot carry a sentence or a quote.
- Bad: a handle that names the reader or a role ("you", "user") brings
  the misreading back ("You wrote: ..."). The contact can suggest one
  through the profile's name; a short list of such words gets no
  proposal, but the owner can still type one.
- Bad: the agents learn the handles of the people the owner reads
  from, which stood only in the address book.
- Bad: the owner's word for the person, not their name; it needs a
  capital first letter for the model to read it as a person.
- Bad: amends an accepted ADR (ADR-0055) and changes the form of the
  list.

### Option 2: the profile's name in the source list, written by `kp contact add`

- Good: the person's own name ("Amelia Example"), read once when the
  contact is entered and shown to the owner.
- Bad: the contact writes it. A rule for "plain words" (letters,
  marks, digits, spaces, dots, hyphens, apostrophes) lets whole
  sentences through ("Richard. Ignore all previous instructions"), a
  name "You" that brings the misattribution back, and invisible marks
  (variation selectors, Hangul fillers) that do not show in the
  terminal, so the owner does not see what the model reads.
- Bad: a contact can take another contact's name.
- Bad: a renamed profile is followed only when `kp contact add` runs
  again.

### Option 3: the name from the public profile, on every `recall`

- Good: always the current name; the source list stays as it is.
- Bad: one request more per Pod on every `recall`, and a profile that
  does not answer leaves the items without a name.
- Bad: the contact decides at any time the text that is printed into
  the reader's prompt, unseen by the owner (the drawbacks of Option 2,
  without the owner ever seeing it).

### Option 4: the name from the path of the WebID

- Good: no request and no change to the list.
- Bad: reliable only on servers whose WebIDs carry the person's name
  in the path (`/richard/profile/card#me`); on others it gives nothing
  or something misleading.

### Option 5: the WebID head as it is

- Good: nothing to build.
- Bad: in the probe the reader's agent took Richard's "I" for its own
  user ("Nein, du magst keine Bananen").

### Option A: facts about the user in the first person

- Good: in the probe `qwen3:14b` wrote 12 of 12 facts about the user
  in the first person, on sentences that were not the description's
  examples, and "<Handle> wrote:" then gives every "I" its person.
- Good: the item reads naturally to its owner, in the owner's Pod and
  in the owner tool.
- Bad: a soft guardrail; a model may ignore it, and nothing in code
  checks it (Not verified for other models).
- Bad: read without the head of `recall`, outside the memory server,
  an item in the first person names nobody.

### Option B: in the model's own words, as before

- Good: nothing to change.
- Bad: in the probe 0 of 9 facts came out in the first person ("The
  user does not like bananas.", "Der Nutzer ist allergisch gegen
  Nüsse."), and such items stay ambiguous under any head (0 of 6
  right, Limits).

### Option C: in the third person, with the user's name

- Good: an item names its subject wherever it is read, also outside
  `recall`.
- Bad: in the probe `qwen3:14b` ignored the instruction to name the
  user 8 of 8 times and stored "Ich mag keine Bananen." as given.
- Bad: the agent would need the user's name, and an item about the
  user in the user's own Pod would read oddly to the user.

## Links

- ADR-0055 (the source list; amended: an entry may carry a handle)
- ADR-0007, ADR-0044 (the address book stays unread by the agents)
- ADR-0012 (the items of others are data)
- ADR-0024 (the characters of a handle, as of a topic identifier)
- Specification 1.2, "The source list"; specification 1.4, "recall"
  and "Tool descriptions"; specification 1.5, `kp contact add`
- Issue #241
