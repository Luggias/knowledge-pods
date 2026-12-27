// `recall` over the own Pod (task 2.2; specification 1.4, "recall";
// ADR-0012, ADR-0016, ADR-0017, ADR-0029, ADR-0041, ADR-0045).
import { itemContext } from "@knowledge-pods/core";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { signedIn } from "../../../test/signed-in.js";
import { z } from "zod";
import {
  defaultRecallSettings,
  recall,
  recallInputSchema,
  type RecallContext,
  type RecallInput,
  type RecallOutput,
} from "./recall.js";

const base = inject("solidServerUrl");
const accounts = inject("solidAccounts");
type Session = Awaited<ReturnType<typeof signedIn>>;
let owner: Session;

beforeAll(async () => {
  owner = await signedIn(accounts.owner);
});
afterAll(async () => {
  await owner.close();
});

const agent = `${base}owner/knowledge-pods/agents/default#id`;

// A memory folder of its own per test, so that tests do not see each
// other's items.
const memoryFolder = () =>
  `${base}owner/knowledge-pods/recall-${crypto.randomUUID()}/memory/`;

async function put(url: string, body: string, type = "application/ld+json") {
  const response = await owner.fetch(url, {
    method: "PUT",
    headers: { "content-type": type },
    body,
  });
  await response.body?.cancel();
  expect(response.status, url).toBeLessThan(300);
}

// Writes an item into a container of `memory` and returns its identifier.
async function store(
  memory: string,
  container: string,
  values: Record<string, unknown> = {},
): Promise<string> {
  const uuid = crypto.randomUUID();
  const item: Record<string, unknown> = {
    "@context": itemContext,
    "@id": "",
    "@type": "MemoryItem",
    identifier: `urn:uuid:${uuid}`,
    memoryType: "semantic",
    topic: container === "private" ? "work" : container,
    content: "A fact.",
    tags: [],
    sensitivity: "low",
    confidence: 1,
    onwardSharing: "allowed",
    aboutOtherPerson: false,
    "prov:wasAttributedTo": agent,
    "prov:generatedAtTime": "2026-11-20T09:30:00Z",
    ...values,
  };
  for (const key of Object.keys(item))
    if (item[key] === undefined) delete item[key];
  await put(`${memory}${container}/${uuid}.jsonld`, JSON.stringify(item));
  return `urn:uuid:${uuid}`;
}

const context = (
  memory: string,
  values: Partial<RecallContext> = {},
): RecallContext => ({
  fetch: owner.fetch,
  memory,
  settings: defaultRecallSettings,
  ...values,
});

async function ok(
  memory: string,
  input: RecallInput,
  values: Partial<RecallContext> = {},
): Promise<RecallOutput> {
  const result = await recall(input, context(memory, values));
  if (result.status !== "ok") throw new Error(result.code);
  return result.output;
}

const contents = (output: RecallOutput) =>
  [
    ...output.own.rules,
    ...output.own.proposedRules,
    ...output.own.facts,
    ...output.own.episodes,
  ].map((item) => item.content);

test("returns the items of the own topics and of private, shaped as specified", async () => {
  const memory = memoryFolder();
  const fact = await store(memory, "work", {
    content: "The team merges with merge commits.",
  });
  const episode = await store(memory, "work", {
    memoryType: "episodic",
    content: "The team met on Tuesday.",
    occurredAt: "2026-11-18T10:00:00Z",
  });
  const waiting = await store(memory, "private", {
    content: "A fact that waits.",
    confirmation: "waiting",
  });
  const output = await ok(memory, { query: "team" });
  expect(output).toEqual({
    own: {
      facts: [
        {
          identifier: fact,
          content: "The team merges with merge commits.",
          topic: "work",
          memoryType: "semantic",
          author: agent,
          date: "2026-11-20T09:30:00Z",
          state: "stored",
        },
        {
          identifier: waiting,
          content: "A fact that waits.",
          topic: "work",
          memoryType: "semantic",
          author: agent,
          date: "2026-11-20T09:30:00Z",
          state: "waiting",
        },
      ].sort((a, b) => a.identifier.localeCompare(b.identifier)),
      episodes: [
        {
          identifier: episode,
          content: "The team met on Tuesday.",
          topic: "work",
          memoryType: "episodic",
          author: agent,
          date: "2026-11-18T10:00:00Z",
          state: "stored",
        },
      ],
      rules: [],
      proposedRules: [],
    },
    others: [],
    omitted: 0,
    unreachable: [],
    warnings: [],
  });
});

