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
  const redirecting = answering(
    (url) => {
      requested.push(url);
      return url === directory;
    },
    () => new Response(null, { status: 302, headers: { location: target } }),
  );

  const output = await ok(
    memory,
    [{ owner: ownerId, pod: theirs.pod }],
    undefined,
    {
      fetch: redirecting,
    },
  );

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
