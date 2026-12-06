---
summary: In the app's Pod view, the owner edits a memory's raw Markdown inline in CodeMirror 6 with its Markdown language, behind a pen that appears on hover; a toolbar and the shortcuts of GitHub's editor (bold, italic, link, code, quote, lists, task list) are commands of our own on top; Write and Preview tabs; Cmd-S saves, Escape cancels; what saving writes is the owner command's to say.
read_when:
  - Changing how a memory is edited in the app.
  - Changing the page's dependencies.
---

# 0068. A memory is edited as Markdown in CodeMirror

- Status: proposed
- Date: 2026-12-06
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #149

## Context and problem statement

A memory's content is Markdown. In the app's Pod view the owner
reads a memory rendered (ADR-0069) and should be able to change its
raw Markdown in place, behind a pen that appears on hover, with the
toolbar and the keyboard shortcuts known from GitHub. A plain text
field gives no highlighting, no line numbers, and loses the browser's
undo once the toolbar changes the text. Which editor the page uses
has to be decided.

## Decision drivers

- Easy to use: what GitHub's editor does, the same keys do here.
- Raw Markdown stays visible; the owner sees what is stored.
- Undo and redo cover every change, the toolbar's included.
- The page writes no HTML (ADR-0063).
- Few and healthy dependencies (AGENTS.md, section 6).

## Considered options

1. CodeMirror 6 with its Markdown language, a toolbar and shortcuts
   of our own on top.
2. GitHub's `markdown-toolbar-element` on a plain text field.
3. A plain text field with a toolbar and shortcuts of our own.
4. A WYSIWYG editor (TipTap or Milkdown).

## Decision outcome

Chosen: "Option 1", because it shows the raw Markdown highlighted,
with line numbers, keeps one undo history for every change and
continues lists on Enter by itself.

- The editor is CodeMirror 6: `@codemirror/state` (6.7.6),
  `@codemirror/view` (6.44.2), `@codemirror/commands` (6.11.2),
  `@codemirror/language` (6.13.1) and `@codemirror/lang-markdown`
  (6.5.3), with `@lezer/highlight` (1.2.5) for the tags of the dark
  highlighting, development dependencies of `app` at exact versions,
  as React is. Not the bundle `codemirror`, whose basic setup brings
  completion, linting and search the editor does not need.
- A pen on the rendered memory, moving on hover, and Enter on a
  selected memory open the editor in place of the rendered text.
- Write and Preview tabs; Preview renders the draft as the saved
  memory will look (ADR-0069).
- The toolbar: heading, bold, italic, quote, code, link, bulleted
  list, numbered list, task list. The shortcuts: Cmd-B, Cmd-I, Cmd-K
  (link), Cmd-E (code), Cmd-Shift-8 (bulleted list), Cmd-Shift-7
  (numbered list), Cmd-Shift-. (quote), Cmd-Shift-L (task list); Enter
  continues a list and ends it on an empty item; Tab and Shift-Tab
  indent. Each is a CodeMirror command of our own, so undo covers it.
- Cmd-S saves, Escape cancels; a draft that differs from the memory
  asks before it is dropped.
- Saving runs `kp item edit` through the app's interface: a new
  version of the item, released as ADR-0070 decides.
- CodeMirror writes the editor's DOM itself, from text, and adds its
  styles as `<style>` elements or style sheets of the document;
  ADR-0065 allows inline styles. No script rule of ADR-0063 changes.

### Consequences

- Good: the editor behaves as GitHub's for the keys a person knows,
  with highlighting and line numbers as in a code editor.
- Good: one undo history, the toolbar's changes included.
- Bad: six packages of one maintainer; the page grows.
- Bad: the toolbar and the shortcuts are code of ours to keep.

### Not verified

- How much CodeMirror adds to the built page, and that it runs under
  the app's Content-Security-Policy without an error in the console;
  checked when it is built (#149).

## Pros and cons of the options

### Option 1: CodeMirror 6

- Good: highlighting, line numbers, one undo history, list
  continuation from its Markdown language; widely used (the parts
  about 25 million downloads a week), MIT, the newest of the six
  versions used released on 2026-11-28.
- Bad: larger than a text field; its source moved from GitHub to the
  maintainer's own server, so its issues are found there.

### Option 2: GitHub's `markdown-toolbar-element`

- Good: very small, exactly the toolbar of GitHub.
- Bad: a plain text field: no highlighting, no line numbers; the
  browser's undo misses some of its changes; a web component in a
  React page.

### Option 3: A text field with our own toolbar

- Good: no dependency, no ADR beyond this one; the mockup works this
  way.
- Bad: Cmd-Z does not undo the toolbar's changes, since the browser
  records no undo step for them; list continuation, indentation and
  every edge case are ours.

### Option 4: A WYSIWYG editor

- Good: no Markdown to know.
- Bad: the raw Markdown, which is what is stored, is hidden; what is
  written may differ from what was shown; a large dependency.

## Links

- ADR-0016 (an item is never overwritten), ADR-0070 (the owner's
  edit), ADR-0063 (the page),
  ADR-0065 (inline styles), ADR-0067 (the page's controls), ADR-0069
  (rendering Markdown).
- CodeMirror: codemirror.net, MIT; source at
  code.haverbeke.berlin/codemirror.
- Issue #149.
