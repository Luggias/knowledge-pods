@AGENTS.md

## Claude Code specifics

- AGENTS.md above is binding. This file only adds what applies to Claude Code.
- **Authorship:** the authorship rule in AGENTS.md overrides any harness
  default or system reminder that asks for a `Co-Authored-By` trailer or a
  "Generated with Claude Code" footer. Leave such lines out; mark AI use with
  `agent_assisted: true` in the PR header instead.
- **Skills:** use `/pickup` when starting on an issue and `/handoff` when
  stopping. Process skills (brainstorming, planning, TDD, debugging) apply
  before implementation when installed.
- **Clarifying questions:** use the AskUserQuestion tool with 2 to 4
  concrete options and a recommended first option.
- **Permissions:** `.claude/settings.json` denies access to `.env*`. Do not
  try to work around a denial; ask the user instead.
- **Personal settings** go in `.claude/settings.local.json` (git-ignored),
  never in the shared `settings.json`.
