---
summary: The owner tool's app is first built as a local app, the package `app`, started by `kp app` on the user's machine; a server of its own on 127.0.0.1 serves the built page and an interface for it, refuses every request without the token of this start and with a foreign host name, signs in as the person with the keychain credentials of ADR-0031, runs the owner tool's functions in Node and starts the memory server over MCP stdio for the chat; the browser page holds no Solid token, the person's nor an agent's; the hosted web app, which needs a browser sign-in of the person and MCP over HTTP, is a later step; React and Vite build the page; answers #65.
read_when:
  - Building or changing the app's server, its interface or how it starts the memory server.
  - Deciding where a credential of the person or of an agent may be held.
  - Adding the hosted web app or a desktop window.
---

# 0063. The local app runs on the user's machine

- Status: accepted
- Date: 2026-12-05
- Deciders: Lukas Kapferer
- Issue: #65

## Context and problem statement

The owner tool works as a web app and as a local app (ADR-0009,
ADR-0028), and the app has a chat that reaches memory only through the
memory server (ADR-0062). #65 asks who serves the app and whom its
users therefore trust, how the app gets to the agents' credentials
(ADR-0023), and how it opens a link (ADR-0019). The answers decide
where the person's and the agents' credentials are held, and so what a
flaw in a page could reach. One of the two is built first, for the
presentation on 2026-12-08 (ADR-0062).

## Decision drivers

- Credentials never leave the user's control (ADR-0023); the person's
  lie in the keychain (ADR-0031), the agents' in their files.
- The memory server runs on the user's machine and is reached over MCP
  stdio (ADR-0022).
- A page in a browser can be reached by other pages and by other
  programs on the machine; what it holds is exposed to its flaws.
- Nothing in the design depends on one of the two forms (ADR-0028).
- One sign-in of the person for the command line and the app.
- Needed live on 2026-12-08 (ADR-0062).

## Considered options

1. A local app: a server of ours on the user's machine serves the page
   and does the work; the page holds no credentials.
2. A hosted web app: a server on the internet serves the page; the
   person signs in in the browser; the memory server is reached over
   MCP over HTTP.
3. A local server for the memory server only, and the person signed
   in in the page through the browser (Solid-OIDC), the page calling
   `owner-tool` itself.
4. A desktop window (Electron or Tauri) around the page.
5. The page served by Vite's development server, as on the branch
   `feat/demo-free-use`.

Keeping foreign text from the person's power to change access:

- p. Rendering rules in every view: text never as HTML, a policy
  without inline scripts, a lint rule and a test.
- q. As p, and the chat on an origin of its own whose page holds no
  token for the owner's commands.
- r. As p, and every command that gives access needs a one-time code
  that only the server's own dialog shows.

Building the page:

- a. React with Vite.
- b. Preact with Vite.
- c. No framework: TypeScript and the DOM.

## Decision outcome

Chosen: "Option 1" with "p" and "a", because it keeps every credential where
ADR-0022, ADR-0023 and ADR-0031 put it, reuses the person's sign-in of
the command line, and gives a page that holds nothing a flaw could
take. Option 2 stays the later step.

The local app:

- The local app is the package `app` (ADR-0062). `kp app` starts it
  and opens the page in the user's browser.
- It starts a server of its own on 127.0.0.1, never on another
  address. The server serves the built page and an interface that the
  page calls; it does nothing the page could not ask of it through
  that interface.
- Each start makes a random token. `kp app` opens the page with it,
  and the server refuses every request of the interface that does not
  carry it, and every request whose `Host` is not the server's own
  address and port, written as `127.0.0.1` or as `localhost` (against
  DNS rebinding). It sends no CORS headers,
  so no other origin may read its answers.
- The server signs in as the person with the keychain credentials of
  ADR-0031, through `signin` (ADR-0034), once when it starts. The
  owner tool's actions run in the server, through `owner-tool`, with
  that `fetch` (ADR-0009). The person reads their own Pod the same
  way.
