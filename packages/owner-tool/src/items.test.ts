// The owner's decision on one item by its identifier (`kp item release`
// and `kp item keep-private`; specification 1.5, "Items"; ADR-0014,
// ADR-0015): an item the review before the first reader lists, in its
// topic, and an item that waits in /memory/private/.
import { itemContext, itemFileName } from "@knowledge-pods/core";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { signedIn } from "../../../test/signed-in.js";
import { accountLogin, accountLogout } from "./account.js";
import { enterAgent } from "./agent.js";
import { findItem, keepPrivateById, releaseById } from "./items.js";
import { setUpPod } from "./pod-setup.js";
import { readSharedTopicsList, writeSharedTopicsList } from "./sharing.js";

const base = inject("solidServerUrl");
const accounts = inject("solidAccounts");
const agents = inject("solidAgents");
type Session = Awaited<ReturnType<typeof signedIn>>;
let owner: Session;

beforeAll(async () => {
  owner = await signedIn(accounts.owner);
});

afterAll(async () => {
  await owner.close();
});

// A Pod of its own per test, at the root as on a real server.
async function appFolder(): Promise<string> {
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
      name: `i${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`,
      settings: { webId: accounts.owner.webId },
    }),
  });
  const created = (await response.json()) as { pod?: string };
  await accountLogout(fetch, login.account);
  if (created.pod === undefined) throw new Error(`pod: ${response.status}`);
  expect(
    (
      await setUpPod(owner.fetch, {
        pod: created.pod,
        owner: accounts.owner.webId,
      })
    ).status,
  ).toBe("set-up");
  const kp = `${created.pod}knowledge-pods/`;
  expect((await enterAgent(owner.fetch, kp, agents.owner.webId)).status).toBe(
    "entered",
  );
  return kp;
}

// An item as remember writes it: in a topic, or waiting in private.
async function item(
  kp: string,
  where: {
    derivedFrom?: string;
    releasedAt?: string;
    topic: string;
    folder?: "private";
    confirmation?: "waiting" | "declined";
    noTopic?: true;
    uncertainty?: string[];
  },
): Promise<string> {
  const identifier = `urn:uuid:${crypto.randomUUID()}`;
  const folder = where.folder ?? where.topic;
  const body: Record<string, unknown> = {
    "@context": itemContext,
    "@id": "",
    "@type": "MemoryItem",
    identifier,
    memoryType: "semantic",
    topic: where.topic,
    content: "An allergy.",
    tags: [],
    sensitivity: "high",
    confidence: 0.9,
    onwardSharing: "allowed",
    aboutOtherPerson: false,
    "prov:wasAttributedTo": agents.owner.webId,
    "prov:generatedAtTime": "2026-11-29T10:00:00Z",
  };
  if (where.confirmation !== undefined) body.confirmation = where.confirmation;
  if (where.derivedFrom !== undefined)
    body["prov:wasDerivedFrom"] = where.derivedFrom;
  if (where.releasedAt !== undefined) body.releasedAt = where.releasedAt;
  if (where.noTopic === true) delete body.topic;
  if (where.uncertainty !== undefined) body.uncertainty = where.uncertainty;
  const response = await owner.fetch(
    `${kp}memory/${folder}/${itemFileName(identifier)}`,
    {
      method: "PUT",
      headers: { "content-type": "application/ld+json" },
      body: JSON.stringify(body),
    },
  );
  await response.body?.cancel();
  expect(response.ok).toBe(true);
  return identifier;
}

async function stored(kp: string, folder: string, id: string) {
  const response = await owner.fetch(
    `${kp}memory/${folder}/${itemFileName(id)}`,
    { headers: { accept: "application/ld+json" } },
  );
  if (response.status === 404) return null;
  return (await response.json()) as Record<string, unknown>;
}