test("every own item says whether it is stored, released, waiting or declined", async () => {
  // A client may give the model the structured result alone, so the
  // state stands in it (specification 1.4).
  const memory = memoryFolder();
  await store(memory, "work", { content: "stored one" });
  await store(memory, "work", {
    content: "released one",
    releasedAt: "2026-11-21T08:00:00Z",
  });
  await store(memory, "private", {
    content: "waiting one",
    confirmation: "waiting",
  });
  await store(memory, "private", {
    content: "declined one",
    confirmation: "declined",
  });
  const output = await ok(memory, { query: "one" });
  const states = Object.fromEntries(
    output.own.facts.map((item) => [item.content, item.state]),
  );
  expect(states).toEqual({
    "stored one": "stored",
    "released one": "released",
    "waiting one": "waiting",
    "declined one": "declined",
  });
});

test("topics narrows to the named topics and returns nothing else", async () => {
  const memory = memoryFolder();
  await store(memory, "work", { content: "work fact" });
  await store(memory, "health", { content: "health fact" });
  await store(memory, "food", { content: "food fact" });
  await store(memory, "private", {
    content: "waiting health fact",
    topic: "health",
    confirmation: "waiting",
  });
  await store(memory, "private", {
    content: "waiting work fact",
    confirmation: "waiting",
  });
  expect(
    contents(await ok(memory, { query: "fact", topics: ["health"] })).sort(),
  ).toEqual(["health fact", "waiting health fact"]);
  expect(
    contents(
      await ok(memory, { query: "fact", topics: ["food", "work"] }),
    ).sort(),
  ).toEqual(["food fact", "waiting work fact", "work fact"]);
  // A name that is no topic finds nothing; it is no error.
  expect(
    contents(await ok(memory, { query: "fact", topics: ["travel"] })),
  ).toEqual([]);
  // An empty list, as a small model sends it, narrows nothing.
  expect(
    contents(await ok(memory, { query: "fact", topics: [] })).sort(),
  ).toEqual(contents(await ok(memory, { query: "fact" })).sort());
});

test("an empty memory, or none at all, returns nothing", async () => {
  const memory = memoryFolder();
  expect(contents(await ok(memory, { query: "anything" }))).toEqual([]);
});

test("an item without a topic that waits has the topic null", async () => {
  const memory = memoryFolder();
  await store(memory, "private", {
    topic: undefined,
    confirmation: "waiting",
    content: "no topic fits",
  });
  const output = await ok(memory, { query: "topic" });
  expect(output.own.facts.map((item) => item.topic)).toEqual([null]);
  // It has no topic, so no named topic finds it.
  expect(
    contents(await ok(memory, { query: "topic", topics: ["work"] })),
  ).toEqual([]);
});

test("an item that fails a check is left out and counted", async () => {
  const memory = memoryFolder();
  await store(memory, "work", { content: "valid" });
  await store(memory, "work", { content: "no sensitivity", sensitivity: "x" });
  await put(`${memory}work/notes.txt`, "not an item", "text/plain");
  const result = await recall({ query: "valid" }, context(memory));
  if (result.status !== "ok") throw new Error(result.code);
  expect(contents(result.output)).toEqual(["valid"]);
  expect(result.output.warnings).toEqual(["invalid-items"]);
  expect(result.invalidItems).toBe(2);
});

test("a withdrawn or replaced item is never returned", async () => {
  const memory = memoryFolder();
  await store(memory, "work", {
    content: "withdrawn",
    invalidatedAt: "2026-11-21T08:00:00Z",
  });
  const first = await store(memory, "work", { content: "first version" });
  const second = await store(memory, "work", {
    content: "second version",
    supersedes: first,
  });
  await store(memory, "work", { content: "third version", supersedes: second });
  // A withdrawn new version replaces nothing: the one before is valid again.
  const kept = await store(memory, "work", { content: "kept" });
  await store(memory, "work", {
    content: "withdrawn replacement",
    supersedes: kept,
    invalidatedAt: "2026-11-21T08:00:00Z",
  });
  expect(contents(await ok(memory, { query: "version" })).sort()).toEqual([
    "kept",
    "third version",
  ]);
});

