// The measurement points of plan task 5.4b (ADR-0043), against the local
// Solid server: one record per call of remember and recall, and nothing
// in it that a person wrote (ADR-0017).
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { startMemoryServer } from "@knowledge-pods/memory-server";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { signedIn } from "../signed-in.js";
import {
  measuring,
  ollamaTokens,
  type CallRecord,
  type MeasuringOptions,
} from "./measure.js";

const base = inject("solidServerUrl");
const { owner } = inject("solidAccounts");
let session: Awaited<ReturnType<typeof signedIn>>;
let folder: string;

beforeAll(async () => {
  session = await signedIn(owner);
  folder = mkdtempSync(join(tmpdir(), "kp-measure-"));
});

afterAll(async () => {
  rmSync(folder, { recursive: true });
  await session.close();
});

const content = "The release is planned for 3 March.";
const query = "release";
const endpoint = "https://classifier.example/v1";
const kpNs = "@prefix kp: <https://knowledge-pods.example/vocab#> .\n";

/** A Pod root of its own, whose classification is `endpoint`. */
async function pod(): Promise<string> {
  const root = `${base}owner/measure-test-${crypto.randomUUID()}/`;
  for (const [path, body, type] of [
    [
      "settings/topics.ttl",
      `${kpNs}<#work> a kp:Topic ; kp:topicIdentifier "work" .`,
      "text/turtle",
    ],
    ["settings/shared-topics.ttl", kpNs, "text/turtle"],
    [
      "settings/privacy.md",
      "---\nconfidence_threshold: 0.7\nalways_ask: []\n---\n",
      "text/markdown",
    ],
    [
      "settings/preferences.ttl",
      `${kpNs}<> kp:classificationEndpoint <${endpoint}> ; kp:classificationModel "m1" .`,
      "text/turtle",
    ],
    ["memory/work/", "", "text/turtle"],
  ] as const) {
    const response = await session.fetch(`${root}knowledge-pods/${path}`, {
      method: "PUT",
      headers: { "content-type": type },
      body,
    });
    expect(response.ok).toBe(true);
  }
  return root;
}

/** Answers as the classification would, after `delayMs`. */
const model =
  (delayMs: number): typeof fetch =>
  async () => {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    const fact = {
      content,
      topic: "work",
      proposedTopic: null,
      memoryType: "semantic",
      sensitivity: "low",
      confidence: 0.9,
      aboutOtherPerson: false,
      onwardSharing: "allowed",
      tags: [],
    };
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ facts: [fact] }) } }],
      }),
    );
  };

const words = (text: string) => Promise.resolve(text.split(/\s+/).length);

/** The tokens the record of `result` must hold, counted with `words`. */
const tokensOf = async (result: {
  content: unknown;
  structuredContent?: unknown;
}) => ({
  textTokens: await words(
    (result.content as { text: string }[])[0]?.text ?? "",
  ),
  structuredTokens: await words(JSON.stringify(result.structuredContent)),
});

