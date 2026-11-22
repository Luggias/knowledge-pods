---
summary: A demo web app for the presentation is built now, in demo/ outside the npm workspace, with Vite, React and TypeScript; it shows the core flows, signs in through the browser with Inrupt and calls our libraries where they exist, shows recorded or simulated data elsewhere and marks every such part visibly; it reimplements no rule, is not the owner tool's web app and is deleted when that exists.
read_when:
  - Building or changing the demo app, or preparing the presentation and the demo video.
  - Adding a dependency to demo/, or deciding whether code belongs in demo/ or in a package.
  - Starting the real web app of the owner tool (ADR-0009, ADR-0028).
---

# 0037. A demo web app for the presentation

- Status: proposed
- Date: 2026-11-22
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: none; decided by Lukas while planning the demo

## Context and problem statement

The demo video is due on 2026-12-06 and the final presentation on
2026-12-08. ADR-0028 builds the command line first and the owner
tool's web app and local app after the prototype; the supervisors
asked on 2026-11-12 to put the UI on hold (#39). A presentation that
shows privacy-aware sharing only in a terminal conveys its key moment,
an owner deciding what a reader may see, poorly. The libraries run in
a browser and receive an authenticated `fetch` (ADR-0027), so a
browser front end needs no logic of its own.

## Decision drivers

- A convincing presentation of the core flows by 2026-12-06
- Honesty: the audience can tell what runs live and what does not
- Not at the cost of the core prototype (M3, M4)
- Nothing built now that the real web app has to undo
- No second implementation of any rule (ADR-0028: front ends have no
  logic of their own)

## Considered options

What is built:

1. A small demo web app for the presentation
2. The owner tool's full web app now
3. A view of recorded command-line output only, without sign-in
4. No front end before hand-in (ADR-0028 as it stands)

Where its data come from:

A. Sign-in in the browser and our libraries, with recorded data where
   a function is missing or too risky to run live
B. A local server in `demo/` over the command line's functions
C. Recorded data only

## Decision outcome

Chosen options: "Option 1" with "Option A", because they show the
flows in the browser with real data wherever the core can provide it,
and the browser sign-in is the one part the real web app needs anyway
(ADR-0031, Later steps).

What it is:

- A web app for the presentation and the demo video. It is not the
  owner tool's web app of ADR-0009 and ADR-0028, and it is deleted
  when that exists; its browser sign-in may move into it.
- It shows the core flows: signing in, the owner's topics and their
  readers, items waiting for the owner with release or keep private,
  sharing a topic with a contact, and what a reader then recalls.

Where it lives and what it uses:

- In `demo/` at the root of the repository, outside the npm workspace,
  with a `package.json` of its own; the packages of ADR-0027 do not
  depend on it, and its lint rules are its own.
- Vite 8.3.8, `@vitejs/plugin-react` 6.3.0, React 19.3.1 and
  TypeScript; exact versions pinned (ADR-0026).
- It calls `core`, `memory` and `owner-tool` through local `file:`
  dependencies, never their internals.
- Repository rules hold for it as for everything else: gitleaks, no em
  dash, nothing from `shared-data/`, no personal data. Example people
  and projects are invented (ADR-0033).

Data:

- Live parts sign in through the browser with
  `@inrupt/solid-client-authn-browser` 5.0.3 (Solid-OIDC against the
  local Community Solid Server, ADR-0021) and pass its `fetch` to the
  libraries. They sign in as the test accounts of the local server.
- Where a function is not built yet, or a live call is too risky in
  front of an audience, a screen shows data recorded with
  `kp ... --json` (specification 1.5) or written by hand.
- Every recorded part carries a visible label "recorded" with the time
  of recording; every part written by hand a label "simulated". Live
  parts carry no label.
- The demo reimplements no rule. Hard-coded data are display data
  only; a decision such as which items are held back always comes from
  the libraries or from a recording of them.

Who:

- Both students build it, split by screen, in parallel with the core.
  Which screens each takes is agreed between them.

### Consequences

- Good: the presentation shows the decisive moment in a form anyone
  can follow; recorded fallbacks keep the demo working even if a live
  call fails.
- Good: the browser sign-in is built once and reused by the real web
  app.
- Good: labels keep the presentation honest about what is built.
- Bad: time on the demo is time not on the core during M3 and M4; M3
  (2026-11-27) slips further.
- Bad: it goes against the supervisors' request to put the UI on hold;
  they should hear why.
- Bad: one more set of dependencies and one more way to sign in to
  keep working until the presentation.

### Limits

- The demo shows what the core does; it is not evidence on its own.
  The evaluation (#14) is.
- Recorded and simulated screens show behaviour at the time of
  recording, or as intended.

### Later steps

- Build the owner tool's web app (ADR-0009, ADR-0028, #65) on the same
  libraries and the browser sign-in, and delete `demo/`. Condition:
  after hand-in, or once the core is complete.

### Open points

- Whether the local Community Solid Server accepts the demo's browser
  sign-in as a client without registration, or needs a client
  identifier document (ADR-0031, Later steps); checked when the demo
  signs in for the first time.

## Pros and cons of the options

### Option 1: A small demo web app

- Good: shows the flows convincingly; small; uses the libraries.
- Bad: takes time from the core; partly throwaway.

### Option 2: The full web app now

- Good: a complete product.
- Bad: every function of specification 1.5 in a browser, about six to
  eight days; does not fit before 2026-12-06 next to the core; needs
  #65 decided first.

### Option 3: Recorded output only

- Good: about a day; nothing can break during the presentation.
- Bad: not live; builds nothing for later.

### Option 4: No front end

- Good: all time on the core and the evaluation; ADR-0028 as it is.
- Bad: the presentation shows terminals only.

### Option A: Browser sign-in and the libraries, recorded fallbacks

- Good: real data where available; the sign-in is reused later;
  fallbacks per screen.
- Bad: about half a day to set up the browser sign-in; test accounts
  need passwords on the local server.

### Option B: A local server over the command line

- Good: no sign-in in the browser.
- Bad: a second server to run during the presentation; throwaway; does
  nothing for the real web app.

### Option C: Recorded data only

- Good: the most robust.
- Bad: shows nothing live.

## Links

- ADR-0009 and ADR-0028 (the owner tool's web app after the
  prototype), ADR-0021 (local server), ADR-0026 (dependencies),
  ADR-0027 (libraries in a browser), ADR-0031 (browser sign-in as a
  later step, proposed in PR #81), ADR-0033 (invented example data,
  proposed in PR #81)
- Issues #39 (UI on hold), #65 (web app and local app), #14
  (evaluation)
- Specification 1.5 (`kp ... --json`, PR #101)
- Inrupt browser sign-in: https://github.com/inrupt/solid-client-authn-js
