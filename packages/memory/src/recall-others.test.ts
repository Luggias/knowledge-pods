// `recall` across Pods (task 4.4; specification 1.4, "recall"; ADR-0004,
// ADR-0012, ADR-0017): the items of others apart from the own ones,
// with their owner, author and `onwardSharing`. The caller is the
// reader; the owner's Pod shares a topic with it through the topic's
// ACL and a grant directory, written here by hand as the owner tool
// writes them (specification 1.2).
import { grantDirectoryUrl, itemContext } from "@knowledge-pods/core";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { signedIn } from "../../../test/signed-in.js";
import {
  defaultRecallSettings,
  recall,
  type RecallContext,
  type RecallInput,
  type RecallOutput,
} from "./recall.js";

const base = inject("solidServerUrl");
const accounts = inject("solidAccounts");
type Session = Awaited<ReturnType<typeof signedIn>>;
let owner: Session;
let reader: Session;

beforeAll(async () => {
  owner = await signedIn(accounts.owner);
  reader = await signedIn(accounts.reader);
});
afterAll(async () => {
  await owner.close();
  await reader.close();
});

const turtle = "text/turtle";
const ownerId = accounts.owner.webId;
const readerId = accounts.reader.webId;

async function put(
  session: Session,
  url: string,
  body: string,
  type = "application/ld+json",
) {
  const response = await session.fetch(url, {
    method: "PUT",
    headers: { "content-type": type },
    body,
  });
  await response.body?.cancel();
  expect(response.status, url).toBeLessThan(300);
}

// Writes an item into a container of `memory` and returns its identifier.
async function store(
  session: Session,
  memory: string,
  container: string,
  values: Record<string, unknown> = {},
): Promise<string> {
  const uuid = crypto.randomUUID();
  const item: Record<string, unknown> = {
    "@context": itemContext,
    "@id": "",
    "@type": "MemoryItem",
    identifier: `urn:uuid:${uuid}`,
    memoryType: "semantic",
    topic: container === "private" ? "work" : container,
    content: "A fact.",
    tags: [],
    sensitivity: "low",
    confidence: 1,
    onwardSharing: "allowed",
    aboutOtherPerson: false,
    "prov:wasAttributedTo": `${base}owner/knowledge-pods/agents/default#id`,
    "prov:generatedAtTime": "2026-11-20T09:30:00Z",
    ...values,
  };
  for (const key of Object.keys(item))
    if (item[key] === undefined) delete item[key];
  await put(
    session,
    `${memory}${container}/${uuid}.jsonld`,
    JSON.stringify(item),
  );
  return `urn:uuid:${uuid}`;
}

// The ACL of a topic container: the owner, and the readers given.
const topicAcl = (container: string, readers: string[]) => `
@prefix acl: <http://www.w3.org/ns/auth/acl#> .
<#owner> a acl:Authorization ; acl:agent <${ownerId}> ;
  acl:accessTo <${container}> ; acl:default <${container}> ;
  acl:mode acl:Read, acl:Write, acl:Control .
${
  readers.length === 0
    ? ""
    : `<#individual> a acl:Authorization ; ${readers
        .map((r) => `acl:agent <${r}> ;`)
        .join(" ")}
  acl:accessTo <${container}> ; acl:default <${container}> ; acl:mode acl:Read .`
}`;

// A Pod of the owner of its own per test, and what it shares.
async function ownerPod(): Promise<{
  pod: string;
  kp: string;
  memory: string;
  share: (topics: string[], listed?: string[]) => Promise<void>;
  revoke: (topic: string) => Promise<void>;
}> {
  const pod = `${base}owner/others-${crypto.randomUUID()}/`;
  const kp = `${pod}knowledge-pods/`;
  const memory = `${kp}memory/`;
  const directory = await grantDirectoryUrl(kp, readerId);
  return {
    pod,
    kp,
    memory,
    // Grants the reader the topics, and lists `listed` (the same ones
    // unless given) in the reader's grant directory.
    async share(topics, listed = topics) {
      for (const topic of topics)
        await put(
          owner,
          `${memory}${topic}/.acl`,
          topicAcl(`${memory}${topic}/`, [readerId]),
          turtle,
        );
      await put(
        owner,
        directory,
        `@prefix kp: <https://knowledge-pods.example/vocab#> .
<> kp:grantedContainer ${listed.map((t) => `<${memory}${t}/>`).join(", ")} .`,
        turtle,
      );
      await put(
        owner,
        `${directory}.acl`,
        `@prefix acl: <http://www.w3.org/ns/auth/acl#> .
<#owner> a acl:Authorization ; acl:agent <${ownerId}> ;
  acl:accessTo <${directory}> ; acl:mode acl:Read, acl:Write, acl:Control .
<#reader> a acl:Authorization ; acl:agent <${readerId}> ;
  acl:accessTo <${directory}> ; acl:mode acl:Read .`,
        turtle,
      );
    },
    // Takes the topic away in its ACL; the directory stays as it was.
    async revoke(topic) {
      await put(
        owner,
        `${memory}${topic}/.acl`,
        topicAcl(`${memory}${topic}/`, []),
        turtle,
      );
    },
  };
}

