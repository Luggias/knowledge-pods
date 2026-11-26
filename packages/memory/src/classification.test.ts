// Task 3.2: the check of the classification and the placeholder
// (specification 1.4, "The classification"; ADR-0013, ADR-0014).
import { describe, expect, it } from "vitest";
import {
  classify,
  placeholderClassifier,
  type Classifier,
  type ClassifierInput,
} from "./classification.js";

const input: ClassifierInput = {
  content:
    "The release is planned for 3 March. Lena takes over the frontend from Monday.",
  topics: [
    { identifier: "work", label: "Work" },
    { identifier: "health", label: "Health" },
  ],
};

const validFact = {
  content: "The release is planned for 3 March.",
  topic: "work",
  proposedTopic: null,
  memoryType: "semantic",
  sensitivity: "low",
  confidence: 0.9,
  aboutOtherPerson: false,
  onwardSharing: "allowed",
  tags: ["release"],
};

const cautious = {
  topic: null,
  proposedTopic: null,
  memoryType: "semantic",
  sensitivity: "high",
  confidence: 0,
  aboutOtherPerson: true,
  onwardSharing: "forbidden",
  tags: [],
};

/** A classifier that always returns `output`. */
const returning =
  (output: unknown): Classifier =>
  () =>
    Promise.resolve(output);

describe("classify", () => {
  it("keeps the values of a valid fact", async () => {
    const facts = await classify(returning({ facts: [validFact] }), input);

    expect(facts).toEqual([{ ...validFact, uncertain: null }]);
  });

  it("holds back the whole content when the classifier never answers", async () => {
    let calls = 0;
    const silent: Classifier = () => {
      calls += 1;
      return Promise.resolve(undefined);
    };

    const facts = await classify(silent, input);

    expect(facts).toEqual([
      { content: input.content, ...cautious, uncertain: "no-answer" },
    ]);
    expect(calls).toBe(2);
  });

  it("asks once more when the classifier fails, and uses the second answer", async () => {
    let calls = 0;
    const flaky: Classifier = () => {
      calls += 1;
      return calls === 1
        ? Promise.reject(new Error("timeout"))
        : Promise.resolve({ facts: [validFact] });
    };

    const facts = await classify(flaky, input);

    expect(facts).toEqual([{ ...validFact, uncertain: null }]);
    expect(calls).toBe(2);
  });

  it.each([
    ["fails twice", () => Promise.reject(new Error("timeout"))],
    ["answers null twice", () => Promise.resolve(null)],
  ])(
    "holds back the whole content when the classifier %s",
    async (_, answer) => {
      let calls = 0;
      const classifier: Classifier = () => {
        calls += 1;
        return answer();
      };

      const facts = await classify(classifier, input);

      expect(facts).toEqual([
        { content: input.content, ...cautious, uncertain: "no-answer" },
      ]);
      expect(calls).toBe(2);
    },
  );

  it.each([
    ["no object", "not json"],
    [
      "more than 20 facts",
      { facts: Array.from({ length: 21 }, () => validFact) },
    ],
    ["no facts", {}],
    ["an empty split", { facts: [] }],
    [
      "a fact without content",
      { facts: [validFact, { ...validFact, content: "" }] },
    ],
    ["a fact that is no object", { facts: [validFact, 42] }],
  ])(
    "holds back the whole content when the split is unusable: %s",
    async (_, output) => {
      const facts = await classify(returning(output), input);

      expect(facts).toEqual([
        { content: input.content, ...cautious, uncertain: "split-unusable" },
      ]);
    },
  );

  it.each([
    ["a sensitivity outside the list", { sensitivity: "secret" }],
    ["a confidence above 1", { confidence: 1.5 }],
    ["a missing aboutOtherPerson", { aboutOtherPerson: undefined }],
    ["a tag twice", { tags: ["release", "release"] }],
    [
      "more than 10 tags",
      { tags: Array.from({ length: 11 }, (_, i) => `tag${String(i)}`) },
    ],
    ["a tag longer than 40 characters", { tags: ["t".repeat(41)] }],
    [
      "a proposed topic besides invalid values",
      { proposedTopic: "travel", topic: null, sensitivity: "secret" },
    ],
    ["occurredAt on a semantic fact", { occurredAt: "2026-11-26T10:00:00Z" }],
  ])("holds back a fact with %s, keeping its content", async (_, change) => {
    const broken = { ...validFact, ...change };
    const other = {
      ...validFact,
      content: "Lena takes over the frontend from Monday.",
    };

    const facts = await classify(returning({ facts: [broken, other] }), input);

    expect(facts).toEqual([
      { content: validFact.content, ...cautious, uncertain: "fact-invalid" },
      { ...other, uncertain: null },
    ]);
  });

  it("holds back a fact whose topic is not in the list", async () => {
    const facts = await classify(
      returning({
        facts: [{ ...validFact, topic: "travel", proposedTopic: "travel" }],
      }),
      input,
    );

    expect(facts).toEqual([
      {
        content: validFact.content,
        ...cautious,
        uncertain: "topic-not-in-list",
      },
    ]);
  });

  it("holds back a fact without a topic and keeps a valid proposed topic", async () => {
    const facts = await classify(
      returning({
        facts: [{ ...validFact, topic: null, proposedTopic: "travel" }],
      }),
      input,
    );

    expect(facts).toEqual([
      {
        content: validFact.content,
        ...cautious,
        proposedTopic: "travel",
        uncertain: "no-topic",
      },
    ]);
  });

  it.each([
    ["a topic of the list", "work"],
    ["an invalid identifier", "Travel Plans"],
  ])("drops a proposed topic that is %s", async (_, proposedTopic) => {
    const facts = await classify(
      returning({ facts: [{ ...validFact, topic: null, proposedTopic }] }),
      input,
    );

    expect(facts).toEqual([
      { content: validFact.content, ...cautious, uncertain: "no-topic" },
    ]);
  });

  it("drops a proposed topic on a fact that has a topic", async () => {
    const facts = await classify(
      returning({ facts: [{ ...validFact, proposedTopic: "travel" }] }),
      input,
    );

    expect(facts).toEqual([
      { ...validFact, proposedTopic: null, uncertain: null },
    ]);
  });

  it("keeps occurredAt on an episodic fact", async () => {
    const episode = {
      ...validFact,
      memoryType: "episodic",
      occurredAt: "2026-11-26T10:00:00Z",
    };

    const facts = await classify(returning({ facts: [episode] }), input);

    expect(facts).toEqual([{ ...episode, uncertain: null }]);
  });

  it("ignores keys the contract does not name", async () => {
    const facts = await classify(
      returning({
        facts: [{ ...validFact, subject: "https://pod.example/lena#me" }],
      }),
      input,
    );

    expect(facts).toEqual([{ ...validFact, uncertain: null }]);
  });
});

describe("placeholderClassifier", () => {
  it("holds back every content as one fact without a topic", async () => {
    const facts = await classify(placeholderClassifier, input);

    expect(facts).toEqual([
      { content: input.content, ...cautious, uncertain: "no-answer" },
    ]);
  });
});
