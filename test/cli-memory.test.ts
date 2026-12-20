// kp remember end to end (specification 1.5, "Memory"; task 3.4): the
// command line against the real memory server, in this process, signed
// in to a Pod of the local Solid server. A rule in a topic nobody reads
// is held; the memory server asks on the terminal whether to adopt it,
// and the person's answer there puts it into effect inside the call.
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { run, type Deps } from "@knowledge-pods/cli";
import { startMemoryServer } from "@knowledge-pods/memory-server";
import { signedIn } from "./signed-in.js";

const base = inject("solidServerUrl");
const { owner } = inject("solidAccounts");
let session: Awaited<ReturnType<typeof signedIn>>;

beforeAll(async () => {
  session = await signedIn(owner);
});

afterAll(async () => {
  await session.close();
});

const kpNs = "@prefix kp: <https://knowledge-pods.example/vocab#> .\n";
const rule = "Always name the sources of a recipe.";
const classification = {
  endpoint: "https://classifier.example/v1",
  model: "m1",
};

// A Pod root of its own with the settings kp init writes: the topic
// hobbies, read by nobody, and the classification of this test.
async function pod(): Promise<string> {
  const root = `${base}owner/cli-memory-${crypto.randomUUID()}/`;
  for (const [path, body, type] of [
    [
      "settings/topics.ttl",
      `${kpNs}<#hobbies> a kp:Topic ; kp:topicIdentifier "hobbies" .`,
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
      `${kpNs}<> kp:classificationEndpoint <${classification.endpoint}> ; kp:classificationModel "${classification.model}" .`,
      "text/turtle",
    ],
    ["memory/hobbies/", "", "text/turtle"],
  ] as const) {
    const put = await session.fetch(`${root}knowledge-pods/${path}`, {
      method: "PUT",
      headers: { "content-type": type },
      body,
    });
    expect(put.ok).toBe(true);
  }
  return root;
}

// The classification: the content as one rule in hobbies.
const classify: typeof fetch = (_url, init) => {
  const { messages } = JSON.parse(init?.body as string) as {
    messages: { content: string }[];
  };
  const { content } = JSON.parse(messages[1]?.content ?? "") as {
    content: string;
  };
  const facts = [
    {
      content,
      topic: "hobbies",
      proposedTopic: null,
      memoryType: "procedural",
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

test("kp remember asks the real memory server's question on the terminal, and the answer adopts the rule", async () => {
  const root = await pod();
  const servers: { close: () => Promise<void> }[] = [];
  const out: string[] = [];
  const err: string[] = [];
  const asked: string[] = [];
  const deps: Deps = {
    env: {},
    platform: "linux",
    home: "/home/julia",
    readFile: () => null,
    writeFile: () => {},
    keychain: {
      get: () => Promise.resolve(null),
      set: () => Promise.resolve(),
      delete: () => Promise.resolve(false),
    },
    interactive: true,
    // The person types 1: "adopt as rule".
    ask: (question) => {
      asked.push(question);
      return Promise.resolve("1");
    },
    out: (text) => out.push(text),
    err: (text) => err.push(text),
    fetch,
    randomUUID: () => crypto.randomUUID(),
    readCredentials: () => null,
    writeCredentials: () => {},
    signInAgent: () => Promise.reject(new Error("not used")),
    readInput: () => Promise.resolve(rule),
    // The memory server as the default agent of this Pod: the owner's
    // session under the agent's WebID, as the server requires.
    memoryTransport: () => {
      const [client, server] = InMemoryTransport.createLinkedPair();
      void startMemoryServer({
        values: {
          webid: owner.webId,
          pod: root,
          agent: "default",
          credentials: "in-process",
          classification,
          chat: {},
          speech: {},
        },
        signIn: () =>
          Promise.resolve({
            ...session,
            webId: `${root}knowledge-pods/agents/default#id`,
            // The test's session stays open for the other calls.
            close: () => Promise.resolve(),
          }),
        classification: { fetch: classify },
      }).then(async (memory) => {
        servers.push(memory);
        await memory.server.connect(server);
      });
      return client;
    },
  };

  const code = await run(["remember", "-", "--json"], deps);
  for (const s of servers) await s.close();

  expect(code).toBe(0);
  expect(asked).toHaveLength(1);
  expect(err.join("\n")).toContain(
    "hobbies: no readers on the list of shared topics; becomes a rule for your agents",
  );
  expect(err.join("\n")).toContain("1) adopt as rule");
  const [result] = out.map(
    (line) => JSON.parse(line) as Record<string, unknown>,
  );
  expect(result).toMatchObject({
    asked: true,
    facts: [{ topic: "hobbies", memoryType: "procedural", state: "stored" }],
  });
  // In effect: in its topic, not in /memory/private/.
  const listed = await session.fetch(`${root}knowledge-pods/memory/hobbies/`);
  expect(await listed.text()).toMatch(/[0-9a-f-]{36}\.jsonld/);
});
