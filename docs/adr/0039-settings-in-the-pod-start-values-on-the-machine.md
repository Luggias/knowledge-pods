---
summary: The user's preferences for the memory server and the command line (the limits of recall) lie in a document in the app folder's settings/ in the Pod, written by the owner tool and read by the agents; the start values (the owner's WebID and Pod, the classification endpoint and model, the name of the default agent; the agent of a memory server is named when it starts) lie in a local file in the configuration folder of ADR-0023, and environment variables override them; the classification endpoint and model are also kept in the Pod, and on a difference the memory server holds every item back; no secret lies in either file.
read_when:
  - Adding, reading or changing a setting of the memory server or the command line.
  - Starting the memory server or the command line, or writing their configuration.
  - Writing a scripted run or the evaluation setup.
---

# 0039. Settings in the Pod, start values on the machine

- Status: accepted, amended by ADR-0055, ADR-0062 and ADR-0066
- Date: 2026-11-23
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #102

## Context and problem statement

The memory server and the command line need two kinds of values. Start
values are needed before anything can be read: the owner's WebID and
Pod, the name of the agent a memory server signs in as (ADR-0023), the
endpoint and model of the classification (ADR-0013). Preferences are
chosen by the user and bound what a tool does: the limits of `recall`
(specification 1.4). ADR-0012 requires that a setting deciding what is
read or released is never reachable through a tool call. Where are
these values kept, in which format, and which source wins?

## Decision drivers

- Never reachable through a tool call (ADR-0012)
- The user's data in the user's Pod (principles, ADR-0001)
- The same for the memory server and the command line, on every
  device and in every harness
- Simple for scripted runs and the evaluation
- No secret in a file that can be shared or committed (ADR-0023)

## Considered options

1. Everything in a local file in the configuration folder of ADR-0023
2. Everything in environment variables, documented in `.env.example`
3. Everything in the local file, with environment variables overriding
   it
4. Preferences in the Pod; start values in the local file, with
   environment variables overriding them

How the classification values on the machine are protected (from
Amelia's review of PR #107):

a. Not at all: the limit is documented, the protection is a later step
b. The preferences document holds the classification endpoint and
   model too; the memory server compares, and on a difference holds
   every item back
c. As b, but the memory server refuses to start

## Decision outcome

Chosen options: "Option 4" with "Option b". Option 4, because preferences are then kept like
`privacy.md`: in the user's Pod, the same on every device and in every
harness, and protected from the agents by the Solid server rather than
by our code; only what is needed to reach the Pod stays on the
machine. Option b (Lukas, 2026-11-23), because the endpoint and model
of the classification decide what is held back (ADR-0014): with b, a
value changed on the machine cannot release anything, and memory keeps
working.

Preferences:

- The preferences lie in one document in `settings/` of the app folder
  (ADR-0035). The owner tool writes it; the owner's agents read it and
  cannot change it, which the ACL of `settings/` enforces.
- In the prototype they are the limits of `recall` of specification
  1.4. Every further preference that bounds what a tool reads or
  releases is added there. (Amended by ADR-0055: except the source
  list, a document of its own.)
- The memory server reads the document when it starts. A missing or
  invalid document means the defaults of specification 1.4, and the
  memory server reports it.
- The command line changes the document through owner tool commands
  (specification 1.5); its name, format and keys belong to
  specification 1.2.
- The document also holds the endpoint and the model of the
  classification, written by the owner tool together with the start
  values of the same name. When the memory server starts, it compares
  them with its start values. If they differ, or the document names
  none, every item counts as held back (as if every topic were in
  `always_ask`, ADR-0014) and the memory server reports it; nothing is
  released until the two agree again.

Start values:

- The start values lie in one file in the configuration folder of
  ADR-0023 (for example `~/.config/knowledge-pods/config.json`), the
  same for the memory server and the command line: the owner's WebID
  and Pod, the endpoint and model of the classification, the name of
  the default agent, and the name of this machine's owner credentials
  (specification 1.5). (Amended by ADR-0062: also the endpoint and
  model of the app's chat, and the same file for the app.) (Amended by
  ADR-0066: also the address of the speech recognizer.)
- The agent a memory server signs in as is named when it is started
  (ADR-0023): by the harness's MCP configuration, through the
  variable for the agent's name. The file only gives the name used
  when none is named, so that several agents of one user can run on
  one machine.
- An environment variable overrides the value of the same name in the
  file; a value in neither is an error that names it. The names
  belong to specification 1.5 and are documented in `.env.example`
  (ADR-0013).
- No secret lies in the file or in the document in the Pod. The key of
  the classification is an environment variable (ADR-0013); agent
  credentials lie in their own file (ADR-0023), the owner's in the
  keychain (ADR-0031).

### Consequences

- Good: preferences follow the user to every device and harness; a
  session cannot change them, not even through the harness's own file
  tools, since the Solid server refuses the write.
- Good: the same rule as for `privacy.md`; nothing new to explain.
- Good: scripted runs and the evaluation set start values through
  variables alone.
- Bad: two places. A value has to be looked for in the Pod or on the
  machine, depending on its kind.
- Bad: one more read of the Pod when a memory server starts, and one
  more document in specification 1.2 with commands in specification
  1.5.
- Bad: the local file is per machine and can be changed by the
  harness's file tools. Its values do decide what is read and
  released: the endpoint and model of the classification decide what
  is held back, and `pod` and `webid` decide which Pod is read and
  written. The comparison with the preferences document covers the
  classification; see Limits for the rest.
- Good: a classification endpoint changed on the machine alone, by a
  session's file tools or a variable, releases nothing: every item is
  held back until the owner changes both values (for a session with a
  shell, see Limits).
- Bad: a change of model needs the owner tool, which writes both
  places; until then memory holds everything back.

### Limits

- A preference changed while a memory server runs takes effect at its
  next start.
- `pod` and `webid` on the machine are not compared with anything: a
  session that changes them points the memory server at another Pod,
  where it can sign in only if that Pod grants its agent access. The
  agent's credentials file lies in the same folder with the same
  exposure (ADR-0023).
- The comparison protects against a changed value on the machine, not
  against a classification endpoint that is itself compromised.
- The comparison does not protect against a session with a shell: it
  can run `kp config set classification.endpoint`, which signs in with
  the person's credentials from the keychain and writes both places,
  so the two agree again (ADR-0031, Limits).
- The key of the classification comes from the user's environment,
  never from a project's MCP configuration, which may be committed
  (ADR-0023, Option 3).

## Pros and cons of the options

### Option 1: everything in a local file

- Good: the simplest; one place, outside every repository.
- Bad: per machine; two devices drift apart.
- Bad: the harness's own file tools can change it; only our code keeps
  a session from it.
- Bad: awkward for scripted runs, which would write a file per run.

### Option 2: everything in environment variables

- Good: ideal for scripted runs; MCP configurations pass them on.
- Bad: no structure; spread over the configuration of every harness;
  awkward for users.
- Bad: the same exposure to the harness as Option 1.

### Option 3: the local file, overridden by environment variables

- Good: the usual pattern; serves people and scripts.
- Bad: two places to look, more to test.
- Bad: preferences stay per machine and reachable by the harness's
  file tools.

### Option 4: preferences in the Pod, start values on the machine

- Good: preferences in the Pod, enforced by the ACL, the same
  everywhere; start values as in Option 3.
- Bad: two places of different kinds; one read of the Pod per start;
  one more document and its commands to specify.

### Option a: no protection of the classification values

- Good: no effort.
- Bad: a session or a variable can point the memory server at an
  endpoint that classifies everything as harmless; nothing is then
  held back.

### Option b: compare, hold everything back on a difference

- Good: what decides lies in the Pod, which the agents only read;
  memory keeps working; fails closed.
- Bad: two fields and a comparison more; a change of model needs the
  owner tool.

### Option c: compare, refuse to start on a difference

- Good: the clearest signal.
- Bad: memory is gone entirely until both values agree again.

## Links

- Amended by ADR-0055 (the source list is a document of its own)
- ADR-0012 (settings never reachable through a tool call), ADR-0013
  (classification endpoint, model and key), ADR-0023 (configuration
  folder), ADR-0024 (`privacy.md`, read the same way), ADR-0035 (app
  folder, `settings/`), ADR-0031 (owner credentials)
- Issue #102; specifications 1.2 (PR #84), 1.4 (PR #100) and 1.5
  (PR #101)
