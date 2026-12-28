// `promote` against the local Solid server (task 3.5; specification 1.4,
// "promote"; ADR-0013, ADR-0014, ADR-0016, ADR-0029, ADR-0030,
// ADR-0045).
import { itemContext, list, read, write } from "@knowledge-pods/core";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { signedIn } from "../../../test/signed-in.js";
import type { Checker, CheckInput } from "./check.js";
import { promote, type PromoteContext } from "./promote.js";
import { defaultRecallSettings, recall } from "./recall.js";
import { findSecret } from "./secrets.js";

const base = inject("solidServerUrl");
const { owner } = inject("solidAccounts");
const agents = inject("solidAgents");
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
<#product> a kp:Topic ; kp:topicIdentifier "product" ; rdfs:label "Product" .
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
  sharedTopics?: string;
  privacyMd?: string;
  topics?: string | null;
  /** The topic containers that exist; by default all of the list. */
  folders?: string[];
}

/** A fresh app folder with the settings documents given. */
async function setUp(pod: Pod = {}): Promise<string> {
  const kp = `${base}owner/promote-test-${crypto.randomUUID()}/`;
  const docs: [string, string | null | undefined, string, string][] = [
    ["topics.ttl", pod.topics, topicsTtl, "text/turtle"],
    ["shared-topics.ttl", pod.sharedTopics, shared(), "text/turtle"],
    ["privacy.md", pod.privacyMd, privacy(), "text/markdown"],
  ];
  for (const [name, value, fallback, contentType] of docs) {
    if (value === null) continue;
    const done = await write(
      session.fetch,
      `${kp}settings/${name}`,
      value ?? fallback,
      { contentType },
    );
    expect(done.status).toBe("written");
  }
  for (const topic of pod.folders ?? [
    "work",
    "product",
    "health",
    "family",
    "relatives",
    "private",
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

/** Writes an item into a container and returns its identifier. */
async function store(
  kp: string,
  container: string,
  values: Record<string, unknown> = {},
  uuid: string = crypto.randomUUID(),
): Promise<string> {
  const item: Record<string, unknown> = {
    "@context": itemContext,
    "@id": "",
    "@type": "MemoryItem",
    identifier: `urn:uuid:${uuid}`,
    memoryType: "semantic",
    topic: container === "private" ? "work" : container,
    content: "The release is planned for 3 March.",
    tags: ["release"],
    sensitivity: "low",
    confidence: 0.9,
    onwardSharing: "allowed",
    aboutOtherPerson: false,
    "prov:wasAttributedTo": agent,
    "prov:generatedAtTime": "2026-11-20T09:30:00Z",
    ...values,
  };
  for (const key of Object.keys(item))
    if (item[key] === undefined) delete item[key];
  const done = await write(
    session.fetch,
    `${kp}memory/${container}/${uuid}.jsonld`,
    JSON.stringify(item),
    { contentType: "application/ld+json" },
  );
  expect(done.status).toBe("written");
  return `urn:uuid:${uuid}`;
}

const context = (
  kp: string,
  values: Partial<PromoteContext> = {},
): PromoteContext => ({
  fetch: session.fetch,
  appFolder: kp,
  // By default the check before a write finds nothing.
  checker: () => Promise.resolve({ decision: "add", item: null }),
  classifierMismatch: false,
  ...values,
});

/** Where the item lies now: the containers that hold its file. */
async function whereIs(kp: string, identifier: string): Promise<string[]> {
  const file = `${identifier.slice("urn:uuid:".length)}.jsonld`;
  const memory = `${kp}memory/`;
  const containers = await list(session.fetch, memory);
  if (containers.status !== "ok") throw new Error(containers.status);
  const found: string[] = [];
  for (const container of containers.members) {
    const items = await list(session.fetch, container);
    if (items.status === "ok" && items.members.includes(`${container}${file}`))
      found.push(container.slice(memory.length, -1));
  }
  return found.sort();
}

async function itemAt(
  kp: string,
  container: string,
  identifier: string,
): Promise<Record<string, unknown>> {
  const file = `${identifier.slice("urn:uuid:".length)}.jsonld`;
  const result = await read(session.fetch, `${kp}memory/${container}/${file}`);
  if (result.status !== "ok") throw new Error(result.status);
  return JSON.parse(result.body) as Record<string, unknown>;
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
const older = { "prov:generatedAtTime": "2026-10-01T09:30:00Z" };
const newer = { "prov:generatedAtTime": "2026-12-01T09:30:00Z" };

describe("promote, the check before a write (#242)", () => {
  it("writes nothing when the target holds the fact already, and names that item", async () => {
    const kp = await setUp();
    const there = await store(kp, "product", {
      content: "The release is on 3 March.",
    });
    const id = await store(kp, "work");
    const { asked, checker } = deciding({ decision: "nothing", item: 1 });

    const result = await promote(context(kp, { checker }), {
      item: id,
      target: "product",
    });

    expect(result).toMatchObject({
      status: "ok",
      output: {
        identifier: id,
        topic: "work",
        state: "stored",
        outcome: "unchanged",
        existing: {
          identifier: there,
          content: "The release is on 3 March.",
          state: "stored",
          newer: false,
        },
        warnings: [],
      },
    });
    expect(await whereIs(kp, id)).toEqual(["work"]);
    expect((await itemAt(kp, "work", id)).topic).toBe("work");
    // Only the contents go to the model.
    expect(asked).toEqual([
      {
        fact: { content: "The release is planned for 3 March." },
        items: [{ number: 1, content: "The release is on 3 March." }],
      },
    ]);
  });

  it("leaves an item waiting that the target holds already", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    await store(kp, "product");
    const id = await store(kp, "private", { confirmation: "waiting" });
    const { checker } = deciding({ decision: "nothing", item: 1 });

    const result = await promote(context(kp, { checker }), {
      item: id,
      target: "product",
    });

    expect(result).toMatchObject({
      output: { topic: "work", state: "waiting", outcome: "unchanged" },
    });
    expect((await itemAt(kp, "private", id)).topic).toBe("work");
  });

  it("says so when the item that holds the fact only waits", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    await store(kp, "private", { topic: "product", confirmation: "waiting" });
    const id = await store(kp, "work");
    const { checker } = deciding({ decision: "nothing", item: 1 });

    expect(
      await promote(context(kp, { checker }), { item: id, target: "product" }),
    ).toMatchObject({
      output: { outcome: "unchanged", existing: { state: "waiting" } },
    });
  });

  it("an item that waits takes nothing of the topic it leaves out of effect", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    const bern = await store(kp, "work", older);
    const basel = await store(kp, "product", older);
    // Once confirmed for product, it would replace the one there.
    const waiting = (supersedes: unknown) =>
      store(kp, "private", {
        topic: "product",
        confirmation: "waiting",
        supersedes,
      });

    // What the check of the new target finds takes its place.
    const { checker } = deciding({ decision: "replace", item: 1 });
    const other = await waiting(basel);
    await promote(context(kp, { checker }), { item: other, target: "work" });
    expect((await itemAt(kp, "work", other)).supersedes).toBe(bern);

    // Never confirmed, it goes into a topic without readers instead. The
    // link to an item elsewhere stays, or that one would come back.
    const both = await waiting([bern, basel]);
    await promote(context(kp), { item: both, target: "health" });
    expect((await itemAt(kp, "health", both)).supersedes).toBe(bern);

    const one = await waiting(basel);
    expect(
      await promote(context(kp), { item: one, target: "health" }),
    ).toMatchObject({ output: { warnings: ["replacement-dropped"] } });
    expect(await itemAt(kp, "health", one)).not.toHaveProperty("supersedes");
  });

  it.each<[string, string, string, string[], string]>([
    ["deleted", "work", "delete", [], "add"],
    ["withdrawn", "work", "withdraw", [], "add"],
    ["declined", "private", "decline", [], "add"],
    [
      "deleted, for a topic with readers",
      "private",
      "delete",
      ["product"],
      "add",
    ],
    ["deleted, held by the target already", "work", "delete", [], "nothing"],
  ])(
    "an item is not moved when the owner acts while the model thinks: %s",
    async (_, container, action, readers, decision) => {
      const kp = await setUp({ sharedTopics: shared(...readers) });
      await store(kp, "product");
      const id = await store(
        kp,
        container,
        container === "private" ? { confirmation: "waiting" } : {},
      );
      const url = `${kp}memory/${container}/${id.slice("urn:uuid:".length)}.jsonld`;
      const checker: Checker = async () => {
        if (action === "delete") {
          const gone = await session.fetch(url, { method: "DELETE" });
          await gone.body?.cancel();
          expect(gone.ok).toBe(true);
        } else {
          const done = await write(
            session.fetch,
            url,
            JSON.stringify({
              ...(await itemAt(kp, container, id)),
              ...(action === "withdraw"
                ? { invalidatedAt: "2026-12-02T10:00:00Z" }
                : { confirmation: "declined" }),
            }),
            { contentType: "application/ld+json" },
          );
          expect(done.status).toBe("written");
        }
        return { decision, item: decision === "add" ? null : 1 };
      };

      expect(
        await promote(context(kp, { checker }), {
          item: id,
          target: "product",
        }),
      ).toMatchObject({ status: "error", code: "write-incomplete" });
      expect(await whereIs(kp, id)).toEqual(
        action === "delete" ? [] : [container],
      );
    },
  );

  it.each(["nothing", "replace"])(
    "an item that left the target while the model thinks counts for nothing: %s",
    async (decision) => {
      const kp = await setUp();
      const there = await store(kp, "product", older);
      const id = await store(kp, "work");
      const checker: Checker = async () => {
        // The owner moves it to another topic.
        const file = `${there.slice("urn:uuid:".length)}.jsonld`;
        const done = await write(
          session.fetch,
          `${kp}memory/health/${file}`,
          JSON.stringify({
            ...(await itemAt(kp, "product", there)),
            topic: "health",
          }),
          { contentType: "application/ld+json" },
        );
        expect(done.status).toBe("written");
        const gone = await session.fetch(`${kp}memory/product/${file}`, {
          method: "DELETE",
        });
        await gone.body?.cancel();
        expect(gone.ok).toBe(true);
        return { decision, item: 1 };
      };

      expect(
        await promote(context(kp, { checker }), {
          item: id,
          target: "product",
        }),
      ).toMatchObject({ output: { outcome: "moved", existing: null } });
      expect(await itemAt(kp, "product", id)).not.toHaveProperty("supersedes");
    },
  );

  // As `kp item edit` does: the old item stays as it is, a new one
  // replaces it.
  it("an item edited while the model thinks is not moved", async () => {
    const kp = await setUp();
    await store(kp, "product", older);
    const id = await store(kp, "work");
    const checker: Checker = async () => {
      await store(kp, "work", { ...newer, supersedes: id });
      return { decision: "replace", item: 1 };
    };

    expect(
      await promote(context(kp, { checker }), { item: id, target: "product" }),
    ).toMatchObject({ status: "error", code: "write-incomplete" });
    expect(await whereIs(kp, id)).toEqual(["work"]);
  });

  it("an item of the target edited while the model thinks is not the same any more", async () => {
    const kp = await setUp();
    const there = await store(kp, "product", older);
    const id = await store(kp, "work");
    const checker: Checker = async () => {
      await store(kp, "product", {
        ...newer,
        content: "The release is planned for 9 April.",
        supersedes: there,
      });
      return { decision: "nothing", item: 1 };
    };

    expect(
      await promote(context(kp, { checker }), { item: id, target: "product" }),
    ).toMatchObject({ output: { outcome: "moved", existing: null } });
  });

  it.each(["nothing", "replace"])(
    "says so when the target cannot be read again after the model answered: %s",
    async (decision) => {
      const kp = await setUp();
      const there = await store(kp, "product", older);
      const id = await store(kp, "work");
      const file = `${there.slice("urn:uuid:".length)}.jsonld`;
      let answered = false;
      const failing: typeof fetch = (input, init) =>
        answered && new Request(input, init).url.endsWith(file)
          ? Promise.resolve(new Response(null, { status: 503 }))
          : session.fetch(input, init);
      const checker: Checker = () => {
        answered = true;
        return Promise.resolve({ decision, item: 1 });
      };

      expect(
        await promote(context(kp, { checker, fetch: failing }), {
          item: id,
          target: "product",
        }),
      ).toMatchObject({
        output: { outcome: "moved", warnings: ["check-skipped"] },
      });
    },
  );

  it("an item that names the other one already replaces it, also if both are as old", async () => {
    const kp = await setUp();
    const there = await store(kp, "product");
    const id = await store(kp, "private", {
      topic: "product",
      confirmation: "waiting",
      supersedes: there,
    });
    const { checker } = deciding({ decision: "replace", item: 1 });

    expect(
      await promote(context(kp, { checker }), { item: id, target: "product" }),
    ).toMatchObject({
      output: { outcome: "replaced", existing: { identifier: there } },
    });
  });

  it("compares an event only with those of its own day", async () => {
    const kp = await setUp();
    const event = { memoryType: "episodic", content: "We had the retro." };
    await store(kp, "product", {
      ...event,
      occurredAt: "2026-12-02T09:00:00Z",
    });
    const same = await store(kp, "product", {
      ...event,
      occurredAt: "2026-12-09T09:00:00Z",
    });
    const id = await store(kp, "work", {
      ...event,
      occurredAt: "2026-12-09T09:00:00Z",
    });
    const { asked, checker } = deciding({ decision: "nothing", item: 1 });

    expect(
      await promote(context(kp, { checker }), { item: id, target: "product" }),
    ).toMatchObject({
      output: { outcome: "unchanged", existing: { identifier: same } },
    });
    expect(asked[0]?.items).toHaveLength(1);
  });

  it("a rename of the target that starts while the model thinks is seen", async () => {
    const kp = await setUp();
    await store(kp, "product");
    const id = await store(kp, "work");
    const checker: Checker = async () => {
      const done = await write(
        session.fetch,
        `${kp}settings/topics.ttl`,
        topicsTtl.replace(
          'kp:topicIdentifier "product"',
          'kp:topicIdentifier "product" ; kp:renamedTo <#relatives>',
        ),
        { contentType: "text/turtle" },
      );
      expect(done.status).toBe("written");
      return { decision: "add", item: null };
    };

    expect(
      await promote(context(kp, { checker }), { item: id, target: "product" }),
    ).toMatchObject({ status: "error", code: "topic-unknown" });
    expect(await whereIs(kp, id)).toEqual(["work"]);
  });

  it.each<[string, string, string]>([
    ["another day is another event", "2026-12-02T09:00:00Z", "moved"],
    ["the same day is the same one", "2026-12-09T18:00:00Z", "unchanged"],
  ])("an event told in the same words: %s", async (_, occurredAt, outcome) => {
    const kp = await setUp();
    const event = { memoryType: "episodic", content: "We had the retro." };
    await store(kp, "product", { ...event, occurredAt });
    const id = await store(kp, "work", {
      ...event,
      occurredAt: "2026-12-09T09:00:00Z",
    });
    const { checker } = deciding({ decision: "nothing", item: 1 });

    expect(
      await promote(context(kp, { checker }), {
        item: id,
        target: "product",
      }),
    ).toMatchObject({ output: { outcome } });
  });

  it("reads who the target is shared with after the model answered", async () => {
    const kp = await setUp();
    await store(kp, "product");
    const id = await store(kp, "work", { sensitivity: "high" });
    const checker: Checker = async () => {
      // The owner shares the topic while the model thinks.
      const done = await write(
        session.fetch,
        `${kp}settings/shared-topics.ttl`,
        shared("product"),
        { contentType: "text/turtle" },
      );
      expect(done.status).toBe("written");
      return { decision: "add", item: null };
    };

    expect(
      await promote(context(kp, { checker }), { item: id, target: "product" }),
    ).toMatchObject({ output: { state: "waiting" } });
    expect(await whereIs(kp, id)).toEqual(["private"]);
  });

  it("replaces an item of the target written before it, which stays", async () => {
    const kp = await setUp();
    const there = await store(kp, "product", older);
    const id = await store(kp, "work");
    const { checker } = deciding({ decision: "replace", item: 1 });

    const result = await promote(context(kp, { checker }), {
      item: id,
      target: "product",
    });

    expect(result).toMatchObject({
      output: {
        topic: "product",
        state: "stored",
        outcome: "replaced",
        existing: { identifier: there, newer: false },
      },
    });
    expect((await itemAt(kp, "product", id)).supersedes).toBe(there);
    expect(await whereIs(kp, there)).toEqual(["product"]);
  });

  it("holds an item back with the item it will replace once confirmed", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    const there = await store(kp, "product", older);
    const id = await store(kp, "work", { sensitivity: "medium" });
    const { checker } = deciding({ decision: "replace", item: 1 });

    const result = await promote(context(kp, { checker }), {
      item: id,
      target: "product",
    });

    expect(result).toMatchObject({
      output: { state: "waiting", outcome: "replaced" },
    });
    expect(await itemAt(kp, "private", id)).toMatchObject({
      confirmation: "waiting",
      supersedes: there,
    });
  });

  it.each<[string, Record<string, unknown>, boolean]>([
    ["newer", newer, true],
    ["written at the same time", {}, false],
  ])(
    "does not replace an item of the target that is %s, but names it",
    async (_, values, isNewer) => {
      const kp = await setUp();
      const there = await store(kp, "product", values);
      const id = await store(kp, "work");
      const { checker } = deciding({ decision: "replace", item: 1 });

      const result = await promote(context(kp, { checker }), {
        item: id,
        target: "product",
      });

      expect(result).toMatchObject({
        output: {
          topic: "product",
          state: "stored",
          outcome: "moved",
          existing: { identifier: there, newer: isNewer },
        },
      });
      expect(await itemAt(kp, "product", id)).not.toHaveProperty("supersedes");
    },
  );

  it("replaces an item of the target next to the ones it replaces already (ADR-0084)", async () => {
    const kp = await setUp();
    const bern = await store(kp, "work", {
      ...older,
      content: "I live in Bern.",
    });
    const id = await store(kp, "work", {
      content: "I live in Zurich.",
      supersedes: bern,
    });
    const { checker } = deciding({ decision: "replace", item: 1 });
    const move = async (target: string) => {
      const result = await promote(context(kp, { checker }), {
        item: id,
        target,
      });
      expect(result).toMatchObject({ output: { outcome: "replaced" } });
      return (await itemAt(kp, target, id)).supersedes;
    };

    const basel = await store(kp, "product", {
      ...older,
      content: "I live in Basel.",
    });
    expect(await move("product")).toEqual([bern, basel]);
    const chur = await store(kp, "health", {
      ...older,
      content: "I live in Chur.",
    });
    expect(await move("health")).toEqual([bern, basel, chur]);

    const found = await recall(
      { query: "live" },
      {
        fetch: session.fetch,
        memory: `${kp}memory/`,
        settings: defaultRecallSettings,
      },
    );
    if (found.status !== "ok") throw new Error(found.code);
    expect(found.output.own.facts.map((item) => item.identifier)).toEqual([id]);
  });

  it("names an item once that it waits to replace already", async () => {
    const kp = await setUp();
    const there = await store(kp, "product", older);
    const id = await store(kp, "private", {
      topic: "product",
      confirmation: "waiting",
      supersedes: there,
    });
    const { checker } = deciding({ decision: "replace", item: 1 });

    const result = await promote(context(kp, { checker }), {
      item: id,
      target: "product",
    });

    expect(result).toMatchObject({ output: { outcome: "replaced" } });
    expect((await itemAt(kp, "product", id)).supersedes).toBe(there);
  });

  it("is never compared with itself: an item that waits for the target already", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    const id = await store(kp, "private", {
      topic: "product",
      confirmation: "waiting",
    });
    const { asked, checker } = deciding({ decision: "nothing", item: 1 });

    const result = await promote(context(kp, { checker }), {
      item: id,
      target: "product",
    });

    expect(asked).toEqual([]);
    expect(result).toMatchObject({
      output: { state: "waiting", outcome: "moved", existing: null },
    });
  });

  it.each<[string, Record<string, unknown>]>([
    [
      "an episodic item",
      { memoryType: "episodic", occurredAt: "2026-10-01T09:00:00Z" },
    ],
    ["a rule, by a fact", { memoryType: "procedural" }],
  ])("a replace that a rule forbids moves the item: %s", async (_, there) => {
    const kp = await setUp();
    await store(kp, "product", { ...older, ...there });
    const id = await store(kp, "work");
    const { asked, checker } = deciding({ decision: "replace", item: 1 });

    const result = await promote(context(kp, { checker }), {
      item: id,
      target: "product",
    });

    expect(asked).toHaveLength(1);
    expect(result).toMatchObject({
      output: { state: "stored", outcome: "moved", existing: null },
    });
    expect(await itemAt(kp, "product", id)).not.toHaveProperty("supersedes");
  });

  it("two waiting items both wait, and the other one is named", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    const there = await store(kp, "private", {
      ...older,
      topic: "product",
      confirmation: "waiting",
    });
    const id = await store(kp, "work", { sensitivity: "medium" });
    const { checker } = deciding({ decision: "replace", item: 1 });

    const result = await promote(context(kp, { checker }), {
      item: id,
      target: "product",
    });

    expect(result).toMatchObject({
      output: {
        state: "waiting",
        outcome: "moved",
        existing: { identifier: there },
      },
    });
    expect(await itemAt(kp, "private", id)).not.toHaveProperty("supersedes");
  });

  it("files an item that is replaced itself without the check", async () => {
    const kp = await setUp();
    await store(kp, "product", older);
    const id = await store(kp, "work");
    await store(kp, "health", { ...newer, supersedes: id });
    const { asked, checker } = deciding({ decision: "replace", item: 1 });

    const result = await promote(context(kp, { checker }), {
      item: id,
      target: "product",
    });

    expect(asked).toEqual([]);
    expect(result).toMatchObject({ output: { outcome: "moved" } });
    expect(await itemAt(kp, "product", id)).not.toHaveProperty("supersedes");
  });

  it.each<[string, Checker]>([
    ["no answer", () => Promise.reject(new Error("no answer"))],
    ["an answer out of form", () => Promise.resolve({ decision: "delete" })],
  ])("moves the item and says so on %s", async (_, checker) => {
    const kp = await setUp();
    await store(kp, "product");
    const id = await store(kp, "work");

    const result = await promote(context(kp, { checker }), {
      item: id,
      target: "product",
    });

    expect(result).toMatchObject({
      output: { outcome: "moved", warnings: ["check-skipped"] },
    });
    expect(await whereIs(kp, id)).toEqual(["product"]);
  });

  it("moves the item and says so when another item cannot be read", async () => {
    const kp = await setUp();
    const there = await store(kp, "product");
    const id = await store(kp, "work");
    const file = `${there.slice("urn:uuid:".length)}.jsonld`;
    const failing: typeof fetch = (input, init) =>
      new Request(input, init).url.endsWith(file)
        ? Promise.resolve(new Response(null, { status: 500 }))
        : session.fetch(input, init);
    const { asked, checker } = deciding({ decision: "nothing", item: 1 });

    const result = await promote(context(kp, { checker, fetch: failing }), {
      item: id,
      target: "product",
    });

    expect(asked).toEqual([]);
    expect(result).toMatchObject({
      output: { outcome: "moved", warnings: ["check-skipped"] },
    });
  });

  it("calls no model while the Pod does not agree with the classification", async () => {
    const kp = await setUp();
    await store(kp, "product");
    const id = await store(kp, "work");
    const { asked, checker } = deciding({ decision: "nothing", item: 1 });

    const result = await promote(
      context(kp, { checker, classifierMismatch: true }),
      { item: id, target: "product" },
    );

    expect(asked).toEqual([]);
    expect(result).toMatchObject({
      output: { outcome: "moved", warnings: ["classifier-mismatch"] },
    });
  });
});

