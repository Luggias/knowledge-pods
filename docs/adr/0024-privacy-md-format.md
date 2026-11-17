---
summary: privacy.md is a Markdown file with a front matter block for the two values code reads (confidence threshold, topics that always ask) and four fixed sections of free text (my data, people, contexts, in general); CLI users edit the file directly, a web form generates the same file without an LLM and reads it back; the topic list and the enforced groups are not in it.
read_when:
  - Reading, writing, validating or generating privacy.md.
  - Building the privacy settings of the owner tool, in the CLI or the web interface.
  - Changing what the memory server reads from privacy.md.
---

# 0024. privacy.md format

- Status: proposed
- Date: 2026-11-17
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #30

## Context and problem statement

ADR-0010 decides what `privacy.md` is: the owner's policy in their own
words, the topics that require confirmation and the confidence
threshold, never an access rule. It leaves the format open. Two of its
contents are read by code and must be read exactly: rules 1 and 3 of
ADR-0014 depend on them, and rule 1 is the only rule the owner sets
rather than a model. The rest is read by language models and by the
owner tool when it proposes changes. Some owners use the project only
locally with the command line, others through a web interface
(ADR-0009).

## Decision drivers

- The values code reads are read exactly, never interpreted by a model
- The owner can write in their own words
- Usable without technical knowledge, also when the file is edited by
  hand
- One file as the only state; the web interface is an editor for it,
  not a second source
- No LLM between what the owner enters and what the file says
- A broken file never shares more than a correct one

## Considered options

1. Plain Markdown, everything in prose
2. Markdown with a front matter block for the values code reads and
   fixed sections of free text
3. The values code reads as settings in the owner tool (a flag per
   topic, the threshold as a setting); `privacy.md` prose only
4. YAML or JSON only
5. RDF (Turtle or JSON-LD)

## Decision outcome

Chosen option: "Option 2", because the two values that rules 1 and 3
of ADR-0014 depend on stay exact, the owner still writes freely, and
it keeps ADR-0010 and ADR-0014 as they are.

The file:

- A front matter block at the top holds exactly two values:
  - `confidence_threshold`: a number between 0 and 1; 0.7 at the
    start (ADR-0010, ADR-0014 rule 3);
  - `always_ask`: identifiers of topics from the owner's topic list
    whose items always wait for the owner's confirmation once the
    topic has readers (ADR-0014 rule 1; a topic without readers takes
    every item).
- Below it, four sections with fixed headings, in this order: "My
  data", "People", "Contexts", "In general". Each holds free text.
  "In general" says how to treat everything the other sections do
  not address: the owner's overall stance, what to do when in doubt,
  unknown people, contexts and topics, information about others,
  passing on, time, combined and inferred information, how often to
  be asked, exceptions.
- The headings and the template are in English. The owner writes the
  free text in any language.
- The free text is read by language models and by the owner tool. It is
  never a rule: it informs the classification (ADR-0013, ADR-0014) and
  the proposals of ADR-0010.

What is not in the file:

- The topic list. It belongs to the owner and is kept by the owner tool
  (ADR-0002); the file names topics only by identifier in
  `always_ask`.
- The enforced groups and their members. The file may name groups,
  kinds of people (doctors, clients) and people in its free text; these
  names describe wishes and do not have to match the groups in the
  owner tool (ADR-0003). Mentioning someone grants them nothing.
- A sensitivity per topic. Sensitivity belongs to each item and is
  estimated by the classifier (ADR-0014 rule 2); a topic that must
  always be confirmed is listed in `always_ask`.

People from the address book:

- The free text can mention a contact as `@name`. The owner tool
  resolves it against the address book (ADR-0007) and warns about a
  name it cannot resolve.
- The file is readable by the owner's agents (ADR-0005). A contact
  mentioned in it is visible to them, while the address book is
  readable by the owner only. The editor says so.

Editing:

- Command line: the owner edits the file directly. The owner tool
  validates it on every save it makes and on request.
- Web interface (after the prototype, ADR-0009): a form with a table of
  topics (a checkbox for "always ask" and a reason), a slider for the
  threshold, tables for groups, kinds of people and contexts with
  mention completion from the address book, and guided free text for
  "In general". The form generates the file from a template, without
  an LLM. It shows a preview of the file and the differences to the
  saved version, offers the file for download, and reads an existing
  file back; text it does not recognise is kept, never dropped.