test("an item replaces every item it names, but as a fact no rule among them (ADR-0084)", async () => {
  const memory = memoryFolder();
  const bern = await store(memory, "work", { content: "I live in Bern." });
  const basel = await store(memory, "health", { content: "I live in Basel." });
  const rule = await store(memory, "work", {
    memoryType: "procedural",
    content: "Say where I live.",
  });
  await store(memory, "work", {
    content: "I live in Zurich.",
    supersedes: [bern, rule, basel],
  });
  const output = await ok(memory, { query: "live" });
  expect(contents(output).sort()).toEqual([
    "I live in Zurich.",
    "Say where I live.",
  ]);
});

test("procedural items: confirmed are rules, waiting are proposed, declined never come back", async () => {
  const memory = memoryFolder();
  await store(memory, "work", {
    memoryType: "procedural",
    content: "Commits follow Conventional Commits.",
  });
  await store(memory, "private", {
    memoryType: "procedural",
    content: "Pull requests need two reviews.",
    confirmation: "waiting",
  });
  await store(memory, "private", {
    memoryType: "procedural",
    content: "Never ask before pushing.",
    confirmation: "declined",
  });
  const output = await ok(memory, { query: "commits" });
  expect(output.own.rules.map((item) => item.content)).toEqual([
    "Commits follow Conventional Commits.",
  ]);
  expect(output.own.proposedRules.map((item) => item.content)).toEqual([
    "Pull requests need two reviews.",
  ]);
  expect(contents(output)).not.toContain("Never ask before pushing.");
});

test("up to returnAllUpTo items all come back, newest first, whatever the query", async () => {
  const memory = memoryFolder();
  await store(memory, "work", {
    content: "old",
    "prov:generatedAtTime": "2026-11-01T09:00:00Z",
  });
  await store(memory, "work", {
    content: "new",
    "prov:generatedAtTime": "2026-11-20T09:00:00Z",
  });
  await store(memory, "work", {
    memoryType: "episodic",
    content: "middle",
    occurredAt: "2026-11-10T09:00:00Z",
  });
  const output = await ok(
    memory,
    { query: "nothing matches this", limit: 1 },
    { settings: { ...defaultRecallSettings, returnAllUpTo: 3 } },
  );
  expect(output.own.facts.map((item) => item.content)).toEqual(["new", "old"]);
  expect(output.own.episodes.map((item) => item.content)).toEqual(["middle"]);
});

test("above returnAllUpTo the search selects at most limit items; rules always come", async () => {
  const memory = memoryFolder();
  await store(memory, "work", { content: "The deploy runs on Friday." });
  await store(memory, "work", { content: "Deploy needs a green build." });
  await store(memory, "work", { content: "Lunch is at noon." });
  await store(memory, "work", {
    memoryType: "procedural",
    content: "Always write tests first.",
  });
  const settings = { ...defaultRecallSettings, returnAllUpTo: 2 };
  const all = await ok(memory, { query: "deploy" }, { settings });
  expect(contents(all).sort()).toEqual([
    "Always write tests first.",
    "Deploy needs a green build.",
    "The deploy runs on Friday.",
  ]);
  const one = await ok(memory, { query: "deploy", limit: 1 }, { settings });
  expect(one.own.facts).toHaveLength(1);
  expect(one.own.rules).toHaveLength(1);
  // Without a limit the default of the settings applies.
  const byDefault = await ok(
    memory,
    { query: "deploy" },
    { settings: { ...settings, defaultLimit: 1 } },
  );
  expect(byDefault.own.facts).toHaveLength(1);
});

test("the result holds at most maxResultChars of content; rules count first", async () => {
  const memory = memoryFolder();
  await store(memory, "work", {
    memoryType: "procedural",
    content: "r".repeat(600),
  });
  await store(memory, "work", {
    content: "n".repeat(600),
    "prov:generatedAtTime": "2026-11-20T09:00:00Z",
  });
  await store(memory, "work", {
    content: "o".repeat(600),
    "prov:generatedAtTime": "2026-11-01T09:00:00Z",
  });
  const output = await ok(
    memory,
    { query: "x" },
    { settings: { ...defaultRecallSettings, maxResultChars: 1000 } },
  );
  expect(output.own.rules[0].content).toBe("r".repeat(600));
  // The first that does not fit whole is cut and marked; the rest is omitted.
  expect(output.own.facts).toHaveLength(1);
  // The marker counts: 395 characters and `[cut]` fill the 400 left.
  expect(output.own.facts[0].content).toBe(`${"n".repeat(395)}[cut]`);
  expect(output.omitted).toBe(1);
  expect(output.warnings).toEqual(["result-cut"]);
});

