---
summary: The repository's package manager is pnpm 12 with its strict node_modules layout and the lockfile committed, so that a package can only import what it declares; packages refer to each other with the workspace protocol, the pnpm version is pinned in package.json, and lefthook is installed by pnpm install; demo/ stays on npm until it is removed. Amends ADR-0026 and ADR-0027.
read_when:
  - Installing dependencies, adding or changing a dependency, or changing package.json or the lockfile.
  - Changing CI, lefthook or a script that calls the package manager.
  - Adding a package to the workspace.
---

# 0075. The package manager is pnpm

- Status: proposed
- Date: 2026-12-11
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #212

## Context and problem statement

ADR-0026 chose npm and rejected pnpm 12 as "one more tool". ADR-0027
requires that "a package imports another only through what it exports
and only if it declares the dependency", but npm puts every dependency
flat into one `node_modules`, so a package can import a dependency that
only another package declares, and nothing notices. The workspace has
since grown to seven packages (`core`, `memory`, `memory-server`,
`owner-tool`, `cli`, `signin`, `app`) and a `test/` folder that imports
from several of them. A spike on 2026-12-11 found three such undeclared
imports in `test/` (`@modelcontextprotocol/sdk`, `zod`,
`@playwright/test`). Which package manager does the repository use?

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
PR mit ADR"), because it is the only option under which the rule of
ADR-0027 holds for every import, static or not, and the spike showed
that the Solid server and the test suite run under the strict layout.

ADR-0026's rule "Package manager: npm, with the lockfile committed"
becomes:

- Package manager: pnpm 12, with its default (strict) layout and
  `pnpm-lock.yaml` committed. The pnpm version is pinned in the root
  `package.json` (`packageManager`). CI installs with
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

Further rules:

- Dependencies' install scripts stay off unless a package needs one;
  none does today (ADR-0026: `esbuild` and `fsevents` work without
  theirs, the hooks come from the root `prepare` script).
- `demo/` keeps its own npm lockfile until it is removed after
  ADR-0064; it is not part of the workspace.

### Consequences

- Good: an import of an undeclared package fails in the type check,
  the lint and the tests, in CI and locally; the rule of ADR-0027
  needs no reviewer.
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
- Bad: one tool more than with npm, which comes with Node.js.

### Limits

- pnpm checks imports between packages, not which version range a
  package declares; a range that is too wide still goes unnoticed.
- `demo/` keeps npm's flat layout until it is removed.

### Not verified

- Checked on 2026-12-11 on Node.js 26.14.0 with pnpm 12.26.0, on a
  copy of `main` at `e697493`: install, `build` (with the app's page),
  `typecheck`, `lint` and `format:check` pass; `pnpm test` passes 1411
  of 1412 tests, the Community Solid Server started under the strict
  layout. The one failure, `kp agent add --default` in
  `packages/cli/src/program.test.ts`, timed out after 20 s while the
  file took 393 s, and passes alone in 9 s; whether it also times out
  under npm on a loaded machine is not checked (#212).
- The run of `pnpm install` with the hooks (`prepare`) in a fresh
  clone, and CI on GitHub, are checked by the PR that makes the switch.

## Pros and cons of the options

### Option 1: pnpm 12 with its strict layout

- Good: every import of an undeclared package fails, also dynamic ones
  and those in `test/`.
- Good: found three undeclared imports on its first run.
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
- ADR-0021 (tests against a Solid server), ADR-0063 (the local app,
  run from a clone), ADR-0064 (after which `demo/` is removed).
- Issue #212.
- pnpm documentation, workspaces and the `workspace:` protocol:
  https://pnpm.io/workspaces
