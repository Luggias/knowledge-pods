---
summary: The prototype is written in TypeScript 7 on Node.js LTS with npm, Vitest, ESLint with typescript-eslint and Prettier, lefthook, ESM and strict type checks; typescript-eslint does not support TypeScript 7 yet, so TypeScript 6.0.3 is installed for the linter only, as a named exception until it does; Inrupt only signs in; supersedes ADR-0020.
read_when:
  - Adding a dependency, a tool or a language to the repository.
  - Setting up the toolchain, CI jobs or the git hooks.
  - Updating TypeScript, the linter or any pinned version.
  - Asking whether a component should be rewritten for speed or scale.
---

# 0026. TypeScript stack and toolchain

- Status: accepted, amended by ADR-0075 and ADR-0076
- Date: 2026-11-18
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #5

## Context and problem statement

Nothing can be implemented before the language and toolchain are fixed
(`AGENTS.md`, section 5). The memory server, the owner tool, the
command line and the tests have to sign in to Solid servers, read and
write Pods and their ACLs, and expose MCP tools with elicitation
(ADR-0008, ADR-0009, ADR-0012, ADR-0015). Which language does that with
the least code of our own, and what does the choice cost if the system
later serves many users?

ADR-0020 answered this and left open the hooks and the check of
TypeScript 7 against the other tools. That check failed: the current
`typescript-eslint` (8.73.0, 2026-11-17) accepts TypeScript up to 6.0
only and refuses to run with 7. This ADR supersedes ADR-0020: it keeps
every decision of it and adds the TypeScript versions, the hooks, the
module format, the build and the libraries.

## Decision drivers

- A maintained Solid client with client-credentials sign-in, so that
  security-critical sign-in code is not ours to write (ADR-0008)
- An official MCP SDK with elicitation (ADR-0012, ADR-0015)
- RDF and JSON-LD libraries for items, ACLs and documents (ADR-0003,
  ADR-0011)
- Effort for two people before M3
- One toolchain for every package and every test
- Speed, memory use and scaling if the system serves many users, large
  teams or heavy traffic
- Type-aware lint rules, above all a forgotten `await` on a write to a
  Pod, which in ACL code is a security bug
- Health of every dependency: recent release, activity, adoption,
  licence; the latest stable version (`AGENTS.md`, section 6)

## Considered options

Language:

1. TypeScript on Node.js
2. Python
3. Java
4. Rust
5. Go
6. TypeScript for the system, Python for the evaluation

TypeScript version, given that `typescript-eslint` supports 6.0 only:

1. TypeScript 7 for type checks and builds, TypeScript 6.0.3 installed
   for the linter only
2. TypeScript 6.0.3 everywhere
3. TypeScript 7 everywhere and a linter that does not need the
   TypeScript 6 API (Biome, or oxlint with oxlint-tsgolint)

## Decision outcome

Chosen: language Option 1, because only TypeScript has a maintained
Solid client, and the Solid server, the MCP reference SDK and the
spikes already use it. TypeScript version Option 1, because it keeps
the rule of the latest stable version everywhere except where a tool
cannot follow yet, and type-aware linting stays complete. Support for
TypeScript 7 in `typescript-eslint` is in progress and expected soon
(see "Later steps"); this setup is chosen for that reason, so that the
exception ends with a version bump.

Language and runtime:

- Language: TypeScript, latest stable release (7 at the time of
  writing), for type checks and builds.
- Runtime: Node.js, the current LTS release (26 at the time of
  writing); the version is pinned for the repository and CI.
- Module format: ES modules only.
- Type checks: `tsc` with `strict`; scripts run directly with `tsx`.
  A bundler only where a package is published or runs in a browser
  (ADR-0027).
- Package manager: npm, with the lockfile committed. (Amended by
  ADR-0075: pnpm 12.)

The exception for TypeScript 6:

- `typescript-eslint` needs the TypeScript 6 API. TypeScript 6.0.3 is
  installed for the linter only, under the package name `typescript`;
  TypeScript 7 is installed under an alias and runs the type checks
  and builds. Scripts name the TypeScript 7 compiler explicitly,
  because the `tsc` command on the path resolves to 6.
