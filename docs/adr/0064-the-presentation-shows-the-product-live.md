---
summary: The final presentation on 2026-12-08 shows the product live instead of a demo stage - the local app with its chat (ADR-0062, ADR-0063) on two laptops, one per prepared person, next to the command line and Claude Code with the memory server - and visitors use it themselves; the Solid server runs on the presenting machine in a network of our own, over HTTPS with a certificate from an authority made for the stand, with its data outside the repository and passwords made per setup and never committed; each laptop runs the local model; a reset through the owner tool's functions restores the prepared state between visitors; a recorded full run is the fallback, said openly; supersedes ADR-0038, ADR-0049, ADR-0050 and ADR-0051.
read_when:
  - Preparing, rehearsing or running the final presentation or the stand.
  - Changing the prepared accounts, the reset script or the stand's network and servers.
---

# 0064. The presentation shows the product live

- Status: accepted
- Date: 2026-12-05
- Deciders: Lukas Kapferer
- Issue: #128 (closed), #149

## Context and problem statement

ADR-0038 decided a demo web app for the presentation, outside the
workspace, that shows the core flow as an animated stage and is
deleted once the owner tool's app exists; ADR-0049, ADR-0050 and
ADR-0051 decided its tools, its review sheet and how it runs. The
product now gets its app with a chat (ADR-0062), built as a local app
(ADR-0063) in time for the presentation on 2026-12-08. A stage beside
the product would show a second, smaller thing than the product
itself. What is shown, who uses it, where it runs and how it is reset
between visitors have to be decided again.

## Decision drivers

- Show the product as a user would use it, not a reconstruction of it.
- Every step shown is a real call of the libraries against real Pods.
- Visitors at the stand can try it themselves, one after the other,
  each finding the same starting state.
- Nothing at the stand weakens what the product guarantees: no account
  that anyone in the room could sign in to, no file of a Pod served
  past the Solid server.
- Nothing said in the app leaves the machines (ADR-0056).
- A failure on the day does not end the presentation.

## Considered options

What is shown:

1. The product live: the app on two laptops, the command line and
   Claude Code with the memory server.
2. The stage of ADR-0038 and ADR-0050, as decided.
3. The stage and the product side by side.
4. The project film and slides only.

Who uses it:

- a. Visitors use the app themselves; one of us stands by.
- b. One of us runs a fixed story, as ADR-0051 decides.

The network of the stand:

- i. A network of our own with a password, the presenting machine's
  hotspot or a travel router.
- ii. The venue's network.

How the second laptop reaches the Solid server over HTTPS:

- p. Community Solid Server serves HTTPS itself with a certificate
  from an authority made for the stand; both laptops give Node that
  authority, and nothing is installed in a system's store.
- q. A certificate from an authority of our own, installed on both
  laptops.
- r. A tunnel with a public certificate.
- s. The Solid server on a host of ours on the internet instead of the
  presenting machine.

Plain HTTP is not an option: the start values take http only for this
machine (specification 1.5), and the second laptop's Solid server is
not on it.

## Decision outcome

Chosen: "Option 1" with "a" and "i", because the product's app now
exists and is the thing to show; a stage would be a second, smaller
product built only for the day. Visitors who use it themselves see that
it works, and a network of our own keeps the stand's servers out of
reach of the room. For HTTPS, "p", as the stand's scripts (task A.5,
`stand/`) built it.

What is shown:

- The app (ADR-0062, ADR-0063) runs on two laptops, one per prepared
  person: Richard on the presenting machine, Jonas on the second. Each
  laptop runs `kp app` for its person.
- Beside it, on the presenting machine, the command line (`kp`) and
  Claude Code with the memory server show that the same memory is
  reached from any harness and that every action of the app is a
  command (ADR-0028). Claude Code sends its conversation and what
  `recall` returns to Anthropic; we say so at the stand.
- The app shows what the product has built by the day: the core
  prototype's scope, one default agent per person and individual
  readers; groups if task 5.6 is done; no role agents, which come after
  the prototype (ADR-0005, `docs/plan/prototype.md`).

Who uses it:

- Visitors use the app themselves. One of us stands by, explains, and
  resets between visitors.

The stand:

- The Solid server is Community Solid Server 7.3.0 on the presenting
  machine (ADR-0021), reachable over HTTPS from the second laptop in a
  network of our own with a password, never the venue's. Its data
  folder lies outside the repository.
- Community Solid Server serves HTTPS itself with a certificate from
  an authority made for the stand, whose key is deleted once the
  certificate is signed, under the name macOS announces in the local
  network. Both laptops give Node that authority
  (`NODE_EXTRA_CA_CERTS`); nothing is installed in a system's store.
  This holds for the stand; an authority of one's own as a feature of
  the product is a later step.
- The prepared accounts (Richard, Jonas, and Lea as a third contact)
  get passwords made at random when the stand is set up, kept in a
  git-ignored file on the presenting machine, never committed and never
  served. `kp setup` gives each laptop the keychain credentials of its
  person and the credentials file of the person's default agent.
- Each laptop runs the documented local model, qwen3:14b through
  Ollama (ADR-0056), for the classification and for the chat
  (ADR-0062). No laptop reaches the other's model.

The reset:

- Between visitors a reset script restores the prepared state. It
  removes the memories, every grant and group the visitor made, the
  contacts and agents the visitor added and any client credentials of
  the accounts other than the stand's own; sets the topics, `privacy.md`
  and contacts to the prepared ones; and stores the prepared memories
  again through `remember`, so that their classification comes from
  the library (as ADR-0051 decided).
- Every change of access in the reset goes through the owner tool's
  functions, never by writing an ACL, the list of shared topics or the
  sharing record directly (ADR-0009). A reset ends by checking that no
  one but the owner and the owner's agents reads any topic.
- The reset runs only against the stand's Solid server, signed in
  with the stand's accounts. After it the prepared memories' topic, type
  and "about another person" are checked; a reset whose check fails is
  run again.

The fallback:

- On 2026-12-07 one full run of the app is recorded. If the stand
  fails on the day, that recording is shown and we say that it is a
  recording.

Superseded:

- This ADR supersedes ADR-0038, ADR-0049, ADR-0050 and ADR-0051. The
  stage, its specification (`docs/spec/demo-design.md`), the folder
  `demo/` and its tools go; the tools the app still needs are decided
  for `app` in ADR-0063.

### Consequences

- Good: what is shown is the product; nothing at the stand is built
  only for the day apart from the prepared data and the reset.
- Good: visitors find out for themselves that the memory is real,
  shared and held back.
- Good: the stand's servers are out of reach of the room; no password
  of the stand is in the repository.
- Good: nothing typed into the app leaves the two laptops; only what
  is typed into Claude Code goes to Anthropic, said openly.
- Bad: everything has to work live, on a product finished days before;
  the recorded run is the only fallback.
- Bad: a visitor can type anything, also what a small model classifies
  oddly; the person standing by explains it.
- Bad: two laptops to set up, each with Node, the package, Ollama and
  the model; the second laptop needs enough memory for qwen3:14b.
- Bad: the animation of the core flow that ADR-0038 and ADR-0050
  designed is not shown.
- Bad: the project film showed teams and a role choice; the stand
  shows them only as far as they are built.

### Limits

- What a visitor types is stored in a Pod on the presenting machine
  until the next reset. Visitors are told not to type anything
  personal.
- The reset depends on the owner tool's functions; a function that
  stops half-way stops the reset, which then has to be run again.
- A visitor can log the stand's person out in the app (the person's
  menu, ADR-0063). The sign-in is then gone from that laptop's
  keychain until one of us signs in again with `kp owner login` and
  starts `kp app`; the Pod is not changed.
- Whoever takes the Solid server's key from the presenting machine can
  pose as the stand's Solid server to the second laptop until the
  certificate ends, 14 days after it was made; the authority's key is
  deleted once the certificate is signed, so no other certificate can
  be made with it.

### Later steps

- A certificate authority of one's own as a feature of the product,
  independent of a stand, so that Pods without a public domain, in a
  home or a closed network, can share (#262). Condition: such Pods are
  to share; it needs an ADR of its own on who makes and keeps the
  authority and how a reader comes to trust it.

### Not verified

- That the second laptop holds qwen3:14b with the app, the memory
  server and a browser running; to be checked when the stand is set
  up (#264).

## Pros and cons of the options

### Option 1: The product live

- Good: shows what the project built, in the form a user meets it.
- Bad: no prepared story protects the talk from a live failure.

### Option 2: The stage of ADR-0038

- Good: designed, specified and nearly built; a calm animation that
  explains the flow without words.
- Bad: a second product built for the day, smaller than the product
  and with an adapter in place of a harness (ADR-0051).

### Option 3: Stage and product

- Good: the animation explains, the product proves.
- Bad: two things to finish, set up and reset; the stage would show a
  flow the product already shows.

### Option 4: Film and slides only

- Good: nothing can fail.
- Bad: nothing live; visitors cannot try it.

### a. Visitors use it

- Good: the strongest evidence that it works.
- Bad: unpredictable input; a reset per visitor.

### b. One of us runs a fixed story

- Good: predictable; one reset per run.
- Bad: a stand where visitors watch instead of try.

### i. A network of our own

- Good: the Solid server and the model are out of reach of the room.
- Bad: one more device or a hotspot to run; visitors' own devices are
  not on it.

### ii. The venue's network

- Good: nothing to bring.
- Bad: anyone in the room reaches the Solid server and its accounts.

### p. An authority made for the stand, given to Node

- Good: nothing is installed in a system's store, and nothing leaves
  our network; the authority's key is deleted once the certificate is
  signed.
- Bad: both laptops have to give Node the authority
  (`NODE_EXTRA_CA_CERTS`); it serves the stand only.

### q. An authority of our own, installed on both laptops

- Good: nothing leaves our network.
- Bad: one more thing to install and to remove afterwards, and Node
  has to be told to trust it.

### r. A tunnel with a public certificate

- Good: nothing to install.
- Bad: the Solid server is then reachable from outside our network,
  against "a network of our own".

### s. The Solid server on a host of ours on the internet

- Good: a real certificate.
- Bad: the stand then needs the venue's or a mobile network, and
  ADR-0021's hosted server is kept for scripted runs only.

## Links

- Supersedes ADR-0038, ADR-0049, ADR-0050, ADR-0051.
- ADR-0009 (only the owner tool writes access), ADR-0021 (Solid
  server), ADR-0028 (command line), ADR-0056 (local model), ADR-0062
  (the chat), ADR-0063 (the local app).
- Issues #128 (run-through), #125, #126 and #127 (the stage's tasks,
  dropped).
