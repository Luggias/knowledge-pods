// The measurement points of plan task 5.4b (ADR-0043), against the local
// Solid server: one record per call of remember and recall, and nothing
// in it that a person wrote (ADR-0017).
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { startMemoryServer } from "@knowledge-pods/memory-server";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { signedIn } from "../signed-in.js";
import { measuring, type CallRecord } from "./measure.js";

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

/** A client of a measured memory server, and the file it writes. */
async function measured(delayMs = 0) {
  const root = await pod();
  const file = join(folder, `${crypto.randomUUID()}.jsonl`);
  // Requests as the Solid server's side of the session sees them.
  let sent = 0;
  const measure = measuring({
    file,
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
    countTokens: (text) => Promise.resolve(text.split(/\s+/).length),
  });
  const { server } = await startMemoryServer({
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
      measure.call(client, tool, args),
    client,
    file,
    root,
    sent: () => sent,
    records: () =>
      readFileSync(file, "utf8")
        .trimEnd()
        .split("\n")
        .map((line) => JSON.parse(line) as CallRecord),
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
    const records = run.records();
    expect(records).toHaveLength(2);
    const [remember, recall] = records;
    expect(remember).toMatchObject({
      tool: "remember",
      outcome: "ok",
      podRequests: between - before,
    });
    expect(remember?.modelRequests).toBeGreaterThanOrEqual(1);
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
    });
    expect(recall?.podRequests).toBeGreaterThan(0);
    expect(recall?.durationMs).toBeGreaterThan(0);
    expect(recall?.textTokens).toBe(
      (found.content as { text: string }[])[0]?.text.split(/\s+/).length,
    );
    expect(recall?.structuredTokens).toBeGreaterThan(0);
  });

  it("writes no item content, query, topic or address", async () => {
    const run = await measured();
    await run.call("remember", { content });
    await run.call("recall", { query });
    // Of an error only the code is kept, not its message.
    const refused = await run.call("recall", { query, limit: 0 });
    expect(refused.isError).toBe(true);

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
    for (const record of run.records()) {
      const { tool, outcome, ...numbers } = record;
      expect(["remember", "recall"]).toContain(tool);
      expect(outcome).toMatch(/^[a-z]+(-[a-z]+)*$/);
      expect(Object.keys(numbers).sort()).toEqual([
        "durationMs",
        "modelMs",
        "modelRequests",
        "podRequests",
        "structuredTokens",
        "textTokens",
      ]);
      for (const value of Object.values(numbers))
        expect(typeof value).toBe("number");
    }
    expect(run.records().map((record) => record.outcome)).toEqual([
      "ok",
      "ok",
      "invalid-input",
    ]);
  });

  it("writes a record for a call that fails without a result, and passes the failure on", async () => {
    const run = await measured();
    await run.client.close();

    await expect(run.call("recall", { query })).rejects.toThrow();

    expect(run.records()).toMatchObject([
      { tool: "recall", outcome: "failed" },
    ]);
  });

  it("refuses a second call while one runs, whose requests it could not tell apart", async () => {
    const run = await measured();
    const first = run.call("recall", { query });

    await expect(run.call("recall", { query })).rejects.toThrow(
      "one call at a time",
    );

    await first;
    expect(run.records()).toHaveLength(1);
  });
});
