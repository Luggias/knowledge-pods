---
summary: A demo web app for the presentation is built now, in demo/ outside the npm workspace, with Vite, React and TypeScript; its core flow (a user stores a memory, shares it with another user, whose agent loads it into its context) runs live through browser sign-in and our libraries and is shown as a calm animation driven by its real events, with agents as orbs and memory as moving particles; the rest may be prepared; it reimplements no rule, is not the owner tool's web app and is deleted when that exists.
read_when:
  - Building or changing the demo app, or preparing the presentation and the demo video.
  - Adding a dependency to demo/, or deciding whether code belongs in demo/ or in a package.
  - Starting the real web app of the owner tool (ADR-0009, ADR-0028).
---

# 0038. A demo web app for the presentation

- Status: accepted (Lukas and Amelia, 2026-11-25, review of PR #106),
  amended by ADR-0049, ADR-0050 and ADR-0051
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
- Honesty: the core flow, the one function the presentation claims as
  working, is never faked; the screens around it illustrate it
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
  owner tool's web app of ADR-0009 and ADR-0028; it is deleted once
  that web app exists (Later steps), and its browser sign-in may move
  into it.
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
  `recall` for real, signed in as the design has each step done: A's
  agent stores (`remember`), A as the person shares, since only the
  person holds `acl:Control` (ADR-0005, ADR-0031), and B's agent
  reads (`recall`). For an agent, the agent's WebID is chosen at the
  server's consent page, which is linked to the person's account
  (specification 1.3), so that the read the demo shows is the agent's,
  as the design enforces it (ADR-0006), not the person's (Lukas,
  2026-11-25, from Amelia's review). These are three sign-ins of test
  accounts of the local server, one after another; this is checked
  first in task D.1 (Open points).
- The classification runs from the browser with its endpoint and key
  in the page (Lukas, 2026-11-25), under five conditions:
  1. the demo runs only on the presenter's machine, from the Vite
     development server bound to `127.0.0.1`; it is never built with
     the key (a build writes it into `dist/`), deployed or published;
  2. the key comes from a git-ignored environment file the presenter
     fills in (the variable needs Vite's `VITE_` prefix, which puts
     it into the page); its name, without a value, stands in
     `demo/.env.example`;
  3. it is a key of its own with a spending limit, revoked after the
     presentation;
  4. no developer tools, network log, page source or environment file
     appear in the video or on the projector;
  5. the provider follows #67, with both students' agreement on its
     cost (AGENTS.md).
- The request to the classification uses the browser's plain
  `fetch`, never the signed-in one of the Solid session, which would
  send the person's or agent's access token to the provider.
- Until task 5.2 the placeholder holds every item back (ADR-0014); the
  story says so, since an unlabelled screen would otherwise show it as
  a classification. (Amended by ADR-0051: the recording and the
  presentation run on the model of task 5.2; the placeholder only if
  5.2 is not done on 2026-11-30 and both students choose it.)
- Everything else may be prepared: example memory seeded before the
  presentation, accounts and contacts set up in advance, and screens
  outside the core flow filled with data recorded with `kp ... --json`
  (specification 1.5) or written by hand.
- Prepared parts are shown like live ones, without a label. Lukas
  kept this on 2026-11-25 against Amelia's review, which asked to
  label them or to allow recordings only (Pros and cons). Amelia
  accepted it on one condition, which holds: no prepared screen shows
  a function as working that the prototype does not have on the day
  of the recording.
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
  and user B's agent. (Amended by ADR-0050: the review is a sheet
  beside the Pod, not a station on a path.)
- Every animation is triggered by a real event of the core flow (the
  result of `remember`, of the sharing, of `recall`), so the picture
  shows what happened, not a script. An item held back for review
  stops at the review and moves on only when the owner releases it
  (amended by ADR-0050: a waiting item is a ring on its dot);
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
  (Amended by ADR-0049: the demo's development tools are added to
  the list.)

Who:

- Lukas builds it (tasks D.1 to D.4, about four days) and also takes
  the evaluation (ADR-0043), in parallel with the core
  (Lukas, 2026-11-25).
- To make room, groups of readers (task 5.6) move to after the
  presentation; the demo's question then names its reader as "1
  person" (ADR-0044). Weighed: cutting the evaluation first (fewer
  results for the report), both (most room, both drawbacks), or
  nothing (an unrealistic plan that slips where it happens to).

