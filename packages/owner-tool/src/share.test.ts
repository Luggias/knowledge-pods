// Sharing a topic with a contact and taking it away again (task 4.1;
// specification 1.5, "Sharing"; ADR-0014, ADR-0044, ADR-0054): the
// grant in the sharing record, the entry in the list of shared topics,
// the review before the first reader, the ACL and the grant directory,
// and what the next run does after a stop at each step.
import {
  grantDirectoryUrl,
  itemContext,
  itemFileName,
  readGrantDirectory,
} from "@knowledge-pods/core";
import { Parser } from "n3";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { localServer } from "../../../test/local-server.js";
import { signedIn } from "../../../test/signed-in.js";
import { accountLogin, accountLogout } from "./account.js";
import { enterAgent } from "./agent.js";
import { writeGrantDirectory } from "./grants.js";
import { setUpPod } from "./pod-setup.js";
import {
  completeStopped,
  keepPrivate,
  releaseItem,
  shareAdd,
  shareRemove,
  type ReleasedItem,
} from "./share.js";
import {
  readSharedTopicsList,
  readSharingRecord,
  writeSharedTopicsList,
  writeSharingRecord,
} from "./sharing.js";

const base = inject("solidServerUrl");
const accounts = inject("solidAccounts");
const agents = inject("solidAgents");
type Session = Awaited<ReturnType<typeof signedIn>>;
const sessions: Record<string, Session> = {};

beforeAll(async () => {
  sessions.owner = await signedIn(accounts.owner);
  sessions.readerAgent = await signedIn(agents.reader);
  sessions.member = await signedIn(accounts.member);
});

afterAll(async () => {
  for (const session of Object.values(sessions)) await session.close();
});

const amelia = { person: accounts.reader.webId, agents: [agents.reader.webId] };
// The member's account has no agent in the test setup: a contact read
// through their own WebID.
const bob = { person: accounts.member.webId, agents: [] };

// A Pod of its own per test, at the root as on a real server (the topic
// ACL takes the app folder at most one segment deep), created for the
// owner's WebID through the account interface with the seed's local
// test login (test/seed.json).
async function newPod(): Promise<string> {
  const login = await accountLogin(
    fetch,
    base,
    "owner@example.test",
    "local-test-only",
  );
  if (login.status !== "ok") throw new Error(login.status);
  const index = (await (
    await fetch(`${base}.account/`, {
      headers: { authorization: login.account.token },
    })
  ).json()) as { controls: { account: { pod: string } } };
  const response = await fetch(index.controls.account.pod, {
    method: "POST",
    headers: {
      authorization: login.account.token,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      name: `s${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`,
      settings: { webId: accounts.owner.webId },
    }),
  });
  const created = (await response.json()) as { pod?: string };
  await accountLogout(fetch, login.account);
  if (created.pod === undefined) throw new Error(`pod: ${response.status}`);
  return created.pod;
}

async function appFolder(): Promise<string> {
  const pod = await newPod();
  const result = await setUpPod(sessions.owner.fetch, {
    pod,
    owner: accounts.owner.webId,
  });
  expect(result.status).toBe("set-up");
  const kp = `${pod}knowledge-pods/`;
  expect(
    (await enterAgent(sessions.owner.fetch, kp, agents.owner.webId)).status,
  ).toBe("entered");
  return kp;
}

// An item in a topic as remember writes it (specification 1.1).
async function item(
  kp: string,
  topic: string,
  values: {
    sensitivity: "low" | "medium" | "high";
    content: string;
    derivedFrom?: string;
    subject?: string;
    uncertainty?: string[];
    releasedAt?: string;
  },
): Promise<string> {
  const identifier = `urn:uuid:${crypto.randomUUID()}`;
  const url = `${kp}memory/${topic}/${itemFileName(identifier)}`;
  const body = {
    "@context": itemContext,
    "@id": "",
    "@type": "MemoryItem",
    identifier,
    memoryType: "semantic",
    topic,
    content: values.content,
    tags: [],
    sensitivity: values.sensitivity,
    confidence: 0.9,
    onwardSharing: "allowed",
    aboutOtherPerson: false,
    ...(values.subject === undefined ? {} : { subject: values.subject }),
    ...(values.uncertainty === undefined
      ? {}
      : { uncertainty: values.uncertainty }),
    "prov:wasAttributedTo": agents.owner.webId,
    "prov:generatedAtTime": "2026-11-28T10:00:00Z",
    ...(values.derivedFrom === undefined
      ? {}
      : { "prov:wasDerivedFrom": values.derivedFrom }),
    ...(values.releasedAt === undefined
      ? {}
      : { releasedAt: values.releasedAt }),
  };
  const response = await sessions.owner.fetch(url, {
    method: "PUT",
    headers: { "content-type": "application/ld+json" },
    body: JSON.stringify(body),
  });
  await response.body?.cancel();
  expect(response.ok).toBe(true);
  return identifier;
}

const status = async (session: Session, url: string) => {
  const response = await session.fetch(url);
  await response.body?.cancel();
  return response.status;
};

// A terminal that is asked and has nothing to decide.
const noQuestions = () => Promise.resolve({});

const target = (kp: string, contact = amelia, topic = "food") => ({
  kp,
  owner: accounts.owner.webId,
  topic,
  contact,
});

async function entryOf(kp: string, topic: string) {
  const list = await readSharedTopicsList(sessions.owner.fetch, kp);
  if (list.status !== "ok") throw new Error(list.status);
  return list.entries.find((e) => e.topic === topic);
}

async function grantsOf(kp: string) {
  const record = await readSharingRecord(sessions.owner.fetch, kp);
  if (record.status === "none") return [];
  if (record.status !== "ok") throw new Error(record.status);
  return record.grants;
}

test("the first reader of a topic without items to decide reads it, counted once", async () => {
  const kp = await appFolder();
  const plain = await item(kp, "food", {
    sensitivity: "low",
    content: "We cook on Sundays.",
  });

  expect(await shareAdd(sessions.owner.fetch, target(kp))).toMatchObject({
    status: "shared",
    firstReader: true,
  });

  expect(await grantsOf(kp)).toMatchObject([
    { topic: "food", person: amelia.person, state: "granted" },
  ]);
  expect(await entryOf(kp, "food")).toEqual({
    topic: "food",
    groups: [],
    individual: 1,
  });
  const folder = `${kp}memory/food/`;
  expect(await status(sessions.readerAgent, folder)).toBe(200);
  expect(
    await status(sessions.readerAgent, `${folder}${itemFileName(plain)}`),
  ).toBe(200);
  const directory = await readGrantDirectory(
    sessions.readerAgent.fetch,
    kp,
    agents.reader.webId,
    { asReader: true },
  );
  expect(directory.status === "ok" && directory.containers).toEqual([folder]);
});

test("an item that meets a rule stops the first reader until the owner decides, and nothing is readable meanwhile", async () => {
  const kp = await appFolder();
  const secret = await item(kp, "food", {
    sensitivity: "high",
    content: "An allergy.",
  });

  expect(await shareAdd(sessions.owner.fetch, target(kp))).toEqual({
    status: "decision-needed",
    items: [secret],
  });
  // The topic is on the list with its reader, so remember holds back
  // from now on; the reader reads nothing yet.
  expect(await entryOf(kp, "food")).toMatchObject({ individual: 1 });
  expect(await grantsOf(kp)).toMatchObject([{ state: "adding" }]);
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);

  // Decided without a terminal: kept private, then the same command again.
  expect(
    await keepPrivate(sessions.owner.fetch, {
      kp,
      topic: "food",
      identifier: secret,
    }),
  ).toEqual({ status: "moved" });
  expect(await shareAdd(sessions.owner.fetch, target(kp))).toMatchObject({
    status: "shared",
  });
  expect(
    await status(sessions.owner, `${kp}memory/private/${itemFileName(secret)}`),
  ).toBe(200);
  expect(
    await status(
      sessions.readerAgent,
      `${kp}memory/food/${itemFileName(secret)}`,
    ),
  ).toBe(404);
});

// A subject other than the owner is about another person (#203); the
// owner's own WebID as subject is not.
test("the review asks about an item whose subject is someone else, not about one whose subject is the owner", async () => {
  const kp = await appFolder();
  await item(kp, "food", {
    sensitivity: "low",
    content: "I cook on Sundays.",
    subject: accounts.owner.webId,
  });
  const other = await item(kp, "food", {
    sensitivity: "low",
    content: "Jonas cooks on Mondays.",
    subject: "https://pod.example/jonas/profile/card#me",
  });

  expect(await shareAdd(sessions.owner.fetch, target(kp))).toEqual({
    status: "decision-needed",
    items: [other],
  });
});

test("the owner's answers in the review release one item and keep another private", async () => {
  const kp = await appFolder();
  const released = await item(kp, "food", {
    sensitivity: "medium",
    content: "We meet at noon.",
    uncertainty: ["close-call"],
  });
  const kept = await item(kp, "food", {
    sensitivity: "high",
    content: "An allergy.",
    subject: "https://pod.example/jonas/profile/card#me",
  });
  const asked: string[] = [];
  const rules: Record<string, string[]> = {};

  const result = await shareAdd(sessions.owner.fetch, {
    ...target(kp),
    decide: (items) => {
      asked.push(...items.map((i) => i.identifier));
      for (const i of items) rules[i.identifier] = i.rules;
      return Promise.resolve(
        Object.fromEntries(
          items.map((i) => [
            i.identifier,
            i.identifier === released ? "release" : "keep-private",
          ]),
        ),
      );
    },
  });

  expect(result).toMatchObject({
    status: "shared",
    released: 1,
    keptPrivate: 1,
  });
  expect(asked.sort()).toEqual([released, kept].sort());
  // Each item names the rules of ADR-0014 it met (#150).
  expect(rules).toEqual({
    // An uncertain classification stored with the item (ADR-0059).
    [released]: ["sensitivity", "uncertain-classification"],
    [kept]: ["sensitivity", "about-other-person"],
  });
  expect(
    await status(
      sessions.readerAgent,
      `${kp}memory/food/${itemFileName(released)}`,
    ),
  ).toBe(200);
  expect(
    await status(sessions.owner, `${kp}memory/private/${itemFileName(kept)}`),
  ).toBe(200);
});

test("releaseItem marks an item released where it lies", async () => {
  const kp = await appFolder();
  const id = await item(kp, "food", {
    sensitivity: "high",
    content: "An allergy.",
  });
  expect(
    await releaseItem(sessions.owner.fetch, {
      kp,
      topic: "food",
      identifier: id,
    }),
  ).toEqual({ status: "released" });
  expect(await shareAdd(sessions.owner.fetch, target(kp))).toMatchObject({
    status: "shared",
  });
});

test("a later reader gets no review and raises the count", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  await item(kp, "food", { sensitivity: "high", content: "Arrived later." });

  expect(await shareAdd(sessions.owner.fetch, target(kp, bob))).toMatchObject({
    status: "shared",
    firstReader: false,
  });
  expect(await entryOf(kp, "food")).toMatchObject({ individual: 2 });
  expect(await status(sessions.member, `${kp}memory/food/`)).toBe(200);
});

test("removing the readers lowers the count, and the last one takes the topic off the list", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  await shareAdd(sessions.owner.fetch, target(kp, bob));

  expect(
    await shareRemove(sessions.owner.fetch, target(kp, bob)),
  ).toMatchObject({ status: "removed" });
  expect(await entryOf(kp, "food")).toMatchObject({ individual: 1 });
  expect(await status(sessions.member, `${kp}memory/food/`)).toBe(403);

  expect(await shareRemove(sessions.owner.fetch, target(kp))).toMatchObject({
    status: "removed",
  });
  expect(await entryOf(kp, "food")).toBeUndefined();
  expect(await grantsOf(kp)).toEqual([]);
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
  expect(
    await readGrantDirectory(sessions.owner.fetch, kp, agents.reader.webId),
  ).toEqual({ status: "none" });
});

