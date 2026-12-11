# Demo

The demo web app for the presentation (ADR-0038). It lives outside the
pnpm workspace and is deleted when the owner tool's web app exists.
So far it holds task D.1: the browser sign-in against the local Solid
server, for the three roles of the core flow (A's agent, A as the
person, B's agent). A is Richard; B is Jonas, or Lea for the film run
(specification "Demo and interface design").

It runs only on the presenter's machine, from the Vite development
server on `127.0.0.1`, and is never built or deployed (ADR-0038,
condition 1).

## Start

From the root of the repository, start the local Solid server
(README, "Solid server"):

```bash
pnpm run solid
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

and open http://127.0.0.1:5173/. For the film run, with Lea's agent in
place of Jonas's, open http://127.0.0.1:5173/?reader=lea instead (the
value is read in any case and trimmed; any other value keeps Jonas).

`npm run seed` creates three invented people, Richard, Jonas and Lea
(`seed.json`, the people of the project film), each with an account, a
Pod and a default agent (specification 1.3, steps 2 to 5), and links
the agent's WebID to the account so that the server's consent page
offers it. Their passwords are local test values,
never real ones. Running it again changes nothing.

## Before each run

```bash
pnpm install --frozen-lockfile && pnpm run build    # at the root, after every pull: the libraries
cd demo
npm ci                     # links core, memory and owner-tool (ADR-0038)
npm run prepare-run
```

`npm run prepare-run` brings the Pods into the state a run of the story
starts from (ADR-0051; specification "Demo and interface design", "How
the demo runs"), and can run again before every run: it seeds the
people if they are missing, gives each Pod the layout of specification
1.2 with the person's default agent entered in the ACLs and named in
the profile (as `kp init` and steps 8 and 9 of `kp agent add --default`
do) and the documented classification, `http://localhost:11434/v1` and
`qwen3:14b` (ADR-0056), in its preferences document (as `kp config set`
does), removes every item from the topic containers and `private/` of
Richard's Pod, the ones of the last run among them, and stores the two
prepared memories again through `remember`, as Richard's agent,
classified by that model (task 5.2). Ollama must run with `qwen3:14b`
pulled; without it the model gives no answer and both memories are held
back without a topic. The memory server of a run needs the same
classification in its start values (`kp config set
classification.endpoint` and `classification.model`, or the variables),
or it holds every memory back as a mismatch. Last it
prints what each stored memory was given (where it lies, its topic, its
type, whether it is about another person): the check after a reset
(ADR-0051). The demo calls `core`, `memory` and `owner-tool` through
`file:` dependencies, so a stale build of the libraries runs stale code:
build them after every pull.

Not in it yet: taking Jonas's and Lea's access to the topic away (task
4.1), the film's topics Product, Investors and Health, Jonas and Lea as
Richard's contacts, and the readers' source lists (ADR-0055). An item the owner cannot delete (an ACL
of its own without the owner) stops the script before it stores
anything; a run that is stopped leaves the two temporary client
credentials "demo prepare" in the account.

## Signing in

Each role has a "Sign in" button. The server's login and consent pages
open in a window of their own; at the consent page, choose the WebID:
the agent's (`.../knowledge-pods/agents/default#id`) for an agent, the
profile (`.../profile/card#me`) for the person. The window closes, and
the page holds the sign-in for as long as it is open.

The window is what lets one page hold three sign-ins: the Inrupt
library keeps a session's keys in memory, so a sign-in that leaves the
page would lose the others. The window passes the server's answer back
to the page, which completes the sign-in itself. One sign-in runs at a
time; a refused sign-in or a window closed by hand shows why.

"Read Pod" reads the app folder `knowledge-pods/` of the role's
person, and for an agent first its own document, which is public. The
person reads the folder (200); an agent is refused (403) until the
owner grants it access, which the seed does not do.

## Tests

The browser tests (ADR-0049) drive the installed Google Chrome and
download no browser. They need the local Solid server running; they
seed it, and start and stop Vite themselves. Stop `npm run dev` first:
a server already on port 5173 is an error, so that the tests never run
the code of another checkout. The Solid server on port 3000 must be
the one of this checkout, since the seed writes into whichever server
answers there:

```bash
npm run test:e2e
```

They check that a person signs in and the page reads their Pod; that
an agent signs in with the WebID chosen at the consent page and reads
its document; that one page holds the three sign-ins with the server
telling them apart, with Jonas's agent or Lea's as the reader; that the
film run keeps `?reader=lea` through a sign-in and a reload, finds the
reader in any case and with spaces, and that any other value keeps
Jonas; that each agent's panel, Lea's included, refuses the person's
WebID; and that a sign-in refused, closed by hand or started while
another runs is handled; and that `npm run prepare-run` leaves exactly
the prepared memories on every run, also after a run added one, gives
every Pod its layout and its named default agent, and reads back what
the classification gave (`e2e/prepare.spec.ts`, run with `npm run
test:prepare`, no browser and no Vite). They are not part of the root `pnpm test` and do not run in
CI.

```bash
npm run typecheck
```

```bash
npm run lint
```

The demo has a lint of its own, with the type-checked rules of the
root (ADR-0049); the root's `pnpm run lint` leaves `demo/` out.
