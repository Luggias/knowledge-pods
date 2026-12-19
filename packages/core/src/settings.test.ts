// The documents `remember` reads in `settings/`: the topic list and the
// list of shared topics (specification 1.2) and the front matter of
// `privacy.md` (ADR-0024).
import { describe, expect, it } from "vitest";
import {
  defaultSettings,
  parsePreferences,
  parsePrivacy,
  parseSharedTopics,
  sharedEntries,
  checkPrivacy,
  parseTopicList,
  withAlwaysAsk,
  withThreshold,
} from "./settings.js";

const settings = "https://pod.example/julia/knowledge-pods/settings/";
const prefixes = `@prefix kp: <https://knowledge-pods.example/vocab#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
`;

describe("parseTopicList", () => {
  it("reads every topic with its identifier, label and a pending rename", () => {
    const turtle = `${prefixes}
<#work> a kp:Topic ; kp:topicIdentifier "work" ; rdfs:label "Work" .
<#health> a kp:Topic ; kp:topicIdentifier "health" ; kp:renamedTo <#medical> .
<#medical> a kp:Topic ; kp:topicIdentifier "medical" ; rdfs:label "Medical" .`;

    const result = parseTopicList(turtle, `${settings}topics.ttl`);

    expect(result).toEqual({
      status: "ok",
      topics: [
        { identifier: "work", label: "Work", renamed: false },
        { identifier: "health", label: "health", renamed: true },
        { identifier: "medical", label: "Medical", renamed: false },
      ],
    });
  });

  it("leaves out an entry whose identifier breaks the rule of names", () => {
    const turtle = `${prefixes}
<#work> a kp:Topic ; kp:topicIdentifier "work" ; rdfs:label "Work" .
<#private> a kp:Topic ; kp:topicIdentifier "private" .
<#x> a kp:Topic ; kp:topicIdentifier "Not A Name" .`;

    const result = parseTopicList(turtle, `${settings}topics.ttl`);

    expect(result).toEqual({
      status: "ok",
      topics: [{ identifier: "work", label: "Work", renamed: false }],
    });
  });

  it("calls a document that is no Turtle invalid", () => {
    expect(parseTopicList("not turtle <<", `${settings}topics.ttl`)).toEqual({
      status: "invalid",
    });
  });
});

describe("parseSharedTopics", () => {
  it("reads the topics the document names", () => {
    const turtle = `${prefixes}
<> kp:sharedTopic "project-x", "food" .
<#project-x> kp:readingGroupName "Team" ; kp:individualReaders 1 .`;

    expect(parseSharedTopics(turtle, `${settings}shared-topics.ttl`)).toEqual({
      status: "ok",
      topics: ["project-x", "food"],
    });
  });

  it("reads an empty list", () => {
    expect(parseSharedTopics(prefixes, `${settings}shared-topics.ttl`)).toEqual(
      {
        status: "ok",
        topics: [],
      },
    );
  });

  it("calls a document that is no Turtle invalid", () => {
    expect(parseSharedTopics("<<", `${settings}shared-topics.ttl`)).toEqual({
      status: "invalid",
    });
  });

  // A list that can be read but not understood must not count a topic as
  // unshared: it is invalid, so every topic counts as shared (ADR-0014).
  it.each([
    ["a topic named by an IRI", "<> kp:sharedTopic <#work> ."],
    ["another subject", '<#list> kp:sharedTopic "work" .'],
    ["a name that breaks the rule", '<> kp:sharedTopic "Not A Name" .'],
    [
      "readers of a topic it does not name",
      '<#food> kp:readingGroupName "Family" .',
    ],
    [
      "a term of another namespace",
      '<> <https://knowledge-pods.example/vocab/sharedTopic> "work" .',
    ],
  ])("calls a list with %s invalid", (_, statement) => {
    expect(
      parseSharedTopics(
        `${prefixes}${statement}`,
        `${settings}shared-topics.ttl`,
      ),
    ).toEqual({ status: "invalid" });
  });
});