describe("promote, where an item goes", () => {
  it("moves an item into a topic without readers, under the same identifier, and leaves no copy", async () => {
    const kp = await setUp();
    const id = await store(kp, "work");

    const result = await promote(context(kp), { item: id, target: "product" });

    expect(result).toEqual({
      status: "ok",
      output: {
        identifier: id,
        topic: "product",
        state: "stored",
        asked: false,
        outcome: "moved",
        existing: null,
        warnings: [],
        answer: null,
      },
    });
    expect(await whereIs(kp, id)).toEqual(["product"]);
    const moved = await itemAt(kp, "product", id);
    expect(moved.topic).toBe("product");
    expect(moved.identifier).toBe(id);
    expect(moved.content).toBe("The release is planned for 3 March.");
  });

  it("a move drops the release and the confirmation: a release covers one topic", async () => {
    const kp = await setUp();
    const id = await store(kp, "work", {
      releasedAt: "2026-11-21T10:00:00Z",
    });

    await promote(context(kp), { item: id, target: "product" });

    const moved = await itemAt(kp, "product", id);
    expect(moved.releasedAt).toBeUndefined();
    expect(moved.confirmation).toBeUndefined();
  });

  it("an item from private into a topic with readers waits, whatever the rules say", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    const id = await store(kp, "private", {
      topic: "work",
      confirmation: "waiting",
    });

    const result = await promote(context(kp), { item: id, target: "product" });

    expect(result).toMatchObject({
      status: "ok",
      output: { topic: "product", state: "waiting", asked: false },
    });
    expect(await whereIs(kp, id)).toEqual(["private"]);
    const held = await itemAt(kp, "private", id);
    expect(held.topic).toBe("product");
    expect(held.confirmation).toBe("waiting");
  });

  it("an item from a topic into a topic with readers moves if it meets no rule", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    const id = await store(kp, "work");

    const result = await promote(context(kp), { item: id, target: "product" });

    expect(result).toMatchObject({ output: { state: "stored" } });
    expect(await whereIs(kp, id)).toEqual(["product"]);
  });

  it.each([
    ["the target always asks", { privacyMd: privacy(["product"]) }, {}],
    ["the item is sensitive", {}, { sensitivity: "medium" }],
    ["the item is uncertain", {}, { confidence: 0.5 }],
    ["the item is about another person", {}, { aboutOtherPerson: true }],
    [
      "its classification was uncertain (ADR-0059)",
      {},
      { uncertainty: ["close-call"] },
    ],
    ["no classification is agreed", {}, {}, true],
  ] as [string, Pod, Record<string, unknown>, boolean?][])(
    "into a topic with readers, an item waits when %s",
    async (_, pod, values, mismatch = false) => {
      const kp = await setUp({ sharedTopics: shared("product"), ...pod });
      const id = await store(kp, "work", values);

      const result = await promote(
        context(kp, { classifierMismatch: mismatch }),
        { item: id, target: "product" },
      );

      expect(result).toMatchObject({ output: { state: "waiting" } });
      expect(await whereIs(kp, id)).toEqual(["private"]);
      expect((await itemAt(kp, "private", id)).topic).toBe("product");
    },
  );

  it("a proposed rule always waits, also for a topic without readers", async () => {
    const kp = await setUp();
    const id = await store(kp, "private", {
      memoryType: "procedural",
      content: "Commits follow Conventional Commits.",
      confirmation: "waiting",
    });

    const result = await promote(context(kp), { item: id, target: "product" });

    expect(result).toMatchObject({ output: { state: "waiting" } });
    expect(await whereIs(kp, id)).toEqual(["private"]);
  });

  it("a list of shared topics that cannot be read makes every topic shared", async () => {
    const kp = await setUp({ sharedTopics: "not turtle <<<" });
    const id = await store(kp, "private", {
      topic: "work",
      confirmation: "waiting",
    });

    const result = await promote(context(kp), { item: id, target: "product" });

    expect(result).toMatchObject({ output: { state: "waiting" } });
  });

  it("an item moved into a shared topic loses its provenance link", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    const id = await store(kp, "work", {
      "prov:wasDerivedFrom": "https://example.org/conversation/1",
    });

    await promote(context(kp), { item: id, target: "product" });

    expect(
      (await itemAt(kp, "product", id))["prov:wasDerivedFrom"],
    ).toBeUndefined();
  });

  it("an item moved into a topic without readers keeps its provenance link", async () => {
    const kp = await setUp();
    const id = await store(kp, "work", {
      "prov:wasDerivedFrom": "https://example.org/conversation/1",
    });

    await promote(context(kp), { item: id, target: "product" });

    expect((await itemAt(kp, "product", id))["prov:wasDerivedFrom"]).toBe(
      "https://example.org/conversation/1",
    );
  });

  it("an item already in the target stays as it is", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    const id = await store(kp, "product", {
      releasedAt: "2026-11-21T10:00:00Z",
    });

    const result = await promote(context(kp), { item: id, target: "product" });

    expect(result).toMatchObject({ output: { state: "released" } });
    expect(await whereIs(kp, id)).toEqual(["product"]);
    expect((await itemAt(kp, "product", id)).releasedAt).toBe(
      "2026-11-21T10:00:00Z",
    );
  });

  it("a target whose container is missing holds the item back and says so", async () => {
    const kp = await setUp({ folders: ["work", "private"] });
    const id = await store(kp, "work");

    const result = await promote(context(kp), { item: id, target: "product" });

    expect(result).toMatchObject({
      output: { state: "waiting", warnings: ["topic-folder-missing"] },
    });
    expect(await whereIs(kp, id)).toEqual(["private"]);
  });

  it("an item waiting in private moves into a topic without readers", async () => {
    const kp = await setUp();
    const id = await store(kp, "private", {
      topic: "work",
      confirmation: "waiting",
    });

    const result = await promote(context(kp), { item: id, target: "product" });

    expect(result).toMatchObject({ output: { state: "stored" } });
    expect(await whereIs(kp, id)).toEqual(["product"]);
    expect((await itemAt(kp, "product", id)).confirmation).toBeUndefined();
  });

  it("an item with a subject counts as about another person, also when it says otherwise", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    const id = await store(kp, "work", {
      subject: "https://pod.example/lea/profile/card#me",
      aboutOtherPerson: false,
    });

    const result = await promote(context(kp), { item: id, target: "product" });

    expect(result).toMatchObject({ output: { state: "waiting" } });
    expect(await whereIs(kp, id)).toEqual(["private"]);
  });

  // The owner is the person the agent's own document names (#203), not
  // a start value. An agent document in agents/ of the test Pod, as the
  // owner tool writes it (specification 1.3).
  async function agentOf(kp: string, person: string): Promise<string> {
    const url = `${kp}agents/${crypto.randomUUID()}`;
    const done = await write(
      session.fetch,
      url,
      `@prefix prov: <http://www.w3.org/ns/prov#> .\n<#id> prov:actedOnBehalfOf <${person}> .`,
      { contentType: "text/turtle" },
    );
    expect(done.status).toBe("written");
    return `${url}#id`;
  }

  it("an item about the owner is not held for its subject, the owner read from the agent's document (#203)", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    const id = await store(kp, "work", {
      subject: owner.webId,
      aboutOtherPerson: false,
    });
    const agent = await agentOf(kp, owner.webId);

    const result = await promote(context(kp, { agent }), {
      item: id,
      target: "product",
    });

    expect(result).toMatchObject({ output: { state: "stored" } });
    expect(await whereIs(kp, id)).toEqual(["product"]);
  });

  it("an item is held for its subject when the agent's document names another person (#203)", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    const id = await store(kp, "work", {
      subject: owner.webId,
      aboutOtherPerson: false,
    });
    const agent = await agentOf(
      kp,
      "https://pod.example/jonas/profile/card#me",
    );

    const result = await promote(context(kp, { agent }), {
      item: id,
      target: "product",
    });

    expect(result).toMatchObject({ output: { state: "waiting" } });
  });

  // An agent outside agents/ of this Pod is not asked whom it acts for:
  // a value such as a webid start value could name the agent of the
  // person the item is about.
  it("an agent outside agents/ of the Pod names no owner, so the subject holds the item (#203)", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    const id = await store(kp, "work", {
      subject: owner.webId,
      aboutOtherPerson: false,
    });

    // The owner's default agent of the test server acts for the owner,
    // but lies outside this test's app folder.
    const result = await promote(context(kp, { agent: agents.owner.webId }), {
      item: id,
      target: "product",
    });

    expect(result).toMatchObject({ output: { state: "waiting" } });
  });

  it("a held item keeps its provenance link until the owner decides", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    const id = await store(kp, "private", {
      confirmation: "waiting",
      "prov:wasDerivedFrom": "https://example.org/conversation/1",
    });

    await promote(context(kp), { item: id, target: "product" });

    expect((await itemAt(kp, "private", id))["prov:wasDerivedFrom"]).toBe(
      "https://example.org/conversation/1",
    );
  });

  it.each([
    [
      "no classification is agreed",
      { classifierMismatch: true },
      {},
      "classifier-mismatch",
    ],
    [
      "privacy.md cannot be used",
      {},
      { privacyMd: "no front matter" },
      "privacy-unusable",
    ],
  ] as [string, Partial<PromoteContext>, Pod, string][])(
    "the result says so when %s (with a mismatch also for an item already in its target)",
    async (_, values, pod, warning) => {
      const kp = await setUp(pod);
      const moving = await store(kp, "work");
      const staying = await store(kp, "product");

      const moved = await promote(context(kp, values), {
        item: moving,
        target: "product",
      });
      expect(moved).toMatchObject({ status: "ok" });
      if (moved.status === "ok")
        expect(moved.output.warnings).toContain(warning);

      if (warning === "classifier-mismatch") {
        const stayed = await promote(context(kp, values), {
          item: staying,
          target: "product",
        });
        if (stayed.status === "ok")
          expect(stayed.output.warnings).toContain(warning);
        else throw new Error(stayed.code);
      }
    },
  );

  it("keeps uncertainty: only remember sets it (ADR-0059)", async () => {
    const kp = await setUp();
    const id = await store(kp, "work", { uncertainty: ["close-call"] });

    await promote(context(kp), { item: id, target: "product" });

    expect((await itemAt(kp, "product", id)).uncertainty).toEqual([
      "close-call",
    ]);
  });

  it("keeps a key the specification does not name (ADR-0047)", async () => {
    const kp = await setUp();
    const id = await store(kp, "work", { note: "kept" });

    await promote(context(kp), { item: id, target: "product" });

    expect((await itemAt(kp, "product", id)).note).toBe("kept");
  });
});

