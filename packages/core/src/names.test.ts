// Group names (specification 1.2, "Names"; ADR-0044) and how the
// readers of a topic read in the confirmation question (specification
// 1.4, "Readers in the question").
import { expect, test } from "vitest";
import {
  caselessName,
  groupName,
  readersLine,
  sameGroupName,
} from "./names.js";

test("a name is stored with white space collapsed, in NFC, case as typed", () => {
  expect(groupName("  Team \t\n Design  ")).toEqual({
    status: "ok",
    name: "Team Design",
  });
  // A decomposed é is stored precomposed.
  expect(groupName("Cafe\u0301")).toEqual({ status: "ok", name: "Caf\u00e9" });
  // U+0085 is white space; U+FEFF is not, and is a format character.
  expect(groupName("\u0085Team\u0085")).toEqual({ status: "ok", name: "Team" });
  // Line and paragraph separators are white space too.
  expect(groupName("A\u2028\u2029B")).toEqual({ status: "ok", name: "A B" });
  expect(groupName("Te\ufeffam")).toEqual({ status: "group-name-invalid" });
});

test("an empty name, a refused character and more than 100 characters are refused", () => {
  expect(groupName("")).toEqual({ status: "group-name-empty" });
  expect(groupName(" \u3000 ")).toEqual({ status: "group-name-empty" });
  for (const refused of [
    'Say "hi"',
    "Te\u0000am",
    "Te\u200bam",
    "Te\u00adam",
    "\ud800",
    "Te\ue000am",
    "Te\u0378am",
  ])
    expect(groupName(refused)).toEqual({ status: "group-name-invalid" });
  expect(groupName("a".repeat(100)).status).toBe("ok");
  // Code points, not UTF-16 units.
  expect(groupName("\u{1F600}".repeat(100)).status).toBe("ok");
  expect(groupName("a".repeat(101))).toEqual({ status: "group-name-invalid" });
});

test("two names are the same caselessly and canonically, with full case folding", () => {
  expect(sameGroupName("Team", "TEAM")).toBe(true);
  expect(sameGroupName("team", "Team")).toBe(true);
  expect(sameGroupName("Caf\u00e9", "CAFE\u0301")).toBe(true);
  // Full folding: ß, ẞ and ss are one name; so are ﬀ and ff.
  expect(sameGroupName("Stra\u00dfe", "STRASSE")).toBe(true);
  expect(sameGroupName("Stra\u1e9ee", "strasse")).toBe(true);
  expect(sameGroupName("\ufb00", "FF")).toBe(true);
  // Final sigma folds as any sigma.
  expect(
    sameGroupName("\u039f\u0394\u039f\u03a3", "\u03bf\u03b4\u03bf\u03c2"),
  ).toBe(true);
  // Cherokee folds both ways.
  expect(sameGroupName("\u13a0", "\uab70")).toBe(true);
  // The dotless i has no folding of status C or F: not the same as i.
  expect(sameGroupName("\u0131", "i")).toBe(false);
  expect(sameGroupName("Team", "Teams")).toBe(false);
});

test("the caseless form is what the names are ordered by", () => {
  expect(caselessName("Stra\u00dfe")).toBe(caselessName("strasse"));
  expect(caselessName("\u13a0")).toBe("\u13a0");
});

test("the readers of a topic read as the specification's examples", () => {
  expect(
    readersLine("project-x", { groups: ["Team", "Design"], individual: 1 }),
  ).toBe('project-x: "Design", "Team" and 1 person');
  expect(readersLine("food", { groups: ["Family"], individual: 0 })).toBe(
    'food: "Family"',
  );
  expect(readersLine("hobbies", { groups: [], individual: 2 })).toBe(
    "hobbies: 2 people",
  );
  expect(readersLine("work", { groups: ["Team"], individual: 3 })).toBe(
    'work: "Team" and 3 people',
  );
  // Ordered by the caseless form, compared by code point; the stored
  // form is shown.
  expect(
    readersLine("x", {
      groups: ["beta", "Alpha", "\u00c9cole"],
      individual: 0,
    }),
  ).toBe('x: "Alpha", "beta" and "\u00c9cole"');
});

test("an entry that names nobody, is not in its form, or is missing reads as not known", () => {
  const unknown = "food: shared, readers not known";
  expect(readersLine("food", { groups: [], individual: 0 })).toBe(unknown);
  expect(readersLine("food", { groups: [], individual: null })).toBe(unknown);
  expect(readersLine("food", "no-entry")).toBe(unknown);
  // A name not in its stored form, or two the same.
  expect(readersLine("food", { groups: ["Team "], individual: 1 })).toBe(
    unknown,
  );
  expect(readersLine("food", { groups: ["Team", "TEAM"], individual: 1 })).toBe(
    unknown,
  );
  expect(readersLine("food", { groups: ['a"b'], individual: 1 })).toBe(unknown);
  expect(readersLine("food", { groups: [], individual: -1 })).toBe(unknown);
  expect(readersLine("food", "not-listed")).toBe(
    "food: no readers on the list of shared topics",
  );
});

test("a name that reads like a count stays inside its quotation marks", () => {
  expect(
    readersLine("work", { groups: ["Team and 3 people"], individual: 0 }),
  ).toBe('work: "Team and 3 people"');
});
