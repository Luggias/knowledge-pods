---
name: consistency-check
description: Check the documentation of knowledge-pods across all layers for contradictions, duplicated or conflicting sources of truth, outdated statements, missing references and broken links, and report every finding with file and line without fixing silently. Use before a PR that touches more than one documentation layer, before ADRs are accepted, and as part of readiness.
---

# Consistency check

Rules: `docs/agents/documentation.md`. This skill finds problems; it
fixes nothing without the user's agreement.

## 1. Scope

Default: everything under `docs/`, `README.md`, `AGENTS.md`, `CLAUDE.md`,
`.github/CONTRIBUTING.md` and `.claude/skills/`. Narrow it to the files a
PR touches, plus everything that links to them, when asked.

## 2. Mechanical checks

Run and report:

- `scripts/docs-list`: every doc has front matter.
- Every relative Markdown link points to an existing file and anchor.
- Every `ADR-NNNN` named exists; every `#N` named is an existing issue
  (`gh issue view N`).
- Every skill named in `AGENTS.md` or `CLAUDE.md` exists under
  `.claude/skills/`, except one called built-in there (such as
  `/code-review`), and every skill there is named in `AGENTS.md`.
- The pre-commit rules: no em dash, nothing from `shared-data/`.

## 3. Content checks

| Check | How |
|---|---|
| ADRs against each other | For every rule, find every place it is stated. Two statements of one rule that differ are a contradiction |
| Architecture against ADRs | Every component, interface, identity and flow in `docs/architecture/` rests on an ADR; every component in the ADRs appears there |
| Specifications against architecture | A specification uses only components and interfaces the architecture names and stays within their boundaries |
| Terms | Every term in `docs/glossary.md` is used with that meaning; no second name for the same thing |
| One home per statement | A rule, definition or list stands in one document; elsewhere only a link or a one-sentence summary with a link |
| Status | Documents resting on `proposed` ADRs say so; nothing calls a proposed decision accepted |
| Staleness | Statements that an ADR has changed since (search the ADR's commits for what it replaced) |
| Open points | Every "Open point" and "Not verified" names an issue that is open |

## 4. Report

- One line per finding: severity (contradiction, missing, stale,
  duplicate, link), file and line, what conflicts with what.
- Contradictions first.
- Propose a fix for each, and say which document should win and why.
- Do not edit until the user agreed; a fix that changes a decision goes
  through the skill `adr`.