// A fetch that fails, as a stopped run, at the first request `matches`
// picks; every other request goes through.
function stoppingAt(
  fetchFn: typeof fetch,
  matches: (method: string, url: string) => boolean,
): typeof fetch {
  let stopped = false;
  return (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? "GET";
    if (!stopped && matches(method, url)) {
      stopped = true;
      return Promise.reject(
        Object.assign(new TypeError("fetch failed"), {
          cause: new Error("stop"),
        }),
      );
    }
    return fetchFn(input, init);
  };
}

// Where a run stops: a factory, so that each test counts its own
// requests from the start of the run it stops.
type StopAt = () => (method: string, url: string) => boolean;
const put =
  (part: string): StopAt =>
  () =>
  (method, url) =>
    method === "PUT" && url.includes(part);
const deleting =
  (part: string): StopAt =>
  () =>
  (method, url) =>
    method === "DELETE" && url.includes(part);
const secondRecordPut: StopAt = () => {
  let records = 0;
  return (method, url) =>
    method === "PUT" && url.endsWith("owner/sharing.ttl") && ++records === 2;
};

test.each([
  [
    "after the grant entered the record",
    put("settings/shared-topics.ttl"),
    false,
  ],
  ["after the entry was written", put("memory/food/.acl"), false],
  ["after the ACL was written", put("grants/"), true],
  ["after the grant directory was written", secondRecordPut, true],
])(
  "an addition stopped %s is completed by running it again, counting the reader once",
  async (_, at, reads) => {
    const kp = await appFolder();
    const stopped = await shareAdd(
      stoppingAt(sessions.owner.fetch, at()),
      target(kp),
    );
    expect(stopped.status).not.toBe("shared");
    // At every stop the entry names at least the people the ACL grants.
    expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(
      reads ? 200 : 403,
    );
    if (reads)
      expect(await entryOf(kp, "food")).toMatchObject({ individual: 1 });

    expect(
      await shareAdd(sessions.owner.fetch, {
        ...target(kp),
        decide: noQuestions,
      }),
    ).toMatchObject({ status: "shared" });
    expect(await entryOf(kp, "food")).toMatchObject({ individual: 1 });
    expect(await grantsOf(kp)).toMatchObject([{ state: "granted" }]);
    expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(200);
  },
);

// The directory written, its ACL not: it names the topic already, but
// only the owner may read it.
test.each([
  [
    "kp share add",
    (fetchFn: typeof fetch, kp: string) =>
      shareAdd(fetchFn, { ...target(kp), decide: noQuestions }),
    { status: "shared" },
  ],
  [
    "any run",
    (fetchFn: typeof fetch, kp: string) =>
      completeStopped(fetchFn, { kp, owner: accounts.owner.webId }),
    { status: "done", completed: 1, stops: [] },
  ],
])(
  "an addition stopped before the grant directory's ACL gets it from %s, and the agent reads its directory",
  async (_, again, outcome) => {
    const kp = await appFolder();
    // With a reader before, any run completes the grant.
    await shareAdd(sessions.owner.fetch, target(kp, bob));
    // Stopped there twice: the second run finds the directory naming the
    // topic, and does not report it shared either.
    for (let run = 0; run < 2; run += 1)
      expect(
        await shareAdd(
          stoppingAt(sessions.owner.fetch, put(".ttl.acl")()),
          target(kp),
        ),
      ).toMatchObject({ status: "stopped", at: "grant-directory" });
    const asReader = () =>
      readGrantDirectory(sessions.readerAgent.fetch, kp, agents.reader.webId, {
        asReader: true,
      });
    expect(await asReader()).toEqual({ status: "none" });

    expect(await again(sessions.owner.fetch, kp)).toMatchObject(outcome);
    expect(await asReader()).toMatchObject({
      status: "ok",
      containers: [`${kp}memory/food/`],
    });
    expect(await grantsOf(kp)).toMatchObject([
      { state: "granted" },
      { state: "granted" },
    ]);
  },
);

test("a contact removed on another device while a missing directory ACL is written reads nothing after", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  await shareAdd(
    stoppingAt(sessions.owner.fetch, put(".ttl.acl")()),
    target(kp),
  );
  let removed = "";
  const racing: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (removed === "" && url.endsWith(".ttl.acl")) {
      removed = "under way";
      removed = (await shareRemove(sessions.owner.fetch, target(kp))).status;
    }
    return sessions.owner.fetch(input, init);
  };

  expect(await shareAdd(racing, target(kp))).toMatchObject({
    status: "stopped",
    reason: "review-changed",
  });
  expect(removed).toBe("removed");
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
  expect(
    await readGrantDirectory(sessions.owner.fetch, kp, agents.reader.webId),
  ).toEqual({ status: "none" });
});

test("a grant directory's ACL that is there, edited by hand, is left as it is", async () => {
  const kp = await appFolder();
  await shareAdd(
    stoppingAt(sessions.owner.fetch, secondRecordPut()),
    target(kp),
  );
  const directory = await grantDirectoryUrl(kp, agents.reader.webId);
  const body = `@prefix acl: <http://www.w3.org/ns/auth/acl#> .
<#owner> a acl:Authorization ; acl:agent <${accounts.owner.webId}> ;
  acl:accessTo <${directory}> ; acl:mode acl:Read, acl:Write, acl:Control .
<#reader> a acl:Authorization ; acl:agent <${agents.reader.webId}> ;
  acl:accessTo <${directory}> ; acl:mode acl:Read .`;
  const edited = await sessions.owner.fetch(`${directory}.acl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body,
  });
  await edited.body?.cancel();
  expect(edited.ok).toBe(true);
  const acl = async () =>
    (await sessions.owner.fetch(`${directory}.acl`)).text();
  const before = await acl();

  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp),
      decide: noQuestions,
    }),
  ).toMatchObject({ status: "shared" });
  expect(await acl()).toBe(before);
});

test("an addition stopped after the grant directory's ACL writes neither again", async () => {
  const kp = await appFolder();
  const stopped = await shareAdd(
    stoppingAt(sessions.owner.fetch, secondRecordPut()),
    target(kp),
  );
  expect(stopped).toMatchObject({ status: "stopped", at: "record" });

  const written: string[] = [];
  const watching: typeof fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (init?.method === "PUT") written.push(url);
    return sessions.owner.fetch(input, init);
  };
  expect(
    await shareAdd(watching, { ...target(kp), decide: noQuestions }),
  ).toMatchObject({ status: "shared" });
  expect(written).toContain(`${kp}owner/sharing.ttl`);
  expect(written.filter((url) => url.includes("/grants/"))).toEqual([]);
});

test.each([
  ["after the grant became removing", put("memory/food/.acl"), true],
  // The directory of the last container is deleted, not written.
  ["after the ACL was written", deleting("grants/"), false],
  [
    "after the grant directory was written",
    put("settings/shared-topics.ttl"),
    false,
  ],
  ["after the entry was set", secondRecordPut, false],
])(
  "a removal stopped %s is completed by any run, and the reader reads nothing after",
  async (_, at, reads) => {
    const kp = await appFolder();
    await shareAdd(sessions.owner.fetch, target(kp, bob));
    await shareAdd(sessions.owner.fetch, target(kp));

    const stopped = await shareRemove(
      stoppingAt(sessions.owner.fetch, at()),
      target(kp),
    );
    expect(stopped.status).not.toBe("removed");
    // The entry never names fewer people than read.
    expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(
      reads ? 200 : 403,
    );
    if (reads)
      expect(await entryOf(kp, "food")).toMatchObject({ individual: 2 });

    expect(
      await completeStopped(sessions.owner.fetch, {
        kp,
        owner: accounts.owner.webId,
      }),
    ).toMatchObject({ status: "done" });
    expect(await entryOf(kp, "food")).toMatchObject({ individual: 1 });
    expect(await grantsOf(kp)).toMatchObject([{ person: bob.person }]);
    expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
    expect(
      await readGrantDirectory(sessions.owner.fetch, kp, agents.reader.webId),
    ).toEqual({ status: "none" });
  },
);

test("removing a contact the record holds no grant for still takes them out of the ACL", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  // Bob entered by hand in the block for individual grants.
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  const record = await readSharingRecord(sessions.owner.fetch, kp);
  if (record.status !== "ok" || record.etag === null)
    throw new Error("no record");
  const { writeSharingRecord } = await import("./sharing.js");
  await writeSharingRecord(sessions.owner.fetch, {
    kp,
    grants: record.grants.filter((g) => g.person !== bob.person),
    basedOn: { etag: record.etag },
  });

  expect(
    await shareRemove(sessions.owner.fetch, target(kp, bob)),
  ).toMatchObject({ status: "removed", hadGrant: false });
  expect(await status(sessions.member, `${kp}memory/food/`)).toBe(403);
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(200);
});

// Something in the topic container that is no valid item: the review
// cannot judge it, so it fails closed (automated security review).
async function stray(kp: string, name: string, body: string, type: string) {
  const response = await sessions.owner.fetch(`${kp}memory/food/${name}`, {
    method: "PUT",
    headers: { "content-type": type },
    body,
  });
  await response.body?.cancel();
  expect(response.ok).toBe(true);
}

test.each([
  ["a file that is no item", "notes.txt", "a note", "text/plain"],
  [
    "an item that does not pass the checks",
    `${crypto.randomUUID()}.jsonld`,
    "{}",
    "application/ld+json",
  ],
])(
  "the first reader is stopped by %s, and nothing is readable",
  async (_, name, body, type) => {
    const kp = await appFolder();
    await stray(kp, name, body, type);
    expect(await shareAdd(sessions.owner.fetch, target(kp))).toMatchObject({
      status: "stopped",
      at: "review",
      reason: "not-an-item",
    });
    expect(await status(sessions.readerAgent, `${kp}memory/food/${name}`)).toBe(
      403,
    );
  },
);

test("what arrives in the topic after the ACL and is no item is moved away before the reader is granted", async () => {
  const kp = await appFolder();
  // Stopped after the ACL: the reader can already read the container.
  await shareAdd(
    stoppingAt(sessions.owner.fetch, put("grants/")()),
    target(kp),
  );
  await stray(kp, "late.txt", "arrived meanwhile", "text/plain");

  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp),
      decide: noQuestions,
    }),
  ).toMatchObject({ status: "shared", movedAway: 1 });
  expect(await status(sessions.readerAgent, `${kp}memory/food/late.txt`)).toBe(
    404,
  );
  expect(await status(sessions.owner, `${kp}memory/private/late.txt`)).toBe(
    200,
  );
});

// ---- second part of the tests, from the first review of this branch

// The owner's own session, to hand-edit an ACL as a person might.
async function patchAcl(kp: string, body: string, path = "memory/food/.acl") {
  const response = await sessions.owner.fetch(`${kp}${path}`, {
    method: "PATCH",
    headers: { "content-type": "text/n3" },
    body: `@prefix solid: <http://www.w3.org/ns/solid/terms#>. @prefix acl: <http://www.w3.org/ns/auth/acl#>. ${body}`,
  });
  await response.body?.cancel();
  expect(response.ok).toBe(true);
}

test("a removal takes the contact's agent out of #agents as well, where a hand edit put it", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  await shareAdd(sessions.owner.fetch, target(kp));
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:inserts { <#agents> acl:agent <${agents.reader.webId}>. }.`,
  );

  expect(await shareRemove(sessions.owner.fetch, target(kp))).toMatchObject({
    status: "removed",
  });
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
});

