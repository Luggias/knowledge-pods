# AGENTS.md

Operating instructions for AI coding agents (Claude Code, Codex, Cursor, any
other harness) and for humans working in this repository. This file holds
hard rules and pointers only; detailed workflows live in `docs/agents/`.

## 1. Project brief

**Pods of Knowledge: Selectively Shared LLM Memory on Solid.** Bachelor
project at the University of St.Gallen (HSG) by Lukas Kapferer and Amelia
Gasser, supervised by Andrei Ciortea and Jannis Strecker-Bischoff.

- **Problem:** LLM memory is private to one user and locked into one tool.
  Existing memory frameworks (Mem0, Cognee, agent-memory) are centralized
  and at best coarse-grained when memory is shared between people.
- **Goal:** a multi-user memory framework for LLM agents whose memory lives
  in users' Solid Pods, so each user keeps control of their data and shares
  selected memory with specific people, groups or agents.
- **Distinguishing features:** (1) decentralization and data governance via
  Solid; (2) privacy-aware, fine-grained sharing of memory, informed by
  contextual integrity (appropriateness depends on context, roles and
  recipients, not on the data alone).
- **Constraints:** harness-agnostic (no lock-in to one agent harness);
  start with sharing as read access to another user's Pod, combined
  writable Pods only later.
- **Use cases:** a software team sharing project memory, and a personal
  assistant that respects preferences of family or friends. One is built,
  the other at least instantiated conceptually, to show generality.

Status: pre-alpha, a research prototype. The product's packages under
`packages/` exist and run end to end. The stack is decided (see section 5).

## 2. How to work with us

- **Ask, a lot.** Ask whenever two readings of a request lead to different
  code, data or design. A question costs a minute; a wrong assumption costs
  the work and its review. Asking again is fine; guessing is not.
- **Offer 2 to 4 concrete variants**, not open questions. Lead with a
  recommendation and the reason, and name what each option costs. Show
  sketches, outlines or code side by side where a choice is structural.
- **Record decisions.** Architecture decisions become ADRs (`docs/adr/`);
  open decisions are GitHub issues labelled `decision`. Check both before
  asking something that may already be settled.
- **Log lessons.** When an agent makes a notable mistake or a technique
  works notably well, propose an entry for `docs/ai-usage.md`.

