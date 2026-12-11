---
summary: The repository's package manager is pnpm 12 with its strict node_modules layout and the lockfile committed, so that a package cannot import what only another package declares; stand/ and test/ are workspace packages too and the root holds only tools; packages refer to each other with the workspace protocol, the pnpm version is pinned in package.json, and lefthook is installed by pnpm install; demo/ stays on npm until it is removed. Amends ADR-0026 and ADR-0027.
read_when:
  - Installing dependencies, adding or changing a dependency, or changing package.json or the lockfile.
  - Changing CI, lefthook or a script that calls the package manager.
  - Adding a package to the workspace.
---

# 0075. The package manager is pnpm

- Status: accepted
- Date: 2026-12-11
- Deciders: Lukas Kapferer
- Issue: #212

## Context and problem statement

ADR-0026 chose npm and rejected pnpm 12 as "one more tool". ADR-0027
requires that "a package imports another only through what it exports
and only if it declares the dependency", but npm puts every dependency
flat into one `node_modules`, so a package can import a dependency that
only another package declares, and nothing notices. The workspace has
since grown to seven packages (`core`, `memory`, `memory-server`,
`owner-tool`, `cli`, `signin`, `app`) and the folders `test/` and
`stand/` that import from several of them. A spike on 2026-12-11 found
three such undeclared imports in `test/` (`@modelcontextprotocol/sdk`,
`zod`, `@playwright/test`), and the review of the switch found that
`stand/` imports the workspace packages without declaring them. Which
package manager does the repository use?

## Decision drivers

- The rule of ADR-0027 that a package imports only what it declares is
  checked by a machine, not by review.
- Setup effort for everyone who clones the repository: both students,
  the supervisors, and the people who run the local app from a clone
  (ADR-0063).
- The Community Solid Server, which loads its components through
  Components.js from `node_modules` at run time, and the Inrupt
  libraries keep working (ADR-0021, ADR-0026).
- Few tools (the reason ADR-0026 gave against pnpm).
- The same install in CI and locally, from the committed lockfile.

## Considered options

