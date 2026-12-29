// The confirmation question over MCP elicitation, and the lines of its
// answers (task 3.4; specification 1.4, "The confirmation question",
// "remember", "promote").
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  ElicitRequestSchema,
  type ElicitRequest,
} from "@modelcontextprotocol/sdk/types.js";
import {
  defaultRecallSettings,
  type Answer,
  type Asking,
  type PromoteOutput,
  type RememberResult,
} from "@knowledge-pods/memory";
import { describe, expect, it } from "vitest";
import {
  createMemoryServer,
  questionTimeoutMs,
  type MemoryServerOptions,
} from "./server.js";

async function connect(
  options: Partial<MemoryServerOptions>,
  answer?: (request: ElicitRequest) => Answer | Promise<Answer>,
  name = "test",
) {
  const server = createMemoryServer({
    remember: () => Promise.reject(new Error("not expected")),
    recall: () => Promise.reject(new Error("not expected")),
    promote: () => Promise.reject(new Error("not expected")),
    recallSettings: defaultRecallSettings,
    startWarnings: [],
    ...options,
  });
  const client = new Client(
    { name, version: "0.0.0" },
    answer === undefined ? {} : { capabilities: { elicitation: {} } },
  );
  if (answer !== undefined)
    client.setRequestHandler(ElicitRequestSchema, (request) => answer(request));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  await client.listTools();
  return client;
}

const question = {
  message: "Your agent wants to store 2 item(s) ...",
  requestedSchema: {
    type: "object" as const,
    properties: {
      item1: {
        type: "string" as const,
        enum: ["release", "keep private"],
        title: "A",
      },
      item2: {
        type: "string" as const,
        enum: ["release", "keep private"],
        title: "B",
      },
    },
    required: ["item1", "item2"],
  },
};

const fact = {
  identifier: "urn:uuid:5f0c9b1e-7a24-4d83-b6f1-2e8a4c7d9035",
  content: "The release is planned for 3 March.",
  memoryType: "semantic" as const,
  topic: "work",
  outcome: "added" as const,
  state: "stored" as const,
  replaces: null,
  proposedTopic: null,
  reasons: ["sensitivity"],
  uncertain: null,
  answer: null,
};

const remembering =
  (facts: object[]): MemoryServerOptions["remember"] =>
  () =>
    Promise.resolve({
      status: "ok",
      facts,
      asked: true,
      warnings: [],
    } as RememberResult);

const text = (result: unknown) =>
  (result as { content: { text: string }[] }).content
    .map((b) => b.text)
    .join("\n");

describe("asking over elicitation", () => {
  it("asks nothing of a client that did not declare elicitation", async () => {
    let given: Asking | undefined | null = null;
    const client = await connect({
      remember: (_, asking) => {
        given = asking;
        return remembering([fact])("");
      },
    });
    await client.callTool({
      name: "remember",
      arguments: { content: fact.content },
    });

    expect(given).toBeUndefined();
  });

  it("sends the question in form mode and returns the answer as given, a partial one too", async () => {
    const requests: ElicitRequest["params"][] = [];
    let answered: Answer | undefined;
    let signal: AbortSignal | undefined;
    const client = await connect(
      {
        remember: async (_, asking) => {
          signal = asking?.signal;
          answered = await asking?.ask(question);
          return remembering([fact])("");
        },
      },
      (request) => {
        requests.push(request.params);
        return { action: "accept", content: { item1: "release" } };
      },
    );
    await client.callTool({
      name: "remember",
      arguments: { content: fact.content },
    });

    expect(requests).toEqual([{ mode: "form", ...question }]);
    expect(answered).toEqual({
      action: "accept",
      content: { item1: "release" },
    });
    expect(signal).toBeInstanceOf(AbortSignal);
  });

  it("knows our own app, which shows a note whole, from other clients (#308)", async () => {
    for (const [name, whole] of [
      ["knowledge-pods-app", true],
      ["claude-code", false],
    ] as const) {
      const given: (Asking | undefined)[] = [];
      const client = await connect(
        {
          remember: (_, asking) => {
            given.push(asking);
            return remembering([fact])("");
          },
        },
        () => ({ action: "decline" }),
        name,
      );
      await client.callTool({
        name: "remember",
        arguments: { content: fact.content },
      });
      expect(given.map((asking) => asking?.showsWhole)).toEqual([whole]);
    }
  });

  it("asks for promote as well", async () => {
    let answered: Answer | undefined;
    const client = await connect(
      {
        promote: async (_, asking) => {
          answered = await asking?.ask(question);
          return {
            status: "ok",
            output: {
              identifier: fact.identifier,
              topic: "product",
              state: "waiting",
              asked: true,
              outcome: "moved",
              existing: null,
              warnings: [],
              answer: null,
            },
          };
        },
      },
      () => ({ action: "decline" }),
    );
    await client.callTool({
      name: "promote",
      arguments: { item: fact.identifier, target: "product" },
    });

    expect(answered).toEqual({ action: "decline" });
  });

  it("rejects the ask when the client fails to answer", async () => {
    let failed = false;
    const client = await connect(
      {
        remember: async (_, asking) => {
          await asking?.ask(question).catch(() => {
            failed = true;
          });
          return remembering([fact])("");
        },
      },
      () => Promise.reject(new Error("no person")),
    );
    await client.callTool({
      name: "remember",
      arguments: { content: fact.content },
    });

    expect(failed).toBe(true);
  });

  it("waits at most 10 minutes for the answer", () => {
    expect(questionTimeoutMs).toBe(10 * 60_000);
  });
});

