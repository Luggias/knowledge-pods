import { describe, expect, it } from "vitest";
import {
  canEdit,
  isLocked,
  listWaits,
  noRow,
  problemOf,
  rowStep,
  submitOf,
  type RowEvent,
  type RowState,
} from "./topic-row.ts";

const run = (...events: RowEvent[]): RowState => events.reduce(rowStep, noRow);
const open = (item: string): RowEvent => ({ kind: "open", item });
const type = (text: string): RowEvent => ({ kind: "type", text });

describe("the row of a new topic", () => {
  it("opens empty on an item and takes a name", () => {
    const s = run(open("a"), type("Work"));
    expect(s.row).toEqual({ item: "a", draft: "Work", added: null });
    expect(submitOf(s, "a", [])).toEqual({ add: "work", label: "Work" });
  });

  it("keeps the name when it is opened again on the same item", () => {
    expect(run(open("a"), type("Pla"), open("a")).row?.draft).toBe("Pla");
  });

  it("opens empty on another item, and empty and open to typing back on the first", () => {
    const s = run(
      open("a"),
      type("Work"),
      { kind: "start", item: "a" },
      { kind: "added", item: "a", id: "work" },
      { kind: "done" },
      open("b"),
      open("a"),
    );
    expect(s.row).toEqual({ item: "a", draft: "", added: null });
    expect(isLocked(s)).toBe(false);
  });

  it("assigns the topic added already after a failed assignment, instead of adding another", () => {
    const s = run(
      open("a"),
      type("Work"),
      { kind: "start", item: "a" },
      { kind: "added", item: "a", id: "work" },
      { kind: "done" },
    );
    expect(isLocked(s)).toBe(true);
    expect(run(open("a"), type("Work")).row?.added).toBeNull();
    expect(rowStep(s, type("Travel")).row?.draft).toBe("Work");
    expect(submitOf(s, "a", ["work"])).toEqual({ assign: "work" });
    expect(problemOf(s, ["work"])).toBeNull();
  });

  it("takes no new name while its topic is being added", () => {
    const s = run(open("a"), type("Work"), { kind: "start", item: "a" });
    expect(isLocked(s)).toBe(true);
    expect(rowStep(s, type("Workx")).row?.draft).toBe("Work");
  });

  it("ends on its own item's assignment, not on another item's", () => {
    const s = run(open("b"), type("Travel"));
    expect(rowStep(s, { kind: "assigned", item: "a" }).row?.draft).toBe(
      "Travel",
    );
    expect(rowStep(s, { kind: "assigned", item: "b" }).row).toBeNull();
  });

  it("lets only the item whose topic is being added wait", () => {
    const s = run(open("a"), type("Work"), { kind: "start", item: "a" });
    expect(listWaits(s, "a")).toBe(true);
    expect(listWaits(s, "b")).toBe(false);
    expect(listWaits(rowStep(s, { kind: "done" }), "a")).toBe(false);
  });

  it("closes on Esc, except while its own topic is being added", () => {
    const busy = run(open("a"), type("Work"), { kind: "start", item: "a" });
    expect(rowStep(busy, { kind: "close" }).row).not.toBeNull();
    const other = rowStep(busy, open("b"));
    expect(rowStep(other, { kind: "close" }).row).toBeNull();
    expect(rowStep(run(open("a")), { kind: "close" }).row).toBeNull();
  });

  it("closes when left empty, and stays when left with a name", () => {
    expect(rowStep(run(open("a")), { kind: "blur" }).row).toBeNull();
    expect(
      rowStep(run(open("a"), type("W")), { kind: "blur" }).row,
    ).not.toBeNull();
  });

  it("adds nothing while any topic is being added", () => {
    const s = run(
      open("a"),
      type("Work"),
      { kind: "start", item: "a" },
      open("b"),
      type("Trips"),
    );
    expect(submitOf(s, "b", [])).toBeNull();
  });

  it("adds nothing for an empty name, a name with a problem, or another item", () => {
    expect(submitOf(run(open("a"), type("  ")), "a", [])).toBeNull();
    expect(submitOf(run(open("a"), type("Work")), "a", ["work"])).toBeNull();
    expect(problemOf(run(open("a"), type("Work")), ["work"])).not.toBeNull();
    expect(submitOf(run(open("a"), type("Work")), "b", [])).toBeNull();
  });

  it("follows its item through an edit, and an item is not edited while its topic is being added", () => {
    const s = run(open("a"), type("Work"), { kind: "start", item: "a" });
    expect(canEdit(s, "a")).toBe(false);
    expect(canEdit(s, "b")).toBe(true);
    const idle = rowStep(s, { kind: "done" });
    expect(canEdit(idle, "a")).toBe(true);
    const renamed = rowStep(idle, { kind: "renamed", from: "a", to: "a2" });
    expect(renamed.row?.item).toBe("a2");
    expect(renamed.row?.draft).toBe("Work");
  });
});