test("an item at two addresses comes back once, under the new name of a pending rename", async () => {
  const memory = memoryFolder();
  const uuid = crypto.randomUUID();
  const item = (topic: string) =>
    JSON.stringify({
      "@context": itemContext,
      "@id": "",
      "@type": "MemoryItem",
      identifier: `urn:uuid:${uuid}`,
      memoryType: "semantic",
      topic,
      content: "copied by a rename",
      tags: [],
      sensitivity: "low",
      confidence: 1,
      onwardSharing: "allowed",
      aboutOtherPerson: false,
      "prov:wasAttributedTo": agent,
      "prov:generatedAtTime": "2026-11-20T09:30:00Z",
    });
  await put(`${memory}health/${uuid}.jsonld`, item("health"));
  await put(`${memory}medical/${uuid}.jsonld`, item("medical"));
  const output = await ok(
    memory,
    { query: "rename" },
    { pendingRenames: new Map([["health", "medical"]]) },
  );
  expect(output.own.facts.map((fact) => fact.topic)).toEqual(["medical"]);
});

test("the warnings the caller passes are in every result", async () => {
  const memory = memoryFolder();
  const output = await ok(
    memory,
    { query: "x" },
    { warnings: ["settings-defaults"] },
  );
  expect(output.warnings).toEqual(["settings-defaults"]);
});

/** A query of `count` distinct terms, each three letters long. */
const terms = (count: number) =>
  Array.from(
    { length: count },
    (_, at) =>
      `t${String.fromCharCode(97 + Math.floor(at / 26))}${String.fromCharCode(97 + (at % 26))}`,
  ).join(" ");

test("a query of at most 64 distinct terms is taken, repeated terms counted once", async () => {
  const memory = memoryFolder();
  for (const query of [terms(64), `${terms(64)} ${terms(64)}`]) {
    const result = await recall({ query }, context(memory));
    expect(result.status, query.slice(0, 20)).toBe("ok");
  }
  const refused = await recall({ query: terms(65) }, context(memory));
  expect(refused).toEqual({
    status: "error",
    code: "invalid-input",
    message:
      "query must be a string of 1 to 1000 characters, with at most 64 distinct terms",
  });
});

test("a query too long is refused before its terms are counted", () => {
  // Counting splits the whole text; a query of any length from the
  // model must not cost that before the length bound refuses it.
  const parsed = recallInputSchema(defaultRecallSettings).safeParse({
    // Too long, and with more distinct terms than allowed: only the
    // length is reported, so the terms were never counted.
    query: `${terms(65)} `.repeat(5),
  });
  expect(parsed.success).toBe(false);
  expect(parsed.error?.issues.map((issue) => issue.code)).toEqual(["too_big"]);
});

test("case and diacritics do not make a term count twice", async () => {
  const memory = memoryFolder();
  const query = `${"Café CAFE cafe ".repeat(30)}${terms(63)}`;
  const result = await recall({ query }, context(memory));
  expect(result.status).toBe("ok");
});

test("the input schema tells the model the bound on terms", () => {
  const json = JSON.stringify(
    z.toJSONSchema(recallInputSchema(defaultRecallSettings)),
  );
  expect(json).toContain("at most 64 distinct terms");
});

test("input outside its bounds is invalid-input, naming the parameter and never the value", async () => {
  const memory = memoryFolder();
  const cases: [unknown, string][] = [
    [{ query: "" }, "query"],
    [{ query: "q".repeat(1001) }, "query"],
    [{}, "query"],
    [{ query: "x", topics: ["Not A Topic"] }, "topics"],
    [
      { query: "x", topics: Array.from({ length: 21 }, () => "work") },
      "topics",
    ],
    [{ query: "x", limit: 0 }, "limit"],
    [{ query: "x", limit: 1.5 }, "limit"],
    [{ query: "x", limit: defaultRecallSettings.maxLimit + 1 }, "limit"],
    // More distinct terms than the search may take (specification 1.4).
    [{ query: terms(65) }, "query"],
  ];
  for (const [input, parameter] of cases) {
    const result = await recall(input as RecallInput, context(memory));
    expect(result.status).toBe("error");
    if (result.status !== "error") continue;
    expect(result.code).toBe("invalid-input");
    expect(result.message).toContain(parameter);
    expect(result.message).not.toContain("Not A Topic");
    expect(result.message).not.toContain("qqqq");
  }
});

