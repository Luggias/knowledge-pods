---
summary: Before a push, lefthook runs only the type check; the tests run in CI on every pull request and every push to main, so that a push takes seconds instead of about seven minutes and no longer fails on test timeouts that the change did not cause. Amends ADR-0026.
read_when:
  - Changing the git hooks (lefthook.yml) or what runs before a push.
  - Changing CI or the rules for when a pull request may be merged.
  - Making the test suite faster.
---

# 0076. The pre-push hook runs the type check only

- Status: accepted
- Date: 2026-12-11
- Deciders: Lukas Kapferer
- Issue: none (decided in conversation on 2026-12-11)

## Context and problem statement

The pre-push hook runs the type check and the whole test suite. The
suite has 1412 tests in 50 files and takes about seven minutes (415 s
on an idle machine, 342 to 478 s on a loaded one), because every test
file shares one Solid server that runs in Vitest's main process
(ADR-0021), so more processor cores do not help. Under load, tests
that set up a Pod exceed the 20 s timeout: on 2026-12-11 a branch that
changed only Markdown failed four pushes in a row on timeouts in
different tests each time. CI runs the same tests again on every pull
request and every push to `main`.

## Decision drivers

- Time per push: a push should not block the developer for minutes.
- No failed pushes for reasons the change did not cause.
- No change should reach `main` with failing tests.

## Considered options

1. The pre-push hook runs the type check only; the tests run in CI.
2. The pre-push hook runs only the tests the change touches
   (`vitest run --changed origin/main`); the whole suite runs in CI.
3. Several Solid servers, one per worker or shard, so that the suite
   itself becomes faster; the hook stays as it is.
4. A longer timeout for local runs (for example 40 s); the hook stays
   as it is.
5. Keep the hook as it is.

## Decision outcome

Chosen option: 1, decided by Lukas (2026-12-11), because it makes a
push take seconds and removes the failed pushes, while CI already runs
the tests of `pnpm test` on every pull request and every push to
`main`.

ADR-0026's rule "Before a push: type checks and unit tests. CI runs
all of them again, since hooks can be skipped locally." becomes:

- Before a push: the type check. CI runs the hooks' checks again,
  since hooks can be skipped locally, and the tests of `pnpm test`,
  which run only there, on every pull request and every push to
  `main`; a pull request is merged only with CI green
  (`.github/CONTRIBUTING.md`, step 6).

### Consequences

- Good: a push takes about two seconds, and no push fails on a test
  timeout.
- Good: the type check still catches the errors that are cheapest to
  find before a push.
- Bad: a failing test is found only in CI, several minutes after the
  push. Whoever changed code runs `pnpm test` or the affected test file
  before pushing; nothing enforces it.
- Bad: CI does not run on a push to a branch without a pull request,
  so such a branch is tested only once its pull request is open.
- Bad: CI is now the only place that runs the tests of `pnpm test`
  before a merge.

### Limits

- The end-to-end tests (`pnpm run test:e2e`) run neither in CI nor in a
  hook, as before; a green CI says nothing about them.
  (Since issue #276 CI runs them too, in the job `e2e`, so a green CI
  covers them; the hooks still do not run them.)
- The suite does not become faster; CI still takes about seven
  minutes, and the shared Solid server can still make a test time out
  there.
- That a pull request is merged only with CI green is written in
  `.github/CONTRIBUTING.md`. GitHub enforces it since the ruleset on
  `main` requires the CI checks `test`, `lint`, `typecheck` and
  `checks` (2026-12-11); a change to the ruleset would end that.

### Later steps

- Several Solid servers (option 3), when the time CI takes, or timeouts
  in CI, become a problem; it needs a measurement and changes
  ADR-0021's "one server per test run".

## Pros and cons of the options

### Option 1: type check only before a push

- Good: fastest; nothing to configure besides removing one command.
- Good: no failed pushes from timeouts.
- Bad: test failures show only in CI, after the push.

### Option 2: only the tests the change touches

- Good: a push that changes only documentation runs no tests; a code
  change runs a few files, typically one to two minutes.
- Bad: `--changed` follows imports only; a change to a file read at
  run time (JSON, Turtle) selects no test, so CI finds it.
- Bad: a code change still runs the touched tests against the shared
  server, so timeouts stay possible.

### Option 3: several Solid servers

- Good: makes the suite faster locally and in CI, and makes timeouts
  rarer.
- Bad: real work on the test setup, not measured, and it changes
  ADR-0021's rule of one server per test run.
- Bad: the hook still takes minutes.

### Option 4: a longer local timeout

- Good: fewer failed pushes.
- Bad: a push still takes about seven minutes.
- Bad: CI and local runs use different timeouts.

### Option 5: keep the hook

- Good: the tests of `pnpm test` run before code leaves the machine.
- Bad: about seven minutes per push, and failed pushes on timeouts.

## Links

- Amends ADR-0026 (toolchain, git hooks).
- ADR-0021 (one Solid server per test run), ADR-0075 (pnpm runs the
  hooks' commands).
- lefthook: https://lefthook.dev/
