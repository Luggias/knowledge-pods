import { describe, expect, it } from "vitest";
import { topicChoices, type TopicReaders } from "./topic-choices.ts";

const topic = (
  identifier: string,
  people: string[] = [],
  groups: string[] = [],
  individual: number | null = null,
): TopicReaders => ({
  identifier,
  label: identifier.toUpperCase(),
  readers: { people, groups, individual },
});
const names: Record<string, string> = { "w:lea": "Lea", "w:jan": "Jan" };
const nameOf = (webId: string) => names[webId] ?? null;

describe("topicChoices", () => {
  it("puts the topics only the person reads first, then the shared ones", () => {
    const choices = topicChoices(
      [topic("food", ["w:lea"]), topic("work"), topic("team", [], ["g"])],
      nameOf,
    );
    expect(choices.map((c) => [c.value, c.group, c.shared])).toEqual([
      ["work", "Only you", false],
      ["food", "Shared", true],
      ["team", "Shared", true],
    ]);
    expect(choices[0]?.hint).toBeUndefined();
  });

  it("names up to two readers, counts the rest and the groups", () => {
    const [one] = topicChoices(
      [topic("food", ["w:lea", "w:jan", "w:x", "w:y"], ["a", "b"])],
      nameOf,
    );
    expect(one?.hint).toBe("Lea, Jan +2 · 2 groups");
  });

  it("shows a WebID without a name and a group alone", () => {
    expect(topicChoices([topic("a", ["w:x"])], nameOf)[0]?.hint).toBe("w:x");
    expect(topicChoices([topic("b", [], ["g"])], nameOf)[0]?.hint).toBe(
      "1 group",
    );
  });

  it("counts a reader whose grant is not finished as shared", () => {
    // `individual` counts the readers on the list of shared topics, a
    // grant still being added among them; `people` only finished ones.
    const [pending] = topicChoices([topic("food", [], [], 1)], nameOf);
    expect(pending?.shared).toBe(true);
    expect(pending?.hint).toBe("1 person");
    const [more] = topicChoices([topic("food", ["w:lea"], [], 3)], nameOf);
    expect(more?.hint).toBe("Lea +2");
  });

  it("counts a topic on the shared list with readers not known as shared", () => {
    // A reader added by hand to the ACL: on the list without a count.
    const listed = (id: string) => id === "food";
    const [first, second] = topicChoices(
      [topic("food"), topic("work")],
      nameOf,
      listed,
    );
    expect([first?.value, first?.shared, first?.hint]).toEqual([
      "work",
      false,
      undefined,
    ]);
    expect([second?.value, second?.shared, second?.hint]).toEqual([
      "food",
      true,
      "Readers not known",
    ]);
  });

  it("names readers not known beside the known ones, so the hint never understates who reads", () => {
    const [choice] = topicChoices(
      [topic("food", ["w:lea"], [], null)],
      nameOf,
      (id) => id === "food",
    );
    expect([choice?.shared, choice?.hint]).toEqual([
      true,
      "Lea · Readers not known",
    ]);
  });
});