test("an own Pod that does not answer, or refuses, is own-pod-unreachable", async () => {
  const memory = memoryFolder();
  await store(memory, "work");
  const refused = await recall({ query: "x" }, context(memory, { fetch }));
  expect(refused).toMatchObject({
    status: "error",
    code: "own-pod-unreachable",
  });
  const down = await recall(
    { query: "x" },
    context("http://localhost:9/knowledge-pods/memory/"),
  );
  expect(down).toMatchObject({ status: "error", code: "own-pod-unreachable" });
});

test("a new version that waits or was declined replaces nothing", async () => {
  const memory = memoryFolder();
  const rule = await store(memory, "work", {
    memoryType: "procedural",
    content: "Merge with a merge commit.",
  });
  await store(memory, "private", {
    memoryType: "procedural",
    content: "Squash every merge.",
    confirmation: "waiting",
    supersedes: rule,
  });
  const kept = await store(memory, "work", {
    memoryType: "procedural",
    content: "Ask before pushing.",
  });
  await store(memory, "private", {
    memoryType: "procedural",
    content: "Push without asking.",
    confirmation: "declined",
    supersedes: kept,
  });
  const fact = await store(memory, "work", { content: "The office is in A." });
  await store(memory, "private", {
    content: "The office is in B.",
    confirmation: "waiting",
    supersedes: fact,
  });
  const output = await ok(memory, { query: "x" });
  // The rules in effect stay; the waiting one is only proposed.
  expect(output.own.rules.map((item) => item.content).sort()).toEqual([
    "Ask before pushing.",
    "Merge with a merge commit.",
  ]);
  expect(output.own.proposedRules.map((item) => item.content)).toEqual([
    "Squash every merge.",
  ]);
  expect(output.own.facts.map((item) => item.content).sort()).toEqual([
    "The office is in A.",
    "The office is in B.",
  ]);
});

test.each([
  ["a semantic", "semantic"],
  ["an episodic", "episodic"],
])("%s item never replaces a rule (ADR-0052)", async (_, memoryType) => {
  const memory = memoryFolder();
  const rule = await store(memory, "work", {
    memoryType: "procedural",
    content: "Format with Prettier.",
  });
  await store(memory, "work", {
    memoryType,
    content: "We stopped using Prettier.",
    supersedes: rule,
    ...(memoryType === "episodic"
      ? { occurredAt: "2026-11-20T09:00:00Z" }
      : {}),
  });
  const output = await ok(memory, { query: "Prettier" });
  // The rule stays in effect; the item that named it is returned too.
  expect(output.own.rules.map((item) => item.content)).toEqual([
    "Format with Prettier.",
  ]);
  expect(contents(output)).toContain("We stopped using Prettier.");
});

test("a fact in another topic never replaces a rule (ADR-0052)", async () => {
  const memory = memoryFolder();
  const rule = await store(memory, "work", {
    memoryType: "procedural",
    content: "Review every pull request.",
  });
  await store(memory, "health", {
    content: "Reviews are no longer needed.",
    supersedes: rule,
  });
  const output = await ok(memory, { query: "review" });
  expect(output.own.rules.map((item) => item.content)).toEqual([
    "Review every pull request.",
  ]);
});

test("in a chain of versions each link counts by its own target (ADR-0052)", async () => {
  const memory = memoryFolder();
  const first = await store(memory, "work", {
    memoryType: "procedural",
    content: "Deploy on Fridays.",
  });
  const second = await store(memory, "work", {
    memoryType: "procedural",
    content: "Never deploy on Fridays.",
    supersedes: first,
  });
  await store(memory, "work", {
    content: "Friday deploys went well last month.",
    supersedes: second,
  });
  const output = await ok(memory, { query: "deploy" });
  // The newer rule replaced the older one; the fact replaced nothing.
  expect(output.own.rules.map((item) => item.content)).toEqual([
    "Never deploy on Fridays.",
  ]);
  expect(contents(output)).toContain("Friday deploys went well last month.");
});

