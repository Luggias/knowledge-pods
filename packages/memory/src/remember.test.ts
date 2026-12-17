// `remember` against the local Solid server (tasks 3.1 and 5.2;
// specification 1.4, "remember"; ADR-0013, ADR-0014, ADR-0029, ADR-0032,
// ADR-0059).
import {
  checkItem,
  itemContext,
  itemFileName,
  list,
  read,
  write,
  type MemoryItem,
} from "@knowledge-pods/core";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { signedIn } from "../../../test/signed-in.js";
import type { CheckInput, Checker } from "./check.js";
import { placeholderClassifier, type Classifier } from "./classification.js";
import { remember, type RememberContext } from "./remember.js";
import { findSecret } from "./secrets.js";

const base = inject("solidServerUrl");
const { owner } = inject("solidAccounts");
type Session = Awaited<ReturnType<typeof signedIn>>;
let session: Session;

beforeAll(async () => {
  session = await signedIn(owner);
});

afterAll(async () => {
  await session.close();
});

const agent = "https://pod.example/julia/knowledge-pods/agents/default#id";
const topicsTtl = `@prefix kp: <https://knowledge-pods.example/vocab#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
<#work> a kp:Topic ; kp:topicIdentifier "work" ; rdfs:label "Work" .
<#health> a kp:Topic ; kp:topicIdentifier "health" ; rdfs:label "Health" .
<#family> a kp:Topic ; kp:topicIdentifier "family" ; kp:renamedTo <#relatives> .
<#relatives> a kp:Topic ; kp:topicIdentifier "relatives" ; rdfs:label "Relatives" .
`;
const shared = (...topics: string[]) =>
  `@prefix kp: <https://knowledge-pods.example/vocab#> .
${topics.length === 0 ? "" : `<> kp:sharedTopic ${topics.map((t) => `"${t}"`).join(", ")} .`}
`;
const privacy = (alwaysAsk: string[] = []) =>
  `---\nconfidence_threshold: 0.7\nalways_ask: [${alwaysAsk.join(", ")}]\n---\n\n## My data\n`;

interface Pod {
  /** The app folder `<kp>` of this test. */
  kp: string;
  topics?: string | null;
  sharedTopics?: string | null;
  privacyMd?: string | null;
  /** The topic containers that exist; by default those of the list. */
  folders?: string[];
}

/** A fresh app folder with the settings documents given (null: none). */
async function setUp(pod: Partial<Pod> = {}): Promise<string> {
  const kp = `${base}owner/remember-test-${crypto.randomUUID()}/`;
  const docs: [string, string | null | undefined, string, string][] = [
    ["topics.ttl", pod.topics, topicsTtl, "text/turtle"],
    ["shared-topics.ttl", pod.sharedTopics, shared(), "text/turtle"],
    ["privacy.md", pod.privacyMd, privacy(), "text/markdown"],
  ];
  for (const [name, value, fallback, contentType] of docs) {
    if (value === null) continue;
    await write(session.fetch, `${kp}settings/${name}`, value ?? fallback, {
      contentType,
    });
  }
  // A Pod set up by `kp init` has a container for every listed topic.
  for (const topic of pod.folders ?? [
    "work",
    "health",
    "family",
    "relatives",
  ]) {
    const made = await session.fetch(`${kp}memory/${topic}/`, {
      method: "PUT",
      headers: { "content-type": "text/turtle" },
      body: "",
    });
    await made.body?.cancel();
    expect(made.ok).toBe(true);
  }
  return kp;
}

const fact = {
  content: "The release is planned for 3 March.",
  topic: "work",
  proposedTopic: null,
  memoryType: "semantic",
  sensitivity: "low",
  confidence: 0.9,
  aboutOtherPerson: false,
  onwardSharing: "allowed",
  tags: ["release"],
};

const answering =
  (...facts: object[]): Classifier =>
  () =>
    Promise.resolve({ facts });

// The check before a write of task 5.3: by default every fact is new.
const adding: Checker = () => Promise.resolve({ decision: "add", item: null });

const context = (
  kp: string,
  classifier: Classifier,
  checker: Checker = adding,
): RememberContext => ({
  fetch: session.fetch,
  appFolder: kp,
  agent,
  classifier,
  checker,
  classifierMismatch: false,
});

/** The items in a container of `memory/`, read and parsed. */
async function items(kp: string, container: string) {
  const listed = await list(session.fetch, `${kp}memory/${container}/`);
  // A container that does not exist holds nothing; any other refusal is
  // a fault of the test, not an empty container.
  if (listed.status === "not-found") return [];
  if (listed.status !== "ok") throw new Error(`cannot list ${container}`);
  return Promise.all(
    listed.members.map(async (url) => {
      const body = await read(session.fetch, url);
      if (body.status !== "ok") throw new Error(`cannot read ${url}`);
      const item: unknown = JSON.parse(body.body);
      expect(checkItem(item, { address: url, created: true }).ok).toBe(true);
      return item as Record<string, unknown>;
    }),
  );
}