// The reader's own memory, of its own per test.
const ownMemory = () =>
  `${base}reader/knowledge-pods/recall-${crypto.randomUUID()}/memory/`;

async function ok(
  memory: string,
  others: RecallContext["others"],
  input: RecallInput = { query: "fact" },
  values: Partial<RecallContext> = {},
): Promise<RecallOutput> {
  const result = await recall(input, {
    fetch: reader.fetch,
    memory,
    settings: defaultRecallSettings,
    agent: readerId,
    others,
    ...values,
  });
  if (result.status !== "ok") throw new Error(result.code);
  return result.output;
}

test("a shared topic comes back under others, with owner, author and onwardSharing; a topic not shared does not", async () => {
  const theirs = await ownerPod();
  const shared = await store(owner, theirs.memory, "project-x", {
    content: "The release is on Friday.",
    onwardSharing: "ask",
  });
  await store(owner, theirs.memory, "health", { content: "Not shared." });
  await store(owner, theirs.memory, "private", { content: "Waits." });
  await theirs.share(["project-x"]);
  const memory = ownMemory();
  const mine = await store(reader, memory, "work", { content: "Mine." });

  const output = await ok(memory, [{ owner: ownerId, pod: theirs.pod }]);

  expect(output.own.facts.map((item) => item.identifier)).toEqual([mine]);
  expect(output.others).toEqual([
    {
      owner: ownerId,
      pod: theirs.pod,
      items: [
        {
          identifier: shared,
          content: "The release is on Friday.",
          topic: "project-x",
          memoryType: "semantic",
          author: `${base}owner/knowledge-pods/agents/default#id`,
          date: "2026-11-20T09:30:00Z",
          onwardSharing: "ask",
        },
      ],
    },
  ]);
  expect(output.unreachable).toEqual([]);
});

test("a revoked topic is no longer returned on the next call, and is no failure", async () => {
  const theirs = await ownerPod();
  await store(owner, theirs.memory, "project-x");
  await theirs.share(["project-x"]);
  const memory = ownMemory();
  const others = [{ owner: ownerId, pod: theirs.pod }];
  expect((await ok(memory, others)).others).toHaveLength(1);

  await theirs.revoke("project-x");

  const after = await ok(memory, others);
  expect(after.others).toEqual([]);
  expect(after.unreachable).toEqual([]);
});

test("a Pod that shares nothing with the session is not listed, in others or as unreachable", async () => {
  const theirs = await ownerPod();
  await store(owner, theirs.memory, "project-x");
  const output = await ok(ownMemory(), [{ owner: ownerId, pod: theirs.pod }]);
  expect(output.others).toEqual([]);
  expect(output.unreachable).toEqual([]);
});

test("a rule of someone else is among their items, never among the own rules", async () => {
  const theirs = await ownerPod();
  const rule = await store(owner, theirs.memory, "project-x", {
    memoryType: "procedural",
    content: "Commits follow Conventional Commits.",
  });
  await theirs.share(["project-x"]);

  const output = await ok(ownMemory(), [{ owner: ownerId, pod: theirs.pod }]);

  expect(output.own.rules).toEqual([]);
  expect(output.own.proposedRules).toEqual([]);
  expect(output.others[0]?.items).toMatchObject([
    { identifier: rule, memoryType: "procedural" },
  ]);
});

test("a Pod that does not answer is listed as unreachable; the own items still come", async () => {
  const memory = ownMemory();
  const mine = await store(reader, memory, "work");
  const dead = "http://127.0.0.1:1/";

  const output = await ok(memory, [{ owner: ownerId, pod: dead }]);

  expect(output.own.facts.map((item) => item.identifier)).toEqual([mine]);
  expect(output.others).toEqual([]);
  expect(output.unreachable).toEqual([
    { owner: ownerId, pod: dead, status: "no answer" },
  ]);
});

test("a Pod that answers too late is unreachable", async () => {
  const theirs = await ownerPod();
  await store(owner, theirs.memory, "project-x");
  await theirs.share(["project-x"]);
  // Every request to the other Pod hangs until it is given up.
  const address = (input: Parameters<typeof fetch>[0]) =>
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  const slow: typeof fetch = (input, init) =>
    address(input).startsWith(theirs.pod)
      ? new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(init.signal?.reason as Error),
          );
        })
      : reader.fetch(input, init);

  const output = await ok(
    ownMemory(),
    [{ owner: ownerId, pod: theirs.pod }],
    { query: "fact" },
    { fetch: slow, othersTimeoutMs: 50 },
  );

  expect(output.others).toEqual([]);
  expect(output.unreachable).toEqual([
    { owner: ownerId, pod: theirs.pod, status: "no answer" },
  ]);
});

test("an entry that names the own Pod is skipped: others never holds an own item", async () => {
  const pod = `${base}reader/knowledge-pods/recall-${crypto.randomUUID()}/`;
  const memory = `${pod}knowledge-pods/memory/`;
  await store(reader, memory, "work");

  const output = await ok(memory, [{ owner: readerId, pod }]);

  expect(output.own.facts).toHaveLength(1);
  expect(output.others).toEqual([]);
  expect(output.unreachable).toEqual([]);
});

