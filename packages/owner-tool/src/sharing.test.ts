// The sharing record (ADR-0054; specification 1.2, "The sharing
// record") and the list of shared topics with its entries (ADR-0044;
// specification 1.2, "The list of shared topics"), as the owner tool
// reads and writes them for task 4.1: each on the version read, read
// back, and anything not in their form refused rather than guessed.
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { signedIn } from "../../../test/signed-in.js";
import { enterAgent } from "./agent.js";
import { setUpPod } from "./pod-setup.js";
import {
  readSharedTopicsList,
  readSharingRecord,
  writeSharedTopicsList,
  writeSharingRecord,
  type Grant,
  type GroupGrant,
} from "./sharing.js";

const base = inject("solidServerUrl");
const accounts = inject("solidAccounts");
const agents = inject("solidAgents");
type Session = Awaited<ReturnType<typeof signedIn>>;
let owner: Session;
let ownerAgent: Session;

beforeAll(async () => {
  owner = await signedIn(accounts.owner);
  ownerAgent = await signedIn(agents.owner);
});

afterAll(async () => {
  await owner.close();
  await ownerAgent.close();
});

async function appFolder(): Promise<string> {
  const pod = `${base}owner/share-${crypto.randomUUID()}/`;
  const result = await setUpPod(owner.fetch, {
    pod,
    owner: accounts.owner.webId,
  });
  expect(result.status).toBe("set-up");
  const kp = `${pod}knowledge-pods/`;
  // The owner's agent, entered as kp agent add does, reads settings/.
  const entered = await enterAgent(owner.fetch, kp, agents.owner.webId);
  expect(entered.status).toBe("entered");
  return kp;
}

const amelia: Grant = {
  id: "g-1",
  topic: "food",
  person: accounts.reader.webId,
  agents: [agents.reader.webId],
  state: "adding",
};

test("a new sharing record is written, read back, and readable by the owner only", async () => {
  const kp = await appFolder();
  expect(await readSharingRecord(owner.fetch, kp)).toEqual({ status: "none" });

  expect(
    await writeSharingRecord(owner.fetch, {
      kp,
      grants: [amelia],
      basedOn: "none",
    }),
  ).toEqual({ status: "written" });

  const read = await readSharingRecord(owner.fetch, kp);
  expect(read.status === "ok" && read.grants).toEqual([amelia]);
  // No agent reads it, not even the owner's own (ADR-0054).
  const asAgent = await ownerAgent.fetch(`${kp}owner/sharing.ttl`);
  await asAgent.body?.cancel();
  expect(asAgent.status).toBe(403);
});

test("a grant changes state on the version read, and an outdated version changes nothing", async () => {
  const kp = await appFolder();
  await writeSharingRecord(owner.fetch, {
    kp,
    grants: [amelia],
    basedOn: "none",
  });
  const first = await readSharingRecord(owner.fetch, kp);
  if (first.status !== "ok" || first.etag === null)
    throw new Error("no version");

  expect(
    await writeSharingRecord(owner.fetch, {
      kp,
      grants: [{ ...amelia, state: "granted" }],
      basedOn: { etag: first.etag },
    }),
  ).toEqual({ status: "written" });
  expect(
    await writeSharingRecord(owner.fetch, {
      kp,
      grants: [],
      basedOn: { etag: first.etag },
    }),
  ).toEqual({ status: "changed-elsewhere" });
  const now = await readSharingRecord(owner.fetch, kp);
  expect(now.status === "ok" && now.grants[0]?.state).toBe("granted");
});

test("a grant adding that owes the second look keeps its mark through a write and a read (ADR-0077)", async () => {
  const kp = await appFolder();
  const owed: Grant = { ...amelia, state: "adding", secondLookOwed: true };
  await writeSharingRecord(owner.fetch, {
    kp,
    grants: [owed],
    basedOn: "none",
  });

  const read = await readSharingRecord(owner.fetch, kp);
  expect(read.status === "ok" && read.grants).toEqual([owed]);
});

