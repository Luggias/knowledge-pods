---
name: handoff
description: Leave a clean handoff for the other student or the next session in knowledge-pods - summarize state, decisions, open points and next steps, and post them on the GitHub issue. Use when the user says "handoff", "wrap up", "I'm stopping" or switches tasks.
---

# Handoff

Goal: someone with no access to this conversation can continue the work.

1. **Collect state.** Branch, `git status`, commits on the branch not on
   `main` (`git log main..HEAD --oneline`), pushed or not, PR link if any,
   test and hook results from the last run.
2. **Draft the handoff** in this shape:

   ```
   ## Handoff YYYY-MM-DD
   **State:** done / in progress / blocked (one line)
   **Branch / PR:** ...
   **Done:** bullet list
   **Decisions taken:** bullets, with ADR or reason
   **Open questions:** bullets, who decides
   **Next steps:** ordered list, first one concrete enough to start
   **Verification:** what was run and the result; what was not run
   ```

3. **Check content.** No content from `shared-data/`, no secrets, no em
   dashes.
4. **Show it to the user** and ask where it goes: comment on the issue
   (`gh issue comment <n> --body-file -`), PR description, or only in chat.
   Post only after confirmation.
5. Do not commit, push or close anything as part of a handoff unless asked.