async function share(kp: string, topic: string) {
  const list = await readSharedTopicsList(owner.fetch, kp);
  if (list.status !== "ok" || list.etag === null) throw new Error("list");
  await writeSharedTopicsList(owner.fetch, {
    kp,
    entries: [{ topic, groups: [], individual: 1 }],
    basedOn: { etag: list.etag },
  });
}

test("an item is found in its topic, or waiting in private, by its identifier alone", async () => {
  const kp = await appFolder();
  const inTopic = await item(kp, { topic: "food" });
  const waiting = await item(kp, {
    topic: "work",
    folder: "private",
    confirmation: "waiting",
  });
  expect(await findItem(owner.fetch, kp, inTopic)).toMatchObject({
    status: "ok",
    place: "topic",
    topic: "food",
  });
  expect(await findItem(owner.fetch, kp, waiting)).toMatchObject({
    status: "ok",
    place: "private",
  });
  expect(
    await findItem(owner.fetch, kp, `urn:uuid:${crypto.randomUUID()}`),
  ).toEqual({ status: "not-found" });
});

test("an identifier that is no urn:uuid is refused before anything is read", async () => {
  const kp = await appFolder();
  await expect(findItem(owner.fetch, kp, "../settings/x")).rejects.toThrow(
    TypeError,
  );
});

test("an item the review lists is released where it lies", async () => {
  const kp = await appFolder();
  // The review's step 1 entered the topic in the list of shared topics.
  await share(kp, "food");
  const id = await item(kp, { topic: "food" });
  expect(await releaseById(owner.fetch, kp, id)).toEqual({
    status: "released",
    topic: "food",
    marked: true,
  });
  const after = await stored(kp, "food", id);
  expect(typeof after?.releasedAt).toBe("string");
});

test("an item the review lists and the owner declines moves to private as declined", async () => {
  const kp = await appFolder();
  const id = await item(kp, { topic: "food" });
  expect(await keepPrivateById(owner.fetch, kp, id)).toEqual({
    status: "kept-private",
  });
  expect(await stored(kp, "food", id)).toBeNull();
  expect((await stored(kp, "private", id))?.confirmation).toBe("declined");
});

test("a waiting item released into a topic without readers moves there, not marked released", async () => {
  const kp = await appFolder();
  const id = await item(kp, {
    topic: "work",
    folder: "private",
    confirmation: "waiting",
  });
  expect(await releaseById(owner.fetch, kp, id)).toEqual({
    status: "released",
    topic: "work",
    marked: false,
  });
  expect(await stored(kp, "private", id)).toBeNull();
  const moved = await stored(kp, "work", id);
  expect(moved?.confirmation).toBeUndefined();
  expect(moved?.releasedAt).toBeUndefined();
});

// Only remember sets uncertainty; a release or a decline moves it with
// the item (specification 1.1, invariants 2 and 13; ADR-0059).
test("a release and a decline keep uncertainty", async () => {
  const kp = await appFolder();
  const released = await item(kp, {
    topic: "work",
    folder: "private",
    confirmation: "waiting",
    uncertainty: ["close-call"],
  });
  const declined = await item(kp, {
    topic: "food",
    uncertainty: ["close-call"],
  });
  expect(await releaseById(owner.fetch, kp, released)).toMatchObject({
    status: "released",
  });
  expect(await keepPrivateById(owner.fetch, kp, declined)).toEqual({
    status: "kept-private",
  });
  expect((await stored(kp, "work", released))?.uncertainty).toEqual([
    "close-call",
  ]);
  expect((await stored(kp, "private", declined))?.uncertainty).toEqual([
    "close-call",
  ]);
});

test("a waiting item released into a shared topic is marked released", async () => {
  const kp = await appFolder();
  await share(kp, "work");
  const id = await item(kp, {
    topic: "work",
    folder: "private",
    confirmation: "waiting",
  });
  expect(await releaseById(owner.fetch, kp, id)).toMatchObject({
    status: "released",
    marked: true,
  });
  expect(typeof (await stored(kp, "work", id))?.releasedAt).toBe("string");
});

