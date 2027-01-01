// The confirmation question inside `remember` (task 3.4; specification
// 1.4, "The confirmation question"; ADR-0015 as amended by ADR-0058,
// ADR-0044), against the local Solid server.
import {
  itemFileName,
  list,
  read,
  remove,
  write,
  type MemoryItem,
} from "@knowledge-pods/core";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { signedIn } from "../../../test/signed-in.js";
import type { Checker } from "./check.js";
import type { Classifier } from "./classification.js";
import { confirm, type Answer, type Question } from "./question.js";
import { remember, type RememberContext } from "./remember.js";

const base = inject("solidServerUrl");
const { owner } = inject("solidAccounts");
let session: Awaited<ReturnType<typeof signedIn>>;

beforeAll(async () => {
  session = await signedIn(owner);
});

afterAll(async () => {
  await session.close();
});

const agent = "https://pod.example/julia/knowledge-pods/agents/default#id";
const topicsTtl = (renamed = false) =>
  `@prefix kp: <https://knowledge-pods.example/vocab#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
${
  renamed
    ? `<#work> a kp:Topic ; kp:topicIdentifier "work" ; kp:renamedTo <#job> .
<#job> a kp:Topic ; kp:topicIdentifier "job" ; rdfs:label "Job" .`
    : `<#work> a kp:Topic ; kp:topicIdentifier "work" ; rdfs:label "Work" .`
}
<#health> a kp:Topic ; kp:topicIdentifier "health" ; rdfs:label "Health" .
`;
const shared = (...topics: string[]) =>
  `@prefix kp: <https://knowledge-pods.example/vocab#> .
