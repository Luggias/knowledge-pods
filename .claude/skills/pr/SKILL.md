---
name: pr
description: Prepare and open a pull request in knowledge-pods - agent reviews by a fresh instance first, conventional title, kp:meta header, visible Closes line, evidence-based verification, review requested from the other maintainers. Use when the user asks to open a PR, finish a branch, hand work in for review, or re-request a review after new commits.
---

# Pull request

Schema: `docs/agents/metadata.md`. Style: `docs/agents/commit-style.md`.

1. **Check state.** Branch is not `main`; `git status` clean; commits on the
   branch (`git log main..HEAD`) follow the commit style. Run the checks
   that exist (tests, lint, `scripts/docs-list`, the pre-commit hook) and
   note the results.
2. **Agent reviews** (AGENTS.md section 4). Start a new subagent that
   does not inherit this conversation (never a fork), or ask the user
   to open a new session, in a checkout of the branch. Give it the
   branch name and the changed paths
   (`git diff --name-only origin/main...HEAD`), and ask it to decide
   from section 4 as it stands on `main`
   (`git show origin/main:AGENTS.md`) which reviews apply and to run
   them: `/code-review high` with the branch name as target, and
   `/security-review`, the security reads and `pnpm audit` (`npm audit`
   in the folder of a changed package outside the workspace, such as
   `demo/` or `spikes/*`) where
   section 4 asks for them. If the branch changes specifications
   (`docs/spec/*.md`), the instance also checks that it decides nothing
   beyond its ADRs (`docs/agents/documentation.md`, "Who does what").
   Do not tell it which ones to skip. Fix the findings that should be
   fixed and let a new instance review the whole branch again, until a
   round finds nothing that should change, at most three rounds. A
   finding that is not fixed stays open until the person who merges decides
   to keep it and writes the reason into the PR: propose a reason,
   never keep one yourself, and take a kept finding only from the
   maintainer who merges (for a PR that adds or removes a maintainer,
   one who is not its author), checked as in the skill `adr` (step 2). Note in Verification what ran, how
   many rounds, what was fixed and what stays. Do this step again
   before re-requesting a review on an open PR, and before the merge if
   commits came after the last round.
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
   `gh pr create --title "..." --body-file - --reviewer <other maintainers>`
   (after `git fetch origin main`, the maintainers listed for `*` in
   `git show origin/main:.github/CODEOWNERS`, without the `@`, other
   than the author; all of them when the author is not a maintainer).
   CODEOWNERS requests the review as well; `--reviewer` is the fallback.
   The review is requested in every case, for information: the author
   merges if they are a maintainer, otherwise a maintainer does,
   without waiting for an approval once CI is green and no finding of
   the agent reviews is open (AGENTS.md section 4); a PR that adds or
   removes a maintainer is merged by a maintainer who is not its author
   (section 3). Say so in the hand-over. The agent never merges; enabling auto-merge
   counts as merging.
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