describe("promote, what it refuses", () => {
  it("an identifier with no item is item-not-found", async () => {
    const kp = await setUp();
    expect(
      await promote(context(kp), {
        item: `urn:uuid:${crypto.randomUUID()}`,
        target: "product",
      }),
    ).toMatchObject({ status: "error", code: "item-not-found" });
  });

  it("refuses in the order invalid, declined, parked, without topic, and changes nothing", async () => {
    const kp = await setUp();
    const invalid = await store(kp, "work", {
      confirmation: "declined",
      releasedAt: "2026-11-21T10:00:00Z",
    });
    // A declined item has a topic (ADR-0045); one without would be
    // invalid.
    const declined = await store(kp, "private", {
      confirmation: "declined",
    });
    const parked = await store(kp, "private", {});
    const without = await store(kp, "private", {
      confirmation: "waiting",
      topic: undefined,
    });

    for (const [id, code] of [
      [invalid, "item-invalid"],
      [declined, "item-declined"],
      [parked, "item-parked"],
      [without, "item-without-topic"],
    ] as const) {
      const before = await whereIs(kp, id);
      expect(
        await promote(context(kp), { item: id, target: "product" }),
      ).toMatchObject({ status: "error", code });
      expect(await whereIs(kp, id)).toEqual(before);
    }
  });

  it.each([
    ["not on the list", "garden"],
    ["the old name of a pending rename", "family"],
  ])("a target %s is topic-unknown", async (_, target) => {
    const kp = await setUp();
    const id = await store(kp, "work");
    expect(await promote(context(kp), { item: id, target })).toMatchObject({
      status: "error",
      code: "topic-unknown",
    });
    expect(await whereIs(kp, id)).toEqual(["work"]);
  });

  it("a topic list that cannot be read is topic-unknown: no target can be checked", async () => {
    const kp = await setUp({ topics: "not turtle <<<" });
    const id = await store(kp, "work");
    expect(
      await promote(context(kp), { item: id, target: "product" }),
    ).toMatchObject({ status: "error", code: "topic-unknown" });
  });

  it("a confirmed rule is not moved: holding it back would take it out of effect", async () => {
    const kp = await setUp();
    const id = await store(kp, "work", {
      memoryType: "procedural",
      content: "Commits follow Conventional Commits.",
    });

    expect(
      await promote(context(kp), { item: id, target: "product" }),
    ).toMatchObject({ status: "error", code: "item-is-rule" });
    expect(await whereIs(kp, id)).toEqual(["work"]);
  });

  it.each([
    ["a rename that is pending", "family", "relatives"],
    ["a move that stopped", "work", "health"],
    ["a confirmation that stopped", "private", "work"],
  ])(
    "an item at two addresses, left by %s, is not touched",
    async (_, first, second) => {
      const kp = await setUp({ sharedTopics: shared("work") });
      const id = await store(kp, first, {
        topic: first === "private" ? "work" : first,
        ...(first === "private" ? { confirmation: "waiting" } : {}),
      });
      const uuid = id.slice("urn:uuid:".length);
      const copy = await read(
        session.fetch,
        `${kp}memory/${first}/${uuid}.jsonld`,
      );
      if (copy.status !== "ok") throw new Error(copy.status);
      const item = JSON.parse(copy.body) as Record<string, unknown>;
      delete item.confirmation;
      item.topic = second;
      await write(
        session.fetch,
        `${kp}memory/${second}/${uuid}.jsonld`,
        JSON.stringify(item),
        { contentType: "application/ld+json" },
      );

      expect(
        await promote(context(kp), { item: id, target: "product" }),
      ).toMatchObject({ status: "error", code: "write-incomplete" });
      expect(await whereIs(kp, id)).toEqual([first, second].sort());
    },
  );

  it("an item whose content holds a secret is secret-found, as in remember", async () => {
    const kp = await setUp();
    const id = await store(kp, "work", {
      content: `The staging ${"pass"}word: ${"hunter2-"}x9.`,
    });
    expect(
      await promote(context(kp), { item: id, target: "product" }),
    ).toMatchObject({ status: "error", code: "secret-found" });
    expect(await whereIs(kp, id)).toEqual(["work"]);
  });

  it.each([
    ["a tag", { tags: [`sk-${"a".repeat(24)}`] }],
    ["the tags together", { tags: ["sk-", "a".repeat(24)] }],
    ["a key the specification does not name", { note: `sk-${"b".repeat(24)}` }],
  ])("a secret in %s is secret-found too", async (_, values) => {
    const kp = await setUp();
    const id = await store(kp, "work", values);
    expect(
      await promote(context(kp), { item: id, target: "product" }),
    ).toMatchObject({ status: "error", code: "secret-found" });
    expect(await whereIs(kp, id)).toEqual(["work"]);
  });

  it.each([
    [{ item: "x", target: "product" }, "item"],
    [{ item: `urn:uuid:${crypto.randomUUID()}`, target: "Product" }, "target"],
    [{ item: `urn:uuid:${crypto.randomUUID()}`, target: "private" }, "target"],
    [{ item: `urn:uuid:${crypto.randomUUID()}` }, "target"],
  ] as [Record<string, unknown>, string][])(
    "input outside its schema is invalid-input, naming the parameter",
    async (input, parameter) => {
      const kp = await setUp();
      const result = await promote(context(kp), input);
      expect(result).toMatchObject({ status: "error", code: "invalid-input" });
      if (result.status === "error")
        expect(result.message.startsWith(parameter)).toBe(true);
    },
  );

  it("a parameter the schema does not name is invalid-input", async () => {
    const kp = await setUp();
    const result = await promote(context(kp), {
      item: `urn:uuid:${crypto.randomUUID()}`,
      target: "product",
      readers: ["everyone"],
    });
    expect(result).toEqual({
      status: "error",
      code: "invalid-input",
      message: "unknown parameter; the parameters are item, target",
    });
  });

  it("an own Pod that does not answer is own-pod-unreachable", async () => {
    const result = await promote(
      {
        fetch: () =>
          Promise.reject(new TypeError("fetch failed", { cause: 1 })),
        appFolder: `${base}owner/promote-test-${crypto.randomUUID()}/`,
        checker: () => Promise.reject(new Error("not expected")),
        classifierMismatch: false,
      },
      { item: `urn:uuid:${crypto.randomUUID()}`, target: "product" },
    );
    expect(result).toMatchObject({
      status: "error",
      code: "own-pod-unreachable",
    });
  });
});

