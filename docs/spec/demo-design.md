---
summary: How the demo looks and moves (tasks D.2 and D.2b) - one design language (dark stage, colour per person, glass, iridescent agent orbs, a liquid drop on a hairline for everything that moves, a line only where access exists, English text) and the story of the demo, each step bound to the real event that triggers it; eleven reference drafts in demo-design/; the same language is a proposal for the product's interface once #65 is decided.
read_when:
  - Building or changing the demo (tasks D.2, D.2b, D.3), its animation or its screens.
  - Designing an interface of the product (owner tool web app, a chat), to start from the same design language.
  - Recording or rehearsing the presentation video.
---

# Demo and interface design

Specification of tasks D.2 and D.2b, a draft. It describes how the demo
of ADR-0038 looks and moves, within the decisions of the ADRs below,
and decides nothing of its own (`docs/agents/documentation.md`). The
reference drafts are in [`demo-design/`](demo-design/).

Rests on: ADR-0038 (the demo, its core flow, live and prepared parts,
the visualisation), ADR-0014 (review before the first reader),
ADR-0029 (procedural items are always held back), ADR-0011 and
ADR-0030 (fields of an item), ADR-0016 (items are replaced, never
edited), ADR-0012 and ADR-0017 (`recall`), ADR-0021 (local Solid
server), ADR-0004 (grant directory, steps 6 and 7), ADR-0033
(invented example people), ADR-0045 and ADR-0046 (an item without a
topic; about another person), all accepted. Parts that rest on
proposed ADRs say so: ADR-0049 (development tools of the demo, PR
#148), ADR-0050 (the review in the demo is a sheet) and ADR-0051 (how
the demo runs).

## Scope

- **Demo:** binding for tasks D.2, D.2b and D.3 once both students
  accept this specification.