describe("remember, where an item goes", () => {
  it("holds back a fact without a topic in private, waiting, without a topic", async () => {
    const kp = await setUp();
    const result = await remember(
      context(kp, answering({ ...fact, topic: null })),
      fact.content,
    );

    expect(result).toMatchObject({
      status: "ok",
      facts: [
        {
          content: fact.content,
          topic: null,
          state: "waiting",
          outcome: "added",
          reasons: ["no-topic-chosen"],
          uncertain: "no-topic",
        },
      ],
      asked: false,
      warnings: [],
    });
    const [held] = await items(kp, "private");
    expect(held).toMatchObject({
      confirmation: "waiting",
      content: fact.content,
      uncertainty: ["no-topic"],
    });
    expect(held).not.toHaveProperty("topic");
  });

  it("holds back a fact in a topic with readers that meets a rule", async () => {
    const kp = await setUp({ sharedTopics: shared("work") });
    const about = { ...fact, aboutOtherPerson: true };
    const result = await remember(context(kp, answering(about)), fact.content);

    expect(result).toMatchObject({
      status: "ok",
      facts: [
        { topic: "work", state: "waiting", reasons: ["about-other-person"] },
      ],
    });
    expect(await items(kp, "private")).toMatchObject([
      { topic: "work", confirmation: "waiting", aboutOtherPerson: true },
    ]);
    expect(await items(kp, "work")).toEqual([]);
  });

  it.each([
    ["is missing", null],
    ["is no Turtle", "<<"],
    [
      "names a topic by an IRI",
      shared().concat("<> kp:sharedTopic <#work> .\n"),
    ],
  ])(
    "counts every topic as shared when the list of shared topics %s",
    async (_, list) => {
      const kp = await setUp({ sharedTopics: list });
      const sensitive = { ...fact, sensitivity: "medium" };
      const result = await remember(
        context(kp, answering(sensitive)),
        fact.content,
      );

      expect(result).toMatchObject({
        facts: [{ topic: "work", state: "waiting", reasons: ["sensitivity"] }],
      });
      expect(await items(kp, "private")).toHaveLength(1);
      expect(await items(kp, "work")).toEqual([]);
    },
  );

  it("writes a fact that meets a rule into a topic without readers", async () => {
    const kp = await setUp();
    const sensitive = { ...fact, sensitivity: "high", aboutOtherPerson: true };
    const result = await remember(
      context(kp, answering(sensitive)),
      fact.content,
    );

    expect(result).toMatchObject({
      facts: [{ topic: "work", state: "stored", reasons: [] }],
    });
    const [stored] = await items(kp, "work");
    expect(stored).toMatchObject({ topic: "work", content: fact.content });
    expect(stored).not.toHaveProperty("confirmation");
  });

  it("writes a fact that meets no rule into a topic with readers", async () => {
    const kp = await setUp({ sharedTopics: shared("work") });
    const result = await remember(context(kp, answering(fact)), fact.content);

    expect(result).toMatchObject({
      facts: [{ topic: "work", state: "stored" }],
    });
    const stored = await items(kp, "work");
    expect(stored).toHaveLength(1);
    // A classification remember trusted leaves no mark (ADR-0059).
    expect(stored[0]).not.toHaveProperty("uncertainty");
  });

  it("holds back a close call in a topic with readers, and stores the reason", async () => {
    const kp = await setUp({ sharedTopics: shared("work") });
    const close = { ...fact, secondTopic: "health" };
    const result = await remember(context(kp, answering(close)), fact.content);

    expect(result).toMatchObject({
      facts: [
        {
          topic: "work",
          state: "waiting",
          reasons: ["uncertain-classification"],
          uncertain: "close-call",
        },
      ],
    });
    expect(await items(kp, "private")).toMatchObject([
      {
        topic: "work",
        confidence: 0.9,
        uncertainty: ["close-call"],
        confirmation: "waiting",
      },
    ]);
  });

  it("writes a close call into a topic without readers, with its reason", async () => {
    const kp = await setUp();
    const close = { ...fact, secondTopic: "health" };
    const result = await remember(context(kp, answering(close)), fact.content);

    expect(result).toMatchObject({
      facts: [{ topic: "work", state: "stored", reasons: [] }],
    });
    // Rule 3 holds for it later, before the topic's first reader.
    expect(await items(kp, "work")).toMatchObject([
      { uncertainty: ["close-call"] },
    ]);
  });

  it("holds back a sentence the split left out, in the words of the content", async () => {
    const kp = await setUp();
    const lena = "Lena takes over the frontend from Monday.";
    const result = await remember(
      context(kp, answering(fact)),
      `${fact.content} ${lena}`,
    );

    expect(result).toMatchObject({
      facts: [
        { content: fact.content, state: "stored" },
        {
          content: lena,
          topic: null,
          state: "waiting",
          reasons: ["no-topic-chosen"],
          uncertain: "left-out",
        },
      ],
    });
    expect(await items(kp, "private")).toMatchObject([
      { content: lena, sensitivity: "high", uncertainty: ["left-out"] },
    ]);
  });

  it.each([
    [
      "the topic is in always_ask",
      { privacyMd: privacy(["work"]) },
      fact,
      "always-ask",
    ],
    [
      "the confidence is below the threshold",
      {},
      { ...fact, confidence: 0.5 },
      "confidence",
    ],
  ])(
    "holds back a fact in a shared topic when %s",
    async (_, pod, given, rule) => {
      const kp = await setUp({ sharedTopics: shared("work"), ...pod });
      const result = await remember(
        context(kp, answering(given)),
        fact.content,
      );

      expect(result).toMatchObject({
        facts: [{ state: "waiting", reasons: [rule] }],
      });
      expect(await items(kp, "private")).toHaveLength(1);
      expect(await items(kp, "work")).toEqual([]);
    },
  );

  it("holds back a procedural fact also in a topic without readers", async () => {
    const kp = await setUp();
    const rule = {
      ...fact,
      memoryType: "procedural",
      content: "We merge with merge commits.",
    };
    const result = await remember(context(kp, answering(rule)), rule.content);

    expect(result).toMatchObject({
      facts: [{ topic: "work", state: "waiting", reasons: ["procedural"] }],
    });
    expect(await items(kp, "private")).toMatchObject([
      { memoryType: "procedural", topic: "work", confirmation: "waiting" },
    ]);
  });

  it("names every reason a fact was held back for, in a fixed order", async () => {
    const kp = await setUp({
      sharedTopics: shared("work"),
      privacyMd: privacy(["work"]),
    });
    const many = {
      ...fact,
      memoryType: "procedural",
      sensitivity: "high",
      confidence: 0.5,
      aboutOtherPerson: true,
      secondTopic: "health",
    };
    const result = await remember(context(kp, answering(many)), fact.content);

    expect(result).toMatchObject({
      facts: [
        {
          state: "waiting",
          reasons: [
            "procedural",
            "always-ask",
            "sensitivity",
            "confidence",
            "uncertain-classification",
            "about-other-person",
          ],
        },
      ],
    });
  });

  it("writes an episodic fact with the time of writing when it names none", async () => {
    const kp = await setUp();
    const episode = { ...fact, memoryType: "episodic" };
    await remember(context(kp, answering(episode)), fact.content);

    const [stored] = await items(kp, "work");
    expect(stored?.occurredAt).toBe(stored?.["prov:generatedAtTime"]);
  });

  it("holds back the whole content with the placeholder", async () => {
    const kp = await setUp({ sharedTopics: shared("work") });
    const content = "Lena takes over the frontend from Monday.";
    const result = await remember(context(kp, placeholderClassifier), content);

    expect(result).toMatchObject({
      facts: [{ content, topic: null, state: "waiting" }],
    });
    expect(await items(kp, "private")).toMatchObject([
      { content, sensitivity: "high", confidence: 0, aboutOtherPerson: true },
    ]);
  });

  it("writes a fact the split returns twice only once", async () => {
    const kp = await setUp();
    const again = { ...fact, tags: ["other"] };
    const result = await remember(
      context(kp, answering(fact, again)),
      fact.content,
    );

    expect(result).toMatchObject({ facts: [{ content: fact.content }] });
    expect(result.status === "ok" && result.facts).toHaveLength(1);
    expect(await items(kp, "work")).toMatchObject([{ tags: ["release"] }]);
  });

  it("writes each fact of a split as an item of its own", async () => {
    const kp = await setUp({ sharedTopics: shared("work") });
    const lena = {
      ...fact,
      content: "Lena takes over the frontend.",
      aboutOtherPerson: true,
    };
    const result = await remember(
      context(kp, answering(fact, lena)),
      `${fact.content} ${lena.content}`,
    );

    expect(result).toMatchObject({
      facts: [
        { state: "stored", reasons: [] },
        { state: "waiting", reasons: ["about-other-person"] },
      ],
    });
    expect(await items(kp, "work")).toHaveLength(1);
    expect(await items(kp, "private")).toHaveLength(1);
  });
});

