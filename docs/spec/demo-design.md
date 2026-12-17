---
summary: How the demo looks and moves (tasks D.2 and D.2b) - one design language (dark stage, colour per person, glass, iridescent agent orbs, a liquid drop on a hairline for everything that moves, a line only where access exists, English text) and the story of the demo, each step bound to the real event that triggers it; nine reference drafts in demo-design/; the same language is a proposal for the product's interface once #65 is decided.
read_when:
  - Building or changing the demo (tasks D.2, D.2b, D.3), its animation or its screens.
  - Designing an interface of the product (owner tool web app, a chat), to start from the same design language.
  - Recording or rehearsing the presentation video.
---

# Demo and interface design

> Out of date: ADR-0064 drops the stage this specification
> describes; the presentation shows the app (ADR-0062, ADR-0063,
> specification of the app). This file is removed with `demo/` in a
> pull request of its own (#265).

Specification of tasks D.2 and D.2b. It describes how the demo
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
topic; about another person), ADR-0049 (development tools of the
demo), ADR-0050 (the review in the demo is a sheet) and ADR-0051 (how
the demo runs), all accepted.

## Scope

- **Demo:** binding for tasks D.2, D.2b and D.3.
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
   Richard is warm, Jonas is cool, Lea is violet.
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
- **One horizontal axis:** Richard's agent, the shared topic's row in his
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
| Richard | `#ffb347` to `#ff6f61` | His drops, avatar, buttons |
| memory tones | amber `#ffb347`, coral `#ff7a59`, rose `#ff9fb6` | One tone per memory, from its owner's family |
| Jonas | `#5ec8c0` to `#8fe3b0` | His drops, avatar |
| Lea | `#b9a2ff` to `#8fb8ff` | Her drops, avatar |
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
| Memory server | A small glass node on the axis between an agent and the Pod, labelled "Memory server". A drop pauses there while the item is classified; small chips show what the stored item says: its topic, from the result of `remember`, and, if `aboutOtherPerson` is true, "about another person", read from the stored item by its identifier right after `remember` returns (the result of `remember` does not carry it); for a held-back memory also why it was held back, from the result of `remember` (`reasons`, specification 1.4); then the drop flows on. No rule is evaluated here (ADR-0038). Jonas has his own between the Pod and him; his request and the copies pass through it, and it glows in the colour of what passes. The node is opaque (its glass on the card colour), so lines and drops run behind it, not through it. Where both agents are on the stage, the stage is 1080 px wide so that the same pill fits on both sides | `10`, `05` |
| Share popover | Opened from a topic row ("Share Product with…"): the contacts as avatars with names, one chosen, then "Share"; mirrors the stop-sharing popover. If it is the topic's first reader, the review sheet follows beside the Pod, flush with its top (as tall as its content needs) | `11` |
| Pod | Glass card with one row per topic: name, the memory dots, a separator, the reader avatars | `05`, `08` |
| Memory dot | 9 px, in the memory's tone. A thin ring while it waits for review. Badges: an eye when others can read it, a lock when it is private | `05`, `06` |
| Reader avatar | 18 px circle with the initials of first and last name (RB, JG, LH), in the person's colour; overlapping when several | `05`, `06` |
| Hairline | 1.25 px, straight; brighter while something flows | `06` |
| Drop | See "The flow" below | `04`, `06`, `07` |
| Review sheet | Strong glass. The memories the owner tool's review returns (specification 1.5), each with its content, a chip per rule the review names for it (`rules`, specification 1.5; for example "about another person", "sensitive"), and the buttons "Include" and "Keep private"; the topic's other memories are listed above them, muted, as needing no review | `05` |
| Memory list | The topic row opens in place into one line per memory: dot, content, eye or "only you" with a lock, the chip "shared after review" | `08` |
| Memory card | Opens beside the list. Chips (topic, type), the dot before the title, then sections in plain words: "Who can read it"; "In the review", which says whether the review listed the item and the rules it named for it ("about another person", "sensitive"), which the card takes by calling `rulesMet` of `core` for the stored item, as the review does, since the review's result is not stored (a library call, so no second implementation under ADR-0038); "Your decision"; "Passing it on"; "Details" folded (written by, type, sensitivity, the classifier's confidence in the whole classification, source). In the demo it is a display only, without actions: the prototype has no command that makes a shared item private again. The product proposal adds "Replace" and "Make private" | `08` |
| Context card | Under a reader's agent: "Context of Jonas's agent", one entry per memory with its dot, content and the chip "from Richard" | `07` |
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

