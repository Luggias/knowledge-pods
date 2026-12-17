---
summary: The development tools of the demo, in demo/ only: Playwright 1.65.1 tests the browser sign-in end to end on the presenter's installed Google Chrome, Inrupt's Node sign-in lets the setup script write the test agents, the root's ESLint setup lints the demo, and the React type packages serve TypeScript; none of it runs in CI; amends the list of demo libraries of ADR-0038.
read_when:
  - Adding or changing a test of the demo, or a dependency in demo/.
  - Running the demo's tests, lint or type check on another machine or in CI.
---

# 0049. Development tools of the demo

- Status: superseded by ADR-0064
- Date: 2026-11-25
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #124

## Context and problem statement

The demo signs in through the browser with
`@inrupt/solid-client-authn-browser` (ADR-0038). Task D.1 has to show
that a test account signs in and its Pod is read in the browser, and
check first two points ADR-0038 leaves open: whether the server's
consent page offers an agent's WebID, and whether one page holds the
three sign-ins of the core flow. The sign-in leaves the page: it goes
to the Solid server on `localhost`, through its login and consent
pages, and back to the demo on `127.0.0.1`. ADR-0038 names the demo's
libraries exactly and names no development tool: none to test the
sign-in, none for the script that sets up the test accounts, none to
lint the demo. Vitest (ADR-0026) runs in Node or, in its browser mode,
inside a page it controls. This ADR decides the demo's development
tools as one set; the test tool is the main question, the setup
script's sign-in and the lint are weighed below it.

## Decision drivers

- The sign-in is checked again after every change, not once
- The check runs the real sign-in, across the two origins, with the
  server's own pages
- Little setup and nothing downloaded beyond the npm packages, five
  days before the recording
- The demo stays outside the workspace and its rules (ADR-0038)

## Considered options

1. Playwright (`@playwright/test`), driving the installed Google
   Chrome
2. Playwright, driving the Chromium that Playwright downloads
3. Vitest in browser mode
4. An agent checks the sign-in once in the browser pane of its
   harness and the result is recorded in the demo's README
5. A person checks it by hand

## Decision outcome

Chosen option: "Option 1", because it runs the real sign-in again on
every change and needs no browser download.

This amends the rule of ADR-0038 that lists the demo's libraries
("Libraries, in `demo/` only: `motion` 14.14.0 (MIT) for the
animations; the Orb of React Bits ...; `ogl` 1.0.11"). The list now
also holds, in `demo/` only and pinned exactly (ADR-0026):

- `@playwright/test` 1.65.1 (Apache-2.0), as a development
  dependency, for the browser tests of the demo.
- `@types/react` 19.3.2 and `@types/react-dom` 19.3.0 (MIT), as
  development dependencies, which TypeScript needs for React 19.3.1.
- `@inrupt/solid-client-authn-node` 5.0.3 (MIT) and `@types/node`
  26.6.6 (MIT), as development dependencies, for the script that sets
  up the demo's test accounts: it writes the agents' documents into
  the Pods (specification 1.3) and has to be signed in for that. Both
  are in the repository already, in the same versions (ADR-0026,
  ADR-0034).
- `eslint` 10.15.0 (MIT), `typescript-eslint` 8.73.0 (MIT) and
  `typescript` 6.0.3 (Apache-2.0), as development dependencies, so
  that the demo is linted with the type-checked rules of the root;
  TypeScript 6.0.3 serves the linter only and TypeScript 7 the type
  check, as in the root (ADR-0026). Same versions as the root.

Rules:

- Playwright drives the Google Chrome installed on the machine
  (`channel: "chrome"`). No browser is downloaded.
- The tests sign in with the demo's test accounts on the local Solid
  server (ADR-0021); their passwords are local test values like those
  of `test/seed.json`, never a real one.
- The tests need the local Solid server running; they seed it, and
  start and stop the Vite development server themselves unless
  `npm run dev` already runs.
- They are not part of the root `npm test` and do not run in CI.
- The demo's lint and type check run in `demo/`, by hand; the root's
  lint leaves `demo/` out.
- Playwright is used for the demo only. Tests of the packages stay
  with Vitest (ADR-0026).

### Consequences

- Good: the sign-in and the two open checks of ADR-0038 are tested in
  a real browser on every run, not stated once.
- Good: the tests run in the browser the demo is presented in.
- Bad: more development dependencies in `demo/`; Playwright alone has
  a release almost every month.
- Bad: the tests run only on a machine with Google Chrome, and their
  result can change with the version of Chrome.
- Bad: CI checks nothing in `demo/`: not the tests, not the lint, not
  the type check. A change that breaks the demo is found only when
  someone runs them.

### Limits

- The tests check the sign-in against the local server only, not
  against a hosted Solid server.

## Pros and cons of the options

### Option 1: Playwright with the installed Chrome

- Good: runs the real sign-in through both origins and the server's
  pages; checked again on every run; no download; the presentation
  browser.
- Bad: a new dependency; needs Chrome on the machine; not run in CI;
  results follow the Chrome version.

### Option 2: Playwright with its own Chromium

- Good: the same browser on every machine, independent of the
  installed Chrome; could run in CI.
- Bad: a download of about 150 MB from Playwright's servers and a
  setup step on each machine; not the browser of the presentation.

### Option 3: Vitest in browser mode

- Good: no new test runner; the test framework of ADR-0026.
- Bad: the tests run inside a page Vitest controls; the sign-in leaves
  that page for the server's login and consent pages on another
  origin, which this mode does not follow; it needs a browser provider
  as well, Playwright or WebdriverIO, so it adds a dependency too.

### Option 4: An agent checks once in its browser pane

- Good: no new dependency; the person can watch; the result is
  recorded.
- Bad: checked once; a later change can break the sign-in unnoticed
  until the recording.

### Option 5: A person checks by hand

- Good: no dependency and no work for an agent.
- Bad: costs the person's time on every check; the record is weaker;
  a later change can break the sign-in unnoticed.

### How the setup script signs in

Weighed for the script that sets up the test accounts; chosen: Inrupt's
Node library, as above.

- Inrupt's Node library in `demo/`. Good: the sign-in the repository
  uses already, in the same version. Bad: two more development
  dependencies in `demo/`.
- The script in the root workspace, reusing the helpers of the tests
  through Vitest. Good: no dependency in `demo/`. Bad: part of the
  demo lives outside `demo/`, which ADR-0038 keeps apart so that it
  can be deleted whole; a test runner runs a script.
- A sign-in written by hand (token request and DPoP proof with Node's
  own cryptography). Good: no dependency. Bad: security-relevant code
  of our own, which the library exists to avoid.

### Whether the demo is linted

Chosen: a lint of its own, as above.

- The root's linter with the root's rules, in `demo/`. Good: the same
  standard as the packages (Definition of Done). Bad: three more
  development dependencies in `demo/`, and a second TypeScript there
  for the linter.
- No lint, only the type check. Good: no dependency. Bad: code that is
  shown live is held to a lower standard than the rest.

## Links

- Amends ADR-0038 (the demo's libraries)
- ADR-0021 (local Solid server), ADR-0026 (dependencies, Vitest),
  ADR-0027 (workspace)
- Issue #124 (task D.1)
- Playwright, browsers and channels:
  https://playwright.dev/docs/browsers