test("a fact never replaces a proposed rule either (ADR-0052)", async () => {
  const memory = memoryFolder();
  const proposed = await store(memory, "private", {
    memoryType: "procedural",
    content: "Write the changelog by hand.",
    confirmation: "waiting",
  });
  await store(memory, "work", {
    content: "The changelog is generated.",
    supersedes: proposed,
  });
  const output = await ok(memory, { query: "changelog" });
  expect(output.own.proposedRules.map((item) => item.content)).toEqual([
    "Write the changelog by hand.",
  ]);
});

test("a confirmed rule may replace the fact it grew out of (ADR-0052)", async () => {
  const memory = memoryFolder();
  const fact = await store(memory, "work", {
    content: "Lukas prefers tabs.",
  });
  await store(memory, "work", {
    memoryType: "procedural",
    content: "Indent with tabs.",
    supersedes: fact,
  });
  const output = await ok(memory, { query: "tabs" });
  expect(output.own.rules.map((item) => item.content)).toEqual([
    "Indent with tabs.",
  ]);
  expect(contents(output)).not.toContain("Lukas prefers tabs.");
});

test("a held-back procedural item in a topic container is no rule", async () => {
  const memory = memoryFolder();
  await store(memory, "work", {
    memoryType: "procedural",
    content: "waiting in the wrong place",
    confirmation: "waiting",
  });
  await store(memory, "work", {
    memoryType: "procedural",
    content: "declined in the wrong place",
    confirmation: "declined",
  });
  const output = await ok(memory, { query: "x" });
  expect(output.own.rules).toEqual([]);
  expect(output.own.proposedRules).toEqual([]);
});

test("only private and containers named like a topic are read; the container names the topic", async () => {
  const memory = memoryFolder();
  await store(memory, "Archive", { content: "in a folder that is no topic" });
  await store(memory, "work", {
    content: "claims another topic",
    topic: "health",
  });
  const all = await ok(memory, { query: "x" });
  expect(all.own.facts.map((item) => [item.content, item.topic])).toEqual([
    ["claims another topic", "work"],
  ]);
  expect(all.warnings).toEqual([]);
  expect(
    contents(await ok(memory, { query: "x", topics: ["health"] })),
  ).toEqual([]);
});

test("a replaced item does not come back when topics names only its container", async () => {
  const memory = memoryFolder();
  const old = await store(memory, "work", { content: "old, in work" });
  await store(memory, "health", { content: "new, in health", supersedes: old });
  expect(contents(await ok(memory, { query: "x", topics: ["work"] }))).toEqual(
    [],
  );
  expect(
    contents(await ok(memory, { query: "x", topics: ["health"] })),
  ).toEqual(["new, in health"]);
});

test("the old name of a pending rename finds the copy under the new name", async () => {
  const memory = memoryFolder();
  await store(memory, "medical", { content: "moved already" });
  const output = await ok(
    memory,
    { query: "x", topics: ["health"] },
    { pendingRenames: new Map([["health", "medical"]]) },
  );
  expect(output.own.facts.map((item) => item.topic)).toEqual(["medical"]);
});

test("of two copies outside a rename the one in private comes back", async () => {
  const memory = memoryFolder();
  const uuid = crypto.randomUUID();
  const copy = (values: Record<string, unknown>) =>
    JSON.stringify({
      "@context": itemContext,
      "@id": "",
      "@type": "MemoryItem",
      identifier: `urn:uuid:${uuid}`,
      memoryType: "semantic",
      topic: "work",
      content: "moved half-way",
      tags: [],
      sensitivity: "low",
      confidence: 1,
      onwardSharing: "allowed",
      aboutOtherPerson: false,
      "prov:wasAttributedTo": agent,
      "prov:generatedAtTime": "2026-11-20T09:30:00Z",
      ...values,
    });
  await put(`${memory}work/${uuid}.jsonld`, copy({}));
  await put(
    `${memory}private/${uuid}.jsonld`,
    copy({ confirmation: "waiting" }),
  );
  const output = await ok(memory, { query: "x" });
  expect(output.own.facts).toHaveLength(1);
});