describe("remember, what it reads", () => {
  it("holds back the whole content without asking the classifier when it does not match", async () => {
    const kp = await setUp();
    let asked = false;
    const classifier: Classifier = () => {
      asked = true;
      return Promise.resolve({ facts: [fact] });
    };
    const result = await remember(
      { ...context(kp, classifier), classifierMismatch: true },
      fact.content,
    );

    // Neither the content nor the key leaves the machine (option A).
    expect(asked).toBe(false);
    expect(result).toMatchObject({
      facts: [
        {
          content: fact.content,
          topic: null,
          state: "waiting",
          reasons: ["no-topic-chosen"],
          uncertain: "classifier-mismatch",
        },
      ],
      warnings: ["classifier-mismatch"],
    });
    expect(await items(kp, "private")).toMatchObject([
      { content: fact.content, uncertainty: ["classifier-mismatch"] },
    ]);
  });

  it("holds back the whole content without asking the classifier when the topic list cannot be read", async () => {
    // A valid privacy.md naming a topic is not reported as unusable.
    const kp = await setUp({ topics: null, privacyMd: privacy(["health"]) });
    let asked = false;
    const classifier: Classifier = () => {
      asked = true;
      return Promise.resolve({ facts: [fact] });
    };
    const result = await remember(context(kp, classifier), fact.content);

    expect(asked).toBe(false);
    expect(result).toMatchObject({
      facts: [
        {
          content: fact.content,
          topic: null,
          state: "waiting",
          reasons: ["no-topic-chosen"],
          uncertain: "topic-list-unreadable",
        },
      ],
      warnings: ["topic-list-unreadable"],
    });
    expect(await items(kp, "private")).toMatchObject([
      { uncertainty: ["topic-list-unreadable"] },
    ]);
  });

  it.each([
    ["is missing", null],
    ["is invalid", "---\nconfidence_threshold: 2\nalways_ask: []\n---\n"],
  ])(
    "counts every topic as in always_ask when privacy.md %s",
    async (_, privacyMd) => {
      const kp = await setUp({ sharedTopics: shared("work"), privacyMd });
      const result = await remember(context(kp, answering(fact)), fact.content);

      expect(result).toMatchObject({
        facts: [{ state: "waiting", reasons: ["always-ask"] }],
        warnings: ["privacy-unusable"],
      });
    },
  );

  it("offers the classifier the topics without a pending rename", async () => {
    const kp = await setUp();
    let offered: string[] = [];
    const classifier: Classifier = (input) => {
      offered = input.topics.map((t) => t.identifier);
      return Promise.resolve({
        facts: [{ ...fact, topic: null, proposedTopic: "family" }],
      });
    };
    const result = await remember(context(kp, classifier), fact.content);

    expect(offered).toEqual(["work", "health", "relatives"]);
    // `family` is being renamed: it exists, so it is no new topic.
    expect(result).toMatchObject({ facts: [{ proposedTopic: null }] });
  });
});