/** A client of a measured memory server, and the file it writes. */
async function measured(
  delayMs = 0,
  options: Partial<MeasuringOptions> = {},
  countTokens: (text: string) => Promise<number> = words,
) {
  const root = await pod();
  const file = join(folder, `${crypto.randomUUID()}.jsonl`);
  // Requests as the Solid server's side of the session sees them.
  let sent = 0;
  const measure = measuring({
    signIn: () =>
      Promise.resolve({
        ...session,
        fetch: (input, init) => {
          sent += 1;
          return session.fetch(input, init);
        },
        webId: `${root}knowledge-pods/agents/default#id`,
      }),
    modelFetch: model(delayMs),
    ...options,
  });
  const { server, idle } = await startMemoryServer({
    values: {
      webid: owner.webId,
      pod: root,
      agent: "default",
      credentials: "/nowhere/agents/default.json",
      classification: { endpoint, model: "m1" },
      chat: {},
      speech: {},
    },
    signIn: measure.signIn,
    classification: { fetch: measure.modelFetch },
  });
  const client = new Client({ name: "test", version: "0.0.0" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  await client.listTools();
  return {
    call: (tool: "remember" | "recall", args: Record<string, unknown>) =>
      measure.call({ client, idle }, tool, args),
    client,
    file,
    root,
    sent: () => sent,
    records: async () => {
      await measure.write(file, countTokens);
      return readFileSync(file, "utf8")
        .trimEnd()
        .split("\n")
        .map((line) => JSON.parse(line) as CallRecord);
    },
  };
}

describe("the measurement of a call", () => {
  it("writes one record per call, with time, requests and tokens", async () => {
    const run = await measured(50);

    const before = run.sent();
    const stored = await run.call("remember", { content });
    const between = run.sent();
    const found = await run.call("recall", { query });
    const after = run.sent();

    // The result itself is passed on unchanged.
    expect(stored.structuredContent).toMatchObject({
      facts: [{ topic: "work", state: "stored" }],
    });
    expect(found.structuredContent).toMatchObject({
      own: { facts: [{ content }] },
    });
    const records = await run.records();
    expect(records).toHaveLength(2);
    const [remember, recall] = records;
    expect(remember).toMatchObject({
      tool: "remember",
      outcome: "ok",
      podRequests: between - before,
      modelRequests: 1,
      modelFailures: 0,
      facts: 1,
      factsWithoutTopic: 0,
      warnings: [],
      ...(await tokensOf(stored)),
    });
    // A timer may fire a moment early; the model waits 50 ms.
    expect(remember?.modelMs).toBeGreaterThanOrEqual(45);
    expect(remember?.durationMs).toBeGreaterThanOrEqual(
      remember?.modelMs ?? Infinity,
    );
    expect(recall).toMatchObject({
      tool: "recall",
      outcome: "ok",
      podRequests: after - between,
      modelRequests: 0,
      modelMs: 0,
      unreachablePods: 0,
      warnings: [],
      ...(await tokensOf(found)),
    });
    expect(recall?.podRequests).toBeGreaterThan(0);
    expect(recall?.durationMs).toBeGreaterThan(0);
  });

  it("writes no item content, query, topic or address", async () => {
    const run = await measured();
    await run.call("remember", { content });
    await run.call("recall", { query });
    // Of an error only the code is kept, not its message.
    const refused = await run.call("recall", { query, limit: 0 });
    expect(refused.isError).toBe(true);

    const records = await run.records();
    const written = readFileSync(run.file, "utf8");
    for (const secret of [
      content,
      "March",
      query,
      "work",
      run.root,
      owner.webId,
    ])
      expect(written).not.toContain(secret);
    // Numbers and fixed words only, so a field added later is looked at.
    for (const { tool, outcome, warnings, ...numbers } of records) {
      expect(["remember", "recall"]).toContain(tool);
      expect(["ok", "invalid-input"]).toContain(outcome);
      expect(warnings).toEqual([]);
      expect(Object.keys(numbers).sort()).toEqual([
        "durationMs",
        "facts",
        "factsWithoutTopic",
        "modelFailures",
        "modelMs",
        "modelRequests",
        "podRequests",
        "structuredTokens",
        "textTokens",
        "unreachablePods",
      ]);
      for (const value of Object.values(numbers))
        expect(typeof value).toBe("number");
    }
    expect(records.map((record) => record.outcome)).toEqual([
      "ok",
      "ok",
      "invalid-input",
    ]);
  });

  it("writes a record for a call that fails without a result, and passes the failure on", async () => {
    const run = await measured();
    await run.client.close();

    await expect(run.call("recall", { query })).rejects.toThrow();

    expect(await run.records()).toMatchObject([
      {
        tool: "recall",
        outcome: "failed",
        textTokens: null,
        structuredTokens: null,
      },
    ]);
  });

  it("refuses a second call while one runs, whose requests it could not tell apart", async () => {
    const run = await measured();
    const first = run.call("recall", { query });

    await expect(run.call("recall", { query })).rejects.toThrow(
      "one call at a time",
    );

    await first;
    expect(await run.records()).toHaveLength(1);
  });

  it("keeps what the server still sends for a call its client gave up out of the next record", async () => {
    const run = await measured(1000, { timeoutMs: 100 });

    const start = run.sent();
    await expect(run.call("remember", { content })).rejects.toThrow();
    const before = run.sent();
    // Longer than the time a call gets here, which recall does not need.
    await run.call("recall", { query }).catch(() => {});
    const after = run.sent();

    const [remember, recall] = await run.records();
    expect(remember).toMatchObject({
      outcome: "failed",
      podRequests: before - start,
      modelRequests: 1,
    });
    // The item was stored after the client had given up.
    expect(remember?.modelMs).toBeGreaterThanOrEqual(995);
    expect(remember?.durationMs).toBeLessThan(1000);
    expect(recall?.podRequests).toBe(after - before);
  });

  it("times the model to the end of its answer, not to its headers", async () => {
    const run = await measured(0, {
      modelFetch: async (input, init) => {
        const answer = await (await model(0)(input, init)).text();
        return new Response(
          new ReadableStream({
            async start(controller) {
              await new Promise((resolve) => setTimeout(resolve, 100));
              controller.enqueue(new TextEncoder().encode(answer));
              controller.close();
            },
          }),
        );
      },
    });

    const stored = await run.call("remember", { content });

    expect(stored.structuredContent).toMatchObject({
      facts: [{ topic: "work", state: "stored" }],
    });
    expect((await run.records())[0]?.modelMs).toBeGreaterThanOrEqual(95);
  });

  it("counts no tokens before the calls are over, and keeps the record when counting fails", async () => {
    let counted = 0;
    const run = await measured(0, {}, (text) => {
      counted += 1;
      // It works, as the first count shows, but not on a result.
      return text === "token"
        ? Promise.resolve(1)
        : Promise.reject(new Error("too long"));
    });

    await run.call("remember", { content });
    await run.call("recall", { query });
    expect(counted).toBe(0);

    const uncounted = { textTokens: null, structuredTokens: null };
    expect(await run.records()).toMatchObject([
      { tool: "remember", outcome: "ok", ...uncounted },
      { tool: "recall", outcome: "ok", ...uncounted },
    ]);
  });
});

describe("a call that is fast because a part of it was missing", () => {
  it("counts the model's requests without a usable answer", async () => {
    for (const modelFetch of [
      () => Promise.reject(new TypeError("fetch failed")),
      () => Promise.resolve(new Response("", { status: 500 })),
    ]) {
      const run = await measured(0, { modelFetch });
      await run.call("remember", { content });

      const [record] = await run.records();
      expect(record?.outcome).toBe("ok");
      expect(record?.modelRequests).toBeGreaterThan(0);
      expect(record?.modelFailures).toBe(record?.modelRequests);
    }
  });

  it("counts the facts without a topic when the model's answer cannot be used", async () => {
    for (const answer of ['{"facts": []}', '{"facts": [{"content']) {
      const run = await measured(0, {
        modelFetch: () =>
          Promise.resolve(
            new Response(
              JSON.stringify({ choices: [{ message: { content: answer } }] }),
            ),
          ),
      });
      await run.call("remember", { content });

      expect(await run.records()).toMatchObject([
        { outcome: "ok", modelFailures: 0, facts: 1, factsWithoutTopic: 1 },
      ]);
    }
  });

  it("counts requests that outlast the answer in the record of their call", async () => {
    const pause = (ms: number) =>
      new Promise<void>((resolve) => setTimeout(resolve, ms));
    const measure = measuring({
      modelFetch: model(0),
      signIn: () =>
        Promise.resolve({
          webId: owner.webId,
          fetch: async () => {
            await pause(300);
            return new Response(
              new ReadableStream({
                async start(controller) {
                  await pause(400);
                  controller.close();
                },
              }),
            );
          },
          active: () => true,
          close: () => Promise.resolve(),
          renewalError: undefined,
        }),
    });
    const { fetch: read } = await measure.signIn("/nowhere");
    // The first call answers while a worker still reads three items, one
    // after the other. The headers and the body of each take longer than
    // the quiet time, so neither one wait nor the headers are enough.
    let left = 3;
    const client = {
      callTool: () => {
        void (async () => {
          for (; left > 0; left -= 1) {
            await (await read(base)).text();
          }
        })();
        return Promise.resolve({ content: [], isError: true });
      },
    } as unknown as Client;
    const target = { client, idle: () => Promise.resolve() };
    await measure.call(target, "recall", { query });
    await measure.call(target, "recall", { query });
    const file = join(folder, `${crypto.randomUUID()}.jsonl`);
    await measure.write(file, words);

    const [first, second] = lines(file);
    expect(first?.podRequests).toBe(3);
    // The time is the caller's, without the wait for what is left.
    expect(first?.durationMs).toBeLessThan(300);
    expect(second?.podRequests).toBe(0);
  });

  it("waits for a server that pauses after its client gave up", async () => {
    const measure = measuring({
      modelFetch: model(0),
      signIn: () =>
        Promise.resolve({
          webId: owner.webId,
          fetch: () => Promise.resolve(new Response("")),
          active: () => true,
          close: () => Promise.resolve(),
          renewalError: undefined,
        }),
    });
    const { fetch: read } = await measure.signIn("/nowhere");
    // Longer than the quiet time without a request, so only `idle` tells
    // that the server is still at work.
    let work = Promise.resolve();
    const client = {
      callTool: () => {
        work = (async () => {
          await new Promise((resolve) => setTimeout(resolve, 600));
          await read(base);
        })();
        return Promise.reject(new Error("timed out"));
      },
    } as unknown as Client;
    await expect(
      measure.call({ client, idle: () => work }, "remember", { content }),
    ).rejects.toThrow("timed out");
    const file = join(folder, `${crypto.randomUUID()}.jsonl`);
    await measure.write(file, words);

    expect(lines(file)).toMatchObject([{ outcome: "failed", podRequests: 1 }]);
  });

  /** The record of a call answered with `result`, and what was asked. */
  async function recorded(result: object) {
    const asked: unknown[][] = [];
    const measure = measuring({
      signIn: () => Promise.reject(new Error("not expected")),
      modelFetch: model(0),
    });
    const client = {
      callTool: (...args: unknown[]) => {
        asked.push(args);
        return Promise.resolve(result);
      },
    } as unknown as Client;
    const idle = () => Promise.resolve();
    await measure.call({ client, idle }, "recall", { query });
    const file = join(folder, `${crypto.randomUUID()}.jsonl`);
    return { asked, file, measure };
  }
  const lines = (file: string) =>
    readFileSync(file, "utf8")
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line) as CallRecord);

  it("names the warnings and counts the Pods not read, without their addresses", async () => {
    const { file, measure } = await recorded({
      content: [{ type: "text", text: content }],
      structuredContent: {
        warnings: ["sources-unusable", content],
        unreachable: [{ owner: owner.webId, pod: base, status: 503 }],
      },
    });
    await measure.write(file, words);

    expect(lines(file)).toMatchObject([
      {
        outcome: "ok",
        warnings: ["sources-unusable", "other-warning"],
        unreachablePods: 1,
      },
    ]);
    const written = readFileSync(file, "utf8");
    for (const secret of [content, owner.webId, base])
      expect(written).not.toContain(secret);
  });

  it("keeps no text of an error it does not know", async () => {
    const { file, measure } = await recorded({
      content: [{ type: "text", text: `march: ${content}` }],
      isError: true,
    });
    await measure.write(file, words);

    expect(lines(file)).toMatchObject([{ outcome: "other-error" }]);
    expect(readFileSync(file, "utf8")).not.toContain("march");
  });

  it("gives a call 15 minutes, not the client's 60 seconds", async () => {
    const { asked } = await recorded({ content: [] });
    expect(asked[0]?.[2]).toEqual({ timeout: 900_000 });
  });

  it("keeps the records when the file cannot be written, and writes each once", async () => {
    const { file, measure } = await recorded({ content: [] });

    await expect(
      measure.write(join(folder, "missing", "file.jsonl"), words),
    ).rejects.toThrow("ENOENT");
    await measure.write(file, words);
    await measure.write(file, words);

    expect(lines(file)).toHaveLength(1);
  });

  it("fails when the counter does not work, but writes what was measured", async () => {
    const { file, measure } = await recorded({
      content: [{ type: "text", text: content }],
    });
    let asked = 0;
    const broken = () => {
      asked += 1;
      return Promise.reject(new Error("no counter"));
    };

    await expect(measure.write(file, broken)).rejects.toThrow("no counter");
    // Tried twice, but not once more per record: it may hang each time.
    expect(asked).toBe(2);
    expect(lines(file)).toMatchObject([{ outcome: "ok", textTokens: null }]);
    // Before the first call there is nothing to write, only the error.
    await expect(measure.write(file, broken)).rejects.toThrow("no counter");
    expect(lines(file)).toHaveLength(1);
  });

  it("counts the tokens when the counter works at its second try", async () => {
    const { file, measure } = await recorded({
      content: [{ type: "text", text: content }],
    });
    let asked = 0;
    await measure.write(file, (text) => {
      asked += 1;
      return asked === 1
        ? Promise.reject(new Error("the model has crashed"))
        : words(text);
    });

    expect(lines(file)).toMatchObject([{ textTokens: await words(content) }]);
  });

  it("writes one at a time, and never while a call runs", async () => {
    const { file, measure } = await recorded({ content: [] });
    const target = {
      client: {
        callTool: () => Promise.resolve({ content: [] }),
      } as unknown as Client,
      idle: () => Promise.resolve(),
    };

    const first = measure.write(file, async (text) => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return words(text);
    });
    await expect(measure.write(file, words)).rejects.toThrow("once at a time");
    await expect(measure.call(target, "recall", { query })).rejects.toThrow(
      "one call at a time",
    );
    await first;
    const call = measure.call(target, "recall", { query });
    await expect(measure.write(file, words)).rejects.toThrow("after the calls");
    await call;

    expect(lines(file)).toHaveLength(1);
  });
});

