---
summary: kp remember, kp recall and kp promote start the memory server as the agent, as kp app does, and call its tools over MCP with the connection code of app, so cli depends on app for these commands too; the terminal question is the memory server's elicitation, answered on the terminal; amends ADR-0062 and ADR-0058.
read_when:
  - Building or changing kp remember, kp recall or kp promote (task 3.4).
  - Changing the dependencies between the entry packages cli, app and memory-server.
  - Changing how the memory server is started or how its client asks the confirmation question.
---

# 0083. The memory commands reach memory through the memory server

- Status: proposed
- Date: 2026-12-21
- Deciders: the maintainer who accepts it (`AGENTS.md` section 3)
- Issue: #91

## Context and problem statement

The command line offers `remember`, `recall` and `promote` as the
agent (ADR-0028), and their confirmation question is asked on the
terminal with the table of answers of the memory server (ADR-0058).
The memory server already holds the steps around `memory`: the
check of ADR-0039, the result text, the question over elicitation and
its limit of 10 minutes (specification 1.4). The command line either
repeats these steps or reaches them through the memory server.
ADR-0062 lets `cli` depend on `app` only to start it (`kp app`), and
the code that starts the memory server and talks to it over MCP lives
in `app`.

## Decision drivers

- One path for a memory call: the same result, text and question for
  a harness, the app and the command line (ADR-0028: front ends
  without logic of their own)
- Package rules of ADR-0027: only entry packages start a process;
  dependencies point one way
- Little code to move or repeat

## Considered options

1. The memory commands start the memory server and call it with the
   connection code of `app`; `cli` depends on `app` for them too
2. The connection code moves into a package of its own (for example
   `memory-client`), which `cli` and `app` both use
3. The connection code moves into `memory-server`, and `cli` depends on
   `memory-server`
4. The memory commands call the library `memory` directly; the result
   text of the memory server moves into `memory`, and the command line
   asks the question itself

## Decision outcome

Chosen option: "Option 1", because the memory commands then take the
one path that a harness and the app take, and the dependency it needs
already exists and still points one way.

- `kp remember`, `kp recall` and `kp promote` start the memory server
  as the agent, as `kp app` does, call its tools over MCP and print
  their result (specification 1.5).
- They use the connection code of `app`: starting the memory server's
  executable and the MCP client that answers its elicitation.
- The client declares elicitation only when there is a terminal to
  answer on; the memory server then asks, with its limit of 10 minutes
  (specification 1.4), and the command line asks on standard error.

Replaced rule of ADR-0062 (amended), in "Decision outcome", the
additions to the rules on dependencies of ADR-0027:

> `cli` depends on `app`, to start it (`kp app`); `app` never depends
> on `cli`. It is the one place where an entry package depends on
> another.

now: `cli` depends on `app`, to start it (`kp app`) and to reach the
memory server for the memory commands; `app` never depends on `cli`.
It is still the one place where an entry package depends on another.

Replaced rule of ADR-0058 (amended), in "Decision outcome", "The same
table for the terminal question":

> The question that `kp remember` and `kp promote` ask on the terminal
> instead of through elicitation (specification 1.5) follows the same
> rules, so that one question has one table of effects.

now: the question of `kp remember` and `kp promote` is the memory
server's elicitation, answered on the terminal (specification 1.5);
it follows the same rules, so that one question has one table of
effects.

Every other rule of ADR-0027, ADR-0028, ADR-0058 and ADR-0062 stays.

### Consequences

- Good: one path for every memory call; the result text, the check of
  ADR-0039 and the question exist once, in the memory server.
- Good: no code moves and no package is added; the connection code
  that `kp app` uses is the one the memory commands use.
- Bad: each memory command starts a process and signs the agent in,
  which is slower than a library call.
- Bad: the limit of 10 minutes for an answer holds on the terminal too,
  where a person at the keyboard would need none.
- Bad: `cli` now uses more of `app` than starting it; a change to the
  connection code of `app` reaches the command line too.

### Limits

- A memory command without a terminal asks nothing: the items wait for
  the owner tool, as with a harness without elicitation.

## Pros and cons of the options

### Option 1: through the memory server, with the connection code of `app`

- Good: one path; nothing moves; the dependency exists already and
  points one way.
- Bad: a process per command; the limit of 10 minutes on the terminal;
  `cli` depends on more of `app`.

### Option 2: a package of its own for the connection code

- Good: the clearest boundary: neither entry package borrows from the
  other.
- Bad: a new package for about 80 lines, with its own place in the
  workspace and in ADR-0027; the same process per command as option 1.

### Option 3: the connection code in `memory-server`

- Good: the code that starts the memory server lives next to it.
- Bad: `cli` would depend on `memory-server`, a second entry package,
  which ADR-0027 and ADR-0062 avoid; `app` imports `memory-server`
  for its executable only and would have to import code from it.

### Option 4: the library directly, the result text moved into `memory`

- Good: no process per command; no limit of 10 minutes on the
  terminal; no dependency on `app` for memory.
- Bad: a second path next to the memory server, which must give the
  same result, text and question; the check of ADR-0039 and the
  handling of the question would be built twice; the result text
  moves out of the memory server.
- Rejected by Lukas Kapferer on 2026-12-20 in favour of starting the
  memory server.

## Links

- Amends ADR-0062 (the app and its dependencies) and ADR-0058 (the
  terminal question).
- Depends on ADR-0027 (packages), ADR-0028 (one command line),
  ADR-0063 (the app starts the memory server), ADR-0015 and ADR-0044
  (the question).
- Specifications 1.4 ("The confirmation question") and 1.5 ("Memory").
- Issue #91 (task 3.4).