test("with a record that is not valid, a removal goes on from the ACL and an addition is refused", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  const broken = await sessions.owner.fetch(`${kp}owner/sharing.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: `@prefix kp: <https://knowledge-pods.example/vocab#> . <#x> kp:unknown "y" .`,
  });
  await broken.body?.cancel();
  expect(broken.ok).toBe(true);

  expect(await shareAdd(sessions.owner.fetch, target(kp, bob))).toMatchObject({
    status: "stopped",
    reason: "record-invalid",
  });
  expect(await shareRemove(sessions.owner.fetch, target(kp))).toMatchObject({
    status: "removed",
  });
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
});

test("with no record while an ACL grants a reader, no addition grants anything", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  const gone = await sessions.owner.fetch(`${kp}owner/sharing.ttl`, {
    method: "DELETE",
  });
  await gone.body?.cancel();

  expect(await shareAdd(sessions.owner.fetch, target(kp, bob))).toMatchObject({
    status: "stopped",
    reason: "record-missing",
  });
  expect(await status(sessions.member, `${kp}memory/food/`)).toBe(403);
});

test("a contact the ACL grants by hand, without a grant, gets the entry written", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:inserts { <#individual> acl:agent <${amelia.person}>, <${agents.reader.webId}>. }.`,
  );
  expect(await shareAdd(sessions.owner.fetch, target(kp))).toMatchObject({
    status: "shared",
  });
  expect(await entryOf(kp, "food")).toMatchObject({ individual: 2 });
});

test("any run does not add an agent a hand edit left out of the ACL", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  // A grant adding, and an ACL that names only the WebID.
  const record = await readSharingRecord(sessions.owner.fetch, kp);
  if (record.status !== "ok" || record.etag === null) throw new Error("record");
  await writeSharingRecord(sessions.owner.fetch, {
    kp,
    grants: [
      ...record.grants,
      {
        id: "g-hand",
        topic: "food",
        person: amelia.person,
        agents: amelia.agents,
        state: "adding",
      },
    ],
    basedOn: { etag: record.etag },
  });
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:inserts { <#individual> acl:agent <${amelia.person}>. }.`,
  );

  await completeStopped(sessions.owner.fetch, {
    kp,
    owner: accounts.owner.webId,
  });
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
});

test("any run completes a later reader stopped after the ACL write", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  await shareAdd(
    stoppingAt(sessions.owner.fetch, put("grants/")()),
    target(kp),
  );
  expect(
    await completeStopped(sessions.owner.fetch, {
      kp,
      owner: accounts.owner.webId,
    }),
  ).toMatchObject({ status: "done", completed: 1, reviewUnfinished: [] });
  expect(await grantsOf(kp)).toMatchObject([
    { state: "granted" },
    { state: "granted" },
  ]);
});

test("any run leaves a first reader stopped after the ACL write unfinished, after moving arrivals away", async () => {
  const kp = await appFolder();
  await shareAdd(
    stoppingAt(sessions.owner.fetch, put("grants/")()),
    target(kp),
  );
  const late = await item(kp, "food", {
    sensitivity: "high",
    content: "Late.",
  });

  expect(
    await completeStopped(sessions.owner.fetch, {
      kp,
      owner: accounts.owner.webId,
    }),
  ).toMatchObject({
    status: "done",
    reviewUnfinished: [{ topic: "food", person: amelia.person }],
  });
  expect(await grantsOf(kp)).toMatchObject([{ state: "adding" }]);
  expect(
    await status(
      sessions.readerAgent,
      `${kp}memory/food/${itemFileName(late)}`,
    ),
  ).toBe(404);
  // kp share add for the contact, in a terminal, completes it.
  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp),
      decide: noQuestions,
    }),
  ).toMatchObject({ status: "shared" });
  expect(await grantsOf(kp)).toMatchObject([{ state: "granted" }]);
});

test("a first reader stopped after the ACL write moves an item that meets a rule away as waiting, and without a terminal stays unfinished", async () => {
  const kp = await appFolder();
  await shareAdd(
    stoppingAt(sessions.owner.fetch, put("grants/")()),
    target(kp),
  );
  const late = await item(kp, "food", {
    sensitivity: "high",
    content: "Late.",
  });
  // Without a terminal: step 6, then review-unfinished (ADR-0054).
  expect(await shareAdd(sessions.owner.fetch, target(kp))).toMatchObject({
    status: "stopped",
    at: "review",
    reason: "review-unfinished",
  });
  expect(await grantsOf(kp)).toMatchObject([{ state: "adding" }]);
  // In a terminal the review runs again and completes it.
  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp),
      decide: noQuestions,
    }),
  ).toMatchObject({ status: "shared", firstReader: true });
  const moved = await sessions.owner.fetch(
    `${kp}memory/private/${itemFileName(late)}`,
  );
  expect(((await moved.json()) as { confirmation?: string }).confirmation).toBe(
    "waiting",
  );
});

test("declined items are moved before any item is released", async () => {
  const kp = await appFolder();
  const released = await item(kp, "food", {
    sensitivity: "medium",
    content: "Noon.",
  });
  const kept = await item(kp, "food", {
    sensitivity: "high",
    content: "Allergy.",
  });
  const order: string[] = [];
  const recording: typeof fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (init?.method === "PUT" && url.includes("/memory/")) order.push(url);
    return sessions.owner.fetch(input, init);
  };
  await shareAdd(recording, {
    ...target(kp),
    decide: () =>
      Promise.resolve({ [released]: "release", [kept]: "keep-private" }),
  });
  const privateAt = order.findIndex((u) => u.includes("/memory/private/"));
  const releaseAt = order.findIndex((u) =>
    u.endsWith(`/memory/food/${itemFileName(released)}`),
  );
  expect(privateAt).toBeGreaterThanOrEqual(0);
  expect(privateAt).toBeLessThan(releaseAt);
});

test("a review whose topic left the list meanwhile grants nothing", async () => {
  const kp = await appFolder();
  const id = await item(kp, "food", {
    sensitivity: "high",
    content: "Allergy.",
  });
  const result = await shareAdd(sessions.owner.fetch, {
    ...target(kp),
    decide: async () => {
      // Another device cancels the review while the owner answers.
      const list = await readSharedTopicsList(sessions.owner.fetch, kp);
      if (list.status !== "ok" || list.etag === null) throw new Error("list");
      await writeSharedTopicsList(sessions.owner.fetch, {
        kp,
        entries: [],
        basedOn: { etag: list.etag },
      });
      return { [id]: "release" };
    },
  });
  expect(result).toMatchObject({ status: "stopped", at: "review" });
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
});

test("an item already in private that differs is not overwritten, and the original stays", async () => {
  const kp = await appFolder();
  const id = await item(kp, "food", { sensitivity: "high", content: "New." });
  const other = await sessions.owner.fetch(
    `${kp}memory/private/${itemFileName(id)}`,
    {
      method: "PUT",
      headers: { "content-type": "application/ld+json" },
      body: JSON.stringify({ something: "else" }),
    },
  );
  await other.body?.cancel();
  expect(
    await keepPrivate(sessions.owner.fetch, {
      kp,
      topic: "food",
      identifier: id,
    }),
  ).toMatchObject({ status: "stopped", reason: "target-exists" });
  expect(
    await status(sessions.owner, `${kp}memory/food/${itemFileName(id)}`),
  ).toBe(200);
});

// ---- third part of the tests, from the second review of this branch

// A fetch that answers matching requests itself.
function answering(
  fetchFn: typeof fetch,
  matches: (method: string, url: string) => boolean,
  answer: () => Response,
): typeof fetch {
  return (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (matches(init?.method ?? "GET", url)) return Promise.resolve(answer());
    return fetchFn(input, init);
  };
}

async function aclText(kp: string, topic = "food"): Promise<string> {
  const response = await sessions.owner.fetch(`${kp}memory/${topic}/.acl`, {
    headers: { accept: "text/turtle" },
  });
  return response.ok ? response.text() : `(${response.status})`;
}

// Every agent and class the topic's ACL names, as absolute addresses:
// the ACL writes them relative to itself.
async function aclNames(kp: string, topic = "food"): Promise<string[]> {
  const url = `${kp}memory/${topic}/.acl`;
  return new Parser({ baseIRI: url })
    .parse(await aclText(kp, topic))
    .filter((q) => /#(agent|agentClass)$/.test(q.predicate.value))
    .map((q) => q.object.value);
}

async function deleteAcl(kp: string, topic = "food") {
  const gone = await sessions.owner.fetch(`${kp}memory/${topic}/.acl`, {
    method: "DELETE",
  });
  await gone.body?.cancel();
  expect(gone.ok).toBe(true);
}

// An agent nobody can read the document of.
const nowhere = `${base}nobody/knowledge-pods/agents/default#id`;

test("a sole reader whose ACL was lost is added again through the review", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  await deleteAcl(kp);
  const secret = await item(kp, "food", {
    sensitivity: "high",
    content: "Later.",
  });

  expect(await shareAdd(sessions.owner.fetch, target(kp))).toEqual({
    status: "decision-needed",
    items: [secret],
  });
  expect(await grantsOf(kp)).toMatchObject([{ state: "adding" }]);
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
});

test("a granted contact whose agent the ACL lost is a replacement not finished, and nothing is written", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:deletes { <#individual> acl:agent <${agents.reader.webId}>. }.`,
  );
  const before = await aclText(kp);

  expect(await shareAdd(sessions.owner.fetch, target(kp))).toMatchObject({
    status: "stopped",
    reason: "replacement-unfinished",
  });
  expect(await aclText(kp)).toBe(before);
});

test("an addition to a topic whose ACL is missing runs the review, although another grant is granted", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  await deleteAcl(kp);
  const secret = await item(kp, "food", {
    sensitivity: "high",
    content: "Allergy.",
  });

  expect(await shareAdd(sessions.owner.fetch, target(kp))).toEqual({
    status: "decision-needed",
    items: [secret],
  });
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
});

test("any run sets the grants of a missing ACL back to adding and takes the topic out of their directories", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  await deleteAcl(kp);

  expect(
    await completeStopped(sessions.owner.fetch, {
      kp,
      owner: accounts.owner.webId,
    }),
  ).toMatchObject({
    status: "done",
    additionUnfinished: [{ topic: "food", person: amelia.person }],
  });
  expect(await grantsOf(kp)).toMatchObject([{ state: "adding" }]);
  expect(await entryOf(kp, "food")).toMatchObject({ individual: 1 });
  const directory = await readGrantDirectory(
    sessions.owner.fetch,
    kp,
    agents.reader.webId,
  );
  expect(directory.status === "ok" ? directory.containers : []).toEqual([]);
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);

  // kp share add for the contact completes it, through the review.
  expect(await shareAdd(sessions.owner.fetch, target(kp))).toMatchObject({
    status: "shared",
    firstReader: true,
  });
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(200);
});

test("a missing ACL stopped after the grants became adding is completed by the next run", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  await deleteAcl(kp);
  const options = { kp, owner: accounts.owner.webId };

  expect(
    await completeStopped(
      stoppingAt(sessions.owner.fetch, deleting("grants/")()),
      options,
    ),
  ).toMatchObject({ status: "done", stops: [{ topic: "food" }] });
  expect(await grantsOf(kp)).toMatchObject([{ state: "adding" }]);

  await completeStopped(sessions.owner.fetch, options);
  const directory = await readGrantDirectory(
    sessions.owner.fetch,
    kp,
    agents.reader.webId,
  );
  expect(directory.status === "ok" ? directory.containers : []).toEqual([]);
});