test("topics narrows the items of others by the name of their container", async () => {
  const theirs = await ownerPod();
  const wanted = await store(owner, theirs.memory, "project-x");
  await store(owner, theirs.memory, "food");
  await theirs.share(["project-x", "food"]);

  const output = await ok(ownMemory(), [{ owner: ownerId, pod: theirs.pod }], {
    query: "fact",
    topics: ["project-x"],
  });

  expect(output.others[0]?.items.map((item) => item.identifier)).toEqual([
    wanted,
  ]);
});

test("valid items only, per Pod: a replaced or withdrawn item of theirs is not returned", async () => {
  const theirs = await ownerPod();
  const old = await store(owner, theirs.memory, "project-x", {
    content: "The release is on Thursday.",
  });
  const current = await store(owner, theirs.memory, "project-x", {
    content: "The release is on Friday.",
    supersedes: old,
  });
  await store(owner, theirs.memory, "project-x", {
    content: "Withdrawn.",
    invalidatedAt: "2026-11-21T09:30:00Z",
  });
  await theirs.share(["project-x"]);

  const output = await ok(ownMemory(), [{ owner: ownerId, pod: theirs.pod }]);

  expect(output.others[0]?.items.map((item) => item.identifier)).toEqual([
    current,
  ]);
});

test("an item of someone else never replaces an own item", async () => {
  const memory = ownMemory();
  const mine = await store(reader, memory, "work", { content: "Mine." });
  const theirs = await ownerPod();
  const link = await store(owner, theirs.memory, "project-x", {
    content: "Names the reader's item.",
    supersedes: mine,
  });
  await theirs.share(["project-x"]);

  const output = await ok(memory, [{ owner: ownerId, pod: theirs.pod }]);

  expect(output.own.facts.map((item) => item.identifier)).toEqual([mine]);
  expect(output.others[0]?.items.map((item) => item.identifier)).toEqual([
    link,
  ]);
});

test("a held-back or broken item in a shared container is left out without a warning", async () => {
  const theirs = await ownerPod();
  const good = await store(owner, theirs.memory, "project-x");
  await store(owner, theirs.memory, "project-x", { confirmation: "waiting" });
  await put(owner, `${theirs.memory}project-x/broken.jsonld`, "{}");
  await theirs.share(["project-x"]);

  const output = await ok(ownMemory(), [{ owner: ownerId, pod: theirs.pod }]);

  expect(output.others[0]?.items.map((item) => item.identifier)).toEqual([
    good,
  ]);
  expect(output.warnings).toEqual([]);
});

test("a directory that lists a container the session may not read gives no item and no failure", async () => {
  const theirs = await ownerPod();
  const shared = await store(owner, theirs.memory, "project-x");
  await store(owner, theirs.memory, "health");
  // `health` is listed by mistake: its ACL does not grant the reader.
  await theirs.share(["project-x"], ["project-x", "health"]);

  const output = await ok(ownMemory(), [{ owner: ownerId, pod: theirs.pod }]);

  expect(output.others[0]?.items.map((item) => item.identifier)).toEqual([
    shared,
  ]);
  expect(output.unreachable).toEqual([]);
});

test("own items and items of others are counted, searched and limited together", async () => {
  const memory = ownMemory();
  const theirs = await ownerPod();
  for (let i = 0; i < 3; i++)
    await store(reader, memory, "work", { content: `Own note ${i}.` });
  const match = await store(owner, theirs.memory, "project-x", {
    content: "The pipeline deploys on Fridays.",
  });
  await store(owner, theirs.memory, "project-x", { content: "Other note." });
  await theirs.share(["project-x"]);

  const output = await ok(
    memory,
    [{ owner: ownerId, pod: theirs.pod }],
    { query: "pipeline", limit: 1 },
    { settings: { ...defaultRecallSettings, returnAllUpTo: 4 } },
  );

  expect(output.own.facts).toEqual([]);
  expect(output.others[0]?.items.map((item) => item.identifier)).toEqual([
    match,
  ]);
});

test("the budget of characters holds across Pods; what does not fit is omitted", async () => {
  const memory = ownMemory();
  const theirs = await ownerPod();
  await store(reader, memory, "work", {
    content: "a".repeat(1000),
    "prov:generatedAtTime": "2026-11-22T09:30:00Z",
  });
  await store(owner, theirs.memory, "project-x", {
    content: "b".repeat(500),
    "prov:generatedAtTime": "2026-11-21T09:30:00Z",
  });
  await theirs.share(["project-x"]);

  const output = await ok(
    memory,
    [{ owner: ownerId, pod: theirs.pod }],
    { query: "x" },
    { settings: { ...defaultRecallSettings, maxResultChars: 1000 } },
  );

  expect(output.own.facts).toHaveLength(1);
  expect(output.others).toEqual([]);
  expect(output.omitted).toBe(1);
});
