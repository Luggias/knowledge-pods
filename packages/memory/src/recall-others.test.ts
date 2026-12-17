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
let member: Session;

beforeAll(async () => {
  owner = await signedIn(accounts.owner);
  reader = await signedIn(accounts.reader);
  member = await signedIn(accounts.member);
});
afterAll(async () => {
  await owner.close();
  await reader.close();
  await member.close();
});

const turtle = "text/turtle";
const ownerId = accounts.owner.webId;
const readerId = accounts.reader.webId;
const memberId = accounts.member.webId;
// A third person for a third Pod: the source list takes one entry per
// WebID (specification 1.2, #204), and recall never reads this profile.
const thirdId = `${base}third/profile/card#me`;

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
const topicAcl = (container: string, sharer: string, readers: string[]) => `
@prefix acl: <http://www.w3.org/ns/auth/acl#> .
<#owner> a acl:Authorization ; acl:agent <${sharer}> ;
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

// A Pod of its own per test, of the owner unless another account is
// given, and what it shares with the reader.
async function ownerPod(
  session: Session = owner,
  sharer: string = ownerId,
  name = "owner",
): Promise<{
  pod: string;
  kp: string;
  memory: string;
  share: (topics: string[], listed?: string[]) => Promise<void>;
  revoke: (topic: string) => Promise<void>;
}> {
  const pod = `${base}${name}/others-${crypto.randomUUID()}/`;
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
          session,
          `${memory}${topic}/.acl`,
          topicAcl(`${memory}${topic}/`, sharer, [readerId]),
          turtle,
        );
      await put(
        session,
        directory,
        `@prefix kp: <https://knowledge-pods.example/vocab#> .
<> kp:grantedContainer ${listed.map((t) => `<${memory}${t}/>`).join(", ")} .`,
        turtle,
      );
      await put(
        session,
        `${directory}.acl`,
        `@prefix acl: <http://www.w3.org/ns/auth/acl#> .
<#owner> a acl:Authorization ; acl:agent <${sharer}> ;
  acl:accessTo <${directory}> ; acl:mode acl:Read, acl:Write, acl:Control .
<#reader> a acl:Authorization ; acl:agent <${readerId}> ;
  acl:accessTo <${directory}> ; acl:mode acl:Read .`,
        turtle,
      );
    },
    // Takes the topic away in its ACL; the directory stays as it was.
    async revoke(topic) {
      await put(
        session,
        `${memory}${topic}/.acl`,
        topicAcl(`${memory}${topic}/`, sharer, []),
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
    own: { webId: readerId, pod: `${base}reader/` },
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

test("the handle the source list gives a Pod comes back with its items", async () => {
  const theirs = await ownerPod();
  await store(owner, theirs.memory, "project-x");
  await theirs.share(["project-x"]);

  const output = await ok(ownMemory(), [
    { owner: ownerId, pod: theirs.pod, handle: "richard" },
  ]);

  expect(output.others).toMatchObject([
    { owner: ownerId, pod: theirs.pod, handle: "richard" },
  ]);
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

test("a source list of 20 entries is read, one of 21 is unusable as a whole and no Pod of it is read", async () => {
  const theirs = await ownerPod();
  const shared = await store(owner, theirs.memory, "project-x", {
    content: "The release is on Friday.",
  });
  await theirs.share(["project-x"]);
  // Pod roots on the test server that hold no Pod: their grant
  // directory answers 404 or 403, so each is read and shares nothing.
  const empty = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      owner: `${base}nobody-${i}/profile/card#me`,
      pod: `${base}nobody-${i}/`,
    }));
  const memory = ownMemory();
  const mine = await store(reader, memory, "work", { content: "Mine." });

  // The sharing Pod last, so that the 20th entry is shown to be read.
  const twenty = await ok(memory, [
    ...empty(19),
    { owner: ownerId, pod: theirs.pod },
  ]);
  // Every address the call with 21 entries asks for.
  const asked: string[] = [];
  const counting: typeof fetch = (input, init) => {
    asked.push(input instanceof Request ? input.url : String(input));
    return reader.fetch(input, init);
  };
  const twentyOne = await ok(
    memory,
    [{ owner: ownerId, pod: theirs.pod }, ...empty(20)],
    undefined,
    { fetch: counting },
  );

  expect(
    twenty.others.flatMap(({ items }) => items.map((i) => i.identifier)),
  ).toEqual([shared]);
  expect(twenty.unreachable).toEqual([]);
  expect(twenty.warnings).not.toContain("sources-unusable");
  expect(twentyOne.others).toEqual([]);
  expect(twentyOne.unreachable).toEqual([]);
  expect(
    twentyOne.warnings.filter((warning) => warning === "sources-unusable"),
  ).toHaveLength(1);
  expect(asked.length).toBeGreaterThan(0);
  expect(
    asked.filter(
      (url) => url.startsWith(theirs.pod) || url.startsWith(`${base}nobody-`),
    ),
  ).toEqual([]);
  expect(twentyOne.own.facts.map((item) => item.identifier)).toEqual([mine]);
});

test("an entry that names the own Pod makes the list unusable: others never holds an own item", async () => {
  const pod = `${base}reader/knowledge-pods/recall-${crypto.randomUUID()}/`;
  const kp = `${pod}knowledge-pods/`;
  const memory = `${kp}memory/`;
  await store(reader, memory, "work");
  // A grant directory for the reader in its own Pod: without the skip
  // the own item would come back a second time, as someone else's.
  await put(
    reader,
    await grantDirectoryUrl(kp, readerId),
    `<> <https://knowledge-pods.example/vocab#grantedContainer> <${memory}work/> .`,
    turtle,
  );

  const output = await ok(memory, [{ owner: memberId, pod }]);

  expect(output.own.facts).toHaveLength(1);
  expect(output.others).toEqual([]);
  expect(output.unreachable).toEqual([]);
  expect(output.warnings).toContain("sources-unusable");
});