- This is the only exception to the rule of the latest stable version.
  It ends when a stable `typescript-eslint` release supports
  TypeScript 7.

Quality tools:

- Tests: Vitest.
- Lint and format: ESLint with `typescript-eslint` (type-aware rules,
  among them `no-floating-promises`) and Prettier.
- Git hooks: lefthook, installed with `npm install`. (Amended by
  ADR-0075: installed with `pnpm install`.) Before a commit:
  gitleaks, the checks for `shared-data/` and the em dash, and lint and
  format of the staged files. Before a push: type checks and unit
  tests. CI runs all of them again, since hooks can be skipped
  locally. (Amended by ADR-0076: before a push the type check only;
  the tests run only in CI.) gitleaks stays a tool installed outside
  npm. (Amended by ADR-0075: outside the package manager.)
- CI: jobs for the repository rules and gitleaks (as today), lint, type
  checks and tests.

Libraries:

- Solid sign-in: `@inrupt/solid-client-authn-node`, which turns client
  credentials into an authenticated `fetch` (ADR-0008). Inrupt is used
  for nothing else.
- Solid access: a thin layer of our own on that `fetch`, with `n3` for
  Turtle, reads and writes items, documents and ACLs, as the spikes
  do. ACLs keep exactly the form ADR-0003 and ADR-0009 require: one
  block per group, the reference to the group document, writes
  conditional on the version read (`If-Match`).
- MCP: `@modelcontextprotocol/sdk`, over stdio first (ADR-0022).
- Validation of items and tool inputs: Zod, which the MCP SDK already
  uses. Items are plain JSON with a fixed JSON-LD context (ADR-0011);
  no JSON-LD processing library.
- Command line: `commander`.
- `privacy.md` front matter: `yaml` (ADR-0024).
- Classification: an OpenAI-compatible HTTP API called with `fetch`,
  with base URL, model and key from configuration; no provider SDK.
  Which provider and model is an open point of ADR-0013.
- Configuration: Node's own `--env-file`; no further library.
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
  likely bug in code that is mostly network requests. Tested on
  2026-11-18: `no-floating-promises` with TypeScript 6.0.3 reports a
  promise returned from another file and not awaited, while
  TypeScript 7.0.2 type-checks the same code.
- Good: the rule of the latest stable version holds for the compiler;
  the exception is limited to one tool and has an end condition.
- Good: the hooks install themselves with `npm install`; nobody has to
  activate them by hand.
- Bad: two TypeScript versions in one repository. The linter sees types
  through TypeScript 6, the build through 7; a difference between them
  would show as a lint finding that the build does not have, or the
  other way round. Editors use the workspace TypeScript, so they have
  to be pointed at 7.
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

- Remove TypeScript 6. Condition: a stable `typescript-eslint` release
  supports TypeScript 7. Status on 2026-11-18: support for TypeScript
  7.1 is in progress in `typescript-eslint` together with the
  TypeScript team; an experimental backend exists and is not yet meant
  for use. The change is a version bump and the removal of the alias;
  no code is expected to change.