describe("remember, what it refuses", () => {
  const word = ["pass", "word"].join("");

  it("refuses content with a secret and writes nothing", async () => {
    const kp = await setUp();
    let asked = false;
    const classifier: Classifier = () => {
      asked = true;
      return Promise.resolve({ facts: [fact] });
    };
    const result = await remember(
      context(kp, classifier),
      `My ${word}: ${"Tr0ub4dor"}`,
    );

    expect(result).toEqual({
      status: "error",
      code: "secret-found",
      message:
        "The content holds a password. Nothing was stored; call remember again without it.",
    });
    expect(asked).toBe(false);
    expect(await items(kp, "private")).toEqual([]);
    expect(await items(kp, "work")).toEqual([]);
  });

  it("names a kind of secret with the right article", async () => {
    const kp = await setUp();
    // The example IBAN of the German banks' documentation.
    const result = await remember(
      context(kp, answering(fact)),
      "Pay to DE89 3704 0044 0532 0130 00.",
    );

    expect(result).toMatchObject({
      code: "secret-found",
      message:
        "The content holds an IBAN. Nothing was stored; call remember again without it.",
    });
  });

  it("refuses a fact in which the classification joined a secret", async () => {
    const kp = await setUp();
    const key = `sk-${"a1B2c3D4e5F6g7H8i9J0k1L2"}`;
    const split = `${key.slice(0, 10)} ${key.slice(10)}`;
    const result = await remember(
      context(kp, answering(fact, { ...fact, content: `The key is ${key}` })),
      `The key is ${split}`,
    );

    expect(result).toMatchObject({
      status: "error",
      code: "secret-found",
      // The content passed the first check as written.
      message:
        "The classification returned a key or token, perhaps joined from parts of the content. Nothing was stored; call remember again without it.",
    });
    expect(await items(kp, "work")).toEqual([]);
  });

  it("stores a fact whose number tags joined would pass the card check", async () => {
    const kp = await setUp();
    const note =
      "Budget 2026: 3200 travel, 1500 hardware, 2400 rent, 3100 pay.";
    // "3200150024003100" passes the Luhn check, as a card number would.
    const tags = ["3200", "1500", "2400", "3100"];
    expect(findSecret(tags.join(""))).toBe("card number");
    const result = await remember(
      context(kp, answering({ ...fact, content: note, tags })),
      note,
    );

    expect(result).toMatchObject({ status: "ok" });
    expect(await items(kp, "work")).toHaveLength(1);
  });

  it.each([
    ["a tag", { tags: [`AKIA${"ABCDEFGHJKLMNPQR"}`] }],
    ["two tags", { tags: [`AKIA${"ABCDEFGH"}`, "JKLMNPQR"] }],
    [
      "tags read with spaces between them",
      { tags: ["-----BEGIN", "RSA", "PRIVATE", "KEY-----"] },
    ],
    [
      "a proposed topic",
      { topic: null, proposedTopic: `sk-${"abcdefghijkmnopqrstuvwxy"}` },
    ],
  ])("refuses a secret the classification put into %s", async (_, change) => {
    const kp = await setUp();
    const result = await remember(
      context(kp, answering({ ...fact, ...change })),
      fact.content,
    );

    expect(result).toMatchObject({ status: "error", code: "secret-found" });
    expect(await items(kp, "work")).toEqual([]);
    expect(await items(kp, "private")).toEqual([]);
  });

  it.each([
    ["spaces only", "   \n "],
    ["nothing", ""],
    ["more than 8000 characters", "x".repeat(8001)],
  ])("refuses content of %s as invalid input", async (_, content) => {
    const kp = await setUp();
    const result = await remember(context(kp, answering(fact)), content);

    expect(result).toEqual({
      status: "error",
      code: "invalid-input",
      message:
        "content: 1 to 8000 characters, at least one of them not a space.",
    });
  });

  /** The session's fetch, failing every write into memory/ from the nth on. */
  const failingWrites =
    (from: number, status: number): typeof fetch =>
    (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (init?.method === "PUT" && url.includes("/memory/")) {
        from -= 1;
        if (from < 0) return Promise.resolve(new Response(null, { status }));
      }
      return session.fetch(input, init);
    };

  it("reports a refused first write as an unreachable Pod", async () => {
    const kp = await setUp();
    const result = await remember(
      { ...context(kp, answering(fact)), fetch: failingWrites(0, 403) },
      fact.content,
    );

    expect(result).toMatchObject({
      status: "error",
      code: "own-pod-unreachable",
    });
    expect(await items(kp, "work")).toEqual([]);
  });

  it("names what was stored when a later write fails", async () => {
    const kp = await setUp();
    const second = { ...fact, content: "Lena takes over the frontend." };
    const result = await remember(
      { ...context(kp, answering(fact, second)), fetch: failingWrites(1, 500) },
      `${fact.content} ${second.content}`,
    );

    expect(result).toMatchObject({ status: "error", code: "write-incomplete" });
    const [stored] = await items(kp, "work");
    expect(result.status === "error" && result.message).toContain(
      String(stored?.identifier),
    );
  });

  it("reports a server error on the first write as an unreachable Pod", async () => {
    // Specification 1.4: a server error counts as unreachable, also for
    // a single item.
    const kp = await setUp();
    const result = await remember(
      { ...context(kp, answering(fact)), fetch: failingWrites(0, 500) },
      fact.content,
    );

    expect(result).toMatchObject({
      status: "error",
      code: "own-pod-unreachable",
    });
  });

  it("reports a topic list that fails on the server as an unreachable Pod", async () => {
    const kp = await setUp();
    const failing: typeof fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      return url.endsWith("/settings/topics.ttl")
        ? Promise.resolve(new Response(null, { status: 500 }))
        : session.fetch(input, init);
    };
    const result = await remember(
      { ...context(kp, answering(fact)), fetch: failing },
      fact.content,
    );

    expect(result).toMatchObject({
      status: "error",
      code: "own-pod-unreachable",
    });
    expect(await items(kp, "private")).toEqual([]);
  });

  it("writes an item only where nothing lies yet", async () => {
    const kp = await setUp();
    const conditions: (string | null)[] = [];
    const watching: typeof fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (init?.method === "PUT" && url.includes("/memory/"))
        conditions.push(new Headers(init.headers).get("if-none-match"));
      return session.fetch(input, init);
    };
    await remember(
      { ...context(kp, answering(fact)), fetch: watching },
      fact.content,
    );

    expect(conditions).toEqual(["*"]);
  });

  it("holds back an item whose topic has no container, and says so", async () => {
    // Writing into it would let the server make the container without
    // an ACL of its own, so that the layout of specification 1.2 no
    // longer held (Amelia's review of PR #169).
    const kp = await setUp({ folders: ["health"] });
    const result = await remember(context(kp, answering(fact)), fact.content);

    expect(result).toMatchObject({
      status: "ok",
      facts: [
        { topic: "work", state: "waiting", reasons: ["topic-folder-missing"] },
      ],
      warnings: ["topic-folder-missing"],
    });
    expect(await items(kp, "private")).toHaveLength(1);
    const folder = await session.fetch(`${kp}memory/work/`, { method: "HEAD" });
    expect(folder.status).toBe(404);
  });

  it("asks for no container and names no missing folder when another reason holds the fact back", async () => {
    const kp = await setUp({ folders: ["health"] });
    const rule = { ...fact, memoryType: "procedural" };
    const heads: string[] = [];
    const watching: typeof fetch = (input, init) => {
      if (init?.method === "HEAD")
        heads.push(input instanceof Request ? input.url : input.toString());
      return session.fetch(input, init);
    };
    const result = await remember(
      { ...context(kp, answering(rule)), fetch: watching },
      fact.content,
    );

    expect(result).toMatchObject({
      facts: [{ state: "waiting", reasons: ["procedural"] }],
      warnings: [],
    });
    expect(heads).toEqual([]);
  });

  it("reports an unreachable Pod and writes nothing", async () => {
    const kp = `${base}nobody-${crypto.randomUUID()}/`;
    const result = await remember(
      {
        ...context(kp, answering(fact)),
        fetch: () => Promise.reject(new TypeError("fetch failed")),
      },
      fact.content,
    );

    expect(result).toMatchObject({
      status: "error",
      code: "own-pod-unreachable",
    });
  });
});