test.each([
  ["in #owner", `<#owner> acl:agent <${accounts.member.webId}>.`],
  [
    "in a block of its own",
    `<#carol> a acl:Authorization; acl:agent <${accounts.member.webId}>; acl:accessTo <./>; acl:default <./>; acl:mode acl:Read.`,
  ],
])(
  "a removal takes the contact out of the ACL when a hand edit put them %s",
  async (_, inserted) => {
    const kp = await appFolder();
    await shareAdd(sessions.owner.fetch, target(kp));
    await shareAdd(sessions.owner.fetch, target(kp, bob));
    await patchAcl(
      kp,
      `_:p a solid:InsertDeletePatch; solid:inserts { ${inserted} }.`,
    );

    expect(
      await shareRemove(sessions.owner.fetch, target(kp, bob)),
    ).toMatchObject({ status: "removed" });
    expect(await status(sessions.member, `${kp}memory/food/`)).toBe(403);
    expect(await aclNames(kp)).not.toContain(accounts.member.webId);
  },
);

test("a class of readers in the ACL makes the entry 'readers not known', and the class stays", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  await patchAcl(
    kp,
    `@prefix foaf: <http://xmlns.com/foaf/0.1/>. _:p a solid:InsertDeletePatch; solid:inserts { <#individual> acl:agentClass foaf:Agent. }.`,
  );

  expect(await shareAdd(sessions.owner.fetch, target(kp))).toMatchObject({
    status: "shared",
  });
  expect(await entryOf(kp, "food")).toMatchObject({ individual: null });
  expect(await aclNames(kp)).toContain("http://xmlns.com/foaf/0.1/Agent");

  // Taking every reader away keeps the topic on the list: the class reads.
  await shareRemove(sessions.owner.fetch, target(kp));
  await shareRemove(sessions.owner.fetch, target(kp, bob));
  expect(await entryOf(kp, "food")).toMatchObject({ individual: null });
});

test("an agent in the topic's #agents that is none of the owner's makes the entry 'readers not known'", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:inserts { <#agents> acl:agent <${nowhere}>. }.`,
  );

  await shareAdd(sessions.owner.fetch, target(kp));
  expect(await entryOf(kp, "food")).toMatchObject({ individual: null });
});

test("a topic ACL that is no Turtle stops the run instead of reading as no readers", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  const garbled = answering(
    sessions.owner.fetch,
    (method, url) => method === "GET" && url.endsWith("/memory/food/.acl"),
    () =>
      new Response("<<< no turtle", {
        headers: { "content-type": "text/turtle", etag: '"x"' },
      }),
  );

  expect(await shareRemove(garbled, target(kp, bob))).toMatchObject({
    status: "stopped",
    reason: "acl-invalid",
  });
});

test("a removal takes out an agent whose document names the contact, though no grant names it", async () => {
  const kp = await appFolder();
  const person = { person: amelia.person, agents: [] };
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  await shareAdd(sessions.owner.fetch, target(kp, person));
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:inserts { <#individual> acl:agent <${agents.reader.webId}>. }.`,
  );

  expect(
    await shareRemove(sessions.owner.fetch, target(kp, person)),
  ).toMatchObject({ status: "removed", agentNotChecked: [] });
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
});

test("a removal takes out an agent no grant names whose document cannot be read, and reports it", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:inserts { <#individual> acl:agent <${nowhere}>, <mailto:someone@example.test>. }.`,
  );

  expect(
    await shareRemove(sessions.owner.fetch, target(kp, bob)),
  ).toMatchObject({
    status: "removed",
    agentNotChecked: ["mailto:someone@example.test", nowhere].sort(),
  });
  const names = await aclNames(kp);
  expect(names).not.toContain(nowhere);
  expect(names).not.toContain("mailto:someone@example.test");
  expect(names).toContain(agents.reader.webId);
});

test("a sharing record that cannot be read stops no removal", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  await shareAdd(sessions.owner.fetch, target(kp));
  const unreadable = answering(
    sessions.owner.fetch,
    (method, url) => method === "GET" && url.endsWith("/owner/sharing.ttl"),
    () => new Response("", { status: 500 }),
  );

  expect(await shareRemove(unreadable, target(kp))).toMatchObject({
    status: "removed",
  });
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
  expect(await status(sessions.member, `${kp}memory/food/`)).toBe(200);
  expect(await entryOf(kp, "food")).toMatchObject({ individual: null });
});

test("any run completes the other grants when one of them cannot be completed", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp, amelia, "food"));
  await shareAdd(sessions.owner.fetch, target(kp, amelia, "work"));
  const record = await readSharingRecord(sessions.owner.fetch, kp);
  if (record.status !== "ok" || record.etag === null) throw new Error("record");
  await writeSharingRecord(sessions.owner.fetch, {
    kp,
    grants: record.grants.map((g) => ({ ...g, state: "removing" as const })),
    basedOn: { etag: record.etag },
  });
  const failing = answering(
    sessions.owner.fetch,
    (method, url) => method === "GET" && url.endsWith("/memory/food/.acl"),
    () => new Response("", { status: 500 }),
  );

  expect(
    await completeStopped(failing, { kp, owner: accounts.owner.webId }),
  ).toMatchObject({
    status: "done",
    completed: 1,
    stops: [{ topic: "food", person: amelia.person }],
  });
  expect(await status(sessions.readerAgent, `${kp}memory/work/`)).toBe(403);
});

test("any run leaves out a grant the command itself removes", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  await shareAdd(
    stoppingAt(sessions.owner.fetch, put("grants/")()),
    target(kp),
  );

  expect(
    await completeStopped(sessions.owner.fetch, {
      kp,
      owner: accounts.owner.webId,
      except: [{ topic: "food", person: amelia.person }],
    }),
  ).toMatchObject({ status: "done", completed: 0 });
  expect(
    (await grantsOf(kp)).find((g) => g.person === amelia.person),
  ).toMatchObject({ state: "adding" });
});

test("an item in the topic that the listing cannot name stops the review", async () => {
  const kp = await appFolder();
  const hidden = await sessions.owner.fetch(`${kp}memory/food/a%2Fb.jsonld`, {
    method: "PUT",
    headers: { "content-type": "application/ld+json" },
    body: "{}",
  });
  await hidden.body?.cancel();
  expect(hidden.ok).toBe(true);

  expect(await shareAdd(sessions.owner.fetch, target(kp))).toMatchObject({
    status: "stopped",
    at: "review",
    reason: "not-an-item",
  });
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
});

test("the owner as a contact is refused before anything is written", async () => {
  const kp = await appFolder();
  await expect(
    shareAdd(sessions.owner.fetch, {
      ...target(kp),
      contact: { person: accounts.owner.webId, agents: [] },
    }),
  ).rejects.toThrow(TypeError);
  expect(await grantsOf(kp)).toEqual([]);
});

test("a decision that is neither release nor keep-private leaves the item open", async () => {
  const kp = await appFolder();
  const id = await item(kp, "food", { sensitivity: "high", content: "Hm." });

  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp),
      decide: () =>
        Promise.resolve({ [id]: "maybe" } as unknown as Record<
          string,
          "release"
        >),
    }),
  ).toEqual({ status: "decision-needed", items: [id] });
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
});

test("a grant directory refused twice reports changed-elsewhere", async () => {
  const kp = await appFolder();
  const refusing = answering(
    sessions.owner.fetch,
    (method, url) => method === "PUT" && url.includes("/grants/"),
    () => new Response("", { status: 412 }),
  );

  expect(await shareAdd(refusing, target(kp))).toMatchObject({
    status: "stopped",
    at: "grant-directory",
    reason: "changed-elsewhere",
  });
});

test("with a record that is not valid, a removal leaves the entry 'readers not known' while others read", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  await shareAdd(sessions.owner.fetch, target(kp));
  const broken = await sessions.owner.fetch(`${kp}owner/sharing.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: `@prefix kp: <https://knowledge-pods.example/vocab#> . <#x> kp:unknown "y" .`,
  });
  await broken.body?.cancel();
  expect(broken.ok).toBe(true);

  expect(await shareRemove(sessions.owner.fetch, target(kp))).toMatchObject({
    status: "removed",
  });
  expect(await entryOf(kp, "food")).toMatchObject({ individual: null });
  expect(await status(sessions.member, `${kp}memory/food/`)).toBe(200);
});

// ---- fourth part of the tests, from the third review of this branch

test("an agent document that never answers does not hold up a removal", async () => {
  const waiting: { destroy: () => void }[] = [];
  const silent = await localServer((_, response) => {
    waiting.push(response);
  });
  try {
    const kp = await appFolder();
    await shareAdd(sessions.owner.fetch, target(kp));
    await shareAdd(sessions.owner.fetch, target(kp, bob));
    const stalled = `${silent.url}agents/default#id`;
    await patchAcl(
      kp,
      `_:p a solid:InsertDeletePatch; solid:inserts { <#individual> acl:agent <${stalled}>. }.`,
    );

    const started = Date.now();
    expect(
      await shareRemove(sessions.owner.fetch, target(kp, bob)),
    ).toMatchObject({ status: "removed", agentNotChecked: [stalled] });
    expect(Date.now() - started).toBeLessThan(15_000);
    expect(await status(sessions.member, `${kp}memory/food/`)).toBe(403);
  } finally {
    for (const response of waiting) response.destroy();
    await silent.close();
  }
});

test("a hand edit that names an origin does not let a first reader skip the review", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:inserts { <#owner> acl:origin <https://app.example>. }.`,
  );
  await shareRemove(sessions.owner.fetch, target(kp, bob));
  const secret = await item(kp, "food", {
    sensitivity: "high",
    content: "Allergy.",
  });

  expect(await shareAdd(sessions.owner.fetch, target(kp))).toEqual({
    status: "decision-needed",
    items: [secret],
  });
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
});

test.each([
  ["grants more than Read", `<#individual> acl:mode acl:Write.`],
  [
    "is not the only block with Control",
    `<#more> a acl:Authorization; acl:agent <${agents.owner.webId}>; acl:accessTo <./>; acl:default <./>; acl:mode acl:Control.`,
  ],
])(
  "an addition is refused where the ACL %s, and nothing is granted",
  async (_, inserted) => {
    const kp = await appFolder();
    await shareAdd(sessions.owner.fetch, target(kp, bob));
    await patchAcl(
      kp,
      `_:p a solid:InsertDeletePatch; solid:inserts { ${inserted} }.`,
    );

    expect(await shareAdd(sessions.owner.fetch, target(kp))).toMatchObject({
      status: "stopped",
      at: "acl",
      reason: "individual-block-differs",
    });
    expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
  },
);

test("with a record that cannot be read, a removal keeps an agent it cannot check, and says the grant is not known", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:inserts { <#individual> acl:agent <${nowhere}>. }.`,
  );
  const unreadable = answering(
    sessions.owner.fetch,
    (method, url) => method === "GET" && url.endsWith("/owner/sharing.ttl"),
    () => new Response("", { status: 500 }),
  );

  expect(await shareRemove(unreadable, target(kp))).toMatchObject({
    status: "removed",
    hadGrant: null,
    agentNotChecked: [nowhere],
  });
  expect(await aclNames(kp)).toContain(nowhere);
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
});

test("an agent whose document names the contact stays where another grant names it", async () => {
  const kp = await appFolder();
  const person = { person: amelia.person, agents: [] };
  // Bob's grant names the agent; its document names Amelia.
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  const record = await readSharingRecord(sessions.owner.fetch, kp);
  if (record.status !== "ok" || record.etag === null) throw new Error("record");
  await writeSharingRecord(sessions.owner.fetch, {
    kp,
    grants: record.grants.map((g) => ({ ...g, agents: [agents.reader.webId] })),
    basedOn: { etag: record.etag },
  });
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:inserts { <#individual> acl:agent <${agents.reader.webId}>. }.`,
  );
  await shareAdd(sessions.owner.fetch, target(kp, person));

  expect(
    await shareRemove(sessions.owner.fetch, target(kp, person)),
  ).toMatchObject({ status: "removed" });
  expect(await aclNames(kp)).toContain(agents.reader.webId);
});