${topics.length === 0 ? "" : `<> kp:sharedTopic ${topics.map((t) => `"${t}"`).join(", ")} .`}
`;
const privacy = `---\nconfidence_threshold: 0.7\nalways_ask: []\n---\n`;

async function setUp(
  sharedTopics: string,
  folders = ["work", "health"],
): Promise<string> {
  const kp = `${base}owner/question-test-${crypto.randomUUID()}/`;
  for (const [name, body, contentType] of [
    ["topics.ttl", topicsTtl(), "text/turtle"],
    ["shared-topics.ttl", sharedTopics, "text/turtle"],
    ["privacy.md", privacy, "text/markdown"],
  ] as const)
    await write(session.fetch, `${kp}settings/${name}`, body, { contentType });
  for (const topic of folders) {
    const made = await session.fetch(`${kp}memory/${topic}/`, {
      method: "PUT",
      headers: { "content-type": "text/turtle" },
      body: "",
    });
    await made.body?.cancel();
  }
  return kp;
}

const fact = {
  content: "The release is planned for 3 March.",
  topic: "work",
  proposedTopic: null,
  memoryType: "semantic",
  sensitivity: "high",
  confidence: 0.9,
  aboutOtherPerson: false,
  onwardSharing: "allowed",
  tags: ["release"],
};
const rule = {
  ...fact,
  content: "Always write commit messages in English.",
  memoryType: "procedural",
  sensitivity: "low",
};

const answering =
  (...facts: object[]): Classifier =>
  () =>
    Promise.resolve({ facts });
const adding: Checker = () => Promise.resolve({ decision: "add", item: null });

/** A person who answers, recording the question. */
function person(answer: (question: Question) => Answer | Promise<Answer>) {
  const asked: Question[] = [];
  return {
    asked,
    ask: async (question: Question) => {
      asked.push(question);
      return answer(question);
    },
  };
}

const context = (
  kp: string,
  classifier: Classifier,
  ask?: (question: Question) => Promise<Answer>,
  signal?: AbortSignal,
): RememberContext => ({
  fetch: session.fetch,
  appFolder: kp,
  agent,
  classifier,
  checker: adding,
  classifierMismatch: false,
  ...(ask === undefined ? {} : { asking: { ask, signal } }),
});

async function items(kp: string, container: string): Promise<MemoryItem[]> {
  const listed = await list(session.fetch, `${kp}memory/${container}/`);
  if (listed.status === "not-found") return [];
  if (listed.status !== "ok") throw new Error(`cannot list ${container}`);
  return Promise.all(
    listed.members.map(async (url) => {
      const body = await read(session.fetch, url);
      if (body.status !== "ok") throw new Error(`cannot read ${url}`);
      return JSON.parse(body.body) as MemoryItem;
    }),
  );
}

const ok = (result: Awaited<ReturnType<typeof remember>>) => {
  if (result.status !== "ok")
    throw new Error(`${result.code}: ${result.message}`);
  return result;
};

describe("the confirmation question, what it asks", () => {
  it("asks about an item in a topic with readers: release or keep private", async () => {
    const kp = await setUp(shared("work"));
    const { asked, ask } = person(() => ({ action: "decline" }));
    const result = ok(
      await remember(context(kp, answering(fact), ask), fact.content),
    );

    expect(result.asked).toBe(true);
    expect(asked).toHaveLength(1);
    const [question] = asked;
    // A topic on the list without an entry (specification 1.4,
    // "Readers in the question").
    expect(question?.message).toBe(
      "Share this note?\nReaders of work: shared, readers not known\nIf you keep it private or don't answer, it waits in the app.",
    );
    expect(question?.requestedSchema).toEqual({
      type: "object",
      properties: {
        item1: {
          type: "string",
          enum: ["release", "keep private"],
          title: fact.content,
        },
      },
      required: ["item1"],
    });
  });

  it("asks about a rule in a topic without readers: adopt as rule or keep private", async () => {
    const kp = await setUp(shared());
    const { asked, ask } = person(() => ({ action: "decline" }));
    ok(await remember(context(kp, answering(rule), ask), rule.content));

    const [question] = asked;
    expect(question?.message).toMatch(
      /^Add this rule for your agents\?\nReaders of work: no readers on the list of shared topics; becomes a rule for your agents\n/,
    );
    expect(question?.requestedSchema.properties.item1?.enum).toEqual([
      "adopt as rule",
      "keep private",
    ]);
  });

  it("names a rule as a rule in a topic with readers too (#308)", async () => {
    const kp = await setUp(shared("work"));
    const { asked, ask } = person(() => ({ action: "decline" }));
    ok(
      await remember(
        context(kp, answering(rule, fact), ask),
        `${rule.content} ${fact.content}`,
      ),
    );

    const line =
      "work: shared, readers not known; becomes a rule for your agents";
    expect(asked[0]?.message.split("\n")).toEqual([
      "Share these 2 notes?",
      `item1: ${line}`,
      "item2: work: shared, readers not known",
      "What you keep private or don't answer waits in the app.",
    ]);
    // Said first where a client may cut the end of the line.
    expect(asked[0]?.requestedSchema.properties).toMatchObject({
      item1: {
        enum: ["release", "keep private"],
        description: "A rule for your agents. work: shared, readers not known",
      },
      item2: { description: "work: shared, readers not known" },
    });
    const alone = person(() => ({ action: "decline" }));
    ok(await remember(context(kp, answering(rule), alone.ask), rule.content));
    expect(alone.asked[0]?.message.split("\n").slice(0, 2)).toEqual([
      "Share this rule?",
      `Readers of ${line}`,
    ]);
  });

  it("repeats the readers of a single item when their line may be cut", async () => {
    const kp = await setUp(shared("work"));
    const readers =
      'work: "Bachelor project", "Climbing club", "Family" and 4 people';
    for (const [line, repeated] of [
      [readers.slice(0, 74 - "Readers of ".length), false],
      [readers.padEnd(75 - "Readers of ".length, "x"), true],
    ] as const) {
      const { asked, ask } = person(() => ({ action: "decline" }));
      await confirm(
        {
          fetch: session.fetch,
          appFolder: kp,
          isShared: () => true,
          readers: () => line,
          missing: () => Promise.resolve(false),
        },
        [
          {
            ...fact,
            memoryType: "semantic",
            identifier: "urn:uuid:1",
            body: "",
          },
        ],
        { ask },
      );
      expect(asked[0]?.message).toContain(`Readers of ${line}`);
      expect(asked[0]?.requestedSchema.properties.item1?.description).toBe(
        repeated ? line : undefined,
      );
    }
  });

  it("asks to decide when a rule without readers is among several", async () => {
    const kp = await setUp(shared("work"));
    const { asked, ask } = person(() => ({ action: "decline" }));
    const other = { ...rule, topic: "health" };
    ok(
      await remember(
        context(kp, answering(fact, other), ask),
        `${fact.content} ${other.content}`,
      ),
    );
    expect(asked[0]?.message.split("\n")[0]).toBe("Decide on these 2 notes:");
  });

  it("shows a fact the title may cut below it, and says where to read it, only then (#308)", async () => {
    const kp = await setUp(shared("work"));
    const question = async (contents: string[], showsWhole?: boolean) => {
      const waiting: string[] = [];
      const { asked, ask } = person(async () => {
        waiting.push(...(await items(kp, "private")).map((i) => i.content));
        return { action: "decline" };
      });
      const facts = contents.map((content) => ({ ...fact, content }));
      const given = context(kp, answering(...facts), ask);
      ok(
        await remember(
          { ...given, asking: { ask, showsWhole } },
          contents.join(" "),
        ),
      );
      // Where the hint points to, the whole note lies already.
      for (const content of contents) expect(waiting).toContain(content);
      return {
        lines: asked[0]?.message.split("\n") ?? [],
        properties: asked[0]?.requestedSchema.properties ?? {},
      };
    };
    const one = [
      "Share this note?",
      "Readers of work: shared, readers not known",
      "If you keep it private or don't answer, it waits in the app.",
    ];
    const hint = "If the note is cut off, read it in the app under Review.";

    // What a title shows whole needs none.
    const short = await question(["a".repeat(45)]);
    expect(short.lines).toEqual(one);
    expect(short.properties.item1).not.toHaveProperty("description");
    const same = (text: string) => [text, text] as const;
    for (const [content, below] of [
      same("b".repeat(46)),
      same("食".repeat(23)),
      same("x".repeat(1980)),
      ["x".repeat(1981), `${"x".repeat(1979)}…`],
      // Not cut in the middle of a character.
      [`${"x".repeat(1978)}😀${"x".repeat(9)}`, `${"x".repeat(1978)}…`],
      // No line of a note passes for one of the question.
      [
        "Dinner was good.\nReaders of work",
        "> Dinner was good.\n> Readers of work",
      ],
      ["Dinner was good.\u2028A secret.", "> Dinner was good.\n> A secret."],
      // A tab can be as wide as a word.
      same(`Dinner.${"\t".repeat(9)}Eva is ill.`),
      [
        `Dinner.${"\u2800".repeat(9)}Eva is ill.`,
        `Dinner.${"\ufffd".repeat(9)}Eva is ill.`,
      ],
      ["Dinner.\u200bEva is ill.", "Dinner.\ufffdEva is ill."],
      ["Dinner.\ud800Eva is ill.", "Dinner.\ufffdEva is ill."],
    ] as const) {
      const { lines, properties } = await question([content]);
      expect(lines).toEqual([...one, hint]);
      expect(properties.item1).toEqual({
        type: "string",
        enum: ["release", "keep private"],
        title: content,
        description: below,
      });
      // Our app and `kp` show the title whole.
      const whole = await question([content], true);
      expect(whole.lines).toEqual(one);
      expect(whole.properties.item1).not.toHaveProperty("description");
    }

    // With several, it comes before the lines a client may leave out.
    const several = await question([
      "Short.",
      `A secret.\nhealth: no readers\n${"c".repeat(46)}`,
    ]);
    const readers = "work: shared, readers not known";
    const many = "If a note is cut off, read it in the app under Review.";
    expect(several.lines).toEqual([
      "Share these 2 notes?",
      many,
      `item1: ${readers}`,
      `item2: ${readers}`,
      "What you keep private or don't answer waits in the app.",
    ]);
    expect(several.properties.item1?.description).toBe(readers);
    // No line of a note passes for one about readers.
    expect(several.properties.item2?.description).toBe(
      `${readers}\n> A secret.\n> health: no readers\n> ${"c".repeat(46)}`,
    );
    // A line is cut at the width of the terminal, here 80 columns.
    expect(hint.length).toBeLessThanOrEqual(74);
    expect(many.length).toBeLessThanOrEqual(74);
  });

  it("asks nothing without elicitation, and the item waits", async () => {
    const kp = await setUp(shared("work"));
    const result = ok(
      await remember(context(kp, answering(fact)), fact.content),
    );

    expect(result).toMatchObject({
      asked: false,
      facts: [{ state: "waiting" }],
    });
  });

  it("asks nothing when no item waits with a topic", async () => {
    const kp = await setUp(shared());
    const { asked, ask } = person(() => ({ action: "decline" }));
    const result = ok(
      await remember(
        context(
          kp,
          answering(fact, { ...fact, content: "No topic.", topic: null }),
          ask,
        ),
        `${fact.content} No topic.`,
      ),
    );

    expect(asked).toEqual([]);
    expect(result.asked).toBe(false);
  });

  it("leaves an item whose topic has no container out of the question", async () => {
    const kp = await setUp(shared("work", "health"), ["work"]);
    const elsewhere = {
      ...fact,
      content: "My blood pressure is high.",
      topic: "health",
    };
    const { asked, ask } = person(() => ({ action: "decline" }));
    const result = ok(
      await remember(
        context(kp, answering(fact, elsewhere), ask),
        `${fact.content} ${elsewhere.content}`,
      ),
    );

    expect(Object.keys(asked[0]?.requestedSchema.properties ?? {})).toEqual([
      "item1",
    ]);
    expect(asked[0]?.requestedSchema.properties.item1?.title).toBe(
      fact.content,
    );
    expect(result.warnings).toContain("topic-folder-missing");
    expect(result.facts[1]).toMatchObject({
      state: "waiting",
      reasons: ["sensitivity", "topic-folder-missing"],
    });
  });

  it("asks nothing when every item is left out", async () => {
    const kp = await setUp(shared("work"), []);
    const { asked, ask } = person(() => ({ action: "decline" }));
    const result = ok(
      await remember(context(kp, answering(fact), ask), fact.content),
    );

    expect(asked).toEqual([]);
    expect(result.asked).toBe(false);
    expect(result.warnings).toContain("topic-folder-missing");
  });
});

describe("the confirmation question, the answers", () => {
  it("moves an item answered release and marks it released", async () => {
    const kp = await setUp(shared("work"));
    const { ask } = person(() => ({
      action: "accept",
      content: { item1: "release" },
    }));
    const result = ok(
      await remember(context(kp, answering(fact), ask), fact.content),
    );

    expect(result.facts).toMatchObject([
      { state: "released", answer: "released", reasons: ["sensitivity"] },
    ]);
    expect(await items(kp, "private")).toEqual([]);
    const [moved] = await items(kp, "work");
    expect(moved).toMatchObject({ content: fact.content, topic: "work" });
    expect(moved).not.toHaveProperty("confirmation");
    expect(typeof moved?.releasedAt).toBe("string");
  });

  it("names an item a later fact of the call left unchanged with the state the answer gave it", async () => {
    const kp = await setUp(shared("work"));
    const again = "The release is planned for 3 March, as said.";
    // The second fact is the same as the item the first one wrote.
    const checker: Checker = (input) =>
      Promise.resolve(
        input.items.length === 0
          ? { decision: "add", item: null }
          : { decision: "nothing", item: 1 },
      );
    const { ask } = person(() => ({
      action: "accept",
      content: { item1: "release" },
    }));
    const result = ok(
      await remember(
        {
          ...context(kp, answering(fact, { ...fact, content: again }), ask),
          checker,
        },
        `${fact.content} ${again}`,
      ),
    );

    expect(result.facts).toHaveLength(2);
    const [first, second] = result.facts;
    expect(second).toMatchObject({
      identifier: first?.identifier,
      outcome: "unchanged",
    });
    expect(result.facts).toMatchObject([
      { state: "released", answer: "released" },
      { state: "released", answer: "released" },
    ]);
  });

  it("moves a rule answered adopt as rule, in effect and not released", async () => {
    const kp = await setUp(shared());
    const { ask } = person(() => ({
      action: "accept",
      content: { item1: "adopt as rule" },
    }));
    const result = ok(
      await remember(context(kp, answering(rule), ask), rule.content),
    );

    expect(result.facts).toMatchObject([
      { state: "stored", answer: "adopted", reasons: ["procedural"] },
    ]);
    const [moved] = await items(kp, "work");
    expect(moved).toMatchObject({ memoryType: "procedural" });
    expect(moved).not.toHaveProperty("confirmation");
    expect(moved).not.toHaveProperty("releasedAt");
  });

  it.each<[string, (question: Question) => Answer | Promise<Answer>]>([
    [
      "keep private",
      () => ({ action: "accept", content: { item1: "keep private" } }),
    ],
    ["decline", () => ({ action: "decline" })],
    ["cancel", () => ({ action: "cancel" })],
    [
      "an error or no answer in time",
      () => Promise.reject(new Error("timed out")),
    ],
    ["an accept without the item", () => ({ action: "accept", content: {} })],
    [
      "an accept with a value not offered",
      () => ({ action: "accept", content: { item1: "adopt as rule" } }),
    ],
  ])("keeps the item waiting, never declined, after %s", async (_, answer) => {
    const kp = await setUp(shared("work"));
    const { ask } = person(answer);
    const result = ok(
      await remember(context(kp, answering(fact), ask), fact.content),
    );

    expect(result).toMatchObject({
      asked: true,
      facts: [{ state: "waiting", answer: null }],
    });
    expect(await items(kp, "private")).toMatchObject([
      { confirmation: "waiting" },
    ]);
    expect(await items(kp, "work")).toEqual([]);
  });

  it("gives each item its own answer, in the order of the question", async () => {
    const kp = await setUp(shared("work"));
    const second = { ...fact, content: "The budget is 40,000 francs." };
    const { ask } = person(() => ({
      action: "accept",
      content: { item1: "keep private", item2: "release" },
    }));
    const result = ok(
      await remember(
        context(kp, answering(fact, second), ask),
        `${fact.content} ${second.content}`,
      ),
    );

    expect(result.facts.map((f) => f.state)).toEqual(["waiting", "released"]);
    expect((await items(kp, "work")).map((i) => i.content)).toEqual([
      second.content,
    ]);
  });

  it("makes no move after the call was cancelled", async () => {
    const kp = await setUp(shared("work"));
    const controller = new AbortController();
    const { ask } = person(() => {
      controller.abort();
      return { action: "accept", content: { item1: "release" } };
    });
    const result = ok(
      await remember(
        context(kp, answering(fact), ask, controller.signal),
        fact.content,
      ),
    );

    expect(result.facts).toMatchObject([{ state: "waiting" }]);
    expect(await items(kp, "work")).toEqual([]);
  });
});

describe("the confirmation question, what changed while it was open", () => {
  const settings = (kp: string, name: string, body: string) =>
    write(session.fetch, `${kp}settings/${name}`, body, {
      contentType: "text/turtle",
    });

  it("moves a release without the mark into a topic that left the list", async () => {
    const kp = await setUp(shared("work"));
    const { ask } = person(async () => {
      await settings(kp, "shared-topics.ttl", shared());
      return { action: "accept", content: { item1: "release" } };
    });
    const result = ok(
      await remember(context(kp, answering(fact), ask), fact.content),
    );

    expect(result.facts).toMatchObject([{ state: "stored", answer: null }]);
    const [moved] = await items(kp, "work");
    expect(moved).not.toHaveProperty("releasedAt");
  });

  it("keeps a rule waiting whose topic got readers", async () => {
    const kp = await setUp(shared());
    const { ask } = person(async () => {
      await settings(kp, "shared-topics.ttl", shared("work"));
      return { action: "accept", content: { item1: "adopt as rule" } };
    });
    const result = ok(
      await remember(context(kp, answering(rule), ask), rule.content),
    );

    expect(result.facts).toMatchObject([{ state: "waiting" }]);
    expect(await items(kp, "work")).toEqual([]);
  });

  it("keeps an item waiting whose topic is being renamed", async () => {
    const kp = await setUp(shared("work"));
    const { ask } = person(async () => {
      await settings(kp, "topics.ttl", topicsTtl(true));
      return { action: "accept", content: { item1: "release" } };
    });
    const result = ok(
      await remember(context(kp, answering(fact), ask), fact.content),
    );

    expect(result.facts).toMatchObject([{ state: "waiting" }]);
  });

  it("keeps an item waiting whose container is gone", async () => {
    const kp = await setUp(shared("work"));
    const { ask } = person(async () => {
      await remove(session.fetch, `${kp}memory/work/`);
      return { action: "accept", content: { item1: "release" } };
    });
    const result = ok(
      await remember(context(kp, answering(fact), ask), fact.content),
    );

    expect(result.facts).toMatchObject([
      { state: "waiting", reasons: ["sensitivity", "topic-folder-missing"] },
    ]);
    expect(result.warnings).toContain("topic-folder-missing");
  });

  /** Changes the waiting item in the owner tool while the question is open. */
  const meanwhile = async (
    kp: string,
    change: (address: string, item: MemoryItem) => Promise<unknown>,
  ) => {
    const { ask } = person(async () => {
      const [held] = await items(kp, "private");
      if (held === undefined) throw new Error("no item waits");
      await change(
        `${kp}memory/private/${itemFileName(held.identifier)}`,
        held,
      );
      return { action: "accept", content: { item1: "release" } };
    });
    return ok(await remember(context(kp, answering(fact), ask), fact.content));
  };

  it("reports an item declined in the owner tool meanwhile as declined, not moved", async () => {
    const kp = await setUp(shared("work"));
    const result = await meanwhile(kp, (address, item) =>
      write(
        session.fetch,
        address,
        JSON.stringify({ ...item, confirmation: "declined" }),
        {
          contentType: "application/ld+json",
        },
      ),
    );

    expect(result.facts).toMatchObject([
      { state: "declined", answer: "declined-meanwhile" },
    ]);
    expect(await items(kp, "work")).toEqual([]);
  });

  it("reports an item released in the owner tool meanwhile as released", async () => {
    const kp = await setUp(shared("work"));
    const result = await meanwhile(kp, async (address, item) => {
      const released: Record<string, unknown> = {
        ...item,
        releasedAt: new Date().toISOString(),
      };
      delete released.confirmation;
      await write(
        session.fetch,
        `${kp}memory/work/${itemFileName(item.identifier)}`,
        JSON.stringify(released),
        { contentType: "application/ld+json" },
      );
      await remove(session.fetch, address);
    });

    expect(result.facts).toMatchObject([
      { state: "released", answer: "released-meanwhile" },
    ]);
  });

  it("reports an item filed into another topic meanwhile with that topic", async () => {
    const kp = await setUp(shared("work"));
    const result = await meanwhile(kp, async (address, item) => {
      const filed: Record<string, unknown> = { ...item, topic: "health" };
      delete filed.confirmation;
      await write(
        session.fetch,
        `${kp}memory/health/${itemFileName(item.identifier)}`,
        JSON.stringify(filed),
        { contentType: "application/ld+json" },
      );
      await remove(session.fetch, address);
    });

    expect(result.facts).toMatchObject([
      { state: "stored", topic: "health", answer: "filed-meanwhile" },
    ]);
  });

  it("reports an item changed meanwhile but still waiting as waiting", async () => {
    const kp = await setUp(shared("work"));
    const result = await meanwhile(kp, (address, item) =>
      write(
        session.fetch,
        address,
        JSON.stringify({ ...item, tags: ["changed"] }),
        {
          contentType: "application/ld+json",
        },
      ),
    );

    expect(result.facts).toMatchObject([
      { state: "waiting", answer: "changed-meanwhile" },
    ]);
    expect(await items(kp, "work")).toEqual([]);
  });

  it("reports an item deleted meanwhile as gone, waiting", async () => {
    const kp = await setUp(shared("work"));
    const result = await meanwhile(kp, (address) =>
      remove(session.fetch, address),
    );

    expect(result.facts).toMatchObject([{ state: "waiting", answer: "gone" }]);
    expect(await items(kp, "work")).toEqual([]);
  });

  it("reports an item withdrawn meanwhile as gone, which wins", async () => {
    const kp = await setUp(shared("work"));
    const result = await meanwhile(kp, (address, item) =>
      write(
        session.fetch,
        address,
        JSON.stringify({
          ...item,
          confirmation: "declined",
          invalidatedAt: new Date().toISOString(),
        }),
        { contentType: "application/ld+json" },
      ),
    );

    expect(result.facts).toMatchObject([{ state: "waiting", answer: "gone" }]);
  });
});

describe("the readers stay in the question (ADR-0044, invariant 2)", () => {
  const withEntry = `@prefix kp: <https://knowledge-pods.example/vocab#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
