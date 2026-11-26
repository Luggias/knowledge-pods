// The MCP tool `remember` of the memory server (specification 1.4:
// "Common rules", "remember", "Tool descriptions", "Errors"; ADR-0012).
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { RememberResult } from "@knowledge-pods/memory";
import { describe, expect, it } from "vitest";
import { createMemoryServer, type MemoryServerOptions } from "./server.js";

/** A client connected to a memory server built from `options`. */
async function connect(options: Partial<MemoryServerOptions> = {}) {
  const server = createMemoryServer({
    remember: () => Promise.reject(new Error("not expected")),
    startWarnings: [],
    ...options,
  });
  const client = new Client({ name: "test", version: "0.0.0" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  // Listing first makes the client check every structured result against
  // the tool's outputSchema.
  await client.listTools();
  return client;
}

const fact = {
  identifier: "urn:uuid:5f0c9b1e-7a24-4d83-b6f1-2e8a4c7d9035",
  content: "The release is planned for 3 March.",
  memoryType: "semantic" as const,
  topic: "work",
  outcome: "added" as const,
  state: "stored" as const,
  replaces: null,
  proposedTopic: null,
  uncertain: null,
};

const answering =
  (result: RememberResult): MemoryServerOptions["remember"] =>
  () =>
    Promise.resolve(result);

const ok = (facts: object[], warnings: string[] = []): RememberResult =>
  ({ status: "ok", facts, asked: false, warnings }) as RememberResult;

/** The single text block of a tool result. */
const text = (result: unknown) =>
  (result as { content: { type: string; text: string }[] }).content
    .map((block) => block.text)
    .join("\n");

describe("the tool list", () => {
  it("offers remember with its description and schemas", async () => {
    const client = await connect();
    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name)).toEqual(["remember"]);
    const [tool] = tools;
    expect(tool?.description).toMatch(
      /^Store something worth remembering about the user/,
    );
    expect(tool?.inputSchema).toMatchObject({
      type: "object",
      properties: {
        content: { type: "string", minLength: 1, maxLength: 8000 },
      },
      required: ["content"],
    });
    expect(tool?.outputSchema).toMatchObject({
      type: "object",
      required: ["facts", "asked", "warnings"],
    });
  });
});

describe("remember as a tool", () => {
  it("returns the structured result and one line per fact", async () => {
    let given = "";
    const client = await connect({
      remember: (content) => {
        given = content;
        return Promise.resolve(ok([fact]));
      },
    });

    const result = await client.callTool({
      name: "remember",
      arguments: { content: fact.content },
    });

    expect(given).toBe(fact.content);
    expect(result.isError).toBeFalsy();
    const stored: Partial<typeof fact> = { ...fact };
    delete stored.uncertain;
    expect(result.structuredContent).toEqual({
      facts: [stored],
      asked: false,
      warnings: [],
    });
    expect(text(result)).toBe(
      'Stored (work, semantic): "The release is planned for 3 March."',
    );
  });

  const cases: [string, Record<string, unknown>, string][] = [
    [
      "a waiting fact with a topic",
      { memoryType: "procedural", state: "waiting" },
      'Stored (work, procedural): "The release is planned for 3 March." - waiting for your confirmation in the owner tool.',
    ],
    [
      "a fact without a topic and a proposed topic",
      {
        topic: null,
        state: "waiting",
        proposedTopic: "travel",
        uncertain: "no-topic",
      },
      'Held back (no topic fits): "The release is planned for 3 March." - proposed new topic "travel"; the owner can add it with kp topic add travel.',
    ],
    [
      "a fact for which no topic fits",
      { topic: null, state: "waiting", uncertain: "no-topic" },
      'Held back (no topic fits): "The release is planned for 3 March." - the owner gives it a topic in the owner tool.',
    ],
    ...[
      "no-answer",
      "split-unusable",
      "fact-invalid",
      "topic-not-in-list",
      "topic-list-unreadable",
    ].map((uncertain): [string, Record<string, unknown>, string] => [
      `a fact held back for ${uncertain}`,
      { topic: null, state: "waiting", uncertain },
      'Held back (no topic could be chosen): "The release is planned for 3 March." - the owner gives it a topic in the owner tool.',
    ]),
  ];

  it.each(cases)("renders %s", async (_, change, line) => {
    const client = await connect({
      remember: answering(ok([{ ...fact, ...change }])),
    });

    const result = await client.callTool({
      name: "remember",
      arguments: { content: fact.content },
    });

    expect(text(result)).toBe(line);
  });

  it("names every warning in a sentence, those of the start included", async () => {
    const client = await connect({
      remember: answering(
        ok([fact], ["privacy-unusable", "classifier-mismatch"]),
      ),
      startWarnings: ["settings-defaults"],
    });

    const result = await client.callTool({
      name: "remember",
      arguments: { content: fact.content },
    });

    expect(result.structuredContent).toMatchObject({
      warnings: [
        "settings-defaults",
        "privacy-unusable",
        "classifier-mismatch",
      ],
    });
    expect(text(result).split("\n").slice(1)).toEqual([
      "The preferences of the Pod could not be used, so the defaults apply.",
      "privacy.md could not be used, so every topic counted as one that always asks.",
      "No classification is configured that the Pod agrees with, so every item in a topic others can read is held back.",
    ]);
  });

  it("returns an error of remember as code and message, without structured content", async () => {
    const client = await connect({
      remember: answering({
        status: "error",
        code: "secret-found",
        message:
          "The content holds a password. Nothing was stored; call remember again without it.",
      }),
    });

    const result = await client.callTool({
      name: "remember",
      arguments: { content: "anything" },
    });

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    expect(text(result)).toBe(
      "secret-found: The content holds a password. Nothing was stored; call remember again without it.",
    );
  });

  it.each([
    [
      "spaces only",
      { content: "   " },
      "content: 1 to 8000 characters, at least one of them not a space.",
    ],
    [
      "no content",
      {},
      "content: 1 to 8000 characters, at least one of them not a space.",
    ],
    [
      "content that is no text",
      { content: 42 },
      "content: 1 to 8000 characters, at least one of them not a space.",
    ],
    [
      "an unknown parameter",
      { content: "x", target: "work" },
      "unknown parameter; the parameters are: content.",
    ],
  ])(
    "refuses %s as invalid input, never echoing the value",
    async (_, args, message) => {
      let called = false;
      const client = await connect({
        remember: () => {
          called = true;
          return Promise.resolve(ok([fact]));
        },
      });

      const result = await client.callTool({
        name: "remember",
        arguments: args,
      });

      expect(called).toBe(false);
      expect(result.isError).toBe(true);
      expect(text(result)).toBe(`invalid-input: ${message}`);
    },
  );

  it("answers an unknown tool as a protocol error", async () => {
    const client = await connect();

    await expect(
      client.callTool({ name: "forget", arguments: {} }),
    ).rejects.toMatchObject({ code: -32602 });
  });

  it("answers an unexpected failure without its message", async () => {
    const client = await connect({
      remember: () =>
        Promise.reject(new Error("boom with sk-not-for-the-client")),
    });

    const call = client.callTool({
      name: "remember",
      arguments: { content: "anything" },
    });

    await expect(call).rejects.toMatchObject({ code: -32603 });
    await expect(call).rejects.not.toThrow(/sk-not/);
  });
});
