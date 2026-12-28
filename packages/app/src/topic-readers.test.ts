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
const nameOf = (webId: string) => (webId === "w:lea" ? "Lea" : null);
const shared = { review: false };

it("names nobody for a topic that is not shared", () => {
  expect(readersOf(topic([], [], null), undefined, nameOf)).toEqual([]);
});

it("names the people, by WebID where there is no name, and the groups", () => {
  expect(
    readersOf(topic(["w:lea", "w:x"], ["Crew"], 2), shared, nameOf),
  ).toEqual(["Lea", "w:x", "Crew (group)"]);
  expect(readersOf(topic([], ["Crew"], 0), shared, nameOf)).toEqual([
    "Crew (group)",
  ]);
});

it("counts readers whose grant is not finished", () => {
  expect(readersOf(topic([], [], 1), shared, nameOf)).toEqual(["1 person"]);
  expect(readersOf(topic(["w:lea"], [], 3), shared, nameOf)).toEqual([
    "Lea",
    "2 more people",
  ]);
});

it("says others where the readers are not known, beside the known ones", () => {
  // A group that is not valid still reads, and the entry names nobody.
  expect(readersOf(topic([], [], null), shared, nameOf)).toEqual(["others"]);
  expect(readersOf(topic(["w:lea"], [], null), shared, nameOf)).toEqual([
    "Lea",
    "others",
  ]);
});

it("names nobody while the review before the first reader is open", () => {
  expect(readersOf(topic([], ["Crew"], 1), { review: true }, nameOf)).toEqual(
    [],
  );
});
