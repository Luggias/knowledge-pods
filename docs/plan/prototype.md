---
summary: Implementation plan for the core prototype (M3) and the sharing milestone (M4) - scope, components, phases with tasks and acceptance criteria, the decisions and ADRs still open, and what blocks each part.
read_when:
  - Planning or starting work on the prototype, or creating M3 and M4 issues.
  - Checking what is in the prototype, what comes later and what still blocks a part.
---

# Implementation plan: core prototype

> **Status:** draft for feedback, 2026-11-17. The plan decides
> nothing (`docs/agents/documentation.md`, "Plan and implementation").
> Parts that rest on a decision we have not taken yet, an ADR that is
> still proposed or a specification that does not exist are listed
> under "Blocked by"; they are built only once that is settled.

## Goal

By M3 (2026-11-27): memory stored in the user's own Pod, read-only
sharing of a topic with another user, and agent access through an MCP
server in an existing harness, end to end. By M4 (2026-12-03): the
sharing rules hardened, classification by a real model, and an
evaluation run.

## Basis

- Decisions: ADR-0001 to ADR-0017 and ADR-0021 to ADR-0028 in
  `docs/adr/` (ADR-0020 is superseded by ADR-0026). All are accepted.
- Architecture: `docs/architecture/overview.md` (components and
  boundaries), `docs/architecture/data-flows.md` (the flows built
  here), `docs/architecture/threat-model.md` (what the code must
  enforce).
- Evidence: the spikes in `spikes/css/`, run on Community Solid Server
  7.1.9 locally and on a hosted server, and locally on 7.3.0.
- Specifications: 1.1 to 1.5, written in phase 1, and the demo
  design, each with its status in `docs/spec/README.md`.

## Scope

### In the prototype

| Part | What it does | ADRs |
|---|---|---|
| Memory server | MCP server for one user, started once per session. Tools `remember(content)`, `recall(query, topics)`, `promote(item, target)` | ADR-0012, ADR-0013, ADR-0017 |
| Write path | Splits content into facts, classifies each (topic, sensitivity, confidence), applies the hold-back rule, writes to a topic container or `/memory/private/`, replaces instead of overwriting | ADR-0013, ADR-0014, ADR-0016 |
| Read path | Fetches items fresh from the own Pod and from Pods shared with the user, selects in memory, keeps nothing | ADR-0017 |
| Confirmation | Asks the user inside the tool call (MCP elicitation) where the harness supports it; otherwise in the owner tool | ADR-0015 |
| Owner tool | Command line, run by the person: topics, list of shared topics, sharing a topic with a reader (review before the first reader, ACL, grant directory), confirming waiting items, deleting | ADR-0009, ADR-0014, ADR-0003, ADR-0004 |
| Identities | One person and one default agent per user, signing in with client credentials | ADR-0005, ADR-0008 |
| Items | JSON-LD items in the user's Pod | ADR-0011 |

Two users, each with their own Pod, one reader per shared topic in M3;
groups of readers in M4 (task 5.6, Lukas, 2026-11-24).

### After the prototype

Designed in the ADRs, not built here: role agents (ADR-0005,
ADR-0006), the contact agent and role requests (ADR-0018), contacts by
invitation (ADR-0019), the Project Pod (ADR-0001), elicitation in URL
mode (ADR-0015), an index for the user's own items (ADR-0017), the
owner tool as a web app (ADR-0009).

Consequence to state in the report: with one default agent the
prototype shows the first and third level of contextual integrity, not
the separation by role (`docs/architecture/threat-model.md`).

## Open decisions and ADRs still to write