test("the keep private answers of a second look stay on their grant through a write and a read, also on one removing (ADR-0077)", async () => {
  const kp = await appFolder();
  const later = "urn:uuid:00000000-0000-4000-8000-000000000002";
  const first = "urn:uuid:00000000-0000-4000-8000-000000000001";
  const owed: Grant = {
    ...amelia,
    state: "adding",
    secondLookOwed: true,
    keepPrivate: [later, first],
  };
  const leaving: Grant = {
    ...amelia,
    id: "g-2",
    topic: "work",
    state: "removing",
    keepPrivate: [first],
  };
  await writeSharingRecord(owner.fetch, {
    kp,
    grants: [owed, leaving],
    basedOn: "none",
  });

  const read = await readSharingRecord(owner.fetch, kp);
  expect(read.status === "ok" && read.grants).toEqual([
    { ...owed, keepPrivate: [first, later] },
    leaving,
  ]);
});

test("a record written when one exists already, or gone since it was read, changes nothing", async () => {
  const kp = await appFolder();
  await writeSharingRecord(owner.fetch, {
    kp,
    grants: [amelia],
    basedOn: "none",
  });
  expect(
    await writeSharingRecord(owner.fetch, {
      kp,
      grants: [],
      basedOn: "none",
    }),
  ).toEqual({ status: "changed-elsewhere" });

  const read = await readSharingRecord(owner.fetch, kp);
  if (read.status !== "ok" || read.etag === null) throw new Error("no version");
  const gone = await owner.fetch(`${kp}owner/sharing.ttl`, {
    method: "DELETE",
  });
  await gone.body?.cancel();
  expect(
    await writeSharingRecord(owner.fetch, {
      kp,
      grants: [amelia],
      basedOn: { etag: read.etag },
    }),
  ).toEqual({ status: "changed-elsewhere" });
});