<> kp:sharedTopic "work" .
<#work> kp:readingGroupName "Team" ; kp:individualReaders "1"^^xsd:integer .
`;

  it.each<[string, () => Answer | Promise<Answer>]>([
    ["released", () => ({ action: "accept", content: { item1: "release" } })],
    ["declined", () => ({ action: "decline" })],
    ["cancelled", () => ({ action: "cancel" })],
    ["failed", () => Promise.reject(new Error("no answer"))],
  ])(
    "returns, logs and writes nothing that names them when the question is %s",
    async (_, answer) => {
      const kp = await setUp(withEntry);
      const logged: string[] = [];
      const { ask, asked } = person(answer);
      const result = await remember(
        {
          ...context(kp, answering(fact), ask),
          log: (line) => logged.push(line),
        },
        fact.content,
      );

      // The question named them, so their absence below means something.
      expect(asked[0]?.message).toContain(
        'Readers of work: "Team" and 1 person',
      );
      const written = [
        ...(await items(kp, "private")),
        ...(await items(kp, "work")),
      ];
      for (const text of [
        JSON.stringify(result),
        ...logged,
        JSON.stringify(written),
      ]) {
        expect(text).not.toContain("Team");
        expect(text).not.toMatch(/1 person/);
      }
    },
  );

  it("names the groups and the people of an entry, in order, in the question", async () => {
    const kp =
      await setUp(`@prefix kp: <https://knowledge-pods.example/vocab#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
<> kp:sharedTopic "work" .
<#work> kp:readingGroupName "Team", "Design" ; kp:individualReaders "2"^^xsd:integer .
`);
    const { ask, asked } = person(() => ({ action: "decline" }));
    await remember(context(kp, answering(fact), ask), fact.content);

    expect(asked[0]?.message).toContain(
      'Readers of work: "Design", "Team" and 2 people',
    );
  });

  it("an entry not in the form of specification 1.2 reads as readers not known", async () => {
    const kp =
      await setUp(`@prefix kp: <https://knowledge-pods.example/vocab#> .
<> kp:sharedTopic "work" .
<#work> kp:readingGroupName "Team" .
`);
    const { ask, asked } = person(() => ({ action: "decline" }));
    await remember(context(kp, answering(fact), ask), fact.content);

    expect(asked[0]?.message).toContain(
      "Readers of work: shared, readers not known",
    );
    expect(asked[0]?.message).not.toContain("Team");
  });

  it("returns nothing that names them without elicitation either", async () => {
    const kp = await setUp(withEntry);
    const result = await remember(context(kp, answering(fact)), fact.content);

    expect(JSON.stringify(result)).not.toContain("Team");
  });
});