test("a waiting item without a topic is refused, and stays as it is", async () => {
  const kp = await appFolder();
  const id = await item(kp, {
    topic: "work",
    folder: "private",
    confirmation: "waiting",
    noTopic: true,
  });
  expect(await releaseById(owner.fetch, kp, id)).toEqual({
    status: "item-without-topic",
  });
  expect(await keepPrivateById(owner.fetch, kp, id)).toEqual({
    status: "item-without-topic",
  });
  expect((await stored(kp, "private", id))?.confirmation).toBe("waiting");
});

test("a waiting item the owner declines stays in private, marked declined", async () => {
  const kp = await appFolder();
  const id = await item(kp, {
    topic: "work",
    folder: "private",
    confirmation: "waiting",
  });
  expect(await keepPrivateById(owner.fetch, kp, id)).toEqual({
    status: "kept-private",
  });
  expect((await stored(kp, "private", id))?.confirmation).toBe("declined");
});

test("a waiting item whose place in its topic is taken by something else stays in private", async () => {
  const kp = await appFolder();
  const id = await item(kp, {
    topic: "work",
    folder: "private",
    confirmation: "waiting",
  });
  const other = await owner.fetch(`${kp}memory/work/${itemFileName(id)}`, {
    method: "PUT",
    headers: { "content-type": "application/ld+json" },
    body: JSON.stringify({ something: "else" }),
  });
  await other.body?.cancel();
  expect(await releaseById(owner.fetch, kp, id)).toMatchObject({
    status: "stopped",
    reason: "target-exists",
  });
  expect((await stored(kp, "private", id))?.confirmation).toBe("waiting");
});

test("an item that fails the checks of specification 1.1 is refused with item-invalid", async () => {
  const kp = await appFolder();
  const id = `urn:uuid:${crypto.randomUUID()}`;
  const put = await owner.fetch(`${kp}memory/food/${itemFileName(id)}`, {
    method: "PUT",
    headers: { "content-type": "application/ld+json" },
    body: JSON.stringify({ identifier: id }),
  });
  await put.body?.cancel();
  expect(await releaseById(owner.fetch, kp, id)).toMatchObject({
    status: "item-invalid",
  });
});

// ---- from the first review of this branch

test("an item in a topic nobody reads is not marked released, and that is said", async () => {
  const kp = await appFolder();
  const id = await item(kp, { topic: "food" });
  expect(await releaseById(owner.fetch, kp, id)).toEqual({
    status: "not-shared",
    topic: "food",
  });
  expect((await stored(kp, "food", id))?.releasedAt).toBeUndefined();
});

