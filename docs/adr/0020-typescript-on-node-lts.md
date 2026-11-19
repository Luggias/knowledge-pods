---
summary: The prototype is written in TypeScript on Node.js LTS with npm, Vitest, ESLint with typescript-eslint and Prettier, because only TypeScript has a maintained Solid client; Python, Java, Rust and Go were weighed, including speed and scaling, and a condition for switching a component is named.
read_when:
  - Adding a dependency, a tool or a language to the repository.
  - Setting up the toolchain, CI jobs or the pre-commit hook.
  - Asking whether a component should be rewritten for speed or scale.
---

# 0020. TypeScript on Node.js LTS

- Status: superseded by ADR-0026
- Date: 2026-11-17
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #5

## Context and problem statement

Nothing can be implemented before the language and toolchain are fixed
(`AGENTS.md`, section 5). The memory server, the owner tool and the
tests have to sign in to Solid servers, read and write Pods and their
ACLs, and expose MCP tools with elicitation (ADR-0008, ADR-0009,
ADR-0012, ADR-0015). Which language does that with the least code of
our own, and what does the choice cost if the system later serves many
users?

## Decision drivers

- A maintained Solid client with client-credentials sign-in, so that
  security-critical sign-in code is not ours to write (ADR-0008)
- An official MCP SDK with elicitation (ADR-0012, ADR-0015)
- RDF and JSON-LD libraries for items, ACLs and documents (ADR-0003,
  ADR-0011)
- Effort for two people before M3
- One toolchain for memory server, owner tool and tests
- Speed, memory use and scaling if the system serves many users, large
  teams or heavy traffic
- Health of every dependency: recent release, activity, adoption,
  licence (`AGENTS.md`, section 6)

## Considered options

1. TypeScript on Node.js
2. Python
3. Java
4. Rust
5. Go
6. TypeScript for the system, Python for the evaluation

## Decision outcome

Chosen option: "Option 1", because only TypeScript has a maintained
Solid client, and the Solid server, the MCP reference SDK and the
spikes already use it.

- Language: TypeScript, latest stable release.
- Runtime: Node.js, the current LTS release (26 at the time of
  writing); the version is pinned for the repository and CI.
- Package manager: npm, with the lockfile committed.
- Tests: Vitest.
- Lint and format: ESLint with `typescript-eslint` (type-aware rules)
  and Prettier.
- Solid sign-in: `@inrupt/solid-client-authn-node`, which turns client
  credentials into an authenticated `fetch` (ADR-0008). Inrupt is used
  for nothing else.
- Solid access: a thin layer of our own on that `fetch`, with `n3` for
  Turtle, reads and writes items, documents and ACLs, as the spikes
  do. ACLs keep exactly the form ADR-0003 and ADR-0009 require: one
  block per group, the reference to the group document, writes
  conditional on the version read (`If-Match`).
- MCP: `@modelcontextprotocol/sdk`.
- Further dependencies are added only with the health check of
  `AGENTS.md` and recorded in the PR that adds them.
- Scripts under `spikes/` keep their own dependencies (`AGENTS.md`,
  section 5).

### Consequences

- Good: sign-in, DPoP and Pod access come from maintained libraries,
  not from our code.
- Good: one language for every component and every test; the spikes
  can become tests without a rewrite.
- Good: type-aware lint rules catch a forgotten `await`, the most
  likely bug in code that is mostly network requests.
