// A memory server for the app's tests: the three tools over MCP in
// memory, with what `remember` stores kept in a list. A content that
// starts with "ask:" makes `remember` ask a question (elicitation), as
// the memory server will for a held-back item (task 3.4).
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { ElicitResult } from "@modelcontextprotocol/sdk/types.js";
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
