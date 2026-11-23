---
summary: A demo web app for the presentation is built now, in demo/ outside the npm workspace, with Vite, React and TypeScript; its core flow (a user stores a memory, shares it with another user, whose agent loads it into its context) runs live through browser sign-in and our libraries and is shown as a calm animation driven by its real events, with agents as orbs and memory as moving particles; the rest may be prepared; it reimplements no rule, is not the owner tool's web app and is deleted when that exists.
read_when:
  - Building or changing the demo app, or preparing the presentation and the demo video.
  - Adding a dependency to demo/, or deciding whether code belongs in demo/ or in a package.
  - Starting the real web app of the owner tool (ADR-0009, ADR-0028).
---

# 0038. A demo web app for the presentation

- Status: proposed
- Date: 2026-11-22
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: none; decided by Lukas while planning the demo

## Context and problem statement

The project video is due on 2026-12-02: 90 seconds, non-technical,
standing alone, shown at the Student Conference before the oral
presentation, which follows on 2026-12-08. ADR-0028 builds the command line first and the owner
tool's web app and local app after the prototype; the supervisors
asked on 2026-11-12 to put the UI on hold (#39). A presentation that
shows privacy-aware sharing only in a terminal conveys its key moment,
an owner deciding what a reader may see, poorly. The libraries run in
a browser and receive an authenticated `fetch` (ADR-0027), so a
browser front end needs no logic of its own.

## Decision drivers

- A convincing presentation of the core feature, in the video by
  2026-12-02 and in the presentation on 2026-12-08: one
  user stores a memory and shares it, another user's agent loads it
  into its context
- Honesty: nothing the presentation shows as the system's function is
  faked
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

A. Sign-in in the browser and our libraries for the core flow, with
   prepared data for the rest
B. A local server in `demo/` over the command line's functions
C. Recorded data only

How prepared parts are shown:

a. Like live parts, without a label; the core flow is always live
b. With a visible label "recorded" or "simulated" on every part that
   is not live

## Decision outcome

Chosen options: "Option 1" with "Option A" and "Option a", because
they show the core feature in the browser with real data, keep the
presentation free of labels, and the browser sign-in is the one part
the real web app needs anyway (ADR-0031, Later steps). Labels are not
needed because the core flow, the only thing the presentation claims
as working, is never prepared.

What it is:

- A web app for the presentation and the demo video. It is not the
  owner tool's web app of ADR-0009 and ADR-0028, and it is deleted
  when that exists; its browser sign-in may move into it.
- Its core flow, the feature the presentation is about:
  1. user A's agent stores a memory (`remember`);
  2. A shares its topic with user B, deciding on the items that wait
     for release (the review before the first reader, ADR-0014);
  3. user B's agent loads A's memory into its context (`recall` across
     Pods, ADR-0017), marked as data from A (ADR-0012).
- Around it, as needed for the story: signing in, the owner's topics
  and their readers, waiting items.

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

- The core flow runs live: it signs in through the browser with
  `@inrupt/solid-client-authn-browser` 5.0.3 (Solid-OIDC against the
  local Community Solid Server, ADR-0021), passes its `fetch` to the
  libraries and calls `remember`, the sharing of the owner tool and
  `recall` for real. It signs in as test accounts of the local server.
- Everything else may be prepared: example memory seeded before the
  presentation, accounts and contacts set up in advance, and screens
  outside the core flow filled with data recorded with `kp ... --json`
  (specification 1.5) or written by hand.
- Prepared parts are shown like live ones, without a label.
- The demo reimplements no rule. Prepared data are display data only;
  a decision such as which items are held back always comes from the
  libraries or from a recording of them.

The visualisation (Lukas, 2026-11-22):

- The demo shows the core flow as an animation that viewers can
  follow: how a memory is stored, how it is accessed, how it is
  shared, and what the agents do.
- Agents are shown as orbs (the Orb of React Bits); a session at work
  makes its orb move. Memory items travel as visible particles along
  paths between the actors: user A's agent, the memory server, A's
  Pod and its topic containers, the review before the first reader,
  and user B's agent.
- Every animation is triggered by a real event of the core flow (the
  result of `remember`, of the sharing, of `recall`), so the picture
  shows what happened, not a script. An item held back for review
  stops at the review and moves on only when the owner releases it;
  an item B's agent recalls leaves A's Pod and enters B's context,
  marked as data from A.
- Calm and uncluttered: few actors on screen at a time, one movement
  per step, short labels, no decoration that carries no information;
  the motion settings of the operating system ("reduce motion") are
  respected.
- Libraries, in `demo/` only: `motion` 14.14.0 (MIT) for the
  animations; the Orb of React Bits, copied into `demo/` as source as
  React Bits intends, with its licence notice (MIT with the Commons
  Clause: use as part of an application is allowed, selling the
  component is not); `ogl` 1.0.11, which the Orb draws with (WebGL).

Who:

- Both students build it, split by screen, in parallel with the core.
  Which screens each takes is agreed between them.

### Consequences

- Good: the presentation shows the core feature in a form anyone can
  follow, and it is real: a follow-up question ("show that live")
  needs no excuse.
- Good: the browser sign-in is built once and reused by the real web
  app.
- Good: no labels distract from the story.
- Bad: the core flow has to work by about 2026-11-30, when the real
  recordings for the video are made, and for the presentation (tasks 3.1, 4.1, 4.3,
  4.4); without it there is no demo of the core feature, only of its
  surroundings.
- Bad: without labels the audience cannot tell prepared parts from
  live ones; the presenters say it when asked.
- Bad: time on the demo is time not on the core during M3 and M4; M3
  (2026-11-27) slips further.
- Bad: it goes against the supervisors' request to put the UI on hold;
  they should hear why.
- Bad: one more set of dependencies and one more way to sign in to
  keep working until the presentation.
- Good: the animation makes the invisible parts visible (where a
  memory lies, the review, who reads it), which a screen of lists
  cannot.
- Bad: the animation is extra work beyond the screens; WebGL (the
  Orb) may run slowly on a weak machine or a projector's laptop.
- Bad: `ogl` has had no release since 2025-01; React Bits' licence is
  not plain MIT (Commons Clause), which is fine for the demo and has
  to be checked again before anything is sold.

### Limits

- The demo shows what the core does; it is not evidence on its own.
  The evaluation (#14) is.
- Prepared screens outside the core flow show behaviour at the time of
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

### Not verified

- That the Orb runs smoothly on the machine used for the presentation;
  checked in the run-through (task D.4), with a still image as the
  fallback if WebGL is too slow.

## Pros and cons of the options

### Option 1: A small demo web app

- Good: shows the flows convincingly; small; uses the libraries.
- Bad: takes time from the core; partly throwaway.

### Option 2: The full web app now

- Good: a complete product.
- Bad: every function of specification 1.5 in a browser, about six to
  eight days; does not fit before 2026-12-02 next to the core; needs
  #65 decided first.

### Option 3: Recorded output only

- Good: about a day; nothing can break during the presentation.
- Bad: not live; builds nothing for later.

### Option 4: No front end

- Good: all time on the core and the evaluation; ADR-0028 as it is.
- Bad: the presentation shows terminals only.

### Option A: Browser sign-in and the libraries for the core flow

- Good: the core feature runs for real; the sign-in is reused later;
  the rest can be prepared per screen.
- Bad: about half a day to set up the browser sign-in; test accounts
  need passwords on the local server; the core flow must be built in
  time.

### Option B: A local server over the command line

- Good: no sign-in in the browser.
- Bad: a second server to run during the presentation; throwaway; does
  nothing for the real web app.

### Option C: Recorded data only

- Good: the most robust.
- Bad: shows nothing live.

### Option a: Prepared parts without a label, core always live

- Good: a clean presentation; honest, because what is claimed as
  working is never prepared.
- Bad: the audience cannot see which surrounding parts are prepared.

### Option b: A label on every part that is not live

- Good: the audience sees at a glance what is live.
- Bad: labels distract from the story; not needed when the core flow
  is live.

The visualisation was weighed against screens of lists and forms
only: less work and nothing to slow down, but the flow between the
actors (where a memory lies, the review, who reads it) stays
invisible, and that flow is what the presentation is about. Rejected.

Whether the core flow itself may be prepared was also weighed: it
would make the demo independent of the core's progress, but the
presentation would then show a function the system may not have,
which a follow-up question would expose. Rejected.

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
- React Bits, Orb: https://reactbits.dev/backgrounds/orb (licence:
  https://github.com/DavidHDev/react-bits)
- Motion: https://motion.dev/
