---
summary: Conventional Commits rules, commit bodies, PR title and description format.
read_when:
  - Writing a commit message or preparing a pull request.
---

# Commit style

Follow [Conventional Commits v1.0.0](https://www.conventionalcommits.org/en/v1.0.0/).

## Making commits

- Propose commits by running `git add <paths>` and `git commit` directly; the
  user accepts or rejects them via the permission prompt.
- One logical change per commit. Stage explicitly by path, never `git add -A`.
- No amend unless asked. No agent trailers (see Authorship in AGENTS.md).

## Header

```
<type>[optional scope][!]: <description>
```

- Imperative, present tense ("add", not "added"). Lowercase description, no
  trailing period, under about 72 characters.
- Scope is a noun for the affected area, e.g. `feat(sharing): ...`.
- Breaking change: `!` before the colon and/or a `BREAKING CHANGE:` footer.

Types: `feat`, `fix`, `refactor`, `perf`, `style`, `docs`, `test`, `build`,
`ci`, `chore`, `revert`.

## Body

- Required for every commit that changes behavior or structure; optional
  only for trivial ones (typos, formatting).
- Explain why and how: the problem, the chosen approach, rejected
  alternatives, anything a reviewer cannot infer from the diff.
- Bullets when touching several areas, prose when it tells one story. Wrap
  at about 72 characters.
- Footers after a blank line, e.g. `Refs: #12`, `Closes: #12`.

Example (illustrative only, not a recorded decision):

```
feat(sharing): grant read access to a memory container by WebID

Sharing is modelled as read access to a container in the owner's Pod,
not as copying memory into a shared Pod (ADR-0004). The grant is written
as an ACP policy so it can be revoked without touching the memories.

Per-memory grants were rejected: one HTTP request per resource made a
50-item retrieval take several seconds against a local server.

Refs: #8
```

## Pull requests

- Title: conventional-commit style header summarizing the branch.
- Description: fill `.github/PULL_REQUEST_TEMPLATE.md`, including the
  `kp:meta` header and the visible `Closes #<n>` line
  (`docs/agents/metadata.md`). Verification is evidence (commands run and
  their results), not a claim; name what was not run and why. It also
  says what the agent reviews before the PR found (AGENTS.md section 4).
- With Claude Code, use `/pr`.
- Hand over title and description as raw Markdown in a fenced code block,
  plus a link to the PR or to
  `https://github.com/Luggias/knowledge-pods/compare/main...<branch>?expand=1`.