describe("parsePrivacy", () => {
  const topics = ["work", "health"];
  const file = (front: string) =>
    `---\n${front}\n---\n\n## My data\n\nFree text.\n`;

  it("reads the threshold and the topics that always ask", () => {
    const markdown = file("confidence_threshold: 0.7\nalways_ask:\n  - health");

    expect(parsePrivacy(markdown, topics)).toEqual({
      status: "ok",
      confidenceThreshold: 0.7,
      alwaysAsk: ["health"],
    });
  });

  it.each([
    ["no front matter", "## My data\n\nFree text.\n"],
    ["a front matter that is not closed", "---\nconfidence_threshold: 0.7\n"],
    ["a front matter that is no YAML", file("confidence_threshold: [0.7")],
    ["a missing threshold", file("always_ask: []")],
    ["a threshold of 1", file("confidence_threshold: 1\nalways_ask: []")],
    [
      "a threshold as text",
      file('confidence_threshold: "0.7"\nalways_ask: []'),
    ],
    ["a missing always_ask", file("confidence_threshold: 0.7")],
    [
      "a topic not in the list",
      file("confidence_threshold: 0.7\nalways_ask:\n  - travel"),
    ],
    [
      "a third value",
      file("confidence_threshold: 0.7\nalways_ask: []\nmood: calm"),
    ],
  ])("calls %s invalid", (_, markdown) => {
    expect(parsePrivacy(markdown, topics)).toEqual({ status: "invalid" });
  });
});

describe("parsePreferences", () => {
  const url = `${settings}preferences.ttl`;
  const doc = (body: string) => `${prefixes}${body}`;

  it("reads the settings and the classification", () => {
    const turtle = doc(`<> kp:recallReturnAllUpTo 20 ; kp:recallDefaultLimit 5 ;
  kp:recallMaxLimit 40 ; kp:recallMaxResultChars 6000 ;
  kp:classificationEndpoint <https://classifier.example/v1> ;
  kp:classificationModel "example-model-1" .`);

    expect(parsePreferences(turtle, url)).toEqual({
      status: "ok",
      settings: {
        returnAllUpTo: 20,
        defaultLimit: 5,
        maxLimit: 40,
        maxResultChars: 6000,
      },
      classification: {
        endpoint: "https://classifier.example/v1",
        model: "example-model-1",
      },
    });
  });

  it("takes the default for a setting that is missing", () => {
    expect(parsePreferences(doc("<> kp:recallMaxLimit 40 ."), url)).toEqual({
      status: "ok",
      settings: { ...defaultSettings, maxLimit: 40 },
      classification: {},
    });
  });

  it.each([
    ["no Turtle", "<<"],
    ["a value out of range", doc("<> kp:recallMaxResultChars 10 .")],
    ["a value that is no integer", doc('<> kp:recallMaxLimit "many" .')],
    ["a default limit above the largest", doc("<> kp:recallDefaultLimit 60 .")],
    ["an endpoint given as text", doc('<> kp:classificationEndpoint "x" .')],
  ])("calls a document with %s invalid", (_, turtle) => {
    expect(parsePreferences(turtle, url)).toEqual({ status: "invalid" });
  });
});

describe("withAlwaysAsk", () => {
  const file = `---
# kept
confidence_threshold: 0.7
always_ask:
  - health
---

## My data

Free text about health.
`;

  it("sets always_ask and keeps everything else as it was", () => {
    const changed = withAlwaysAsk(
      file,
      ["work", "health", "medical"],
      ["medical"],
    );
    expect(changed).toBe(`---
# kept
confidence_threshold: 0.7
always_ask:
  - medical
---

## My data

Free text about health.
`);
    expect(withAlwaysAsk(file, ["work", "health"], [])).toContain(
      "always_ask: []",
    );
  });

  it("writes nothing over a file that is not valid, before or after", () => {
    expect(withAlwaysAsk("no front matter", ["health"], [])).toBeNull();
    expect(withAlwaysAsk(file, ["work"], [])).toBeNull();
    expect(withAlwaysAsk(file, ["work", "health"], ["food"])).toBeNull();
  });
});