- Bad: Node.js uses more memory and less CPU efficiency per instance
  than Rust, Go or Java. It matters little while each user runs their
  own memory server (ADR-0012); it would matter for a hosted runtime
  that serves many users (#40).
- Bad: CPU-heavy work (full-text search, parsing many items) blocks
  the event loop of a process. With the number of items in the
  prototype it takes milliseconds (ADR-0017).
- Bad: the memory research tools (Mem0, benchmarks) are Python and
  cannot be used as libraries (#24, #14).
- Bad: four tools for lint and format (ESLint, `typescript-eslint`,
  Prettier and their configuration) instead of one.

### Limits

- The choice is made for the prototype and for one memory server per
  user. It says nothing about a hosted runtime for many users.

### Later steps

- Rewrite a single component in Rust or Go behind the same interface
  (MCP or HTTP). Condition: a hosted runtime (#40) where measured CPU
  or memory per user, not the network or the model, limits how many
  users one machine serves. The boundaries in
  `docs/architecture/overview.md` allow it without touching other
  components.

### Open points

- Whether the evaluation runs in Python against existing benchmarks
  (Option 6), decided with the evaluation approach (#14).
- The repository layout: one package or several (memory server, owner
  tool, shared library) (#5).
- Whether the pre-commit hook stays a shell script or moves to a hook
  manager such as lefthook, with lint and format added (#5).

### Not verified

- That TypeScript 7 (new native compiler, 7.0.2 on 2026-11-17) works
  with `typescript-eslint`, Vitest and the Inrupt sign-in library;
  checked when the toolchain is set up (#5).
- That `@inrupt/solid-client-authn-node` signs in with client
  credentials against the Solid server chosen in #12; the spikes used
  the server's token endpoint directly.

## Pros and cons of the options

Registry state on 2026-11-17, latest version and its release:

| | Solid client | MCP SDK | RDF and JSON-LD |
|---|---|---|---|
| TypeScript | `@inrupt/solid-client` 4.0.0 (2026-09), `solid-client-authn-node` 5.0.3 (2026-10) | 1.32.2 (2026-10) | `n3` 2.13 (2026-10), Comunica 5.4 (2026-10) |
| Python | `solid-file` 0.2.1, `solidclient` 0.1.10, `solid-oidc-client` 0.0.4, all last released 2023 | `mcp` 2.3.0 (2026-10) | `rdflib` 7.6 (2026-02), `PyLD` 3.3 (2026-09) |
| Java | Inrupt client 1.3.1 (2025-01) | not found on Maven Central under the expected group | Jena, RDF4J |
| Rust | none found | `rmcp` 3.10.0 (2026-11) | `oxigraph` 0.5 (2026-10), `sophia` 0.10 (2026-05) |
| Go | none found | `go-sdk` 1.8.0 (2026-09) | few |

### Option 1: TypeScript on Node.js

- Good: maintained Solid client, including client-credentials sign-in;
  the Solid server itself is TypeScript.
- Good: the MCP SDK is the reference implementation, elicitation
  included.
- Good: the spikes run in it; least effort before M3.
- Good: asynchronous I/O suits a component that mostly waits for Pods
  and models.
- Bad: less efficient per instance than Rust, Go or Java; CPU work
  blocks the event loop.
- Bad: no access to the Python memory research tools.

### Option 2: Python

- Good: official MCP SDK; Mem0, benchmarks and most memory research
  tooling are Python (#24, #14).
- Good: well-known to many researchers.
- Bad: no maintained Solid client. Client-credentials sign-in with
  DPoP-bound tokens and WAC handling would be ours to write and test,
  security-critical code outside the research question.
- Bad: slower than every other option for CPU work.

### Option 3: Java

- Good: fast and efficient under load; virtual threads handle many
  parallel requests.
- Good: mature RDF libraries.
- Bad: the Inrupt Java client has had no release since January 2025.
- Bad: an official MCP SDK was not found under the expected Maven
  group; to be checked if the option comes back.
- Bad: heavier toolchain for a command line and a small server.

### Option 4: Rust

- Good: fastest option, lowest memory use, a single binary per
  component; strongest choice for a hosted runtime with many users.
- Good: active MCP SDK and RDF libraries.
- Bad: no Solid client. Sign-in, DPoP and WAC handling would be ours.
- Bad: highest effort for two people before M3.

### Option 5: Go

- Good: fast, low memory use, simple concurrency; a single binary.
- Good: official MCP SDK.
- Bad: no Solid client and few RDF libraries.
- Bad: one more language that neither the Solid server nor the spikes
  use.

### Option 6: TypeScript for the system, Python for the evaluation

- Good: each part in the ecosystem that has its tools: Solid and MCP in
  TypeScript, benchmarks and Mem0 in Python. The evaluation talks to
  the memory server only through MCP, so no code is shared.
- Bad: two toolchains in one repository, CI for both.
- Not chosen now: it depends on the evaluation approach (#14), which is
  open.

### Toolchain within TypeScript

Considered for each part, chosen first:

- Solid access: Inrupt for sign-in only, our own layer for resources
  and ACLs (one way to reach a Pod; the ACL form is ours to control;
  a little more code of our own); Inrupt also for resources, our own
  layer for ACLs only (less code, two ways to reach a Pod, Inrupt's
  handling of JSON-LD items not checked); Inrupt for everything,
  ACLs included (least code; whether its ACL functions keep one block
  per group, the reference to the group document and `If-Match` is
  not tested, and a different form would break the comparison of
  ADR-0009).
- Runtime: Node.js LTS (what the Solid server and the Inrupt libraries
  are tested on); Bun 1.4 (faster, more compatibility gaps); Deno
  (different module and permission model).
- Package manager: npm (no extra tool, already used by the spikes);
  pnpm 12 (stricter and faster, one more tool).
- Tests: Vitest (mocks, coverage, watch mode); `node:test` (no
  dependency, more code of our own).
- Lint and format: ESLint with `typescript-eslint` and Prettier (most
  rules, type-aware); Biome 2.6 (one tool, much faster, fewer
  type-aware rules).

## Links

- Issue #5; related #12 (Solid server), #14 (evaluation), #24 (Mem0),
  #40 (agent runtime)
- ADR-0008 (client credentials), ADR-0011 (items), ADR-0012 (MCP
  server), ADR-0015 (elicitation), ADR-0017 (retrieval)
- `spikes/css/` (the spikes in JavaScript on Node.js)
