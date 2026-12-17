// The row of a new topic in the Review (specification 1.6, "Review"):
// one row at a time, on one item, with the name typed so far; the topic
// the row added already when its assignment then failed; and the item
// whose new topic is being added, which may differ from the row's once
// another row was opened meanwhile. Every change goes through rowStep,
// so the parts never disagree.
import { identifierOf, nameProblem } from "./topic-name.js";

export interface Row {
  item: string;
  draft: string;
  /** The topic this row added, whose assignment failed: Enter assigns it. */
  added: string | null;
}

export interface RowState {
  row: Row | null;
  /** The item whose new topic is being added, or null. */
  busy: string | null;
}

export type RowEvent =
  /** "New topic…" chosen for an item. */
  | { kind: "open"; item: string }
  | { kind: "type"; text: string }
  /** Esc in the row. */
  | { kind: "close" }
  /** The row's field left. */
  | { kind: "blur" }
  /** Enter accepted: the item's new topic is being added. */
  | { kind: "start"; item: string }
  /** `topic add` succeeded for the item. */
  | { kind: "added"; item: string; id: string }
  /** The item was assigned a topic, from the row or the list. */
  | { kind: "assigned"; item: string }
  /** The add and its assignment are over, as they went. */
  | { kind: "done" }
  /** The item was edited and has a new identifier. */
  | { kind: "renamed"; from: string; to: string };

export type RowSubmit = { add: string; label: string } | { assign: string };

export const noRow: RowState = { row: null, busy: null };

const ownBusy = (s: RowState) => s.row !== null && s.busy === s.row.item;

/** The name can not be changed: its topic is being added, or is added. */
export function isLocked(s: RowState): boolean {
  return s.row !== null && (s.row.added !== null || ownBusy(s));
}

export function rowStep(s: RowState, e: RowEvent): RowState {
  switch (e.kind) {
    case "open":
      // Again on the same item: the row stays as it is. On another,
      // it starts empty.
      return s.row?.item === e.item
        ? s
        : { ...s, row: { item: e.item, draft: "", added: null } };
    case "type":
      return s.row === null || isLocked(s)
        ? s
        : { ...s, row: { ...s.row, draft: e.text } };
    case "close":
      return s.row === null || ownBusy(s) ? s : { ...s, row: null };
    case "blur":
      return s.row === null || ownBusy(s) || s.row.draft.trim() !== ""
        ? s
        : { ...s, row: null };
    case "start":
      return { ...s, busy: e.item };
    case "added":
      return s.row?.item === e.item
        ? { ...s, row: { ...s.row, added: e.id } }
        : s;
    case "assigned":
      return s.row?.item === e.item ? { ...s, row: null } : s;
    case "done":
      return { ...s, busy: null };
    case "renamed":
      return {
        row: s.row?.item === e.from ? { ...s.row, item: e.to } : s.row,
        busy: s.busy === e.from ? e.to : s.busy,
      };
  }
}

/** What the row's name shows as wrong, or null; the topic it added is no clash. */
export function problemOf(s: RowState, existing: string[]): string | null {
  if (s.row === null || s.row.added !== null) return null;
  return nameProblem(s.row.draft.trim(), existing);
}

/**
 * What Enter in the item's row does: add a topic and assign it, assign
 * the one added already, or nothing (another add runs, no row, an empty
 * name or one with a problem).
 */
export function submitOf(
  s: RowState,
  item: string,
  existing: string[],
): RowSubmit | null {
  if (s.busy !== null || s.row?.item !== item) return null;
  if (s.row.added !== null) return { assign: s.row.added };
  const label = s.row.draft.trim();
  if (label === "" || problemOf(s, existing) !== null) return null;
  return { add: identifierOf(label), label };
}

/** The item's topic list takes no choice while its new topic is being added. */
export function listWaits(s: RowState, item: string): boolean {
  return s.busy === item;
}

/** An item is not edited while its new topic is being added. */
export function canEdit(s: RowState, item: string): boolean {
  return s.busy !== item;
}