test.each([
  ["an unknown state", `kp:grantState kp:pending`],
  ["no state", ``],
  [
    "a topic that is no identifier",
    `kp:grantState kp:granted ; kp:topic "Not A Topic"`,
  ],
  [
    "a second look owed on a grant not adding",
    `kp:grantState kp:granted ; kp:secondLookOwed true`,
  ],
  [
    "a second look owed that is not true",
    `kp:grantState kp:adding ; kp:secondLookOwed false`,
  ],
  [
    "a keep private that is no item's identifier",
    `kp:grantState kp:adding ; kp:keepPrivate <https://example.org/item>`,
  ],
  [
    "a keep private as text",
    `kp:grantState kp:adding ; kp:keepPrivate "urn:uuid:00000000-0000-4000-8000-000000000001"`,
  ],
])("a record with %s is invalid, not read as no grant", async (_, extra) => {
  const kp = await appFolder();
  const body = [
    "@prefix kp: <https://knowledge-pods.example/vocab#> .",
    `<#g-1> a kp:Grant ; kp:topic "food" ; kp:person <${accounts.reader.webId}> ; ${extra} .`,
  ].join("\n");
  const put = await owner.fetch(`${kp}owner/sharing.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: body.replace("; .", "."),
  });
  await put.body?.cancel();
  expect(await readSharingRecord(owner.fetch, kp)).toEqual({
    status: "invalid",
  });
});

test("two grants for one topic and contact make the record invalid", async () => {
  const kp = await appFolder();
  await expect(
    writeSharingRecord(owner.fetch, {
      kp,
      grants: [amelia, { ...amelia, id: "g-2" }],
      basedOn: "none",
    }),
  ).rejects.toThrow(TypeError);
});

test("the list of shared topics gets an entry with its count, and loses it again", async () => {
  const kp = await appFolder();
  const empty = await readSharedTopicsList(owner.fetch, kp);
  if (empty.status !== "ok" || empty.etag === null) throw new Error("no list");
  expect(empty.entries).toEqual([]);

  expect(
    await writeSharedTopicsList(owner.fetch, {
      kp,
      entries: [{ topic: "food", groups: [], individual: 1 }],
      basedOn: { etag: empty.etag },
    }),
  ).toEqual({ status: "written" });
  const one = await readSharedTopicsList(owner.fetch, kp);
  expect(one.status === "ok" && one.entries).toEqual([
    { topic: "food", groups: [], individual: 1 },
  ]);
  // The memory server's own reading of the list agrees (ADR-0014).
  const asAgent = await ownerAgent.fetch(`${kp}settings/shared-topics.ttl`);
  expect(asAgent.status).toBe(200);
  expect(await asAgent.text()).toContain("food");

  if (one.status !== "ok" || one.etag === null) throw new Error("no list");
  expect(
    await writeSharedTopicsList(owner.fetch, {
      kp,
      entries: [],
      basedOn: { etag: one.etag },
    }),
  ).toEqual({ status: "written" });
  const none = await readSharedTopicsList(owner.fetch, kp);
  expect(none.status === "ok" && none.entries).toEqual([]);
});

test("an entry whose readers are not known names the topic and no number", async () => {
  const kp = await appFolder();
  const list = await readSharedTopicsList(owner.fetch, kp);
  if (list.status !== "ok" || list.etag === null) throw new Error("no list");
  await writeSharedTopicsList(owner.fetch, {
    kp,
    entries: [{ topic: "food", groups: [], individual: null }],
    basedOn: { etag: list.etag },
  });
  const read = await readSharedTopicsList(owner.fetch, kp);
  expect(read.status === "ok" && read.entries).toEqual([
    { topic: "food", groups: [], individual: null },
  ]);
});

test("a list on an outdated version changes nothing", async () => {
  const kp = await appFolder();
  const list = await readSharedTopicsList(owner.fetch, kp);
  if (list.status !== "ok" || list.etag === null) throw new Error("no list");
  await writeSharedTopicsList(owner.fetch, {
    kp,
    entries: [{ topic: "food", groups: [], individual: 1 }],
    basedOn: { etag: list.etag },
  });
  expect(
    await writeSharedTopicsList(owner.fetch, {
      kp,
      entries: [],
      basedOn: { etag: list.etag },
    }),
  ).toEqual({ status: "changed-elsewhere" });
});

test("a grant whose fragment the owner tool would not write makes the record invalid", async () => {
  const kp = await appFolder();
  const put = await owner.fetch(`${kp}owner/sharing.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: [
      "@prefix kp: <https://knowledge-pods.example/vocab#> .",
      `<#g_1> a kp:Grant ; kp:topic "food" ; kp:person <${accounts.reader.webId}> ; kp:grantState kp:granted .`,
    ].join("\n"),
  });
  await put.body?.cancel();
  expect(await readSharingRecord(owner.fetch, kp)).toEqual({
    status: "invalid",
  });
});

// Group grants (ADR-0078; specification 1.2, "The sharing record").
const team: GroupGrant = {
  id: "g-2",
  topic: "project-x",
  group: "team",
  state: "adding",
};

test("a group grant is written relative to the record, with no member, and read back beside a contact's", async () => {
  const kp = await appFolder();
  expect(
    await writeSharingRecord(owner.fetch, {
      kp,
      grants: [amelia],
      groupGrants: [
        team,
        { ...team, id: "g-3", topic: "food", state: "granted" },
      ],
      basedOn: "none",
    }),
  ).toEqual({ status: "written" });

  const read = await readSharingRecord(owner.fetch, kp);
  expect(read.status === "ok" && read.grants).toEqual([amelia]);
  expect(read.status === "ok" && read.groupGrants).toEqual([
    team,
    { ...team, id: "g-3", topic: "food", state: "granted" },
  ]);
  const body = await (await owner.fetch(`${kp}owner/sharing.ttl`)).text();
  expect(body).toContain("groups/team.ttl#group");
  expect(body).not.toContain("grantedAgent> <groups");
});

