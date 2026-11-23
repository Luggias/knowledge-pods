---
summary: The user's preferences for the memory server and the command line (the limits of recall) lie in a document in the app folder's settings/ in the Pod, written by the owner tool and read by the agents; the start values (the owner's WebID and Pod, the classification endpoint and model, the name of the default agent; the agent of a memory server is named when it starts) lie in a local file in the configuration folder of ADR-0023, and environment variables override them; no secret lies in either file.
read_when:
  - Adding, reading or changing a setting of the memory server or the command line.
  - Starting the memory server or the command line, or writing their configuration.
  - Writing a scripted run or the evaluation setup.
---

# 0039. Settings in the Pod, start values on the machine

- Status: proposed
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

## Decision outcome

Chosen option: "Option 4", because preferences are then kept like
`privacy.md`: in the user's Pod, the same on every device and in every
harness, and protected from the agents by the Solid server rather than
by our code; only what is needed to reach the Pod stays on the
machine.

Preferences:

- The preferences lie in one document in `settings/` of the app folder
  (ADR-0035). The owner tool writes it; the owner's agents read it and
  cannot change it, which the ACL of `settings/` enforces.
- In the prototype they are the limits of `recall` of specification
  1.4. Every further preference that bounds what a tool reads or
  releases is added there.
- The memory server reads the document when it starts. A missing or
  invalid document means the defaults of specification 1.4, and the
  memory server reports it.
- The command line changes the document through owner tool commands
  (specification 1.5); its name, format and keys belong to
  specification 1.2.

Start values:

- The start values lie in one file in the configuration folder of
  ADR-0023 (for example `~/.config/knowledge-pods/config.json`), the
  same for the memory server and the command line: the owner's WebID
  and Pod, the endpoint and model of the classification, and the name
  of the default agent.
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
  keychain (ADR-0031, proposed).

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
  harness's file tools; it holds only start values, which decide
  nothing about what is read or released.

### Limits

- A preference changed while a memory server runs takes effect at its
  next start.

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

## Links

- ADR-0012 (settings never reachable through a tool call), ADR-0013
  (classification endpoint, model and key), ADR-0023 (configuration
  folder), ADR-0024 (`privacy.md`, read the same way), ADR-0035 (app
  folder, `settings/`; proposed in PR #81), ADR-0031 (owner
  credentials; proposed in PR #81)
- Issue #102; specifications 1.2 (PR #84), 1.4 (PR #100) and 1.5
  (PR #101)
