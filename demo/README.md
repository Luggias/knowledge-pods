# Demo

The demo web app for the presentation (ADR-0038). It lives outside the
npm workspace and is deleted when the owner tool's web app exists.
So far it holds task D.1: the browser sign-in against the local Solid
server, for the three roles of the core flow (A's agent, A as the
person, B's agent).

It runs only on the presenter's machine, from the Vite development
server on `127.0.0.1`, and is never built or deployed (ADR-0038,
condition 1).

## Start

From the root of the repository, start the local Solid server
(README, "Solid server"):

```bash
npm run solid
```

Then, in `demo/`:

```bash
npm install
```

```bash
npm run seed
```

```bash
npm run dev
```

and open http://127.0.0.1:5173/.

`npm run seed` creates two invented people, Ana and Ben (`seed.json`),
each with an account, a Pod and a default agent (specification 1.3,
steps 2 to 5), and links the agent's WebID to the account so that the
server's consent page offers it. Their passwords are local test values,
never real ones. Running it again changes nothing.

## Signing in

Each role has a "Sign in" button. The server's login and consent pages
open in a window of their own; at the consent page, choose the WebID:
the agent's (`.../knowledge-pods/agents/default#id`) for an agent, the
profile (`.../profile/card#me`) for the person. The window closes, and
the page holds the sign-in for as long as it is open.

The window is what lets one page hold three sign-ins: the Inrupt
library keeps a session's keys in memory, so a sign-in that leaves the
page would lose the others. The window passes the server's answer back
to the page, which completes the sign-in itself.

"Read Pod" reads the app folder `knowledge-pods/` of the role's
person. The person reads it (200); an agent is refused (403) until the
owner grants it access, which the seed does not do.

## Tests

The browser tests (ADR-0049) drive the installed Google Chrome and
download no browser. They need the local Solid server running; they
seed it and start and stop Vite themselves:

```bash
npm run test:e2e
```

They check that a person signs in and the page reads their Pod, that
the consent page offers the agent's WebID, and that one page holds
the three sign-ins with the server telling them apart. They are not
part of the root `npm test` and do not run in CI.

```bash
npm run typecheck
```