- **Product:** a proposal. The owner tool's interfaces come after the
  prototype (ADR-0028) and whether they are a web app or a local app
  is open (#65). The design language below is meant to carry over;
  which parts do is decided with #65 (Open points).

## Principles

1. **Every movement is a real event.** Nothing moves on a timer of its
   own; each animation is started by the result of a call of the core
   flow (ADR-0038). A step that has no event behind it does not move.
   The orbs are the one exception: at rest they drift very slowly, as
   a sign of presence, and while their agent works they turn visibly
   faster ("a session at work makes its orb move", ADR-0038).
2. **Colour means a person.** Each person has a colour family; what
   moves carries the colour of whoever it belongs to or comes from.
   Julia is warm, Jonas is cool.
3. **A line exists only where access exists.** A hairline between an
   agent and a topic means that agent may read or write there. When
   access ends, the line goes.
4. **Show the limits.** Reading is copying: what a reader's agent has
   read stays with it. Passing on is a request, not a lock. The demo's
   chat stands in for a harness. No prepared screen shows a function
   as working that the prototype does not have on the day of the
   recording (ADR-0038).
5. **One movement at a time, calm.** Few actors, one movement per
   step, nothing decorative. With "reduce motion" set, every step jumps
   to its end state.
6. **Mark the exception.** Symbols mark what differs (a lock on a
   private memory), not what is normal.
7. **English** for every text in the demo and the drafts.

## Design language

### Stage

- Black background (`#000`) with a card surface `#0c0c0e`, and two very
  soft colour fields behind the scene: warm at the upper left, cool at
  the lower right.
- **One horizontal axis:** Julia's agent, the shared topic's row in her
  Pod and Jonas's agent sit at one height, so every line is straight.
  When several topics or readers need lines, lines bend at right
  angles with rounded corners (radius 18 px) instead.

### Colour

| Token | Value | Use |
|---|---|---|
| ink | `#f5f5f7` | Text |
| muted | `#8e8e93` | Secondary text, roles |
| hairline | `rgba(245,245,247,.12)`, `.26` while active | Lines |
| glass | `rgba(255,255,255,.07)` | Pod, rows |
| glass, strong | `rgba(26,26,30,.84)` | Sheets, cards, popovers |
| Julia | `#ffb347` to `#ff6f61` | Her drops, avatar, buttons |
| memory tones | amber `#ffb347`, coral `#ff7a59`, rose `#ff9fb6` | One tone per memory, from its owner's family |
| Jonas | `#5ec8c0` to `#8fe3b0` | His drops, avatar |
| destructive | `#ff5f57` | "Stop sharing" |

The agent orbs are iridescent (their hue drifts slowly); they are not
bound to the person colours.

### Type

The system font (SF Pro on the presenter's Mac), sentence case, no
capitals for labels.

| Use | Size and weight |
|---|---|
| Card title | 17 px, 600 |
| Memory content | 13 to 15 px, 500 |
| Topic name, person name | 12.5 to 14 px, 600 |
| Role ("Agent", "Pod"), secondary text | 12 to 12.5 px, 400, muted |
| Chips | 11 to 11.5 px, 500 |

### Materials

- **Glass:** the glass colour, an inner highlight
  (`inset 0 1px 0 rgba(255,255,255,.55)`), a thin inner rim, a soft
  shadow and `backdrop-filter: blur(20px) saturate(140%)`.
- **Strong glass** for sheets, cards and popovers: the strong glass
  colour and a deeper shadow.

### Building blocks

| Block | Look | Draft |
|---|---|---|
| Agent orb | Iridescent sphere of slowly turning colour patches, a fine light rim, only a hint of glow around it (7 %). Two states: at rest a very slow drift; working (from the start of a call until its result) faster turning and a brighter glow. In the build: the Orb of React Bits with `ogl` (ADR-0038) | all |
| Memory server | A small glass node on the axis between an agent and the Pod, labelled "Memory server". A drop pauses there while the item is classified; small chips show what the stored item says: its topic, from the result of `remember`, and, if `aboutOtherPerson` is true, "about another person", read from the stored item by its identifier right after `remember` returns (the result of `remember` does not carry it); then the drop flows on. No rule is evaluated here (ADR-0038). Jonas has his own between the Pod and him; his request and the copies pass through it | `10` |
| Share popover | Opened from a topic row ("Share Work with…"): the contacts as avatars with names, one chosen, then "Share"; mirrors the stop-sharing popover. If it is the topic's first reader, the review sheet follows beside the Pod, flush with it | `11` |
| Pod | Glass card with one row per topic: name, the memory dots, a separator, the reader avatars | `05`, `08` |
| Memory dot | 9 px, in the memory's tone. A thin ring while it waits for review. Badges: an eye when others can read it, a lock when it is private | `05`, `06` |
| Reader avatar | 18 px circle with the initials of first and last name (JS, JG), in the person's colour; overlapping when several | `05`, `06` |
| Hairline | 1.25 px, straight; brighter while something flows | `06` |
| Drop | See "The flow" below | `02`, `06`, `07` |
| Review sheet | Strong glass. The memories the owner tool's review returns (specification 1.5), each with its content, the chip "about another person" where the stored item says so, and the buttons "Include" and "Keep private"; the topic's other memories are listed above them, muted, as needing no review. The review returns no reason, so the sheet shows none beyond stored values | `05` |
| Memory list | The topic row opens in place into one line per memory: dot, content, eye or "only you" with a lock, the chip "shared after review" | `08` |
| Memory card | Opens beside the list. Chips (topic, type), the dot before the title, then sections in plain words: "Who can read it"; "In the review", which says whether the review listed the item and shows its stored values ("about another person", the sensitivity), never a rule; "Your decision"; "Passing it on"; "Details" folded (written by, type, sensitivity, the classifier's confidence in the whole classification, source). In the demo it is a display only, without actions: the prototype has no command that makes a shared item private again. The product proposal adds "Replace" and "Make private" | `08` |
| Context card | Under a reader's agent: "Context of Jonas's agent", one entry per memory with its dot, content and the chip "from Julia" | `07` |
| Popover | Strong glass with a pointer, opened from an avatar; states the consequence before the action | `09` |
| Chat bubbles | Float above the agent's orb; the person's bubble warm, the agent's grey; ticks under the person's bubble | `01` |

The words on screen are plain: the review sheet's button "Include" and
the state "Shared after your review" are what the documents call a
release (ADR-0014, `docs/glossary.md`); "Keep private" declines. The
popover's "Share" gives a reader access. The glossary's terms stay the
ones used in the documents.

### The flow

Everything that moves between actors is a **drop** on a hairline:

- a bead of 6 px radius that swells out of where it starts and is
  absorbed where it ends;
- under an SVG gooey filter (`feGaussianBlur` 3, then an alpha matrix
  `16 -6`), so bead and line fuse like a liquid;
- a short neck of four tapering segments behind the bead;
- a colour trail **only behind** the bead, about 150 px, thinning and
  fading, which fades out after arrival;
- eased in and out (cubic), 1.5 to 1.7 s for a full line.

Its colour is that of the owner of what moves: Julia's memories and her
access are warm, Jonas's request and his avatar are cool, a memory
keeps its own tone.

### Motion

| Moment | Movement | Duration |
|---|---|---|
| A memory arrives | Its slot or dot springs once (damped spring, about 7 %); a warm glow rises outside the Pod's rim and fades | 0.7 s spring, 1.1 s glow |
| Something appears | Fade and rise by 6 px | 0.3 s |
| A badge appears | Scales from 30 % to full with a small spring | 0.5 s |
| An agent receives | Its glow brightens once | 0.9 s |

"Reduce motion": no movement; each step is shown in its end state.

### Labels

- **At rest:** the name in bold ("Julia"), the role quietly below
  ("Agent", "Pod").
- **While something happens:** a short sentence below the actor that
  says what happens ("remembers something", "Jonas can read Work"),
  shown for the length of the step.

### Chat

The person's message gets **one grey tick** when sent and **two ticks
in the colours of the agent's orb** when the agent has read it. The
agent's reply carries a memory chip (dot and content) when it stored
something. The demo's chat stands in for any harness (Principle 4); in
the prototype the conversation belongs to Claude Code, the Claude app
or another harness.

There is no model behind the demo's chat (ADR-0051): a thin
adapter takes the person's message and calls the library directly.

- Julia's message: two ticks when the adapter has taken the message
  and started `remember` with its text; the reply ("Saved under Work.")
  and its chip are filled from the result of `remember`.
- Jonas's message ("What's new in Work?"): his bubble floats at his
  orb; the adapter calls `recall` with `topics: ["work"]` and the
  message as `query`. With no more than `recall.returnAllUpTo` items in
  the searched containers (default 30), every item he may read is
  returned, whatever the query (specification 1.4, Selection).

### Accessibility

- Text contrast on the dark stage at least 4.5:1 for body text.
- Visible focus rings (2 px, warm).
- The memory list is a `listbox` with arrow-key selection; the card is
  announced (`aria-live`).
- Every animation respects "reduce motion".

### Building it

Text that comes from items is rendered by React or set as
`textContent`, never joined into HTML strings: in the product, cards
show items from other people's Pods, which are untrusted (ADR-0012).
The drafts build some cards from strings; they hold constants only.

## The demo story

People and content are invented (ADR-0033). Julia Schneider and Jonas
Gruber work in one team; Lena Hofmann is a colleague they mention. Julia's Pod has the topics Work, Project and Personal.

| # | The viewer sees | Real event | Live or prepared | Draft |
|---|---|---|---|---|
| 1 | Julia writes "Remember: the release is planned for 3 March." One tick, then two; her orb starts working | The adapter takes the message and starts `remember` | Live | `01` |
| 2 | A warm drop leaves the orb, pauses at the memory server while its label shows "Work", flows into the Work row; the slot springs, the Pod glows; the agent replies "Saved under Work." with a memory chip | `remember` classifies and returns the stored item | Live | `01`, `10`, `03` |
| 3 | Two more memories are already in Work: "Lena takes over the frontend from Monday" and "Jonas's code reviews take too long for me" | None on screen; they were stored through `remember` before the recording, so their classification comes from the library | Prepared (seeded through the library) | `05` |
| 4 | Julia opens "Share Work with…" on the Work row and picks Jonas. The review sheet lists the two memories the review returns, each marked "about another person"; the release memory is listed above them as needing no review | The owner tool's review before the first reader returns its list (task 4.1) | Live | `11`, `05` |
| 5 | Julia includes the one about Lena and keeps the one about Jonas private; the rings close, the rose dot gets its lock | Each decision is carried out | Live | `05` |
| 6 | Julia's warm drop draws the line to Jonas; a cool drop comes back and becomes his avatar in the row; the readable memories light up and get their eye | The ACL is written and read back. Both drops are started by this one event of Julia's; the cool one is coloured by whose access it is, not by who acts (Principle 2) | Live | `06` |
| 7 | Jonas writes "What's new in Work?"; his cool request passes his memory server to Julia's Pod; copies of the two readable memories travel back through it to him; his context card shows them "from Julia"; the rose memory does not move | `recall` with `topics: ["work"]` returns the items of Julia's Pod (task 4.4) | Live | `07`, `10` |
| 8 | Optional, if time allows: Julia opens the Work row and the card of the Lena memory | None (display only) | Live, display only | `08` |
| 9 | Optional, if time allows: Julia stops sharing; the line retracts; Jonas's context card stays, marked "read before access ended" | `kp share remove` takes the reader away (specification 1.5) | Live, once that command exists | `09` |

The live presentation runs the whole story. The film of 2026-12-02 is
not this run cut short: it uses short recordings of single steps, and
which step is recorded for which shot of its storyboard is open (Open
points).

The decisions in step 5 and the memories in step 3 follow ADR-0014: the
memories were written while Work had no readers, so they lie in the
topic container; when Work gets its first reader, the owner tool lists
those that meet a rule (here: about another person, ADR-0046). A
declined memory moves to the private container and keeps its topic; the
list shows it in its topic's row with a lock, because the display
groups memories by their `topic`, not by their container.

In step 7, ADR-0038 has a recalled item "leave A's Pod" and enter B's
context. The demo shows this as a copy that travels: the item stays in
Julia's Pod, and what Jonas's agent has read stays in its context even
after access ends (step 9).

Step 7 returns the two memories although none of the words of "What's
new in Work?" occurs in them, because Work holds fewer items than
`recall.returnAllUpTo` (see Chat). The demo relies on that; the value is
not lowered for it, and the reset keeps Work well below it (Amelia's
review of PR #151).

## The story on the placeholder

If task 5.2 is not ready on 2026-11-30, both students choose between
this story and the one above (ADR-0051). It rests on the steps of
`remember` and on the item without a topic (specification 1.4,
ADR-0045). The placeholder of task 3.2
holds every memory back as one item without a topic, so nothing reaches
Work, nothing is reviewed and nothing reaches Jonas. The story shows
that: what is held back stays with Julia. A label under the memory
server says, from the first step on, "Classification: placeholder.
Every memory is held back until a model classifies" (task 5.2), so that
no screen reads as a classification.

| # | The viewer sees | Real event | Live or prepared |
|---|---|---|---|
| 1 | As step 1 above | As above | Live |
| 2 | The drop pauses at the memory server, whose label shows "No topic could be chosen"; it flows into a row "Held back" below the topics, as a dot with a ring; the agent replies "Held back: no topic could be chosen. You give it a topic in the owner tool." | `remember` holds the content back as one item without a topic and returns it | Live |
| 3 | Two more memories wait in the row "Held back", each with a ring | Stored through `remember` before the recording | Prepared (through the library) |
| 4 | Julia shares Work with Jonas; the review sheet says "Nothing in Work needs a review" | The owner tool's review returns an empty list (task 4.1) | Live |
| 5 | Dropped: there is nothing to decide | None | None |
| 6 | As step 6 above, but no memory lights up: Work holds none | The ACL is written and read back | Live |
| 7 | Jonas asks; his request reaches Julia's Pod and comes back empty; his context card says "Nothing in Work yet" | `recall` returns no item | Live |
| 8 | Optional: the card of a held-back memory, with "No topic could be chosen" and "only you" | None (display only) | Live, display only |

What this story shows less: topics, "about another person" and a
decision by Julia; it shows that the placeholder never lets a memory
through. The row "Held back" is drawn with the building blocks of the
Pod rows. New texts on screen: the label under the memory server, the
row's label "Held back", the agent's reply, "Nothing in Work needs a
review" and "Nothing in Work yet".

## How the demo runs

As ADR-0051 (proposed) decides:

- **No model in the chat:** a thin adapter calls `remember` and
  `recall` (see Chat). The only model call is the classification.
- **The classification is the model, not the placeholder.** The story
  needs topics and the value "about another person", which the
  placeholder of task 3.2 does not give: it holds every item back
  without choosing a topic. Task 5.2 therefore has to be done before
  the recording, and the provider and its cost (#67) have to be agreed
  by both students first (Preconditions); otherwise both students choose
  on 2026-11-30 between this story and the story on the placeholder
  (ADR-0051).
- **One continuous run, an edited video.** The demo plays the whole
  story in one run, as the live presentation on 2026-12-08 needs; the
  recordings for the film are made from such runs and cut to remove waiting
  (classification, writes to the Pod). Before each run a reset script
  removes the memories, Jonas's access to Work and its entry in the
  list of shared topics, keeps everything else (profiles, agents,
  topics, `privacy.md` with Work not in `always_ask`, contacts), and
  stores the prepared memories again through the library. It runs only
  against the local Solid server, signed in with the demo's test
  accounts (ADR-0051).
- **Signed in before, off camera.** The three sign-ins of the core flow
  (Julia's agent, Julia, Jonas's agent) are made before the run; the
  page holds all three (task D.1). Switching between them is never on
  screen.
- **Every action on screen has its control.** Julia's sharing starts
  from the share popover, not from a key the presenter presses.
- **Nothing secret on screen.** The classification key and the
  browser's developer tools are never on screen during the recording
  or the presentation (ADR-0038, condition 4; Amelia's review of
  PR #151).
- **Live, with the video as fallback.** On 2026-12-08 the story is run
  once in full on the presenting machine shortly before the talk; if a
  step does not come out as above, the recording of one full run, made
  with the recordings for the film, is shown instead,
  and the presenter says so (ADR-0051).

## Preconditions

- Task 5.2 (classification by a model) done before the recording,
  after both students agreed on the provider and its cost (#67), or
  the story on the placeholder chosen on 2026-11-30 (ADR-0051).
- Before the live presentation: a full run on the presenting machine,
  and after the last reset a check of the prepared memories' stored
  values (ADR-0051).
- Tasks 3.1, 4.1, 4.3 and 4.4 done (the plan's D.2 row).
- For step 9: `kp share remove` implemented.

## Product

The design language, the Pod rows, the memory list and card, the review
sheet, the popover and the context card are proposed as the starting
point for the owner tool's interface. A chat of the product's own is
not part of the prototype; it needs its own ADR and the choice of a
harness (Open points).

## Open points

- **Which step for which shot of the film.** The film of 2026-12-02
  follows its storyboard (v5, 2026-11-23), which uses the demo for a few
  short recordings; which step of the story above is recorded for which
  shot is not yet written down, and the storyboard is not in the
  repository (Amelia's review of PR #151; #128).

- **The review as a sheet, not a station.** ADR-0038 has a memory held
  back for review stop at the review and move on when released. Here
  the review is the sheet of step 4 and a waiting memory is shown by a
  ring on its dot. This differs from ADR-0038; ADR-0050 (proposed)
  amends it, as ADR-0051 (proposed) does for how the demo runs. Both
  have to be accepted by both students before this specification can
  be (#126). Amelia said yes to ADR-0050, and to the adapter and the
  continuous run of ADR-0051 (review of PR #151, 2026-11-26), and
  confirmed the derived points: the type scale, the motion durations,
  the time budget (dropped after her review), the memory card as display only, the orb's two
  states and Lena's surname.
- **A chat of the product's own,** with read receipts, and the harness
  it builds on: needs an ADR (#149).
- **Web app or local app** for the owner tool (#65): decides which parts
  of the design language carry over.
- **Topic overview** (which topics exist and who reads each): not yet
  designed; part of task D.3 (#127).
- **Which rules an item met** is returned neither by `remember` nor by
  the owner tool's review; the demo shows only stored values (the
  topic, `aboutOtherPerson`). Returning the rules would let the owner
  see why an item was held back (#150).

## Not verified

All four are checked while the demo is built (#126).

- The model classifies the memories as the story needs: all three in
  the topic Work; the release date as a fact (semantic) with
  sensitivity low and a confidence at or above the threshold of
  `privacy.md`, so that it meets no rule; Lena's and Jonas's memories
  as about another person. A model is not deterministic, and the reset
  script classifies the prepared memories again on every run; a
  procedural type would hold a memory back even in a topic without
  readers (ADR-0029).
- The cost of the gooey filter and `backdrop-filter` with several
  scenes at once on the presenter's machine.
- Contrast of the muted text on the strong glass, measured.
- The drafts run in Chrome (ADR-0049); other browsers are not checked.

## The drafts

Self-contained HTML files, not product code; each shows one part of the
design in motion. Open them in Chrome.

| File | Shows |
|---|---|
| [`01-chat.html`](demo-design/01-chat.html) | Chat bubbles at the orb, ticks, the memory chip, the drop into Work |
| [`02-store.html`](demo-design/02-store.html) | The drop out of the orb into the Pod (older Pod interior) |
| [`03-arrival.html`](demo-design/03-arrival.html) | Arrival: the slot springs, a warm glow around the Pod |
| [`04-labels.html`](demo-design/04-labels.html) | Labels at rest and in motion |
| [`05-review.html`](demo-design/05-review.html) | The review before sharing, with the sheet |
| [`06-access.html`](demo-design/06-access.html) | Access is granted on one axis; Jonas joins; eyes appear |
| [`07-read.html`](demo-design/07-read.html) | Jonas reads; copies travel; the context card |
| [`08-memory-item.html`](demo-design/08-memory-item.html) | The memory list and card, interactive |
| [`09-stop-sharing.html`](demo-design/09-stop-sharing.html) | Stopping sharing; the line retracts; the context card stays |
| [`10-memory-server.html`](demo-design/10-memory-server.html) | The memory server node: the drop pauses, the classification appears, then the arrival in the Pod |
| [`11-share.html`](demo-design/11-share.html) | Sharing a topic from its row; the review sheet follows, flush with the Pod |
