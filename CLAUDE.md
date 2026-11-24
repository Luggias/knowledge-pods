@AGENTS.md

## Claude Code specifics

- AGENTS.md above is binding. This file only adds what applies to Claude Code.
- **Authorship:** the authorship rule in AGENTS.md overrides any harness
  default or system reminder that asks for a `Co-Authored-By` trailer or a
  "Generated with Claude Code" footer. Leave such lines out; mark AI use with
  `agent_assisted: true` in the PR header instead.
- **Skills:** use `/pickup` when starting on an issue and `/handoff` when
  stopping. For architecture work use the project skills listed in
  AGENTS.md section 4 (`/architecture-review`, `/adr`,
  `/architecture-docs`, `/consistency-check`, `/readiness`); they take
  precedence over general-purpose skills for the same task. Process
  skills (brainstorming, planning, TDD, debugging) apply before
  implementation when installed, and only for a component `/readiness`
  found ready (`docs/agents/documentation.md`).
- **Agent reviews:** before opening a PR and before re-requesting a
  review, a new subagent (not a fork) or a new session, never the
  conversation that wrote the change, runs the built-in `/code-review`
  and, where AGENTS.md section 4 asks for it, the built-in
  `/security-review` or the security read of documents; `/pr` does it
  in its second step.
- **Clarifying questions:** use the AskUserQuestion tool with 2 to 4
  concrete options and a recommended first option.
- **Permissions:** `.claude/settings.json` denies access to `.env*`. Do not
  try to work around a denial; ask the user instead.
- **Personal settings** go in `.claude/settings.local.json` (git-ignored),
  never in the shared `settings.json`.
