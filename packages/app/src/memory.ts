// The memory server as the app's chat reaches it (ADR-0062, ADR-0063):
// a child process over MCP stdio, started as the agent of the start
// values, which signs in with its own credentials file; the app never
// reads that file. The app imports nothing of memory or memory-server
// (ADR-0062 amending ADR-0027); it starts the executable.
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import {
  ElicitRequestSchema,
  ResultSchema,
  type ElicitRequest,
  type ElicitResult,
} from "@modelcontextprotocol/sdk/types.js";
import { CommandError } from "@knowledge-pods/owner-tool";

/** The tools the memory server lists, exactly (specification 1.4). */
export const toolNames: readonly string[] = ["promote", "recall", "remember"];

/** A tool as the memory server describes it. */
export interface MemoryTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/** What a call of a tool returns: its text, and its structured result. */
export interface ToolOutcome {
  text: string;
  structured: Record<string, unknown> | null;
  isError: boolean;
}

/** How long one call may take, a question to the person included. */
const callTimeoutMs = 15 * 60_000;

/** A question of the memory server during a call (elicitation). */
export type Question = ElicitRequest["params"];

export interface MemoryConnection {
  tools: MemoryTool[];
  /**
   * The WebID the memory server signed in as with the agent's
   * credentials file, as it answers the agent request; null when it
   * does not answer it.
   */
  agent: string | null;
  call: (name: string, args: Record<string, unknown>) => Promise<ToolOutcome>;
  /** False once the memory server stopped. */
  connected: () => boolean;
  close: () => Promise<void>;
}

/** The memory server's executable, started with this Node. */
export function memoryServerTransport(agent: string): Transport {
  const require = createRequire(import.meta.url);
  const main = join(
    dirname(require.resolve("@knowledge-pods/memory-server")),
    "main.js",
  );
  // The agent by KP_AGENT, as a harness's MCP configuration names it
  // (ADR-0039); everything else from the start values file.
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env))
    if (value !== undefined) env[key] = value;
  env.KP_AGENT = agent;
  // The chat's key is the app's, not the memory server's.
  delete env.KP_CHAT_KEY;
  return new StdioClientTransport({
    command: process.execPath,
    args: [main],
    env,
    stderr: "inherit",
  });
}

const unusable = (agent: string) =>
  new CommandError(
    "memory-server-unusable",
    `The memory server for the agent ${agent} could not be started or lists other tools; kp setup sets the agent up.`,
  );

/**
 * Connects as an MCP client, and checks that the tools are exactly
 * remember, recall and promote. `ask` answers a question of the memory
 * server; `gaveUp` is aborted when the memory server gives it up.
 * Without `ask` the client declares no elicitation, so the memory server
 * asks nothing and the items wait (the command line without a terminal,
 * specification 1.5).
 */
export async function connectMemoryServer(
  transport: Transport,
  agent: string,
  ask?: (question: Question, gaveUp: AbortSignal) => Promise<ElicitResult>,
): Promise<MemoryConnection> {
  const client = new Client(
    { name: "knowledge-pods-app", version: "0.0.0" },
    { capabilities: ask === undefined ? {} : { elicitation: {} } },
  );
  // The signal is aborted when the memory server cancels its request:
  // it gave the question up (after 10 minutes, specification 1.4).
  if (ask !== undefined)
    client.setRequestHandler(ElicitRequestSchema, (request, extra) =>
      ask(request.params, extra.signal),
    );
  let open = true;
  client.onclose = () => {
    open = false;
  };
  try {
    await client.connect(transport);
  } catch {
    throw unusable(agent);
  }
  const listed = await client.listTools().catch(() => null);
  const names = listed?.tools.map((t) => t.name).sort() ?? [];
  if (listed === null || names.join() !== toolNames.join()) {
    await client.close();
    throw unusable(agent);
  }
  // A request of the app only, no tool (the memory server's
  // `agentRequest`): the app never reads the credentials file itself.
  const answer = await client
    .request({ method: "knowledge-pods/agent" }, ResultSchema)
    .catch(() => null);
  const agentWebId = (answer as { webId?: unknown } | null)?.webId;
  return {
    agent: typeof agentWebId === "string" ? agentWebId : null,
    tools: listed.tools.map((t) => ({
      name: t.name,
      description: t.description ?? "",
      inputSchema: t.inputSchema,
    })),
    call: async (name, args) => {
      // A call may wait for the person to answer a question of the
      // memory server; the SDK's 60 seconds would end it while they read.
      const result = await client.callTool(
        { name, arguments: args },
        undefined,
        { timeout: callTimeoutMs },
      );
      const content = Array.isArray(result.content) ? result.content : [];
      return {
        text: content
          .filter(
            (c): c is { type: "text"; text: string } =>
              typeof c === "object" &&
              c !== null &&
              (c as { type?: unknown }).type === "text",
          )
          .map((c) => c.text)
          .join("\n"),
        structured:
          typeof result.structuredContent === "object" &&
          result.structuredContent !== null
            ? (result.structuredContent as Record<string, unknown>)
            : null,
        isError: result.isError === true,
      };
    },
    connected: () => open,
    close: () => client.close(),
  };
}