1. pnpm 12 with its strict layout
2. pnpm 12 with `node-linker=hoisted` (a flat layout like npm's)
3. npm, with an ESLint rule against undeclared imports
4. npm, declaring only the three dependencies the spike found

## Decision outcome

Chosen option: "Option 1", decided by Lukas (2026-12-11, #212: "Eine
PR mit ADR"), because it is the only option under which a package
cannot import, statically or not, a dependency that only another
package declares (except what the root declares and what the test
aliases resolve, see "Limits"), and the spike showed that the Solid
server and the test suite run under the strict layout.

ADR-0026's rule "Package manager: npm, with the lockfile committed"
becomes:

- Package manager: pnpm 12, with its default (strict) layout and
  `pnpm-lock.yaml` committed. The pnpm version is pinned in the root
  `package.json` (`packageManager`). CI sets pnpm up with the action
  `pnpm/action-setup`, which reads that version, and installs with
  `pnpm install --frozen-lockfile`.

ADR-0026's rule "Git hooks: lefthook, installed with `npm install`"
becomes: lefthook, installed with `pnpm install` (by the root
`prepare` script, as before). Its sentence "gitleaks stays a tool
installed outside npm" becomes: gitleaks stays a tool installed
outside the package manager.

ADR-0027's rule "npm workspaces, without a build orchestrator" becomes:

- pnpm workspaces (`pnpm-workspace.yaml`), without a build
  orchestrator. A package names another of the workspace with
  `workspace:*`, so that it always resolves to the folder in the
  repository and never to a package of the same name in a registry.
  Only `pnpm publish` and `pnpm pack` turn `workspace:*` into a
  version, so a package is published with them (ADR-0028), never with
  `npm publish`.
- Code outside `packages/` that Node runs or that imports other
  packages is a private workspace package of its own (`stand/` and
  `test/` today), which declares what it imports; what it takes from
  the root's tools, such as the test runner, it need not declare. The
  root `package.json`
  declares only tools (compiler, linter, formatter, test runner, git
  hooks, the Solid server for `pnpm run solid`), because every package
  can resolve what the root declares.

Further rules:

- Dependencies' install scripts stay off unless a package needs one;
  none does today (`fsevents` works without its own, ADR-0026; the
  hooks come from the root `prepare` script).
- `demo/` keeps its own npm lockfile until it is removed after
  ADR-0064; it is not part of the workspace. The spikes under
  `spikes/` keep theirs as well (AGENTS.md section 5).

### Consequences

- Good: an import of a package that only another package declares
  fails, in CI and locally, when Node or the type check resolves it;
  for those imports the rule of ADR-0027 needs no reviewer.
- Good: no version changes: the lockfile was converted with
  `pnpm import` from `package-lock.json`, so the switch changes the
  layout of `node_modules`, not what is installed.
- Good: `workspace:*` closes the gap through which a package of the
  same name in a registry could be installed instead of the local one.
- Good: installs are faster and share one store on the machine.
- Bad: everyone who clones the repository installs pnpm first
  (`brew install pnpm` or the standalone installer). Node.js 26
  ships no `corepack`, which used to provide it.
- Bad: commands change for everyone (`pnpm test`, `pnpm run lint`,
  `pnpm exec` instead of `npx`), in documentation, hooks, CI and the
  texts the tools print.
- Bad: pnpm links a package's binaries only into that package, so
  `kp` is no longer on the root's path and `npx kp` does not work in a
  clone; the README names how to call it.
- Bad: one tool more than with npm, which comes with Node.js.

### Limits

- pnpm checks imports between packages, not which version range a
  package declares; a range that is too wide still goes unnoticed.
- Node looks for a module in the `node_modules` of every folder above
  the importing file, so every package resolves what the root declares
  without declaring it itself; keeping the root to tools keeps this gap
  small, it does not close it.
- Tests and the type check of `test/` resolve `@knowledge-pods/*`
  through aliases to the sources (`vitest.config.ts`,
  `test/tsconfig.json`), so a missing workspace dependency shows only
  when Node runs the code directly, as for `stand/`.
- `demo/` keeps npm's flat layout until it is removed.

### Not verified

- Checked on 2026-12-11 with pnpm 12.26.0, on a copy of `main` at
  `e697493` on Node.js 26.14.0 and on the branch of the switch on
  Node.js 26.13.1 (the version in `.nvmrc`): install, `build` (with the
  app's page), `typecheck`, `lint` and `format:check` pass; `pnpm test`
  passes 1411 of 1412 tests in each run, the Community Solid Server
  started under the strict layout. Each run had one test time out
  after 20 s, a different one each time (`kp agent add --default` in
  `packages/cli/src/program.test.ts`, then a test in
  `packages/owner-tool/src/share.test.ts`); both pass alone. A third
  run, on the branch with pnpm 12.29.0, passed all 1412. Under npm, on
  the branch of #250 merged with `main`, the full suite had the same
  kind of timeout (`kp setup on a new Pod asks once` in
  `program.test.ts`, passes alone in 9 s), so the timeouts come from
  load, not from pnpm.
- CI on GitHub passed on the pull request of the switch (#255,
  2026-12-11). In a fresh clone of `main` at `4af3463` (Node.js
  26.13.1, pnpm 12.29.0, 2026-12-11), `pnpm install --frozen-lockfile`
  ran the root's `prepare`, which installed the `pre-commit` and
  `pre-push` hooks; `lefthook validate` passed and the `pre-push` hook
  ran. The pnpm store on that machine was filled already, so the time
  of a first install was not measured.

## Pros and cons of the options

### Option 1: pnpm 12 with its strict layout

- Good: an import of a package that only another package declares
  fails, also a dynamic one, when Node or the type check resolves it,
  in `packages/`, `stand/` and `test/`; not under the test aliases
  (see "Limits").
- Good: found three undeclared imports in `test/` on its first run,
  and the undeclared workspace imports of `stand/`.
- Bad: does not catch an import of what the root declares; the root
  has to stay limited to tools.
- Good: faster installs, one store per machine.
- Bad: one tool more, to be installed by everyone who clones the
  repository; no `corepack` in Node.js 26.
- Bad: CI, lefthook, documentation and printed texts change.
- Bad: a dependency that looks up modules it does not declare at run
  time breaks; the Community Solid Server does not (checked), others
  added later may.

### Option 2: pnpm 12 with `node-linker=hoisted`

- Good: the fallback if a dependency breaks under the strict layout.
- Bad: gives up the check that is the reason for the switch, and keeps
  the cost of the extra tool.

### Option 3: npm, with an ESLint rule against undeclared imports

- Good: no new tool; a rule such as
  `import-x/no-extraneous-dependencies` checks static imports.
- Bad: a new dev dependency with its own health check (AGENTS.md
  section 6).
- Bad: checks only what the linter sees: static imports in linted
  files; a dynamic import or a configuration file outside the lint
  passes.

### Option 4: npm, declaring only the three dependencies found

- Good: the least change; fixes what the spike found.
- Bad: the next undeclared import is again noticed by nobody.

## Links

- Amends ADR-0026 (package manager, lefthook installation) and
  ADR-0027 (workspaces).
- ADR-0021 (tests against a Solid server), ADR-0028 (`cli` and
  `memory-server` published on npm), ADR-0063 (the local app, run from
  a clone), ADR-0064 (after which `demo/` is removed).
- Issue #212.
- pnpm documentation, workspaces and the `workspace:` protocol:
  https://pnpm.io/workspaces