const existing = {
  identifier: "urn:uuid:8c1f0a2b-1d3e-4f5a-9b6c-7d8e9f0a1b2c",
  content: "The release is on 3 March.",
  state: "stored" as const,
  newer: false,
};

describe("the lines of the answers", () => {
  it.each<[string, object, string]>([
    [
      "released",
      { state: "released", answer: "released" },
      'Stored (work, semantic), released: "The release is planned for 3 March."',
    ],
    [
      "released, replacing",
      {
        state: "released",
        answer: "released",
        outcome: "replaced",
        replaces: "urn:uuid:8c1f0a2b-1d3e-4f5a-9b6c-7d8e9f0a1b2c",
      },
      'Stored (work, semantic), replacing an earlier item, released: "The release is planned for 3 March."',
    ],
    [
      "adopted",
      { state: "stored", answer: "adopted", memoryType: "procedural" },
      'Stored (work, procedural), adopted as a rule: "The release is planned for 3 March."',
    ],
    [
      "released meanwhile",
      { state: "released", answer: "released-meanwhile" },
      'Stored (work, semantic): "The release is planned for 3 March." - released in the owner tool meanwhile.',
    ],
    [
      "filed meanwhile",
      { state: "stored", topic: "food", answer: "filed-meanwhile" },
      'Stored (food, semantic): "The release is planned for 3 March." - filed in the owner tool meanwhile.',
    ],
    [
      "declined meanwhile",
      { state: "declined", answer: "declined-meanwhile" },
      'Stored (work, semantic): "The release is planned for 3 March." - declined in the owner tool meanwhile.',
    ],
    [
      "changed meanwhile",
      { state: "waiting", answer: "changed-meanwhile" },
      'Stored (work, semantic): "The release is planned for 3 March." - changed in the owner tool meanwhile; still waiting for your confirmation in the owner tool.',
    ],
    [
      "gone",
      { state: "waiting", answer: "gone" },
      'Stored (work, semantic): "The release is planned for 3 March." - deleted or withdrawn in the owner tool meanwhile.',
    ],
    [
      "kept waiting",
      { state: "waiting" },
      'Stored (work, semantic): "The release is planned for 3 March." - waiting for your confirmation in the owner tool.',
    ],
  ])("renders a fact %s", async (_, change, expected) => {
    const client = await connect({
      remember: remembering([{ ...fact, ...change }]),
    });
    const result = await client.callTool({
      name: "remember",
      arguments: { content: fact.content },
    });

    expect(text(result)).toBe(expected);
    const [structured] = (
      result.structuredContent as { facts: Record<string, unknown>[] }
    ).facts;
    expect(structured).not.toHaveProperty("answer");
    expect(structured?.note).toBe(
      expected
        .replace(/: "The release is planned for 3 March\."/, "")
        .replace(/(?<![.])$/, "."),
    );
    expect(structured?.reasons).toEqual(["sensitivity"]);
  });

  it.each<[string, Partial<PromoteOutput>, string]>([
    [
      "released",
      { state: "released", answer: "released" },
      "Filed under product and released.",
    ],
    [
      "released into a topic without readers",
      { state: "stored", answer: null },
      "Filed under product.",
    ],
    [
      "adopted",
      { state: "stored", answer: "adopted" },
      "Filed under product as a rule.",
    ],
    [
      "released meanwhile",
      { state: "released", answer: "released-meanwhile" },
      "Released in product meanwhile.",
    ],
    [
      "filed meanwhile",
      { state: "stored", topic: "food", answer: "filed-meanwhile" },
      "Filed under food meanwhile.",
    ],
    [
      "declined meanwhile",
      { state: "declined", answer: "declined-meanwhile" },
      "Declined in the owner tool meanwhile.",
    ],
    [
      "changed meanwhile",
      { state: "waiting", answer: "changed-meanwhile" },
      "Changed in the owner tool meanwhile; still waiting.",
    ],
    [
      "gone",
      { state: "waiting", answer: "gone" },
      "Deleted or withdrawn in the owner tool meanwhile.",
    ],
    [
      "already released there",
      { state: "released", answer: null },
      "Already in product, where it was released.",
    ],
    // The check before a write (#242).
    [
      "held by the target already",
      { topic: "work", outcome: "unchanged", existing },
      'Nothing was moved, the item stays in work: the target holds the same already: "The release is on 3 March.".',
    ],
    [
      "held by the target already, waiting",
      { topic: "work", state: "waiting", outcome: "unchanged", existing },
      'Nothing was moved, the item stays held back for work: the target holds the same already: "The release is on 3 March.".',
    ],
    [
      "waiting for the target already",
      {
        topic: "work",
        outcome: "unchanged",
        existing: { ...existing, state: "waiting" },
      },
      'Nothing was moved, the item stays in work: the same is held back for the target already, waiting for your confirmation in the owner tool: "The release is on 3 March.".',
    ],
    [
      "replacing",
      { outcome: "replaced", existing },
      'Filed under product.\nIt replaces an earlier item: "The release is on 3 March.".',
    ],
    [
      "replacing a newer one it named already",
      { outcome: "replaced", existing: { ...existing, newer: true } },
      'Filed under product.\nIt replaces another item: "The release is on 3 March.".',
    ],
    [
      "replacing, waiting",
      { state: "waiting", outcome: "replaced", existing },
      'Held back for product - waiting for your confirmation in the owner tool.\nOnce confirmed, it replaces an earlier item: "The release is on 3 March.".',
    ],
    [
      "next to a similar item",
      { existing },
      'Filed under product.\nThere is already a similar item for that topic, and both stay: "The release is on 3 March.". Tell the user, who can withdraw the one that is out of date in the owner tool.',
    ],
    [
      "next to a similar, newer item",
      { existing: { ...existing, newer: true } },
      'Filed under product.\nThere is already a similar, newer item for that topic, and both stay: "The release is on 3 March.". Tell the user, who can withdraw the one that is out of date in the owner tool.',
    ],
    [
      "gone, which replaces nothing",
      { state: "waiting", answer: "gone", outcome: "replaced", existing },
      "Deleted or withdrawn in the owner tool meanwhile.",
    ],
    [
      "unchecked",
      { warnings: ["check-skipped"] },
      "Filed under product.\nThe item could not be compared with what the target holds, so the same may be there twice.",
    ],
  ])("renders promote %s", async (_, change, expected) => {
    const client = await connect({
      promote: () =>
        Promise.resolve({
          status: "ok",
          output: {
            identifier: fact.identifier,
            topic: "product",
            state: "stored",
            asked: true,
            outcome: "moved",
            existing: null,
            warnings: [],
            answer: null,
            ...change,
          },
        }),
    });
    const result = await client.callTool({
      name: "promote",
      arguments: { item: fact.identifier, target: "product" },
    });

    expect(text(result)).toBe(expected);
    expect(result.structuredContent).not.toHaveProperty("answer");
  });
});
