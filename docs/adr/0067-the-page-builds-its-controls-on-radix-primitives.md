---
summary: The app's page builds its menus, context menus, popovers, dialogs and selects on Radix primitives (the package `radix-ui`), unstyled, with the page's own CSS; the hand-written dialog and select of the page are replaced, not kept beside them; Radix writes `<style>` elements, which ADR-0065's style rule allows.
read_when:
  - Adding or changing a menu, context menu, popover, dialog or select in the app's page.
  - Changing the page's dependencies or its Content-Security-Policy.
---

# 0067. The page builds its controls on Radix primitives

- Status: proposed
- Date: 2026-12-06
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #149

## Context and problem statement

The Pod view of the app is rebuilt as a column view, as the Finder
shows folders: topics, the memories of a topic, the memory. It needs
a menu behind ⋯ with a submenu (Move to), the same menu on a right
click at the pointer, a popover with filters and dropdowns in it, the
share popover, the dialog that asks for a typed name before deleting,
and selects. The page has a dialog and a select of its own; menus,
context menus and popovers would be new. Each has to handle focus,
the keyboard, closing on Escape and outside clicks, placement at the
edge of the window and screen readers. Whether the page writes these
itself or builds on a library has to be decided.

## Decision drivers

- Easy to use, also by keyboard and with a screen reader.
- The look of the film and of the page's own CSS, not of a library.
- The page writes no HTML and runs no script but its own (ADR-0063).
- Few and healthy dependencies (AGENTS.md, section 6).

## Considered options

1. Radix primitives, unstyled, with the page's own CSS.
2. Controls of our own, as the page's dialog and select now.
3. A styled component library (for example MUI or Mantine).
4. React Aria (Adobe), unstyled.

## Decision outcome

Chosen: "Option 1", because it gives menus, context menus, popovers,
dialogs and selects with focus, keyboard and screen reader handled,
and leaves the look to the page.

- The page uses the package `radix-ui` (1.8.2): `DropdownMenu` with
  submenus, `ContextMenu`, `Popover`, `Dialog` (and `AlertDialog` for
  confirmations) and `Select`.
- The ⋯ menu and the context menu of an item or topic show the same
  entries; one list of entries serves both.
- Radix brings no styles; the page's own CSS styles every part.
- The page's own dialog and select are replaced by the Radix ones,
  not kept beside them (AGENTS.md, section 6).
- `radix-ui` is a development dependency of `app` at an exact version,
  as React is: Vite builds it into the page, and Node never loads it.
- Radix writes `<style>` elements (for example to stop scrolling
  under a dialog); ADR-0065 allows inline styles. No script rule of
  ADR-0063 changes.

### Consequences

- Good: focus, keyboard, Escape, outside clicks, placement and
  screen-reader roles come tested; the page's code shrinks to layout
  and look.
- Good: the same primitives serve the Pod view, the chat and the
  confirmations, so every menu and dialog behaves alike.
- Bad: one more dependency of the page, with its upkeep; Radix is one
  package with many parts.
- Bad: the existing dialog and select, with their tests, are rewritten.

### Not verified

- That Radix runs under the app's Content-Security-Policy without an
  error in the console; checked when the Pod view is built (#149).

## Pros and cons of the options

### Option 1: Radix primitives

- Good: unstyled, so the film's look stays; accessible by default;
  widely used (about 30 million downloads a week), MIT, version 1.8.2
  released on 2026-12-04.
- Bad: a dependency; styling every part is still our work.

### Option 2: Controls of our own

- Good: no dependency.
- Bad: focus traps, keyboard navigation in menus and submenus,
  placement at the window's edge and screen-reader roles written and
  tested by us; the column view needs four new kinds of control.

### Option 3: A styled component library

- Good: everything at once, styled.
- Bad: its own look, to be overridden everywhere to reach the film's;
  a much larger dependency.

### Option 4: React Aria

- Good: unstyled and very thorough on accessibility.
- Bad: a lower-level interface, more code per control; we know Radix
  better, and the Pod view's mockup was planned with it.

## Links

- ADR-0063 (the local app and its page), ADR-0065 (inline styles).
- `radix-ui` on npm, MIT, source in github.com/radix-ui/primitives.
- Issue #149.