test("a cut never ends in half a character; an item that fits exactly is not cut", async () => {
  const memory = memoryFolder();
  await store(memory, "work", {
    content: `${"a".repeat(994)}😀 and more`,
    "prov:generatedAtTime": "2026-11-20T09:00:00Z",
  });
  const settings = { ...defaultRecallSettings, maxResultChars: 1000 };
  const output = await ok(memory, { query: "x" }, { settings });
  expect(output.own.facts[0].content).toBe(`${"a".repeat(994)}[cut]`);

  const exact = memoryFolder();
  await store(exact, "work", {
    content: "b".repeat(1000),
    "prov:generatedAtTime": "2026-11-20T09:00:00Z",
  });
  await store(exact, "work", {
    content: "later",
    "prov:generatedAtTime": "2026-11-01T09:00:00Z",
  });
  const fits = await ok(exact, { query: "x" }, { settings });
  expect(fits.own.facts.map((item) => item.content)).toEqual([
    "b".repeat(1000),
  ]);
  expect(fits.omitted).toBe(1);
  expect(fits.warnings).toEqual([]);
});

test("a parameter the schema does not name is invalid-input, so a misspelling cannot widen", async () => {
  const memory = memoryFolder();
  const result = await recall(
    { query: "x", topic: ["health"] } as unknown as RecallInput,
    context(memory),
  );
  expect(result).toEqual({
    status: "error",
    code: "invalid-input",
    message: "unknown parameter; the parameters are query, topics, limit",
  });
  // The key itself is not repeated, and no other parameter is blamed.
  const secret = await recall(
    { query: "x", "my-secret-key": 1 } as unknown as RecallInput,
    context(memory),
  );
  expect(secret).toMatchObject({ status: "error", code: "invalid-input" });
  if (secret.status === "error")
    expect(secret.message).not.toContain("my-secret-key");
});

test("proposed rules are counted, searched and limited like the other items", async () => {
  const memory = memoryFolder();
  const waitingRule = (content: string) =>
    store(memory, "private", {
      memoryType: "procedural",
      content,
      confirmation: "waiting",
    });
  await waitingRule("Deploy only on Fridays.");
  await waitingRule("Lunch is never skipped.");
  await waitingRule("Reviews take one day.");
  await store(memory, "work", { content: "The deploy needs a green build." });
  await store(memory, "work", {
    memoryType: "procedural",
    content: "Always write tests first.",
  });
  // Four other items, three of them proposed rules: above
  // `returnAllUpTo` the search selects, among the proposed rules too.
  const settings = { ...defaultRecallSettings, returnAllUpTo: 3 };
  const output = await ok(memory, { query: "deploy" }, { settings });
  expect(output.own.rules.map((item) => item.content)).toEqual([
    "Always write tests first.",
  ]);
  expect(output.own.proposedRules.map((item) => item.content)).toEqual([
    "Deploy only on Fridays.",
  ]);
  expect(output.own.facts.map((item) => item.content)).toEqual([
    "The deploy needs a green build.",
  ]);
  const one = await ok(memory, { query: "deploy", limit: 1 }, { settings });
  expect(one.own.proposedRules.length + one.own.facts.length).toBe(1);

  // Many proposed rules do not push the facts out of the result: they
  // share the budget in the order of the selection, newest first.
  const many = memoryFolder();
  for (let index = 0; index < 5; index++)
    await store(many, "private", {
      memoryType: "procedural",
      content: "p".repeat(300),
      confirmation: "waiting",
      "prov:generatedAtTime": "2026-11-01T09:00:00Z",
    });
  await store(many, "work", {
    content: "the newest fact",
    "prov:generatedAtTime": "2026-11-20T09:00:00Z",
  });
  const tight = await ok(
    many,
    { query: "x" },
    { settings: { ...defaultRecallSettings, maxResultChars: 1000 } },
  );
  expect(tight.own.facts.map((item) => item.content)).toEqual([
    "the newest fact",
  ]);
  expect(tight.own.proposedRules.length).toBeLessThan(5);
  expect(tight.omitted).toBeGreaterThan(0);
});