// ---- the check before a write (task 5.3; ADR-0016, ADR-0029, ADR-0052)

/** An item written straight into a container, as an earlier call would. */
async function stored(
  kp: string,
  container: string,
  values: Partial<MemoryItem> & { content: string },
): Promise<string> {
  const identifier = `urn:uuid:${crypto.randomUUID()}`;
  const item: MemoryItem = {
    "@context": itemContext,
    "@id": "",
    "@type": "MemoryItem",
    identifier,
    memoryType: "semantic",
    topic: "work",
    tags: [],
    sensitivity: "low",
    confidence: 0.9,
    onwardSharing: "allowed",
    aboutOtherPerson: false,
    "prov:wasAttributedTo": agent,
    "prov:generatedAtTime": "2026-12-01T10:00:00Z",
    ...values,
  };
  const written = await write(
    session.fetch,
    `${kp}memory/${container}/${itemFileName(identifier)}`,
    JSON.stringify(item),
    { contentType: "application/ld+json" },
  );
  expect(written.status).toBe("written");
  return identifier;
}

/** A checker that answers `answer` and keeps what it was asked. */
function deciding(answer: unknown) {
  const asked: CheckInput[] = [];
  const checker: Checker = (input) => {
    asked.push(input);
    return Promise.resolve(answer);
  };
  return { asked, checker };
}

const said = (content: string, values: object = {}) =>
  answering({ ...fact, content, ...values });