describe("promote, a move that stops half way", () => {
  // A fetch that changes one kind of request and passes the rest on as
  // the owner: `hook` may act before the request, `answer` replaces it.
  const intercept =
    (
      match: (url: string, method: string) => boolean,
      handle: {
        before?: () => Promise<void>;
        answer?: () => Response;
      },
    ): typeof fetch =>
    async (input, init) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      const method = init?.method ?? "GET";
      if (match(url, method)) {
        await handle.before?.();
        if (handle.answer) return handle.answer();
      }
      return session.fetch(input, init);
    };

  const fileOf = (id: string) => `${id.slice("urn:uuid:".length)}.jsonld`;

  it("a copy that cannot be read back leaves the old one and says so", async () => {
    const kp = await setUp();
    const id = await store(kp, "work");
    // Only the read after the write fails; the search before it does not.
    let written = false;
    const fetchFn: typeof fetch = async (input, init) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      const method = init?.method ?? "GET";
      if (url.endsWith(`product/${fileOf(id)}`)) {
        if (method === "PUT") written = true;
        else if (method === "GET" && written)
          return new Response("", { status: 500 });
      }
      return session.fetch(input, init);
    };
    const result = await promote(context(kp, { fetch: fetchFn }), {
      item: id,
      target: "product",
    });
    expect(result).toMatchObject({ status: "error", code: "write-incomplete" });
    expect(await whereIs(kp, id)).toEqual(["product", "work"]);
  });

  it.each([
    ["is refused", () => new Response("", { status: 403 })],
    ["finds the old copy gone", () => new Response("", { status: 404 })],
  ])(
    "a delete that %s leaves the new copy and says so, never stored",
    async (_, answer) => {
      const kp = await setUp();
      const id = await store(kp, "work");
      const result = await promote(
        context(kp, {
          fetch: intercept(
            (url, method) =>
              url.endsWith(`work/${fileOf(id)}`) && method === "DELETE",
            { answer },
          ),
        }),
        { item: id, target: "product" },
      );
      expect(result).toMatchObject({
        status: "error",
        code: "write-incomplete",
      });
      expect(await whereIs(kp, id)).toEqual(["product", "work"]);
    },
  );

  it("a copy that appears at the target meanwhile is not overwritten", async () => {
    const kp = await setUp();
    const id = await store(kp, "work");
    const other = JSON.stringify({ written: "by someone else" });
    const result = await promote(
      context(kp, {
        fetch: intercept(
          (url, method) =>
            url.endsWith(`product/${fileOf(id)}`) && method === "PUT",
          {
            before: async () => {
              await write(
                session.fetch,
                `${kp}memory/product/${fileOf(id)}`,
                other,
                {
                  contentType: "application/ld+json",
                },
              );
            },
          },
        ),
      }),
      { item: id, target: "product" },
    );
    expect(result).toMatchObject({ status: "error", code: "write-incomplete" });
    const kept = await read(session.fetch, `${kp}memory/product/${fileOf(id)}`);
    expect(kept.status === "ok" && kept.body).toBe(other);
    expect(await whereIs(kp, id)).toEqual(["product", "work"]);
  });

  it("an old copy that changed meanwhile is not deleted", async () => {
    const kp = await setUp();
    const id = await store(kp, "work");
    const result = await promote(
      context(kp, {
        fetch: intercept(
          (url, method) =>
            url.endsWith(`work/${fileOf(id)}`) && method === "DELETE",
          {
            before: async () => {
              const now = await itemAt(kp, "work", id);
              now.invalidatedAt = "2026-11-29T10:00:00Z";
              await write(
                session.fetch,
                `${kp}memory/work/${fileOf(id)}`,
                JSON.stringify(now),
                {
                  contentType: "application/ld+json",
                },
              );
            },
          },
        ),
      }),
      { item: id, target: "product" },
    );
    expect(result).toMatchObject({ status: "error", code: "write-incomplete" });
    expect((await itemAt(kp, "work", id)).invalidatedAt).toBe(
      "2026-11-29T10:00:00Z",
    );
  });

  it("an item in private that changed meanwhile is not rewritten", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    const id = await store(kp, "private", { confirmation: "waiting" });
    const result = await promote(
      context(kp, {
        fetch: intercept(
          (url, method) =>
            url.endsWith(`private/${fileOf(id)}`) && method === "PUT",
          {
            before: async () => {
              const now = await itemAt(kp, "private", id);
              now.confirmation = "declined";
              await write(
                session.fetch,
                `${kp}memory/private/${fileOf(id)}`,
                JSON.stringify(now),
                {
                  contentType: "application/ld+json",
                },
              );
            },
          },
        ),
      }),
      { item: id, target: "product" },
    );
    expect(result).toMatchObject({ status: "error", code: "write-incomplete" });
    expect((await itemAt(kp, "private", id)).confirmation).toBe("declined");
  });

  it("a topic list the server refuses is own-pod-unreachable", async () => {
    const kp = await setUp();
    const id = await store(kp, "work");
    const result = await promote(
      context(kp, {
        fetch: intercept((url) => url.endsWith("settings/topics.ttl"), {
          answer: () => new Response("", { status: 503 }),
        }),
      }),
      { item: id, target: "product" },
    );
    expect(result).toMatchObject({
      status: "error",
      code: "own-pod-unreachable",
    });
    expect(await whereIs(kp, id)).toEqual(["work"]);
  });

  it("an item under the old name of a pending rename is the rename's to move", async () => {
    const kp = await setUp();
    const id = await store(kp, "family");
    expect(
      await promote(context(kp), { item: id, target: "product" }),
    ).toMatchObject({ status: "error", code: "write-incomplete" });
    expect(await whereIs(kp, id)).toEqual(["family"]);
  });

  it("a secret on the line after its key, in a key the specification does not name, is found", async () => {
    const kp = await setUp();
    const id = await store(kp, "work", {
      note: `db:\n  ${"pass"}word:\n    ${"hunter2-"}x9`,
    });
    expect(
      await promote(context(kp), { item: id, target: "product" }),
    ).toMatchObject({ status: "error", code: "secret-found" });
  });

  it("a secret in an IRI is found", async () => {
    const kp = await setUp();
    const id = await store(kp, "work", {
      subject: `https://x.example/?t=sk-${"c".repeat(24)}`,
    });
    expect(
      await promote(context(kp), { item: id, target: "product" }),
    ).toMatchObject({ status: "error", code: "secret-found" });
  });

  // `4899-8896-5419589` in it passes as a card number, as in about one
  // random UUID of 1600 (#274).
  const cardLike = "36082ff4-e94f-4899-8896-5419589e0be8";

  it("an identifier that reads like a card number is no secret", async () => {
    expect(findSecret(`urn:uuid:${cardLike}`)).toBe("card number");
    const kp = await setUp();
    const id = await store(kp, "work", {}, cardLike);
    expect(
      await promote(context(kp), { item: id, target: "product" }),
    ).toMatchObject({ status: "ok", output: { state: "stored" } });
    expect(await whereIs(kp, id)).toEqual(["product"]);
  });

  it.each(["supersedes", "prov:wasDerivedFrom"])(
    "nor is the identifier of another item in %s",
    async (key) => {
      const kp = await setUp();
      const id = await store(kp, "work", { [key]: `urn:uuid:${cardLike}` });
      expect(
        await promote(context(kp), { item: id, target: "product" }),
      ).toMatchObject({ status: "ok", output: { state: "stored" } });
    },
  );

  it("number tags that joined would pass as a card number are no secret, as in remember", async () => {
    const tags = ["3200", "1500", "2400", "3100"];
    expect(findSecret(tags.join(""))).toBe("card number");
    expect(findSecret(tags.join(" "))).toBe("card number");
    const kp = await setUp();
    const id = await store(kp, "work", { tags });
    expect(
      await promote(context(kp), { item: id, target: "product" }),
    ).toMatchObject({ status: "ok", output: { state: "stored" } });
    expect(await whereIs(kp, id)).toEqual(["product"]);
  });

  it("a card number in one tag is found", async () => {
    const kp = await setUp();
    const id = await store(kp, "work", {
      tags: [["3200", "1500", "2400", "3100"].join("-")],
    });
    expect(
      await promote(context(kp), { item: id, target: "product" }),
    ).toMatchObject({ status: "error", code: "secret-found" });
  });

  it("nor is the WebID of a role agent of this Pod in prov:wasAttributedTo (#300)", async () => {
    const kp = await setUp();
    const webId = `${kp}agents/${cardLike}#id`;
    expect(findSecret(webId)).toBe("card number");
    const id = await store(kp, "work", { "prov:wasAttributedTo": webId });
    expect(
      await promote(context(kp), { item: id, target: "product" }),
    ).toMatchObject({ status: "ok", output: { state: "stored" } });
    expect(await whereIs(kp, id)).toEqual(["product"]);
  });

  it.each([
    [
      "in another Pod",
      () => ({
        "prov:wasAttributedTo": `https://pod.example/lea/knowledge-pods/agents/${cardLike}#id`,
      }),
    ],
    [
      "with more behind it",
      (kp: string) => ({
        "prov:wasAttributedTo": `${kp}agents/${cardLike}#id-2`,
      }),
    ],
    [
      "in another key",
      (kp: string) => ({ subject: `${kp}agents/${cardLike}#id` }),
    ],
  ])("but the address of a role agent %s is checked (#300)", async (_, of) => {
    const kp = await setUp();
    const id = await store(kp, "work", of(kp));
    expect(
      await promote(context(kp), { item: id, target: "product" }),
    ).toMatchObject({ status: "error", code: "secret-found" });
  });

  it.each([
    ["the content", { content: "The parcel has the PIN 123456789012." }],
    ["a key name", { "risk-assessment-for-the-quarterly-report-x": "high" }],
    ["a value", { note: `ghp_${"f".repeat(50)}` }],
    ["a short value under pin", { pin: "yes" }],
  ])("a look-alike in %s is no secret (#300)", async (_, values) => {
    const kp = await setUp();
    const id = await store(kp, "work", values);
    expect(
      await promote(context(kp), { item: id, target: "product" }),
    ).toMatchObject({ status: "ok", output: { state: "stored" } });
  });

  it("a long key over a long list is checked without its length counting per entry (#300)", async () => {
    const kp = await setUp();
    const id = await store(kp, "work", {
      ["k".repeat(100_000)]: Array.from({ length: 100_000 }, () => 1),
    });
    expect(
      await promote(context(kp), { item: id, target: "product" }),
    ).toMatchObject({ status: "ok", output: { state: "stored" } });
  });

  it("a number with a fraction is no secret, as confidence may be one (#300)", async () => {
    const confidence = 0.320015002400316;
    expect(findSecret(String(confidence))).toBe("card number");
    const kp = await setUp();
    const id = await store(kp, "work", { confidence });
    expect(
      await promote(context(kp), { item: id, target: "product" }),
    ).toMatchObject({ status: "ok", output: { state: "stored" } });
  });

  it.each([
    [
      "a card number stored as a number",
      { note: Number(["3200", "1500", "2400", "3100"].join("")) },
    ],
    ["a token used as a key name", { [`sk-${"e".repeat(24)}`]: true }],
    [
      "a token used as a key name further down",
      { note: [{ [`sk-${"e".repeat(24)}`]: "" }] },
    ],
    [
      "a password under a key that says so",
      { note: { [`${"pass"}word`]: `${"hunter2-"}x9` } },
    ],
    [
      "a password in a list under a key that says so",
      { [`${"pass"}word`]: [`${"hunter2-"}x9`] },
    ],
    [
      "a password further down under a key that says so",
      { note: { [`${"pass"}word`]: { "@value": `${"hunter2-"}x9` } } },
    ],
    [
      "a password after a line break under a key that says so",
      { [`${"pass"}word`]: `\n${"hunter2-"}x9` },
    ],
    ["a PIN stored as a number", { [`${"p"}in`]: 4711 }],
  ])("%s is found (#300)", async (_, values) => {
    const kp = await setUp();
    const id = await store(kp, "work", values);
    expect(
      await promote(context(kp), { item: id, target: "product" }),
    ).toMatchObject({ status: "error", code: "secret-found" });
    expect(await whereIs(kp, id)).toEqual(["work"]);
  });

  it("a secret behind an identifier in the same string is found", async () => {
    const kp = await setUp();
    const id = await store(kp, "work", {
      note: `urn:uuid:${crypto.randomUUID()}\nsk-${"d".repeat(24)}`,
    });
    expect(
      await promote(context(kp), { item: id, target: "product" }),
    ).toMatchObject({ status: "error", code: "secret-found" });
  });
});