test("a topic that inherits a reader from memory/.acl stays on the list with readers not known", async () => {
  const kp = await appFolder();
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:inserts { <#extra> a acl:Authorization; acl:agent <${accounts.member.webId}>; acl:accessTo <./>; acl:default <./>; acl:mode acl:Read. }.`,
    "memory/.acl",
  );
  await shareAdd(sessions.owner.fetch, target(kp));
  expect(await entryOf(kp, "food")).toMatchObject({ individual: null });

  await shareRemove(sessions.owner.fetch, target(kp));
  expect(await entryOf(kp, "food")).toMatchObject({ individual: null });
});

test("any run reports what its removals could not check, and a record that is not valid stops no run", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:inserts { <#individual> acl:agent <${nowhere}>. }.`,
  );
  await shareRemove(
    stoppingAt(sessions.owner.fetch, put("memory/food/.acl")()),
    target(kp, bob),
  );
  const options = { kp, owner: accounts.owner.webId };
  expect(await completeStopped(sessions.owner.fetch, options)).toMatchObject({
    status: "done",
    completed: 1,
    agentNotChecked: [nowhere],
  });

  const broken = await sessions.owner.fetch(`${kp}owner/sharing.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: `@prefix kp: <https://knowledge-pods.example/vocab#> . <#x> kp:unknown "y" .`,
  });
  await broken.body?.cancel();
  expect(broken.ok).toBe(true);
  expect(await completeStopped(sessions.owner.fetch, options)).toMatchObject({
    status: "done",
    recordUnusable: true,
  });
});

test("a contact hand-added to #owner makes the entry 'readers not known'", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:inserts { <#owner> acl:agent <${amelia.person}>. }.`,
  );
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  expect(await entryOf(kp, "food")).toMatchObject({ individual: null });
});

test("an ACL with a blank node is confirmed when read back", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  const extra = await sessions.owner.fetch(`${kp}memory/food/.acl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: `${await aclText(kp)}\n[] a <http://www.w3.org/ns/auth/acl#Authorization>; <http://www.w3.org/ns/auth/acl#agent> <${accounts.member.webId}>; <http://www.w3.org/ns/auth/acl#accessTo> <./>; <http://www.w3.org/ns/auth/acl#mode> <http://www.w3.org/ns/auth/acl#Read>.`,
  });
  await extra.body?.cancel();
  expect(extra.ok).toBe(true);

  expect(await shareRemove(sessions.owner.fetch, target(kp))).toMatchObject({
    status: "removed",
  });
});

test.each([
  ["after the grant became removing", put("owner/sharing.ttl")],
  ["after the topic left the list", put("shared-topics.ttl")],
  ["after the entry, before the grant left", secondRecordPut],
])(
  "a removal in a review not finished, stopped %s, then run again, ends the review",
  async (_, stopAt) => {
    const kp = await appFolder();
    await item(kp, "food", { sensitivity: "high", content: "Allergy." });
    expect(await shareAdd(sessions.owner.fetch, target(kp))).toMatchObject({
      status: "decision-needed",
    });

    await shareRemove(stoppingAt(sessions.owner.fetch, stopAt()), target(kp));
    expect(await shareRemove(sessions.owner.fetch, target(kp))).toMatchObject({
      status: "removed",
    });
    expect(await entryOf(kp, "food")).toBeUndefined();
    expect(await grantsOf(kp)).toEqual([]);
  },
);

test("a topic ACL that is still there after its deletion is not taken for deleted", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  const acl = `${kp}memory/food/.acl`;
  let deleted = false;
  const lingering: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? "GET";
    if (method === "DELETE" && url === acl) {
      deleted = true;
      return new Response(null, { status: 205 });
    }
    return sessions.owner.fetch(input, init);
  };

  expect(await shareRemove(lingering, target(kp))).toMatchObject({
    status: "stopped",
    at: "acl",
  });
  expect(deleted).toBe(true);
  expect(await entryOf(kp, "food")).toMatchObject({ individual: 1 });
});

// ---- fifth part of the tests, from the fourth review of this branch

test("a removal from a topic without an ACL of its own leaves what memory/.acl grants, and the topic on the list", async () => {
  const kp = await appFolder();
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:inserts { <#extra> a acl:Authorization; acl:agent <${nowhere}>; acl:accessTo <./>; acl:default <./>; acl:mode acl:Read. }.`,
    "memory/.acl",
  );
  await item(kp, "food", { sensitivity: "high", content: "Allergy." });
  expect(await shareAdd(sessions.owner.fetch, target(kp))).toMatchObject({
    status: "decision-needed",
  });

  expect(await shareRemove(sessions.owner.fetch, target(kp))).toMatchObject({
    status: "removed",
    agentNotChecked: [],
  });
  expect(await entryOf(kp, "food")).toMatchObject({ individual: null });
});

test("an addition whose ACL grants the WebID but not every agent moves arrivals away before it is reported", async () => {
  const kp = await appFolder();
  await shareAdd(
    stoppingAt(sessions.owner.fetch, put("grants/")()),
    target(kp),
  );
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:deletes { <#individual> acl:agent <${agents.reader.webId}>. }.`,
  );
  const late = await item(kp, "food", {
    sensitivity: "high",
    content: "Late.",
  });

  expect(
    await completeStopped(sessions.owner.fetch, {
      kp,
      owner: accounts.owner.webId,
    }),
  ).toMatchObject({
    additionUnfinished: [{ topic: "food", person: amelia.person }],
  });
  expect(
    await status(sessions.owner, `${kp}memory/private/${itemFileName(late)}`),
  ).toBe(200);
});

test.each([["private"], ["../settings"]])(
  "an item address with the topic %s is refused, and nothing is moved",
  async (topic) => {
    const kp = await appFolder();
    const id = await item(kp, "food", { sensitivity: "high", content: "X." });
    await expect(
      keepPrivate(sessions.owner.fetch, { kp, topic, identifier: id }),
    ).rejects.toThrow(TypeError);
    await expect(
      releaseItem(sessions.owner.fetch, { kp, topic, identifier: id }),
    ).rejects.toThrow(TypeError);
    expect(
      await status(sessions.owner, `${kp}memory/food/${itemFileName(id)}`),
    ).toBe(200);
  },
);

test("a removal leaves the grant directory of an agent another contact's grant names", async () => {
  const kp = await appFolder();
  const bobWithAgent = { person: bob.person, agents: [agents.reader.webId] };
  await shareAdd(sessions.owner.fetch, target(kp, bobWithAgent, "work"));
  const person = { person: amelia.person, agents: [] };
  await shareAdd(sessions.owner.fetch, target(kp, person));
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:inserts { <#individual> acl:agent <${agents.reader.webId}>. }.`,
  );

  // A hand edit, or a stop elsewhere, left food in Bob's agent's
  // directory as well.
  const before = await readGrantDirectory(
    sessions.owner.fetch,
    kp,
    agents.reader.webId,
  );
  if (before.status !== "ok" || before.etag === null) throw new Error("dir");
  expect(
    await writeGrantDirectory(sessions.owner.fetch, {
      kp,
      owner: accounts.owner.webId,
      agent: agents.reader.webId,
      person: bob.person,
      containers: [`${kp}memory/work/`, `${kp}memory/food/`],
      basedOn: { etag: before.etag },
    }),
  ).toMatchObject({ status: "written" });

  await shareRemove(sessions.owner.fetch, target(kp, person));
  // Still Bob's to read: nobody made Amelia its reader.
  const directory = await readGrantDirectory(
    sessions.member.fetch,
    kp,
    agents.reader.webId,
    { asReader: true },
  );
  expect(directory.status).toBe("ok");
});

test("an addition is refused where another block names the contact's agent already", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:inserts { <#agents> acl:agent <${agents.reader.webId}>. }.`,
  );

  expect(await shareAdd(sessions.owner.fetch, target(kp))).toMatchObject({
    status: "stopped",
    at: "acl",
    reason: "individual-block-differs",
  });
});

test("a grant in the record that names the owner stops no other removal of any run", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  const record = await readSharingRecord(sessions.owner.fetch, kp);
  if (record.status !== "ok" || record.etag === null) throw new Error("record");
  await writeSharingRecord(sessions.owner.fetch, {
    kp,
    grants: [
      {
        id: "g-0",
        topic: "food",
        person: accounts.owner.webId,
        agents: [],
        state: "removing",
      },
      ...record.grants.map((g) => ({ ...g, state: "removing" as const })),
    ],
    basedOn: { etag: record.etag },
  });

  const done = await completeStopped(sessions.owner.fetch, {
    kp,
    owner: accounts.owner.webId,
  });
  expect(done).toMatchObject({
    status: "done",
    completed: 1,
    stops: [{ topic: "food", person: accounts.owner.webId }],
  });
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
});

// ---- sixth part of the tests, from the fifth review of this branch

test("kp share add for a first reader whose WebID reads already moves arrivals away before it asks", async () => {
  const kp = await appFolder();
  await shareAdd(
    stoppingAt(sessions.owner.fetch, put("grants/")()),
    target(kp),
  );
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:deletes { <#individual> acl:agent <${agents.reader.webId}>. }.`,
  );
  const late = await item(kp, "food", {
    sensitivity: "high",
    content: "Late.",
  });

  expect(await shareAdd(sessions.owner.fetch, target(kp))).toMatchObject({
    status: "shared",
  });
  expect(
    await status(sessions.owner, `${kp}memory/private/${itemFileName(late)}`),
  ).toBe(200);
});

test("a step 6 that cannot move what arrived takes the reader back out of the ACL", async () => {
  const kp = await appFolder();
  await shareAdd(
    stoppingAt(sessions.owner.fetch, put("grants/")()),
    target(kp),
  );
  await stray(kp, "late.bin", "\u0000\u0001", "application/octet-stream");

  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp),
      decide: noQuestions,
    }),
  ).toMatchObject({ status: "stopped", reason: "not-an-item" });
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
  expect(await grantsOf(kp)).toMatchObject([{ state: "adding" }]);
});

test("a removal says when the contact still reads through memory/.acl", async () => {
  const kp = await appFolder();
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:inserts { <#extra> a acl:Authorization; acl:agent <${amelia.person}>; acl:accessTo <./>; acl:default <./>; acl:mode acl:Read. }.`,
    "memory/.acl",
  );
  await item(kp, "food", { sensitivity: "high", content: "Allergy." });
  await shareAdd(sessions.owner.fetch, target(kp));

  expect(await shareRemove(sessions.owner.fetch, target(kp))).toMatchObject({
    status: "removed",
    stillReads: true,
  });
});

test("a grant a removal on another device took meanwhile does not become granted again", async () => {
  const kp = await appFolder();
  let taken = false;
  const racing: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!taken && init?.method === "PUT" && url.includes("/grants/")) {
      taken = true;
      const record = await readSharingRecord(sessions.owner.fetch, kp);
      if (record.status !== "ok" || record.etag === null)
        throw new Error("record");
      await writeSharingRecord(sessions.owner.fetch, {
        kp,
        grants: record.grants.map((g) => ({
          ...g,
          state: "removing" as const,
        })),
        basedOn: { etag: record.etag },
      });
    }
    return sessions.owner.fetch(input, init);
  };

  expect(await shareAdd(racing, target(kp))).toMatchObject({
    status: "stopped",
    reason: "review-changed",
  });
  expect(await grantsOf(kp)).toMatchObject([{ state: "removing" }]);
  // Its ACL write is taken back: the removal it met may be past step 2.
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
});

