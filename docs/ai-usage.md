---
summary: How we use AI agents in this project, the guardrails around them, and a running log of lessons learned (input for the project report).
read_when:
  - An agent made a notable mistake, or a technique worked notably well.
  - Writing the project report or a reflection on AI-assisted engineering.
  - Changing agent setup (AGENTS.md, .claude/, hooks, CI).
---

# AI usage

One of the project's learning objectives is to apply LLM-assisted software
engineering methods to design, implement, test and document a system. This
document makes our use of AI agents transparent and collects what we learn
along the way.

## How we work with agents

- **Humans own the design.** Requirements, architecture decisions (ADRs)
  and reviews are done by us. Agents propose options with trade-offs; we
  decide. LLMs help us write better, not only faster.
- **Context before code.** Agents start every task from `AGENTS.md`, the
  relevant ADRs (`scripts/docs-list`) and the GitHub issue, and ask before
  assuming.
- **Tests as the feedback loop.** Agents write the test first and iterate
  until it passes; the issue's "Done when" defines success.
- **Every change is reviewed.** All changes go through a pull request
  that a fresh agent instance reviews before it is opened, and again
  before the merge if commits came after; its author merges it if
  they are a maintainer, otherwise a maintainer does, once CI is green
  and no finding is open (only the person who merges keeps one, with a
  reason), without waiting for another maintainer's approval, since the
  maintainers agree with each other directly (`AGENTS.md` section 4).
  Agents never merge.
- **Traceable.** PRs record `agent_assisted: true|false` in their
  `kp:meta` header (`docs/agents/metadata.md`). The author who commits
  is responsible for, and has reviewed, the change.

## Guardrails

| Layer | Kind | Mechanism |
|---|---|---|
| Instructions | soft | `AGENTS.md`, `docs/agents/`, ADRs as architecture guardrails |
| Workflows | soft | Claude Code skills `/pickup`, `/issue`, `/pr`, `/handoff`; for architecture work `/architecture-review`, `/adr`, `/architecture-docs`, `/consistency-check`, `/readiness` |
| Documentation layers | soft | ADRs, architecture, specifications and plan, each resting on the one above; no decision below the ADRs; no implementation of a component before it is ready (`docs/agents/documentation.md`) |
| Permissions | hard | `.claude/settings.json` denies env files, pushes to `main`, force pushes, `--no-verify` (prefix rules: common spellings, not exhaustive) |
| Hooks | hard | Claude Code hook blocking env file access across tools (pattern-based best effort); git pre-commit hook (gitleaks, local data guard, style) |
| CI | hard | The same checks on every PR and every push to `main`, and the tests of `pnpm test`, which run only here (ADR-0076); the end-to-end tests run nowhere automatically |
| Agent reviews | soft | Before a PR, before a re-review and before the merge if commits came after the last round, a fresh agent instance that did not write the change runs the reviews AGENTS.md section 4 asks for by change type; recorded in the PR's Verification, not enforced |
| Review | human | The author merges if they are a maintainer, otherwise a maintainer does, after green CI and the agent reviews; the maintainers other than the author are requested for information (CODEOWNERS) and agree directly, not by an approval on GitHub |

Tools used: Claude Code (both students). Other harnesses read the same
`AGENTS.md`.

## Lessons learned

Newest first. One entry per notable observation: what happened, why it
matters, what we changed. Add entries in the same PR as the change they
led to.

| Date | Observation | Consequence |
|---|---|---|
| 2026-12-17 | The app takes the time line it gives the model out of what `remember` stores, as a second guard after the system text. Four review rounds each found one more form a copy could take (without brackets, without the final period, a part of the line), until the filter cut the one part worth protecting, the app's words for the time zone; the fifth showed that any clock time, with the time the Pod saves, still gives the offset. | A filter that backs a prompt rule guards the smallest part worth protecting and names in the spec and the threat model what it cannot catch, from the first round on, instead of listing more copies. |
| 2026-12-02 | Making the project film (work outside the repository), the agent rendered a rough cut that nobody had asked for; Lukas wanted to edit only in Palmier. | In film work: the agent delivers assets and an exact edit prompt per change, never a cut of its own (kept outside the repository). |
| 2026-12-02 | Image edits built on intermediate versions drifted further with every round, and "make the orbs visible" added new orbs instead of recolouring the existing ones. | In film work: one image per motif and round, always edited from the version Lukas approved, worded as a transformation that names what must not change. |
| 2026-12-02 | A clip generated between a start and an end image with different camera positions morphed and changed the background. Using the last frame of one shot as the start image of the next gave cuts without a jump. | In film work: shots are chained through their frames; end images only where the end is a flat target, such as a screen that fills the frame. |
| 2026-12-02 | Lukas asked the agent not to load videos into its context. Measuring instead of looking worked: motion per frame found the pauses to speed up, brightness profiles found the screen in a frame, frame differences proved that cuts join. | In film work: checks of picture work are numeric where possible, and Lukas reviews the look himself. |
| 2026-12-02 | Picture and sound built from one list of times (typed letters and keystrokes, calendar pages and page turns, one tempo factor for both) stayed frame-exact through every change. | In film work: timed effects are generated from a shared timing list, never placed by hand. |
| 2026-12-02 | A transition rendered in Remotion came out about 3.5 of 255 levels (8-bit) darker than the clips it joined, because the browser colour-manages Rec.709 inputs. | In film work: frame-exact joins are built with Core Image and colour management off; Remotion stays for graphics without such joins. |
| 2026-10-02 | A code review of the setup PR found the staged gitleaks scan misconfigured (without `--pre-commit` it scanned history, not the staged changes) and the permission denies bypassable through alternate flag spellings. | Guardrails are documented as layered best effort, not airtight; review fixes landed on the same PR; hook changes get tested with a dummy secret in a throwaway repo. |
| 2026-10-01 | The agent had misread a board status ("Blocked" meant waiting on third parties, not issue dependencies) and proposed deleting it; it noticed the status description just before acting and asked again. | Read the existing configuration before changing it; ask again when an earlier question was based on a wrong premise. |
| 2026-10-01 | To test the pre-commit hook, the agent temporarily staged a real file from the local, git-ignored `shared-data/` folder. It was never committed, but it was unnecessary risk. | Hook tests use dummy files in a throwaway repository. CI checks additionally that nothing under `shared-data/` is tracked. |
| 2026-10-01 | The agent harness by default appends an AI co-author trailer to commits, which conflicts with our authorship rule. | The rule is stated explicitly in `AGENTS.md` and `CLAUDE.md`; AI involvement is documented per PR instead of per commit. |
| 2026-10-01 | Asking many clarifying questions with concrete options up front (instead of letting the agent guess) produced a repository setup that needed few corrections. | "Ask, a lot" and "offer 2 to 4 variants" became the first rule in `AGENTS.md`. |