describe("promote, the confirmation question (task 3.4)", () => {
  type Answer = import("./question.js").Answer;
  type Question = import("./question.js").Question;
  const asking = (answer: Answer, asked: Question[] = []) => ({
    asking: {
      ask: (question: Question) => {
        asked.push(question);
        return Promise.resolve(answer);
      },
    },
  });

  it("asks about one item moved into a topic with readers and releases it", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    const id = await store(kp, "work", {
      sensitivity: "high",
      "prov:wasDerivedFrom": "https://pod.example/julia/chats/1",
    });
    const asked: Question[] = [];
    const result = await promote(
      context(
        kp,
        asking({ action: "accept", content: { item1: "release" } }, asked),
      ),
      { item: id, target: "product" },
    );

    expect(asked).toHaveLength(1);
    expect(asked[0]?.message).toContain(
      "item1: product: shared, readers not known",
    );
    expect(result).toEqual({
      status: "ok",
      output: {
        identifier: id,
        topic: "product",
        state: "released",
        asked: true,
        outcome: "moved",
        existing: null,
        warnings: [],
        answer: "released",
      },
    });
    expect(await whereIs(kp, id)).toEqual(["product"]);
    const moved = await read(
      session.fetch,
      `${kp}memory/product/${id.slice(9)}.jsonld`,
    );
    const item =
      moved.status === "ok"
        ? (JSON.parse(moved.body) as Record<string, unknown>)
        : {};
    expect(typeof item.releasedAt).toBe("string");
    expect(item).not.toHaveProperty("confirmation");
    expect(item).not.toHaveProperty("prov:wasDerivedFrom");
  });

  it("names the readers of the target topic in the question, and nowhere else", async () => {
    const kp = await setUp({
      sharedTopics: `@prefix kp: <https://knowledge-pods.example/vocab#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
<> kp:sharedTopic "product" .
<#product> kp:readingGroupName "Team" ; kp:individualReaders "1"^^xsd:integer .
`,
    });
    const id = await store(kp, "work", { sensitivity: "high" });
    const asked: Question[] = [];
    const result = await promote(
      context(
        kp,
        asking({ action: "accept", content: { item1: "release" } }, asked),
      ),
      { item: id, target: "product" },
    );

    expect(asked[0]?.message).toContain('item1: product: "Team" and 1 person');
    expect(JSON.stringify(result)).not.toContain("Team");
    expect(JSON.stringify(result)).not.toMatch(/1 person/);
    const moved = await read(
      session.fetch,
      `${kp}memory/product/${id.slice(9)}.jsonld`,
    );
    expect(moved.status === "ok" ? moved.body : "").not.toContain("Team");
  });

  it("names a rule moved into a topic with readers as a rule in the question (#308)", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    const id = await store(kp, "private", {
      memoryType: "procedural",
      confirmation: "waiting",
    });
    const asked: Question[] = [];
    await promote(context(kp, asking({ action: "decline" }, asked)), {
      item: id,
      target: "product",
    });

    const line =
      "product: shared, readers not known; becomes a rule for your agents";
    expect(asked[0]?.message).toContain(`item1: ${line}`);
    const item = asked[0]?.requestedSchema.properties.item1;
    expect(item?.enum).toEqual(["release", "keep private"]);
    expect(item?.description?.split("\n")[0]).toBe(line);
  });

  it("asks about a rule moved into a topic without readers and adopts it", async () => {
    const kp = await setUp();
    const id = await store(kp, "private", {
      memoryType: "procedural",
      confirmation: "waiting",
    });
    const result = await promote(
      context(
        kp,
        asking({ action: "accept", content: { item1: "adopt as rule" } }),
      ),
      { item: id, target: "product" },
    );

    expect(result).toMatchObject({
      status: "ok",
      output: { state: "stored", asked: true, answer: "adopted" },
    });
    expect(await whereIs(kp, id)).toEqual(["product"]);
  });

  it("keeps the item waiting after a decline, never declined", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    const id = await store(kp, "work", { sensitivity: "high" });
    const result = await promote(context(kp, asking({ action: "decline" })), {
      item: id,
      target: "product",
    });

    expect(result).toMatchObject({
      status: "ok",
      output: { state: "waiting", asked: true, answer: null },
    });
    expect(await whereIs(kp, id)).toEqual(["private"]);
  });

  it("reports no replacement when the owner edits the item meanwhile", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    await store(kp, "product", older);
    const id = await store(kp, "work", { sensitivity: "high" });
    const { checker } = deciding({ decision: "replace", item: 1 });
    const result = await promote(
      context(kp, {
        checker,
        asking: {
          ask: async () => {
            // As `kp item edit` in private: the old one is withdrawn.
            const done = await write(
              session.fetch,
              `${kp}memory/private/${id.slice(9)}.jsonld`,
              JSON.stringify({
                ...(await itemAt(kp, "private", id)),
                invalidatedAt: "2026-12-02T10:00:00Z",
              }),
              { contentType: "application/ld+json" },
            );
            expect(done.status).toBe("written");
            return { action: "accept", content: { item1: "release" } };
          },
        },
      }),
      { item: id, target: "product" },
    );

    expect(result).toMatchObject({
      output: { answer: "gone", outcome: "moved", existing: null },
    });
  });

  it("reports no replacement when the owner moves the item elsewhere meanwhile", async () => {
    const kp = await setUp({ sharedTopics: shared("product") });
    await store(kp, "product", older);
    const id = await store(kp, "work", { sensitivity: "high" });
    const { checker } = deciding({ decision: "replace", item: 1 });
    const result = await promote(
      context(kp, {
        checker,
        asking: {
          ask: async () => {
            // As `kp item move` into a topic without readers.
            const url = `${kp}memory/private/${id.slice(9)}.jsonld`;
            const held = await itemAt(kp, "private", id);
            delete held.confirmation;
            delete held.supersedes;
            const done = await write(
              session.fetch,
              `${kp}memory/health/${id.slice(9)}.jsonld`,
              JSON.stringify({ ...held, topic: "health" }),
              { contentType: "application/ld+json" },
            );
            expect(done.status).toBe("written");
            const gone = await session.fetch(url, { method: "DELETE" });
            await gone.body?.cancel();
            expect(gone.ok).toBe(true);
            return { action: "accept", content: { item1: "release" } };
          },
        },
      }),
      { item: id, target: "product" },
    );

    expect(result).toMatchObject({
      output: {
        topic: "health",
        answer: "filed-meanwhile",
        outcome: "moved",
        existing: null,
      },
    });
  });

  it("asks nothing when the target has no container", async () => {
    const kp = await setUp({
      sharedTopics: shared("product"),
      folders: ["work", "private"],
    });
    const id = await store(kp, "work");
    const asked: Question[] = [];
    const result = await promote(
      context(kp, asking({ action: "decline" }, asked)),
      {
        item: id,
        target: "product",
      },
    );

    expect(asked).toEqual([]);
    expect(result).toMatchObject({
      status: "ok",
      output: {
        state: "waiting",
        asked: false,
        warnings: ["topic-folder-missing"],
      },
    });
  });
});