// A list that cannot be read says nothing about who reads the topic,
// so the release stops instead of saying it has no readers.
test("an item in a topic is not released while the list of shared topics cannot be read", async () => {
  const kp = await appFolder();
  const id = await item(kp, { topic: "food" });
  const put = await owner.fetch(`${kp}settings/shared-topics.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: "this is no Turtle <",
  });
  await put.body?.cancel();
  expect(put.ok).toBe(true);

  expect(await releaseById(owner.fetch, kp, id)).toMatchObject({
    status: "stopped",
    reason: "list-invalid",
  });
  expect((await stored(kp, "food", id))?.releasedAt).toBeUndefined();
});

test("a waiting item released into a shared topic leaves its source address behind", async () => {
  const kp = await appFolder();
  await share(kp, "work");
  const id = await item(kp, {
    topic: "work",
    folder: "private",
    confirmation: "waiting",
    derivedFrom: "https://pod.example/lukas/notes/therapy.md",
  });
  await releaseById(owner.fetch, kp, id);
  expect(
    (await stored(kp, "work", id))?.["prov:wasDerivedFrom"],
  ).toBeUndefined();
});

test("a release stopped between its write and its delete is completed by running it again", async () => {
  const kp = await appFolder();
  await share(kp, "work");
  const id = await item(kp, {
    topic: "work",
    folder: "private",
    confirmation: "waiting",
  });
  let stoppedOnce = false;
  const stopping: typeof fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (
      !stoppedOnce &&
      init?.method === "DELETE" &&
      url.includes("/private/")
    ) {
      stoppedOnce = true;
      return Promise.reject(
        Object.assign(new TypeError("fetch failed"), {
          cause: new Error("stop"),
        }),
      );
    }
    return owner.fetch(input, init);
  };
  expect((await releaseById(stopping, kp, id)).status).toBe("stopped");
  expect(await releaseById(owner.fetch, kp, id)).toMatchObject({
    status: "released",
  });
  expect(await stored(kp, "private", id)).toBeNull();
});

test("keeping private an item whose release stopped half way takes the released copy away too", async () => {
  const kp = await appFolder();
  await share(kp, "work");
  const id = await item(kp, {
    topic: "work",
    folder: "private",
    confirmation: "waiting",
  });
  let stoppedOnce = false;
  const stopping: typeof fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (
      !stoppedOnce &&
      init?.method === "DELETE" &&
      url.includes("/private/")
    ) {
      stoppedOnce = true;
      return Promise.reject(
        Object.assign(new TypeError("fetch failed"), {
          cause: new Error("stop"),
        }),
      );
    }
    return owner.fetch(input, init);
  };
  await releaseById(stopping, kp, id);
  expect(await keepPrivateById(owner.fetch, kp, id)).toEqual({
    status: "kept-private",
  });
  expect(await stored(kp, "work", id)).toBeNull();
  expect((await stored(kp, "private", id))?.confirmation).toBe("declined");
});

test("a private item a hand edit marked released is kept private as a valid item", async () => {
  const kp = await appFolder();
  const id = await item(kp, {
    topic: "work",
    folder: "private",
    releasedAt: "2026-11-29T10:00:00Z",
  });
  expect(await keepPrivateById(owner.fetch, kp, id)).toEqual({
    status: "kept-private",
  });
  const after = await stored(kp, "private", id);
  expect(after?.confirmation).toBe("declined");
  expect(after?.releasedAt).toBeUndefined();
});

// ---- from Amelia's review of #197

test("a waiting item is not released into a topic whose rename is pending", async () => {
  const kp = await appFolder();
  const id = await item(kp, {
    topic: "work",
    folder: "private",
    confirmation: "waiting",
  });
  const patch = await owner.fetch(`${kp}settings/topics.ttl`, {
    method: "PATCH",
    headers: { "content-type": "text/n3" },
    body: `@prefix solid: <http://www.w3.org/ns/solid/terms#>. @prefix kp: <https://knowledge-pods.example/vocab#>. _:p a solid:InsertDeletePatch; solid:inserts { <#work> kp:renamedTo <#job>. }.`,
  });
  await patch.body?.cancel();
  expect(patch.ok).toBe(true);

  expect(await releaseById(owner.fetch, kp, id)).toMatchObject({
    status: "stopped",
    reason: "topic-unknown",
  });
  expect((await stored(kp, "private", id))?.confirmation).toBe("waiting");
});

test("a waiting item is not released into a topic whose container is missing", async () => {
  const kp = await appFolder();
  const id = await item(kp, {
    topic: "work",
    folder: "private",
    confirmation: "waiting",
  });
  const gone = await owner.fetch(`${kp}memory/work/`, { method: "DELETE" });
  await gone.body?.cancel();
  expect(gone.ok).toBe(true);

  expect(await releaseById(owner.fetch, kp, id)).toMatchObject({
    status: "stopped",
    reason: "topic-folder-missing",
  });
  expect((await stored(kp, "private", id))?.confirmation).toBe("waiting");
  const folder = await owner.fetch(`${kp}memory/work/`);
  await folder.body?.cancel();
  expect(folder.status).toBe(404);
});