test("a grant a removal on another device finished meanwhile leaves the contact out of the ACL", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp, bob));
  let taken = false;
  const racing: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!taken && init?.method === "PUT" && url.includes("/grants/")) {
      taken = true;
      const record = await readSharingRecord(sessions.owner.fetch, kp);
      if (record.status !== "ok" || record.etag === null)
        throw new Error("record");
      await writeSharingRecord(sessions.owner.fetch, {
        kp,
        grants: record.grants.filter((g) => g.person !== amelia.person),
        basedOn: { etag: record.etag },
      });
    }
    return sessions.owner.fetch(input, init);
  };

  expect(await shareAdd(racing, target(kp))).toMatchObject({
    status: "stopped",
    reason: "review-changed",
  });
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
  expect(await status(sessions.member, `${kp}memory/food/`)).toBe(200);
});

test("a removal whose record cannot be written takes the contact out of the ACL and says the record is behind", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  const refusing = answering(
    sessions.owner.fetch,
    (method, url) => method === "PUT" && url.endsWith("/owner/sharing.ttl"),
    () => new Response("", { status: 403 }),
  );

  expect(
    await shareRemove(refusing, {
      ...target(kp),
      contact: { person: amelia.person, agents: [] },
    }),
  ).toMatchObject({ status: "stopped", at: "record" });
  expect(await aclNames(kp).catch(() => [])).not.toContain(agents.reader.webId);
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
});

test("any run reports a grant it cannot set to adding, and goes on", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  await deleteAcl(kp);
  const refusing = answering(
    sessions.owner.fetch,
    (method, url) => method === "PUT" && url.endsWith("/owner/sharing.ttl"),
    () => new Response("", { status: 403 }),
  );

  expect(
    await completeStopped(refusing, { kp, owner: accounts.owner.webId }),
  ).toMatchObject({
    status: "done",
    stops: [{ topic: "food", person: amelia.person }],
  });
});

test("any run leaves the grant directory of an agent the ACL still grants", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:deletes { <#individual> acl:agent <${amelia.person}>. }.`,
  );

  await completeStopped(sessions.owner.fetch, {
    kp,
    owner: accounts.owner.webId,
  });
  const directory = await readGrantDirectory(
    sessions.owner.fetch,
    kp,
    agents.reader.webId,
  );
  expect(directory.status === "ok" && directory.containers).toEqual([
    `${kp}memory/food/`,
  ]);
});

// ---- from Amelia's review of #193

test("a step 6 that fails, and a withdrawal that fails too, says the contact still reads", async () => {
  const kp = await appFolder();
  await shareAdd(
    stoppingAt(sessions.owner.fetch, put("grants/")()),
    target(kp),
  );
  await stray(kp, "late.bin", "\u0000\u0001", "application/octet-stream");
  const refusing = answering(
    sessions.owner.fetch,
    (method, url) =>
      (method === "PUT" || method === "DELETE") &&
      url.endsWith("/memory/food/.acl"),
    () => new Response("", { status: 403 }),
  );

  expect(
    await shareAdd(refusing, { ...target(kp), decide: noQuestions }),
  ).toMatchObject({ status: "stopped", reason: "withdraw-failed" });
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(200);
});

// ---- ADR-0030: no item a reader may read names its source

test("before a topic gets its first reader, no item in it names its source any more", async () => {
  const kp = await appFolder();
  const plain = await item(kp, "food", {
    sensitivity: "low",
    content: "We cook on Sundays.",
    derivedFrom: "https://pod.example/lukas/notes/therapy.md",
  });
  const decided = await item(kp, "food", {
    sensitivity: "high",
    content: "An allergy.",
    derivedFrom: "https://pod.example/lukas/notes/doctor.md",
  });

  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp),
      decide: () => Promise.resolve({ [decided]: "release" }),
    }),
  ).toMatchObject({ status: "shared" });
  for (const id of [plain, decided]) {
    const read = await sessions.readerAgent.fetch(
      `${kp}memory/food/${itemFileName(id)}`,
    );
    const body = (await read.json()) as Record<string, unknown>;
    expect(body["prov:wasDerivedFrom"]).toBeUndefined();
    expect(body.content).toBeDefined();
  }
});

// ---- A first reader out of doubt, stopped and run again

test("a review run out of doubt that stopped is run again, although its first step put the topic on the list", async () => {
  const kp = await appFolder();
  expect(await shareAdd(sessions.owner.fetch, target(kp))).toMatchObject({
    status: "shared",
  });
  // The topic is off the list (a stopped run, a hand edit), so the memory
  // server held back nothing that arrived meanwhile.
  const list = await readSharedTopicsList(sessions.owner.fetch, kp);
  if (list.status !== "ok" || list.etag === null) throw new Error("list");
  await writeSharedTopicsList(sessions.owner.fetch, {
    kp,
    entries: [],
    basedOn: { etag: list.etag },
  });
  const secret = await item(kp, "food", {
    sensitivity: "high",
    content: "An allergy.",
  });

  // Without a terminal: Bob is a first reader, the review enters the
  // topic and stops for the owner's decision.
  expect(await shareAdd(sessions.owner.fetch, target(kp, bob))).toEqual({
    status: "decision-needed",
    items: [secret],
  });
  // Run again without deciding: the list now names the topic and Amelia
  // reads, but Bob's grant is still `adding` and the ACL grants him
  // nothing, so the review runs again instead of granting him.
  expect(await shareAdd(sessions.owner.fetch, target(kp, bob))).toEqual({
    status: "decision-needed",
    items: [secret],
  });
  expect(await status(sessions.member, `${kp}memory/food/`)).toBe(403);
});

// ---- from the agent review before Amelia's second review of #193

test("a contact whose agent another grant of the topic names already is refused, and nothing is written", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  // Bob claims Amelia's agent: a removal of either would take it from both.
  const claiming = { person: bob.person, agents: [agents.reader.webId] };

  expect(
    await shareAdd(sessions.owner.fetch, target(kp, claiming)),
  ).toMatchObject({
    status: "stopped",
    at: "record",
    reason: "agent-of-another-grant",
  });
  expect(await grantsOf(kp)).toMatchObject([{ person: amelia.person }]);
  expect(await entryOf(kp, "food")).toMatchObject({ individual: 1 });
  expect(await status(sessions.member, `${kp}memory/food/`)).toBe(403);
});

// Sets every grant of the record to `state` while the run writes its
// first grant directory (step 4), as a run on another device would.
function racingTo(kp: string, state: "removing" | "granted"): typeof fetch {
  let taken = false;
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!taken && init?.method === "PUT" && url.includes("/grants/")) {
      taken = true;
      const record = await readSharingRecord(sessions.owner.fetch, kp);
      if (record.status !== "ok" || record.etag === null)
        throw new Error("record");
      await writeSharingRecord(sessions.owner.fetch, {
        kp,
        grants: record.grants.map((g) => ({ ...g, state })),
        basedOn: { etag: record.etag },
      });
    }
    return sessions.owner.fetch(input, init);
  };
}

test("a grant a removal took meanwhile leaves no grant directory naming the topic", async () => {
  const kp = await appFolder();
  expect(await shareAdd(racingTo(kp, "removing"), target(kp))).toMatchObject({
    status: "stopped",
    reason: "review-changed",
  });
  const directory = await readGrantDirectory(
    sessions.owner.fetch,
    kp,
    agents.reader.webId,
  );
  expect(directory.status === "ok" ? directory.containers : []).not.toContain(
    `${kp}memory/food/`,
  );
});

test("a grant another run completed meanwhile is shared, not taken back", async () => {
  const kp = await appFolder();
  expect(await shareAdd(racingTo(kp, "granted"), target(kp))).toMatchObject({
    status: "shared",
  });
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(200);
});

// The owner's fetch, with the ETag taken off every answer from the topic.
const withoutVersions: typeof fetch = async (input, init) => {
  const response = await sessions.owner.fetch(input, init);
  const url = input instanceof Request ? input.url : String(input);
  if ((init?.method ?? "GET") !== "GET" || !url.includes("/memory/food/"))
    return response;
  const headers = new Headers(response.headers);
  headers.delete("etag");
  return new Response(response.body, { status: response.status, headers });
};

test("an item without a version is not moved to private, since its delete could remove a newer one", async () => {
  const kp = await appFolder();
  const id = await item(kp, "food", { sensitivity: "high", content: "X." });

  expect(
    await keepPrivate(withoutVersions, { kp, topic: "food", identifier: id }),
  ).toMatchObject({ status: "stopped", reason: "no-version" });
  expect(
    await status(sessions.owner, `${kp}memory/food/${itemFileName(id)}`),
  ).toBe(200);
  expect(
    await status(sessions.owner, `${kp}memory/private/${itemFileName(id)}`),
  ).toBe(404);
});

test("a move that stopped after its copy, as waiting, is completed when the owner keeps the item private", async () => {
  const kp = await appFolder();
  const id = await item(kp, "food", { sensitivity: "high", content: "X." });
  // Step 6 wrote the copy as waiting and stopped before its delete.
  const original = await sessions.owner.fetch(
    `${kp}memory/food/${itemFileName(id)}`,
  );
  const copy = {
    ...((await original.json()) as Record<string, unknown>),
    confirmation: "waiting",
  };
  const written = await sessions.owner.fetch(
    `${kp}memory/private/${itemFileName(id)}`,
    {
      method: "PUT",
      headers: { "content-type": "application/ld+json" },
      body: JSON.stringify(copy),
    },
  );
  await written.body?.cancel();
  expect(written.ok).toBe(true);

  expect(
    await keepPrivate(sessions.owner.fetch, {
      kp,
      topic: "food",
      identifier: id,
    }),
  ).toEqual({ status: "moved" });
  const kept = await sessions.owner.fetch(
    `${kp}memory/private/${itemFileName(id)}`,
  );
  expect(((await kept.json()) as { confirmation?: string }).confirmation).toBe(
    "declined",
  );
  expect(
    await status(sessions.owner, `${kp}memory/food/${itemFileName(id)}`),
  ).toBe(404);
});

test("a first reader whose agent reads already, though the WebID does not, has arrivals moved away before it asks", async () => {
  const kp = await appFolder();
  await shareAdd(
    stoppingAt(sessions.owner.fetch, put("grants/")()),
    target(kp),
  );
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:deletes { <#individual> acl:agent <${amelia.person}>. }.`,
  );
  const late = await item(kp, "food", {
    sensitivity: "high",
    content: "Late.",
  });
  const asked: string[] = [];

  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp),
      decide: (items) => {
        asked.push(...items.map((i) => i.identifier));
        return Promise.resolve({});
      },
    }),
  ).toMatchObject({ status: "shared" });
  expect(asked).not.toContain(late);
  expect(
    await status(sessions.owner, `${kp}memory/private/${itemFileName(late)}`),
  ).toBe(200);
});

test("an item that arrives with its source while the ACL is written is readable only without it", async () => {
  const kp = await appFolder();
  let late = "";
  let written = false;
  const arriving: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const response = await sessions.owner.fetch(input, init);
    if (
      !written &&
      init?.method === "PUT" &&
      url.endsWith("/memory/food/.acl")
    ) {
      written = true;
      late = await item(kp, "food", {
        sensitivity: "low",
        content: "Arrived with its source.",
        derivedFrom: "https://pod.example/lukas/notes/late.md",
      });
    }
    return response;
  };

  expect(
    await shareAdd(arriving, { ...target(kp), decide: noQuestions }),
  ).toMatchObject({ status: "shared" });
  const read = await sessions.readerAgent.fetch(
    `${kp}memory/food/${itemFileName(late)}`,
  );
  const body = (await read.json()) as Record<string, unknown>;
  expect(body["prov:wasDerivedFrom"]).toBeUndefined();
});

