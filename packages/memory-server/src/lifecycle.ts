// Serving the memory server over stdio (ADR-0022), and shutting down
// once, however the end comes: the harness closes standard input, sends
// SIGINT or SIGTERM, or the transport closes itself. The stdio transport
// of the SDK does not report the end of standard input, and the sign-in
// library keeps a timer that would hold an orphan process alive.
import type { EventEmitter } from "node:events";
import type { Readable, Writable } from "node:stream";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

export interface StdioOptions {
  server: Server;
  /** Ends the agent's session. */
  close: () => Promise<void>;
  stdin: Readable;
  stdout: Writable;
  signals: EventEmitter;
}

export async function serveOverStdio({
  server,
  close,
  stdin,
  stdout,
  signals,
}: StdioOptions): Promise<{
  done: Promise<void>;
  shutdown: () => Promise<void>;
}> {
  let ended: Promise<void> | null = null;
  let finish = () => {};
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  // The first call starts the shutdown; every later one, including the
  // transport's onclose that server.close() causes, gets the same promise.
  // The work starts in a later microtask, so that `ended` is set before
  // server.close() can call back into this function.
  const shutdown = () => {
    ended ??= Promise.resolve().then(async () => {
      try {
        await server.close();
      } finally {
        await close();
        finish();
      }
    });
    return ended;
  };

  const transport = new StdioServerTransport(stdin, stdout);
  transport.onclose = () => {
    void shutdown();
  };
  stdin.once("end", () => void shutdown());
  stdin.once("close", () => void shutdown());
  signals.once("SIGINT", () => void shutdown());
  signals.once("SIGTERM", () => void shutdown());
  await server.connect(transport);
  return { done, shutdown };
}
