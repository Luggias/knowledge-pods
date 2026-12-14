<!-- kp:meta
type: <type>
area: <area>
risk: <low|medium|high>
adrs: []
cost: none
agent_assisted: <true|false>
-->
Closes #

<!--
Schema and allowed values: docs/agents/metadata.md. Keep the Closes line
outside comments, or replace it with "No issue: <reason>".
Title: conventional-commit style, under about 72 characters.
-->

## Summary

<!-- What changes and why, for someone who did not follow the work. -->

## What is included

<!-- The substance; measured values, rejected alternatives, deliberate gaps. -->

## Verification

<!--
What was actually run, with results ("12 tests, lint clean, gitleaks
clean"), not "tests pass". Name what was not run and why.
-->

- Agent reviews (AGENTS.md section 4): (which ran by a fresh instance: code review, security review or security read or why none, pnpm audit at the root, npm audit in the folder of every changed package outside the pnpm workspace (demo/, spikes/*), and health check if a package.json, lockfile or pnpm-workspace.yaml changed; rounds; findings fixed; findings left with their reason)

## Open points

<!-- What a maintainer settled or the author leaves open; findings kept by the person who merges, and why; what is knowingly incomplete. -->

---

### Definition of Done ([AGENTS.md section 7](https://github.com/Luggias/knowledge-pods/blob/main/AGENTS.md#7-definition-of-done))

- [ ] "Done when" of the issue met and verified
- [ ] Tests for new logic; lint and type checks clean
- [ ] Pre-commit hook and CI pass (gitleaks, no em dash, no `shared-data/`)
- [ ] ADRs written or updated for decisions taken
- [ ] Every doc this change made wrong is corrected in this PR
- [ ] Architecture docs and specifications still match the ADRs this PR touches