test("an item whose source cannot be removed stops the review before the ACL", async () => {
  const kp = await appFolder();
  const id = await item(kp, "food", {
    sensitivity: "low",
    content: "We cook on Sundays.",
    derivedFrom: "https://pod.example/lukas/notes/therapy.md",
  });
  const refusing = answering(
    sessions.owner.fetch,
    (method, url) => method === "PUT" && url.endsWith(itemFileName(id)),
    () => new Response("", { status: 403 }),
  );

  expect(await shareAdd(refusing, target(kp))).toMatchObject({
    status: "stopped",
    at: "review",
  });
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
});

// ---- from Amelia's second review of #193

test("any run moves arrivals away for a first reader whose agent reads, though the WebID does not", async () => {
  const kp = await appFolder();
  await shareAdd(
    stoppingAt(sessions.owner.fetch, put("grants/")()),
    target(kp),
  );
  await patchAcl(
    kp,
    `_:p a solid:InsertDeletePatch; solid:deletes { <#individual> acl:agent <${amelia.person}>. }.`,
  );
  const late = await item(kp, "food", {
    sensitivity: "high",
    content: "Late.",
  });

  await completeStopped(sessions.owner.fetch, {
    kp,
    owner: accounts.owner.webId,
  });
  expect(
    await status(sessions.owner, `${kp}memory/private/${itemFileName(late)}`),
  ).toBe(200);
  expect(
    await status(
      sessions.readerAgent,
      `${kp}memory/food/${itemFileName(late)}`,
    ),
  ).toBe(404);
});

test("any run removes source addresses for a first reader stopped after the ACL write", async () => {
  const kp = await appFolder();
  await shareAdd(
    stoppingAt(sessions.owner.fetch, put("grants/")()),
    target(kp),
  );
  const late = await item(kp, "food", {
    sensitivity: "low",
    content: "Arrived with its source.",
    derivedFrom: "https://pod.example/lukas/notes/late.md",
  });

  await completeStopped(sessions.owner.fetch, {
    kp,
    owner: accounts.owner.webId,
  });
  const read = await sessions.readerAgent.fetch(
    `${kp}memory/food/${itemFileName(late)}`,
  );
  const body = (await read.json()) as Record<string, unknown>;
  expect(body["prov:wasDerivedFrom"]).toBeUndefined();
});

// A review for amelia that released one item and stopped on another:
// the topic is on the list with her grant `adding`, the ACL grants
// nobody, and one item is released (specification 1.5, "A review that
// stopped").
async function stoppedReviewWithARelease(kp: string) {
  const released = await item(kp, "food", {
    sensitivity: "high",
    content: "Released while the review named amelia.",
  });
  const open = await item(kp, "food", {
    sensitivity: "high",
    content: "Not decided yet.",
  });
  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp),
      decide: () => Promise.resolve({ [released]: "release" as const }),
    }),
  ).toEqual({ status: "decision-needed", items: [open] });
  return { released, open };
}

test("the question of a review continued with another reader names every reader of the topic", async () => {
  const kp = await appFolder();
  const { open } = await stoppedReviewWithARelease(kp);
  const asked: { items: string[]; readers: string[] }[] = [];

  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp, bob),
      decide: (items, readers) => {
        asked.push({ items: items.map((i) => i.identifier), readers });
        return Promise.resolve({ [open]: "release" as const });
      },
    }),
  ).toMatchObject({ status: "shared", firstReader: true });
  expect(asked).toEqual([
    { items: [open], readers: [amelia.person, bob.person].sort() },
  ]);
});

test("a review continued with another reader offers a second look at what was released, and keep private declines it", async () => {
  const kp = await appFolder();
  const { released, open } = await stoppedReviewWithARelease(kp);
  const offered: { items: string[]; readers: string[]; known: boolean }[] = [];

  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp, bob),
      decide: () => Promise.resolve({ [open]: "release" as const }),
      recheck: (items, readers, known) => {
        offered.push({ items: items.map((i) => i.identifier), readers, known });
        return Promise.resolve({ [released]: "keep-private" as const });
      },
    }),
  ).toMatchObject({ status: "shared", keptPrivate: 1 });
  expect(offered).toEqual([
    { items: [released], readers: [amelia.person], known: true },
  ]);
  expect(
    await status(sessions.owner, `${kp}memory/food/${itemFileName(released)}`),
  ).toBe(404);
  const moved = await sessions.owner.fetch(
    `${kp}memory/private/${itemFileName(released)}`,
  );
  const body = (await moved.json()) as Record<string, unknown>;
  expect(body.confirmation).toBe("declined");
  expect(body.releasedAt).toBeUndefined();
});

test("an item left on the second look, or no answer at all, keeps its release, and the look is offered once", async () => {
  const kp = await appFolder();
  const { released, open } = await stoppedReviewWithARelease(kp);
  let looks = 0;
  const recheck = () => {
    looks += 1;
    return Promise.resolve({});
  };

  // Stops again on the open item: the look was offered and left, and
  // the answer names the item that keeps its release.
  expect(
    await shareAdd(sessions.owner.fetch, { ...target(kp, bob), recheck }),
  ).toEqual({
    status: "decision-needed",
    items: [open],
    stayReleased: [released],
  });
  // The look was done, so a run for him again offers no second look.
  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp, bob),
      decide: () => Promise.resolve({ [open]: "release" as const }),
      recheck,
    }),
  ).toMatchObject({ status: "shared" });
  expect(looks).toBe(1);
  const kept = await sessions.owner.fetch(
    `${kp}memory/food/${itemFileName(released)}`,
  );
  const body = (await kept.json()) as Record<string, unknown>;
  expect(body.releasedAt).toBeDefined();
});

test("the reader the review was for gets no second look when the review goes on for them", async () => {
  const kp = await appFolder();
  const { open } = await stoppedReviewWithARelease(kp);
  let looks = 0;

  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp),
      decide: () => Promise.resolve({ [open]: "release" as const }),
      recheck: () => {
        looks += 1;
        return Promise.resolve({});
      },
    }),
  ).toMatchObject({ status: "shared" });
  expect(looks).toBe(0);
});

test("a continued review whose first run for the new reader stopped before its entry offers the second look on the next run", async () => {
  const kp = await appFolder();
  const { released, open } = await stoppedReviewWithARelease(kp);
  const offered: { items: string[]; readers: string[]; known: boolean }[] = [];

  // Bob's grant is in the record, the entry does not name him yet.
  expect(
    await shareAdd(
      stoppingAt(sessions.owner.fetch, put("settings/shared-topics.ttl")()),
      target(kp, bob),
    ),
  ).toMatchObject({ status: "stopped" });
  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp, bob),
      decide: () => Promise.resolve({ [open]: "release" as const }),
      recheck: (items, readers, known) => {
        offered.push({ items: items.map((i) => i.identifier), readers, known });
        return Promise.resolve({});
      },
    }),
  ).toMatchObject({ status: "shared" });
  // Which reader the entry counted is not known: the look names all.
  expect(offered).toEqual([
    {
      items: [released],
      readers: [amelia.person, bob.person].sort(),
      known: false,
    },
  ]);
});

test("a continued review that goes on for the earlier reader after the new reader's run stopped before its entry offers the look without naming who it was for", async () => {
  const kp = await appFolder();
  const { released, open } = await stoppedReviewWithARelease(kp);
  const offered: { items: string[]; readers: string[]; known: boolean }[] = [];

  expect(
    await shareAdd(
      stoppingAt(sessions.owner.fetch, put("settings/shared-topics.ttl")()),
      target(kp, bob),
    ),
  ).toMatchObject({ status: "stopped" });
  // Amelia's run goes on: bob is the reader the entry does not name, so
  // the items cannot be said to be released "while the review named bob".
  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp),
      decide: () => Promise.resolve({ [open]: "release" as const }),
      recheck: (items, readers, known) => {
        offered.push({ items: items.map((i) => i.identifier), readers, known });
        return Promise.resolve({});
      },
    }),
  ).toMatchObject({ status: "shared" });
  expect(offered).toEqual([
    {
      items: [released],
      readers: [amelia.person, bob.person].sort(),
      known: false,
    },
  ]);
});

// The private copy of an item: kept private as declined, without release.
async function declinedInPrivate(kp: string, identifier: string) {
  const moved = await sessions.owner.fetch(
    `${kp}memory/private/${itemFileName(identifier)}`,
  );
  const body = (await moved.json()) as Record<string, unknown>;
  expect(body.confirmation).toBe("declined");
  expect(body.releasedAt).toBeUndefined();
}

// The first GET of the topic container, which the look makes before it
// asks: a stop before the owner answers.
const lookingAt =
  (kp: string): StopAt =>
  () =>
  (method, url) =>
    method === "GET" && url === `${kp}memory/food/`;

test("a keep private of the second look whose move stops is recorded with the look owed, and the next run moves it before the ACL grants, without asking again", async () => {
  const kp = await appFolder();
  const { released, open } = await stoppedReviewWithARelease(kp);
  let looks = 0;
  const recheck = () => {
    looks += 1;
    return Promise.resolve({ [released]: "keep-private" as const });
  };
  const decide = () => Promise.resolve({ [open]: "release" as const });

  // The declined copy is written, the copy in the topic not deleted.
  expect(
    await shareAdd(
      stoppingAt(
        sessions.owner.fetch,
        deleting(`memory/food/${itemFileName(released)}`)(),
      ),
      { ...target(kp, bob), decide, recheck },
    ),
  ).toMatchObject({
    status: "stopped",
    notKeptPrivate: [released],
    recorded: true,
  });
  expect(await grantsOf(kp)).toContainEqual(
    expect.objectContaining({
      person: bob.person,
      state: "adding",
      secondLookOwed: true,
      keepPrivate: [released],
    }),
  );
  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp, bob),
      decide,
      recheck,
    }),
  ).toMatchObject({ status: "shared", keptPrivate: 1 });
  expect(looks).toBe(1);
  expect(
    await status(sessions.owner, `${kp}memory/food/${itemFileName(released)}`),
  ).toBe(404);
  await declinedInPrivate(kp, released);
  const bobs = (await grantsOf(kp)).find((g) => g.person === bob.person);
  expect(bobs).not.toHaveProperty("secondLookOwed");
  expect(bobs).not.toHaveProperty("keepPrivate");
});

test("a stop in the moves of the second look names every item not kept private yet, and the next run moves them without asking again", async () => {
  const kp = await appFolder();
  const first = await item(kp, "food", {
    sensitivity: "high",
    content: "One.",
  });
  const second = await item(kp, "food", {
    sensitivity: "high",
    content: "Two.",
  });
  const open = await item(kp, "food", {
    sensitivity: "high",
    content: "Not decided yet.",
  });
  await shareAdd(sessions.owner.fetch, {
    ...target(kp),
    decide: () =>
      Promise.resolve({
        [first]: "release" as const,
        [second]: "release" as const,
      }),
  });
  const listed: string[][] = [];
  const recheck = (items: ReleasedItem[]) => {
    listed.push(items.map((i) => i.identifier));
    return Promise.resolve({
      [first]: "keep-private" as const,
      [second]: "keep-private" as const,
    });
  };

  // The first move stops at its delete, before the other one starts.
  expect(
    await shareAdd(
      stoppingAt(sessions.owner.fetch, deleting("memory/food/")()),
      { ...target(kp, bob), recheck },
    ),
  ).toMatchObject({
    status: "stopped",
    notKeptPrivate: [first, second].sort(),
  });
  // Both are recorded: the next run moves them before it looks again,
  // and then nothing released is left to ask about.
  expect(
    await shareAdd(sessions.owner.fetch, { ...target(kp, bob), recheck }),
  ).toEqual({ status: "decision-needed", items: [open] });
  expect(listed.map((l) => [...l].sort())).toEqual([[first, second].sort()]);
  for (const id of [first, second]) {
    expect(
      await status(sessions.owner, `${kp}memory/food/${itemFileName(id)}`),
    ).toBe(404);
    await declinedInPrivate(kp, id);
  }
});