describe("checkPrivacy", () => {
  const topics = ["work", "health"];
  const file = (front: string) => `---\n${front}\n---\n\n## My data\n`;

  it.each([
    ["## My data\n", 1, "no front matter"],
    [
      file("confidence_threshold: 0,7\nalways_ask: []"),
      2,
      "confidence_threshold",
    ],
    [file("confidence_threshold: 1\nalways_ask: []"), 2, "between 0 and 1"],
    [file("always_ask: []"), null, "confidence_threshold is missing"],
    [file("confidence_threshold: 0.7\nalways_ask: health"), 3, "not a list"],
    [
      file("confidence_threshold: 0.7\nalways_ask:\n  - work\n  - food"),
      5,
      "food",
    ],
    [file("confidence_threshold: 0.7\nalways_ask: []\nmood: calm"), 4, "mood"],
    // An open bracket is found at the end of the front matter.
    [file("confidence_threshold: 0.7\nalways_ask: [\n"), 4, "YAML"],
  ])("names what is wrong and where: %j", (markdown, line, problem) => {
    const checked = checkPrivacy(markdown, topics);
    expect(checked).toMatchObject({ status: "invalid", line });
    expect(checked.status === "invalid" && checked.problem).toContain(problem);
  });

  it("agrees with parsePrivacy on a valid file", () => {
    expect(
      checkPrivacy(
        file("confidence_threshold: 0.7\nalways_ask: [work]"),
        topics,
      ),
    ).toEqual({ status: "ok", confidenceThreshold: 0.7, alwaysAsk: ["work"] });
  });
});

describe("withThreshold", () => {
  it("sets the threshold, everything else kept; refuses one out of range", () => {
    const file =
      "---\nconfidence_threshold: 0.7 # start\nalways_ask: []\n---\n\nText\n";
    expect(withThreshold(file, [], 0.55)).toBe(
      "---\nconfidence_threshold: 0.55 # start\nalways_ask: []\n---\n\nText\n",
    );
    expect(withThreshold(file, [], 1)).toBeNull();
  });
});

describe("sharedEntries", () => {
  const url = `${settings}shared-topics.ttl`;

  it("reads each entry: its groups and its count", () => {
    const turtle = `${prefixes}
<> kp:sharedTopic "project-x", "food", "work" .
<#project-x> kp:readingGroupName "Team", "Design" ; kp:individualReaders 1 .
<#food> kp:individualReaders 0 ; kp:readingGroupName "Family" .`;

    expect(sharedEntries(turtle, url)).toEqual(
      new Map([
        ["project-x", { groups: ["Team", "Design"], individual: 1 }],
        ["food", { groups: ["Family"], individual: 0 }],
        ["work", null],
      ]),
    );
  });

  // Invalid for its own topic only (specification 1.2): the list stays
  // valid, and the other entries are read.
  it.each([
    ["no count", '<#food> kp:readingGroupName "Family" .'],
    ["two counts", "<#food> kp:individualReaders 1, 2 ."],
    ["a count that is no integer", '<#food> kp:individualReaders "1" .'],
    ["a negative count", "<#food> kp:individualReaders -1 ."],
    [
      "a name not in its stored form",
      '<#food> kp:individualReaders 0 ; kp:readingGroupName " Family" .',
    ],
    [
      "two names that are the same",
      '<#food> kp:individualReaders 0 ; kp:readingGroupName "Family", "FAMILY" .',
    ],
    [
      "a name with a language",
      '<#food> kp:individualReaders 0 ; kp:readingGroupName "Family"@en .',
    ],
  ])("reads an entry with %s as not known, and the others", (_, entry) => {
    const turtle = `${prefixes}
<> kp:sharedTopic "food", "work" .
<#work> kp:individualReaders 2 .
${entry}`;

    expect(sharedEntries(turtle, url)).toEqual(
      new Map([
        ["food", null],
        ["work", { groups: [], individual: 2 }],
      ]),
    );
  });

  it("gives nothing for a list that is not valid", () => {
    expect(sharedEntries("<<", url)).toBeNull();
  });
});