- Presets (for example open, balanced, discreet) may fill in free text.
  They never set `always_ask` or the threshold.
- Saving a changed file leads to the review of ADR-0010: the owner tool
  shows the proposals that follow from it, one line per change.

Validation:

- `confidence_threshold` missing or outside 0 to 1, an identifier in
  `always_ask` that is not in the topic list, or a front matter block
  that cannot be parsed: the owner tool refuses to save and names the
  line.
- If the memory server finds the file invalid or cannot read it, it
  holds every item back (ADR-0014), as if every topic required
  confirmation, and reports it.

### Consequences

- Good: rule 1 of ADR-0014 stays a value the owner set, read exactly.
- Good: one file for both kinds of owners; a file written by hand can
  be opened in the web interface later, and the other way round.
- Good: no LLM decides what the file says; the same form input gives
  the same file.
- Good: everything the owner wants and cannot be enforced (kinds of
  people, contexts, combined or inferred information) still has a place
  where the model reads it.
- Bad: CLI owners edit a YAML block by hand; a typo blocks saving or
  holds every item back until it is fixed.
- Bad: "always ask" lives in this file while the topics live in the
  owner tool; renaming or deleting a topic has to update `always_ask`.
- Bad: contacts mentioned in the file are visible to the owner's
  agents.
- Bad: reading a file back into the form depends on the fixed headings;
  a file whose headings were changed by hand cannot be shown in the
  form section by section.

### Limits

- The free text is itself sensitive: a sentence such as "@anna may know
  about my health" says something about the owner and about Anna. It is
  read by every agent of the owner, and after the prototype by the
  contact agent, which also handles messages from other people
  (ADR-0018).

- The free text informs estimates; it enforces nothing. A wish such as
  "do not store guesses about my health" or "ask me at the end of the
  day" is read by the model and is not a rule (#37).
- Sharing is decided per topic (ADR-0002). Confidentiality inside a
  topic, for example the confidential part of a client project, can
  only be described; it needs a topic of its own to be enforced.

### Later steps

- Move `always_ask` and the threshold into the owner tool as settings
  (Option 3). Condition: the web interface exists and owners no longer
  edit the file by hand.

### Open points

- How the web form reads a file back: how its tables become Markdown
  and back, and how template text is told from the owner's own text.
  The form comes after the prototype (ADR-0009).

- What "Contexts" says about which roles the owner accepts as a reader,
  as input for the contact agent (ADR-0010, ADR-0018, #42).
- Where the file lies in the Pod; part of the Pod layout specification.

## Pros and cons of the options

### Option 1: Plain Markdown

- Good: easiest to write.
- Bad: the topics that always ask and the threshold would have to be
  read out of prose by a model; rule 1 of ADR-0014 would become an
  estimate itself.

### Option 2: Front matter and fixed sections

- Good: exact values for code, free text for the model, one file.
- Bad: a YAML block edited by hand; "always ask" apart from the topic
  list.

### Option 3: Values as settings in the owner tool, file prose only

- Good: the most usable: the flag sits next to the topic, cannot be
  broken by a typo, and the file is free text only.
- Bad: ADR-0010 and rule 1 of ADR-0014 name `privacy.md` as the place
  of these values; it needs a new ADR superseding that part, and CLI
  owners need commands for the settings.

### Option 4: YAML or JSON only

- Good: exact and easy to validate.
- Bad: no place for the owner's own words; the model has nothing to
  read but values.

### Option 5: RDF

- Good: readable by other Solid applications.
- Bad: not editable by hand by most owners; free text in RDF literals.

How the web interface turns its input into the file was considered in
two forms: a fixed template (chosen; the same input always gives the
same file) and an LLM that writes the file from the answers (rejected:
an estimate between the owner and their own policy, and a file that
can change without the input changing).

## Links

- Issue #30; related #29 (default topics), #37 (confirmation modes),
  #42 (contact agent), #25 (owner tool)
- ADR-0002 (topics), ADR-0003 (groups), ADR-0005 (who reads the file),
  ADR-0007 (address book), ADR-0009 (owner tool), ADR-0010 (what the
  file is), ADR-0013 (classification), ADR-0014 (the rules that read
  it), ADR-0018 (contact agent)
- `docs/examples/privacy.md` (example file)