test("a keep private of the second look whose first move stops is moved by the next run, never granted", async () => {
  const kp = await appFolder();
  const { released, open } = await stoppedReviewWithARelease(kp);
  let looks = 0;
  const recheck = () => {
    looks += 1;
    return Promise.resolve({ [released]: "keep-private" as const });
  };
  const decide = () => Promise.resolve({ [open]: "release" as const });

  // The answer is recorded; the server stops at the private copy.
  expect(
    await shareAdd(stoppingAt(sessions.owner.fetch, put("memory/private/")()), {
      ...target(kp, bob),
      decide,
      recheck,
    }),
  ).toMatchObject({
    status: "stopped",
    notKeptPrivate: [released],
    recorded: true,
  });
  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp, bob),
      decide,
      recheck,
    }),
  ).toMatchObject({ status: "shared", keptPrivate: 1 });
  expect(looks).toBe(1);
  expect(
    await status(sessions.owner, `${kp}memory/food/${itemFileName(released)}`),
  ).toBe(404);
});

test("a run that stops before the owner answers the second look keeps it owed, and the next run offers it", async () => {
  const kp = await appFolder();
  const { released, open } = await stoppedReviewWithARelease(kp);
  let looks = 0;
  const recheck = () => {
    looks += 1;
    return Promise.resolve({ [released]: "keep-private" as const });
  };

  expect(
    await shareAdd(stoppingAt(sessions.owner.fetch, lookingAt(kp)()), {
      ...target(kp, bob),
      recheck,
    }),
  ).toMatchObject({ status: "stopped" });
  expect(looks).toBe(0);
  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp, bob),
      decide: () => Promise.resolve({ [open]: "release" as const }),
      recheck,
    }),
  ).toMatchObject({ status: "shared", keptPrivate: 1 });
  expect(looks).toBe(1);
  await declinedInPrivate(kp, released);
});

test("the second look stays owed when the earlier reader's review finishes in between", async () => {
  const kp = await appFolder();
  const { released, open } = await stoppedReviewWithARelease(kp);
  const offered: { items: string[]; readers: string[]; known: boolean }[] = [];

  expect(
    await shareAdd(stoppingAt(sessions.owner.fetch, lookingAt(kp)()), {
      ...target(kp, bob),
      recheck: noQuestions,
    }),
  ).toMatchObject({ status: "stopped" });
  // Amelia reads now; the item released for her stays hers to read.
  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp),
      decide: () => Promise.resolve({ [open]: "release" as const }),
    }),
  ).toMatchObject({ status: "shared" });
  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp, bob),
      recheck: (items, readers, known) => {
        offered.push({
          items: items.map((i) => i.identifier).sort(),
          readers,
          known,
        });
        return Promise.resolve({ [released]: "keep-private" as const });
      },
    }),
  ).toMatchObject({ status: "shared", keptPrivate: 1 });
  expect(offered).toEqual([
    {
      items: [open, released].sort(),
      readers: [amelia.person, bob.person].sort(),
      known: false,
    },
  ]);
  expect(
    await status(sessions.owner, `${kp}memory/food/${itemFileName(released)}`),
  ).toBe(404);
});

test("an item that meets no rule, kept private on the second look, whose move stops, is moved by the next run and never granted", async () => {
  const kp = await appFolder();
  const plain = await item(kp, "food", {
    sensitivity: "low",
    content: "Released for amelia, meets no rule.",
    releasedAt: "2026-12-01T10:00:00Z",
  });
  const { open } = await stoppedReviewWithARelease(kp);
  const recheck = () => Promise.resolve({ [plain]: "keep-private" as const });
  const decide = () => Promise.resolve({ [open]: "release" as const });

  expect(
    await shareAdd(
      stoppingAt(
        sessions.owner.fetch,
        deleting(`memory/food/${itemFileName(plain)}`)(),
      ),
      { ...target(kp, bob), decide, recheck },
    ),
  ).toMatchObject({ status: "stopped", notKeptPrivate: [plain] });
  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp, bob),
      decide,
      recheck,
    }),
  ).toMatchObject({ status: "shared", keptPrivate: 1 });
  expect(
    await status(sessions.owner, `${kp}memory/food/${itemFileName(plain)}`),
  ).toBe(404);
  await declinedInPrivate(kp, plain);
});

// Bob's second look answered keep private for the released item, and
// the run stopped at the delete of its copy in the topic: the answer is
// in the record, the item still released in the topic.
async function keepPrivateNotFinished(kp: string) {
  const { released, open } = await stoppedReviewWithARelease(kp);
  expect(
    await shareAdd(
      stoppingAt(
        sessions.owner.fetch,
        deleting(`memory/food/${itemFileName(released)}`)(),
      ),
      {
        ...target(kp, bob),
        recheck: () => Promise.resolve({ [released]: "keep-private" as const }),
      },
    ),
  ).toMatchObject({ status: "stopped", notKeptPrivate: [released] });
  return { released, open };
}

test("a keep private that did not finish is moved by the next run without a terminal, before the ACL grants", async () => {
  const kp = await appFolder();
  const { released, open } = await keepPrivateNotFinished(kp);

  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp, bob),
      decide: () => Promise.resolve({ [open]: "release" as const }),
    }),
  ).toMatchObject({ status: "shared", keptPrivate: 1 });
  expect(
    await status(sessions.owner, `${kp}memory/food/${itemFileName(released)}`),
  ).toBe(404);
  await declinedInPrivate(kp, released);
  for (const g of await grantsOf(kp))
    expect(g).not.toHaveProperty("keepPrivate");
});

test("a keep private that did not finish is moved before the earlier reader is granted", async () => {
  const kp = await appFolder();
  const { released, open } = await keepPrivateNotFinished(kp);

  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp),
      decide: () => Promise.resolve({ [open]: "release" as const }),
    }),
  ).toMatchObject({ status: "shared", keptPrivate: 1 });
  expect(
    await status(sessions.owner, `${kp}memory/food/${itemFileName(released)}`),
  ).toBe(404);
  await declinedInPrivate(kp, released);
});

test("a removal of the contact moves a keep private that did not finish before the grant leaves the record", async () => {
  const kp = await appFolder();
  const { released } = await keepPrivateNotFinished(kp);

  // The move stops again: the grant stays, `removing`, with the answer.
  expect(
    await shareRemove(
      stoppingAt(
        sessions.owner.fetch,
        deleting(`memory/food/${itemFileName(released)}`)(),
      ),
      target(kp, bob),
    ),
  ).toMatchObject({ status: "stopped", notKeptPrivate: [released] });
  expect(await grantsOf(kp)).toContainEqual(
    expect.objectContaining({
      person: bob.person,
      state: "removing",
      keepPrivate: [released],
    }),
  );
  expect(
    await shareRemove(sessions.owner.fetch, target(kp, bob)),
  ).toMatchObject({ status: "removed" });
  expect(
    await status(sessions.owner, `${kp}memory/food/${itemFileName(released)}`),
  ).toBe(404);
  await declinedInPrivate(kp, released);
  expect((await grantsOf(kp)).map((g) => g.person)).toEqual([amelia.person]);
});

test("a second look whose answers cannot be recorded names them as not recorded, moves nothing, and stays owed", async () => {
  const kp = await appFolder();
  const { released, open } = await stoppedReviewWithARelease(kp);
  let looks = 0;
  const recheck = () => {
    looks += 1;
    return Promise.resolve({ [released]: "keep-private" as const });
  };

  // The first record write enters the grant, the second the answers.
  expect(
    await shareAdd(stoppingAt(sessions.owner.fetch, secondRecordPut()), {
      ...target(kp, bob),
      recheck,
    }),
  ).toMatchObject({ status: "stopped", notKeptPrivate: [released] });
  expect(
    await status(sessions.owner, `${kp}memory/food/${itemFileName(released)}`),
  ).toBe(200);
  expect(await grantsOf(kp)).toContainEqual(
    expect.objectContaining({ person: bob.person, secondLookOwed: true }),
  );
  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp, bob),
      decide: () => Promise.resolve({ [open]: "release" as const }),
      recheck,
    }),
  ).toMatchObject({ status: "shared", keptPrivate: 1 });
  expect(looks).toBe(2);
  await declinedInPrivate(kp, released);
});

test("what the second look leaves released is named in a stop after it", async () => {
  const kp = await appFolder();
  const { released, open } = await stoppedReviewWithARelease(kp);

  expect(
    await shareAdd(
      stoppingAt(sessions.owner.fetch, put("memory/food/.acl")()),
      {
        ...target(kp, bob),
        decide: () => Promise.resolve({ [open]: "release" as const }),
        recheck: noQuestions,
      },
    ),
  ).toMatchObject({ status: "stopped", stayReleased: [released] });
});

test("a new reader whose topic entry already misses another reader gets the look naming every reader", async () => {
  const kp = await appFolder();
  const { released, open } = await stoppedReviewWithARelease(kp);
  const carol = { person: "https://carol.example/profile/card#me", agents: [] };
  const offered: { readers: string[]; known: boolean }[] = [];

  // Carol's grant is in the record, the entry does not count her.
  expect(
    await shareAdd(
      stoppingAt(sessions.owner.fetch, put("settings/shared-topics.ttl")()),
      target(kp, carol),
    ),
  ).toMatchObject({ status: "stopped" });
  await shareAdd(sessions.owner.fetch, {
    ...target(kp, bob),
    decide: () => Promise.resolve({ [open]: "release" as const }),
    recheck: (items, readers, known) => {
      expect(items.map((i) => i.identifier)).toEqual([released]);
      offered.push({ readers, known });
      return Promise.resolve({});
    },
  });
  expect(offered).toEqual([
    {
      readers: [amelia.person, bob.person, carol.person].sort(),
      known: false,
    },
  ]);
});

// A contact without an account: the ACL names a WebID, the server does
// not check that it exists.
const carol = { person: "https://carol.example/profile/card#me", agents: [] };

test("a later reader's addition that stopped before its ACL write leaves no second look for the next reader", async () => {
  const kp = await appFolder();
  const read = await item(kp, "food", {
    sensitivity: "high",
    content: "Released for amelia.",
  });
  await shareAdd(sessions.owner.fetch, {
    ...target(kp),
    decide: () => Promise.resolve({ [read]: "release" as const }),
  });
  // Bob's run stops before the ACL names him: no review was open.
  expect(
    await shareAdd(
      stoppingAt(sessions.owner.fetch, put("memory/food/.acl")()),
      target(kp, bob),
    ),
  ).toMatchObject({ status: "stopped" });
  let looks = 0;

  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp, carol),
      recheck: () => {
        looks += 1;
        return Promise.resolve({});
      },
    }),
  ).toMatchObject({ status: "shared" });
  expect(looks).toBe(0);
  expect(
    (await grantsOf(kp)).find((g) => g.person === carol.person),
  ).not.toHaveProperty("secondLookOwed");
});

test("the items the second look leaves released are in the answer, also when the review then waits", async () => {
  const kp = await appFolder();
  const { released, open } = await stoppedReviewWithARelease(kp);

  // Without a terminal nothing is answered: the item keeps its release.
  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp, bob),
      recheck: noQuestions,
    }),
  ).toEqual({
    status: "decision-needed",
    items: [open],
    stayReleased: [released],
  });
});

test("an addition to a topic another reader reads offers no second look", async () => {
  const kp = await appFolder();
  await shareAdd(sessions.owner.fetch, target(kp));
  await item(kp, "food", { sensitivity: "high", content: "Later." });
  let looks = 0;

  expect(
    await shareAdd(sessions.owner.fetch, {
      ...target(kp, bob),
      recheck: () => {
        looks += 1;
        return Promise.resolve({});
      },
    }),
  ).toMatchObject({ status: "shared", firstReader: false });
  expect(looks).toBe(0);
});
