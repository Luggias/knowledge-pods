// Elicitation spike for task 2.3 (#87): a minimal MCP server over stdio
// with one tool that asks the person through an elicitation form, as
// ADR-0015 has the memory server do, and records what comes back.
// Throwaway evidence, not product code: the memory server of tasks 2.2
// and 3.4 is built apart (README, "What the memory server takes over").
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// Where answers are recorded, and under which name the run is listed.
const results =
  process.env.RESULTS ??
  fileURLToPath(new URL("./results.jsonl", import.meta.url));
const variant = process.env.VARIANT ?? "unnamed";

function record(entry) {
  appendFileSync(
    results,
    `${JSON.stringify({ time: new Date().toISOString(), variant, ...entry })}\n`,
  );
}

export function createServer() {
  const server = new McpServer({ name: "elicitation-spike", version: "0.0.0" });
  server.registerTool(
    "confirm_check",
    {
      description:
        "Test tool of the elicitation spike: asks the person whether one example fact may be released, and records the answer. Call it with any short invented fact.",
      inputSchema: { fact: z.string().min(1).max(200) },
    },
    async ({ fact }) => {
      // ADR-0015: no request to a client that did not declare the
      // capability.
      if (!server.server.getClientCapabilities()?.elicitation) {
        record({ capability: false });
        return {
          content: [
            { type: "text", text: "The client declared no elicitation; nothing was asked." },
          ],
        };
      }
      try {
        const answer = await server.server.elicitInput(
          {
            mode: "form",
            message:
              "Your agent wants to store 1 item that others could read. Choose for each.\n- spike: no readers on the list of shared topics",
            requestedSchema: {
              type: "object",
              properties: {
                item1: {
                  type: "string",
                  title: fact,
                  enum: ["release", "keep private"],
                },
              },
              required: ["item1"],
            },
          },
          // A person may take a while; the SDK's default is one minute.
          { timeout: 10 * 60 * 1000 },
        );
        record({ capability: true, action: answer.action, content: answer.content ?? null });
      } catch (error) {
        record({ capability: true, error: String(error?.message ?? error) });
      }
      // The answer is not passed back to the model (ADR-0015: the model
      // never gives or sees the confirmation through a tool).
      return {
        content: [{ type: "text", text: "Asked; the server recorded the outcome." }],
      };
    },
  );
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await createServer().connect(new StdioServerTransport());
}
