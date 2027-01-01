// A memory server for the app's tests: the three tools over MCP in
// memory, with what `remember` stores kept in a list. A content that
// starts with "ask:" makes `remember` ask a question (elicitation), as
// the memory server will for a held-back item (task 3.4).
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import {
  ElicitResultSchema,
  type ElicitResult,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

export interface FakeMemoryServer {
  stored: string[];
  /** The answers its questions got. */
  answers: ElicitResult[];
  /** The arguments each `recall` got. */
  recalled: Record<string, unknown>[];
  transport: () => Transport;
}

export const question = "Share this with your team?";

export function fakeMemoryServer(
  tools: string[] = ["remember", "recall", "promote"],
  /** The WebID it answers the agent request with, as the real one does. */
  agent?: string,
): FakeMemoryServer {
  const stored: string[] = [];
  const answers: ElicitResult[] = [];
  const recalled: Record<string, unknown>[] = [];
  const transport = () => {
    const [client, server] = InMemoryTransport.createLinkedPair();
    const mcp = new McpServer({ name: "fake-memory-server", version: "0.0.0" });
    for (const name of tools)
      mcp.registerTool(
        name,
        {
          description: `The ${name} tool.`,
          inputSchema: {
            content: z.string().optional(),
            query: z.string().optional(),
            topics: z.array(z.string()).optional(),
          },
        },
        async (args) => {
          if (name === "remember") {
            const content = args.content ?? "";
            if (content.startsWith("ask:")) {
              const answer = await mcp.server.elicitInput({
                message: question,
                requestedSchema: {
                  type: "object",
                  properties: {
                    decision: {
                      type: "string",
                      enum: ["release", "keep-private"],
                    },
                  },
                  required: ["decision"],
                },
              });
              answers.push(answer);
            }
            stored.push(content);
            return {
              content: [{ type: "text", text: "Remembered." }],
              structuredContent: { stored: content },
            };
          }
          if (name === "recall") {
            recalled.push(args);
            return {
              content: [{ type: "text", text: stored.join("\n") }],
              structuredContent: { items: stored },
            };
          }
          return { content: [{ type: "text", text: "Nothing promoted." }] };
        },
      );
    if (agent !== undefined)
      mcp.server.setRequestHandler(
        z.object({ method: z.literal("knowledge-pods/agent") }),
        () => ({ webId: agent }),
      );
    void mcp.connect(server);
    return client;
  };
  return { stored, answers, recalled, transport };
}

/** One answer of the scripted model: a reply, or tool calls. */
export type Scripted =
  { reply: string } | { calls: { name: string; arguments: unknown }[] };

/**
 * A chat model that answers as scripted, in order, and keeps each
 * request it got; past the script it calls `recall` forever.
 */
export function scriptedModel(script: Scripted[]): {
  fetch: typeof fetch;
  requests: { url: string; headers: Headers; body: Record<string, unknown> }[];
} {
  const requests: {
    url: string;
    headers: Headers;
    body: Record<string, unknown>;
  }[] = [];
  let next = 0;
  const fetchFn: typeof fetch = (input, init) => {
    requests.push({
      url: String(input instanceof Request ? input.url : input),
      headers: new Headers(init?.headers),
      // The chat sends its body as a string.
      body: JSON.parse(init?.body as string) as Record<string, unknown>,
    });
    const step = script[next++] ?? {
      calls: [{ name: "recall", arguments: { query: "x" } }],
    };
    const message =
      "reply" in step
        ? { role: "assistant", content: step.reply }
        : {
            role: "assistant",
            content: null,
            tool_calls: step.calls.map((c, i) => ({
              id: `call-${next.toString()}-${i.toString()}`,
              type: "function",
              function: {
                name: c.name,
                arguments: JSON.stringify(c.arguments),
              },
            })),
          };
    return Promise.resolve(
      new Response(JSON.stringify({ choices: [{ message }] }), {
        headers: { "content-type": "application/json" },
      }),
    );
  };
  return { fetch: fetchFn, requests };
}

/** What the memory server for the commands of the command line saw. */
export interface MemoryCalls {
  /** Each call, with its arguments. */
  calls: { name: string; args: Record<string, unknown> }[];
  /** The answer each question got; none when the client declared no elicitation. */
  answers: unknown[];
  /** Whether the client declared elicitation in form mode. */
  elicitation: boolean[];
  transport: () => Transport;
}

/**
 * A memory server for `kp remember`, `kp recall` and `kp promote`: the
 * three tools over MCP in memory. `remember` asks one question with two
 * items when the client declared elicitation, as the memory server does
 * for held items (task 3.4), and gives it up after `giveUpMs`; a content
 * "fail" gets a tool error, as the memory server reports one.
 */
export function memoryCallsServer(giveUpMs = 60_000): MemoryCalls {
  const calls: MemoryCalls["calls"] = [];
  const answers: unknown[] = [];
  const elicitation: boolean[] = [];
  const transport = () => {
    const [client, server] = InMemoryTransport.createLinkedPair();
    const mcp = new McpServer({ name: "fake-memory", version: "0" });
    for (const name of ["remember", "recall", "promote"])
      mcp.registerTool(
        name,
        {
          inputSchema: {
            content: z.string().optional(),
            query: z.string().optional(),
            topics: z.array(z.string()).optional(),
            limit: z.number().optional(),
            item: z.string().optional(),
            target: z.string().optional(),
          },
        },
        async (args, extra) => {
          calls.push({ name, args });
          const form =
            mcp.server.getClientCapabilities()?.elicitation !== undefined;
          elicitation.push(form);
          if (args.content === "fail")
            return {
              content: [
                {
                  type: "text",
                  text: "secret-found: The text holds a password.",
                },
              ],
              isError: true,
            };
          if (name === "remember") {
            if (form) {
              const answer = await mcp.server
                .request(
                  {
                    method: "elicitation/create",
                    params: {
                      mode: "form",
                      message:
                        "Decide on these 2 notes:\nitem1: work: shared, readers not known\nitem2: hobbies: no readers on the list of shared topics; becomes a rule for your agents\nWhat you keep private or don't answer waits in the app.",
                      requestedSchema: {
                        type: "object",
                        properties: {
                          item1: {
                            type: "string",
                            enum: ["release", "keep private"],
                            title: `Deploys run at 02:00.\n\n${"Then we wait. ".repeat(200)}The end of the note.`,
                          },
                          item2: {
                            type: "string",
                            enum: ["adopt as rule", "keep private"],
                            title: "Always name the sources.",
                          },
                        },
                        required: ["item1", "item2"],
                      },
                    },
                  },
                  ElicitResultSchema,
                  { timeout: giveUpMs, relatedRequestId: extra.requestId },
                )
                .catch(() => ({ action: "gave-up" }));
              answers.push(answer);
            }
            return {
              content: [
                { type: "text", text: `Stored: "${String(args.content)}"` },
              ],
              structuredContent: { facts: [], asked: form },
            };
          }
          return {
            content: [{ type: "text", text: `${name} done` }],
            structuredContent: { called: name },
          };
        },
      );
    void mcp.connect(server);
    return client;
  };
  return { calls, answers, elicitation, transport };
}
