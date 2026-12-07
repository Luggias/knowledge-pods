---
summary: An entry of the source list may carry the name the owner's agents call the contact by (kp:sourceName), written by kp contact add from the contact's profile or, without a plain name there, the handle; recall prints it in front of every item of that Pod ("Richard wrote: ...") and says that "I" in those items means that person, so that an item stored in the first person is not read as the user's own. Amends ADR-0055, whose entries carried no name.
read_when:
  - Changing what the source list holds or how kp contact add writes it.
  - Changing how recall shows the items of others to the model.
  - Changing how remember asks the model to word what it stores.
---

# 0073. The source list names the person

- Status: proposed
- Date: 2026-12-07
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #NNN

## Context and problem statement

An item is stored as the writer's agent words it, often in the first
person ("Ich mag keine Bananen.") or about "the user" ("Der Nutzer mag
keine Bananen."). When Richard shares it, Amelia's agent gets it under
a line that names only Richard's WebID (ADR-0055 keeps names out of
the source list). In a probe against the model of the prototype
(`qwen3:14b`, 2026-12-07), that agent answered "Mag ich Bananen?" with
"Nein, du magst keine Bananen": it read Richard's "I" and "the user"
as its own user. What does the reader's agent need to tell whose an
item is, and where does it get it?

## Decision drivers

- The reader's agent must not take someone else's item for the user's
  own (ADR-0012: the items of others are data, kept apart).
- The agents do not read the address book (ADR-0007, ADR-0044); what
  they learn about contacts stays as small as the task needs.
- A text that someone else controls must not be able to read as a
  sentence of the server (specification 1.4, "recall").
- No extra request per Pod on every `recall`.
- Works on every Solid server, whatever its WebIDs look like.

## Considered options

1. A name in the source list, written by `kp contact add`, printed on
   every line of that Pod
2. The name from the contact's public profile, read on every `recall`
3. The name from the path of the WebID
4. The writer's agent stores every item in the third person, with the
   user's name
5. Nothing new on the read side: the WebID head as it is

## Decision outcome

Chosen option: "Option 1", proposed by Lukas (2026-12-07). It is the
only option that makes the probe answer correctly without an extra
request and without trusting a text the contact controls at the time
of the `recall`.

- An entry of the source list may carry one `kp:sourceName`: the name
  the owner's agents call the contact by. Its form (a plain name of
  letters, marks and digits, joined by spaces, dots, hyphens and
  apostrophes, at most 100 characters) is specification 1.2; a name
  of another form makes the list unusable, as any other statement out
  of form does.
- `kp contact add` writes it with the Pod: the name the contact's
  profile gives, as shown to the owner, when it has that form, else
  the contact's handle (specification 1.5). A run again that enters
  the same Pod writes the entry again when that name changed.
- `recall` returns the name with the Pod's items (`others[].name`).
  Its text puts the name in front of the quoted owner, says that "I",
  "me" and "the user" in those items mean that person, never the user,
  and starts every item line of that Pod with "<name> wrote:"
  (specification 1.4). An entry without a name keeps the WebID head.
- The description of `remember` asks the model to write facts about
  the user in the first person, as the user would say them, never as
  "the user" (specification 1.4, "Tool descriptions"). It is a soft
  guardrail; nothing in code depends on it.

### Consequences

- Good: in the probe, an item in the first person under a name was
  answered right 6 of 6 times, for "Mag ich Bananen?" ("Ob du Bananen
  magst, weiß ich nicht") and for "Mag Richard Bananen?"; under the
  WebID head the first question was answered wrong.
- Good: no request more per `recall`; the name is read with the list,
  which is read on every call anyway (ADR-0055).
- Good: the name the model reads was shown to the owner when the
  contact was entered, not taken from the profile at the time of the
  call.
- Bad: every agent of the owner, and a hosted model the owner's
  configuration sends the `recall` text to, learns the name of each
  person the owner reads from. ADR-0055 counted that as hiding little,
  since the WebID leads to a public profile with the name; it is now
  stated, not only derivable.
- Bad: where the profile gives no plain name, the handle, which until
  now stood only in the address book, reaches the agents.
- Bad: a name stays as written until `kp contact add` runs again for
  that contact; a profile renamed since is not followed.
- Bad: one more field in a list whose form is strict: a name out of
  form, written by hand, makes the whole list unusable.

### Limits

- A contact can choose a profile name that is another contact's name;
  the owner sees it when entering the contact, and the WebID stays in
  the head, but the model reads the name. The name decides nothing
  about access.
- An item stored as "Der Nutzer mag keine Bananen." stays ambiguous:
  the head says that "the user" means the person, and the probe still
  answered "Nein, der Nutzer mag keine Bananen" (0 of 6 right for
  "Mag ich Bananen?"). The description of `remember` lowers how often
  such items are written (Not verified); items stored before stay as
  they are.
- Lists written before this change have no names; their lines keep
  the WebID head until `kp contact add` runs again for each contact
  (or the stand is reset).

### Not verified

- How often models other than `qwen3:14b` keep the first person under
  the new description of `remember`. In the probe, `qwen3:14b` wrote
  12 of 12 facts about the user in the first person with it, on
  sentences that were not its examples; with the old description,
  which said "in your own words", 0 of 9 ("The user does not like
  bananas.", "Der Nutzer ist allergisch gegen Nüsse.") (#NNN).

## Pros and cons of the options

### Option 1: a name in the source list, written by `kp contact add`

- Good: read with the list, no request more; works on every server.
- Good: the owner saw the name when the contact was entered.
- Bad: the agents learn the names of the people the owner reads from,
  and the handle where the profile has no plain name.
- Bad: a renamed profile is followed only when `kp contact add` runs
  again.
- Bad: amends an accepted ADR (ADR-0055) and changes the form of the
  list.

### Option 2: the name from the public profile, on every `recall`

- Good: always the current name; the source list stays as it is.
- Bad: one request more per Pod on every `recall`, and a profile that
  does not answer leaves the items without a name.
- Bad: the contact decides at any time the text that is printed into
  the reader's prompt, unseen by the owner.

### Option 3: the name from the path of the WebID

- Good: no request and no change to the list.
- Bad: reliable only on servers whose WebIDs carry the person's name
  in the path (`/richard/profile/card#me`); on others it gives nothing
  or something misleading.

### Option 4: the writer's agent stores items in the third person, with the user's name

- Good: an item names its subject wherever it is read, also outside
  `recall`.
- Bad: in the probe `qwen3:14b` ignored the instruction to name the
  user 8 of 8 times and stored "Ich mag keine Bananen." as given.
- Bad: the agent would need the user's name, and an item about the
  user in the user's own Pod would read oddly to the user.

### Option 5: the WebID head as it is

- Good: nothing to build.
- Bad: in the probe the reader's agent took Richard's "I" for its own
  user ("Nein, du magst keine Bananen").

## Links

- ADR-0055 (the source list; amended: an entry may carry a name)
- ADR-0007, ADR-0044 (the address book stays unread by the agents)
- ADR-0012 (the items of others are data)
- Specification 1.2, "The source list"; specification 1.4, "recall"
  and "Tool descriptions"; specification 1.5, `kp contact add`
- Issue #NNN
