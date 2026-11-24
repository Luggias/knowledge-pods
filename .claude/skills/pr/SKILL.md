---
name: pr
description: Prepare and open a pull request in knowledge-pods - agent reviews by a fresh instance first, conventional title, kp:meta header, visible Closes line, evidence-based verification, review requested from the other student. Use when the user asks to open a PR, finish a branch, hand work in for review, or re-request a review after new commits.
---

# Pull request

Schema: `docs/agents/metadata.md`. Style: `docs/agents/commit-style.md`.

1. **Check state.** Branch is not `main`; `git status` clean; commits on the
   branch (`git log main..HEAD`) follow the commit style. Run the checks
   that exist (tests, lint, `scripts/docs-list`, the pre-commit hook) and
   note the results.
2. **Agent reviews** (AGENTS.md section 4). Decide from the changed
   paths (`git diff --name-only main...HEAD`) which reviews the rule
   asks for: documentation only, or anything else. Start a new subagent
   that does not inherit this conversation (never a fork), or ask the
   user to open a new session, in a checkout of the branch. Give it the
   branch name, the diff and AGENTS.md, and let it run:
   - `/code-review` with the branch name as target, always;
   - `/security-review` for anything that is not documentation only;
   - for documentation that the rule names, the security read: the
     changed documents against `docs/architecture/threat-model.md` and
     the principles in `docs/architecture/overview.md`, reporting what
     someone could read or change who should not.

   If a `package.json` or `package-lock.json` changed, run `npm audit`
   in its folder and the health check of AGENTS.md section 6 for each
   new dependency. Fix the findings that should be fixed and let a new
   instance review the whole branch again, until a round finds nothing
   that should change, at most three rounds; findings that stay get a
   reason. Note in Verification what ran, how many rounds, what was
   fixed and what stays. Before re-requesting a review on an open PR,
   do this step again.
3. **Find the issue.** From the branch, commits or user; confirm the number.
   No issue: ask for the reason.
4. **Draft** title and body from `.github/PULL_REQUEST_TEMPLATE.md`:
   - `kp:meta`: `type` from the title, `area` and `risk` from the issue and
     diff, `adrs` from `docs/adr/` changes, `cost`, `agent_assisted: true`
     when an agent wrote a substantial part
   - visible `Closes #<n>` line outside the comment
   - Verification lists commands actually run and their results, and what
     was not run
   - no agent attribution, no em dashes, nothing from `shared-data/`
5. **Show** the title and body as raw Markdown in a fenced block and wait
   for approval.
6. **Push and open** only after approval:
   `git push -u origin <branch>`, then
   `gh pr create --title "..." --body-file - --reviewer <other student>`
   (`Ameowsle` when Lukas is the author, `Luggias` when Amelia is).
   CODEOWNERS requests the review as well; `--reviewer` is the fallback.
7. **Update the board** (`docs/agents/issues.md`, "Project board"): set
   every issue the PR closes or refers to to "In review", and add any
   that is not on the board yet:
   - project and field:
     `gh project view 3 --owner Luggias --format json --jq .id`,
     `gh project field-list 3 --owner Luggias --format json`
     (field "Status", option "In review")
   - item of the issue:
     `gh project item-list 3 --owner Luggias --limit 200 --format json`
   - set it:
     `gh project item-edit --id <item> --project-id <project>
     --field-id <field> --single-select-option-id <option>`
   Report which issues were moved.
8. **Hand over** the PR link. Never merge.
