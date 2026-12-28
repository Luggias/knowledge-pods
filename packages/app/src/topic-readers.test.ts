import { expect, it } from "vitest";
import { readersOf } from "./topic-readers.ts";

const topic = (
  people: string[],
  groups: string[],
  individual: number | null,
) => ({
  identifier: "food",
  label: "Food",
  readers: { people, groups, individual },
});
const names: Record<string, string> = { "w:lea": "Lea", "w:bob": "Bob" };
const nameOf = (webId: string) => names[webId] ?? null;
const shared = (...people: string[]) => ({
  readers: people.map((person) => ({
    handle: person === "w:carol" ? "carol" : null,
    person,
  })),
  groupReaders: [] as { group: string }[],
  review: false,
});
const read = (...args: Parameters<typeof readersOf>) =>
  readersOf(...args).map((r) => r.name);

it("names nobody for a topic that is not shared", () => {
  expect(read(topic([], [], null), undefined, nameOf)).toEqual([]);
});

it("names the people, by handle or WebID where there is no name, and the groups", () => {
  expect(
    readersOf(
      topic(["w:lea", "w:x"], ["Crew"], 2),
      shared("w:lea", "w:x"),
      nameOf,
    ),
  ).toEqual([
    { name: "Lea", person: "w:lea" },
    { name: "w:x", person: "w:x" },
    { name: "Crew (group)" },
  ]);
  expect(read(topic([], ["Crew"], 0), shared(), nameOf)).toEqual([
    "Crew (group)",
  ]);
});

it("names a reader whose grant is not finished, also where the count leaves out one who reads through a group as well", () => {
  // Lea reads through her own grant and through Crew, so the count is of
  // Bob and Carol only; Carol's removal has not reached the ACL.
  expect(
    read(
      topic(["w:lea", "w:bob"], ["Crew"], 2),
      shared("w:lea", "w:bob", "w:carol"),
      nameOf,
    ),
  ).toEqual(["Lea", "Bob", "carol", "Crew (group)"]);
});

it("says others where the readers are not known, or more are counted than named", () => {
  // A group that is not valid still reads, and the entry names nobody.
  expect(read(topic([], [], null), shared(), nameOf)).toEqual(["others"]);
  expect(read(topic(["w:lea"], [], null), shared("w:lea"), nameOf)).toEqual([
    "Lea",
    "others",
  ]);
  expect(read(topic(["w:lea"], [], 2), shared("w:lea"), nameOf)).toEqual([
    "Lea",
    "others",
  ]);
});

it("names a group of the record where the list says readers not known", () => {
  expect(
    read(
      topic([], [], null),
      { ...shared(), groupReaders: [{ group: "crew" }] },
      nameOf,
    ),
  ).toEqual(["crew (group)", "others"]);
});

it("names nobody while the review before the first reader is open", () => {
  expect(
    read(topic([], ["Crew"], 1), { ...shared("w:lea"), review: true }, nameOf),
  ).toEqual([]);
});