test("a record with group grants only has no contact grant", async () => {
  const kp = await appFolder();
  await writeSharingRecord(owner.fetch, {
    kp,
    grants: [],
    groupGrants: [{ ...team, secondLookOwed: true }],
    basedOn: "none",
  });
  const read = await readSharingRecord(owner.fetch, kp);
  expect(read).toMatchObject({
    status: "ok",
    grants: [],
    groupGrants: [{ ...team, secondLookOwed: true }],
  });
});

test.each([
  [
    "both a person and a group",
    (person: string) =>
      `kp:person <${person}> ; kp:group <groups/team.ttl#group>`,
  ],
  [
    "a group outside owner/groups/",
    () => "kp:group <../settings/team.ttl#group>",
  ],
  [
    "a group that is no group document's #group",
    () => "kp:group <groups/team.ttl#me>",
  ],
  [
    "a group with a granted agent",
    (person: string) =>
      `kp:group <groups/team.ttl#group> ; kp:grantedAgent <${person}>`,
  ],
  ["a group named as text", () => 'kp:group "team"'],
])("a group grant with %s makes the record invalid", async (_, terms) => {
  const kp = await appFolder();
  const put = await owner.fetch(`${kp}owner/sharing.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: [
      "@prefix kp: <https://knowledge-pods.example/vocab#> .",
      `<#g-1> a kp:Grant ; kp:topic "food" ; ${terms(accounts.reader.webId)} ; kp:grantState kp:granted .`,
    ].join("\n"),
  });
  await put.body?.cancel();
  expect(await readSharingRecord(owner.fetch, kp)).toEqual({
    status: "invalid",
  });
});

test("two grants for one topic and group make the record invalid", async () => {
  const kp = await appFolder();
  await expect(
    writeSharingRecord(owner.fetch, {
      kp,
      grants: [],
      groupGrants: [team, { ...team, id: "g-9" }],
      basedOn: "none",
    }),
  ).rejects.toThrow(TypeError);
  const put = await owner.fetch(`${kp}owner/sharing.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: [
      "@prefix kp: <https://knowledge-pods.example/vocab#> .",
      `<#g-1> a kp:Grant ; kp:topic "food" ; kp:group <groups/team.ttl#group> ; kp:grantState kp:granted .`,
      `<#g-2> a kp:Grant ; kp:topic "food" ; kp:group <groups/team.ttl#group> ; kp:grantState kp:adding .`,
    ].join("\n"),
  });
  await put.body?.cancel();
  expect(await readSharingRecord(owner.fetch, kp)).toEqual({
    status: "invalid",
  });
});

test("the list of shared topics keeps the names of reading groups, and an entry not in its form reads as not known for its topic only", async () => {
  const kp = await appFolder();
  const list = await readSharedTopicsList(owner.fetch, kp);
  if (list.status !== "ok" || list.etag === null) throw new Error("no list");
  await writeSharedTopicsList(owner.fetch, {
    kp,
    entries: [
      { topic: "project-x", groups: ["Team", "Design"], individual: 1 },
      { topic: "work", groups: [], individual: 2 },
    ],
    basedOn: { etag: list.etag },
  });
  const read = await readSharedTopicsList(owner.fetch, kp);
  expect(read.status === "ok" && read.entries).toEqual([
    { topic: "project-x", groups: ["Design", "Team"], individual: 1 },
    { topic: "work", groups: [], individual: 2 },
  ]);

  // A name without a count is not in the form: that topic's readers are
  // not known, and the other entry is still read.
  const put = await owner.fetch(`${kp}settings/shared-topics.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: [
      "@prefix kp: <https://knowledge-pods.example/vocab#> .",
      '<> kp:sharedTopic "project-x", "work" .',
      '<#project-x> kp:readingGroupName "Team" .',
      "<#work> kp:individualReaders 2 .",
    ].join("\n"),
  });
  await put.body?.cancel();
  const mixed = await readSharedTopicsList(owner.fetch, kp);
  expect(mixed.status === "ok" && mixed.entries).toEqual([
    { topic: "project-x", groups: [], individual: null },
    { topic: "work", groups: [], individual: 2 },
  ]);
});
