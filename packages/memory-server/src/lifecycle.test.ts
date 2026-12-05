// Serving over stdio and shutting down once, however the end comes
// (ADR-0022): the harness closes standard input, sends a signal, or the
// transport closes itself.
import { EventEmitter } from "node:events";
import { PassThrough, Writable } from "node:stream";
import { defaultRecallSettings } from "@knowledge-pods/memory";
import { describe, expect, it } from "vitest";
import { serveOverStdio } from "./lifecycle.js";
import { createMemoryServer } from "./server.js";

function setUp(
  options: {
    close?: () => Promise<void>;
    idle?: () => Promise<void>;
    drainMs?: number;
    stdout?: Writable;
  } = {},
) {
  const server = createMemoryServer({
    remember: () => Promise.reject(new Error("not expected")),
    recall: () => Promise.reject(new Error("not expected")),
    promote: () => Promise.reject(new Error("not expected")),
    recallSettings: defaultRecallSettings,
    startWarnings: [],
  });
  const stdin = new PassThrough();
  const stdout = options.stdout ?? new PassThrough();
  const signals = new EventEmitter();
  let closed = 0;
  const served = serveOverStdio({
    server,
    close: () => {
      closed += 1;
      return options.close?.() ?? Promise.resolve();
    },
    idle: options.idle ?? (() => Promise.resolve()),
    drainMs: options.drainMs ?? 5000,
    stdin,
    stdout,
    signals,
  });
  return { server, served, stdin, signals, closed: () => closed };
}

describe("serveOverStdio", () => {
  it("answers a call still running when the harness closes standard input", async () => {
    // Specification 1.4: the memory server answers the calls still
    // running before it ends, end to end with the real SDK. With SDK
    // 1.32.2 the turn of the event loop before the shutdown is a
    // precaution: this test passes without it.
    let pending: Promise<unknown> = Promise.resolve();
    const server = createMemoryServer({
      remember: () =>
        (pending = new Promise((resolve) =>
          setTimeout(
            () =>
              resolve({ status: "ok", facts: [], asked: false, warnings: [] }),
            30,
          ),
        )) as ReturnType<Parameters<typeof createMemoryServer>[0]["remember"]>,
      recall: () => Promise.reject(new Error("not expected")),
      promote: () => Promise.reject(new Error("not expected")),
      recallSettings: defaultRecallSettings,
      startWarnings: [],
    });
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const written: string[] = [];
    stdout.on("data", (chunk) => written.push(String(chunk)));
    const { done } = await serveOverStdio({
      server,
      close: () => Promise.resolve(),
      idle: () => pending.then(() => {}),
      drainMs: 5000,
      stdin,
      stdout,
      signals: new EventEmitter(),
    });
    const send = (message: object) =>
      stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
    send({
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "test", version: "0" },
      },
    });
    send({ method: "notifications/initialized" });
    send({
      id: 2,
      method: "tools/call",
      params: { name: "remember", arguments: { content: "x" } },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    stdin.end();
    await done;

    const answers = written
      .join("")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { id?: number });
    expect(answers.map((answer) => answer.id)).toContain(2);
  });

  it("ends only once standard output has written what it holds", async () => {
    // A pipe on macOS writes later: the process must not exit while an
    // answer still waits in the stream (specification 1.4, "Common
    // rules": the answers of running calls are given).
    // The first write waits until `flush`, as on a full pipe; later
    // ones go through once it has.
    let flush = () => {};
    let held = false;
    const stdout = new Writable({
      write(_chunk, _encoding, callback) {
        if (held) return callback();
        held = true;
        flush = () => callback();
      },
    });
    const { served, signals } = setUp({ stdout });
    const { done } = await served;
    stdout.write("an answer still on its way\n");

    let ended = false;
    void done.then(() => {
      ended = true;
    });
    signals.emit("SIGTERM");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(ended).toBe(false);

    flush();
    await done;
    expect(ended).toBe(true);
  });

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

  it("finishes, without an unhandled rejection, when closing the session fails", async () => {
    const { served, signals } = setUp({
      close: () => Promise.reject(new Error("logout failed")),
    });
    const { done } = await served;

    signals.emit("SIGTERM");

    await expect(done).resolves.toBeUndefined();
  });

  it("waits for a call still running when standard input ends", async () => {
    const order: string[] = [];
    const { served, stdin } = setUp({
      idle: () =>
        new Promise((resolve) =>
          setTimeout(() => {
            order.push("idle");
            resolve();
          }, 50),
        ),
      close: () => {
        order.push("closed");
        return Promise.resolve();
      },
    });
    const { done } = await served;

    stdin.end();
    await done;

    expect(order).toEqual(["idle", "closed"]);
  });

  it("waits no longer than its bound for a call that does not end", async () => {
    const { served, stdin, closed } = setUp({
      idle: () => new Promise(() => {}),
      drainMs: 50,
    });
    const { done } = await served;

    stdin.end();
    await done;

    expect(closed()).toBe(1);
  });

  it("does not wait for running calls on a signal", async () => {
    let waited = false;
    const { served, signals } = setUp({
      idle: () => {
        waited = true;
        return new Promise(() => {});
      },
    });
    const { done } = await served;

    signals.emit("SIGINT");
    await done;

    expect(waited).toBe(false);
  });
});
