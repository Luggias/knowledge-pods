// The search interface of the memory library (specification 1.4,
// "Search interface"; ADR-0036).
import { expect, test } from "vitest";
import { search, type SearchItem } from "./search.js";

const item = (
  identifier: string,
  content: string,
  tags: string[] = [],
): SearchItem => ({ identifier, content, tags });

const items = [
  item("a", "Pull requests are merged with a merge commit, never squashed."),
  item("b", "The team meets on Tuesdays at ten.", ["meeting"]),
  item("c", "Amelia prefers tea in the café.", ["drinks"]),
  item("d", "Release notes mention every merge.", ["release"]),
];

test("returns the identifiers of matching items, best first", () => {
  expect(search(items, "merge commit", 10)[0]).toBe("a");
  expect(search(items, "merge", 10).sort()).toEqual(["a", "d"]);
});

test("returns at most limit identifiers", () => {
  expect(search(items, "merge", 1)).toHaveLength(1);
  expect(search(items, "merge", 0)).toEqual([]);
});

test("nothing matches: an empty result, also for a query of signs only", () => {
  expect(search(items, "submarine", 10)).toEqual([]);
  expect(search(items, "?!", 10)).toEqual([]);
  expect(search([], "merge", 10)).toEqual([]);
});

test("matches a prefix and a small typing error", () => {
  expect(search(items, "tues", 10)).toEqual(["b"]);
  expect(search(items, "meetnig", 10)).toEqual(["b"]);
});

test.each([
  // Prefix matching from 3 letters (ADR-0053).
  ["a term of 3 letters finds words it begins", "tes", ["test"], true],
  ["a term of 2 letters finds whole words only", "ap", ["app"], false],
  ["a term of 2 letters finds itself", "ap", ["ap"], true],
  [
    "a term of 2 letters does not find a word it begins",
    "ux",
    ["uxdesign"],
    false,
  ],
  // Fuzzy matching from 5 letters, by up to 2 letters (ADR-0053).
  [
    "a term of 4 letters with a typing error is not found",
    "nutz",
    ["nuts"],
    false,
  ],
  ["a term of 2 letters one letter off is not found", "ux", ["ui"], false],
  [
    "a term of 9 letters with 2 typing errors is found",
    "inxerfaxe",
    ["interface"],
    true,
  ],
  [
    "a term of 9 letters with 3 typing errors is not found",
    "inxerfaxx",
    ["interface"],
    false,
  ],
  [
    "a term of 5 letters with 2 typing errors is found",
    "mxrgx",
    ["merge"],
    true,
  ],
])("%s (ADR-0053)", (_, query, words, found) => {
  const one = [item("x", words.join(" "))];
  expect(search(one, query, 10)).toEqual(found ? ["x"] : []);
});

test("ignores case and diacritics, in the query and in the item", () => {
  expect(search(items, "CAFE", 10)).toEqual(["c"]);
  expect(search(items, "café", 10)).toEqual(["c"]);
  expect(search([item("e", "Das Cafe ist offen.")], "café", 10)).toEqual(["e"]);
});

test("a match in a tag counts more than one in the content", () => {
  const two = [
    item("content", "A release happened and the release went well."),
    item("tag", "Notes of the week.", ["release"]),
  ];
  expect(search(two, "release", 10)[0]).toBe("tag");
});

test("keeps nothing between calls", () => {
  expect(search(items, "merge", 10)).toHaveLength(2);
  expect(search([items[1]], "merge", 10)).toEqual([]);
});

test("of two that match equally well, the one given first comes first", () => {
  const two = [item("newer", "alpha xx"), item("older", "bravo xx")];
  expect(search(two, "bravo alpha", 10)).toEqual(["newer", "older"]);
  expect(search(two, "alpha bravo", 10)).toEqual(["newer", "older"]);
  expect(search([...two].reverse(), "alpha bravo", 10)).toEqual([
    "older",
    "newer",
  ]);
});

test("a term repeated in the query counts once", () => {
  const items = [
    { identifier: "a", content: "The deploy runs on Friday.", tags: [] },
    { identifier: "b", content: "Lunch is at noon.", tags: [] },
  ];
  expect(search(items, "deploy ".repeat(100), 10)).toEqual(
    search(items, "deploy", 10),
  );
  expect(search(items, "Deploy DEPLOY deploy", 10)).toEqual(["a"]);
});