- Rewrite a single component in Rust or Go behind the same interface
  (MCP or HTTP). Condition: a hosted runtime (#40) where measured CPU
  or memory per user, not the network or the model, limits how many
  users one machine serves. The boundaries in
  `docs/architecture/overview.md` and the packages of ADR-0027 allow it
  without touching other components.

### Open points

- Whether the evaluation runs in Python against existing benchmarks
  (language Option 6), decided with the evaluation approach (#14).
- The search library for `recall`: MiniSearch is the candidate if full
  text is chosen (#33); its last release is from 2025-09, so its
  health is checked then (settled: ADR-0036).

### Not verified

- The Inrupt sign-in against the hosted server (#70), and that editors
  pointed at TypeScript 7 show the same errors as the build.
- Checked on 2026-11-19 on Node.js 26.13.1 with npm 11.20.0, in the
  spike (`spikes/toolchain/`) and in the repository setup (#5):
  - The spike gives the same results as on 24.12, named in the next
    point, the Inrupt sign-in against CSS 7.3.0 included (6 of 6).
  - lefthook 2.2.2: `npm install` installs the hooks. In a fresh clone
    the pre-commit hook refused an em dash, a file under
    `shared-data/`, a secret (gitleaks), a forgotten `await` and an
    unformatted file, and let a clean commit pass; the pre-push hook
    refused a type error and let a clean push pass.
  - Prettier 3.10.1 formats code and configuration; the same files
    pass ESLint, so the two do not contradict each other.
  - Vitest starts CSS 7.3.0 in memory once per test run and stops it.
- Found in the same setup: npm 11.20 does not run the install scripts
  of dependencies unless they are allowed. The hooks are therefore
  installed by the repository's own `prepare` script, not by
  lefthook's install script; `esbuild` and `fsevents` work without
  theirs. In a clone whose `core.hooksPath` still points to
  `.githooks`, lefthook refuses to install; the `prepare` script
  resets that setting.
- Checked by a spike on 2026-11-18, on Node.js 24.12, with a workspace
  of a library on a given `fetch` and an entry package (PR #66):
  the TypeScript 7.0.2 type check and build with project references
  pass; ESLint with TypeScript 6.0.3 reports a forgotten `await`
  across packages; Vitest 5.1.1 and `tsx` work; the Inrupt library
  signs in with client credentials against CSS 7.3.0, locally, in 6
  of 6 runs. Found in the same spike: a test that imports another
  package fails without a build, because packages export `dist/`; an
  alias to `src/` in the Vitest configuration lets tests run without
  a build.

## Pros and cons of the options

Registry state on 2026-11-17, latest version and its release:

| | Solid client | MCP SDK | RDF and JSON-LD |
|---|---|---|---|
| TypeScript | `@inrupt/solid-client` 4.0.0 (2026-09), `solid-client-authn-node` 5.0.3 (2026-10) | 1.32.2 (2026-10) | `n3` 2.13 (2026-10), Comunica 5.4 (2026-10) |
| Python | `solid-file` 0.2.1, `solidclient` 0.1.10, `solid-oidc-client` 0.0.4, all last released 2023 | `mcp` 2.3.0 (2026-10) | `rdflib` 7.6 (2026-02), `PyLD` 3.3 (2026-09) |
| Java | Inrupt client 1.3.1 (2025-01) | not found on Maven Central under the expected group | Jena, RDF4J |
| Rust | none found | `rmcp` 3.10.0 (2026-11) | `oxigraph` 0.5 (2026-10), `sophia` 0.10 (2026-05) |
| Go | none found | `go-sdk` 1.8.0 (2026-09) | few |

Libraries of this ADR on 2026-11-18, all MIT unless named: `zod`
4.6.7, `commander` 15.1.0, `yaml` 2.9.1 (ISC), `tsx` 4.23.15, `n3`
2.13.12, `@modelcontextprotocol/sdk` 1.32.2, `lefthook` 2.2.2,
`prettier` 3.10.1, `eslint` 10.15.0, `typescript-eslint` 8.73.0,
`vitest` 5.1.1, `@inrupt/solid-client-authn-node` 5.0.3, TypeScript
7.0.2 (Apache-2.0) and 6.0.3, Node.js 26.13.1 LTS.

### Language Option 1: TypeScript on Node.js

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

### Language Option 2: Python

- Good: official MCP SDK; Mem0, benchmarks and most memory research
  tooling are Python (#24, #14).
- Good: well-known to many researchers.
- Bad: no maintained Solid client. Client-credentials sign-in with
  DPoP-bound tokens and WAC handling would be ours to write and test,
  security-critical code outside the research question.
- Bad: slower than every other option for CPU work.

### Language Option 3: Java

- Good: fast and efficient under load; virtual threads handle many
  parallel requests.
- Good: mature RDF libraries.
- Bad: the Inrupt Java client has had no release since January 2025.
- Bad: an official MCP SDK was not found under the expected Maven
  group; to be checked if the option comes back.
- Bad: heavier toolchain for a command line and a small server.

### Language Option 4: Rust

- Good: fastest option, lowest memory use, a single binary per
  component; strongest choice for a hosted runtime with many users.
- Good: active MCP SDK and RDF libraries.
- Bad: no Solid client. Sign-in, DPoP and WAC handling would be ours.
- Bad: highest effort for two people before M3.

### Language Option 5: Go

- Good: fast, low memory use, simple concurrency; a single binary.
- Good: official MCP SDK.
- Bad: no Solid client and few RDF libraries.
- Bad: one more language that neither the Solid server nor the spikes
  use.

### Language Option 6: TypeScript for the system, Python for the evaluation

- Good: each part in the ecosystem that has its tools: Solid and MCP in
  TypeScript, benchmarks and Mem0 in Python. The evaluation talks to
  the memory server only through MCP, so no code is shared.
- Bad: two toolchains in one repository, CI for both.
- Not chosen now: it depends on the evaluation approach (#14), which is
  open.

### TypeScript version Option 1: 7 for builds, 6.0.3 for the linter

- Good: the latest compiler for everything but the linter; complete
  type-aware rules.
- Bad: two versions to keep apart; the `tsc` command resolves to 6, so
  scripts and editors have to name 7.

### TypeScript version Option 2: 6.0.3 everywhere

- Good: one version, the simplest setup; what `typescript-eslint`
  supports.
- Bad: the whole project on an older compiler, against the rule of the
  latest stable version; the slower compiler.

### TypeScript version Option 3: 7 everywhere, another linter

- Good: one version, the latest; Biome (one tool for lint and format)
  or oxlint with oxlint-tsgolint (type-aware rules on the TypeScript 7
  checker) are fast.
- Bad: Biome infers types itself, without the TypeScript compiler, and
  catches fewer type-aware cases, among them promises returned from
  library types; how many it misses in our code is not measured.
- Bad: oxlint's type-aware mode is younger and less proven than
  `typescript-eslint`.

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
  dependency, more code of our own); Jest (needs extra setup for
  TypeScript and ES modules).
- Lint and format: ESLint with `typescript-eslint` and Prettier (most
  rules, type-aware); Biome 2.6 (one tool, much faster, fewer
  type-aware rules); oxlint with oxlint-tsgolint (fast, type-aware on
  TypeScript 7, younger).
- Git hooks: lefthook (one file, installs itself with npm, runs checks
  in parallel); the shell script in `.githooks/` (no dependency, but
  activated by hand and every check is shell code); husky with
  lint-staged (common, two packages); the pre-commit framework (needs
  Python).
- Module format: ES modules (what the MCP SDK and current libraries
  expect); CommonJS (interop problems).
- Build: `tsc --strict` and `tsx` (no bundler until one is needed); a
  bundler such as tsup from the start (only needed to publish).
- Items: plain JSON with a fixed context and Zod (one validation
  library, which the MCP SDK uses); `jsonld.js` (expansion and framing
  that the project does not need).
- Turtle: `n3` (small, maintained, used by the spikes); `rdflib` (much
  larger, brings its own store).
- Command line: `commander` (subcommands and help); Node's `parseArgs`
  (no dependency, the rest written by us).
- Classification call: an OpenAI-compatible API over `fetch` (works
  with several providers and a local model, no SDK); one provider's
  SDK (ties the code to one provider); the Vercel AI SDK (one more
  layer).
- Configuration: `--env-file` (built into Node); `dotenv` (a
  dependency for the same thing).

## Links

- Issue #5; related #12 (Solid server), #14 (evaluation), #24 (Mem0),
  #33 (search), #40 (agent runtime)
- Supersedes ADR-0020
- ADR-0008 (client credentials), ADR-0011 (items), ADR-0012 (MCP
  server), ADR-0013 (classification), ADR-0015 (elicitation), ADR-0017
  (retrieval), ADR-0021 (Solid server), ADR-0022 (runtime), ADR-0024
  (`privacy.md`), ADR-0027 (repository layout)
- TypeScript 7 support in `typescript-eslint`:
  https://github.com/typescript-eslint/typescript-eslint/issues/10940
- `spikes/css/` (the spikes in JavaScript on Node.js)