### Consequences

- Good: the presentation shows the core feature in a form anyone can
  follow, and its core flow is real: a follow-up question ("show that
  live") about it needs no excuse.
- Good: the browser sign-in is built once and reused by the real web
  app.
- Good: no labels distract from the story.
- Bad: the core flow has to work by about 2026-11-30, when the real
  recordings for the video are made, and for the presentation (tasks 3.1, 4.1, 4.3,
  4.4); without it there is no demo of the core feature, only of its
  surroundings.
- Bad: without labels the audience cannot tell prepared parts from
  live ones; the presenters say it when asked, the stand-alone video
  cannot.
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
- There is no fallback for the core flow (Lukas, 2026-11-25): if it
  does not run in the browser by the recordings for the video (about
  2026-11-30), the video of 2026-12-02 cannot show the core feature
  live. If so, both students decide together on 2026-11-30 what the
  video shows. (Amended by ADR-0051: the live presentation has a
  fallback, a recorded full run of the story.)
- The supervisors asked to put the UI on hold (#39); they hear why
  before the recordings.
- The demo's sign-in uses a `fetch` of the browser, which follows
  redirects (ADR-0048, Limits); it reads through `core`, which refuses
  a 3xx, and runs against the local server only.
- The key of the classification lies in the page's code, readable by
  anyone who opens the page; the conditions under "Data" keep that to
  the presenter's own machine.

### Later steps

- Build the owner tool's web app (ADR-0009, ADR-0028, #65) on the same
  libraries and the browser sign-in, and delete `demo/`. Condition:
  after hand-in, or once the core is complete.

### Open points

- Whether the local Community Solid Server accepts the demo's browser
  sign-in as a client without registration, or needs a client
  identifier document (ADR-0031, Later steps); checked when the demo
  signs in for the first time.
- Whether the consent page of the local server offers the agent's
  WebID for a browser sign-in, and whether one page can hold the three
  sessions of the core flow; checked first in task D.1. If not, a
  local helper that signs in with the agent's client credentials is
  the fallback, which brings back Option B and amends this ADR.
- Whether the provider of #67 accepts requests from the page's origin
  (CORS); checked with the provider.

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

Weighed after Amelia's review of PR #106 (Lukas, 2026-11-25):

- Prepared screens: only recordings of the real libraries, never
  written by hand (honest without labels, but every screen needs a
  real run first), or labels (Option b). Neither taken; Option a
  stays.
- Sign-in: as the person (simplest, but shows another access than the
  design enforces), or a local helper (certain, but Option B). Neither
  taken; chosen: the agent's WebID at the consent page for the agents'
  steps.
- Classification: the placeholder until task 5.2 (no key in the page,
  but every item waits), or a local proxy holding the key (the real
  model, but Option B). Neither taken; chosen: the key in the page,
  under the conditions under "Data".
- A fallback for the core flow: decide on 2026-11-30, or earlier on
  2026-11-28, and record the real flow in the terminal instead (honest,
  but less polished). Neither taken; there is no fallback.
- Who: Lukas on the demo and Amelia on the evaluation (clear, but the
  demo rests on one person), split by screen (faster, but more
  coordination and a later evaluation), or both on the core first (the
  core flow sooner, but the evaluation shrinks). None taken; chosen:
  Lukas builds the demo and takes the evaluation (one person carries
  both next to the core).

## Links

- Amended by ADR-0049 (the demo's development tools)
- Amended by ADR-0050 (the review in the demo is a sheet)
- Amended by ADR-0051 (how the demo runs: the classification of the
  recording, a fallback for the live presentation)
- ADR-0009 and ADR-0028 (the owner tool's web app after the
  prototype), ADR-0021 (local server), ADR-0026 (dependencies),
  ADR-0027 (libraries in a browser), ADR-0031 (browser sign-in as a
  later step, accepted), ADR-0033 (invented example data),
  ADR-0043 (evaluation), ADR-0048 (redirects)
- Issues #39 (UI on hold), #65 (web app and local app), #14
  (evaluation)
- Specification 1.5 (`kp ... --json`)
- Inrupt browser sign-in: https://github.com/inrupt/solid-client-authn-js
- React Bits, Orb: https://reactbits.dev/backgrounds/orb (licence:
  https://github.com/DavidHDev/react-bits)
- Motion: https://motion.dev/
