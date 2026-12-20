---
summary: The app's page renders Markdown, in the Pod view and in the chat's replies, with `react-markdown` and `remark-gfm` (GitHub's flavour: tables, task lists, strikethrough); it builds React elements, so HTML in the Markdown is shown as text and the page still writes no HTML; the page's own renderer is replaced, and `markdown.tsx` wraps `react-markdown`.
read_when:
  - Changing how memories or the chat's replies are shown.
  - Changing the page's dependencies.
---

# 0069. Markdown is rendered with react-markdown

- Status: accepted
- Date: 2026-12-06
- Deciders: Lukas Kapferer
- Issue: #149

## Context and problem statement

Memories and the chat's replies are Markdown. The page has a renderer
of its own, `markdown.tsx`, for the chat: paragraphs, headings, lists,
quotes, fenced code, and inline code, bold, italic and links. The
Pod view shows memories rendered and, after an edit (ADR-0068), as
GitHub would: with task lists and tables, which the renderer of our
own lacks. Whether the page extends its renderer or uses a library has
to be decided.

## Decision drivers

- A memory looks after saving as it looked in Preview, and as GitHub
  shows the same Markdown.
- The page writes no HTML (ADR-0063): HTML in a memory or reply stays
  text.
- One renderer for the Pod view and the chat.
- Few and healthy dependencies (AGENTS.md, section 6).

## Considered options

1. `react-markdown` with `remark-gfm`.
2. The page's `markdown.tsx`, extended.
3. A renderer that produces HTML (for example `marked`), sanitized.

Links in the rendered text:

- Made into links (to `http`, `https` and `mailto` addresses).
- Shown as text.

## Decision outcome

Chosen: "Option 1", because it renders the whole of GitHub's flavour
and builds React elements, so it keeps the rule that the page writes
no HTML.

- `react-markdown` (10.1.0) with `remark-gfm` (4.0.1), development
  dependencies of `app` at exact versions, as React is.
- Without `rehype-raw` and without any plugin that passes HTML
  through: HTML in the Markdown is shown as text.
- A link in rendered Markdown is made only to an `http`, `https` or
  `mailto` address; any other address, `javascript:` included, is
  shown as text. A link opens in a new tab, without the page as
  referrer and without access to it (`rel="noopener noreferrer"`),
  and shows its address on hover and its host beside its text (for
  `mailto` the address), unless the text is exactly that host or the
  whole address. A text that only contains the host still gets it: it
  could name another place first.
- An image in rendered Markdown is not loaded; its alternative text is
  shown in its place. Loading it would tell the image's host when the
  person read the memory, and the page's policy allows no image from
  another origin (ADR-0063).
- The Pod view and the chat use the same component, `markdown.tsx`,
  which wraps `react-markdown`; the page's own renderer is not kept
  beside it (AGENTS.md, section 6).
- Task lists are shown, not ticked: a box in a rendered memory does
  not change the memory.
- The test of ADR-0063 that puts markup and script into items and
  replies runs against the new renderer unchanged.

### Consequences

- Good: tables, task lists, strikethrough and the rest of GitHub's
  flavour, as the owner saw them in Preview.
- Good: less code of ours; the chat gets the same rendering.
- Bad: a link that an agent wrote into a memory, or a model into a
  reply, can be clicked, also one to a site that imitates another;
  the address on hover and the host beside the text are the only
  guard.
- Bad: two packages and the parser they bring (`micromark`), with
  their upkeep.

### Not verified

- How much the two packages add to the built page; checked when they
  are built in (#264).

## Pros and cons of the options

### Option 1: `react-markdown` with `remark-gfm`

- Good: the whole of GitHub's flavour; React elements, no HTML; widely
  used (about 60 and 80 million downloads a week), MIT.
- Bad: `remark-gfm` had its last release in February 2025; its parser
  `micromark-extension-gfm` is maintained (last change September
  2026), and `react-markdown` has commits in October 2026.

### Option 2: `markdown.tsx`, extended

- Good: no dependency; already safe by construction.
- Bad: tables, task lists, nested lists, strikethrough and every rule
  of GitHub's flavour written and tested by us; the Preview and a
  rendered memory would differ from GitHub wherever we miss a rule.

### Option 3: A renderer to HTML, sanitized

- Good: fast and complete.
- Bad: the page would write HTML, which ADR-0063 forbids; safety would
  rest on a sanitizer instead of on not writing markup.

### Links: made, or shown as text

- Made (chosen): as GitHub and the chat so far; a link can be
  followed with one click. Bad: also a misleading one, which the host
  shown beside its text only makes visible.
- Shown as text: nothing to click by mistake. Bad: every address has
  to be copied; the chat loses the links it has.

## Links

- ADR-0063 (the page writes no HTML), ADR-0068 (editing a memory),
  ADR-0062 (the chat).
- `react-markdown` and `remark-gfm` on npm, MIT, source in
  github.com/remarkjs.
- Issue #149.