describe("the measured session", () => {
  it("passes a discarded body on, without waiting for its end", async () => {
    let cancelled = false;
    const { signIn } = measuring({
      modelFetch: model(0),
      signIn: () =>
        Promise.resolve({
          webId: owner.webId,
          fetch: () =>
            Promise.resolve(
              // A body that never ends.
              new Response(
                new ReadableStream({
                  cancel: () => {
                    cancelled = true;
                  },
                }),
                { status: 404, headers: { etag: '"1"' } },
              ),
            ),
          active: () => true,
          close: () => Promise.resolve(),
          renewalError: undefined,
        }),
    });
    const response = await (await signIn("/nowhere")).fetch(base);
    expect(response.status).toBe(404);
    expect(response.headers.get("etag")).toBe('"1"');

    await response.body?.cancel();
    expect(cancelled).toBe(true);
  });

  it("reads the renewal error when asked and closes the session it wraps", async () => {
    let renewalError: unknown = undefined;
    let closed = false;
    const { signIn } = measuring({
      modelFetch: model(0),
      signIn: () =>
        Promise.resolve({
          webId: owner.webId,
          fetch: session.fetch,
          active: () => !closed,
          close: () => {
            closed = true;
            return Promise.resolve();
          },
          get renewalError() {
            return renewalError;
          },
        }),
    });
    const wrapped = await signIn("/nowhere");
    expect(wrapped.renewalError).toBeUndefined();

    renewalError = new Error("refused");
    expect(wrapped.renewalError).toBe(renewalError);
    expect(wrapped.active()).toBe(true);
    await wrapped.close();
    expect(closed).toBe(true);
    expect(wrapped.active()).toBe(false);
  });
});

describe("ollamaTokens", () => {
  /** Asks an Ollama of the test's own, which answers `status` and `body`. */
  async function ask(status: number, body: object) {
    const asked: unknown[] = [];
    const server = createServer((request, response) => {
      let sent = "";
      request.on("data", (chunk: Buffer) => (sent += chunk.toString()));
      request.on("end", () => {
        asked.push(JSON.parse(sent));
        response.writeHead(status).end(JSON.stringify(body));
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "localhost", resolve),
    );
    try {
      const { port } = server.address() as AddressInfo;
      return { asked, count: await ollamaTokens("m1", port)(content) };
    } finally {
      server.close();
    }
  }

  it("asks for the text as it is, never cut, and returns the model's count", async () => {
    const { asked, count } = await ask(200, { prompt_eval_count: 9 });
    expect(count).toBe(9);
    expect(asked).toMatchObject([
      { model: "m1", prompt: content, raw: true, truncate: false },
    ]);
  });

  it("fails rather than returning a wrong number", async () => {
    await expect(ask(400, { error: "too long" })).rejects.toThrow("HTTP 400");
    await expect(ask(200, {})).rejects.toThrow("counted no tokens");
  });
});
