// Starting the memory server against the local Solid server: start
// values, sign-in, the preferences document and the comparison of the
// classification (specification 1.4, "User settings"; ADR-0039).
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { signedIn } from "../../../test/signed-in.js";
import {
  readStartValues,
  SignInError,
  StartValuesError,
  type StartValues,
} from "@knowledge-pods/signin";
import { startMemoryServer } from "./start.js";

const base = inject("solidServerUrl");
const { owner } = inject("solidAccounts");
let session: Awaited<ReturnType<typeof signedIn>>;

beforeAll(async () => {
  session = await signedIn(owner);
});

afterAll(async () => {
  await session.close();
});

const turtle = "text/turtle";
const kpNs = "@prefix kp: <https://knowledge-pods.example/vocab#> .\n";

/** A Pod root of its own, with the settings of `<pod>knowledge-pods/`. */
async function pod(preferences?: string): Promise<string> {
  const root = `${base}owner/start-test-${crypto.randomUUID()}/`;
  const put = async (path: string, body: string, type: string) => {
    const response = await session.fetch(`${root}knowledge-pods/${path}`, {
      method: "PUT",
      headers: { "content-type": type },
      body,
    });
    expect(response.ok).toBe(true);
  };
  await put(
    "settings/topics.ttl",
    `${kpNs}<#work> a kp:Topic ; kp:topicIdentifier "work" .`,
    turtle,
  );
  await put("settings/shared-topics.ttl", kpNs, turtle);
  await put(
    "settings/privacy.md",
    "---\nconfidence_threshold: 0.7\nalways_ask: []\n---\n",
    "text/markdown",
  );
  if (preferences !== undefined)
    await put("settings/preferences.ttl", `${kpNs}${preferences}`, turtle);
  // The container of the topic, as kp init makes it.
  await put("memory/work/", "", turtle);
  return root;
}

/**
 * The session, named as the default agent of the Pod at `root`, as the
 * server requires (ADR-0005); its requests go out as the owner, who may
 * do everything in that Pod.
 */
const agentOf = (root: string) =>
  ({
    ...session,
    webId: `${root}knowledge-pods/agents/default#id`,
  }) as typeof session;

const values = (
  root: string,
  change: Partial<StartValues> = {},
): StartValues => ({
  webid: owner.webId,
  pod: root,
  agent: "default",
  credentials: "/nowhere/agents/default.json",
  classification: {},
  chat: {},
  speech: {},
  ...change,
});

// Assembled at run time, so that no scanner takes it for a secret.
const key = ["test", "key", "of", "the", "classifier"].join("-");

/**
 * A fetch standing in for the classification endpoint: it records each
 * call and answers with the facts of the note, all of them in work.
 */
function fakeModel() {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn: typeof fetch = (url, init) => {
    calls.push({
      url: url instanceof Request ? url.url : url.toString(),
      init: init ?? {},
    });
    const body = typeof init?.body === "string" ? init.body : "";
    const { messages } = JSON.parse(body) as {
      messages: { content: string }[];
    };
    const { content } = JSON.parse(messages[1]?.content ?? "") as {
      content: string;
    };
    const facts = [
      {
        content,
        topic: "work",
        proposedTopic: null,
        memoryType: "semantic",
        sensitivity: "low",
        confidence: 0.9,
        aboutOtherPerson: false,
        onwardSharing: "allowed",
        tags: [],
      },
    ];
    return Promise.resolve(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ facts }) } }],
        }),
      ),
    );
  };
  return { calls, fetchFn };
}

async function connected(
  server: Awaited<ReturnType<typeof startMemoryServer>>,
) {
  const client = new Client({ name: "test", version: "0.0.0" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.server.connect(serverSide),
    client.connect(clientSide),
  ]);
  // Listing first makes the client check every structured result of
  // the real library against the tool's outputSchema.
  await client.listTools();
  return client;
}

async function call(
  server: Awaited<ReturnType<typeof startMemoryServer>>,
  content: string,
) {
  const client = await connected(server);
  return client.callTool({ name: "remember", arguments: { content } });
}