describe("remember, the check before a write", () => {
  it("writes nothing for a fact the topic holds already, and names that item", async () => {
    const kp = await setUp();
    const old = await stored(kp, "work", {
      content: "The release is planned for March.",
    });
    const { asked, checker } = deciding({ decision: "nothing", item: 1 });

    const result = await remember(
      context(kp, said(fact.content), checker),
      fact.content,
    );

    expect(result).toMatchObject({
      status: "ok",
      warnings: [],
      facts: [
        {
          identifier: old,
          content: "The release is planned for March.",
          topic: "work",
          outcome: "unchanged",
          state: "stored",
          replaces: null,
          reasons: [],
        },
      ],
    });
    expect(await items(kp, "work")).toHaveLength(1);
    // Only the fact and the items' content go to the model.
    expect(asked).toEqual([
      {
        fact: { content: fact.content },
        items: [{ number: 1, content: "The release is planned for March." }],
      },
    ]);
  });

  it("writes a fact that makes an item out of date as a new item that replaces it", async () => {
    const kp = await setUp();
    const old = await stored(kp, "work", {
      content: "The release is planned for 1 March.",
    });
    const { checker } = deciding({ decision: "replace", item: 1 });

    const result = await remember(
      context(kp, said(fact.content), checker),
      fact.content,
    );

    expect(result).toMatchObject({
      status: "ok",
      facts: [{ outcome: "replaced", replaces: old, state: "stored" }],
    });
    const written = (await items(kp, "work")).find(
      (item) => item.identifier !== old,
    );
    expect(written).toMatchObject({ content: fact.content, supersedes: old });
    // The old item stays; it is replaced, never changed or deleted.
    expect(await items(kp, "work")).toHaveLength(2);
  });

  it("asks no model when the search finds nothing, and compares only within the fact's topic", async () => {
    const kp = await setUp();
    await stored(kp, "health", { content: fact.content, topic: "health" });
    // No word in common with the fact: the search finds nothing.
    await stored(kp, "work", { content: "Coffee beans run out often." });
    const { asked, checker } = deciding({ decision: "nothing", item: 1 });

    const result = await remember(
      context(kp, said(fact.content), checker),
      fact.content,
    );

    expect(asked).toEqual([]);
    expect(result).toMatchObject({ facts: [{ outcome: "added" }] });
  });

  it("offers at most five items, the content only", async () => {
    const kp = await setUp();
    for (let n = 0; n < 7; n += 1)
      await stored(kp, "work", {
        content: `The release ${n.toString()} is planned.`,
      });
    const { asked, checker } = deciding({ decision: "add", item: null });

    await remember(context(kp, said(fact.content), checker), fact.content);

    expect(asked[0]?.items).toHaveLength(5);
    expect(asked[0]?.items.map((item) => item.number)).toEqual([1, 2, 3, 4, 5]);
    for (const item of asked[0]?.items ?? [])
      expect(Object.keys(item)).toEqual(["number", "content"]);
  });

  it("finds a fact said again while the first waits, and writes nothing", async () => {
    const kp = await setUp({ sharedTopics: shared("work") });
    const waiting = await stored(kp, "private", {
      content: fact.content,
      memoryType: "procedural",
      confirmation: "waiting",
    });
    const { checker } = deciding({ decision: "nothing", item: 1 });
    const rule = "Releases are planned for March.";

    const result = await remember(
      context(kp, said(rule, { memoryType: "procedural" }), checker),
      rule,
    );

    expect(result).toMatchObject({
      facts: [{ identifier: waiting, outcome: "unchanged", state: "waiting" }],
    });
    expect(await items(kp, "private")).toHaveLength(1);
  });

  it("never compares with a declined item", async () => {
    const kp = await setUp();
    await stored(kp, "private", {
      content: fact.content,
      confirmation: "declined",
    });
    const { asked, checker } = deciding({ decision: "nothing", item: 1 });

    const result = await remember(
      context(kp, said(fact.content), checker),
      fact.content,
    );

    expect(asked).toEqual([]);
    expect(result).toMatchObject({ facts: [{ outcome: "added" }] });
  });

  it("adds instead of replacing what a rule keeps: an episode, a rule by a fact, a waiting item", async () => {
    const cases: [string, Partial<MemoryItem>, object][] = [
      // ADR-0029: an episodic fact only adds.
      ["work", {}, { memoryType: "episodic" }],
      // #116: an episodic item is never replaced.
      [
        "work",
        { memoryType: "episodic", occurredAt: "2026-11-01T10:00:00Z" },
        {},
      ],
      // ADR-0052: a fact never replaces a rule.
      ["work", { memoryType: "procedural" }, {}],
      // A waiting item is replaced only by a fact that is not held
      // back itself (ADR-0074); a procedural fact always waits.
      ["private", { confirmation: "waiting" }, { memoryType: "procedural" }],
    ];
    for (const [container, old, values] of cases) {
      const kp = await setUp();
      await stored(kp, container, {
        content: "The release is planned for 1 March.",
        ...old,
      });
      const { checker } = deciding({ decision: "replace", item: 1 });

      const result = await remember(
        context(kp, said(fact.content, values), checker),
        fact.content,
      );

      expect(result, JSON.stringify(old)).toMatchObject({
        facts: [{ outcome: "added", replaces: null }],
      });
      const all = [
        ...(await items(kp, "work")),
        ...(await items(kp, "private")),
      ];
      expect(all.some((item) => "supersedes" in item)).toBe(false);
    }
  });

  it("replaces a waiting item by a fact that is stored at once, so that releasing it later changes nothing", async () => {
    const kp = await setUp();
    const waiting = await stored(kp, "private", {
      content: "The release is planned for 1 March.",
      confirmation: "waiting",
    });
    const { checker } = deciding({ decision: "replace", item: 1 });

    const result = await remember(
      context(kp, said(fact.content), checker),
      fact.content,
    );

    expect(result).toMatchObject({
      facts: [{ outcome: "replaced", replaces: waiting, state: "stored" }],
    });
    const [written] = await items(kp, "work");
    expect(written).toMatchObject({ supersedes: waiting });
    // The waiting item stays as it is (ADR-0016: never overwritten).
    expect(await items(kp, "private")).toHaveLength(1);
  });

  it("never compares an item whose content the secret check flags, so it never reaches the model", async () => {
    const kp = await setUp();
    await stored(kp, "work", {
      content: "The release password: s3cr3t-value",
    });
    const { asked, checker } = deciding({ decision: "nothing", item: 1 });

    const result = await remember(
      context(kp, said(fact.content), checker),
      fact.content,
    );

    expect(asked).toEqual([]);
    expect(result).toMatchObject({ facts: [{ outcome: "added" }] });
  });

  it("never compares an item that carries a confirmation outside private", async () => {
    // Left behind by a move that stopped half-way (invariant 5).
    const kp = await setUp();
    await stored(kp, "work", {
      content: fact.content,
      confirmation: "waiting",
    });
    const { asked, checker } = deciding({ decision: "nothing", item: 1 });

    await remember(context(kp, said(fact.content), checker), fact.content);

    expect(asked).toEqual([]);
  });

  it("adds the fact and warns when the model gives no usable answer", async () => {
    for (const answer of [
      undefined,
      null,
      "nothing",
      { decision: "nothing", item: 2 },
      { decision: "replace", item: null },
      { decision: "keep", item: 1 },
      { decision: "nothing", item: "1" },
    ]) {
      const kp = await setUp();
      await stored(kp, "work", { content: fact.content });
      const { checker } = deciding(answer);

      const result = await remember(
        context(kp, said(fact.content), checker),
        fact.content,
      );

      expect(result, JSON.stringify(answer)).toMatchObject({
        status: "ok",
        warnings: ["check-skipped"],
        facts: [{ outcome: "added" }],
      });
      expect(await items(kp, "work")).toHaveLength(2);
    }
  });

  it("counts an item written by an earlier fact of the same call, and not one it replaced", async () => {
    const kp = await setUp();
    const old = await stored(kp, "work", {
      content: "The release is planned for 1 March.",
    });
    const second = "The release is planned for 3 March, confirmed.";
    const answers = [
      { decision: "replace", item: 1 },
      { decision: "nothing", item: 1 },
    ];
    const asked: CheckInput[] = [];
    const checker: Checker = (input) => {
      asked.push(input);
      return Promise.resolve(answers[asked.length - 1]);
    };

    const result = await remember(
      context(kp, answering(fact, { ...fact, content: second }), checker),
      `${fact.content} ${second}`,
    );

    expect(asked[1]?.items.map((item) => item.content)).toEqual([fact.content]);
    expect(result).toMatchObject({
      facts: [{ outcome: "replaced", replaces: old }, { outcome: "unchanged" }],
    });
  });

  it("keeps an item that a held-back fact replaces in the comparison", async () => {
    // The replacing item waits in private, where it replaces nothing
    // (ADR-0016), so the old one still holds for the next fact.
    const kp = await setUp({ sharedTopics: shared("work") });
    const old = await stored(kp, "work", { content: fact.content });
    const rule = "Releases are planned in the first week of a month.";
    const answers = [
      { decision: "replace", item: 1 },
      { decision: "add", item: null },
    ];
    const asked: CheckInput[] = [];
    const checker: Checker = (input) => {
      asked.push(input);
      return Promise.resolve(answers[asked.length - 1]);
    };
    const again = "The release is planned for 3 March, as said.";

    const result = await remember(
      context(
        kp,
        answering(
          { ...fact, content: rule, memoryType: "procedural" },
          { ...fact, content: again },
        ),
        checker,
      ),
      `${rule} ${again}`,
    );

    expect(result).toMatchObject({
      facts: [{ outcome: "replaced", replaces: old, state: "waiting" }, {}],
    });
    expect(asked[1]?.items.map((item) => item.content)).toContain(fact.content);
  });

  it("accepts nothing only from an item of the fact's own type", async () => {
    for (const [old, values] of [
      [{ memoryType: "procedural" }, {}],
      [{}, { memoryType: "procedural" }],
    ] as [Partial<MemoryItem>, object][]) {
      const kp = await setUp();
      await stored(kp, "work", { content: fact.content, ...old });
      const { checker } = deciding({ decision: "nothing", item: 1 });

      const result = await remember(
        context(kp, said(fact.content, values), checker),
        fact.content,
      );

      expect(result, JSON.stringify(old)).toMatchObject({
        status: "ok",
        warnings: [],
        facts: [{ outcome: "added" }],
      });
    }
  });

  it("skips the check, not the write, when the own items cannot be read", async () => {
    const kp = await setUp();
    const elsewhere = await stored(kp, "health", {
      content: "A fact.",
      topic: "health",
    });
    await stored(kp, "work", { content: fact.content });
    // One item file of another topic answers 500.
    const failing: typeof fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      return url.endsWith(itemFileName(elsewhere)) && init?.method !== "PUT"
        ? Promise.resolve(new Response(null, { status: 500 }))
        : session.fetch(input, init);
    };
    const { asked, checker } = deciding({ decision: "nothing", item: 1 });

    const result = await remember(
      { ...context(kp, said(fact.content), checker), fetch: failing },
      fact.content,
    );

    expect(asked).toEqual([]);
    expect(result).toMatchObject({
      status: "ok",
      warnings: ["check-skipped"],
      facts: [{ outcome: "added" }],
    });
    expect(await items(kp, "work")).toHaveLength(2);
  });

  it("names only items it wrote when a later write fails", async () => {
    const kp = await setUp();
    const old = await stored(kp, "work", { content: fact.content });
    const second = "Coffee beans run out often.";
    const third = "Lunch is at noon.";
    const answers = [{ decision: "nothing", item: 1 }];
    const checker: Checker = () => Promise.resolve(answers.shift());
    const classifier = answering(
      fact,
      { ...fact, content: second },
      { ...fact, content: third },
    );
    const failingWrites =
      (from: number, status: number): typeof fetch =>
      (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        if (init?.method === "PUT" && url.includes("/memory/")) {
          from -= 1;
          if (from < 0) return Promise.resolve(new Response(null, { status }));
        }
        return session.fetch(input, init);
      };

    // The first write after a fact held already: the Pod is unreachable.
    const first = await remember(
      { ...context(kp, classifier, checker), fetch: failingWrites(0, 403) },
      `${fact.content} ${second} ${third}`,
    );
    expect(first).toMatchObject({
      status: "error",
      code: "own-pod-unreachable",
    });

    answers.push({ decision: "nothing", item: 1 });
    const later = await remember(
      { ...context(kp, classifier, checker), fetch: failingWrites(1, 409) },
      `${fact.content} ${second} ${third}`,
    );
    expect(later).toMatchObject({ status: "error", code: "write-incomplete" });
    expect(JSON.stringify(later)).not.toContain(old);
  });

  it("logs an answer out of form, without its content", async () => {
    const kp = await setUp();
    await stored(kp, "work", { content: fact.content });
    const lines: string[] = [];
    const { checker } = deciding({ decision: "nothing", item: 7 });

    await remember(
      {
        ...context(kp, said(fact.content), checker),
        log: (line) => lines.push(line),
      },
      fact.content,
    );

    expect(lines).toEqual([
      "The model of the check before a write gave an answer out of form.",
    ]);
  });

  it("asks no model for the check while the classification differs from the Pod's", async () => {
    const kp = await setUp();
    await stored(kp, "work", { content: fact.content });
    const { asked, checker } = deciding({ decision: "nothing", item: 1 });

    await remember(
      {
        ...context(kp, placeholderClassifier, checker),
        classifierMismatch: true,
      },
      fact.content,
    );

    expect(asked).toEqual([]);
  });

  it("compares the valid item, not a waiting one that would replace it", async () => {
    // Replacing the waiting item would leave the valid one in effect
    // next to the new fact (ADR-0074).
    const kp = await setUp();
    const valid = await stored(kp, "work", {
      content: "The release is planned for 1 March.",
    });
    await stored(kp, "private", {
      content: "The release is planned for 2 March.",
      confirmation: "waiting",
      supersedes: valid,
    });
    const { asked, checker } = deciding({ decision: "replace", item: 1 });

    const result = await remember(
      context(kp, said(fact.content), checker),
      fact.content,
    );

    expect(asked[0]?.items.map((item) => item.content)).toEqual([
      "The release is planned for 1 March.",
    ]);
    expect(result).toMatchObject({
      facts: [{ outcome: "replaced", replaces: valid, state: "stored" }],
    });
  });

  it("asks the model once when it gives no answer, and skips the check for the other facts", async () => {
    for (const checker of [
      () => Promise.resolve(undefined),
      () => Promise.reject(new Error("no answer")),
    ] as Checker[]) {
      const kp = await setUp();
      await stored(kp, "work", { content: fact.content });
      const second = "The release is planned for 3 March, as said.";
      let calls = 0;
      const counting: Checker = (input) => {
        calls += 1;
        return checker(input);
      };

      const result = await remember(
        context(kp, answering(fact, { ...fact, content: second }), counting),
        `${fact.content} ${second}`,
      );

      expect(calls).toBe(1);
      expect(result).toMatchObject({
        status: "ok",
        warnings: ["check-skipped"],
        facts: [{ outcome: "added" }, { outcome: "added" }],
      });
    }
  });

  it("still asks for every fact after an answer out of form", async () => {
    const kp = await setUp();
    await stored(kp, "work", { content: fact.content });
    const second = "The release is planned for 3 March, as said.";
    const { asked, checker } = deciding({ decision: "maybe" });

    const result = await remember(
      context(kp, answering(fact, { ...fact, content: second }), checker),
      `${fact.content} ${second}`,
    );

    expect(asked).toHaveLength(2);
    expect(result).toMatchObject({ warnings: ["check-skipped"] });
  });

  it("names the container's topic for an item held already, and names it once", async () => {
    const kp = await setUp();
    // Entered by hand with a topic that is not its container's.
    const old = await stored(kp, "work", {
      content: fact.content,
      topic: "health",
    });
    const second = "The release is planned for 3 March, as said.";
    const { checker } = deciding({ decision: "nothing", item: 1 });

    const result = await remember(
      context(kp, answering(fact, { ...fact, content: second }), checker),
      `${fact.content} ${second}`,
    );

    expect(result).toMatchObject({
      status: "ok",
      facts: [{ identifier: old, outcome: "unchanged", topic: "work" }],
    });
    if (result.status === "ok") expect(result.facts).toHaveLength(1);
  });

  it("logs a null answer as out of form", async () => {
    const kp = await setUp();
    await stored(kp, "work", { content: fact.content });
    const lines: string[] = [];
    const { checker } = deciding(null);

    await remember(
      {
        ...context(kp, said(fact.content), checker),
        log: (line) => lines.push(line),
      },
      fact.content,
    );

    expect(lines).toEqual([
      "The model of the check before a write gave an answer out of form.",
    ]);
  });
});