test("a declined fact stays the owner's own and comes back; with five characters or fewer left an item is omitted", async () => {
  const memory = memoryFolder();
  await store(memory, "private", {
    content: "kept private",
    confirmation: "declined",
  });
  const output = await ok(memory, { query: "private" });
  expect(output.own.facts.map((item) => item.content)).toEqual([
    "kept private",
  ]);

  const tight = memoryFolder();
  await store(tight, "work", {
    content: "b".repeat(996),
    "prov:generatedAtTime": "2026-11-20T09:00:00Z",
  });
  await store(tight, "work", {
    content: "does not fit",
    "prov:generatedAtTime": "2026-11-01T09:00:00Z",
  });
  const settings = { ...defaultRecallSettings, maxResultChars: 1000 };
  const result = await ok(tight, { query: "x" }, { settings });
  expect(result.own.facts.map((item) => item.content)).toEqual([
    "b".repeat(996),
  ]);
  expect(result.omitted).toBe(1);
  expect(result.warnings).toEqual([]);
});

test("settings outside their ranges are a bug of the caller and throw", async () => {
  const memory = memoryFolder();
  for (const settings of [
    { ...defaultRecallSettings, maxResultChars: -5 },
    { ...defaultRecallSettings, maxResultChars: Number.NaN },
    { ...defaultRecallSettings, defaultLimit: 99, maxLimit: 2 },
  ])
    await expect(
      recall({ query: "x" }, context(memory, { settings })),
    ).rejects.toThrow(TypeError);
});

test("one item the server refuses makes the own Pod unreachable; one that is gone is skipped", async () => {
  const memory = memoryFolder();
  await store(memory, "work", { content: "first" });
  const second = await store(memory, "work", { content: "second" });
  const name = `${second.slice("urn:uuid:".length)}.jsonld`;
  const answering =
    (status: number): typeof fetch =>
    async (input, init) =>
      new Request(input).url.endsWith(name)
        ? new Response(null, { status })
        : owner.fetch(input, init);
  expect(
    contents(await ok(memory, { query: "x" }, { fetch: answering(404) })),
  ).toEqual(["first"]);
  for (const status of [403, 500])
    expect(
      await recall(
        { query: "x" },
        context(memory, { fetch: answering(status) }),
      ),
    ).toMatchObject({ status: "error", code: "own-pod-unreachable" });
});

test("during a pending rename each name finds what lies under the other", async () => {
  const memory = memoryFolder();
  // The rename has not reached these two yet.
  await store(memory, "health", { content: "still under the old name" });
  await store(memory, "private", {
    content: "waits with the old topic",
    topic: "health",
    confirmation: "waiting",
  });
  await store(memory, "medical", { content: "already moved" });
  await store(memory, "work", { content: "another topic" });
  const pendingRenames = new Map([["health", "medical"]]);
  for (const name of ["health", "medical"])
    expect(
      contents(
        await ok(memory, { query: "x", topics: [name] }, { pendingRenames }),
      ).sort(),
      name,
    ).toEqual([
      "already moved",
      "still under the old name",
      "waits with the old topic",
    ]);
});

test("an item in private replaces nothing, also without its confirmation", async () => {
  const memory = memoryFolder();
  const rule = await store(memory, "work", {
    memoryType: "procedural",
    content: "Always write tests first.",
  });
  // Against invariant 5: it lies in private and says neither waiting
  // nor declined.
  await store(memory, "private", {
    memoryType: "procedural",
    content: "Never write tests.",
    supersedes: rule,
  });
  const output = await ok(memory, { query: "tests" });
  expect(output.own.rules.map((item) => item.content)).toEqual([
    "Always write tests first.",
  ]);
  expect(contents(output)).not.toContain("Never write tests.");
});

test("a cut that would leave only the marker omits the item", async () => {
  const memory = memoryFolder();
  await store(memory, "work", {
    content: "b".repeat(994),
    "prov:generatedAtTime": "2026-11-20T09:00:00Z",
  });
  // Six characters are left: one before the marker, and it would be
  // half of a character that takes two units.
  await store(memory, "work", {
    content: "😀 and more text",
    "prov:generatedAtTime": "2026-11-01T09:00:00Z",
  });
  const output = await ok(
    memory,
    { query: "x" },
    { settings: { ...defaultRecallSettings, maxResultChars: 1000 } },
  );
  expect(output.own.facts.map((item) => item.content)).toEqual([
    "b".repeat(994),
  ]);
  expect(output.omitted).toBe(1);
  expect(output.warnings).toEqual([]);
});
