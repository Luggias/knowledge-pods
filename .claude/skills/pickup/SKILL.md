---
name: pickup
description: Start work on a GitHub issue in knowledge-pods - load the issue, relevant docs and ADRs, check git state, and propose a plan with variants before any code. Use when the user says "pick up #N", "start on issue N" or asks what to work on next.
---

# Pickup

Goal: understand the task fully and agree on a plan before changing anything.

1. **Identify the issue.** If no number was given, run
   `gh issue list --label p0` (then `p1`) and propose the top unblocked
   issue; ask the user to confirm.
2. **Read it.** `gh issue view <n> --comments`. Note its labels, "Done when",
   and any "blocked by" issues. If it is blocked by an open issue, stop and
   say so.
3. **Load context.** Run `scripts/docs-list`; read every doc and ADR whose
   `read_when` matches. Read the code paths the issue names.
4. **Check git state.** `git status`, current branch, `git fetch` and whether
   `main` is behind. Unknown changes belong to someone else: do not touch
   them; mention them.
5. **Ask.** List assumptions and open questions. Ask them (2 to 4 options
   each, recommendation first) before planning further.
6. **Propose a plan.** Branch name `<type>/<slug>`, steps, files touched,
   tests to write first, how "Done when" will be verified. For a `decision`
   issue the plan is: options with costs, recommendation, ADR draft (skill
   `adr`). For an implementation issue, run the skill `readiness` first;
   if the component is not ready, stop and say what blocks it.
7. **Wait for approval.** No branch, no edits until the user agrees.