- For the chat the server starts the memory server as a child process
  and talks to it over MCP stdio (ADR-0022), as a harness does; it
  names the agent (ADR-0023, ADR-0039). The memory server signs in as
  that agent with the agent's credentials file. The app never reads
  that file: which agent the chat works as, and whether it can sign
  in, the memory server reports through a request of its own over the
  same connection, which is no tool and so never reaches the model
  (specification of the app).
- What others share with the person, the app reads signed in as the
  person: every grant names the person's own WebID next to the agent
  (ADR-0006), and the person may read the grant directory that names
  the containers (ADR-0004, specification 1.2). The Pods of others it
  asks are those of the person's source list, as for the memory server
  (ADR-0055). The app holds no connection signed in as an agent.
- The page holds no Solid token, the person's nor an agent's, and no
  key of a model. It talks only to the app's server.
- The page never renders text from a Pod, a model or the memory server
  as HTML: memory, replies, names and labels are text. It runs only
  scripts of its own origin, under a Content-Security-Policy without
  inline scripts or `eval` (inline styles: ADR-0065). A lint rule forbids writing HTML into the
  page in `app`, and a test puts markup and script into items, replies
  and names in every view and checks that none of it runs. Other
  people's memory, and anything a model wrote, is shown in the same
  page that can change access; these rules are what keeps the one from
  reaching the other.
- The start values are those of ADR-0039, read by the server; the
  chat's model is one of them (ADR-0062).
- The server runs as long as `kp app` runs, and stops the memory
  server when it stops.

Who serves, and whom the user trusts:

- In the local app the user's own machine serves the page, from the
  installed package. The user trusts what they installed, as for the
  command line; no one else serves the page or sees what it does.

Links:

- Until the contact agent and invitations are built (ADR-0018,
  ADR-0019), the app opens no link by itself. A link is pasted into the
  app or given to the command line. Registering the app as the handler
  of a link scheme is a later step.

Building the page:

- The page is written with React and built with Vite; `@vitejs/plugin-react`
  connects the two. Playwright tests the app end to end in a browser
  (ADR-0049, which allowed it for `demo/` only, now for `app`). These
  dependencies of ADR-0038 and ADR-0049 move into the workspace with
  `app`, each at its latest stable version.

### Consequences

- Good: no Solid credential reaches a page. A flaw in the page reaches
  the interface of the server, which gives what the person could do
  with the app, but no Solid token to take away; the token of this
  start, which the page holds, ends with `kp app`.
- Good: the person signs in once, with what `kp setup` already made;
  the command line and the app share it.
- Good: the chat is a harness as ADR-0022 expects one: a local process
  that starts the memory server over stdio.
- Good: no server to run or pay for; nothing reachable from the
  network.
- Bad: every device needs Node, the package and `kp setup`, as for the
  command line (ADR-0022).
- Bad: the keychain entry is readable by every Node program of the
  user on macOS (`docs/report-notes.md`); the app adds one more such
  program, not a new exposure.
- Bad: a server of ours with an interface to protect: the token, the
  host check and the binding to 127.0.0.1 are code we write and test.
- Bad: React and Vite become dependencies of the workspace, with the
  upkeep that brings.
- Bad: a tab in the browser, not a window of its own as the project
  film showed.

### Limits

- The separation of foreign text from the person's power to change
  access rests on the page's rendering and its policy, which is our
  code and the browser's, not on the Solid server. A single place that
  writes text as HTML would undo it; the lint rule and the test are
  there to find such a place. Running the chat on an origin of its own
  was weighed and not taken: other people's memory also reaches the
  views of the owner, through "Shared with me" and through items the
  model stores with `remember`.
- Another program of the same user on the same machine can read the
  token from the arguments `kp app` passes to the browser, and call the
  interface. Such a program can read the keychain entry anyway
  (ADR-0031, limits); the app adds no exposure beyond it. The page
  takes the token out of its address when it loads and keeps it for
  its tab only, so it stays in no history or bookmark.
- The arguments of a process are visible to other accounts of the same
  machine too (`ps`), for as long as the browser was started with
  them. On a machine shared with other accounts, one of them can read
  the token while that browser runs and call the interface as the
  person. Not addressed in the prototype, which runs on a machine of
  one person; passing the token another way (a file only the user can
  read, or a first page that sets it) is the fix if that changes.