describe("startMemoryServer", () => {
  it("signs in with the agent's credentials file and stores in the Pod", async () => {
    const root = await pod();
    let path = "";
    const server = await startMemoryServer({
      values: values(root),
      signIn: (p) => {
        path = p;
        return Promise.resolve(agentOf(root));
      },
    });

    const result = await call(server, "The release is planned for 3 March.");

    expect(path).toBe("/nowhere/agents/default.json");
    // The placeholder holds the content back; no preferences document
    // means the defaults and a classification that does not match.
    expect(result.structuredContent).toMatchObject({
      facts: [{ topic: null, state: "waiting" }],
      warnings: ["settings-defaults", "classifier-mismatch"],
    });
    const [held] = (
      result.structuredContent as { facts: { identifier: string }[] }
    ).facts;
    const file = held?.identifier.slice("urn:uuid:".length);
    const stored = await session.fetch(
      `${root}knowledge-pods/memory/private/${String(file)}.jsonld`,
    );
    expect(stored.status).toBe(200);
  });

  it("recalls what it stored, from the own Pod", async () => {
    const root = await pod();
    const server = await startMemoryServer({
      values: values(root),
      signIn: () => Promise.resolve(agentOf(root)),
    });
    const client = await connected(server);
    await client.callTool({
      name: "remember",
      arguments: { content: "The release is planned for 3 March." },
    });

    const result = await client.callTool({
      name: "recall",
      arguments: { query: "release" },
    });

    // The placeholder held it back without a topic; it is the owner's
    // own item, so recall returns it as a fact without a topic.
    expect(result.structuredContent).toMatchObject({
      own: {
        facts: [
          { content: "The release is planned for 3 March.", topic: null },
        ],
      },
      warnings: ["settings-defaults"],
    });
  });

  it("reports a mismatch when the start values name a classification and the Pod none, and calls no model", async () => {
    const root = await pod("<> kp:recallMaxLimit 40 .");
    const model = fakeModel();
    const server = await startMemoryServer({
      values: values(root, {
        classification: {
          endpoint: "https://classifier.example/v1",
          model: "m1",
        },
      }),
      signIn: () => Promise.resolve(agentOf(root)),
      classification: { key, fetch: model.fetchFn },
    });

    const result = await call(server, "The release is planned for 3 March.");

    expect(result.structuredContent).toMatchObject({
      facts: [{ topic: null, state: "waiting" }],
      warnings: ["classifier-mismatch"],
    });
    // Neither the content nor the key leaves the machine (option A).
    expect(model.calls).toEqual([]);
  });

  it("calls the model of the start values with the key when the Pod names the same classification", async () => {
    const root = await pod(
      '<> kp:classificationEndpoint <https://classifier.example/v1> ; kp:classificationModel "m1" .',
    );
    const model = fakeModel();
    const server = await startMemoryServer({
      values: values(root, {
        classification: {
          endpoint: "https://classifier.example/v1",
          model: "m1",
        },
      }),
      signIn: () => Promise.resolve(agentOf(root)),
      classification: { key, fetch: model.fetchFn },
    });

    const result = await call(server, "The release is planned for 3 March.");

    expect(result.structuredContent).toMatchObject({
      facts: [{ topic: "work", state: "stored" }],
      warnings: [],
    });
    expect(model.calls.map((c) => c.url)).toEqual([
      "https://classifier.example/v1/chat/completions",
    ]);
    expect(new Headers(model.calls[0]?.init.headers).get("authorization")).toBe(
      `Bearer ${key}`,
    );
    const sent = model.calls[0]?.init.body;
    expect(JSON.parse(typeof sent === "string" ? sent : "")).toMatchObject({
      model: "m1",
    });
  });

  it("asks a client that declared elicitation inside remember, and carries out its answer (task 3.4)", async () => {
    const root = await pod(
      '<> kp:classificationEndpoint <https://classifier.example/v1> ; kp:classificationModel "m1" .',
    );
    // work is read by others and always asks, so the fact is held back.
    for (const [path, body, type] of [
      [
        "settings/shared-topics.ttl",
        `${kpNs}<> kp:sharedTopic "work" .`,
        turtle,
      ],
      [
        "settings/privacy.md",
        "---\nconfidence_threshold: 0.7\nalways_ask: [work]\n---\n",
        "text/markdown",
      ],
    ] as const) {
      const put = await session.fetch(`${root}knowledge-pods/${path}`, {
        method: "PUT",
        headers: { "content-type": type },
        body,
      });
      expect(put.ok).toBe(true);
    }
    const server = await startMemoryServer({
      values: values(root, {
        classification: {
          endpoint: "https://classifier.example/v1",
          model: "m1",
        },
      }),
      signIn: () => Promise.resolve(agentOf(root)),
      classification: { key, fetch: fakeModel().fetchFn },
    });
    const client = new Client(
      { name: "test", version: "0.0.0" },
      { capabilities: { elicitation: {} } },
    );
    const messages: string[] = [];
    client.setRequestHandler(ElicitRequestSchema, (request) => {
      messages.push(request.params.message);
      return { action: "accept", content: { item1: "release" } };
    });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await Promise.all([
      server.server.connect(serverSide),
      client.connect(clientSide),
    ]);
    await client.listTools();

    const result = await client.callTool({
      name: "remember",
      arguments: { content: "The release is planned for 3 March." },
    });

    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("Readers of work: shared, readers not known");
    expect(result.structuredContent).toMatchObject({
      facts: [{ topic: "work", state: "released", reasons: ["always-ask"] }],
      asked: true,
    });
    const listed = await session.fetch(`${root}knowledge-pods/memory/work/`);
    expect(await listed.text()).toContain(".jsonld");
  });

  it("compares the endpoints as the URL parser writes them", async () => {
    // The Pod's IRI in another spelling, as a person may type it.
    const root = await pod(
      '<> kp:classificationEndpoint <HTTPS://Classifier.Example:443/v1> ; kp:classificationModel "m1" .',
    );
    const model = fakeModel();
    const server = await startMemoryServer({
      values: values(root, {
        classification: {
          endpoint: "https://classifier.example/v1",
          model: "m1",
        },
      }),
      signIn: () => Promise.resolve(agentOf(root)),
      classification: { fetch: model.fetchFn },
    });

    const result = await call(server, "The release is planned for 3 March.");

    expect(result.structuredContent).toMatchObject({ warnings: [] });
    expect(model.calls).toHaveLength(1);
  });

  it("reports no mismatch when the file names the endpoint in another spelling than kp init wrote", async () => {
    // kp init writes the endpoint as the URL parser writes it; the file
    // holds it as typed. Both readers must compare the same form.
    const root = await pod(
      '<> kp:classificationEndpoint <https://classifier.example/> ; kp:classificationModel "m1" .',
    );
    const read = readStartValues({
      env: {},
      platform: "linux",
      home: "/home/julia",
      readFile: () =>
        JSON.stringify({
          "classification.endpoint": "HTTPS://Classifier.Example:443",
          "classification.model": "m1",
        }),
    });
    const server = await startMemoryServer({
      values: values(root, { classification: read.classification }),
      signIn: () => Promise.resolve(agentOf(root)),
      classification: { fetch: fakeModel().fetchFn },
    });

    const result = await call(server, "The release is planned for 3 March.");

    expect(result.structuredContent).toMatchObject({ warnings: [] });
  });

  it.each([
    [
      "another model",
      { endpoint: "https://classifier.example/v1", model: "m2" },
    ],
    ["no model", { endpoint: "https://classifier.example/v1" }],
    ["another endpoint", { endpoint: "https://other.example/v1", model: "m1" }],
    ["an endpoint that is no URL", { endpoint: "classifier", model: "m1" }],
    ["no endpoint", { model: "m1" }],
  ])(
    "reports a mismatch for %s, and calls no model",
    async (_, classification) => {
      const root = await pod(
        '<> kp:classificationEndpoint <https://classifier.example/v1> ; kp:classificationModel "m1" .',
      );
      const model = fakeModel();
      const server = await startMemoryServer({
        values: values(root, { classification }),
        signIn: () => Promise.resolve(agentOf(root)),
        classification: { key, fetch: model.fetchFn },
      });

      const result = await call(server, "The release is planned for 3 March.");

      expect(result.structuredContent).toMatchObject({
        warnings: ["classifier-mismatch"],
      });
      expect(model.calls).toEqual([]);
    },
  );

  it.each([
    ["no Pod", { pod: undefined }],
    ["a Pod that is no URL", { pod: "not a url" }],
    ["a Pod on a file address", { pod: "file:///tmp/pod/" }],
    ["a remote Pod over plain http", { pod: "http://pod.example/julia/" }],
    [
      "a Pod with a user and password",
      { pod: "https://u:p@pod.example/julia/" },
    ],
    ["a Pod with a query", { pod: "https://pod.example/julia/?x=1" }],
    ["a Pod with a fragment", { pod: "https://pod.example/julia/#me" }],
    ["a Pod that ends in a bare ?", { pod: "https://pod.example/julia/?" }],
    ["a Pod that ends in a bare #", { pod: "https://pod.example/julia/#" }],
  ])("refuses to start with %s", async (_, change) => {
    await expect(
      startMemoryServer({
        values: values(`${base}owner/`, change as Partial<StartValues>),
        signIn: () => Promise.resolve(session),
      }),
    ).rejects.toThrow(StartValuesError);
  });

  it("starts for a role agent, whose WebID has a UUID and whose local name is another", async () => {
    // Specification 1.3: a role agent is <kp>agents/<uuid>#id, and its
    // local name never appears in the Pod's addresses.
    const root = await pod();
    // `close` of its own: a failed start closes the session, which must
    // not end the session the other tests share.
    const role: typeof session = {
      ...session,
      webId: `${root}knowledge-pods/agents/${crypto.randomUUID()}#id`,
      close: () => Promise.resolve(),
    };
    const server = await startMemoryServer({
      values: values(root, { agent: "work" }),
      signIn: () => Promise.resolve(role),
    });
    expect(server.server).toBeDefined();
  });

  it.each([
    ["outside agents/", "knowledge-pods/memory/default#id"],
    ["in a folder below agents/", "knowledge-pods/agents/x/default#id"],
    ["with another fragment", "knowledge-pods/agents/default#me"],
    // The pattern of the raw string would take these; parsed, they lie
    // outside agents/ (the fresh review of PR B, round 3).
    ["with a dot-dot segment", "knowledge-pods/agents/..#id"],
    ["with an encoded dot-dot segment", "knowledge-pods/agents/%2e%2e#id"],
    ["with a backslash", "knowledge-pods/agents/a\\b#id"],
    [
      "with a segment that is neither default nor a UUID",
      "knowledge-pods/agents/work#id",
    ],
  ])("refuses an agent WebID %s", async (_, path) => {
    const root = await pod();
    const odd: typeof session = {
      ...session,
      webId: `${root}${path}`,
      close: () => Promise.resolve(),
    };
    await expect(
      startMemoryServer({
        values: values(root),
        signIn: () => Promise.resolve(odd),
      }),
    ).rejects.toThrow(StartValuesError);
  });

  it("refuses an agent of another Pod than the pod start value, and ends its session", async () => {
    // A pod start value changed, for example by a variable in a
    // project's MCP configuration, would send every fact to that Pod and
    // read its items as the owner's rules.
    const root = await pod();
    let closed = 0;
    const stranger: typeof session = {
      ...agentOf(`${base}reader/`),
      close: () => {
        closed += 1;
        return Promise.resolve();
      },
    };

    await expect(
      startMemoryServer({
        values: values(root),
        signIn: () => Promise.resolve(stranger),
      }),
    ).rejects.toThrow(StartValuesError);
    expect(closed).toBe(1);
  });

  it("says once on standard error when signing in again as the agent failed, without the reason's text", async () => {
    const root = await pod();
    const failed = new SignInError(
      "credentials-invalid",
      "The Solid server refused the credentials in /home/julia/secret-path.",
    );
    const lines: string[] = [];
    const renewing: typeof session = {
      ...agentOf(root),
      get renewalError() {
        return failed;
      },
    };
    const server = await startMemoryServer({
      values: values(root),
      signIn: () => Promise.resolve(renewing),
      log: (line) => lines.push(line),
    });

    const client = await connected(server);
    for (const content of ["The release is planned.", "Lena takes over."])
      await client.callTool({ name: "remember", arguments: { content } });

    expect(lines).toEqual([
      "signing in again as the agent failed (credentials-invalid); if its credentials were deleted, run kp agent add --default.",
    ]);
  });

  it("ends the agent's session when starting fails after the sign-in", async () => {
    let closed = 0;
    const failing = {
      ...agentOf(`${base}owner/`),
      fetch: () => Promise.reject(new Error("refused")),
      close: () => {
        closed += 1;
        return Promise.resolve();
      },
    } as typeof session;

    await expect(
      startMemoryServer({
        values: values(`${base}owner/`),
        signIn: () => Promise.resolve(failing),
      }),
    ).rejects.toThrow();
    expect(closed).toBe(1);
  });
});
