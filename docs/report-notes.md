---
summary: Running list of points the project report must cover, each with a pointer to the ADR, issue or page where it is worked out.
read_when:
  - Writing or outlining the project report, the final presentation or the video.
  - A decision records a limitation, a rejected alternative or a deviation from the proposal.
---

# Report notes

A collection of pointers, not a draft of the report. Each entry names a
point the report has to make and where the substance is. Add an entry in
the same PR as the decision that creates it. How we work with AI agents
and what we learned from it is collected separately in
[ai-usage.md](ai-usage.md).

ADR-0001 to ADR-0024 are on `main`. Twenty-one are accepted,
ADR-0020 is superseded by ADR-0026; ADR-0018 and ADR-0019 are still
proposed.

## Limitations to state openly

These cannot be removed by the design. The report names them and says
what the system does about each.

| Limitation | What we do about it | Source |
|---|---|---|
| Memory about third parties: an owner can store and share what they know about someone else; that person's rules never apply | An item about a person other than the owner is held back until the owner confirms | ADR-0014 (rule 4), ADR-0015 |
| Passing on: a reader's agent can store what it read and share it from the reader's Pod | `onwardSharing` is returned with every item and a well-meaning agent respects it; soft guardrail | ADR-0012, ADR-0011 |
| Sharing with a person means sharing with that person's tools: the model provider of the reader's harness sees what the reader recalls | An owner controls only their own side (own key, local model); stated in README and report | ADR-0012 |
| Memory poisoning: shared items are text from someone else in the reader's agent | Foreign items are returned apart and marked as data; procedural memory only after adoption; a sandbox is the harness's job | ADR-0012 |
| Revocation works for the future only: what a reader fetched can live on in its context, cache or own memory | None possible; stated | ADR-0017, `docs/architecture/threat-model.md` |
| Classification is an estimate: topic, sensitivity and confidence come from an LLM | Rule by topic is the hard rule, the estimates only add triggers; invalid output holds the item back | ADR-0014, ADR-0013 |
| Whoever hosts the Project Pod controls the infrastructure | Named, with the argument why it is still decentralized | ADR-0001 |
| No joint decision in WAC: any owner of a Project Pod can remove the other owners or delete every item and container; a removal from an organisation's group lags until each Project Pod's owner tool runs, and each personal Pod's that shares with the group (ADR-0080) | Accepted (ADR-0079): only owners hold `acl:Control`, fewer people than under ADR-0001, for a small team whose managers trust each other; an admin level the server enforces is a later step | ADR-0001, ADR-0079, ADR-0080, #36 |
| The cap per `recall` on the items of all Pods of others ends at the first item that does not fit it: that item and every later one of every Pod is omitted, short ones that would still fit included | The Pods take turns under the cap, so one Pod cannot use it up before the others had their first turns; what is cut off is counted as `omitted` | Specification 1.4 (#220), Amelia's review of #223 |
| Once one Pod of others is above its part of `returnAllUpTo`, `limit` holds for every Pod: a contact that adds one item can cut another contact's items from all of them to its turns of `limit`, for example from 15 to 10 with the defaults | The Pods take equal turns under `limit`, and whether a Pod is searched depends only on its own number of items; an equal part of `limit` per Pod was rejected for the places it loses to rounding | Specification 1.4 (#220), fifth agent review of #223 |
| An owner reads from at most 20 contacts: a source list with more is unusable as a whole, and one `recall` may still read 20 Pods of up to 10,000,000 bytes each, about 200 MB, all at once | No contact drops out because of where it stands in the list; fewer Pods read at once was weighed and not taken | Specifications 1.2 and 1.4 (#97), Amelia's review of #223 |
| A harness with a memory of its own competes with the Pod: in the first run (2026-11-28) Claude Code stored "remember this" in its own memory and called `remember` only when asked to by name | Turn the harness's memory off per project and tell the model in `CLAUDE.md` to use `remember` and `recall` (README); both are soft, and no harness we know redirects its memory to an MCP tool | README, ADR-0012 |

- The person's secret in the keychain (ADR-0031): on macOS any Node.js
  program of the user reads it without a prompt (measured by Amelia,
  2026-11-23), on Linux and Windows any program of the user. A coding
  agent with a shell on the same machine could therefore take the
  secret that changes access; the guarantee that agents never change
  access holds for the memory server's tools only. Mitigation in the
  prototype: revoking the credentials on signing out; browser sign-in
  before anyone else uses the owner commands.

## Hard and soft guardrails

The report should show for every rule whether the Solid server, our
code or a model enforces it. The table is in
`docs/architecture/threat-model.md` ("Where each rule is enforced"),
shown on the architecture page in the section "Who keeps each
promise". The classification and `onwardSharing` are soft;
the report says so. Role scoping in `recall` went through three
stages: soft while the model passed the role, enforced in our code
when the role became a setting, and enforced by the Solid server since
a role is an agent WebID (see "Decisions worth explaining").

## How far contextual integrity is supported

The project claims privacy-aware sharing informed by contextual
integrity. The report has to say precisely how far that goes. Three
levels, worked out in ADR-0006:

1. Who may read at all: ACL per group, enforced by the Solid server.
   Guaranteed.
2. In which role a reader acts: the owner grants to the agent of a
   role and the Solid server enforces it (ADR-0005, ADR-0006). A session in
   another role cannot reach the grant. Hard between sessions, not
   against the person, who holds the credentials of all their roles
   and can read as themselves.
3. What happens after reading: `onwardSharing` and derived items.
   Supported, not enforced.

## Decisions worth explaining

- ACLs and group documents are the source of truth for access;
  `privacy.md` holds policy and can only propose. Every change from a
  proposal needs the owner's confirmation, removals included: ADR-0009, ADR-0010.
- The format of `privacy.md` (accepted 2026-11-17): a front matter
  block holds the two values code reads exactly (the confidence
  threshold and the topics that always ask), four fixed sections hold
  free text (my data, people, contexts, in general). The structure
  grew out of three dimensions Lukas laid out early on (kinds of data,
  recipients, contexts); only the first is enforced, per topic, the
  others inform the classification and proposals. A web form generates
  the same file from a template, without an LLM, so no estimate stands
  between the owner and their own policy. Limits to state: CLI owners
  edit YAML by hand; mentioned contacts are visible to the owner's
  agents; confidentiality inside a topic can only be described:
  ADR-0024.
- The default topic list (accepted 2026-11-21): ten topics, seven of
  them from the information clusters of Olson, Grudin and Horvitz
  2004, three of our own (food, hobbies, education). `always_ask` by
  default where kinds of information were rated below 2.5 of 5
  (salary 2.08, failures 2.17 and 2.48), plus health by decision.
  Method worth a sentence in the report: the defaults are traceable to
  data with a stated threshold, and the owner changes all of them.
  Considered and dropped: suggesting readers per topic. Limits to
  state: one small, old study (n = 30, US, 2004); a rating is
  willingness to share, not permission: ADR-0025.
- Sources for the topic list, checked 2026-11-21: Pew 2014 (55 % call
  health information very sensitive) and Lovato et al. 2026 (FAccT,
  782 students; recipients ordered from friend to stranger) read in
  the original. Wiese et al. 2011 found that closeness predicts
  willingness to share better than group membership: a point for the
  report, since groups only approximate closeness and sharing with a
  single person covers the rest (ADR-0006). Guo et al. 2025 (preprint)
  found that people accept fewer identifying details when an AI agent
  shares for them than when they share themselves: an argument for
  the confirmation before others can read (ADR-0014, ADR-0015).
- The acting context is a setting of the memory server, not a
  parameter of `recall`. The tool changed from
  `recall(query, acting_context)` to `recall(query)`; the filter by
  topic and role is unchanged, only the origin of the role differs:
  ADR-0012 (draft commit `32b0ddd`), ADR-0005. An optional `topics` was
  added later; it only narrows a search and is not such a setting
  (ADR-0017). The reasons:
  - The role decides which memory is searched. As a tool parameter the
    model named the role and so chose what is read, for example after
    a prompt injection in an item of another owner.
  - Role scoping was therefore a soft guardrail only. As a setting the
    memory server enforces the role in code, which AGENTS.md requires
    for access rules.
  - Limit: the setting keeps the contexts of one reader apart. It does
    not protect an owner from a reader who sets another role on
    purpose; only the ACLs do. Since 2026-11-12 the setting names the
    role agent a session signs in as (see the entry on roles
    below).
- The memory server signs in with an agent WebID of its own (one per
  user at first, a default agent plus role agents since 2026-11-12)
  and holds no `acl:Control`; group documents and ACLs are
  changed only by the owner tool signed in as the user. The reason is
  least privilege: the process that receives text from other people's
  memory cannot change who reads what. Limit: the agent still reads
  and writes all memory content. One WebID per harness is the later
  extension that makes "share with this agent" expressible; direct
  agent-to-agent communication over an existing protocol is allowed
  after the prototype: ADR-0005, ADR-0009, ADR-0001.
- Solid access follows no redirect (2026-11-24, both students,
  accepted 2026-11-25). A fresh agent review of PR #131 found that Inrupt's fetch
  repeats a redirected request at the target, signed in, so a peer's
  server could send the agent to read or overwrite the user's own Pod;
  a test showed the read against Community Solid Server 7.3.0. A 3xx
  answer is now the refusal `failed`. Weighed against following a
  redirect within one origin and our own redirect handling. Limit to
  state: a server that redirects for good reasons cannot be used:
  ADR-0048, amending ADR-0008.
- A fetch outside `core` follows no redirect either (ADR-0061, chosen
  on #141 on 2026-12-05, accepted by Lukas on 2026-12-18). Every
  request outside `core` set the
  flag, but nothing kept a new one from forgetting it. Amelia listed
  the requests and four ways to keep them safe; Lukas chose a lint
  rule together with a wrapper in `core`, the wrapper at each direct
  call rather than at the 39 entry points of the libraries that take
  a `fetch`, since the rule then checks every direct call and nothing
  depends on remembering a line. `core` offering every Solid method is
  a later step. A case where a security rule moved from review into
  the build. Weaknesses to state: the rule knows a `fetch` only by its
  name and refuses only the ways it lists, so an alias, a fetch
  returned by a call and the other shapes ADR-0061 names under
  Consequences are not seen. Limits: it does not check the app's page,
  which calls only its own server, or the stand, whose signed-in
  requests use the sign-in module's connection.
- A reader learns what is shared with it from a grant directory that
  the owner tool writes per reader, derived from the ACLs and deciding
  nothing; the group document lists members only. This resolves the
  contradiction that a list of containers in the group document was a
  second description of access. Decided with reservations on
  2026-11-12. Later extension: notifications into the reader's inbox.
  Limits: a directory can be out of date until the owner tool runs
  again (it compares directories with the ACLs on every run), and its
  address may reveal that an owner shares with a person: ADR-0004,
  #32.
- Readers are added to a topic only after a review (2026-11-15).
  Before a topic gets its first readers, the owner tool lists the
  items in it that meet a rule for confirmation and were not released;
  declined items move to the private container, and only then is the
  ACL written. A release holds for the topic, so later readers see
  released items without a new question. This closes a gap: a topic
  filled while nobody read it was shown in full by a later grant.
  Limits to state, compared with always holding such items back: a
  topic container can hold unreviewed items; the review depends on our
  owner tool and is skipped by another Solid client; an item can
  arrive between the list and the ACL; a release is coarse; a rule
  tightened later does not reach released items. The memory server
  can read no ACL, so it learns which topics have readers from a list
  the owner tool keeps; the list is entered before the ACL is written
  and removed after the last reader is gone, so that it errs towards
  holding back: ADR-0014.
- In the user's own Pod every agent reads and writes all memory in the
  prototype; roles separate what others shared, not the user's own
  memory. The hold-back rule and the review are therefore enforced by
  our code, not by the Pod. Noted next step: agents get read access
  only in topics with readers, so that the Solid server enforces
  "reviewed before shared". Considered and not pursued: own topics per
  role, and one Pod per role: ADR-0005.
- Groups are written out as `acl:agent` lines in every topic ACL, one
  block per group, instead of `acl:agentGroup` (2026-11-13). Reason: on
  Community Solid Server 7.1.9 `acl:agentGroup` only works with a
  publicly readable group document, which would expose membership
  (spike in #9). The group document stays the source of membership and
  the owner tool brings the ACLs in line with it. `acl:agentGroup` is
  kept as the described alternative with a condition for switching;
  the switch changes how one module writes an ACL. Limits to state: a
  membership change rewrites every ACL of the group, so a removal can
  be in effect in some topics and not yet in others; it counts as done
  only after every ACL was read back. A point for the report: the WAC
  specification leaves open how a server obtains the group document.
  The comparison of both options with an example, what the server
  would have to do and what a switch changes are in the section
  "Switching to Option 1": ADR-0003.
- Direct exchange between agents, designed and not built in the
  prototype: every user has a contact agent with a WebID of its own
  that asks another user's contact agent for a role through an inbox
  in the Pod. It reads no memory and only proposes; the owner tool
  creates the role after the owner confirmed, and the grant needs the
  other owner's confirmation. What the system learns about an owner's
  sharing comes from the owner's decisions, not from incoming text.
  What is sent to another person is put together by code from fields
  the owner chose, never worded by the model; a refusal can carry a
  reason from a fixed list and a note the owner typed. The sender of
  a message is known from the container it lies in (one per contact,
  enforced by the Solid server); signed messages are the later
  extension, and both together would be the cleanest design. The
  contact agent is a process of its own; it appends proposals to one
  container and reads confirmed messages from an outbox that only the
  owner tool writes, so it cannot invent a message.
  Limits: a third identity per user, and an inbox that known contacts
  write to: ADR-0018.
- A role is an agent WebID (2026-11-12). Every user has a default
  agent and can add one agent per role; an owner shares with a person
  in every role (default agent) or in one role (that agent), with
  nothing preselected. Reason: the earlier design matched the owner's
  group names against the reader's role names, which nothing defined,
  and left the separation to the reader's software. Limits: more
  identities, owners have to understand the reader's roles, and the
  separation does not hold against the person. Roles are not public:
  they are shown per contact in a role view (entry on invitations
  below): ADR-0005, ADR-0006, ADR-0007.
- People are found by hand: a WebID is passed on outside the system,
  confirmed once against the profile and kept in an address book in
  the owner's Pod. There is no directory of users, by design of Solid:
  ADR-0007.
- Two people become contacts through an invitation link with a
  one-time code, opened by the invited person's own owner tool and
  confirmed on both sides (designed, built after the prototype). The
  code is a permission in the inviting person's Pod, not a sign-in.
  The roles of a person are not public: they are shown per contact in
  a role view, so that which areas of life someone keeps apart is
  itself shared by relationship. Limits to state: the WebID document
  of a role agent stays readable and its WebID appears as the author
  of items, so only the list and the meaning of roles are hidden;
  sharing in one role needs a contact; a link can be intercepted:
  ADR-0007, ADR-0019.
- The owner tool has to work as a web app and as a locally deployed
  app; what differs between the two is recorded for #25: ADR-0009.
- The general rule behind the acting context and the agent WebID: a
  setting that decides what is read or
  released (acting context, confirmation mode) is never reachable
  through a tool call. The model must never switch the confirmation
  mode itself: ADR-0012, #37.

- Per-user Pods with read grants first, a Project Pod later, and why a
  Project Pod is compatible with decentralization: ADR-0001.
- Sharing by topic, not by recipient, and what that costs (one set of
  readers per topic): ADR-0002.
- Policy is applied when an item is written, not when it is read, and
  why a check on the owner's side at read time is not possible:
  ADR-0002.
- An item is replaced, never overwritten (2026-11-15). A changed fact
  is a new item that names the one it replaces; which item is valid
  follows from these links, the same way in the own Pod and in the
  append-only Project Pod, and per reader. Before writing, `remember`
  looks for similar items and may add, replace or do nothing, after
  Mem0's approach, but never withdraws or deletes: what a model
  decides stays reversible. Deleting for good exists in the owner
  tool only. Links name an identifier that survives a move, and a
  move writes first and deletes afterwards. Why not Mem0's UPDATE,
  which overwrites in place: a wrong estimate of the check would be
  final; the model making it may have text of other owners in its
  context, so an overwrite could be steered from outside; the
  Project Pod is append-only, so overwriting would need a second
  rule; and an overwritten shared item would reach readers without
  passing the review of ADR-0014, while a replacing item waits in
  the private container until it is released. For `recall` the
  result is the same as an update. Limits to state: items
  accumulate; a replaced version stays readable; the check is an
  estimate and costs a second LLM call; the rules for the Project Pod
  (who replaces whose item, contradictions, taking back) are ADR-0081's,
  except its open points: ordering in `recall`, forged authorship, who
  writes a withdrawal, linking agents to persons, mistaken withdrawals
  and withdrawing from the conversation (#10).
- Nothing is kept between requests (agreed 2026-11-11 in #33,
  recorded 2026-11-15). `recall` fetches the items fresh from the
  Pods, selects in memory and discards them: with few items it
  returns all, with many it runs a full-text search. No index, no
  vector store. The reason is the revocation: a copy on the reader's
  side lies outside the owner's ACL. The model can narrow a search to
  topics and can never widen it. Limits to state: latency grows with
  the number of items; first values for one Pod on the hosted server
  are 100 items in 2.6 s in parallel and 6.2 s one by one (spikes in
  `spikes/css/`, #43), reading across two Pods is not measured yet;
  full-text search
  misses paraphrases; a wrong topic finds nothing. Noted next step:
  an index for the user's own items only, where the revocation
  argument does not hold: ADR-0017.
- The memory server splits what it is given into single facts and
  classifies each, because topic and sensitivity belong to a fact,
  not to a sentence, and the result must not depend on the harness:
  ADR-0013.
- Natural-language content in a typed envelope: ADR-0011.
- TypeScript as the stack (accepted 2026-11-17), chosen for its fit
  with the Solid and MCP ecosystems: a registry check found a
  maintained Solid client only for TypeScript. Points for the report:
  Rust and Go would be faster and leaner per instance, which matters
  only for a hosted runtime serving many users, since each user runs
  their own memory server and most time is spent waiting for Pods and
  models; the component boundaries allow rewriting one component
  later. Limit: the Python memory research tools cannot be used as
  libraries: ADR-0020.
- The toolchain in detail (accepted 2026-11-19). A check of the tools
  found that `typescript-eslint` does not support TypeScript 7 yet, so
  TypeScript 7 builds and type-checks while 6.0.3 is installed for the
  linter only, the one exception to "latest stable", chosen because
  support for 7 is expected soon. The repository is an npm workspace
  whose libraries run in Node and in a browser, so that the web app is
  a new package, not a restructuring; the code that writes ACLs is not
  part of the memory server. The command line covers every capability
  permanently; harnesses reach memory through MCP only. ADR-0028 amends
  ADR-0009 instead of superseding it, since only one rule changes (the
  command line as a stopgap) and 74 references to ADR-0009 stay valid;
  a first draft split ADR-0009 into two new ADRs and was dropped for
  that reason: ADR-0026, ADR-0027, ADR-0028.
- The address of an item (accepted 2026-11-23). An item writes its
  address as the empty string (`"@id": ""`), which JSON-LD reads as
  the address the file was read from. It came out of the review of
  specification 1.1: the first draft wrote the full address, and the
  review found that no check caught an item copied or moved with a
  stale address. Two answers were weighed, a check or an address that
  cannot be wrong; the second was taken, since a move then copies the
  bytes unchanged. Limit to state: an item saved as a file on its own
  no longer says where it lay; a JSON-LD parser given no base address
  then yields no statements and no error (spike 9). The hosted server
  was not tested. ADR-0037, amending ADR-0011.
- Three rules of an item (proposed 2026-11-24, accepted 2026-11-25), all from Amelia's
  review of specification 1.1 with a JSON-LD processor. An item for
  which no topic could be chosen has no `topic`, rather than a reserved
  name the owner could no longer use. `subject` was "IRI or string",
  and a string such as `project-x` became a made-up address in RDF;
  Amelia's proposal was taken: `subject` is an optional WebID, and a
  separate yes or no says whether the item is about another person,
  since rule 4 of ADR-0014 needs exactly that and most people the
  owner mentions have no WebID. Unknown keys are refused when an item
  is written and ignored when it is read, so that a misspelling never
  reaches a Pod while items from a later version stay readable. Limit
  to state: "about another person" is one more estimate of the
  classifier. ADR-0045 and ADR-0046, amending ADR-0011; ADR-0047.
- Memory types (accepted 2026-11-21, built in M3). All three long-term types of
  CoALA are in scope: semantic facts, episodic events and procedural
  rules, because shared conventions across harnesses are what sets the
  software-team use case apart. Episodes are only ever added, so that
  a model cannot hide a past decision as out of date. A rule taken
  from the user's own conversation is held back until the owner
  confirms it, also in a topic nobody reads. A first answer gave
  procedural items no rule of their own; it was taken back once it
  became clear that the hold-back of ADR-0014 protects other readers
  only, so that a rule would have steered the user's own agent at
  once, while rules of others already need adoption (ADR-0012). Point
  for the report: a misclassification errs towards the safe side; a
  rule taken for a fact steers nothing. ADR-0029, amending ADR-0014
  and ADR-0016.
- Community Solid Server as the only server (accepted 2026-11-17):
  7.3.0 locally, a fresh in-memory server per test run, a hosted CSS
  for runs across two machines. Point for the report: every claim
  about access is observed on CSS; the Solid Protocol leaves room that
  other servers fill differently, so the report does not claim "any
  Solid server": ADR-0021.
- Inrupt only for sign-in (2026-11-17): items, documents and ACLs go
  through a thin layer of our own on Inrupt's authenticated fetch,
  because the ACL form of ADR-0003 and ADR-0009 (one block per group,
  the reference to the group document, `If-Match`) has to be exact
  and Inrupt's ACL functions were not tested for it: ADR-0020.
- Agents run locally, started by the harness over MCP stdio, and
  their credentials lie in a file per agent (accepted 2026-11-17).
  Limits to state: every device has to be set up; nothing runs while
  the machine is off, which matters for the contact agent later; the
  secret lies unencrypted, and the separation between a user's roles
  is enforced by our code, not by the operating system. The keychain
  is the later step: ADR-0022, ADR-0023.
- MCP server on existing harnesses instead of an own agent loop:
  ADR-0012.
- Confirmation from the user directly, never through the model, and
  why the tools have no parameter for it. Two ways (2026-11-15): asked
  inside the tool call through MCP elicitation where the harness
  supports it, and in the owner tool otherwise; the item is stored
  before the question is sent. Points for the report: the
  specification describes elicitation as nested in a call, so a
  question after the tool returned is not covered; it leaves open
  whether the model sees the answer; a harness running unattended
  could answer by itself, which has to be ruled out per harness
  (#26). Elicitation in URL mode (MCP 2025-11-25), with the owner
  tool as the page, is described in full as the better fit and not
  built: the answer would not pass through the client at all:
  ADR-0015.
- The memory server classifies itself, so that who may read an item
  does not depend on the harness: ADR-0013.
- Evaluation (2026-11-23, Lukas, accepted 2026-11-27): four research questions
  (enforcement, classification, utility, overhead) on synthetic
  software-team scenarios that both students label together.
  Enforcement is measured as a count of violations over
  readers, topics and item states, through our code and through plain
  HTTP, which Collaborative Memory (Rezazadeh et al. 2025) does not
  report. Utility compares no memory, own memory, shared memory and
  the full history with an LLM judge and McNemar's test; each
  model-dependent measurement runs five times. Limits to state:
  synthetic data and labels by the authors, an LLM judge, two or three
  users, one use case; no score comparable with LoCoMo or CIMemories,
  which stay later steps together with a Mem0 baseline. PrivacyLens
  (Shao et al. 2024) supports the design choice that prompts do not
  protect: ADR-0043. After Amelia's review on 2026-11-25 Lukas fixed
  the method before any data exist: about 50 utility questions, a third
  of them with "does not know" as the correct answer, so that the test
  can fail; McNemar on the majority of five runs per question; 30
  answers scored by hand by both students against the judge; plain
  HTTP from the reader, a non-reader and no sign-in; and the order of
  cuts (overhead on the hosted server, then utility). The two students
  label together instead of independently, so no agreement figure is
  reported: a limit to state. After a further agent review the same
  day he fixed the analysis: McNemar's test only on the answerable
  questions, with the leaks and inventions on the others counted
  apart; two primary comparisons (shared memory against the full
  history and against B's own memory) with the two-sided exact
  McNemar test at 0.05, Holm's correction and 95% intervals, a
  difference that is not significant never read as "equally good";
  the question set and the judge's sample (drawn with a committed
  seed, spread over conditions and kinds of question) fixed before
  run 1; and every model the evaluation calls needs both students'
  agreement on its cost. After Amelia's second review on 2026-11-26,
  which went through every command and tool for what changes who can
  read what, Lukas added about 10 questions answered from B's own
  memory, so that a weak `recall` is not mistaken for a problem of
  sharing; eight further states of the enforcement matrix (moved,
  topic removed, deleted, replaced, without a topic, review unfinished,
  change stopped half way, agent removed), each tested once its command
  exists; the leak rate per rule, with a label "about another person"
  and rule 3 checked on the classifier's own confidence; from her
  later comment, invented facts, those the classifier returns that
  nobody said, matched in code by the check of task 5.2; and a judge's
  sample over ten cells. Limits to state: whether the question names
  the right readers, whether B's agent treats a shared instruction as
  data, how useful topic proposals are, the check before a write, lost
  facts and what the harness passes to remember are not measured;
  states whose command is missing are not tested; a removed agent's
  token stays valid for up to 600 seconds.
- A demo web app for the presentation (2026-11-22, Lukas, accepted 2026-11-25),
  although the supervisors asked to put the UI on hold (#39); they
  should hear why. Its core flow (one user stores and shares a memory,
  another user's agent loads it into its context) always runs live
  through browser sign-in and our libraries, shown as an animation
  driven by its real events; everything around it may be prepared and
  carries no label. Limits to state: the demo is not evidence, the
  evaluation is; without labels the audience cannot tell prepared
  parts from live ones; time on the demo is time not on the core, and
  M3 slips further. Weighed against the full web app now, recorded
  output only, and no front end: ADR-0038. After Amelia's review on
  2026-11-25 Lukas fixed the rest: the browser signs in as the agent's
  WebID, so the demo shows the read the design enforces; the
  classification key lies in the page under five conditions (local
  only, from a git-ignored file, a key of its own with a spending
  limit, no developer tools in the video, provider after #67); there
  is no fallback for the core flow; and he builds the demo and takes
  the evaluation. Limits to state: prepared screens are unlabelled and
  may be written by hand, and without the core flow by about
  2026-11-30 the video cannot show it live. Amelia accepted ADR-0038
  on 2026-11-25 on the condition that no prepared screen shows a
  function as working that the prototype does not have on the day of
  the recording; the supervisors hear why before the recordings, and
  without the core flow on 2026-11-30 both decide together what the
  video shows.
- The demo's design (2026-11-25, Lukas, draft specification
  `docs/spec/demo-design.md`): chosen from a series of drafts, with
  Apple's interface guidelines, Linear, Things and Raycast as models.
  Worth explaining: colour means a person, so a memory keeps its
  owner's colour wherever it goes; a line exists only where access
  exists; everything that moves is a liquid drop on a hairline; the
  limits are shown rather than hidden (what a reader's agent has read
  stays with it; "passing it on" is a request, not a lock). A
  builder's reading of the draft found that the classification was
  invisible and that the chat had no agent behind it; Lukas then chose
  a memory server node where the classification appears. A fresh
  review then found that the first memory, a team rule, would be
  procedural and always held back (ADR-0029), so it became a plain
  fact, and that neither `remember` nor the review returns why an item
  was held back, so the demo shows stored values only (`topic`,
  `aboutOtherPerson`) instead of evaluating rules itself. Limits to
  state: the demo's chat stands in for a harness; the reason an item
  was held back is not shown; the stage is one person's machine in
  Chrome.
- How the demo runs (2026-11-26, Lukas, accepted 2026-11-27): a thin adapter
  instead of a model in the chat, the model classification of task 5.2
  (after #67) as a precondition of the recording instead of the
  placeholder ADR-0038 planned for, and one continuous run from which
  the video is cut, with a reset script. Limits to state: the
  recording depends on 5.2 and #67; the model is not deterministic:
  ADR-0051. After Amelia's review (2026-11-26) Lukas added a story on
  the placeholder, prepared in advance so that 2026-11-30 is a choice
  between two stories, and for the live talk a full run right before
  it with the recorded video as an openly named fallback.
- The review in the demo is a sheet (2026-11-25, Lukas, accepted 2026-11-27):
  the review before the first reader is a sheet beside the Pod and a
  waiting memory a ring on its dot, not a station where held memories
  wait, because in the story the memories already lie in the topic
  container; the memory server stays on the path. Weighed against a
  reduced stage without the memory server and against ADR-0038 as
  written: ADR-0050.
- Development tools of the demo (2026-11-25, Lukas, accepted 2026-11-27): the
  demo's sign-in is tested end to end with Playwright, driving the
  presenter's own Chrome, chosen over a single check by an agent in
  its browser pane and over checking by hand, so that a later change
  cannot break the sign-in unnoticed before the recording. Vitest's
  browser mode cannot follow the sign-in to the server's pages. The
  demo is linted with the root's rules, and its setup script signs in
  with the library the repository already uses. Limits to state: the
  tests run only on a machine with Chrome, and CI checks nothing in
  `demo/`: ADR-0049.
- Settings (2026-11-23, Lukas, accepted 2026-11-25): the user's preferences,
  such as the limits of `recall`, lie in the Pod next to `privacy.md`,
  so that a session cannot change them even through the harness's own
  file tools; only the values needed to reach the Pod stay on the
  machine, and environment variables override them for scripted runs.
  Weighed against one local file, environment variables only, and both
  combined: ADR-0039.
- Removals in the owner tool (2026-11-23, Lukas, accepted 2026-11-25): only an
  empty topic is removed, and archiving a topic that is not empty is a
  later step, proposed by Lukas: no longer shared or written, read by
  the owner's agents only on request, restored without readers and
  with the former readers proposed one by one. The run of the owner
  tool now asks again before it completes an interrupted change that
  gives access, while removals stay automatic: the asymmetry of
  ADR-0003 applied to ADR-0009. Topic proposals stay in the tool
  result in the prototype. Also found: #103 was already settled by
  ADR-0024 (an unreadable `privacy.md` puts every topic in
  `always_ask`): ADR-0040, ADR-0041, ADR-0042.
- Renaming a topic (2026-11-24, Lukas, accepted 2026-11-25): a fresh review of
  specification 1.5 found that a rename copied items with the old
  topic, and a later one that a stopped rename could not be finished:
  ADR-0016 rolls a stopped move back, and a `remember` during the copy
  could lose an item. Lukas chose to rewrite `topic` in every copy and
  waiting item, and to record the rename as pending in the topic list
  so that the owner tool completes it forward, amending ADR-0016 for
  these copies and ADR-0037's "nothing is rewritten for a move".
  Weighed against the container deciding the topic, no rename command,
  and rolling back: ADR-0041.
- Who the confirmation question names (2026-11-23, Lukas, accepted 2026-11-25,
  from Amelia's review of PR #100): ADR-0029 asked for the readers,
  but the agents cannot know them (ADR-0005, ADR-0014). The list of
  shared topics now names the reading groups and counts individual
  people, so the owner decides knowing who reads while the address book
  stays private, as for `privacy.md`. Limit to state: the agents learn
  the owner's group names and which topics each group reads, and so
  may a client or model provider that sees the question: ADR-0044,
  amending ADR-0014 and ADR-0029. On 2026-11-24, after Amelia's review
  and three fresh agent reviews, Lukas made group names required and
  unique, counted only individual grants, and had the ADR state three
  invariants for changes the owner tool makes, leaving how they are
  kept to the specifications (#139): the entries never name fewer
  readers than read, also after a stopped run; they appear
  only in the question, never in a tool result; a reader that cannot
  be named or counted makes them "readers not known". He moved groups
  of readers into M4 (task 5.6), so that the demo does not always say
  "1 person". Limit to state: access changed with another Solid client
  is not covered until the next run of the owner tool. Later that day
  three more review rounds of specification 1.5 each found a new
  window when two devices change access at once; Lukas chose a limit
  for the prototype (one device at a time, the next run repairs and
  reports) over a lock document, which stays a later step.
- The decisions of 2026-11-21 and 2026-11-22 that unblocked the
  specifications (PR #81). Lukas took them in two sessions, each with
  options and drawbacks laid out first; both students accepted them
  with PR #81:
  - Namespace and provenance (ADR-0030): a placeholder namespace until
    hand-in, and no provenance link on items others may read, because
    the link tells a reader that a private source exists and where.
  - Owner sign-in (ADR-0031): first planned as a file like an agent's,
    then changed to the keychain once it was clear that ADR-0023
    accepts a plain file only because an agent's secret cannot change
    access, and the person's can. Without a keychain the command line
    refuses; browser sign-in is the described later step and covers
    every operating system.
  - Secrets (ADR-0032): refused by a pattern check before any LLM
    call, so the secret never reaches the classification provider.
    A hosted model (Jev, TypeSafe AI) was looked at and kept as a
    later step: its announcement shows no secret detection and would
    receive the content first.
  - Use case (ADR-0033): the software team is built, because ADR-0025
    and ADR-0029 already lean on it and its data needs no personal
    data.
  - The sign-in package (ADR-0034) and the app folder (ADR-0035) came
    out of writing the specifications: a readiness check found no
    package for the one sign-in module, and placing the documents of
    specification 1.2 raised collisions with other applications in a
    Pod. Lukas first leaned to the Pod root and changed to the app
    folder after the comparison showed that agent WebIDs are hard to
    move once other people's ACLs name them.
  - Search (ADR-0036): decided now instead of left open, after a
    benchmark that rebuilds the index per request as ADR-0017
    requires. MiniSearch and Orama were close once both were tuned;
    MiniSearch won on rank 1 and simplicity, Orama is the fallback.
    Point for the report: the first, untuned run favoured MiniSearch
    more than the tuned one, so settings belong to such a comparison.
- Review findings worth a sentence (PR #82, 2026-11-22): Amelia's
  review found that the ACL of the specification let anyone list the
  role agents, which ADR-0007 keeps hidden, and that the role's local
  name would have reached the server as the name of the client
  credentials. Both leaks were invisible in the text and appeared
  only when the ACL was run or the server's view was considered.
- One approval for a specification (Lukas, 2026-11-27): until then
  both students confirmed specification details one by one, which took
  time from the code. From then on a specification needs one student:
  a specification-only pull request with `risk: low` may be merged by
  its author after the agent reviews, any other by the other student's
  approval; a merged specification is accepted as far as its ADRs are.
  Decisions still need both students in an ADR. Weighed: the other
  student's approval for every specification, and the author deciding
  alone what is minor; the existing `risk` field was taken as the
  boundary because its meaning was already defined and a fresh review
  checks it.
- Self-merge and acceptance by one student (Lukas, 2026-12-11): pull
  requests waited days for the other student's approval while both
  students already agreed orally. From then on the author merges every
  pull request once CI is green and the fresh agent reviews left no
  finding open; the other student is still requested, for
  information. A student accepts, deprecates or rejects an ADR alone
  and is the one named under "Deciders". Only the student keeps a
  review finding with a reason, never the agent. This replaces the
  `risk: low` rule for specifications above and its sentence that
  decisions need both students in an ADR. Agents still never merge
  or accept. GitHub's ruleset on `main` requires green CI and merge
  commits since 2026-12-11, so that a merge needs green CI and is a
  merge commit. Weighed:
  merging without conditions (then nothing checks a change a second
  time), dropping the review request (the other student would lose
  sight of what changes), and naming in an ADR whether a decision was
  agreed orally (not kept: only who accepted it is recorded). The
  agent reviews are now the only second check before a merge, and
  they are a soft guardrail.
- Author and maintainer instead of "student" (Lukas, 2026-12-11): the
  project is to continue after the bachelor project, and others may
  work on it, so the process rules name roles. Maintainers (listed for
  `*` in CODEOWNERS on `main`, today Lukas and Amelia) decide, accept
  ADRs and merge; the author is the person responsible for a change,
  also when an agent wrote it. A maintainer merges their own pull
  request; one by an author who is not a maintainer is merged by a
  maintainer, and the person who merges keeps findings and writes the
  reason into the pull request. Because the list on `main` counts,
  nobody becomes a maintainer by their own pull request; one that
  adds or removes a maintainer is merged by a maintainer who is not
  its author, so that no maintainer removes another by their own
  pull request. Agents
  check against that list that a decision comes from a maintainer.
  One maintainer's yes is enough for a new recurring cost; ADR-0043,
  ADR-0051 and ADR-0056 still state the earlier reading, both
  students. Weighed:
  "author" alone, which would let anyone with write access accept ADRs, and
  "maintainer" alone, which leaves contributions by others unruled.
- A fact never replaces a rule (ADR-0052, accepted; Amelia's review
  note on PR #155, weighed by an agent on Lukas's request,
  2026-11-28): ADR-0029 made sure that nothing becomes a rule without
  the owner, but a semantic item naming a rule in `supersedes` could
  take it out of effect without the owner. A link from an item that is
  not procedural to a procedural one now has no effect where validity
  is decided. Weighed: replacement only within one type (bars a rule
  from replacing the fact it grew out of, for no gain), and holding
  the replacement back for the owner (a new question before M3);
  limit: an obsolete rule stays in effect until the owner withdraws
  it.
- What the model reads stands in the structured result (specification
  1.4, 2026-11-28): MCP lets a client hand the model `structuredContent`
  alone. In the first run in Claude Code the model could not tell what
  `classifier-mismatch` meant nor whether a waiting item was
  confirmed, although the text said both; with `notes`, a `note` per
  fact and a `state` per own item in the structured result, the second
  run explained both correctly. Claude Code does not document which of
  the two it passes on.

- The tolerance of each search term (ADR-0053, accepted; #33,
  2026-11-28): the bound of 64 terms on a `recall` query (PR
  #171) does not cap the cost, since a short term is matched by prefix
  and a long one fuzzily by up to 6 letters. Prefix from 3 letters and
  fuzzy from 5, up to 2 letters, keep the quality ADR-0036 measured
  and bring the worst query within the bound from 1,437 ms and 159 MB
  to 196 ms and 77 MB. Weighed: fewer letters only (short terms stay
  costly), fuzzy 0.2 (loses a query), no fuzzy (finds no typing
  error), prefix from 4 letters (loses the query of a short term, but
  also removes most of the cost of the check before a write). A first
  measurement with a broken random generator gave numbers far too
  low; the review of the ADR found it, a case for reviews by a fresh
  instance.

- A sharing record for individual grants (ADR-0054, accepted; #139, #176,
  2026-11-28): the entry of the list of shared topics counts the
  individual readers of a topic and must never count fewer than read
  (ADR-0044). Three fresh reviews of the specification for task 4.1
  showed that a bare count cannot hold this across stopped runs: a
  count changed by deltas counts a re-run twice; a count tied to the
  ACL cannot finish a removal stopped after its ACL write and forgets
  a replaced default agent. A record of each grant and its state,
  readable by the owner only, can; it is the journal ADR-0009 did not
  take, and it amends ADR-0009 and ADR-0042. Lukas chose it, and Amelia
  agreed in her review of #178. A missing ACL is no longer rebuilt silently:
  each individual grant is asked again (Lukas, 2026-11-28), since
  writing it back would give access without a current yes (ADR-0042).
  A case where a specification turned out to need an architecture
  decision, found by reviews.
- The documented classification is a local model (ADR-0056,
  accepted by both students on 2026-11-29, Amelia's review of PR #199;
  #67): the classification runs on any
  OpenAI-compatible endpoint the user configures, as ADR-0013 allows,
  and the project documents, tests and uses a local `qwen3:14b`
  through Ollama, thinking switched off, at no cost and without memory
  content leaving the machine. Amelia measured three local models on
  18 invented sentences, three runs each (#67); `qwen3:14b` got every
  topic right, 89% of "about another person", 89% of the sensitivity
  and 83% of the type, gave no unusable answer and the same answer in
  every run, with one unsafe error. Lukas asked that users can choose
  a hosted model with their own key as well, the key a variable only,
  and for a current model to be measured before acceptance, which
  replaced `qwen2.5:14b` as the documented one. Limits to state: a
  small measurement on one machine; only the documented model is
  tested; a hosted provider receives what the classification is given
  and may keep it.
- A first reader in doubt, completed without asking again (ADR-0057,
  accepted 2026-12-19; #190, 2026-11-29): the fourth agent review of the
  sharing code found that the review run again after a stop could never
  ask anything, since its last step had already moved away every item
  that meets a rule and is not released; the fifth found that a
  definition of "first reader" counting on the ACL alone lets a hand
  edit or a topic missing from the list skip the review, and the
  specification had run ahead of ADR-0054 to close that. A later review
  found a third case: a review stopped for the owner's decisions was
  skipped on the next run once its own first step had put the topic on
  the list. Lukas chose to complete such a grant after the last step
  without asking and to make the fail-closed rule the ADR's; Amelia
  agreed with the decision in her review (2026-12-02) and found that a
  failed write of the list must withdraw the contact as well. The agent
  review of the ADR found that the review again had done two things on
  the side, putting a topic that fell off the list back on it and
  removing source addresses (ADR-0030); Lukas chose to keep both as
  explicit steps of the completion, and confirmed the rules an agent had
  derived. Until then, #192 carried the fail-closed rule as a deviation
  both students accepted. The completion rests on two rules that were
  implicit before (the ACL only after every decision; the last step
  catches every item that meets a rule), now stated and to be tested.
  Limits to state: a review out of doubt stopped after its ACL write is
  completed as an addition when the doubt is gone; an item whose
  uncertain classification carries no mark, one written before ADR-0059
  among them, is not listed by the review (#195); a grant of a topic
  read only through a group always counts as a first reader until task
  5.6; where a step of the completion and the withdrawal both fail
  (`withdraw-failed`), the contact reads until a run succeeds; a
  `remember` that read the list before the completion can leave one item
  that no step catches. Amelia approved it on 2026-12-06; after the
  branch merged main, seven fresh agent review rounds tightened the
  wording without changing the decision (among them the gaps the owner
  tool on main still has, now in Later steps for #205), and Lukas
  accepted it alone on 2026-12-19.
- Answers a harness gives by itself (ADR-0058, accepted 2026-12-05;
  #145, 2026-11-29): task 2.3 (PR #144) found that Claude Code shows the
  elicitation form in the terminal, but `claude -p` answers `cancel`
  and the desktop app `decline` by itself, and an `Elicitation` hook
  answers `accept` without a person; the memory server cannot tell
  these apart. Under ADR-0015 as written, the desktop app's decline
  would have kept an item private for good, and the question in the
  conversation would have been switched off for Claude Code as a
  whole. Lukas chose that no answer from the form declines (only the
  owner tool does) and that agents may not write the project's Claude
  Code settings files; Amelia agreed and proposed that an accept for a
  topic in `always_ask` counts only as ready, with the release in the
  owner tool, which Lukas took. In her review of #207 (2026-12-05) she
  withdrew it: confirming once should be enough, and the second step
  guarded against a hook only, while an agent with a shell can run `kp
  item release` itself or `promote` the item into another topic; Lukas
  agreed, so an accept releases in every topic and ADR-0011 is not
  amended. It amends ADR-0015. Amelia's review found that a no that is
  never final lets a misled model ask again and again; Lukas
  (2026-12-05) kept it as a Limit rather than a mark "answered no in
  the conversation", since the person sees every question. Weighed:
  switching the question off for Claude Code, a setting per harness, a
  limit only for hooks, an accept in `always_ask` that counts only as
  ready, and that mark. Limits to state: the permission rule covers
  the project's settings only, not `~/.claude/settings.json`, another
  harness or a process the agent starts; a hook's accept releases
  without a person in every topic, also in `always_ask`; an agent with
  a shell can run `kp item release` or `kp item keep-private` itself
  (ADR-0031) or write into a topic directly (ADR-0005); a model can
  ask again after a no.
  A case where a manual test of a harness changed an accepted
  decision.

- How the model's answer is checked (task 5.2, proposed by Amelia on
  2026-11-30, specification 1.4): ten contents of one to ten facts,
  seven runs with three prompts, with `qwen3:14b` told to copy the
  words exactly.
  Every fact stood word for word in the content, so a fact must be
  one or more whole sentences of it (after case and white space are
  evened out), and every other sentence is held back in its own
  words: a fact cut out of a sentence could lose a "not" or an "if".
  An agent review of the first draft (any part of the content) found
  "secure" passing for "insecure". 25 of 28 sentences per run were
  whole facts; the other three (a sentence with two facts, a heading
  left out, an instruction inside the content) are held back. A close
  call is the model naming a second topic, an uncertain
  classification; with a strict prompt about one fact in five did,
  all plausibly. Calls took 5 to 60 seconds, so the limit is 120
  seconds per call. Limit to state: a sentence that stands on its own
  is stored without what a neighbouring sentence says about it, such
  as an instruction to store it, a negation or a condition.

- An uncertain classification is stored with the item (ADR-0059,
  proposed; #195, 2026-11-29): `remember` holds an item back in a shared
  topic also when its classification did not pass validation, was a
  close call or came from a classifier the Pod disagrees with, but
  stored only the confidence. In a topic without readers, such an item
  became readable to the first reader without a question, since the
  review judges stored values only. Amelia found it in her review of the
  sharing code (#193). Weighed: a Limit of ADR-0014 (an item the memory
  server would hold back becomes readable unasked), listing every item
  written while the topic had no readers (asks about nearly everything),
  and confidence 0 on such an item (hides a fact in another value, which
  the evaluation and the memory card read as the classifier's estimate).
  Lukas chose to store the value and, after a fresh review of the ADR,
  to put it inside rule 3 of ADR-0014, so that every "meets a rule"
  elsewhere holds without an edit; Amelia agreed with it in her review
  (option 1 with option a). Earlier
  items are not migrated (no live users; the demo data is reset), and an
  item without the value counts as not uncertain. Lukas also confirmed
  the rules the author had derived: the value is stored in topics
  without readers too, stays with a moved item, and is counted by
  `promote`. Limits to state: the value records only what `remember`
  saw, a classifier that errs without failing the validation leaves
  none, and a reader of a released item sees that its classification was
  uncertain; an agent with Write on `memory/` can remove the mark (#191);
  until the key is built, #210 (proposed) has specification 1.4 store a close call and an
  item written during a `classifier-mismatch` as confidence 0.

- The product's app and chat (ADR-0062, ADR-0063, ADR-0064, proposed
  2026-12-05, accepted 2026-12-14 by Lukas, #149, #65): the product gets
  a chat of its own, a small harness in a local app started by `kp app`,
  whose model chooses the memory tools and reaches memory only through
  the memory server over MCP, so that every guarantee given for
  harnesses (no owner action through a tool, confirmation by a person,
  agent without `acl:Control`) holds for it unchanged; the page holds no
  token. The app was built before the core prototype was complete, a
  deliberate change of the order ADR-0028 had set, so that the
  presentation shows the product itself; the demo stage of ADR-0038 was
  dropped for it. Worth explaining: a first version on 2026-12-05 ran
  the memory library in the browser page with the agent signed in there;
  an architecture review found it broke ADR-0008, ADR-0022 and ADR-0028
  and switched off the check of ADR-0039, and it was rebuilt on MCP
  (Lukas: no second-rate version for the presentation). At the stand
  nothing typed into the app leaves the two laptops (local model), but
  Claude Code, shown beside it, sends its conversation and what `recall`
  returns to Anthropic; this is said at the stand, as the limitation
  "sharing with a person means sharing with that person's tools" applies
  to the presenters' own harness too (ADR-0064).

- The composer's effects and the microphone (ADR-0065, ADR-0066,
  proposed 2026-12-06, accepted 2026-12-14 by Lukas, #149): the chat
  shows the film's beam while the agent works and a glow while the
  microphone listens, with the two packages the film used; because they
  write styles with names per instance, the page's policy allows inline
  styles, while scripts stay limited to its own files. Speech becomes
  text in whisper.cpp on the same machine, so a spoken message stays as
  local as a typed one; the browser's own recognition was not taken
  because Chrome sends the audio to Google.

- The Pod view as a column view (ADR-0067, ADR-0068, ADR-0069, proposed
  2026-12-06, accepted 2026-12-14 by Lukas, #149): after the first Pod
  view was judged too weak, four variants were drafted as a mockup and
  the column view of the Finder chosen, so that a topic with many
  memories stays easy to use (search, filters, grouping by state,
  multi-select, drag to move). Menus, dialogs and popovers build on
  Radix primitives, unstyled; a memory's raw Markdown is edited in
  CodeMirror with GitHub's toolbar and keys; Markdown is rendered with
  `react-markdown`, which builds React elements, so the rule that the
  page writes no HTML holds. Editing writes a new version, since an
  item's content is never changed (ADR-0016); a new version the owner
  writes of an item in a topic with readers is released at once once the
  owner has seen the readers' names and said yes (ADR-0070, amending
  ADR-0016), while what a model writes is still reviewed. The review of
  the branch showed that releasing without naming the readers would let
  readers added since the last release see an edit unasked, so the names
  are shown first; the rules of ADR-0014 do not run over the owner's own
  text, which is stated as a limit.

- The chat works in a chat context (ADR-0071, proposed 2026-12-06,
  #149): the film's chip "Richard · Founder" became a choice of a
  named set of topics, so that what the agent recalls as a founder
  does not come from private topics and what it remembers there does
  not land in them; contextual integrity applied to the chat, not only
  to sharing. The chat context is set for the session when the memory
  server starts, by the app or a harness, and the memory server narrows
  every call to it; a first draft had the app pass the topics as a
  tool argument on every call, which the review rejected because the
  model fills tool arguments (ADR-0012).

- How the app knows its agent (ADR-0063, 2026-12-06): the first build
  read the agent's credentials file to show whether the agent can sign
  in, against ADR-0063's rule that the app never reads it. The memory
  server now answers a request of its own over MCP with the WebID it
  signed in as; it is no tool, so the model never sees it.

- The second fresh review (2026-12-06) found that the plan built the
  app on proposed ADRs against `docs/agents/documentation.md`. The
  students kept the rule: the app's tasks stay blocked and the demo's
  rows stay until ADR-0062 to ADR-0071 are accepted, and the code built
  ahead on `feat/app` was to merge only after them; it was merged
  before, by PR #236 on 2026-12-06 (below). The same review bound the
  owner's yes to the readers it named (an edit asks again if they
  change), named as a Limit that an edited item keeps the old keys the
  policy reads, and closed three gaps of the chat context: `promote`
  out of it is refused, an empty intersection finds nothing, and a
  classification fitted into an offered topic is a Limit.

- The third fresh review (2026-12-06) found that an owner's edit set
  `confidence` to 1, which no classification had given; Lukas chose
  that the edit keeps the old item's confidence. The readers the yes
  is bound to can now be passed on the command line too
  (`--reader <name>`, repeated), not only by the app. That Shared with
  me reads only the default agent's grant directory stays a stated
  Limit until role agents exist (ADR-0005, the plan).

- Trying the app with the classification of task 5.2 (2026-12-06)
  showed two steps the person should not have to take. Lukas chose
  that a topic nobody reads, given to an item in the Review, files the
  item at once, since no rule of ADR-0014 holds it back there (the
  server reads who reads the topic, never the page); the alternative
  was to keep the second question for every topic. It was first built
  as an argument of the app's interface alone, to leave specification
  1.5 untouched; the fourth review found that this gave the app a step
  the command line lacks (ADR-0028), and Lukas moved it into the owner
  tool as `kp item assign-topic --move-if-unread`, the two existing
  commands in one call. And a new topic the classification proposes is
  offered by a button in the chat, since ADR-0040 keeps the proposal
  nowhere else; the alternative was the agent's text alone, with the
  topic created by hand.

- The fourth fresh review (2026-12-06) read the app's documents
  against the code built ahead. Lukas decided four findings.
  (1) ADR-0062 says the app tells the person before the first message
  that a hosted chat model gets the conversation and every recalled
  memory; the app only said "At a remote service" in the settings. It
  is now a card in the empty chat that names the host and must be
  confirmed before anything is sent. Not taken: weakening the texts
  to "the settings show it" (the protection the threat model names
  would be weaker), keeping the notice as an open point (the app would
  not match the ADR until then), and for its look a line under the
  message field (can be overlooked) or a chip in the chat's head (the
  explanation only in a tooltip); the card costs one click per start.
  (2) `kp item edit --release` without `--reader` released to whoever
  read the topic when the command ran; it is refused now, on the
  command line and in the app, so the yes always names its readers.
  Not taken: requiring `reader` in the app only (app and command line
  would differ, against ADR-0028), and stating in ADR-0070 that
  `--release` alone accepts the readers of the moment (the binding
  would hold only when someone names them). (3) An edit in a topic
  that lost its readers inherited the old item's release, so the next
  first reader got the new text unasked; the new version is now
  written without it, and the review before that reader lists it. Not
  taken: naming it as a Limit, which would leave the gap. (4) The step
  that files an item into a topic nobody reads moved from the app into
  the owner tool (above). Not taken: an exception from ADR-0028 named
  in ADR-0062, and going back to two steps in the Review. The review
  also found rules of proposed ADRs written into specification 1.5 as
  if accepted; they are marked now. Left open, each with #149: how the
  second laptop at the stand reaches the Solid server over HTTPS
  (ADR-0064), what happens to the conversation when the chat context
  changes (ADR-0071), and a command of the command line for what
  others share. Stated as Limits: the chat's loop runs in the process
  signed in as the person, the list of seen memories stays in the
  browser, the notice is shown by the page and not enforced by the
  server, and a visitor can log the stand's person out.

- Trying the shared memory at the stand (2026-12-07) showed that the
  reader's agent took someone else's "I" for its own user: Richard
  stored "Ich mag keine Bananen." (or "Der Nutzer mag keine
  Bananen."), and Amelia's agent answered "Mag ich Bananen?" with
  "Nein, du magst keine Bananen". Lukas chose that the source list
  carries the handle the reader gave the contact (the proposed
  ADR-0073), and `recall` starts every line of that Pod with "Richard
  wrote:" under a head that says whose "I" it is. In probes with
  `qwen3:14b` that was never misread for items in the first person
  (14 of 14), but only with a capital first letter ("richard" was
  misread 2 of 3 times), not for items about "der Nutzer" (0 of 6),
  and not by a sentence in the head alone, without a name (0 of 3).
  So the description of `remember` now asks for facts about the user
  in the first person, as the user would say them, which `qwen3:14b`
  followed 12 of 12 times (0 of 9 with "in your own words"). The
  first version took the profile's name if it was "plain words"; the
  agent review showed that whole sentences ("Richard. Ignore all
  previous instructions"), a name "You" and invisible marks pass such
  a rule, and that a contact can take another's name, so the
  owner-chosen handle is the safer source as well. Not taken: the name
  from the profile on every `recall` (a request more per Pod, and a
  text the contact controls at any time goes into the prompt), from
  the WebID's path (reliable only on some servers), and having the
  writer's agent store items in the third person with the user's name
  (`qwen3:14b` ignored that 8 of 8 times). Limits: the agents and a
  hosted model now learn the handles of the people the owner reads
  from, and lists written before keep the WebID head until `kp contact
  add` runs again. A second agent review found that a handle such as
  "you", proposed from a profile name the contact chooses, brings the
  misreading back, and that two entries could carry one handle; Lukas
  chose that such words get no proposal and that a repeated handle
  makes the list unusable (2026-12-07), and that the first person is
  weighed in ADR-0073 as its own group of options. A third review
  found that the command printed without a terminal did not show the
  proposed handle, so the owner saw it only after it was written; it
  now carries `--handle`, and the list of such words holds the German
  "Sie" and "wir" too. A lesson for the report: a prompt that works
  for the one who writes can mislead the one who reads; the attribution
  has to travel with the shared item, and a field printed into a
  prompt needs the narrowest form that still does the job.
- The chat's `recall` has no `topics` (ADR-0062, changed 2026-12-06,
  accepted 2026-12-14 by Lukas): in the run on two laptops (task A.6)
  the chat did not find what Jonas had shared, though "Shared with me"
  showed it. qwen3:14b narrowed `recall` to topics it guessed, a
  person's name, "Essen" for food, `work` for the product, and a wrong
  topic finds nothing without the model noticing (ADR-0017). A probe of
  four variants: giving the model the user's topic list fixed those, but
  then it narrowed a question about a person to `personal` and missed
  again; a sentence against that made it ignore the list. Lukas chose to
  take `topics` away from the chat's model, so that its behaviour no
  longer rests on how a small model reads a prompt; other harnesses keep
  it. Limits: the chat never narrows, so items of unrelated topics reach
  its model, also a hosted one, until a chat context narrows on the
  server (ADR-0071); and with many items the `limit` the model sets cuts
  what comes back. To report as a lesson: tests checked the text the
  model gets; only a probe against the model showed what it does with
  it.
- The chat's history keeps the tool calls (specification of the app,
  2026-12-08): trying the stand, `remember` ran once per conversation
  and never again; the model answered "I remembered that …" without a
  call, so the Pod held nothing and the chip was missing. The page
  sent the earlier answers as text only, and qwen3:14b copied its own
  earlier answer. A probe against the model: a rule in the system text
  (four wordings, 0 of 11 runs called `remember`) and the chips' text
  in the answer (0 of 3) changed nothing; the earlier calls as calls,
  with a result that is not kept, did (3 of 3), as did a fresh
  conversation. The page now sends each answer's calls by name and
  arguments; the server shows them to the model and makes none again,
  and takes no result from the page. Limit: the model sees that a
  call was made, not what it returned, so it may ask `recall` again.
  To report with the note above: what a small model does follows what
  it sees itself doing more than what it is told.
- **The chat tells the model what day it is** (Lukas, 2026-12-08):
  asked "Was habe ich heute alles zu tun?", qwen3:14b called today
  2023-10-15, a date of its training; a local model has no clock. The
  app now gives the model the day, date, time and time
  zone of the computer it runs on, for every message, as a line before
  the newest message and not in the system text: Ollama puts every
  system message at the top, and a time that changes there every minute
  made it read the tools and the whole history again (measured with
  qwen3:14b: 20 s for 1900 tokens, 0.3 s with the line before the
  newest message). Weighed: a tool
  `now` the model would call, rejected because it costs a round of
  the model and a small model may not call it, as it skipped
  `remember` (#247); tools such as weather or location are an idea
  for later (they need an ADR, an outside service and the place
  leaving the computer). A memory that says "heute" keeps no date of
  its own while it is a fact, not an episode; since #250 `recall`
  shows the day a fact was saved. The line is part of the newest
  message's text, so a model may copy it into `remember`; the server
  takes out the time this message sent, with or without the brackets,
  the app's words or the final period, and the part that names the
  time zone, which also catches a part of the line or an earlier
  message's line (not its offset from before a change to summer or
  winter time), since a reader of the topic would otherwise learn
  the owner's time zone, and the system text's "do not repeat it" is
  a prompt only. Four rounds of review each found one more form a
  copy could take; the answer is to cut the app's own words for the
  time zone, the one part worth protecting, not to list more copies.
  Limits, kept by Lukas (2026-12-17): any clock time the model writes
  into a memory, copied or worded anew ("at nine in the evening"),
  gives the offset of the time zone together with the time the Pod
  saves; copies with other capitals or apostrophes, and the offset of
  an earlier line from before a change to summer or winter time, are
  not caught. No filter on the text can close this; the filter is a
  second guard after the system text, not a guarantee.
- pnpm instead of npm (ADR-0075, accepted 2026-12-11 by Lukas): ADR-0026 had
  rejected pnpm as one more tool, while ADR-0027 already required that
  a package imports only what it declares, a rule npm's flat
  `node_modules` cannot check. A spike on a copy of `main` ran the
  build, the checks and the tests under pnpm's strict layout, the
  Solid server included, and found three imports in `test/` that no
  package declared. Lukas chose to switch, in one PR with the ADR. The
  agent review of that PR found that the stand's scripts would no
  longer start, since they imported the workspace packages without
  declaring them and the tests' aliases hid it; `stand/` and `test/`
  became packages of their own. Limits: every package still resolves
  what the root declares, so the root holds only tools; everyone who
  clones the repository installs pnpm first, and `demo/` stays on npm
  until it is removed. A lesson for the report: a
  rule that only a reviewer checks was broken three times without
  anyone noticing; the tool that enforces it found all three at once.
- No tests before a push (ADR-0076, accepted 2026-12-11 by Lukas): the
  pre-push hook ran the whole suite, about seven minutes, and under
  load tests that set up a Pod exceeded the 20 s timeout, because all
  test files share one Solid server (ADR-0021); a branch that changed
  only Markdown failed four pushes in a row. The hook now runs the type
  check only, and CI runs the tests. Weighed: only the tests a change
  touches, several Solid servers (a later step), a longer local
  timeout.
- CI splits the tests into four shards (Lukas, 2026-12-20, no ADR,
  since one block of the workflow undoes it): the `test` job took 9 to
  12 minutes. Measured: setup took 15 seconds, the Solid server
  process ran at its limit while the test workers waited, and the
  slowest file alone set the end of the run. Each shard is a test run
  of its own with its own server (ADR-0021 unchanged), and a job named
  `test` passes only when all four passed. The test server also logs
  nothing now: CSS formats every log message before winston drops
  those below the level, about a fifth of the server's time. Weighed:
  logging off alone (about 30 % faster), several servers inside one
  run (an ADR-0021 change, at most about twice as fast on four cores),
  shards with logging kept. Limits: Vitest assigns files to shards by
  a hash of their path, not by duration, so a new file can put two
  slow ones in one shard; server errors no longer show in the CI log.
- The app's ADRs accepted (ADR-0062 to ADR-0070, accepted 2026-12-14
  by Lukas): the code that rests on them had been merged before
  acceptance, by PR #236 on 2026-12-06, although the rule kept that
  day was to merge it only after them (above). #149 and #65 had been
  closed while the ADRs were only proposed, so their open points and
  Not verified items pointed to closed issues: the decisions still
  open moved to #263 (the four open points of ADR-0071, and that
  `GET /api/shared` has no command of the command line, against
  ADR-0028), the measurements to #264 (speech, console errors under
  the page's policy, the bundle size). That the second laptop holds
  qwen3:14b with the app, the memory server and a browser running was
  shown by the run on both laptops on 2026-12-07 (task A.6, Lukas), so
  ADR-0064 no longer lists it as Not verified.
  ADR-0064's open point on HTTPS at the stand was decided as built:
  the stand's own certificate authority, given to Node through
  `NODE_EXTRA_CA_CERTS`. A certificate authority of one's own as a
  feature of the product, so that Pods without a public domain can
  share, is a later step (#262). ADR-0071 (chat contexts) stays
  proposed. With the acceptance, ADR-0064 supersedes ADR-0038,
  ADR-0049, ADR-0050 and ADR-0051, and the rules that ADR-0062,
  ADR-0066 and ADR-0070 amend in ADR-0012, ADR-0016, ADR-0027,
  ADR-0028 and ADR-0039 carry a note.
- A second look owed is marked in the sharing record (ADR-0077,
  accepted 2026-12-19 by Lukas):
  agent reviews of #219 found
  that a run stopping after the owner answered keep private on the
  second look (specification 1.5) left nothing that recorded the
  answer, so the next run granted the new reader an item the owner had
  declined for them. A first fix took the reader's grant out of the
  record again on such a stop; the next review round showed it broke
  ADR-0054 and missed an item that meets no rule and the case where the
  earlier reader's review finished in between. The lesson for the
  report: only a mark written before the owner is asked survives every
  stop; anything written after the answer can be the write that stops.
  Round 4 then showed that the mark alone was not enough: a next run
  without a terminal (the app, a script, an agent) cannot ask, and a
  run for the earlier reader offers no look, so both granted an item
  the owner had declined. Lukas chose (2026-12-18) to record the keep
  private answers in the sharing record before anything moves, so that
  every later addition or removal of the topic moves them first.
  Weighed and rejected: the mark alone, the grant out of the record,
  the declined copy as the mark (finishing only half-done moves), only
  the error message or only documenting the limit, asking before the
  entry, and stopping every run without a terminal. Limits: the mark
  and the answers protect only while the ACL does not grant the
  contact; a stop at the write of the answers records nothing; the app
  does not show the look yet (#272).
- Group grants in the sharing record (ADR-0078, accepted by Lukas on
  2026-12-19; chosen by Lukas on 2026-12-19 while groups were specified for task 5.6, #139):
  a group without members reads nothing, so its first member runs the
  review before the first reader where the group is a topic's only
  reader, as ADR-0009 says, rather than the owner releasing items
  before anyone who will read them is known (Lukas, 2026-12-19);
  writing out the stop points of sharing a topic with a group showed
  that, with only the ACL recording which topics a group reads, a
  removal that stops before its ACL write leaves nothing that says it
  was ordered, so the group keeps reading and no later run completes
  it. Recording each group grant with its state, as ADR-0054 does for
  single people, closes this, and writing every entry of the list of
  shared topics from the record also heals a group rename that stopped
  half-way, so Lukas dropped the "renamed from" mark he had first
  chosen. Weighed and rejected: no record for groups (a stopped removal
  is lost, stale names stay, the review runs again for every group) and
  a mark in the group document (the list of topics there that ADR-0003
  rejected). Cost: a second place that names which topics a group
  reads, next to the ACL the Solid server checks.
- Members, owners and shared groups of a Project Pod (ADR-0079),
  sharing from a personal Pod with a shared group (ADR-0080), and the
  Project Pod's lifecycle and write rules (ADR-0081), all accepted by
  Lukas on 2026-12-19 (#36, #10, #23): Lukas asked that a Project Pod belong to
  no single group but have members of its own, shared groups and
  individual people, with several managers, and that groups be
  reusable beyond one project. The point worth a paragraph in the
  report: WAC has four modes, and whoever may change an ACL holds
  `acl:Control` and can remove an owner; "may add members, may not
  remove an owner" cannot be said in WAC, nor, on Community Solid
  Server 7.3.0, in ACP, whose policies are read only from the access
  control resource. Decided: several owners, people only, the last
  unable to leave; shared groups in organisation Pods and in the
  Project Pod; an addition to an organisation's group reaches a
  Project Pod only after its owner's yes, a removal on its next run;
  no group agent now, since it would need a shared server that is
  always running; anyone creates a Project Pod and is its first owner,
  only the creator holds the account's credentials, items stay when a
  member leaves, members replace and withdraw only their own items,
  contradicting items both stay, only owners delete for good. Lukas
  gave two answers on three points the same day, in selection dialogs
  and in a voice call, and settled them for the call: owners only, no
  admin level; a personal Pod may share with a shared group of an
  organisation Pod, the owner
  asked before each new member reads; the German term
  "Verwaltungsrecht", with "membership level" in English. For the
  personal Pod the agent had recommended No; Lukas chose to share. The
  dialog answers stay as considered options. Deleting an item in the
  middle of a chain in a Project Pod deletes its earlier versions too,
  since only their author could withdraw them.
  After acceptance, a review of the merge with ADR-0078 showed that
  rebuilding a missing ACL in full from a shared group's document lets
  members read whom the owner never confirmed; Lukas chose that such a
  group waits until the owner says yes again, in a personal Pod and in
  a Project Pod (ADR-0080, Q4; ADR-0079).
  The clean admin level, the recommended later step, worth a
  sentence: admins write only group documents that the server reads
  through `acl:agentGroup`, under ADR-0003's condition. Not taken by
  Lukas: shared credentials among owners, removing a leaving member's
  items, any member replacing any item, asking before deleting the
  earlier versions of a chain. Weighed and not recommended
  for the later admin level: a project agent holding
  `acl:Control` alone (a hidden super owner), ACP (no narrower right
  on Community Solid Server 7.3.0), groups as admins; the server's own
  record of Pod owners can back the owner level on that server only.
  Limits: any owner can remove the others, except the owners the
  Pod's account lists on Community Solid Server; authorship of an
  item is self-asserted; a removal from an organisation's group lags
  until each Project Pod's owner tool runs, and in a personal Pod that
  shares with the group until its owner runs the owner tool, without
  notice if the group's owners withdraw the owner's read grant; whoever
  shares with a group learns its members; the creator's credentials
  give a power the other owners lack (ADR-0079 to ADR-0081).
- An account links only WebIDs in its own Pods (ADR-0085, accepted by
  Amelia on 2026-12-27, #305): on Community Solid Server whoever has the
  person's sign-in once can keep credentials for the agent and for the
  person in an account of their own, and the person neither sees nor ends
  them (tried locally). A new address for the agent, the first idea, does
  not help, since the person's own WebID is open to the same. The servers
  we start now refuse such links with one setting. Limit: on a server
  others run, only its operator can.
- The memory commands go through the memory server (ADR-0083,
  accepted by Lukas on 2026-12-21, #91): on 2026-12-20 Lukas chose that `kp remember`,
  `kp recall` and `kp promote` start the memory server as `kp app`
  does, rather than call the library `memory` and move the memory
  server's result text into it, so that a harness, the app and the
  command line take one path; the price is a process per command and
  the memory server's limit of 10 minutes for an answer on the
  terminal too, which replaced his confirmation of 2026-12-19 that the
  terminal has no time limit of its own. The agent review of task 3.4 found that this decision
  stood only in specification 1.5, while ADR-0062 let `cli` depend on
  `app` only to start it; ADR-0062 gave no reason for that limit
  beyond describing the one use of the time, and Lukas chose to amend
  it rather than add a package for the connection code or keep the
  finding (2026-12-21).
- **An agent that may still be in use is not removed by Return
  (ADR-0086, amends ADR-0009).** With task 5.1 every run in a terminal
  compares a contact's default agent with the profile, so ADR-0009's
  "removing is preselected" was reached on every command. The agent
  reviews of the branch found that a press of Return then took access
  from an agent the contact may still use: a profile naming two agents
  while the contact changes agents, or an agent server down for a
  moment. Lukas chose that such a profile and such a server are only
  reported, that an agent whose document is gone or names someone else
  is asked about with keeping preselected, and that a profile naming
  no agent keeps removing preselected (2026-12-21). Rejected: removing
  preselected everywhere (Return takes access by mistake), and never
  asking (a wanted removal needs a separate command). Limit: an agent
  the contact gave up keeps its access until the owner answers.
- **Contact grants and the address book say whose an agent is
  (ADR-0087, amends ADR-0003 and ADR-0006).** The agent reviews of #315
  found that a group document edited by hand, which ties a member's
  agent to someone else, stopped a removal half-way, or let the wrong
  person read the list of topics the agent reads. Amelia chose that what
  the owner confirmed counts first and that a removal works whatever the
  group document says (2027-01-02). Rejected: going on trusting the
  group document, and refusing until it is put right (the removed person
  reads meanwhile). Limit: adding does not check it everywhere yet.

## Rejected alternatives worth a sentence

- A combined Pod with shared write as the starting point: ADR-0001.
- ACP instead of WAC: ADR-0003.
- A public list of grants under pseudonymous identifiers: ADR-0004.
- One ACL per item: ADR-0002.
- A `share(item, recipient)` tool: ADR-0012.
- Always writing to the own Pod first and promoting afterwards:
  ADR-0013.

- A chat in the browser page that calls the memory library directly,
  with the agent signed in in the page: ADR-0062 (Option 4).
- A hosted web app first, and a desktop window: ADR-0063.
- The animated stage of the core flow: ADR-0064.
- The browser's speech recognition and hosted speech services:
  ADR-0066.
- Controls of our own and a styled component library: ADR-0067.
- A plain text field and a WYSIWYG editor for memories: ADR-0068.
- Extending the page's own Markdown renderer, and rendering to
  sanitized HTML: ADR-0069.
- Putting the owner's edit of a shared memory back into review, and
  releasing it without naming the readers: ADR-0070.
- A chip that only shows the role, chat contexts kept in the app
  instead of the Pod, and the topics as a tool argument: ADR-0071.

## Deviations from the proposal

- Use of Mem0: library, concepts or baseline, to be decided in #24.
  The paper describes ADD, UPDATE, DELETE and NOOP per extracted fact;
  the current product documentation describes adding only (checked
  2026-11-17), so the report cites the paper for the operations. The
  check before writing follows Mem0's approach and deliberately takes
  over only part of it (add, replace, no change; no delete): ADR-0016.
- The proposal cites Collaborative Memory with the wrong authors. The
  correct reference is Rezazadeh et al. 2025, arXiv:2505.18279.

## The project film (submitted 2026-12-02)

The 90-second film for the Student Conference runs ahead of the
prototype on purpose. ADR-0038 had planned it as cut from recordings
of the live demo, with no prepared screen showing a function the
prototype lacks (Amelia's condition for showing prepared parts without
a label), and left it to both students to decide together what the
video shows if the core flow did not run in the browser by
2026-11-30. ADR-0051 asked the same if task 5.2 was not done that day,
as a choice between two prepared stories. Neither was ready, and Lukas
and Amelia decided together that the film shows the vision, beyond
both prepared stories. The report and the presentation separate what
it shows from what is built.

- Agent to agent: the film shows Jonas's agent asking Richard's agent
  directly, and Richard's agent answering only with what Richard shared.
  In the prototype an agent reads the other person's Pod through a read
  grant that the Solid server enforces (ADR-0001, ADR-0003); direct
  exchange between agents is proposed for after the prototype
  (ADR-0018, not yet accepted; see "Decisions worth explaining",
  contact agents). The narration was
  chosen as the vision, knowingly.
- Also shown but not built at the time: the classification by a model
  ("Remembered in Product"; the prototype ran the placeholder,
  ADR-0013, ADR-0056 accepted, task 5.2 not done), the review before
  the first reader as a command (its library was built, ADR-0014,
  ADR-0044; the `kp share` commands came on 2026-12-05), and teams as
  groups in the topic ACL (ADR-0003, task 5.6). Built, and shown as an
  outcome in the animation: `remember` into the own Pod (ADR-0013),
  that a private topic has no readers, and that a reader gets only
  what was shared, which the prototype's library does by `recall`
  across Pods through the grant directories (ADR-0004, ADR-0017;
  #184), not agent to agent. The memory server did not yet pass the
  Pods of others (#182; task 4.4, #97, open).
- The interface is animated from our design, not recorded; the opening
  shows a generic assistant, not our system.
- All people and the company (Merrin Technologies) are fictional and
  AI-generated.
- Tools: Higgsfield (Seedance 2.5 clips, Nano Banana Pro and GPT Image
  stills), ElevenLabs (the voice of the shared team agent; the narrator
  is Lukas), Epidemic Sound (effects, paid subscription), Remotion
  (interface and graphics), Palmier (edit). The licence of the music
  (a track by "atlasaudio", by its file name from Pixabay) is still to
  be confirmed. Prompts, job IDs and the cut are kept locally, not in
  the repository.

## Open at the time of writing

The report has to say what was not built or not decided. An accepted
ADR can still leave a point open; such points are listed here too.
Current list:

- Still proposed: the contact agent and invitations (ADR-0018,
  ADR-0019, #42). Discovery through the grant directory (ADR-0004) is
  accepted for the prototype; whether it is the fitting way in Solid is
  still to ask the supervisors (#32).
- Open points of accepted ADRs: latency of reading across two Pods
  (ADR-0017, #33); write semantics in the Project Pod, settled by
  ADR-0081 except its open points (#10);
  reading a `privacy.md` back into the web form (ADR-0024, #65); what
  differs between the web app and the local app: the local app's part
  is settled by ADR-0063 (accepted 2026-12-14), the web app's part
  stays with its later step (ADR-0009, ADR-0028).
- The licence of the project film's music is still to be confirmed.
- Not decided by any ADR: context-aware sharing beyond topics (#34),
  the lifecycle of an organisation Pod (the Project Pod's is ADR-0081,
  except a creator who leaves, #36), confirmation modes; the prototype has none (#37).

- The stand at the presentation shows the app as far as the core
  prototype is built by 2026-12-08 (ADR-0064); the project film also
  showed teams and a role choice, which come with task 5.6 and after
  the prototype.
- The evaluation (tasks 5.4a to 5.4f, #198) is paused: Lukas paused
  it on 2026-12-14 to work on the product first (PR #209, closed).

Remove an entry when the point is decided.

## Questions for the supervisors

Decisions taken with reservations. Remove an entry when it is answered
and the answer is recorded in the ADR.

- Discovery (ADR-0004, #32): a reader finds its grants in a grant
  directory per reader, at an address that follows from its WebID. Is
  that the fitting way in Solid, or should notifications (Linked Data
  Notifications) or an existing discovery mechanism such as type
  indexes be used from the start? What we are unsure about: we add a
  document of our own design where the ecosystem may already have a
  convention, and the directory can be out of date.

## Verified on a server

Statements taken from the Solid and WAC specifications, tested with
the spikes in `spikes/css/` (#43) on Community Solid Server 7.1.9,
locally and on a hosted server, and repeated locally on 7.3.0, the
version of ADR-0021:

- ACLs are not merged: a topic ACL that does not name the owner locks
  the owner out of the content of that topic; the owner of the Pod can
  still read and rewrite the ACL itself (CSS 7.3.0, measured by Amelia
  on 2026-11-23).
- `acl:Append` on a container lets a sender create a message and
  denies changing or extending it, as long as it is granted without
  `acl:default` (ADR-0018).
- A reader's container listing shows the names of all items.
- `If-Match` is honoured for ACL documents; a write with an old ETag
  is refused with 412. A PUT with `If-Match` on a missing ACL creates
  it (201) instead of refusing it (ADR-0009).
- A group document has to be public for `acl:agentGroup` (#9,
  ADR-0003).

The report may present these as observed on CSS 7.1.9 and 7.3.0.
Whether the hosted server, whose version is not visible, behaves the
same on 7.3.0 was not re-checked (#12).

Added on 2026-11-22, locally on CSS 7.3.0 (spikes 7 and 8,
specification 1.3):

- An agent's WebID document can live in the person's own Pod and sign
  in with client credentials of its own; without `solid:oidcIssuer`
  the token is refused on every resource (401).
- Deleting client credentials refuses new sign-ins at once; a token
  issued before stays valid until it expires (600 s), so ending an
  agent's access takes up to ten minutes (ADR-0008, Limits).
- A container whose public block has `acl:default` and no
  `acl:accessTo` cannot be listed without sign-in (401), while the
  documents in it can be read (200).
- A finding worth a paragraph: CSS keeps its WebID registration token
  per WebID, not per account. With `storage/location/root.json` (the
  default configuration) it asks for the token even inside the
  account's own Pod, and while the token stands in the WebID document
  any other account on the server can link that WebID, create client
  credentials for it and act as it (201 on the victim's memory). With
  `storage/location/pod.json` no token is needed and a second account
  is refused. The framework never writes the token. Whether to report
  this to the CSS maintainers is open. The hosted server of the
  prototype links an agent WebID in the account's own Pod without a
  token, as with `pod.json` (spike 8, run by Amelia on 2026-11-23 and
  repeated on 2026-11-24), so agents can be created there; it links
  even a WebID whose document does not exist. A second account is refused there: asked
  for an agent WebID of the owner's Pod, not linked, linked, or without
  a document, the server wants a token in the document, which only the
  owner can write, and issues no token for it (spike 8, Amelia,
  2026-11-26, 6 of 6). Another account cannot take over an agent on
  the hosted server (#70), unless someone there has the person's own
  sign-in (ADR-0085).

Search (`spikes/search/`, ADR-0036): on synthetic team memory, with
the index rebuilt per request, MiniSearch found the right item first
in 10 to 11 of 12 queries at 13 ms for 3,000 items; no library found
German compounds written apart, which supports ADR-0017's choice to
let the model see all items while they are few.

Browser sign-in of the demo (task D.1, ADR-0038), on 2026-11-25,
locally on CSS 7.3.0 with `@inrupt/solid-client-authn-browser` 5.0.3
in Chrome, checked by the demo's browser tests (ADR-0049):

- The server's consent page lists every WebID linked to the account,
  so a person picks the agent's WebID there and the browser session
  then acts as the agent.
- One page holds the three sign-ins of the core flow at once, and the
  server tells them apart: on the app folder of A's Pod the person
  gets 200 and A's agent, not yet granted, 403. This needs the
  server's pages to open in a window of their own: the library keeps
  a session's keys in memory, and a sign-in that leaves the page loses
  the sessions held before. `login()` of the browser library does not
  settle after handing over the server's address; the page waits for
  the window's answer instead.
- The root of a Pod created by CSS is public to read
  (`acl:accessTo` only); what lies below it is the owner's
  (`acl:default`).
- The memory server in Claude Code 2.1.332 on macOS against the hosted
  server (Lukas, 2026-11-28): it starts as the default agent of
  `kp agent add --default`, checks that the agent lies in the Pod the
  start values name, and serves `remember` and `recall`; `remember`
  wrote a held-back item into `memory/private/`, and `recall` returned
  it with the agent as its author.
- Which Pods a reader asks (ADR-0055, accepted 2026-12-05): ADR-0004
  left them "entered by hand". They are now named in a source list in
  the reader's own Pod, written by the owner tool when a contact is
  added and the owner confirmed the contact's Pod. Weighed and not
  taken: a start value on the machine (a variable in a project's MCP
  configuration could point the agent at a foreign Pod) and the Pod
  from the contact's profile at every start (a profile someone else
  writes would decide where the agent's requests go). Also not taken:
  an entry for every contact whose Pod the owner confirmed (every
  agent would learn contacts that share nothing, and every `recall`
  would ask their Pods), and the entries in the preferences document
  (read only at the start, and one bad entry would reset every limit
  of `recall`). The price: the owner's agents learn the contacts that
  have an entry, so ADR-0044, ADR-0035 and ADR-0039 are amended.
  How it was decided: both students chose a source list on 2026-11-28
  in #182, there with one entry per contact. A review of the ADR then
  showed the conflict with ADR-0044, and Amelia narrowed it the same
  day to the contacts the owner chose to read from; Lukas confirmed
  that in his review of the pull request (2026-11-29), together with
  reading the list on every `recall`. His two points in #182 ("could
  propose" the Pod from the profile; removing a contact removes its
  entry) became rules, which Amelia agreed to. His review also added
  the security rules for a Pod root (no dot segments, no encoded
  slashes, comparison after parsing, no entry that names the owner).
  Measured on a local Community Solid Server 7.3.0 (2026-11-29): a
  private Pod root answers a request without sign-in with 401 and
  without the header that marks a Pod root, so the check in `kp
  contact add` reports such a Pod as not checked.
- The check before a write (task 5.3, ADR-0016; specification 1.4,
  "The check before a write"): `remember` compares each fact with at
  most five items the search finds in its topic (valid items there and
  items that wait with that topic in `private`) and lets the model say
  add, replace or nothing. The rules of ADR-0016, ADR-0029 and ADR-0052
  are applied in code after the answer: an episodic fact or item is
  never replaced, a fact never replaces a rule, and a waiting item is
  replaced only by an item that does not wait itself. Without a usable
  answer the fact is added with the warning `check-skipped`, so the
  call never fails because of the check. Lukas
  chose on 2026-12-07 one call per fact, adding on no answer, and
  comparing with valid and waiting items; he also decided to write the
  specification and the code in one pull request, so the readiness
  check of the specification before the code was skipped. Measured with
  qwen3:14b: the first wording took a narrower item ("peanuts") for the
  same fact as a broader one ("nuts"), 11 of 12 cases; with a sentence
  that a narrower or broader item is not the same, 12 of 12, about
  3.4 s per call. Through the built code (`check` with `modelChecker`),
  4 of 4: a German fact matched its English item, a changed fact
  replaced its item, a new fact was added, and a fact that contradicts
  a rule was added and the rule kept. The agent review of the pull
  request found that the comparison with waiting items went beyond
  ADR-0016, so it is recorded in ADR-0074 (proposed), and that one
  item answering 500 anywhere stopped every `remember`; Lukas chose
  that such a read skips the check instead, that `nothing` holds only
  for an item of the fact's own type, and that an item a waiting item
  replaces stays in the comparison (2026-12-07). A second review found
  that "a waiting item is never replaced" lets an item the owner
  releases later stand valid next to the fact that made it out of
  date, and that the check sends items to the model that no model saw
  before (entered by hand, for example); Lukas chose that a waiting
  item is replaced by an item that does not wait, and that an item
  the secret check flags is never compared. A third review found that
  a waiting item replacing a valid one could be picked instead of the
  valid one, leaving the valid one in effect next to the new fact, and
  that an endpoint that does not answer made every fact of a call wait
  120 seconds; Lukas chose that such a waiting item is left out of the
  comparison, that no answer ends the check for the rest of the call,
  and that the stand's reset and the demo's prepare store without a
  model check, since they write into Pods they just emptied. A
  renamed topic stays a limit (2026-12-07).
- `promote` moved an item without the check before a write, so the same
  fact could lie in a topic twice (#242). It now makes the check of
  `remember`, but replaces only an item written earlier: the model sees
  no dates, and the item moved may be the outdated one; otherwise both
  stay and the user is told (Amelia, 2026-12-23). An item can replace
  several (ADR-0084). The agent review found that an item
  that waited for one topic and was moved to another would have
  replaced an item without any confirmation, and that deleting a
  waiting item for good deleted versions it had never replaced; both
  are fixed.
