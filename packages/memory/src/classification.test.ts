// Tasks 3.2 and 5.2: the check of the classification and the
// placeholder (specification 1.4, "The classification"; ADR-0013,
// ADR-0014, ADR-0059).
import { describe, expect, it } from "vitest";
import {
  classify,
  placeholderClassifier,
  type Classifier,
  type ClassifierInput,
} from "./classification.js";

const topics = [
  { identifier: "work", label: "Work" },
  { identifier: "health", label: "Health" },
];

// One sentence, so that a fact of it covers the whole content.
const input: ClassifierInput = {
  content: "The release is planned for 3 March.",
  topics,
};

// Two sentences, for what step 4 and 5 do with more than one.
const two: ClassifierInput = {
  content:
    "The release is planned for 3 March. Lena takes over the frontend from Monday.",
  topics,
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
    [
      "a fact of spaces only",
      { facts: [validFact, { ...validFact, content: "  \n " }] },
    ],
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
    [
      "more than 10 tags",
      { tags: Array.from({ length: 11 }, (_, i) => `tag${String(i)}`) },
    ],
    ["a tag longer than 40 characters", { tags: ["t".repeat(41)] }],
    ["an empty tag", { tags: [""] }],
    ["a tag of spaces only", { tags: ["   "] }],
    [
      "an offset instead of Z",
      { memoryType: "episodic", occurredAt: "2026-11-26T10:00:00+01:00" },
    ],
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
      tags: ["frontend"],
    };

    const facts = await classify(returning({ facts: [broken, other] }), two);

    expect(facts).toEqual([
      { content: validFact.content, ...cautious, uncertain: "fact-invalid" },
      { ...other, uncertain: null },
    ]);
  });

  it("keeps facts at every bound: 20 facts of 8000 characters, 10 tags of 40", async () => {
    const tags = Array.from({ length: 10 }, (_, i) =>
      `${String(i)}`.padEnd(40, "t"),
    );
    // The tags are words of the fact, so that they are kept.
    const words = tags.join(" ");
    const sentence = `${words} ${"c".repeat(7998 - words.length)}.`;
    const atBounds = Array.from({ length: 20 }, () => ({
      ...validFact,
      content: sentence,
      tags,
    }));
    const long = {
      ...input,
      content: Array.from({ length: 20 }, () => sentence).join(" "),
    };

    const facts = await classify(returning({ facts: atBounds }), long);

    expect(facts).toEqual(
      atBounds.map((fact) => ({ ...fact, uncertain: null })),
    );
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

  it("drops a proposed topic that is on the list without being offered", async () => {
    // `health` is being renamed: not offered, but it exists.
    const facts = await classify(
      returning({
        facts: [{ ...validFact, topic: null, proposedTopic: "health" }],
      }),
      { ...input, topics: [{ identifier: "work", label: "Work" }] },
      ["work", "health"],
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

describe("classify: the facts found in the content (steps 4 and 5)", () => {
  const lena = {
    ...validFact,
    content: "Lena takes over the frontend from Monday.",
    tags: ["frontend"],
  };

  it("stores a found fact in the words of the content", async () => {
    const facts = await classify(
      returning({
        facts: [
          { ...validFact, content: "the release is planned for 3 march" },
        ],
      }),
      input,
    );

    expect(facts).toEqual([{ ...validFact, uncertain: null }]);
  });

  it("holds back a sentence nothing of the answer touched, as left out", async () => {
    const facts = await classify(returning({ facts: [lena] }), two);

    expect(facts).toEqual([
      { content: validFact.content, ...cautious, uncertain: "left-out" },
      { ...lena, uncertain: null },
    ]);
  });

  it("drops a fact not found and holds back its sentences as not in the content", async () => {
    const facts = await classify(
      returning({
        facts: [
          validFact,
          { ...lena, content: "Lena leads the frontend from Monday." },
        ],
      }),
      two,
    );

    expect(facts).toEqual([
      { ...validFact, uncertain: null },
      { content: lena.content, ...cautious, uncertain: "not-in-content" },
    ]);
  });

  it("holds back the whole content when no fact is found", async () => {
    const facts = await classify(
      returning({
        facts: [{ ...validFact, content: "The release is planned" }],
      }),
      two,
    );

    expect(facts).toEqual([
      { content: two.content, ...cautious, uncertain: "not-in-content" },
    ]);
  });

  it("finds a fact the model put after another, and returns the content's order", async () => {
    const facts = await classify(returning({ facts: [lena, validFact] }), two);

    expect(facts).toEqual([
      { ...validFact, uncertain: null },
      { ...lena, uncertain: null },
    ]);
  });

  it("finds a fact with cautious values too, and stores it in the words of the content", async () => {
    const facts = await classify(
      returning({
        facts: [
          {
            ...validFact,
            content: "THE RELEASE IS PLANNED FOR 3 MARCH",
            topic: null,
            proposedTopic: "release",
          },
          lena,
        ],
      }),
      two,
    );

    expect(facts).toEqual([
      {
        content: validFact.content,
        ...cautious,
        proposedTopic: "release",
        uncertain: "no-topic",
      },
      { ...lena, uncertain: null },
    ]);
  });
});

it("returns at most 41 facts: 20 found and the 21 runs around them", async () => {
  const said = Array.from(
    { length: 41 },
    (_, i) => `Point ${String(i)} holds.`,
  );
  const facts = await classify(
    returning({
      facts: said
        .filter((_, i) => i % 2 === 1)
        .map((content) => ({ ...validFact, content })),
    }),
    { ...input, content: said.join(" ") },
  );

  expect(facts).toHaveLength(41);
  expect(facts.map((fact) => fact.content)).toEqual(said);
  expect(facts.filter((fact) => fact.uncertain === "left-out")).toHaveLength(
    21,
  );
});

describe("classify: the tags of a found fact", () => {
  it("keeps a tag only when each of its words is a word of the fact", async () => {
    const facts = await classify(
      returning({
        facts: [
          {
            ...validFact,
            content: "We ship Friday.",
            tags: ["ship", "Friday", "ship-friday", "lea-cancer", "date", "!!"],
          },
          {
            ...validFact,
            content: "Lea has cancer.",
            sensitivity: "high",
          },
        ],
      }),
      { ...input, content: "We ship Friday. Lea has cancer." },
    );

    expect(facts.map((fact) => fact.tags)).toEqual([
      ["ship", "friday", "ship-friday"],
      [],
    ]);
  });

  it("stores a tag rebuilt from its words, so nothing the model added survives", async () => {
    const facts = await classify(
      returning({
        facts: [
          {
            ...validFact,
            tags: [
              "release",
              "release\u200B\u200C\u200B",
              "release!",
              "planned_release",
              "release  planned",
              "-release",
              "planned-release",
            ],
          },
        ],
      }),
      input,
    );

    // Stored as written, the others could carry invisible characters
    // or a pattern of their own to the readers; rebuilt, they are the
    // same tag, kept once.
    expect(facts[0]?.tags).toEqual([
      "release",
      "planned-release",
      "release-planned",
    ]);
  });

  it("compares a tag normalised, as the facts", async () => {
    const facts = await classify(
      returning({
        facts: [{ ...validFact, tags: ["RELEASE", "\uFF2Darch", "3 march"] }],
      }),
      input,
    );

    expect(facts[0]?.tags).toEqual(["release", "march", "3-march"]);
  });

  it("keeps a fact whose tags name one tag twice, and stores it once", async () => {
    const facts = await classify(
      returning({ facts: [{ ...validFact, tags: ["release", "release"] }] }),
      input,
    );

    expect(facts[0]?.uncertain).toBeNull();
    expect(facts[0]?.tags).toEqual(["release"]);
  });
});

describe("classify: a close call (step 6)", () => {
  it.each([
    ["another topic of the list", "health"],
    ["a topic not in the list", "travel"],
    ["the same topic", "work"],
    ["a value that is no identifier", 42],
  ])(
    "keeps topic and values of a fact whose secondTopic is %s, as a close call",
    async (_, secondTopic) => {
      const facts = await classify(
        returning({ facts: [{ ...validFact, secondTopic }] }),
        input,
      );

      expect(facts).toEqual([{ ...validFact, uncertain: "close-call" }]);
    },
  );

  it("counts a secondTopic of null, or none, as no close call", async () => {
    const facts = await classify(
      returning({ facts: [{ ...validFact, secondTopic: null }] }),
      input,
    );

    expect(facts).toEqual([{ ...validFact, uncertain: null }]);
  });

  it("reads secondTopic only on a fact with a topic", async () => {
    const facts = await classify(
      returning({
        facts: [{ ...validFact, topic: null, secondTopic: "work" }],
      }),
      input,
    );

    expect(facts).toEqual([
      { content: validFact.content, ...cautious, uncertain: "no-topic" },
    ]);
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