test("one entry the rules refuse makes the whole list unusable, the good entries too (#204)", async () => {
  const theirs = await ownerPod();
  await store(owner, theirs.memory, "project-x");
  await theirs.share(["project-x"]);
  const good = { owner: ownerId, pod: theirs.pod };
  const refused: RecallContext["others"][] = [
    // names the owner
    [good, { owner: readerId, pod: `${base}member/x-${crypto.randomUUID()}/` }],
    // a second entry for one WebID
    [good, { owner: ownerId, pod: `${base}member/y-${crypto.randomUUID()}/` }],
    // a percent escape, which the Solid server may read as another path
    [good, { owner: memberId, pod: `${base}%6Dember/` }],
    // a Pod inside another entry's
    [good, { owner: memberId, pod: `${theirs.pod}inner/` }],
  ];
  for (const others of refused) {
    const output = await ok(ownMemory(), others);
    expect(output.others).toEqual([]);
    expect(output.unreachable).toEqual([]);
    expect(output.warnings).toContain("sources-unusable");
  }
});

test("recall across Pods without the own Pod is a bug of the caller", async () => {
  await expect(
    recall(
      { query: "fact" },
      {
        fetch: reader.fetch,
        memory: ownMemory(),
        settings: defaultRecallSettings,
        agent: readerId,
        others: [{ owner: ownerId, pod: `${base}owner/` }],
      },
    ),
  ).rejects.toThrow(TypeError);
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

test("what someone else shares never decides which own items come back", async () => {
  const memory = ownMemory();
  const theirs = await ownerPod();
  for (let i = 0; i < 3; i++)
    await store(reader, memory, "work", { content: `Own note ${i}.` });
  const match = await store(owner, theirs.memory, "project-x", {
    content: "The pipeline deploys on Fridays.",
  });
  for (let i = 0; i < 3; i++)
    await store(owner, theirs.memory, "project-x", {
      content: `Other note ${i}.`,
      tags: ["pipeline-x"],
    });
  await theirs.share(["project-x"]);

  // Three own items are few and all come back, although seven items
  // were read; the four of the other Pod are many and are searched.
  const output = await ok(
    memory,
    [{ owner: ownerId, pod: theirs.pod }],
    { query: "pipeline", limit: 1 },
    { settings: { ...defaultRecallSettings, returnAllUpTo: 3 } },
  );

  expect(output.own.facts).toHaveLength(3);
  expect(output.others[0]?.items.map((item) => item.identifier)).toEqual([
    match,
  ]);
});

test("the budget of characters goes to the own items first, whatever date an item of others claims", async () => {
  const memory = ownMemory();
  const theirs = await ownerPod();
  await store(reader, memory, "work", { content: "a".repeat(1000) });
  await store(owner, theirs.memory, "project-x", {
    content: "b".repeat(500),
    "prov:generatedAtTime": "9999-12-31T23:59:59Z",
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

test("an item of others that does not fit the characters left is skipped, not cut, and another Pod's items still come back", async () => {
  const memory = ownMemory();
  const large = await ownerPod();
  const short = await ownerPod(member, memberId, "member");
  await store(reader, memory, "work", { content: "a".repeat(2000) });
  await store(owner, large.memory, "project-x", {
    content: "b".repeat(8000),
    "prov:generatedAtTime": "9999-12-31T23:59:59Z",
  });
  const fits: string[] = [];
  for (let i = 0; i < 5; i++)
    fits.push(
      await store(member, short.memory, "project-x", {
        content: `The release moves to week ${i}.`,
      }),
    );
  await large.share(["project-x"]);
  await short.share(["project-x"]);

  // Own 2000 of 8000; the large Pod's item comes first in the turns and
  // does not fit the 6000 left.
  const output = await ok(
    memory,
    [
      { owner: ownerId, pod: large.pod },
      { owner: memberId, pod: short.pod },
    ],
    { query: "release" },
  );

  expect(output.own.facts).toHaveLength(1);
  expect(output.others).toEqual([expect.objectContaining({ pod: short.pod })]);
  expect(output.others[0]?.items.map((item) => item.identifier).sort()).toEqual(
    [...fits].sort(),
  );
  expect(output.omitted).toBe(1);
  expect(output.warnings).not.toContain("result-cut");
});

test("each Pod gets an equal part of the characters left: an item that fits the whole budget exactly does not push out another Pod, and a later short item of its own Pod is still tried", async () => {
  const large = await ownerPod();
  const short = await ownerPod(member, memberId, "member");
  // Newest, so the large Pod's first turn; 8000 fills the whole budget.
  await store(owner, large.memory, "project-x", {
    content: "b".repeat(8000),
    "prov:generatedAtTime": "9999-12-31T23:59:59Z",
  });
  const later = await store(owner, large.memory, "project-x", {
    content: "The release moves again.",
  });
  const fits: string[] = [];
  for (let i = 0; i < 3; i++)
    fits.push(
      await store(member, short.memory, "project-x", {
        content: `The release moves to week ${i}.`,
      }),
    );
  await large.share(["project-x"]);
  await short.share(["project-x"]);

  const output = await ok(
    ownMemory(),
    [
      { owner: ownerId, pod: large.pod },
      { owner: memberId, pod: short.pod },
    ],
    { query: "release" },
  );

  expect(
    output.others.map(({ pod, items }) => [
      pod,
      items.map((item) => item.identifier).sort(),
    ]),
  ).toEqual([
    [large.pod, [later]],
    [short.pod, [...fits].sort()],
  ]);
  expect(output.omitted).toBe(1);
  expect(output.warnings).not.toContain("result-cut");
});

test("what one Pod leaves of its part goes to another Pod's item that did not fit its own part", async () => {
  const large = await ownerPod();
  const short = await ownerPod(member, memberId, "member");
  // 6000 is more than the part of 4000, and fits once the other Pod
  // used only a few characters of its part.
  const big = await store(owner, large.memory, "project-x", {
    content: "b".repeat(6000),
  });
  const small = await store(member, short.memory, "project-x", {
    content: "The release moves to Friday.",
  });
  await large.share(["project-x"]);
  await short.share(["project-x"]);

  const output = await ok(
    ownMemory(),
    [
      { owner: ownerId, pod: large.pod },
      { owner: memberId, pod: short.pod },
    ],
    { query: "release" },
  );

  expect(
    output.others.map(({ items }) => items.map((item) => item.identifier)),
  ).toEqual([[big], [small]]);
  expect(output.omitted).toBe(0);
});

test("each Pod gets an equal part of returnAllUpTo: one Pod's many items do not make another Pod's few items searched away", async () => {
  const many = await ownerPod();
  const few = await ownerPod(member, memberId, "member");
  for (let i = 0; i < 3; i++)
    await store(owner, many.memory, "project-x", {
      content: `The pipeline deploys ${i}.`,
    });
  // No word of the query: the search would not return it.
  const quiet = await store(member, few.memory, "project-x", {
    content: "Lunch is at noon.",
  });
  await many.share(["project-x"]);
  await few.share(["project-x"]);

  // 4 items are more than 3; each of the two Pods has a part of 1, so
  // the Pod with 3 is searched and the Pod with 1 gives all of its own.
  const output = await ok(
    ownMemory(),
    [
      { owner: ownerId, pod: many.pod },
      { owner: memberId, pod: few.pod },
    ],
    { query: "pipeline" },
    { settings: { ...defaultRecallSettings, returnAllUpTo: 3 } },
  );

  expect(output.others.map(({ items }) => items.length)).toEqual([3, 1]);
  expect(output.others[1]?.items[0]?.identifier).toBe(quiet);
});

test("whether a Pod is searched does not depend on how many items another Pod shares", async () => {
  const growing = await ownerPod();
  const steady = await ownerPod(member, memberId, "member");
  await store(owner, growing.memory, "project-x", {
    content: "The pipeline deploys.",
  });
  const match = await store(member, steady.memory, "project-x", {
    content: "The pipeline is green.",
  });
  for (let i = 0; i < 2; i++)
    await store(member, steady.memory, "project-x", {
      content: `Lunch is at noon ${i}.`,
    });
  await growing.share(["project-x"]);
  await steady.share(["project-x"]);
  const pods = [
    { owner: ownerId, pod: growing.pod },
    { owner: memberId, pod: steady.pod },
  ];
  const settings = { ...defaultRecallSettings, returnAllUpTo: 4 };
  const steadyItems = async () =>
    (await ok(ownMemory(), pods, { query: "pipeline" }, { settings })).others
      .find(({ pod }) => pod === steady.pod)
      ?.items.map((item) => item.identifier);

  // A part is 4 / 2 = 2: the Pod with 3 is searched, whether the other
  // shares 1 item (4 in all) or 3 (6 in all).
  const before = await steadyItems();
  for (let i = 0; i < 2; i++)
    await store(owner, growing.memory, "project-x", {
      content: `The pipeline deploys again ${i}.`,
    });
  const after = await steadyItems();

  expect(before).toEqual([match]);
  expect(after).toEqual([match]);
});

test("the part is set by the Pods given, so a contact that goes from no item to one does not change another Pod's part", async () => {
  const empty = await ownerPod();
  const steady = await ownerPod(member, memberId, "member");
  // Nothing of the empty Pod is in `work` yet.
  await store(owner, empty.memory, "project-x", { content: "Elsewhere." });
  await empty.share(["project-x"]);
  const match = await store(member, steady.memory, "work", {
    content: "The pipeline is green.",
  });
  for (let i = 0; i < 2; i++)
    await store(member, steady.memory, "work", {
      content: `Lunch is at noon ${i}.`,
    });
  await steady.share(["work"]);
  const pods = [
    { owner: ownerId, pod: empty.pod },
    { owner: memberId, pod: steady.pod },
  ];
  const settings = { ...defaultRecallSettings, returnAllUpTo: 4 };
  const steadyItems = async () =>
    (
      await ok(
        ownMemory(),
        pods,
        { query: "pipeline", topics: ["work"] },
        { settings },
      )
    ).others
      .find(({ pod }) => pod === steady.pod)
      ?.items.map((item) => item.identifier);

  // Two Pods given: a part of 2, so the Pod with 3 is searched, before
  // and after the other Pod has an item in `work`.
  const before = await steadyItems();
  await store(owner, empty.memory, "work", { content: "Any item." });
  await empty.share(["project-x", "work"]);
  const after = await steadyItems();

  expect(before).toEqual([match]);
  expect(after).toEqual([match]);
});

// A limit recorded, not a rule (Lukas, 2026-12-05, fifth agent review
// of #223): once one Pod is above its part, `limit` holds for all, so a
// contact that adds one item cuts another Pod's items to its turns.
test("a Pod within its part loses items to `limit` once another Pod grows above its part", async () => {
  const steady = await ownerPod(member, memberId, "member");
  const growing = await ownerPod();
  const kept = [];
  for (let i = 0; i < 2; i++)
    kept.push(
      await store(member, steady.memory, "project-x", {
        content: `Lunch is at noon ${i}.`,
      }),
    );
  for (let i = 0; i < 2; i++)
    await store(owner, growing.memory, "project-x", {
      content: `Unrelated words ${i}.`,
    });
  await steady.share(["project-x"]);
  await growing.share(["project-x"]);
  const pods = [
    { owner: memberId, pod: steady.pod },
    { owner: ownerId, pod: growing.pod },
  ];
  const settings = { ...defaultRecallSettings, returnAllUpTo: 4 };
  const steadyItems = async () =>
    (
      await ok(ownMemory(), pods, { query: "pipeline", limit: 1 }, { settings })
    ).others
      .find(({ pod }) => pod === steady.pod)
      ?.items.map((item) => item.identifier);

  // A part of 2: both Pods give all their items, and `limit` does not
  // cut. With a third item the growing Pod is searched and matches
  // nothing, but `limit` now holds for the steady Pod too.
  const before = await steadyItems();
  await store(owner, growing.memory, "project-x", {
    content: "Unrelated words 2.",
  });
  const after = await steadyItems();

  expect(before?.sort()).toEqual(kept.sort());
  expect(after).toHaveLength(1);
});

test("three Pods share the characters rounded down, and the second round goes in the order the Pods were given", async () => {
  const first = await ownerPod();
  const second = await ownerPod(member, memberId, "member");
  const third = await ownerPod();
  // A part is 1000 / 3 = 333. The 450 of the first two do not fit it;
  // the 200 of the third does. 800 are left for the second round: the
  // first Pod's 450 fits, the second Pod's then does not.
  const a = await store(owner, first.memory, "project-x", {
    content: "a".repeat(450),
  });
  await store(member, second.memory, "project-x", {
    content: "b".repeat(450),
  });
  const c = await store(owner, third.memory, "project-x", {
    content: "c".repeat(200),
  });
  await first.share(["project-x"]);
  await second.share(["project-x"]);
  await third.share(["project-x"]);

  const output = await ok(
    ownMemory(),
    [
      { owner: ownerId, pod: first.pod },
      { owner: memberId, pod: second.pod },
      { owner: thirdId, pod: third.pod },
    ],
    { query: "x" },
    { settings: { ...defaultRecallSettings, maxResultChars: 1000 } },
  );

  expect(
    output.others.map(({ pod, items }) => [
      pod,
      items.map((item) => item.identifier),
    ]),
  ).toEqual([
    [first.pod, [a]],
    [third.pod, [c]],
  ]);
  expect(output.omitted).toBe(1);
});

test("an own item omitted with five characters or fewer left omits every item of others too, and nothing is cut", async () => {
  const memory = ownMemory();
  const theirs = await ownerPod();
  await store(reader, memory, "work", {
    content: "a".repeat(995),
    "prov:generatedAtTime": "2026-11-21T09:30:00Z",
  });
  await store(reader, memory, "work", { content: "b".repeat(10) });
  await store(owner, theirs.memory, "project-x", { content: "Short." });
  await theirs.share(["project-x"]);

  const output = await ok(
    memory,
    [{ owner: ownerId, pod: theirs.pod }],
    { query: "x" },
    { settings: { ...defaultRecallSettings, maxResultChars: 1000 } },
  );

  expect(output.own.facts).toHaveLength(1);
  expect(output.others).toEqual([]);
  expect(output.omitted).toBe(2);
  expect(output.warnings).not.toContain("result-cut");
});

test("once an own item is cut, every item of others is omitted and none is cut", async () => {
  const memory = ownMemory();
  const theirs = await ownerPod();
  await store(reader, memory, "work", { content: "a".repeat(1500) });
  await store(owner, theirs.memory, "project-x", { content: "Short." });
  await theirs.share(["project-x"]);

  const output = await ok(
    memory,
    [{ owner: ownerId, pod: theirs.pod }],
    { query: "x" },
    { settings: { ...defaultRecallSettings, maxResultChars: 1000 } },
  );

  expect(output.own.facts[0]?.content.endsWith("[cut]")).toBe(true);
  expect(output.others).toEqual([]);
  expect(output.omitted).toBe(1);
  expect(output.warnings).toContain("result-cut");
});

// A fetch that answers the requests `match` names itself, and passes
// every other one on as the reader.
const answering =
  (match: (url: string) => boolean, answer: () => Response): typeof fetch =>
  (input, init) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    return match(url) ? Promise.resolve(answer()) : reader.fetch(input, init);
  };

test("a Pod whose server fails is unreachable with its status, and nothing of it is returned, also when a part was read", async () => {
  const theirs = await ownerPod();
  await store(owner, theirs.memory, "project-x");
  await theirs.share(["project-x"]);
  const others = [{ owner: ownerId, pod: theirs.pod }];

  for (const status of [503, 401]) {
    // The directory and the listing are read; every item fails.
    const failing = answering(
      (url) => url.startsWith(theirs.memory) && url.endsWith(".jsonld"),
      () => new Response("", { status }),
    );
    const output = await ok(ownMemory(), others, undefined, { fetch: failing });
    expect(output.others).toEqual([]);
    expect(output.unreachable).toEqual([
      { owner: ownerId, pod: theirs.pod, status },
    ]);
  }
});

test("an answer the session cannot use makes the Pod unreachable: no Turtle, too long, too many items", async () => {
  const theirs = await ownerPod();
  await store(owner, theirs.memory, "project-x");
  await theirs.share(["project-x"]);
  const others = [{ owner: ownerId, pod: theirs.pod }];
  const container = `${theirs.memory}project-x/`;
  const turtleAnswer = (body: string) => () =>
    new Response(body, { headers: { "content-type": turtle } });
  const cases: [string, typeof fetch][] = [
    [
      "a listing that is no Turtle",
      answering((url) => url === container, turtleAnswer("<<<")),
    ],
    [
      "an item longer than any item",
      answering(
        (url) => url.startsWith(container) && url.endsWith(".jsonld"),
        () => new Response("x".repeat(1_000_001)),
      ),
    ],
    [
      "a listing with more items than are read",
      answering(
        (url) => url === container,
        turtleAnswer(
          `<> <http://www.w3.org/ns/ldp#contains> ${Array.from(
            { length: 1001 },
            (_, i) => `<${container}${i}.jsonld>`,
          ).join(", ")} .`,
        ),
      ),
    ],
  ];
  for (const [name, fetchFn] of cases) {
    const output = await ok(ownMemory(), others, undefined, { fetch: fetchFn });
    expect(output.others, name).toEqual([]);
    expect(output.unreachable, name).toEqual([
      { owner: ownerId, pod: theirs.pod, status: "invalid answer" },
    ]);
  }
});

test("one Pod that cannot be read takes nothing from another; others keeps the order given", async () => {
  const first = await ownerPod(member, memberId, "member");
  const second = await ownerPod();
  const a = await store(member, first.memory, "project-x");
  const b = await store(owner, second.memory, "project-x");
  await first.share(["project-x"]);
  await second.share(["project-x"]);
  const dead = "http://127.0.0.1:1/";
  const nobody = `${base}nobody/profile/card#me`;

  const output = await ok(ownMemory(), [
    { owner: memberId, pod: first.pod },
    { owner: nobody, pod: dead },
    { owner: ownerId, pod: second.pod },
  ]);

  expect(
    output.others.map(({ owner, items }) => [
      owner,
      items.map((item) => item.identifier),
    ]),
  ).toEqual([
    [memberId, [a]],
    [ownerId, [b]],
  ]);
  expect(output.unreachable).toEqual([
    { owner: nobody, pod: dead, status: "no answer" },
  ]);
});

test("an item of one owner never replaces an item of another owner", async () => {
  const first = await ownerPod(member, memberId, "member");
  const second = await ownerPod();
  const theirs = await store(member, first.memory, "project-x");
  const link = await store(owner, second.memory, "project-x", {
    supersedes: theirs,
  });
  await first.share(["project-x"]);
  await second.share(["project-x"]);

  const output = await ok(ownMemory(), [
    { owner: memberId, pod: first.pod },
    { owner: ownerId, pod: second.pod },
  ]);

  expect(output.others.map(({ items }) => items[0]?.identifier)).toEqual([
    theirs,
    link,
  ]);
});

test("two Pods that hold an item under one identifier both give it, also when the search selects", async () => {
  const first = await ownerPod(member, memberId, "member");
  const second = await ownerPod();
  const uuid = crypto.randomUUID();
  const same = {
    "@context": itemContext,
    "@id": "",
    "@type": "MemoryItem",
    identifier: `urn:uuid:${uuid}`,
    memoryType: "semantic",
    topic: "project-x",
    content: "The pipeline deploys on Fridays.",
    tags: [],
    sensitivity: "low",
    confidence: 1,
    onwardSharing: "allowed",
    aboutOtherPerson: false,
    "prov:wasAttributedTo": `${base}owner/knowledge-pods/agents/default#id`,
    "prov:generatedAtTime": "2026-11-20T09:30:00Z",
  };
  await put(
    member,
    `${first.memory}project-x/${uuid}.jsonld`,
    JSON.stringify(same),
  );
  await put(
    owner,
    `${second.memory}project-x/${uuid}.jsonld`,
    JSON.stringify(same),
  );
  await first.share(["project-x"]);
  await second.share(["project-x"]);

  const output = await ok(
    ownMemory(),
    [
      { owner: memberId, pod: first.pod },
      { owner: ownerId, pod: second.pod },
    ],
    { query: "pipeline" },
    { settings: { ...defaultRecallSettings, returnAllUpTo: 1 } },
  );

  expect(output.others.map(({ items }) => items.length)).toEqual([1, 1]);
});

test("an item whose author is longer than any WebID is left out: it would reach the result outside the budget", async () => {
  const theirs = await ownerPod();
  const good = await store(owner, theirs.memory, "project-x");
  await store(owner, theirs.memory, "project-x", {
    "prov:wasAttributedTo": `https://x.example/${"a".repeat(3000)}#id`,
  });
  await theirs.share(["project-x"]);

  const output = await ok(ownMemory(), [{ owner: ownerId, pod: theirs.pod }]);

  expect(output.others[0]?.items.map((item) => item.identifier)).toEqual([
    good,
  ]);
});

test("a grant directory that names more containers than are read, or is longer than any directory, makes the Pod unreachable", async () => {
  const theirs = await ownerPod();
  await store(owner, theirs.memory, "project-x");
  await theirs.share(["project-x"]);
  const others = [{ owner: ownerId, pod: theirs.pod }];
  const directory = await grantDirectoryUrl(theirs.kp, readerId);
  const granted = "<https://knowledge-pods.example/vocab#grantedContainer>";
  const cases: [string, string][] = [
    [
      "101 containers",
      `<> ${granted} ${Array.from(
        { length: 101 },
        (_, i) => `<${theirs.memory}topic-${i}/>`,
      ).join(", ")} .`,
    ],
    [
      "a directory above the bytes of one answer",
      `<> ${granted} <${theirs.memory}project-x/> .\n# ${"x".repeat(1_000_001)}`,
    ],
  ];
  for (const [name, body] of cases) {
    const output = await ok(ownMemory(), others, undefined, {
      fetch: answering(
        (url) => url === directory,
        () => new Response(body, { headers: { "content-type": turtle } }),
      ),
    });
    expect(output.others, name).toEqual([]);
    expect(output.unreachable, name).toEqual([
      { owner: ownerId, pod: theirs.pod, status: "invalid answer" },
    ]);
  }
});

test("a redirect from the Pod of someone else to the own Pod is not followed: unreachable with its status, and no request to the target", async () => {
  const theirs = await ownerPod();
  await theirs.share(["project-x"]);
  const memory = ownMemory();
  await store(reader, memory, "work");
  // A resource of the reader's own, private to it: the target the
  // foreign server names.
  const target = `${memory}private/`;
  const directory = await grantDirectoryUrl(theirs.kp, readerId);
  const requested: string[] = [];
  const redirects: (RequestRedirect | undefined)[] = [];
  const answered = answering(
    (url) => {
      requested.push(url);
      return url === directory;
    },
    () => new Response(null, { status: 302, headers: { location: target } }),
  );
  // The stub answers 302 whatever the request says; the test can only
  // fail if no redirect were followed because each request asks for it.
  const redirecting: typeof fetch = (input, init) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    if (url.startsWith(theirs.pod)) redirects.push(init?.redirect);
    return answered(input, init);
  };

  const output = await ok(
    memory,
    [{ owner: ownerId, pod: theirs.pod }],
    undefined,
    {
      fetch: redirecting,
    },
  );

  expect(redirects.length).toBeGreaterThan(0);
  expect(redirects.every((redirect) => redirect === "manual")).toBe(true);

  expect(output.unreachable).toEqual([
    { owner: ownerId, pod: theirs.pod, status: 302 },
  ]);
  expect(output.others).toEqual([]);
  expect(requested).not.toContain(target);
  expect(output.own.facts).toHaveLength(1);
});

test("all answers of one Pod together stay within a budget of bytes", async () => {
  const theirs = await ownerPod();
  await store(owner, theirs.memory, "project-x");
  await theirs.share(["project-x"]);
  const container = `${theirs.memory}project-x/`;
  // Twelve items of 900,000 bytes each: every one within the bound of
  // an answer, together above the 10,000,000 of a Pod.
  const big = "x".repeat(900_000);
  const many = (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    if (url === container)
      return Promise.resolve(
        new Response(
          `<> <http://www.w3.org/ns/ldp#contains> ${Array.from(
            { length: 12 },
            (_, i) => `<${container}${i}.jsonld>`,
          ).join(", ")} .`,
          { headers: { "content-type": turtle } },
        ),
      );
    if (url.startsWith(container)) return Promise.resolve(new Response(big));
    return reader.fetch(input, init);
  };

  const output = await ok(
    ownMemory(),
    [{ owner: ownerId, pod: theirs.pod }],
    undefined,
    {
      fetch: many,
    },
  );

  expect(output.others).toEqual([]);
  expect(output.unreachable).toEqual([
    { owner: ownerId, pod: theirs.pod, status: "invalid answer" },
  ]);
});

test("an item of someone else with more content than remember takes is left out", async () => {
  const theirs = await ownerPod();
  const good = await store(owner, theirs.memory, "project-x", {
    content: "a".repeat(8000),
  });
  await store(owner, theirs.memory, "project-x", {
    content: "a".repeat(8001),
  });
  await theirs.share(["project-x"]);

  const output = await ok(
    ownMemory(),
    [{ owner: ownerId, pod: theirs.pod }],
    undefined,
    { settings: { ...defaultRecallSettings, maxResultChars: 100000 } },
  );

  expect(output.others[0]?.items.map((item) => item.identifier)).toEqual([
    good,
  ]);
});

test("an item of someone else with more or longer tags than remember takes is left out, and takes nothing from the cap of another Pod", async () => {
  const hostile = await ownerPod();
  const honest = await ownerPod(member, memberId, "member");
  const good = await store(owner, hostile.memory, "project-x", {
    tags: Array.from({ length: 10 }, (_, i) => `${i}`.padEnd(40, "t")),
  });
  await store(owner, hostile.memory, "project-x", {
    tags: Array.from({ length: 11 }, (_, i) => `${i}`),
  });
  await store(owner, hostile.memory, "project-x", { tags: ["a".repeat(41)] });
  // Newest of all, so it would take the first turn, and alone nearly the
  // whole cap of the call.
  await store(owner, hostile.memory, "project-x", {
    tags: ["h".repeat(995_000)],
    "prov:generatedAtTime": "9999-12-31T23:59:59Z",
  });
  // 8000 characters each: after the big tag not even one would fit.
  const first = await store(member, honest.memory, "project-x", {
    content: "f".repeat(8000),
  });
  const second = await store(member, honest.memory, "project-x", {
    content: "f".repeat(8000),
  });
  await hostile.share(["project-x"]);
  await honest.share(["project-x"]);

  const output = await ok(
    ownMemory(),
    [
      { owner: ownerId, pod: hostile.pod },
      { owner: memberId, pod: honest.pod },
    ],
    undefined,
    { settings: { ...defaultRecallSettings, maxResultChars: 100000 } },
  );

  expect(
    output.others.map(({ items }) => items.map((i) => i.identifier)),
  ).toEqual([[good], expect.arrayContaining([first, second])]);
  expect(output.omitted).toBe(0);
});

test("an answer no Response can hold, such as a status outside 200 to 599, makes that Pod unreachable instead of failing the call", async () => {
  const odd = await ownerPod();
  await store(owner, odd.memory, "project-x");
  await odd.share(["project-x"]);
  const plain = await ownerPod(member, memberId, "member");
  const theirs = await store(member, plain.memory, "project-x");
  await plain.share(["project-x"]);
  const memory = ownMemory();
  const mine = await store(reader, memory, "work");
  // Node's fetch hands such answers on as they came; `new Response`
  // refuses them. The second Pod sends a status text that is no reason
  // phrase.
  const answers: typeof fetch = async (input, init) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const response = await reader.fetch(input, init);
    if (url.startsWith(odd.pod))
      Object.defineProperty(response, "status", { value: 600 });
    if (url.startsWith(plain.pod))
      Object.defineProperty(response, "statusText", { value: "�" });
    return response;
  };

  const output = await ok(
    memory,
    [
      { owner: ownerId, pod: odd.pod },
      { owner: memberId, pod: plain.pod },
    ],
    { query: "fact" },
    { fetch: answers },
  );

  expect(output.own.facts.map((item) => item.identifier)).toEqual([mine]);
  expect(output.others.map(({ items }) => items[0]?.identifier)).toEqual([
    theirs,
  ]);
  expect(output.unreachable).toEqual([
    { owner: ownerId, pod: odd.pod, status: "invalid answer" },
  ]);
});

// Bounds of one call over all Pods of others together, and each Pod in
// turn (#220, Lukas's review of #184).

test("the items of all other Pods together stay within one cap of characters per call; what is over it is omitted before the search", async () => {
  const pods = [
    await ownerPod(),
    await ownerPod(member, memberId, "member"),
    await ownerPod(),
  ];
  // In each Pod its oldest item matches the query, and 42 newer ones of
  // 8000 characters fill the cap first: 126 of them are 1,008,000
  // characters, so the cap of 1,000,000 takes 125 and reaches no needle.
  for (const [p, pod] of pods.entries()) {
    const session = p === 1 ? member : owner;
    await store(session, pod.memory, "project-x", {
      content: "The needle is here.",
      "prov:generatedAtTime": "2026-01-01T00:00:00Z",
    });
    for (let i = 0; i < 42; i++)
      await store(session, pod.memory, "project-x", {
        content: "f".repeat(8000),
        "prov:generatedAtTime": `2026-11-20T09:${String(i).padStart(2, "0")}:00Z`,
      });
    await pod.share(["project-x"]);
  }

  const output = await ok(
    ownMemory(),
    pods.map((pod, p) => ({
      owner: [ownerId, memberId, thirdId][p],
      pod: pod.pod,
    })),
    { query: "needle" },
  );

  expect(output.others).toEqual([]);
  expect(output.unreachable).toEqual([]);
  // One filler and the three needles.
  expect(output.omitted).toBe(4);
}, 120_000);

test("the Pods take turns under the cap: one Pod that holds more than the cap does not push out another Pod's item, whatever its dates", async () => {
  const big = await ownerPod();
  const small = await ownerPod(member, memberId, "member");
  for (let i = 0; i < 126; i++)
    await store(owner, big.memory, "project-x", {
      content: "f".repeat(8000),
      "prov:generatedAtTime": "9999-12-31T23:59:59Z",
    });
  const needle = await store(member, small.memory, "project-x", {
    content: "The needle is here.",
  });
  await big.share(["project-x"]);
  await small.share(["project-x"]);

  const output = await ok(
    ownMemory(),
    [
      { owner: ownerId, pod: big.pod },
      { owner: memberId, pod: small.pod },
    ],
    { query: "needle" },
  );

  expect(output.others).toEqual([
    expect.objectContaining({
      pod: small.pod,
      items: [expect.objectContaining({ identifier: needle })],
    }),
  ]);
  // The needle takes 19 characters in the first turn, so the cap holds
  // 124 of the big Pod's 126 items of 8000.
  expect(output.omitted).toBe(2);
}, 120_000);

// A JSON-LD item as the owner's server would answer it.
const itemBody = (values: Record<string, unknown>) =>
  JSON.stringify({
    "@context": itemContext,
    "@id": "",
    "@type": "MemoryItem",
    identifier: `urn:uuid:${crypto.randomUUID()}`,
    memoryType: "semantic",
    topic: "project-x",
    content: "A fact.",
    tags: [],
    sensitivity: "low",
    confidence: 1,
    onwardSharing: "allowed",
    aboutOtherPerson: false,
    "prov:wasAttributedTo": `${base}owner/knowledge-pods/agents/default#id`,
    "prov:generatedAtTime": "2026-11-20T09:30:00Z",
    ...values,
  });

test("the items of all other Pods together stay within a cap of items per call", async () => {
  const theirs = await ownerPod();
  await theirs.share(["a-1", "a-2", "a-3"]);
  // Two containers of 1000 items each, and a third with one more, the
  // oldest, that matches the query: 2001 items, one over the cap of 2000.
  // A file is named after its item's identifier (specification 1.1).
  const containers = ["a-1", "a-2", "a-3"].map((t) => `${theirs.memory}${t}/`);
  const bodies = new Map<string, string>();
  const listings = new Map<string, string>();
  containers.forEach((container, c) => {
    const topic = container.slice(0, -1).split("/").pop();
    const uuids = Array.from({ length: c === 2 ? 1 : 1000 }, () =>
      crypto.randomUUID(),
    );
    for (const uuid of uuids)
      bodies.set(
        `${container}${uuid}.jsonld`,
        itemBody({
          identifier: `urn:uuid:${uuid}`,
          topic,
          ...(c === 2
            ? {
                content: "The needle is here.",
                "prov:generatedAtTime": "2026-01-01T00:00:00Z",
              }
            : {}),
        }),
      );
    listings.set(
      container,
      `<> <http://www.w3.org/ns/ldp#contains> ${uuids
        .map((uuid) => `<${container}${uuid}.jsonld>`)
        .join(", ")} .`,
    );
  });
  const many: typeof fetch = (input, init) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const listing = listings.get(url);
    if (listing !== undefined)
      return Promise.resolve(
        new Response(listing, { headers: { "content-type": turtle } }),
      );
    const body = bodies.get(url);
    if (body !== undefined) return Promise.resolve(new Response(body));
    return reader.fetch(input, init);
  };

  const output = await ok(
    ownMemory(),
    [{ owner: ownerId, pod: theirs.pod }],
    { query: "needle" },
    { fetch: many },
  );

  expect(output.others).toEqual([]);
  expect(output.unreachable).toEqual([]);
  expect(output.omitted).toBe(1);
}, 60_000);

test("each Pod in turn: one Pod with many items that match better does not push out another Pod's best item", async () => {
  const stuffed = await ownerPod();
  const plain = await ownerPod(member, memberId, "member");
  for (let i = 0; i < 5; i++)
    await store(owner, stuffed.memory, "project-x", {
      content: `Pipeline pipeline pipeline pipeline ${i}.`,
      tags: ["pipeline"],
      "prov:generatedAtTime": "9999-12-31T23:59:59Z",
    });
  const best = await store(member, plain.memory, "project-x", {
    content: "The pipeline deploys on Fridays.",
  });
  await stuffed.share(["project-x"]);
  await plain.share(["project-x"]);

  const output = await ok(
    ownMemory(),
    [
      { owner: ownerId, pod: stuffed.pod },
      { owner: memberId, pod: plain.pod },
    ],
    { query: "pipeline", limit: 2 },
    { settings: { ...defaultRecallSettings, returnAllUpTo: 1 } },
  );

  expect(output.others.map(({ items }) => items.length)).toEqual([1, 1]);
  expect(output.others[1]?.items[0]?.identifier).toBe(best);
});

test("a read of a Pod that outlasts its deadline in a fetch that ignores the signal, as a renewal does, is cut off; the own items and the other Pods still come back", async () => {
  const hanging = await ownerPod();
  await store(owner, hanging.memory, "project-x");
  await hanging.share(["project-x"]);
  const answering_ = await ownerPod(member, memberId, "member");
  const theirs = await store(member, answering_.memory, "project-x");
  await answering_.share(["project-x"]);
  const memory = ownMemory();
  const mine = await store(reader, memory, "work");
  // A request to the hanging Pod never settles, whatever its signal says.
  const renewal: typeof fetch = (input, init) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    return url.startsWith(hanging.pod)
      ? new Promise<Response>(() => {})
      : reader.fetch(input, init);
  };

  const output = await ok(
    memory,
    [
      { owner: ownerId, pod: hanging.pod },
      { owner: memberId, pod: answering_.pod },
    ],
    { query: "fact" },
    // Long enough for the Pod that answers, also while the whole suite
    // loads the Solid server; the hanging one is cut off all the same.
    { fetch: renewal, othersTimeoutMs: 2_000 },
  );

  expect(output.own.facts.map((item) => item.identifier)).toEqual([mine]);
  expect(output.others.map(({ items }) => items[0]?.identifier)).toEqual([
    theirs,
  ]);
  expect(output.unreachable).toEqual([
    { owner: ownerId, pod: hanging.pod, status: "no answer" },
  ]);
}, 10_000);

test("an error of our own while a Pod of someone else is read is thrown, not taken for a Pod that does not answer", async () => {
  const theirs = await ownerPod();
  await store(owner, theirs.memory, "project-x");
  await theirs.share(["project-x"]);
  const bug = new RangeError("a bug of ours");
  const buggy: typeof fetch = (input, init) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    return url.startsWith(theirs.pod)
      ? Promise.reject(bug)
      : reader.fetch(input, init);
  };

  await expect(
    recall(
      { query: "fact" },
      {
        fetch: buggy,
        memory: ownMemory(),
        settings: defaultRecallSettings,
        agent: readerId,
        own: { webId: readerId, pod: `${base}reader/` },
        others: [{ owner: ownerId, pod: theirs.pod }],
      },
    ),
  ).rejects.toBe(bug);
});

test("topics never widens for the items of others: an own rename pending adds no foreign topic", async () => {
  const theirs = await ownerPod();
  const wanted = await store(owner, theirs.memory, "project-x");
  await store(owner, theirs.memory, "food");
  await theirs.share(["project-x", "food"]);

  // The own Pod renames food to project-x: for own items the two are one
  // topic, for the items of someone else they are not.
  const output = await ok(
    ownMemory(),
    [{ owner: ownerId, pod: theirs.pod }],
    { query: "fact", topics: ["project-x"] },
    { pendingRenames: new Map([["food", "project-x"]]) },
  );

  expect(output.others[0]?.items.map((item) => item.identifier)).toEqual([
    wanted,
  ]);
});