Its colour is that of the owner of what moves: Richard's memories and his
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

- **At rest:** the name in bold ("Richard"), the role quietly below
  ("Agent", "Pod").
- **While something happens:** a short sentence below the actor that
  says what happens ("remembers something", "Jonas can read Product"),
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

- Richard's message: two ticks when the adapter has taken the message
  and started `remember` with its text; the reply ("Saved under Product.")
  and its chip are filled from the result of `remember`.
- Jonas's message ("How do we deploy?"): his bubble floats at his
  orb; the adapter calls `recall` with `topics: ["product"]` and the
  message as `query`, cut to its first 64 distinct terms, since a
  longer query is `invalid-input` (specification 1.4). With no more
  than `recall.returnAllUpTo` items in the searched containers
  (default 30), every item he may read is returned, whatever the query
  (specification 1.4, Selection).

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

People and content are invented (ADR-0033). They follow the project
film of 2026-12-02 (storyboard v6, 2026-11-28), so that film and live
demo tell one story: Richard Brandt founded the company, Jonas Gruber is
his first hire and Lea Hofmann joins later. Richard's Pod has the topics
Product, Investors and Health. ADR-0051 names Julia and the topic Work:
those are the examples of its time, and its rules apply to the people
here unchanged.

| # | The viewer sees | Real event | Live or prepared | Draft |
|---|---|---|---|---|
| 1 | Richard writes "Remember: our nightly deploy runs at 02:00." One tick, then two; his orb starts working | The adapter takes the message and starts `remember` | Live | `01` |
| 2 | A warm drop leaves the orb, pauses at the memory server while its label shows "Product", flows into the Product row; the dot and the row spring, the Pod glows; then the agent replies "Saved under Product." with a memory chip | `remember` classifies and returns the stored item | Live | `01`, `10` |
| 3 | Two more memories are already in Product: "Jonas takes over the backend from Monday" and "Pilot customer Sarah finds our pricing page confusing" | None on screen; they were stored through `remember` before the recording, so their classification comes from the library | Prepared (seeded through the library) | `05` |
| 4 | Richard opens "Share Product with…" on the Product row and picks Jonas. The review sheet opens beside the Pod and lists the two memories the review returns, each marked "about another person"; the deploy memory is listed above them as needing no review | The owner tool's review before the first reader returns its list (task 4.1) | Live | `11`, `05` |
| 5 | Richard includes the one about Jonas's new role and keeps the one about Sarah private; the rings close, the rose dot gets its lock | Each decision is carried out | Live | `05` |
| 6 | Richard's warm drop draws the line to Jonas; a cool drop comes back and becomes his avatar in the row; the readable memories light up and get their eye | The ACL is written and read back. Both drops are started by this one event of Richard's; the cool one is coloured by whose access it is, not by who acts (Principle 2) | Live | `05`, `06` |
| 7 | Jonas writes "How do we deploy?"; his cool request passes his memory server to Richard's Pod; copies of the two readable memories travel back through it to him; his context card shows them "from Richard"; the rose memory does not move | `recall` with `topics: ["product"]` returns the items of Richard's Pod (task 4.4) | Live | `07` |
| 8 | Optional, if time allows: Richard opens the Product row and the card of the memory about Jonas's new role | None (display only) | Live, display only | `08` |
| 9 | Optional, if time allows: Richard stops sharing with Jonas; the line retracts; Jonas's context card stays, marked "read before access ended" | `kp share remove` takes the reader away (specification 1.5) | Live, once that command exists | `09` |

The live presentation runs this story with Jonas, steps 8 and 9 only
if time allows; the recorded fallback (How the demo runs) is a full run
of it too.

**The film run.** For the film only, the story runs once more after a
reset, with Lea in Jonas's place: she is Product's first reader, so
steps 4 to 7 run with her as they do with Jonas (`11`, `05`, `06`,
`07`, all drawn with Jonas). The film uses only her avatar and her
context card with both readable memories "from Richard", never her
review: the film shows Lea joining after Jonas, and ADR-0014 asks no
later reader about a released item again.