- The person's sign-in lasts as long as the server runs; a stolen
  machine with the app running is signed in.

### Later steps

- The hosted web app (Option 2). Condition: users who cannot install
  Node, or one setup for several devices. It needs the person's sign-in
  in the browser (Solid-OIDC, the alternative of ADR-0031), MCP over
  HTTP with a sign-in from the app to the memory server (ADR-0022,
  later steps), and a decision on who hosts it and what its users must
  trust.
- A desktop window (Option 4). Condition: users want a window of its
  own, or the app needs what a browser tab cannot do (a link scheme,
  a menu bar). It needs an ADR for Electron or Tauri.
- The app as the handler of invitation links. Condition: ADR-0019 is
  built.

### Open points

- What others share with the person is read by the app alone
  (`GET /api/shared`, specification of the app); the command line has
  no command for it, though ADR-0028 asks for every action of the owner
  tool there. Whether one is added, or the exception is recorded, is
  open (#263).

## Pros and cons of the options

### Option 1: A local app

- Good: credentials stay where the ADRs put them; the page holds none.
- Good: one sign-in for the command line and the app.
- Bad: installation per device; a local interface to protect.

### Option 2: A hosted web app

- Good: nothing to install; works on any device with a browser.
- Bad: the person signs in in the page; the page holds a token that can
  change access.
- Bad: the memory server is not a local process any more: MCP over
  HTTP and a sign-in to it are needed before the chat works (ADR-0022).
- Bad: someone hosts it and is trusted by every user; a cost to run.

### Option 3: Person in the page, memory server local

- Good: the usual shape of a Solid web app; no server of ours for the
  owner's actions.
- Bad: the person's token, which can change access, lies in the page.
- Bad: two sign-ins of the person, keychain for the command line and
  browser for the app, and the browser sign-in is not built (ADR-0031).

### Option 4: A desktop window

- Good: looks like the app in the project film; can register a link
  scheme.
- Bad: Electron or Tauri as a new, large dependency and a build per
  operating system; more to review than a tab.

### Option 5: Vite's development server

- Good: running on 2026-12-05.
- Bad: a development tool, not a way to ship; it served every file of
  the repository to the network when bound to the local network (the
  security review of that branch), and it does not sign in as the
  person or start the memory server.

### p. Rendering rules in every view

- Good: protects every view, since other people's memory reaches the
  owner's views too ("Shared with me", items the model stored).
- Bad: rests on our code and the browser; one careless place undoes
  it, which the lint rule and the test are to find.

### q. The chat on an origin of its own

- Good: a flaw in the chat's page holds no token for the owner's
  commands.
- Bad: protects the chat only; "Shared with me" and the Pod view show
  foreign text in the owner's origin anyway. Two ports, two tokens and
  a frame.

### r. A one-time code for commands that give access

- Good: a command that gives access needs a second, separate step.
- Bad: a script in the same page can read the dialog and send the
  code; little gained against the threat it is meant for.

### a. React with Vite

- Good: the page of the branch `feat/demo-free-use` and the project
  film's design exist in it; ADR-0038 and ADR-0049 already checked
  these dependencies.
- Bad: a large dependency for a page of a few views.

### b. Preact with Vite

- Good: much smaller, mostly the same interface.
- Bad: the existing page would have to be ported and retested; little
  gain for a local page.

### c. No framework

- Good: no dependency.
- Bad: the state of six views written by hand; more code to review.

## Links

- ADR-0009 and ADR-0028 (the owner tool as web app and local app),
  ADR-0022 (memory server local), ADR-0023 (agent credentials),
  ADR-0031 (person's sign-in), ADR-0034 (`signin`), ADR-0039 (start
  values), ADR-0038 and ADR-0049 (the page's dependencies, for
  `demo/`), ADR-0062 (the chat), ADR-0064 (the presentation),
  ADR-0065 (the composer's effects and inline styles), ADR-0066 (the
  microphone).
- Issue #65.