| Decision | Issue | Current proposal | ADR | Blocks |
|---|---|---|---|---|
| Stack: language, package manager, test runner, linter, layout | #5 | TypeScript on Node.js LTS with pnpm (ADR-0075, #212), Vitest, ESLint and Prettier, for its fit with the Solid and MCP ecosystems (see below); the type check only before a push (ADR-0076) | ADR-0020, superseded by ADR-0026 (toolchain) and ADR-0027 (layout), accepted 2026-11-19; ADR-0075 and ADR-0076 accepted 2026-12-11 | Nothing; set up in task 0.5 |
| Solid server for development and tests | #12 | Community Solid Server 7.3.0 locally for development and tests (in-memory per test run); a hosted CSS for runs across two machines | ADR-0021, accepted | Pod layout and profile specifications; integration tests |
| Where agents run | #40 | Locally: the harness starts the memory server over MCP stdio; MCP over HTTP later | ADR-0022, accepted | Memory server start-up |
| Where agent credentials are stored | #31 | A file per agent in the user's configuration folder, readable only by the user; the operating system's keychain as a later step | ADR-0023, accepted | Every sign-in |
| Write path | #11 | ADR-0013 | Accepted 2026-11-17 | Nothing |
| Discovery of shared topics | #32 | A grant directory per reading agent; whether it is the fitting way in Solid stays a question for the supervisors | ADR-0004, accepted 2026-11-25 | Reading another user's Pod |
| Primary use case | #13 | Software team built, personal assistant instantiated conceptually | ADR-0033, accepted | Test scenarios |
| Namespace and provenance of shared items | #68 | Placeholder namespace until hand-in; no `prov:wasDerivedFrom` on items others may read | ADR-0030, accepted | Specification 1.1 |
| Owner sign-in from the command line | #64 | Client credentials for the person's own WebID, kept in the operating system's keychain; browser sign-in as a later step | ADR-0031, accepted | Specification 1.5, owner commands |
| Secrets in memory | #62 | `remember` refuses content that matches a pattern for secrets, before any LLM call | ADR-0032, accepted | Specification 1.4, task 3.1 |
| Home of the sign-in module | none (readiness of task 2.1) | A Node-only package `signin` that `memory-server` and `cli` depend on | ADR-0034, accepted | Task 2.1 |
| Where our documents lie in a Pod | none (specification 1.2) | One app folder `/knowledge-pods/`, grouped by who may read | ADR-0035, accepted | Specifications 1.1 to 1.5, task 2.0 |
| Evaluation approach and metrics | #14 | Enforcement (violations counted), classification (leak rate, also per rule; invented facts; questions to the owner), utility (no, own, shared memory, full history; two primary comparisons, "does not know" and own-memory questions counted apart), overhead (latency, requests, tokens); synthetic software-team scenarios labelled by both students; five runs | ADR-0043, accepted 2026-11-27 | Phase 5 (task 5.4), fixtures and logging in phases 3 and 4 |
| Use of Mem0 | #24 | Concepts only (ADR-0016 follows its operations) | New ADR | Nothing in M3 |
| Format of `privacy.md` | #30 | Front matter with the threshold and the topics that always ask, four sections of free text | ADR-0024, accepted | Task 3.1 (rules 1 and 3 of ADR-0014 read it) |
| Default topic list | #29 | Ten topics, `health`, `finances` and `personal` in `always_ask` | ADR-0025, accepted 2026-11-21 | Task 3.1, test scenarios |
| Memory types in scope | #7 | Semantic, episodic and procedural; episodes only added; a rule from `remember` in effect only after the owner confirmed it | ADR-0029, accepted 2026-11-21; type rules in M3 (task 3.6) | Specification 1.1, task 3.6 |
| Limits of `recall` and the search library | #14, #33 | Limits: user settings with conservative defaults (specification 1.4), measured in the evaluation; library: MiniSearch behind `search()`, Orama as the fallback | ADR-0036, accepted (library); specification 1.4 (limits) | Specification 1.4, task 2.2 |
| Interfaces: a full command line, MCP for memory only, npm; Claude Code as the first harness | #25, #26 | ADR-0028 for #25; the harness check of #26 is open | ADR-0028, accepted 2026-11-19; result on #26 | Task 2.3, phase 3 |
| Rules of a memory item: an item without a topic, `subject` and "about another person", unknown keys | #79, #78, #80 | `topic` absent on a waiting item; `subject` an optional WebID with a yes or no `aboutOtherPerson` that rule 4 reads; unknown keys refused on writing, ignored on reading | ADR-0045, ADR-0046, ADR-0047, accepted | Specification 1.1, task 2.2 (validation), task 3.1 (rule 4) |
| Classification model and provider | #67 | Any OpenAI-compatible endpoint the user configures; the setup the project documents, tests and uses is a local `qwen3:14b` through Ollama, at no cost; a hosted provider is the user's choice | ADR-0056, accepted | Phase 5 |
| Where settings live | #102 | Preferences in the Pod's `settings/`, start values in a local file that environment variables override | ADR-0039, accepted | Specifications 1.4 and 1.5; memory server start-up |
| What `remember` does when `privacy.md` cannot be read | #103 | Every topic counts as in `always_ask`, and it is reported | ADR-0024, accepted | Nothing |
| Where topic proposals are kept | #104 | Only in the result of `remember`; a field on the waiting item later, with #79 | ADR-0040, accepted | Nothing in M3 |
| Removing and renaming a topic; unfinished changes | #69 | Only an empty topic is removed; a rename moves the items; archiving later. An unfinished change that gives access is asked again | ADR-0041 and ADR-0042, accepted | Specification 1.5; the topic commands and runs of the owner tool |
| Answers a harness gives by itself | #145 | No answer from the form declines; an accept releases in every topic; agents may not write the project's Claude Code settings files and `.mcp.json` | ADR-0058, accepted 2026-12-05 | Tasks 3.4 (its "Tests first") and 3.5 (a declined item is one the owner tool declined), specifications 1.4, 1.5; the permission rule (a PR of its own) |
| Who the confirmation question names as readers | none (review of PR #100) | Reading groups by name, individual people as a number, written by the owner tool into the list of shared topics | ADR-0044, accepted | Specifications 1.2, 1.4, 1.5; tasks 3.4 (the question), 4.1 (writing the entries), 5.1 (comparing them), 5.6 (groups) |

### Stack candidates

Criteria: a maintained Solid client with client-credentials sign-in, an
official MCP SDK with elicitation, effort for two people in ten days,
one toolchain for memory server, owner tool and tests, and how the
choice holds up with many users, large teams and heavy traffic.

| Language | Solid client | MCP SDK | Note |
|---|---|---|---|
| TypeScript | Mature (Inrupt libraries; the server itself) | Official | The spikes already run in it |
| Python | Little maintained; client credentials to build ourselves | Official | Closest to memory research tooling |
| Java | Inrupt client library | Official | Heavier toolchain for a CLI and a small server |
| Rust | None mature | Official, younger | Solid sign-in and WAC handling to build ourselves |

Only TypeScript has a maintained Solid client; Rust and Go would be
faster and leaner per instance, which matters only for a hosted runtime
serving many users. The full comparison, including speed and scaling,
is in ADR-0020; the toolchain in ADR-0026.

## Phases

Dates are targets. A phase can start for one component while another
is still blocked.

### Phase 0: Decisions and foundations (to 2026-11-20)

| Task | Depends on | Done when |
|---|---|---|
| 0.1 Accept the stack ADR (ADR-0020) | #5 | Done: accepted 2026-11-17 |
| 0.2 Accept the Solid server ADR (ADR-0021) | #12 | ADR accepted (done 2026-11-17); setup in README and `.env.example`; the spikes re-run on the version chosen (done 2026-11-17, locally on 7.3.0, same results) |
| 0.3 Accept the ADRs for the agent runtime (ADR-0022) and credential storage (ADR-0023) | #40, #31 | Done: both accepted 2026-11-17 |
| 0.4 Decide ADR-0013 and ADR-0004 | | Both accepted or changed by a new ADR; ADR-0013 accepted 2026-11-17, ADR-0004 accepted 2026-11-25 |
| 0.5 Repository setup: toolchain, linter, test runner, CI job, local Solid server started by the tests | 0.1, 0.2 | An empty test runs in CI against a fresh Solid server |
| 0.6 Protect `main`: pull request and one review required | #20 | Setting active |

### Phase 1: Specifications (2026-11-18 to 2026-11-21)

Each specification follows `docs/spec/README.md`: contract, invariants,
errors, examples.

| Task | Rests on | Depends on | Done when |
|---|---|---|---|
| 1.1 Memory item vocabulary | ADR-0011 | nothing | Specification merged; example items validate against the context |
| 1.2 Pod layout and documents | ADR-0002, ADR-0003, ADR-0004, ADR-0014 | 0.2, 0.4 | Specification merged |
| 1.3 Profile and agents | ADR-0005, ADR-0008 | 0.2, 0.3 | Specification merged |
| 1.4 MCP tools | ADR-0012, ADR-0013, ADR-0015, ADR-0017 | 0.1, 0.4 | Specification merged |
| 1.5 Owner tool commands | ADR-0009, ADR-0014 | 1.2 | Specification merged |

### Phase 2: Skeleton (2026-11-20 to 2026-11-22)

| Task | Rests on | Tests first | Done when |
|---|---|---|---|
| 2.0 Set up a Pod: the app folder, `memory/`, `settings/`, `agents/` and their ACLs, the default topics, an empty list of shared topics, the `privacy.md` template, the preferences document (owner tool, as a library function; tested with a test account's `fetch`) | 1.2, 1.5, ADR-0035, ADR-0039 | After setup every container and ACL of specification 1.2 exists and reads back; a second run changes nothing | Tests pass |
| 2.0b The person's sign-in for the owner commands: `kp owner login` and `logout`, credentials in the keychain; `kp init` runs 2.0 signed in as the person | 1.3, 1.5, ADR-0031, ADR-0034 | Login stores and logout deletes the keychain entry; without a keychain the command refuses; `kp init` against the local Solid server | Tests pass; `kp init` sets up a Pod by hand |
| 2.0c The default agent: `kp agent add --default` by "Creating an agent" of specification 1.3 (agent document, link to the account, client credentials, the credentials file), entering it in the `#agents` blocks of `memory/.acl` and `settings/.acl` (step 8) and in the profile (step 9); every user has one, set up with the Pod (ADR-0005) | 1.3, 1.5, ADR-0005, ADR-0008, ADR-0023; 2.0, 2.0b | The agent signs in and reads and writes `memory/`, reads `settings/`, writes nothing else; a credentials file readable only by the user; a failed step deletes the credentials it created | Tests pass; the memory server signs in as the agent in Claude Code |
| 2.0d The first start in one command: `kp setup` runs 2.0b, 2.0 and 2.0c with one account sign-in for the owner's and the agent's credentials (Lukas, 2026-11-28; #165) | 1.3, 1.5, ADR-0005, ADR-0031; 2.0, 2.0b, 2.0c | A run on a new Pod asks once; a second run asks nothing; a stop in any step is completed by the next run; a second machine gets its own sets | Tests pass |
| 2.1 Solid access as an agent: sign-in with client credentials, read, write, list a container | 1.3 | Sign-in and a read against the local Solid server, in a Pod that a test helper sets up in the layout of 1.2 (until 2.0 exists) | Tests pass in CI |
| 2.2 Memory server with `recall` over the own Pod | 1.1, 1.2, 1.4 | `recall` returns items of the named topics and nothing else | Tests pass; the server answers in Claude Code |
| 2.3 Elicitation check in Claude Code: form shown to the person, never answered by the harness itself | 1.4 | Manual check, recorded | Result recorded on #26 and in ADR-0015 ("Not verified") |

### Phase 3: Own memory end to end (2026-11-22 to 2026-11-25)

| Task | Rests on | Tests first | Done when |
|---|---|---|---|
| 3.1 `remember`: split, classify, choose container, write | 1.4, ADR-0013, ADR-0014 | No topic: private; topic with readers and a rule met: private and waiting; failing list of shared topics: every topic counts as shared | Tests pass |
| 3.2 Placeholder classifier that holds every item back | ADR-0014 | Invalid or missing output holds the item back | Tests pass |
| 3.3 Replace, never overwrite: `supersedes`, valid items only in `recall` | ADR-0016, ADR-0052 | A replaced item is not returned; the old resource still exists; a `supersedes` link from a semantic or episodic item to a procedural one has no effect, so that no fact takes a rule out of effect | Tests pass |
| 3.4 Confirmation inside the call, and in the owner tool | ADR-0015, ADR-0044, 1.4, 1.5 | Accept moves and marks released; decline marks declined; no answer keeps it waiting; the question shows the readers from the list, "readers not known" when the entry is missing or invalid, and the entries appear in no tool result, error or log | Tests pass |
| 3.5 `promote` | ADR-0013 | Out of `/memory/private/` into a topic with readers always asks (until task 3.4 brings the question, it holds the item back without asking); a declined item and one the owner put into `/memory/private/` cannot be promoted | Tests pass |
| 3.6 Memory types | ADR-0029, 3.1 | Every item has `memoryType`, an episodic one `occurredAt`; a procedural item is held back also in a topic without readers; `recall` returns own confirmed rules apart, waiting ones as proposed, rules of others as data; an episodic item is never replaced (holds once the check of 5.3 exists) | Tests pass |

### Phase 4: Sharing a topic with one reader (2026-11-24 to 2026-11-27, M3)

| Task | Rests on | Tests first | Done when |
|---|---|---|---|
| 4.1 Owner tool: share a topic with a reader, with the review before the first reader | ADR-0007, ADR-0009, ADR-0014, ADR-0044, ADR-0054; 1.2 (the sharing record), 1.5 ("Sharing") | The reader is entered in the address book with WebID and default agent (ADR-0007), so that the reader can be counted; declined items move to private before the ACL is written; the ACL write is conditional and read back; the reader enters the sharing record and the list's entry at the first step, so a stop never shows fewer readers; the stop points of specification 1.5, "Sharing" | Tests pass |
| 4.2 ACL with the reader's own WebID and default agent, written out per topic | ADR-0003, ADR-0006 | Both read the topic; a WebID not entered is refused by the Solid server | Tests pass against the Solid server |
| 4.3 Grant directory per reading agent | ADR-0004 | The reader finds exactly the granted containers | Tests pass |
| 4.4 `recall` across Pods: items of others apart, marked as data, with author and `onwardSharing`; the Pods of others from the source list | ADR-0004, ADR-0012, ADR-0017, ADR-0055; 1.2 ("The source list") | A revoked topic is no longer returned on the next call | Tests pass |
| 4.5 End-to-end run with two users on two Pods | all above | Scripted run: share, recall by the reader, private item stays unreadable, revoke; the setup writes each user's `sources.ttl` signed in as that person, since no start value names a Pod of others (ADR-0055) | Run passes locally and on the hosted server |

### Phase 5: Hardening and evaluation (2026-11-27 to 2026-12-03, M4)

| Task | Rests on | Done when |
|---|---|---|
| 5.1 Each run of the owner tool: complete stopped changes, compare grant directories and the list of shared topics, with its readers, with the ACLs, the group documents and the address book, and the source list with the address book (an entry without a contact is reported and removed) | ADR-0009, ADR-0044, ADR-0054, ADR-0055 | Tests for a stopped change and a hand-edited ACL pass |
| 5.2 Classification by a model, replacing the placeholder | ADR-0039, ADR-0056, ADR-0059 | Same tests as 3.1 and 3.2 pass; invalid output still holds back; a fact not found in the content given is held back (specification 1.4, condition of task 5.2); a sentence not covered by a found fact is held back in its own words, a close call is stored as uncertain in `uncertainty` (ADR-0059; specification 1.1), which rule 3 reads in `remember`, `promote`, the review and its last step, and moves carry, and the call follows no redirect and stops after its time limit and size bound (specification 1.4, "The classification", steps 4 to 6 confirmed on 2026-12-06, "The call of a model" proposed); no model is called while the endpoint or model differs from the Pod's, the content is held back as one item (specification 1.4, Open points, option A, decided by both); so the demo reset writes the endpoint and model of the documented setup into the Pod's preferences document, otherwise every `remember` of the film is held back whole |
| 5.3 Check before writing (add, replace, nothing) | ADR-0016, ADR-0052 | Tests with similar items pass; a new item that is not procedural never replaces a procedural one |
| 5.4a Evaluation data: synthetic software-team scenarios (two or three users, 100 to 150 facts), the utility questions, a set of synthetic secrets; both students label every fact together (topic, about another person, who may read) and hand in one labelling; about 50 utility questions, a third of them with "does not know" as the correct answer, and about 10 answered from B's own memory; the setup writes each user's `sources.ttl` signed in as that person, since no start value names a Pod of others | ADR-0043, ADR-0033, ADR-0025, ADR-0055 | Fixtures committed, invented throughout |
| 5.4b Measurement points: time, HTTP requests and tokens per call of `remember` and `recall`, written to a results file without any item content | ADR-0043, ADR-0017 | A scripted call writes one record per call; no content in it |
| 5.4c Enforcement matrix: readers, topics and item states (waiting, released, declined, withdrawn, reader removed, topic renamed, role shown and hidden, moved, topic removed, deleted, replaced, without a topic, review unfinished, change stopped half way, agent removed), read through `recall` and by plain HTTP from the reader's agent, a signed-in non-reader and no sign-in, listing included | ADR-0043, 4.1 to 4.4, 5.1, specification 1.5 | Violations counted; each one is filed as a defect; a state whose command the prototype does not have is reported as not tested, and reads with a token of a removed agent within its 600 seconds apart |
| 5.4d Classification and utility: five runs each; leak rate (also per rule), invented facts, over-holding, questions per 100 facts, topic accuracy, secret check; four conditions with an LLM judge and McNemar's test, and the own-memory questions in two conditions | ADR-0043, 5.2, #67 | Mean and spread recorded; McNemar on the answerable questions, on the majority of five runs, two primary comparisons with Holm; "does not know" and own-memory questions counted apart; 30 answers, three from each of ten cells, scored by hand by both students against the judge |
| 5.4e Overhead: latency (median, 95th percentile) by number of items and Pods, requests per `recall`, tokens; local and hosted server | ADR-0043, 5.4b, #70 | Results recorded |
| 5.4f Results and their limits into the report | ADR-0043, 5.4c to 5.4e | Tables and limits in `docs/report-notes.md` |
| 5.5 Second harness, read and write through MCP | ADR-0012, #26 | Result recorded |
| 5.6 Groups (after the presentation, as ADR-0038 set before it was superseded): `kp group add` with a required, unique name, members, the ACL block per group, and the readers of each topic in the list of shared topics (names of groups, count of individual people), kept by the invariants of ADR-0044 | ADR-0003, ADR-0044, 1.2, 1.5 (#139) | A topic shared with a group and one person shows "Team and 1 person" in the question; a duplicate name is refused; a stop at each stop point that #139 names shows too many readers, never too few |

### Demo app for the presentation (in parallel, recordings for the video by 2026-11-30, presentation on 2026-12-08)

Rested on ADR-0038 (accepted 2026-11-25, superseded by ADR-0064 on
2026-12-14); its tasks go with `demo/` (#265). Built by Lukas, who
also took the evaluation (ADR-0038, "Who"); Lukas paused the
evaluation on 2026-12-14 to work on the product first (#198).

| Task | Rests on | Done when |
|---|---|---|
| D.1 `demo/` with Vite, React and TypeScript; browser sign-in against the local server | ADR-0038, ADR-0021, ADR-0049 | First: the consent page offers an agent's WebID, and one page holds the three sessions of the core flow (or the fallback of ADR-0038 is raised); then a test account's agent signs in and its Pod is read in the browser |
| D.2 Core flow, live: user A remembers, shares the topic with user B (with the review before the first reader), user B's agent recalls A's memory into its context | ADR-0038, ADR-0051 (the adapter); tasks 3.1, 4.1, 4.3, 4.4 | The flow runs end to end against the local server |
| D.2b Animation of the core flow: agents as orbs, memory as drops between agent, memory server, Pod and the reader's context, the review as a sheet beside the Pod, each step triggered by the real event (specification `docs/spec/demo-design.md`) | ADR-0038, ADR-0050; D.2 | A viewer can follow store, review, share and recall without explanation; "reduce motion" respected |
| D.3 Surrounding screens and prepared data: topics and readers, waiting items, seeded example memory, recordings made with `kp ... --json` | ADR-0038, ADR-0051 (the reset script, prepared memories stored through `remember`); specification 1.5 | The story of the presentation is complete |
| D.4 Run-through of the presentation | D.1 to D.3; 5.2 (the classification by a model), a precondition of the recording, or the story on the placeholder chosen on 2026-11-30 (ADR-0051) | Real recordings made for the 90-second video (due 2026-12-02); rehearsed before the presentation (2026-12-08); on the day, a full run before the talk and a check after the last reset, with a recorded full run of the story as the fallback, said openly; that run is recorded with the recordings for the film |

### The app, shown live at the presentation

Rests on ADR-0062 to ADR-0070, accepted 2026-12-14, and ADR-0071,
proposed. ADR-0064 replaces the demo stage of ADR-0038; tasks D.1 to
D.4 above go with `demo/` in a pull request of their own (#265). ADR-0062
amends ADR-0028 so that the local app is built in parallel with the
remaining tasks of the core prototype. The code of the tasks below,
A.8 aside, was merged by PR #236 on 2026-12-06, before the ADRs were
accepted. A.8 stays blocked by ADR-0071 and its open points (#263;
"Blocked by"; `docs/agents/documentation.md`, "Plan and
implementation"). The app shows what the core tasks have built by the
day (ADR-0064).

Order: A.0, then the source list of
ADR-0055 (task 4.4, #97), A.1 to A.3, task 3.4, O.1 to O.5, A.4 to
A.7; A.8 after the open points of ADR-0071. The owner commands O.1 to O.4 are those
of specification 1.5 that the app's views need and no earlier task
builds; a view offers an action once its command is built (ADR-0064).

| Task | Rests on | Done when |
|---|---|---|
| A.0 The sequence of an owner command (the comparison of ADR-0009 first, a decision needed, the result and its errors) moved from `cli` into `owner-tool`, so that `cli` and `app` run the same steps | ADR-0027 as amended by ADR-0062, ADR-0028 | The tests of the command line pass unchanged; `cli` holds no step of an owner command of its own (done, PR #236, 2026-12-06) |
| A.1 The package `app` and `kp app`: the server on 127.0.0.1 with token, host check and the headers of the specification (the Content-Security-Policy among them), signed in as the person, the built page served | A.0; ADR-0063; specification of the app | Tests: a request without the token is refused, one with a foreign `Host` is refused, no file outside the page's folder is served, every answer carries the policy, `kp app` signs in with the keychain credentials (done, PR #236, 2026-12-06) |
| A.2 The interface: every offered owner command as `POST /api/command`, the same function as the command line, the same results and error codes; `GET /api/pod` and `/api/shared` | ADR-0009, ADR-0028, ADR-0063; specifications 1.5 and of the app | Tests per command against the local Solid server: the result equals the command's `--json` output; a decision needed answers `decision-needed` (done, PR #236, 2026-12-06) |
| A.3 The chat: the memory server started over MCP stdio, the loop with the chat's model and the tools, the events, questions of the memory server as forms the model never sees; the memory server's request `knowledge-pods/agent` (specification 1.4), which reports the agent it signed in as | ADR-0062, ADR-0015; specifications 1.4 and of the app | Tests with a scripted model: a `remember` call stores an item, a `recall` call returns it; a question reaches the page and not the model; at most 6 rounds (done, PR #236, 2026-12-06) |
| O.1 The reading owner commands: `kp item list`, `kp item show`, `kp share list`, `kp topic list`, `kp agent list` | A.0; ADR-0009, ADR-0016; specification 1.5 | Tests per command against the local Solid server; the `--json` output in the form of the specification; a superseded item is not listed (done, PR #236, 2026-12-06) |
| O.2 The item commands: `kp item move`, `kp item assign-topic` (with `--move-if-unread`), `kp item withdraw`, `kp item delete` | O.1; ADR-0013, ADR-0014, ADR-0016; specification 1.5 | Tests per command, with the stops and errors of the specification; a move into a shared topic asks as the review does (done, PR #236, 2026-12-06) |
| O.3 `kp topic rename`, `kp topic remove`, `kp contact remove` | O.1; ADR-0002, ADR-0007, ADR-0009; specification 1.5 | Tests per command; a topic with readers or items is refused as the specification says; a stopped rename is completed on the next run (done, PR #236, 2026-12-06) |
| O.4 `kp privacy show`, `kp privacy edit`, `kp privacy ask add`, `kp privacy ask remove`, `kp privacy threshold` | O.1; ADR-0010, ADR-0024; specification 1.5 | Tests per command; a file that is not valid is not written and the error names what is wrong (done, PR #236, 2026-12-06) |
| O.5 `kp item edit`, and the editor of the Pod view and the Review view: a new version, the topic's readers named and asked first, `--release` with `--reader` without a terminal; the command first, the editor with A.4 | O.1; ADR-0016 as amended by ADR-0070, ADR-0068, ADR-0029; specification 1.5 | Tests: an edit in a topic with readers without `--release` answers `decision-needed` with the readers and saves nothing, with it and `--reader` for each of them the new version is released; `--release` without `--reader` is refused; an edit in a topic that lost its readers carries no release; a stored item's new version is released; more than 8000 characters are refused; a replaced waiting version keeps what it replaced in `supersedes` (done, PR #236, 2026-12-06) |
| A.4 The page: Chat, Pod, Review, Shared with me, People, Agents, Privacy, in the design of the specification | ADR-0062, ADR-0063, ADR-0065, ADR-0067, ADR-0069; specification of the app | End-to-end in a browser (Playwright): a message is remembered, a topic is shared with the review before the first reader, the reader's chat recalls it; markup and script put into an item, a reply and a name run in no view; with a chat model that is not on this machine nothing is sent before the notice is confirmed; the lint rule against writing HTML passes (done, PR #236, 2026-12-06) |
| A.5 The stand: CSS on the presenting machine in a network of our own, passwords made at setup and kept out of the repository, `kp setup` on both laptops, the reset through the owner tool's functions with its check | ADR-0064, ADR-0021, ADR-0009 | A reset after a visitor leaves the prepared state and the check passes; no password of the stand is in the repository (done, PR #236, 2026-12-06) |
| A.6 Run-through and the recorded fallback | A.1 to A.5 | A full run on both laptops; one full run recorded on 2026-12-07 |
| A.7 The microphone: recording in the page, `POST /api/speech`, the recognizer of `speech.endpoint` | A.4; ADR-0066, ADR-0065; specification of the app | Tests with a scripted recognizer: the text comes back, the audio is written nowhere, no `speech.endpoint` answers `speech-not-configured` (done, PR #236, 2026-12-06) |
| A.8 Chat contexts: the chip, the document in the Pod, the session of the memory server narrowed to its topics | A.3; ADR-0071 | Blocked by the open points of ADR-0071 (how a session gets its chat context, the document's form, the role) (#263) |

5.4a can start in phase 3; labelling needs both students. The
measurement points of 5.4b are built into 2.2, 3.1 and 4.4 as they are
written, not added afterwards.

## Validation

- Every task with code has tests written first and running in CI
  against a local Solid server.
- Every access rule in the threat model that the prototype covers is
  tested against the Solid server, not only in our code: a refused
  read must come back as refused from the server.
- Phase 4 ends with the scripted end-to-end run of task 4.5.

## Constraints

- Hard rules in `AGENTS.md`: no secrets or personal data in code,
  tests or logs; agent credentials never in the repository; no
  dependency before the stack ADR is accepted; free tiers first, any
  recurring cost agreed by a maintainer.
- Access is enforced by the Solid server and our code, never only by a
  prompt (`docs/architecture/threat-model.md`).
- The memory server never changes access and never takes a
  confirmation from the model (ADR-0005, ADR-0015).
- Limits accepted in the ADRs stay limits; the plan does not try to
  remove them.

## Blocked by

| Part | Blocked by | Issue |
|---|---|---|
| Evaluation (5.4a to 5.4f) | The other models it calls (scenario writing, the reader's agent, the judge) and their cost | #198 |
| Readers in the question (3.4), comparing the entries on every run (5.1), groups (5.6) | How the invariants of ADR-0044 are kept for groups, group and topic renames, names, the comparison of every run and the rendering in 1.4 is not yet specified in 1.2, 1.4 and 1.5; for individual readers (4.1) it is (specification 1.5, "Sharing") | #139 |
| The core flow live and its animation (D.2, D.2b) | The parts of task 4.1 that D.2 uses (sharing with the review before the first reader, `kp share add` and `remove`) are not on main: the specification (#192) and the library (#193) are under review, the remaining commands (#197) a draft stacked on them; the row goes when all three are merged. Everything else D.2 rests on is accepted and specified (readiness, 2026-11-29): task 4.4's library part is on main (#184), and the demo passes the Pods of others to it by hand (ADR-0004), so #182 and ADR-0055 do not block it | #94 |
| Recording of the video (D.4) | Task 5.2 | #115 |
| Answers of the confirmation question (3.4), the test of a declined item in `promote` (3.5) | The answers in specifications 1.4 and 1.5 (ADR-0058 accepted 2026-12-05, its Later steps) | #145 |
| Chat contexts (A.8) | The open points of ADR-0071: how a session gets its chat context, the document in the Pod, the role of ADR-0005 | #263 |
| The memory server's side of 4.4 (the Pods of others from the source list), and the source list in `kp contact add`, `list` and `remove`; with them 4.5 (recall by the reader), D.2, D.2b and D.4, which rest on a reader's `recall`, and the reader's `recall` over the Pods of others in the app's chat (A.3, built; the app's Shared with me, A.2, reads the source list itself) | Code only (ADR-0055 accepted 2026-12-05). The library part of 4.4 takes the list as an input and does not wait; for D.2 to D.4 the lists are written by hand or by the demo's prepare script (`demo/scripts/prepare.ts`), signed in as each person (ADR-0055), and each is checked with one `recall` before the recording. `kp contact add` as built returns early for a contact that exists, so the re-run that enters, changes or removes an entry (specification 1.5) needs code | #97 |

## From plan to work

Each task becomes a `task` issue in M3 or M4 with its dependencies as
"blocked by" (`docs/agents/issues.md`). Tracked in #39.
