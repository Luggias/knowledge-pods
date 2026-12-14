---
summary: The repository is one npm workspace with the packages core, memory, memory-server, owner-tool and cli; all logic lives in libraries that run in Node and in a browser and receive an authenticated fetch; only the entry packages read files, arguments and credentials; memory-server and owner-tool never import each other; later front ends (web, contact agent) are new packages.
read_when:
  - Creating, moving or splitting a package or a folder.
  - Deciding where a piece of code belongs.
  - Adding an import between packages, or a front end such as the web app.
---

# 0027. Repository layout

- Status: accepted, amended by ADR-0034, ADR-0062 and ADR-0075
- Date: 2026-11-18
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #5

## Context and problem statement

The code consists of several programs over one shared core: the memory
server (ADR-0012), the owner tool (ADR-0009), a command line that
covers everything (ADR-0028), and after the prototype a web version of
the owner tool (ADR-0028) and a contact agent (ADR-0018). The memory
server must never change access (ADR-0005, ADR-0009). How is the
repository organised so that the later programs are added without
restructuring it, and so that the boundaries between components hold?

## Decision drivers

- No restructuring when the web app or the contact agent is added
- The memory server never contains code that changes access
- Boundaries between components enforced by the structure, not only by
  review
- One build and one test run for two people before M3
- Packages that can be published separately later (#25)

## Considered options

1. One npm workspace with several packages from the start
2. One package with folders and several entry points
3. A workspace with a build orchestrator (Turborepo, Nx)

## Decision outcome

Chosen option: "Option 1", because the web app is certain to come
(ADR-0028) and would force a split of a single package later, and
because separate packages enforce the boundaries, among them that the
memory server does not contain the code that writes ACLs.

The packages:

| Package | Contains | Kind |
|---|---|---|
| `core` | Items and their validation (ADR-0011), Solid access on a given `fetch` (ADR-0026), topic list, `privacy.md` parser (ADR-0024) | Library |
| `memory` | `remember`, `recall`, `promote`, classification, the hold-back rule (ADR-0013, ADR-0014, ADR-0016, ADR-0017) | Library |
| `memory-server` | The MCP server around `memory` (ADR-0012, ADR-0022) | Entry |
| `owner-tool` | Topics, sharing, the review before the first reader, confirmations, ACLs, groups, grant directories (written here, read through `core`), agents and their credentials (ADR-0003, ADR-0004, ADR-0009, ADR-0014, ADR-0015, ADR-0023) | Library |
| `cli` | One command over `memory` and `owner-tool` (ADR-0028) | Entry |

After the prototype, new packages next to these: `web` (the owner tool
in a browser, over `owner-tool` and `memory`) and `contact-agent` (over
`core`, ADR-0018). (Amended by ADR-0062: `app`, the owner tool's app
with its chat, now; `contact-agent` after the prototype; the package
of the owner tool in a browser is decided with the web app.)

Rules:

- Libraries run in Node and in a browser. They receive an
  authenticated `fetch` and never sign in, read files, read arguments
  or the environment, or start a process. Entry packages do that: they
  read the configuration and the agent's credential file (ADR-0023),
  sign in (ADR-0008) and hand the `fetch` to the libraries. (Amended
  by ADR-0034: the entry packages leave reading credentials and
  signing in to the Node-only package `signin`.)
- Dependencies point one way: `memory` and `owner-tool` depend on
  `core`; `memory-server` depends on `memory`; `cli` depends on
  `memory` and `owner-tool`. `memory` and `owner-tool` never depend on
  each other, and `memory-server` never depends on `owner-tool`.
  (Amended by ADR-0034: `memory-server` and `cli` also depend on
  `signin`.) (Amended by ADR-0062: `cli` depends on `app`, which never
  imports `memory` or `memory-server`; the sequence of an owner command
  lives in `owner-tool`.)
- Code that writes ACLs, group documents or grant directories lives in
  `owner-tool` only.
- A package imports another only through what it exports and only if
  it declares the dependency.
- npm workspaces, without a build orchestrator. TypeScript project
  references build the packages in order. (Amended by ADR-0075: pnpm
  workspaces with `workspace:*`; `stand/` and `test/` are packages,
  the root holds only tools.)

### Consequences

- Good: the web app and the contact agent are new folders; nothing
  moves.
- Good: the memory server does not contain the code that writes ACLs;
  a misled model in a harness has nothing to call that could change
  access, in addition to the agent having no `acl:Control` (ADR-0005).
- Good: a wrong import fails the build, not only the review.
- Good: packages can be published one by one (#25).
- Bad: more configuration before the first line of code: one
  `package.json` and one `tsconfig` per package, project references,
  test setup across packages; about half a day.
- Bad: a change across packages touches several of them, and the
  build order matters.
- Bad: the rule that libraries run in a browser is not checked by the
  compiler until a browser package exists; until then review and a
  lint rule against Node imports in libraries keep it.

### Later steps

- A build orchestrator (Option 3). Condition: building and testing all
  packages takes long enough to slow down work, so that caching pays
  off.

## Pros and cons of the options

### Option 1: npm workspace with packages

- Good: boundaries enforced by declared dependencies; later programs
  are new packages; separate publishing.
- Bad: more configuration at the start; changes across packages.

### Option 2: One package with folders

Amelia's proposal in #5: `core`, `mcp`, `cli`, `owner` as folders of one
package with several entry points.

- Good: the fastest start; one build, one test run, one configuration.
- Bad: the web app needs its own dependencies and build, so it forces a
  split into packages later: folders moved, imports rewritten,
  configuration and CI changed.
- Bad: boundaries held only by discipline; imports across folders creep
  in, and the later split gets more expensive the longer it waits.
- Bad: the memory server would ship with the code that writes ACLs.

### Option 3: Workspace with Turborepo or Nx

- Good: cached builds and tests, task graphs.
- Bad: one more tool and its configuration, for five small packages.

## Links

- Issue #5; related #25 (interfaces and distribution)
- ADR-0005 (agents hold no `acl:Control`), ADR-0008 (sign-in), ADR-0009
  (owner tool), ADR-0012 (memory server), ADR-0018 (contact agent),
  ADR-0022 (runtime), ADR-0023 (credentials), ADR-0026 (toolchain),
  ADR-0028 (interfaces, web and local app)
