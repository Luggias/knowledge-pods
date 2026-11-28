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
  /** Resolves when no call is running any more. */
  idle: () => Promise<void>;
  /**
   * How long to wait for running calls when standard input ends: MCP lets
   * a client close its input and then wait for the answers.
   */
  drainMs: number;
  stdin: Readable;
  stdout: Writable;
  signals: EventEmitter;
}

export async function serveOverStdio({
  server,
  close,
  idle,
  drainMs,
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
  // server.close() can call back into this function. A failure while
  // closing is swallowed: it would otherwise crash the process with its
  // message on standard error.
  // What standard output still holds is written before the end: a pipe
  // on macOS writes later, and an exit would cut an answer off. A reader
  // that stopped reading is waited for at most `drainMs`.
  const flushed = () => {
    if (stdout.writableEnded || stdout.destroyed) return Promise.resolve();
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([
      new Promise<void>((resolve) => {
        stdout.write("", () => resolve());
      }),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, drainMs);
      }),
    ]).finally(() => clearTimeout(timer));
  };
  const shutdown = () => {
    ended ??= Promise.resolve().then(async () => {
      await server.close().catch(() => {});
      await close().catch(() => {});
      await flushed();
      finish();
    });
    return ended;
  };
  // On the end of standard input, wait for running calls, but not longer
  // than `drainMs`; on a signal, close at once.
  let draining = false;
  const drainThenShutdown = () => {
    // `end` and `close` of standard input both call it.
    if (ended !== null || draining) return;
    draining = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const bound = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, drainMs);
    });
    void Promise.race([idle().catch(() => {}), bound])
      // The SDK writes an answer a few steps after the library's promise
      // settles; one turn of the event loop lets it, so that the
      // shutdown, which aborts running handlers, never overtakes it.
      .then(() => new Promise((resolve) => setImmediate(resolve)))
      .then(() => {
        clearTimeout(timer);
        return shutdown();
      });
  };

  const transport = new StdioServerTransport(stdin, stdout);
  transport.onclose = () => {
    void shutdown();
  };
  stdin.once("end", drainThenShutdown);
  stdin.once("close", drainThenShutdown);
  signals.once("SIGINT", () => void shutdown());
  signals.once("SIGTERM", () => void shutdown());
  await server.connect(transport);
  return { done, shutdown };
}