Coding principles (after Andrej Karpathy's notes on LLM coding pitfalls):

1. **Think before coding.** State assumptions. Surface inconsistencies and
   trade-offs. If confused, stop and name what is unclear.
2. **Simplicity first.** Minimum code that solves the request. No
   speculative features, configurability or abstractions for one use.
3. **Surgical changes.** Touch only what the task needs. Do not reformat,
   rename or "improve" adjacent code or comments. Remove only what your own
   change made unused. Every changed line traces back to the request.
4. **Goal-driven execution.** Turn the task into checkable success criteria
   (the issue's "Done when"), write the test first, loop until it passes.

## 3. Hard rules

- **`shared-data/` stays local.** It holds working material (copyrighted
  papers, personal notes) that is not part of the repository. It is
  git-ignored and never committed, staged or force-added, not even for
  tests. Do not copy its content into committed files, commits, PRs or
  issues without asking; cite the original public source instead. The
  pre-commit hook and CI reject `shared-data/` files.
- **Never touch `.env*` files** (read, write, append, `gsed -i`, anything),
  except the public template `.env.example`. If a value or change is needed,
  give the user the exact lines to paste. Enforced by `.claude/settings.json`
  and `.claude/hooks/block-env.sh`.
- **gitleaks is mandatory.** The pre-commit hook (`lefthook.yml`)
  runs it; CI runs it on every push and PR. Never use `--no-verify`. No
  secrets and no personal data in code, tests, fixtures or logs.
- **Maintainers and authors.** The *maintainers* decide, accept ADRs
  and merge; they are the people listed for `*` in `.github/CODEOWNERS`
  as it stands on `main`. A pull request that adds or removes a
  maintainer is merged by a maintainer who is not its author. The
  *author* of a change is
  the person responsible for it, who has reviewed it, also when an
  agent wrote it; an agent is never an author or a maintainer. An
  agent takes a decision, an acceptance, a kept finding or a yes to a
  recurring cost only from a maintainer, and checks that the user is one against that list.
- **Authorship.** Commits are authored by the author of the change.
  AI use is documented openly at project level
  (this file, the `agent_assisted` field in PRs, the project report), not
  per commit: no `Co-Authored-By` trailer for an agent and no "Generated
  with" footer in commits, PR titles or PR descriptions.
- **Git safety.** Never push unless asked, never to `main`. No
  `reset --hard`, `clean`, `checkout -- .`, `restore`, amend, rebase of
  shared history or force push without an explicit request. Stage and
  commit only files you edited (by path, never `git add -A`). Unknown
  changes in the tree belong to someone else: leave them, and stop and ask
  on conflict.
- **Dashes.** Never use the em dash (U+2014). The en dash (U+2013) is fine
  for ranges and occasionally in prose; do not overuse it. The hook checks.
- **Editing.** Edit files with the agent's edit tool, not `sed`. Ad-hoc bulk
  edits on macOS use `gsed`, never BSD `sed -i`. Scripts committed to the
  repo or run in CI must be portable (CI is Linux: no `gsed`).
- **No long-running server in the foreground** (it blocks the loop).
  Allowed: a server that a test or script starts and stops itself, and
  a server in the background that the agent stops before it ends its
  turn. Verify with build and test commands.
- **Costs.** Free tiers first. Ask a maintainer before introducing or raising any
  recurring cost (LLM API spend, hosting, paid Solid providers).

## 4. Workflow

- **Session start:** read `docs/README.md` (map and reading order), run
  `scripts/docs-list` and read every doc whose `read_when` matches the
  task. Then `gh issue list` for the backlog.
- **Backlog = GitHub Issues** plus the GitHub Project board. Labels, the
  decision flow and how to write an issue: `docs/agents/issues.md`.
- **Branches:** `<type>/<slug>` from an up-to-date `main` (types as in the
  commit convention). One branch per logical piece of work.
- **Pull requests:** every change goes through a PR. Its author
  (section 3) merges it if they are a maintainer, otherwise a
  maintainer does (for a change to the list of maintainers, see
  section 3), once CI is green and the agent reviews below have
  reviewed the branch as it is merged with no finding left open. A
  finding is closed when it is fixed, or when the person who merges
  decided to keep it, with the reason in the PR; an agent may propose
  a reason but never keeps a finding itself; the person who keeps one
  writes the reason into the PR before merging. The maintainers other
  than the author are requested as reviewers for information (automatically via `.github/CODEOWNERS`;
  GitHub only enforces CODEOWNERS in private repos on paid plans, so
  request the review manually if no request appears) and may comment;
  no approval is needed, because the maintainers agree with each other
  directly. Agents
  never merge; enabling auto-merge counts as merging. Merges are merge commits, no
  squash. The body starts with the hidden `kp:meta` header and a
  visible `Closes #<n>` line, so merging closes the issue: `docs/agents/metadata.md`. Hand over title and
  description as raw Markdown in a fenced block plus a link.
- **Agent reviews before review:** before a PR is opened, again
  before a review is re-requested, and before the merge if commits
  came after the last round (each time the whole branch), the
  branch is reviewed by an agent instance that did not write it: a
  fresh one (a new session, or a subagent that does not inherit the
  authoring conversation) that gets the branch name and the changed
  paths and computes the diff against `origin/main` itself. What runs
  depends on what the branch changes, judged by this section as it
  stands on `main` (`git show origin/main:AGENTS.md`), never by the
  branch's own version; a branch that changes this section always gets
  the security read. A branch that falls into several groups gets every
  review they ask for, and the fresh instance decides, when in doubt in
  favour of running it:
  - documentation, which means only `*.md` files under `docs/` except
    `docs/agents/`, the root `README.md` and `docs/architecture.html`:
    a code review; for a PR that changes specifications, also
    the check of `docs/agents/documentation.md` ("Who does what"). A
    security read as well when the change touches
    `docs/architecture/threat-model.md`, or an architecture document,
    ADR or specification that changes who can read or write what (ACLs,
    grants, credentials, sign-in). The security read needs nobody to
    answer questions: it reads the changed documents against the
    threat model and the principles in `docs/architecture/overview.md`
    and reports what someone could read or change who should not;
  - agent instructions, which hold the soft guardrails (`AGENTS.md`,
    `CLAUDE.md`, `docs/agents/`, `.claude/skills/`,
    `.github/CONTRIBUTING.md`, `.github/PULL_REQUEST_TEMPLATE.md`,
    `.github/ISSUE_TEMPLATE/`): a code review and the guardrail read, a
    security read that asks whether a guardrail is weakened or a rule
    now allows what it did not;
  - the hard guardrails (`.claude/settings.json`, `.claude/hooks/`,
    `lefthook.yml`, `.github/workflows/`, `.github/CODEOWNERS`,
    `.gitignore`): a code review, a security review and the guardrail
    read;
  - anything else (code, tests, scripts, spikes, other configuration,
    dependencies, `.env.example`): a code review and a security review
    (in Claude Code the built-in `/code-review` and `/security-review`;
    in another harness their equivalents, or where none exists a
    security-focused review of the same scope);
  - any changed `package.json`, `package-lock.json`, `pnpm-lock.yaml`
    or `pnpm-workspace.yaml`: also, by the fresh instance, `pnpm audit`
    at the root for the workspace, `npm audit` in the folder of every
    changed `package.json` or `package-lock.json` outside the pnpm
    workspace (`spikes/*`), and the health check of section 6
    for each new dependency.

  Findings are fixed, or kept by the person who merges with a
  reason; the PR's Verification
  section says what ran and which.
- **Issues:** created through the issue forms (web) or with the same
  structure (agents, `/issue`): `docs/agents/issues.md`.
- **Commits:** Conventional Commits with a body that explains why:
  `docs/agents/commit-style.md`.
- **Skills (Claude Code, `.claude/skills/`):**
  - `/pickup` to start on an issue, `/issue` to create one, `/pr` to open
    a pull request, `/handoff` to leave state for the next person or
    session.
  - `/architecture-review` to review the architecture critically, one
    finding at a time.
  - `/adr` whenever a decision is taken or an ADR is written, changed,
    superseded, deprecated or rejected.
  - `/architecture-docs` to bring `docs/architecture/` in line with the
    ADRs.
  - `/consistency-check` before a PR that touches more than one
    documentation layer, and before ADRs are accepted.
  - `/readiness` before implementing a component, and to list what
    blocks a plan.
  Other harnesses follow the same procedures by reading the `SKILL.md`
  files directly.

## 5. Architecture and decisions

- **Four documentation layers:** ADRs (`docs/adr/`, why), architecture
  (`docs/architecture/`, what), specifications (`docs/spec/`, exactly
  how), implementation plan (`docs/plan/`, in what order). A lower layer
  never decides. Rules: `docs/agents/documentation.md`.
- **Decide, Document, Validate, Proceed.** A decision is complete only
  when a maintainer decided it, it is recorded in an ADR, and every
  affected layer reflects it. Any maintainer may accept an ADR alone
  (`docs/agents/adr-workflow.md`).
- **No architectural decision by an agent.** Agents propose options with
  drawbacks; the maintainers decide. An unresolved question becomes a
  `decision` issue and an "Open point" in the document, never ADR text
  written as if decided.
- **No implementation of a component before it is ready;** a plan may
  list what is still blocked. Rule: `docs/agents/documentation.md`
  ("Plan and implementation").
- **Principles:** context boundaries and decentralization through Solid
  Pods are requirements for every component
  (`docs/architecture/overview.md#principles`). "Contextual integrity"
  means only the privacy theory; terms are in `docs/glossary.md`.
- `README.md` describes the intended outcome (README-driven design). It is
  written before the code it describes.
- Architecture decisions are ADRs in `docs/adr/` (MADR format, see
  `docs/agents/adr-workflow.md`). **Before changing an area, read the ADRs
  that cover it.** A change that violates an accepted ADR needs a new ADR
  superseding it, not a workaround.
- Stack, toolchain and directory layout are decided in ADR-0026
  (TypeScript, Vitest, ESLint, Prettier, lefthook), ADR-0027
  (workspace and its package rules) and ADR-0075 (pnpm). A new language, framework or
  dependency needs an ADR before it is introduced. Scripts under `spikes/` may
  carry dependencies of their own: they are evidence for decisions, not
  product code, and decide nothing about the stack.

## 6. Engineering defaults

- Requirements first, then the API or interface, then examples that walk
  through it, then tests, then implementation.
- Tests first for new logic; a regression test for every bug.
- Privacy and access rules are enforced in code (Solid access control, the
  memory API), never only through prompt instructions. Prompts are a soft
  guardrail on top.
- New dependency: check health first (recent release, commit activity,
  adoption, licence), use the latest stable version, record it in an ADR.
  Never downgrade to make a build pass; fix the cause.
- Refactors delete the old path instead of keeping compatibility shims.
- Prefer small CLIs over MCP servers for development tooling (context
  cost). MCP as a product interface is a separate, ADR-level decision.

## 7. Definition of Done

1. The issue's "Done when" is met and verified; the evidence is in the PR.
2. Tests for new logic exist and pass; lint and type checks are clean.
3. No secrets, no `shared-data/` content, no em dashes (hook passes).
4. ADRs written or updated for every architecture decision taken.
5. Every doc the change made wrong (README, `docs/`, `.env.example`,
   `.github/*`) is corrected in the same PR.
6. Architecture documentation and specifications still match the ADRs
   the change touches.

## 8. Where things live

| Path | Content |
|---|---|
| `README.md` | Intended outcome, status, setup |
| `docs/README.md` | Map of the documentation, reading order |
| `docs/adr/` | Architecture decision records |
| `docs/architecture/` | Architecture: overview, data flows, threat model |
| `docs/spec/` | Technical specifications |
| `docs/plan/` | Implementation plan |
| `docs/glossary.md` | Terms used across the repository |
| `docs/agents/` | Documentation layers, ADR workflow, commit style, issue rules, PR/issue metadata |
| `docs/report-notes.md` | Points the project report must cover |
| `docs/ai-usage.md` | How we use AI agents, lessons learned |
| `scripts/docs-list` | Prints the doc index from front matter |
| `.claude/` | Shared Claude Code settings, hooks, skills |
| `packages/` | The product's packages of the pnpm workspace; `pnpm-workspace.yaml` lists every member, `stand/` and `test/` included (ADR-0027, ADR-0075) |
| `test/` | Tests against a Solid server, and the setup that starts it per test run (ADR-0021) |
| `lefthook.yml` | Git hooks, installed by `pnpm install` |
| `.github/` | PR template, issue forms, CODEOWNERS, CI |
| `shared-data/` | Local working material, not part of the repository |
