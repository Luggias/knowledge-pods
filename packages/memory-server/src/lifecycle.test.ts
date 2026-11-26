// Serving over stdio and shutting down once, however the end comes
// (ADR-0022): the harness closes standard input, sends a signal, or the
// transport closes itself.
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { serveOverStdio } from "./lifecycle.js";
import { createMemoryServer } from "./server.js";

function setUp() {
  const server = createMemoryServer({
    remember: () => Promise.reject(new Error("not expected")),
    startWarnings: [],
  });
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const signals = new EventEmitter();
  let closed = 0;
  const served = serveOverStdio({
    server,
    close: () => {
      closed += 1;
      return Promise.resolve();
    },
    stdin,
    stdout,
    signals,
  });
  return { server, served, stdin, signals, closed: () => closed };
}

describe("serveOverStdio", () => {
  it("shuts down once when the harness closes standard input", async () => {
    const { served, stdin, closed } = setUp();
    const { done } = await served;

    stdin.end();
    await done;

    expect(closed()).toBe(1);
  });

  it("shuts down once on a signal", async () => {
    const { served, signals, closed } = setUp();
    const { done } = await served;

    signals.emit("SIGTERM");
    signals.emit("SIGINT");
    await done;

    expect(closed()).toBe(1);
  });

  it("shuts down once when the server closes its transport itself", async () => {
    const { server, served, closed } = setUp();
    const { done } = await served;

    // server.close() closes the transport, whose onclose starts the
    // shutdown, which closes the server again.
    await server.close();
    await done;

    expect(closed()).toBe(1);
  });

  it("does not close itself again when the transport closes", async () => {
    const { served, closed } = setUp();
    const { done, shutdown } = await served;

    await Promise.all([shutdown(), shutdown()]);
    await done;

    expect(closed()).toBe(1);
  });
});
