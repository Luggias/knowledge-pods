---
summary: Everything the project offers is usable from one command line, permanently, for memory (as the agent) and for every action of the owner (as the person); harnesses reach memory through the MCP server only; the owner tool also works as a web app and as a local app, built after the prototype; the cli and memory-server packages are published on npm, Homebrew later; amends ADR-0009, whose command line was a stopgap.
read_when:
  - Adding a capability, a command or a front end.
  - Deciding what is reachable through MCP, the command line or the web app.
  - Publishing or installing the project.
---

# 0028. User interfaces and distribution

- Status: accepted, amended by ADR-0062
- Date: 2026-11-18
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #25

## Context and problem statement

The memory server is used by harnesses over MCP, with a thin command
line over the same core (ADR-0012). The owner tool is the only writer
of access (ADR-0009), which made its command line a stopgap "until
the owner interface exists" and required that it work as a web app and
as a local app. The project proposal asks for an interface to manage
memory and its visibility, and #25 asks for the distribution channels.
Through which interfaces is the project used, and how does it reach
its users?

## Decision drivers

- No lock-in to one harness (`AGENTS.md`, section 1)
- Everything works without a harness: scripted runs, the evaluation,
  users who do not use an agent application
- What changes access is never reachable through a tool call
  (ADR-0012, ADR-0009)
- One implementation of every capability, several front ends
  (ADR-0027)
- Effort before M3; distribution effort

## Considered options

Interfaces:

1. One codebase with libraries and three front ends: a command line
   that covers everything, the MCP server, and the web app later
2. A Python core and command line, a separate TypeScript web app
3. Web app and MCP server first, command line later
4. MCP server, and a command line for the owner only until a graphical
   interface exists (the state of ADR-0009 and ADR-0012)

Distribution:

1. npm now, Homebrew later
2. npm and Homebrew now
3. Not decided yet

## Decision outcome

Chosen: interfaces Option 1 and distribution Option 1, because a
command line that covers everything keeps the project usable without
any harness or browser, and npm reaches every user who runs Node, which
the project needs anyway (ADR-0026).

Interfaces:

- Every capability is a function of a library (ADR-0027). The command
  line, the MCP server and later the web app are front ends over the
  same functions; none of them has logic of its own.
- The command line is a full and permanent interface. One command
  covers:
  - memory: `remember`, `recall`, `promote`, signed in as the user's
    agent (ADR-0008, ADR-0023);
  - every action of the owner tool (ADR-0009): topics, groups and
    members, readers and sharing, the review before the first reader,
    confirming waiting items, withdrawing and deleting, the address
    book and role views, agents and their credentials, editing
    `privacy.md` (ADR-0024), signed in as the user.
- Through MCP only the memory tools are reachable (ADR-0012). No action
  of the owner tool is reachable through a tool call (ADR-0009).
- The owner tool also works as a web app and as a local app, as
  ADR-0009 requires. Both are built after the prototype; the command
  line is built first. (Amended by ADR-0062: the local app is built
  now, in parallel with the core prototype; the web app after it.)

Amendment of ADR-0009. This ADR replaces one rule of ADR-0009, under
"The owner tool":

> The owner tool is the owner interface, and the CLI commands of the
> owner until that exists.

It now reads: the owner tool is used through the command line,
permanently, and through the web app and the local app once they
exist. Every other rule of ADR-0009 stays in force.

Distribution:

- The `cli` and `memory-server` packages are published on npm, so that
  `npx` and a global `npm install` work. The libraries are published as
  far as the front ends need them.

### Consequences

- Good: the project is complete without a browser or a harness; the
  evaluation and scripted runs use the same command line as a person.
- Good: a new front end is a thin layer; nothing is implemented twice.
- Good: the harness reaches memory only; the code that changes access
  is not part of the MCP server (ADR-0027).
- Good: one channel to publish and test before hand-in.
- Bad: the command line has many commands; its help and its errors
  have to be good enough for people who do not read the code.
- Bad: every command of the owner signs in as the person, which needs
  a sign-in from a terminal (open point below).
- Bad: users without Node cannot install it until there is a Homebrew
  formula or another channel.

### Later steps

- A Homebrew formula. Condition: users without Node are to be reached.
- The web app and the local app of the owner tool. Condition: the core
  prototype is done (#39). (The local app is built now, as ADR-0062
  amends "Interfaces".)
- MCP over HTTP as a second transport (ADR-0022).

### Open points

- How the person signs in from the command line for the actions of the
  owner tool: a browser sign-in opened from the terminal, or client
  credentials for the person's own WebID (#64). ADR-0008
  covers agents only.
- What differs between the web app and the local app: who serves a web
  app and whom its users therefore trust; how a web app hands the
  credentials of the agents to the machine they run on; how a local
  app opens a link (#65). (Settled by ADR-0063; the web app's part
  stays with its later step.)

## Pros and cons of the options

### Interfaces, Option 1: libraries and three front ends

- Good: no harness lock-in, complete without a browser; one
  implementation.
- Bad: a large command line to design and document.

### Interfaces, Option 2: Python core, TypeScript web app

- Good: Python for the command line and the evaluation tools.
- Bad: two toolchains, and Python has no maintained Solid client
  (ADR-0026).

### Interfaces, Option 3: web app and MCP first, command line later

- Good: a graphical interface for the owner early, which shows well in
  a demo.
- Bad: a web app before the core works; scripted runs and the
  evaluation have no interface until the command line exists.

### Interfaces, Option 4: command line for the owner as a stopgap

- Good: less to design now.
- Bad: the command line is thrown away or left to decay once the
  graphical interface exists, and users without a browser lose access.

### Distribution, Option 1: npm now, Homebrew later

- Good: one channel; matches the runtime the project needs anyway.
- Bad: requires Node on the user's machine.

### Distribution, Option 2: npm and Homebrew now

- Good: reaches users without Node.
- Bad: a tap and a formula to maintain before the core works.

### Distribution, Option 3: not decided

- Good: no commitment.
- Bad: #25 stays open, and nothing is published for the hand-in.

## Links

- Issue #25; related #39 (plan), #31 (identity), #64 (owner sign-in
  from the command line), #65 (web app and local app)
- Amends ADR-0009 (the owner tool's command line is no longer a
  stopgap)
- ADR-0008 (sign-in of agents), ADR-0012 (MCP server and command line),
  ADR-0022 (runtime), ADR-0023 (credentials), ADR-0024 (`privacy.md`),
  ADR-0026 (toolchain), ADR-0027 (layout)
