---
summary: Example files in the formats the ADRs define; currently an example privacy.md (ADR-0024).
read_when:
  - Writing or generating a privacy.md, or testing a parser for it.
---

# Examples

Files in this folder show a format decided in an ADR. They are
examples, not configuration, and contain no personal data.

| File | Format | Decided in |
|---|---|---|
| [privacy.md](privacy.md) | The owner's privacy policy: front matter with the confidence threshold and the topics that always ask, four sections of free text | ADR-0024 |

`scripts/docs-list` skips the example files, since their front matter
belongs to their format, not to the documentation index.