The film is not a run cut short either: it uses short recordings of
single steps, which the storyboard names: steps 1 and 2 for the shot at
0:21, steps 4 and 5 for 0:32, step 7 for 0:37, Lea's card from the film
run for 1:00, and the Pod rows, the review sheet and the context card of
the run with Jonas once more for the result at 1:15. The review sheet
in the film shows all three memories, as the live run does: the deploy
as needing no review, the one about Jonas's new role included and the
one about Sarah kept private, so that one reset (ADR-0051) serves film
and presentation alike and the sheet shows both decisions (Lukas,
2026-11-29, review of PR #189). The shot at 0:32 of the storyboard
gets the third row.

The decisions in step 5 and the memories in step 3 follow ADR-0014: the
memories were written while Product had no readers, so they lie in the
topic container; when Product gets its first reader, the owner tool lists
those that meet a rule (here: about another person, ADR-0046). A
declined memory moves to the private container and keeps its topic; the
list shows it in its topic's row with a lock, because the display
groups memories by their `topic`, not by their container.

In step 7, ADR-0038 has a recalled item "leave A's Pod" and enter B's
context. The demo shows this as a copy that travels: the item stays in
Richard's Pod, and what Jonas's agent has read stays in its context even
after access ends (step 9).

Step 7 returns the two memories although the one about Jonas's new role
shares no word with "How do we deploy?", because Product holds fewer items than
`recall.returnAllUpTo` (see Chat). The demo relies on that; the value is
not lowered for it, and the reset keeps Product well below it (Amelia's
review of PR #151).

## The story on the placeholder

If task 5.2 is not ready on 2026-11-30, both students choose between
this story and the one above (ADR-0051). It rests on the steps of
`remember` and on the item without a topic (specification 1.4,
ADR-0045). The placeholder of task 3.2
holds every memory back as one item without a topic, so nothing reaches
Product, nothing is reviewed and nothing reaches Jonas. The story shows
that: what is held back stays with Richard. A label under the memory
server says, from the first step on, "Classification: placeholder.
Every memory is held back until a model classifies" (task 5.2), so that
no screen reads as a classification.

| # | The viewer sees | Real event | Live or prepared |
|---|---|---|---|
| 1 | As step 1 above | As above | Live |
| 2 | The drop pauses at the memory server, whose label shows "No topic could be chosen"; it flows into a row "Held back" below the topics, as a dot with a ring; the agent replies "Held back: no topic could be chosen. You give it a topic in the owner tool." | `remember` holds the content back as one item without a topic and returns it | Live |
| 3 | Two more memories wait in the row "Held back", each with a ring | Stored through `remember` before the recording | Prepared (through the library) |
| 4 | Richard shares Product with Jonas; the review sheet says "Nothing in Product needs a review" | The owner tool's review returns an empty list (task 4.1) | Live |
| 5 | Dropped: there is nothing to decide | None | None |
| 6 | As step 6 above, but no memory lights up: Product holds none | The ACL is written and read back | Live |
| 7 | Jonas asks; his request reaches Richard's Pod and comes back empty; his context card says "Nothing in Product yet" | `recall` returns no item | Live |
| 8 | Optional: the card of a held-back memory, with "No topic could be chosen" and "only you" | None (display only) | Live, display only |

What this story shows less: topics, "about another person" and a
decision by Richard; it shows that the placeholder never lets a memory
through. The row "Held back" is drawn with the building blocks of the
Pod rows. New texts on screen: the label under the memory server, the
row's label "Held back", the agent's reply, "Nothing in Product needs a
review" and "Nothing in Product yet".

## How the demo runs

As ADR-0051 decides:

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
  (classification, writes to the Pod); the film run is such a run with
  Lea as the reader. Before each run a reset script
  removes the memories, Jonas's and Lea's access to Product and its entry in the
  list of shared topics (the access and the entry through the owner
  tool, as `kp share remove` does, since only the owner tool writes
  access, ADR-0009), keeps everything else (profiles, agents,
  topics, `privacy.md` with Product not in `always_ask`, contacts), and
  stores the prepared memories again through the library. It runs only
  against the local Solid server, signed in with the demo's test
  accounts (ADR-0051).
- **Signed in before, off camera.** The three sign-ins of the core flow
  (Richard's agent, Richard, Jonas's agent) are made before the run; the
  page holds all three (task D.1). The film run also has three:
  Lea's agent takes the place of Jonas's, so the page never holds more
  sign-ins than the three that task D.1 checks (ADR-0038, Open points).
  Switching between them is never on screen.
- **Every action on screen has its control.** Richard's sharing starts
  from the share popover, not from a key the presenter presses.
- **Nothing secret on screen.** The classification key and the
  browser's developer tools are never on screen during the recording
  or the presentation (ADR-0038, condition 4; Amelia's review of
  PR #151).
- **Live, with the video as fallback.** On 2026-12-08 the story is run
  once in full on the presenting machine shortly before the talk; if a
  step does not come out as above, the recording of one full run with
  Jonas, made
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
- The demo's test accounts are Richard, Jonas and Lea, each with an
  agent, and Jonas and Lea are among Richard's contacts (prepared; the
  reset keeps contacts).

## Product

The design language, the Pod rows, the memory list and card, the review
sheet, the popover and the context card are proposed as the starting
point for the owner tool's interface. A chat of the product's own is
not part of the prototype; it needs its own ADR and the choice of a
harness (Open points).

## Open points

- **Decided** (Lukas, 2026-11-29, review of PR #189): the review in the
  film shows all three memories, as the live run does (The demo story).
  Not taken: a reset option that leaves out the memory about Jonas's new
  role for that one recording, which would keep the storyboard's sheet
  with two memories but also take that memory from Jonas's card in step
  7 of that run and, if the film run used it as well, from Lea's card at
  1:00, and would add a second kind of reset to the one of ADR-0051. The
  storyboard itself is not in the repository (#128, #129).

- **Confirmed** (Amelia, 2026-11-26, review of PR #151): the derived
  points, that is the type scale, the motion durations, the time budget
  (dropped after her review), the memory card as display only, the
  orb's two states and Lena's surname (of the earlier story).
- **Confirmed** (Lukas, 2026-11-28; Amelia's approval of PR #185): the
  people of the film, Richard Brandt, Jonas Gruber and Lea Hofmann, and
  the topics and the memories of the story above.
- **A chat of the product's own,** with read receipts, and the harness
  it builds on: needs an ADR (#149).
- **Web app or local app** for the owner tool (#65): decides which parts
  of the design language carry over.
- **Topic overview** (which topics exist and who reads each): not yet
  designed; part of task D.3 (#127).
- **Which rules an item met** is returned by `remember` (`reasons`,
  specification 1.4) and the owner tool's review (specification 1.5)
  since #150. How the chips word each rule, and whether the memory
  server shows it in the demo's flow (the prepared memories land in a
  topic before it is shared, so `remember` held nothing back), is not
  yet designed.

## Not verified

All four are checked while the demo is built (#126).

- The model classifies the memories as the story needs: all three in
  the topic Product; the deploy time as a fact (semantic, not
  procedural) with sensitivity low and a confidence at or above the
  threshold of `privacy.md`, so that it meets no rule; the memories
  about Jonas's new role and about Sarah as about another person. Two
  of them are more at risk than the rest: "Our nightly deploy runs at
  02:00" reads close to a convention, which ADR-0029 treats as
  procedural, and a memory about someone outside the team could be
  filed under another topic. A model is not deterministic, and the reset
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
| [`01-chat.html`](demo-design/01-chat.html) | Chat bubbles at the orb, ticks, the drop through the memory server into Product with the full arrival, then the reply with its memory chip; the labels while something happens |
| [`04-labels.html`](demo-design/04-labels.html) | Labels at rest and in motion, one above the other, on the same step (a memory about another person arriving, as in `10`): the drop through the memory server into the Product row, the row springs, a warm glow around the Pod |
| [`05-review.html`](demo-design/05-review.html) | The review before sharing, with the sheet beside the Pod, then the access moment; both memory servers on a stage of 1080 px |
| [`06-access.html`](demo-design/06-access.html) | Access is granted on one axis; Jonas joins; eyes appear |
| [`07-read.html`](demo-design/07-read.html) | Jonas reads; copies travel; the context card |
| [`08-memory-item.html`](demo-design/08-memory-item.html) | The memory list and card, interactive |
| [`09-stop-sharing.html`](demo-design/09-stop-sharing.html) | Stopping sharing; the line retracts; the context card stays |
| [`10-memory-server.html`](demo-design/10-memory-server.html) | The memory server node: the drop pauses, the classification appears, then the arrival in the Pod. Like `04`, it shows a memory about another person (as the prepared ones are); the live memory of step 2 gets only its topic chip |
| [`11-share.html`](demo-design/11-share.html) | Sharing a topic from its row; the review sheet follows, flush with the Pod |
