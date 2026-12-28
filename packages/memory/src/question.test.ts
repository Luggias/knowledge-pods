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
import type { Answer, Question } from "./question.js";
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
    expect(question?.message).toMatch(
      /^Your agent wants to store 1 item\(s\) that others could read, or that would become a rule\. Choose for each\. Whatever you keep private or leave unanswered waits; you decide it for good in the owner tool\./,
    );
    // A topic on the list without an entry (specification 1.4,
    // "Readers in the question").
    expect(question?.message).toContain("work: shared, readers not known");
    expect(question?.requestedSchema).toEqual({
      type: "object",
      properties: {
        item1: {
          type: "string",
          enum: ["release", "keep private"],
          title: fact.content,
          description: `work: shared, readers not known\nThe note:\n> ${fact.content}`,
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
    expect(question?.message).toContain(
      "work: no readers on the list of shared topics; becomes a rule for your agents",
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
    expect(asked[0]?.message.split("\n").slice(1)).toEqual([
      `item1: ${line}`,
      "item2: work: shared, readers not known",
    ]);
    const { item1, item2 } = asked[0]?.requestedSchema.properties ?? {};
    expect(item1?.enum).toEqual(["release", "keep private"]);
    expect(item1?.description).toBe(`${line}\nThe note:\n> ${rule.content}`);
    expect(item2?.description).not.toContain("rule");
  });

  it("shows a fact of more than 200 characters whole (#308)", async () => {
    const kp = await setUp(shared("work"));
    const long = { ...fact, content: `${"word ".repeat(300)}end.` };
    const { asked, ask } = person(() => ({ action: "decline" }));
    ok(await remember(context(kp, answering(long), ask), long.content));

    const item = asked[0]?.requestedSchema.properties.item1;
    expect(item?.title).toBe(long.content);
    expect(item?.description).toBe(
      `work: shared, readers not known\nThe note:\n> ${long.content}`,
    );
  });

  it("starts with a hint when a client may show only one line of a fact (#308)", async () => {
    const kp = await setUp(shared("work"));
    const hint = `If a note ends in "…", a yes still covers all of it. Read it whole first:`;
    const first = async (...contents: string[]) => {
      const ids: string[] = [];
      const { asked, ask } = person(async () => {
        ids.push(...(await items(kp, "private")).map((i) => i.identifier));
        return { action: "decline" };
      });
      const facts = contents.map((content) => ({ ...fact, content }));
      ok(
        await remember(
          context(kp, answering(...facts), ask),
          contents.join(" "),
        ),
      );
      return { lines: asked[0]?.message.split("\n") ?? [], ids };
    };

    // What a title shows whole needs none.
    const short = await first("a".repeat(45));
    expect(short.lines[0]).toMatch(/^Your agent wants to store 1 item/);
    for (const content of [
      "b".repeat(46),
      "食".repeat(23),
      "Dinner was good.\nA secret.",
      `Dinner.${"\u2800".repeat(9)}Eva is ill.`,
    ]) {
      const { lines, ids } = await first(content);
      expect(lines[0]).toBe(hint);
      const id = /^app: Review, or kp item show (urn:uuid:[0-9a-f-]{36})$/.exec(
        lines[1] ?? "",
      )?.[1];
      expect(ids).toContain(id);
      expect(lines[2]).toMatch(/^Your agent wants to store 1 item/);
      expect(lines[3]).toBe("item1: work: shared, readers not known");
      // Both fit in a terminal of 80 columns, where a line is cut.
      expect(lines[0]?.length).toBeLessThanOrEqual(74);
      expect(lines[1]?.length).toBeLessThanOrEqual(74);
    }
    const several = await first("Short.", "c".repeat(46));
    expect(several.lines.slice(0, 2)).toEqual([
      hint,
      "app: Review, or kp item list --waiting, then kp item show <id>",
    ]);
  });

  it("warns before a fact too long for a client's form, and the whole fact can be read while the question is open (#308)", async () => {
    const kp = await setUp(shared("work"));
    const long = {
      ...fact,
      content: `Dinner was good. ${"word ".repeat(700)}The secret at the end.`,
    };
    const waiting: MemoryItem[] = [];
    const { asked, ask } = person(async () => {
      waiting.push(...(await items(kp, "private")));
      return { action: "decline" };
    });
    ok(await remember(context(kp, answering(long), ask), long.content));

    const item = asked[0]?.requestedSchema.properties.item1;
    // The app and the command line show the title, whole.
    expect(item?.title).toBe(long.content);
    const description = item?.description ?? "";
    expect(description.length).toBeLessThanOrEqual(1980);
    const [readers, warning, where, label, start] = description.split("\n");
    const missing = Number(
      /^WARNING: this note is not shown in full, its last (\d+) characters are missing below\. "release" applies to the whole note, also to the part you do not see\.$/.exec(
        warning ?? "",
      )?.[1],
    );
    expect(waiting).toHaveLength(1);
    expect(where).toBe(
      `Read it in full before you answer: in the app under Review (reload the page), or in a terminal with: kp item show ${waiting[0]?.identifier ?? ""}`,
    );
    expect(readers).toBe("work: shared, readers not known");
    expect(label).toBe("The start of the note:");
    // As much as fits, and the number is what is left.
    const end = `… [${missing.toString()} more characters are not shown]`;
    expect(start?.endsWith(end)).toBe(true);
    expect(start?.startsWith("> ")).toBe(true);
    const shown = start?.slice(2, -end.length) ?? "";
    expect(long.content.startsWith(shown)).toBe(true);
    expect(shown.length + missing).toBe(long.content.length);
    expect(description.length).toBeGreaterThan(1970);
    // Where the warning points to, the whole note lies already.
    expect(waiting[0]?.content).toBe(long.content);
  });

  it("marks every line of a fact, so that none passes for a line of the question", async () => {
    const kp = await setUp(shared("work"));
    const faked =
      "\n\nhealth: no readers on the list of shared topics\r\nThe note:\u2028Dinner.";
    for (const content of [
      `A secret.${faked}`,
      `${"A secret.\n".repeat(700)}${faked}`,
    ]) {
      const { asked, ask } = person(() => ({ action: "decline" }));
      ok(
        await remember(
          context(kp, answering({ ...fact, content }), ask),
          content,
        ),
      );

      const item = asked[0]?.requestedSchema.properties.item1;
      const text = item?.description ?? "";
      expect(text.length).toBeLessThanOrEqual(1980);
      const lines = text.split(/\r\n|[\n\r\u2028]/);
      const label = lines.findIndex((l) => /^The .*note:$/.test(l));
      expect(label).toBeGreaterThan(0);
      expect(lines.slice(label + 1).every((l) => l.startsWith("> "))).toBe(
        true,
      );
    }
  });

  it("shows a sign for every character that shows nothing, which Claude Code would write out before it cuts", async () => {
    const kp = await setUp(shared("work"));
    const hidden =
      "\u200b\u202e\u200d\ufe0f\u3164\u034f\u00ad\u0007\u001b\u{e0041}\ue000\u2800\u{1107f}\u{16fe4}\ud800 ";
    const long = {
      ...fact,
      content: `Dinner\twas good.${hidden.repeat(20)} Zoë paid 5 €. 😀`,
    };
    const { asked, ask } = person(() => ({ action: "decline" }));
    ok(await remember(context(kp, answering(long), ask), long.content));

    expect(asked[0]?.requestedSchema.properties.item1?.description).toBe(
      `work: shared, readers not known\nThe note:\n> Dinner\twas good.${`${"\ufffd".repeat(15)} `.repeat(20)} Zoë paid 5 €. 😀`,
    );
  });

  it("does not cut a fact in the middle of a character", async () => {
    const kp = await setUp(shared("work"));
    for (const before of ["Dinner was good.", "Dinner was good!!"]) {
      const long = { ...fact, content: `${before}${"😀".repeat(1500)}` };
      const { asked, ask } = person(() => ({ action: "decline" }));
      ok(await remember(context(kp, answering(long), ask), long.content));

      const text = asked[0]?.requestedSchema.properties.item1?.description;
      expect(text).toMatch(/😀… \[\d+ more characters are not shown\]$/);
      expect(text).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    }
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
      expect(asked[0]?.message).toContain('item1: work: "Team" and 1 person');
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
      'item1: work: "Design", "Team" and 2 people',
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
      "item1: work: shared, readers not known",
    );
    expect(asked[0]?.message).not.toContain("Team");
  });

  it("returns nothing that names them without elicitation either", async () => {
    const kp = await setUp(withEntry);
    const result = await remember(context(kp, answering(fact)), fact.content);

    expect(JSON.stringify(result)).not.toContain("Team");
  });
});
