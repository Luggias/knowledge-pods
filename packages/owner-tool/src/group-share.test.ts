// Sharing with personal groups (task 5.6; specification 1.5, "How an
// entry is kept, for groups"; ADR-0003, ADR-0044, ADR-0054, ADR-0078):
// the group grant, the group's block in the ACL, the entry with the
// group's name and the count of individual people, the members, the
// name, and what the next run does after a stop.
import {
  grantDirectoryUrl,
  itemContext,
  itemFileName,
  readGrantDirectory,
  readersLine,
} from "@knowledge-pods/core";
import { afterAll, beforeAll, expect, inject, test, vi } from "vitest";
import { signedIn } from "../../../test/signed-in.js";
import { accountLogin, accountLogout } from "./account.js";
import { enterAgent } from "./agent.js";
import { addContact, removeContact, setDefaultAgent } from "./contacts.js";
import {
  aclOf,
  addGroup,
  blockOf,
  compareGroups,
  memberAdd,
  memberRemove,
  removeGroup,
  renameGroup,
  replaceDefaultAgent,
  shareAddGroup,
  shareCancel,
  shareRemoveGroup,
} from "./group-share.js";
import {
  contactRemoveCommand,
  removeFromNames,
  shareAddCommand,
  shareRemoveCommand,
} from "./commands.js";
import {
  groupMemberAddCommand,
  shareRemoveGroupCommand,
  syncCommand,
} from "./group-commands.js";
import type { ProfileCheck } from "./group-share.js";
import { writeGrantDirectory } from "./grants.js";
import { readGroup } from "./groups.js";
import { setGroupBlock } from "./topic-acl.js";
import { completePendingRenames, removeTopic, renameTopic } from "./topics.js";
import { setUpPod } from "./pod-setup.js";
import { shareAdd, shareRemove } from "./share.js";
import { readSharedTopicsList, readSharingRecord } from "./sharing.js";

// Each test chains several owner-tool runs against the Solid server, and
// every run first completes what is pending (some 70 requests each); the
// CI runner takes up to six times as long as a laptop, so these tests get
// 60 s instead of the 20 s every file has by default.
vi.setConfig({ testTimeout: 60_000 });

const base = inject("solidServerUrl");
const accounts = inject("solidAccounts");
const agents = inject("solidAgents");
type Session = Awaited<ReturnType<typeof signedIn>>;
const sessions: Record<string, Session> = {};

beforeAll(async () => {
  sessions.owner = await signedIn(accounts.owner);
  sessions.readerAgent = await signedIn(agents.reader);
});

afterAll(async () => {
  for (const session of Object.values(sessions)) await session.close();
});

const owner = accounts.owner.webId;
const amelia = { person: accounts.reader.webId, agent: agents.reader.webId };
// The member's account has no agent in the test setup; the address book
// names one that only the ACLs and grant directories use.
const bob = {
  person: accounts.member.webId,
  agent: `${base}member/knowledge-pods/agents/default#id`,
};
// Every profile names the agent the address book holds.
const checkProfile = () => Promise.resolve("ok" as const);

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
      name: `g${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`,
      settings: { webId: owner },
    }),
  });
  const created = (await response.json()) as { pod?: string };
  await accountLogout(fetch, login.account);
  if (created.pod === undefined) throw new Error(`pod: ${response.status}`);
  return created.pod;
}

// A Pod set up with the owner's agent, the contacts amelia and bob, and
// the group team ("Team") with amelia.
async function appFolder(): Promise<string> {
  const pod = await newPod();
  expect((await setUpPod(sessions.owner.fetch, { pod, owner })).status).toBe(
    "set-up",
  );
  const kp = `${pod}knowledge-pods/`;
  expect(
    (await enterAgent(sessions.owner.fetch, kp, agents.owner.webId)).status,
  ).toBe("entered");
  for (const [handle, c] of [
    ["amelia", amelia],
    ["bob", bob],
  ] as const)
    expect(
      (
        await addContact(sessions.owner.fetch, {
          kp,
          contact: {
            handle,
            name: handle,
            person: c.person,
            defaultAgent: c.agent,
          },
        })
      ).status,
    ).toBe("added");
  expect(
    await addGroup(sessions.owner.fetch, { kp, group: "team", name: "Team" }),
  ).toEqual({ status: "added", name: "Team" });
  expect(
    await memberAdd(sessions.owner.fetch, {
      kp,
      owner,
      group: "team",
      ...amelia,
    }),
  ).toMatchObject({ status: "added", notInEffect: [] });
  return kp;
}

async function item(
  kp: string,
  topic: string,
  sensitivity: "low" | "high",
  content: string,
): Promise<string> {
  const identifier = `urn:uuid:${crypto.randomUUID()}`;
  const response = await sessions.owner.fetch(
    `${kp}memory/${topic}/${itemFileName(identifier)}`,
    {
      method: "PUT",
      headers: { "content-type": "application/ld+json" },
      body: JSON.stringify({
        "@context": itemContext,
        "@id": "",
        "@type": "MemoryItem",
        identifier,
        memoryType: "semantic",
        topic,
        content,
        tags: [],
        sensitivity,
        confidence: 0.9,
        onwardSharing: "allowed",
        aboutOtherPerson: false,
        "prov:wasAttributedTo": agents.owner.webId,
        "prov:generatedAtTime": "2026-12-19T10:00:00Z",
      }),
    },
  );
  await response.body?.cancel();
  expect(response.ok).toBe(true);
  return identifier;
}

const status = async (session: Session, url: string) => {
  const response = await session.fetch(url);
  await response.body?.cancel();
  return response.status;
};

async function entryOf(kp: string, topic: string) {
  const list = await readSharedTopicsList(sessions.owner.fetch, kp);
  if (list.status !== "ok") throw new Error(list.status);
  return list.entries.find((e) => e.topic === topic);
}

async function lineOf(kp: string, topic: string) {
  const entry = await entryOf(kp, topic);
  return readersLine(topic, entry ?? "not-listed");
}

async function groupGrantsOf(kp: string) {
  const record = await readSharingRecord(sessions.owner.fetch, kp);
  if (record.status === "none") return [];
  if (record.status !== "ok") throw new Error(record.status);
  return record.groupGrants;
}

async function aclText(kp: string, topic: string) {
  const response = await sessions.owner.fetch(`${kp}memory/${topic}/.acl`);
  return response.status === 404 ? null : response.text();
}

const team = (kp: string, topic = "work") => ({
  kp,
  owner,
  topic,
  group: "team",
  checkProfile,
});

test("a topic shared with a group gets the group's block, its grant and an entry naming the group", async () => {
  const kp = await appFolder();
  const plain = await item(kp, "work", "low", "We ship on Fridays.");

  expect(await shareAddGroup(sessions.owner.fetch, team(kp))).toMatchObject({
    status: "shared",
    firstReader: true,
    already: false,
  });

  expect(await groupGrantsOf(kp)).toMatchObject([
    { topic: "work", group: "team", state: "granted" },
  ]);
  expect(await entryOf(kp, "work")).toEqual({
    topic: "work",
    groups: ["Team"],
    individual: 0,
  });
  expect(await lineOf(kp, "work")).toBe('work: "Team"');
  const acl = await aclText(kp, "work");
  expect(acl).toContain("group-team");
  expect(acl).toContain("owner/groups/team.ttl#group");
  const folder = `${kp}memory/work/`;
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

  // Again: the group reads it already, nothing is written.
  expect(await shareAddGroup(sessions.owner.fetch, team(kp))).toMatchObject({
    status: "shared",
    already: true,
  });
});

test("a person who reads through a named group leaves the count, and is counted again when they leave it", async () => {
  const kp = await appFolder();
  // project-x is no topic of a new Pod.
  await sessions.owner.fetch(`${kp}memory/project-x/`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
  });
  expect(
    await shareAddGroup(sessions.owner.fetch, team(kp, "project-x")),
  ).toMatchObject({ status: "shared" });
  for (const c of [amelia, bob])
    expect(
      await shareAdd(sessions.owner.fetch, {
        kp,
        owner,
        topic: "project-x",
        contact: { person: c.person, agents: [c.agent] },
      }),
    ).toMatchObject({ status: "shared" });
  // The example of specification 1.5: Amelia reads through "Team".
  expect(await entryOf(kp, "project-x")).toEqual({
    topic: "project-x",
    groups: ["Team"],
    individual: 1,
  });
  expect(await lineOf(kp, "project-x")).toBe('project-x: "Team" and 1 person');

  // Out of the group, she reads on through her own grant and is counted.
  expect(
    await memberRemove(sessions.owner.fetch, {
      kp,
      owner,
      group: "team",
      person: amelia.person,
    }),
  ).toMatchObject({
    status: "removed",
    topics: ["project-x"],
    notInEffect: [],
  });
  expect(await entryOf(kp, "project-x")).toEqual({
    topic: "project-x",
    groups: ["Team"],
    individual: 2,
  });
  const acl = await aclText(kp, "project-x");
  expect(acl).toContain("group-team");
  expect(await status(sessions.readerAgent, `${kp}memory/project-x/`)).toBe(
    200,
  );

  // A contact removal keeps a group member's access through the group.
  await memberAdd(sessions.owner.fetch, {
    kp,
    owner,
    group: "team",
    ...amelia,
  });
  expect(await entryOf(kp, "project-x")).toMatchObject({ individual: 1 });
  expect(
    await shareRemove(sessions.owner.fetch, {
      kp,
      owner,
      topic: "project-x",
      contact: { person: amelia.person, agents: [amelia.agent] },
    }),
  ).toMatchObject({ status: "removed", stillReads: false });
  expect(await status(sessions.readerAgent, `${kp}memory/project-x/`)).toBe(
    200,
  );
  expect(await entryOf(kp, "project-x")).toMatchObject({
    groups: ["Team"],
    individual: 1,
  });
  const directory = await readGrantDirectory(
    sessions.readerAgent.fetch,
    kp,
    agents.reader.webId,
    { asReader: true },
  );
  expect(directory.status === "ok" && directory.containers).toEqual([
    `${kp}memory/project-x/`,
  ]);
});

test("a renamed group's entries name its new name; its own name in another case is allowed, another group's is not", async () => {
  const kp = await appFolder();
  await shareAddGroup(sessions.owner.fetch, team(kp));
  expect(
    await renameGroup(sessions.owner.fetch, {
      kp,
      owner,
      group: "team",
      name: "  Devs ",
    }),
  ).toEqual({ status: "renamed", name: "Devs", entriesNotWritten: [] });
  expect(await entryOf(kp, "work")).toMatchObject({ groups: ["Devs"] });
  expect(
    await renameGroup(sessions.owner.fetch, {
      kp,
      owner,
      group: "team",
      name: "DEVS",
    }),
  ).toMatchObject({ status: "renamed", name: "DEVS" });
  await addGroup(sessions.owner.fetch, { kp, group: "family", name: "Family" });
  for (const name of [
    "devs",
    "De\u0301vs".normalize("NFC") === "Dévs" ? "DEVS" : "DEVS",
  ])
    expect(
      await addGroup(sessions.owner.fetch, { kp, group: "other", name }),
    ).toEqual({ status: "group-name-taken" });
  expect(
    await renameGroup(sessions.owner.fetch, {
      kp,
      owner,
      group: "family",
      name: "devs",
    }),
  ).toEqual({ status: "group-name-taken" });
  expect(
    await addGroup(sessions.owner.fetch, { kp, group: "family", name: "X" }),
  ).toEqual({ status: "group-exists" });
  expect(
    await addGroup(sessions.owner.fetch, { kp, group: "x", name: " " }),
  ).toEqual({ status: "group-name-empty" });
});

test("taking a group away removes its block, its directories and its name, and the last reader takes the topic off the list", async () => {
  const kp = await appFolder();
  await shareAddGroup(sessions.owner.fetch, team(kp));
  expect(
    await removeGroup(sessions.owner.fetch, {
      kp,
      owner,
      group: "team",
      topics: ["work"],
    }),
  ).toEqual({ status: "group-has-topics", topics: ["work"] });

  expect(await shareRemoveGroup(sessions.owner.fetch, team(kp))).toEqual({
    status: "removed",
    hadGrant: true,
  });
  expect(await groupGrantsOf(kp)).toEqual([]);
  expect(await entryOf(kp, "work")).toBeUndefined();
  expect(await aclText(kp, "work")).toBeNull();
  expect(await status(sessions.readerAgent, `${kp}memory/work/`)).toBe(403);
  const directory = await readGrantDirectory(
    sessions.readerAgent.fetch,
    kp,
    agents.reader.webId,
    { asReader: true },
  );
  expect(directory.status).not.toBe("ok");

  expect(
    await removeGroup(sessions.owner.fetch, {
      kp,
      owner,
      group: "team",
      topics: ["work"],
    }),
  ).toEqual({ status: "removed" });
  expect(await readGroup(sessions.owner.fetch, kp, "team")).toEqual({
    status: "none",
  });
});

test("an item that meets a rule stops the group's first reader until the owner decides", async () => {
  const kp = await appFolder();
  const secret = await item(kp, "work", "high", "A salary.");
  expect(await shareAddGroup(sessions.owner.fetch, team(kp))).toEqual({
    status: "decision-needed",
    items: [secret],
  });
  expect(await entryOf(kp, "work")).toEqual({
    topic: "work",
    groups: ["Team"],
    individual: 0,
  });
  expect(await groupGrantsOf(kp)).toMatchObject([{ state: "adding" }]);
  expect(await aclText(kp, "work")).toBeNull();

  expect(
    await shareAddGroup(sessions.owner.fetch, {
      ...team(kp),
      decide: () => Promise.resolve({ [secret]: "release" as const }),
    }),
  ).toMatchObject({ status: "shared", released: 1, firstReader: true });
  expect(
    await status(
      sessions.readerAgent,
      `${kp}memory/work/${itemFileName(secret)}`,
    ),
  ).toBe(200);
});

test("a group without members keeps its block, reads nothing, and is not the topic's first reader for a later member", async () => {
  const kp = await appFolder();
  await addGroup(sessions.owner.fetch, { kp, group: "empty", name: "Empty" });
  expect(
    await shareAddGroup(sessions.owner.fetch, {
      ...team(kp),
      group: "empty",
    }),
  ).toMatchObject({ status: "shared" });
  expect(await aclText(kp, "work")).toContain("group-empty");
  expect(await entryOf(kp, "work")).toEqual({
    topic: "work",
    groups: ["Empty"],
    individual: 0,
  });
  // Bob joins: the topic's first reader, so its review runs first.
  const secret = await item(kp, "work", "high", "A plan.");
  expect(
    await memberAdd(sessions.owner.fetch, {
      kp,
      owner,
      group: "empty",
      ...bob,
    }),
  ).toMatchObject({ status: "added", notInEffect: ["work"] });
  expect(await aclText(kp, "work")).not.toContain("member/profile/card#me");
  expect(
    await memberAdd(sessions.owner.fetch, {
      kp,
      owner,
      group: "empty",
      ...bob,
      decide: () => Promise.resolve({ [secret]: "keep-private" as const }),
    }),
  ).toMatchObject({ status: "added", topics: ["work"], notInEffect: [] });
  expect(await aclText(kp, "work")).toContain("member/profile/card#me");
});

// ------------------------------------------------------- stop points

// A fetch that fails, as a stopped run, at each request `matches`
// picks; every other request goes through.
function stoppingAt(
  fetchFn: typeof fetch,
  matches: (method: string, url: string) => boolean,
): typeof fetch {
  return (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? "GET";
    if (matches(method, url)) {
      return Promise.reject(
        Object.assign(new TypeError("fetch failed"), {
          cause: new Error("stop"),
        }),
      );
    }
    return fetchFn(input, init);
  };
}

// Where a run stops: the nth request of `method` to an address that
// ends with `part` (a factory, so that each run counts from its start).
type StopAt = () => (method: string, url: string) => boolean;
const nth =
  (method: string, part: string, n = 1): StopAt =>
  () => {
    let seen = 0;
    return (m, url) =>
      m === method && url.split("?")[0].includes(part) && ++seen === n;
  };

// The first two such requests: a step tried again once stops too.
const twice =
  (method: string, part: string): StopAt =>
  () => {
    let seen = 0;
    return (m, url) =>
      m === method && url.split("?")[0].includes(part) && ++seen <= 2;
  };

const sync = (kp: string, ask?: (g: string, p: string) => Promise<boolean>) =>
  compareGroups(sessions.owner.fetch, {
    kp,
    owner,
    checkProfile,
    ...(ask === undefined ? {} : { ask }),
  });

async function teamBlock(kp: string, topic = "work") {
  const acl = await aclOf(sessions.owner.fetch, { kp, owner, topic });
  if ("status" in acl) throw new Error(acl.reason);
  const agents = blockOf(acl, kp, "team")?.agents;
  return agents === undefined ? null : [...agents].sort();
}

const reads =
  (topic = "work") =>
  (kp: string) =>
    status(sessions.readerAgent, `${kp}memory/${topic}/`);

// At every stop the entry names the group whose block grants anyone.
async function namesTheGroup(kp: string, topic = "work") {
  const block = await teamBlock(kp, topic);
  if (block !== null && block.length > 0)
    expect((await entryOf(kp, topic))?.groups).toContain("Team");
}

const bobReadsWork = (kp: string) =>
  shareAdd(sessions.owner.fetch, {
    kp,
    owner,
    topic: "work",
    contact: { person: bob.person, agents: [bob.agent] },
  });

const addStops = [
  ["after step 1", nth("PUT", "settings/shared-topics.ttl"), false],
  ["after steps 2 and 3", nth("PUT", "memory/work/.acl"), false],
  ["after steps 4 and 5", nth("PUT", "grants/"), true],
  ["after steps 6 and 7", nth("PUT", "owner/sharing.ttl", 2), true],
] as const;

test.each(
  addStops.flatMap(([step, at, readable]) =>
    (
      [
        ["a first reader", false],
        ["a topic with readers", true],
      ] as const
    ).map(([kind, others]) => [step, kind, at, readable, others] as const),
  ),
)(
  "kp share add --group stopped %s, for %s, is completed by the next run and by the command again",
  async (_, __, at, readable, others) => {
    const kp = await appFolder();
    if (others)
      expect(await bobReadsWork(kp)).toMatchObject({ status: "shared" });
    const stopped = await shareAddGroup(
      stoppingAt(sessions.owner.fetch, at()),
      team(kp),
    );
    expect(stopped.status).toBe("stopped");
    expect(await reads()(kp)).toBe(readable ? 200 : 403);
    await namesTheGroup(kp);
    if (others)
      expect(await entryOf(kp, "work")).toMatchObject({ individual: 1 });

    expect(await sync(kp)).toMatchObject({ status: "done", stops: [] });
    await namesTheGroup(kp);
    expect(await shareAddGroup(sessions.owner.fetch, team(kp))).toMatchObject({
      status: "shared",
    });
    expect(await groupGrantsOf(kp)).toMatchObject([{ state: "granted" }]);
    expect(await entryOf(kp, "work")).toEqual({
      topic: "work",
      groups: ["Team"],
      individual: others ? 1 : 0,
    });
    expect(await reads()(kp)).toBe(200);
  },
);

// The directory written, its ACL not: it names the topic already, but
// only the owner may read it.
const again = [
  [
    "kp share add --group",
    (kp: string) => shareAddGroup(sessions.owner.fetch, team(kp)),
    { status: "shared", already: false },
  ],
  ["any run", (kp: string) => sync(kp), { status: "done", stops: [] }],
] as const;
test.each(
  again.flatMap(([by, run, outcome]) =>
    [
      ["a first reader", false] as const,
      ["a topic with readers", true] as const,
    ].map(([kind, others]) => [kind, by, others, run, outcome] as const),
  ),
)(
  "kp share add --group, for %s, stopped before a grant directory's ACL gets it from %s, and the agent reads its directory",
  async (_, __, others, run, outcome) => {
    const kp = await appFolder();
    if (others) await bobReadsWork(kp);
    const stopped = await shareAddGroup(
      stoppingAt(sessions.owner.fetch, nth("PUT", ".ttl.acl")()),
      team(kp),
    );
    expect(stopped).toMatchObject({ status: "stopped", at: "grant-directory" });
    const asReader = () =>
      readGrantDirectory(sessions.readerAgent.fetch, kp, agents.reader.webId, {
        asReader: true,
      });
    expect(await asReader()).toEqual({ status: "none" });

    expect(await run(kp)).toMatchObject(outcome);
    expect(await asReader()).toMatchObject({
      status: "ok",
      containers: [`${kp}memory/work/`],
    });
    expect(await groupGrantsOf(kp)).toMatchObject([{ state: "granted" }]);
  },
);

test.each([
  ["after step 1", nth("PUT", "memory/work/.acl"), true],
  ["after steps 2 and 3", nth("DELETE", "grants/"), false],
  ["after step 4", nth("PUT", "settings/shared-topics.ttl"), false],
  ["after step 5", nth("PUT", "owner/sharing.ttl", 2), false],
] as const)(
  "kp share remove --group stopped %s leaves no grant removing after the next run",
  async (_, at, readable) => {
    const kp = await appFolder();
    await bobReadsWork(kp);
    await shareAddGroup(sessions.owner.fetch, team(kp));
    const stopped = await shareRemoveGroup(
      stoppingAt(sessions.owner.fetch, at()),
      team(kp),
    );
    expect(stopped.status).toBe("stopped");
    expect(await reads()(kp)).toBe(readable ? 200 : 403);
    await namesTheGroup(kp);
    expect(await entryOf(kp, "work")).toMatchObject({ individual: 1 });

    expect(await sync(kp)).toMatchObject({ status: "done", stops: [] });
    expect(await groupGrantsOf(kp)).toEqual([]);
    expect(await entryOf(kp, "work")).toEqual({
      topic: "work",
      groups: [],
      individual: 1,
    });
    expect(await reads()(kp)).toBe(403);
    expect(
      (await readGrantDirectory(sessions.owner.fetch, kp, agents.reader.webId))
        .status,
    ).toBe("none");
  },
);

test("kp share cancel of a review with a group grant, stopped after removing the grants, takes the topic off the list when run again", async () => {
  const kp = await appFolder();
  await item(kp, "work", "high", "A salary.");
  expect(await shareAddGroup(sessions.owner.fetch, team(kp))).toMatchObject({
    status: "decision-needed",
  });
  expect(
    await shareCancel(
      stoppingAt(
        sessions.owner.fetch,
        nth("PUT", "settings/shared-topics.ttl")(),
      ),
      { kp, owner, topic: "work" },
    ),
  ).toMatchObject({ status: "stopped" });
  expect(await groupGrantsOf(kp)).toEqual([]);
  expect(
    await shareCancel(sessions.owner.fetch, { kp, owner, topic: "work" }),
  ).toEqual({ status: "cancelled", removed: 0 });
  expect(await entryOf(kp, "work")).toBeUndefined();
  expect(
    await shareCancel(sessions.owner.fetch, { kp, owner, topic: "work" }),
  ).toEqual({ status: "no-review" });
});

test("kp share cancel is refused once the group's block grants a reader", async () => {
  const kp = await appFolder();
  await shareAddGroup(sessions.owner.fetch, team(kp));
  expect(
    await shareCancel(sessions.owner.fetch, { kp, owner, topic: "work" }),
  ).toEqual({ status: "review-has-reader" });
});

test.each([
  ["after step 1", nth("PUT", "memory/work/.acl"), true],
  ["after step 1", nth("PUT", "memory/work/.acl"), false],
  ["after step 2", nth("PUT", "grants/"), true],
])(
  "kp group member add stopped %s, answered %s by a later run",
  async (_, at, yes) => {
    const kp = await appFolder();
    await shareAddGroup(sessions.owner.fetch, team(kp));
    const stopped = await memberAdd(stoppingAt(sessions.owner.fetch, at()), {
      kp,
      owner,
      group: "team",
      ...bob,
    });
    expect(stopped).toMatchObject({ status: "added", notInEffect: ["work"] });
    await namesTheGroup(kp);
    const blockAfterStop = await teamBlock(kp);
    if (blockAfterStop?.includes(bob.person)) {
      // The block has the member: any run completes the rest.
      expect(await sync(kp)).toMatchObject({
        stops: [],
        additionsNotInEffect: [],
      });
    } else {
      // Not in effect: reported without a terminal, asked with one.
      expect(await sync(kp)).toMatchObject({
        additionsNotInEffect: [
          { group: "team", person: bob.person, topics: ["work"] },
        ],
      });
      expect(await sync(kp, () => Promise.resolve(yes))).toMatchObject({
        stops: [],
        additionsNotInEffect: [],
      });
    }
    const group = await readGroup(sessions.owner.fetch, kp, "team");
    const members = group.status === "ok" ? group.group.members : [];
    expect(members.includes(bob.person)).toBe(yes);
    expect((await teamBlock(kp))?.includes(bob.person)).toBe(yes);
    expect(await entryOf(kp, "work")).toEqual({
      topic: "work",
      groups: ["Team"],
      individual: 0,
    });
  },
);

test.each([
  ["after step 1", twice("PUT", "memory/work/.acl"), true],
  ["after step 3", nth("DELETE", "grants/"), false],
])(
  "kp group member remove stopped %s is completed by the next run",
  async (_, at, readable) => {
    const kp = await appFolder();
    await memberAdd(sessions.owner.fetch, { kp, owner, group: "team", ...bob });
    await shareAddGroup(sessions.owner.fetch, team(kp));
    const stopped = await memberRemove(stoppingAt(sessions.owner.fetch, at()), {
      kp,
      owner,
      group: "team",
      person: amelia.person,
    });
    expect(stopped).toMatchObject({ notInEffect: ["work"] });
    expect(await reads()(kp)).toBe(readable ? 200 : 403);
    await namesTheGroup(kp);
    expect(await sync(kp)).toMatchObject({ stops: [] });
    expect(await teamBlock(kp)).toEqual([bob.agent, bob.person].sort());
    expect(await reads()(kp)).toBe(403);
    expect(
      (await readGrantDirectory(sessions.owner.fetch, kp, agents.reader.webId))
        .status,
    ).toBe("none");
  },
);

test("a member removed from a group whose contact grant they hold is counted again, one too many at a stop, never too few", async () => {
  const kp = await appFolder();
  await shareAddGroup(sessions.owner.fetch, team(kp));
  await shareAdd(sessions.owner.fetch, {
    kp,
    owner,
    topic: "work",
    contact: { person: amelia.person, agents: [amelia.agent] },
  });
  expect(await entryOf(kp, "work")).toMatchObject({ individual: 0 });
  await memberRemove(
    stoppingAt(sessions.owner.fetch, twice("PUT", "memory/work/.acl")()),
    { kp, owner, group: "team", person: amelia.person },
  );
  expect(await entryOf(kp, "work")).toMatchObject({
    groups: ["Team"],
    individual: 1,
  });
  expect(await sync(kp)).toMatchObject({ stops: [] });
  expect(await teamBlock(kp)).toEqual([]);
  expect(await entryOf(kp, "work")).toMatchObject({ individual: 1 });
  expect(await reads()(kp)).toBe(200);
});

test("kp group rename stopped after the group document shows the old name until the next run", async () => {
  const kp = await appFolder();
  await shareAddGroup(sessions.owner.fetch, team(kp));
  expect(
    await renameGroup(
      stoppingAt(
        sessions.owner.fetch,
        nth("PUT", "settings/shared-topics.ttl")(),
      ),
      { kp, owner, group: "team", name: "Devs" },
    ),
  ).toEqual({ status: "renamed", name: "Devs", entriesNotWritten: ["work"] });
  expect(await lineOf(kp, "work")).toBe('work: "Team"');
  await sync(kp);
  expect(await lineOf(kp, "work")).toBe('work: "Devs"');
});

test.each([
  ["after step 1", nth("PUT", "owner/groups/team.ttl")],
  ["after step 2", nth("PUT", "memory/work/.acl")],
  ["after step 3, the ACL", nth("PUT", "grants/")],
  ["after step 3", nth("PUT", "memory/work/.acl", 2)],
  ["after step 4, the ACL", nth("DELETE", "grants/")],
  ["after step 5, the record", nth("PUT", "owner/groups/team.ttl", 2)],
] as const)(
  "the replacement of a member's default agent stopped %s is completed by the next run",
  async (_, at) => {
    const second = `${base}reader/knowledge-pods/agents/second#id`;
    const kp = await appFolder();
    await shareAddGroup(sessions.owner.fetch, team(kp));
    const stopped = await replaceDefaultAgent(
      stoppingAt(sessions.owner.fetch, at()),
      { kp, owner, handle: "amelia", agent: second },
    );
    expect("stops" in stopped && stopped.stops.length === 0).toBe(false);
    // No block names an agent nobody knows: the readers stay known.
    expect((await entryOf(kp, "work"))?.individual).toBe(0);
    await namesTheGroup(kp);
    expect(await sync(kp)).toMatchObject({ stops: [] });
    expect(await teamBlock(kp)).toEqual([amelia.person, second].sort());
    const group = await readGroup(sessions.owner.fetch, kp, "team");
    expect(group.status === "ok" && group.group.members).toEqual(
      [amelia.person, second].sort(),
    );
    expect(await reads()(kp)).toBe(403);
    expect(await entryOf(kp, "work")).toMatchObject({ individual: 0 });
  },
);

// ---- from the security review of this branch

test("a yes to a member addition not in effect grants nothing when the member's profile names another agent", async () => {
  const kp = await appFolder();
  await shareAddGroup(sessions.owner.fetch, team(kp));
  await memberAdd(
    stoppingAt(sessions.owner.fetch, nth("PUT", "memory/work/.acl")()),
    {
      kp,
      owner,
      group: "team",
      ...bob,
    },
  );
  const done = await compareGroups(sessions.owner.fetch, {
    kp,
    owner,
    ask: () => Promise.resolve(true),
    checkProfile: (person) =>
      Promise.resolve(
        person === bob.person ? "default-agent-changed" : ("ok" as const),
      ),
  });
  expect(done).toMatchObject({
    stops: [{ group: "team", stop: { reason: "default-agent-changed" } }],
    additionsNotInEffect: [
      { group: "team", person: bob.person, topics: ["work"] },
    ],
  });
  expect((await teamBlock(kp))?.includes(bob.person)).toBe(false);
});

test("kp share add --group checks the agents the group document names, also when the address book cannot be read", async () => {
  const kp = await appFolder();
  const gone = await sessions.owner.fetch(`${kp}owner/contacts.ttl`, {
    method: "DELETE",
  });
  await gone.body?.cancel();
  const checked: [string, string | null][] = [];
  const refused = await shareAddGroup(sessions.owner.fetch, {
    ...team(kp),
    checkProfile: (person, agent) => {
      checked.push([person, agent]);
      return Promise.resolve("contact-profile-unreadable");
    },
  });
  expect(refused).toMatchObject({
    status: "stopped",
    reason: "contact-profile-unreadable",
  });
  expect(checked).toEqual([[amelia.person, amelia.agent]]);
  expect(await groupGrantsOf(kp)).toEqual([]);
});

test.each([
  ["another contact's grant", "grant"],
  ["another group member", "group"],
  ["the owner", "owner"],
] as const)(
  "the replacement of a default agent by one that %s names is refused and writes nothing",
  async (_, whose) => {
    const kp = await appFolder();
    if (whose === "grant")
      expect(await bobReadsWork(kp)).toMatchObject({ status: "shared" });
    if (whose === "group")
      await memberAdd(sessions.owner.fetch, {
        kp,
        owner,
        group: "team",
        ...bob,
      });
    const refused = await replaceDefaultAgent(sessions.owner.fetch, {
      kp,
      owner,
      handle: "amelia",
      agent: whose === "owner" ? owner : bob.agent,
    });
    expect(refused).toMatchObject({
      status: "stopped",
      reason: whose === "owner" ? "contact-is-owner" : "agent-of-another-grant",
    });
    const group = await readGroup(sessions.owner.fetch, kp, "team");
    expect(group.status === "ok" && group.group.actsFor[amelia.agent]).toBe(
      amelia.person,
    );
  },
);

test("a sharing record that is absent leaves every group block, and the topic's readers are not known", async () => {
  const kp = await appFolder();
  await shareAddGroup(sessions.owner.fetch, team(kp));
  const gone = await sessions.owner.fetch(`${kp}owner/sharing.ttl`, {
    method: "DELETE",
  });
  await gone.body?.cancel();
  expect(await sync(kp)).toMatchObject({
    recordUnusable: true,
    blocksRemoved: [],
  });
  expect(await teamBlock(kp)).toEqual([amelia.agent, amelia.person].sort());
  expect(await lineOf(kp, "work")).toBe("work: shared, readers not known");
  // Nothing new is granted until the record is put right.
  expect(
    await shareAddGroup(sessions.owner.fetch, team(kp, "food")),
  ).toMatchObject({ status: "stopped", reason: "record-missing" });
  expect(
    await memberAdd(sessions.owner.fetch, {
      kp,
      owner,
      group: "team",
      ...bob,
    }),
  ).toMatchObject({ status: "stopped", reason: "record-missing" });
  // A member removed then leaves the block, found through the ACL.
  expect(
    await memberRemove(sessions.owner.fetch, {
      kp,
      owner,
      group: "team",
      person: amelia.person,
    }),
  ).toMatchObject({ status: "removed", topics: ["work"] });
  expect(await teamBlock(kp)).toEqual([]);
});

test("kp group member remove goes on for a group that is not valid, with every agent tied to the person", async () => {
  const kp = await appFolder();
  await shareAddGroup(sessions.owner.fetch, team(kp));
  // An older agent of hers, which the address book no longer names.
  const older = `${base}reader/knowledge-pods/agents/older#id`;
  const acl = await aclOf(sessions.owner.fetch, team(kp));
  if ("status" in acl || acl.own === null) throw new Error("acl");
  expect(
    (
      await setGroupBlock(
        sessions.owner.fetch,
        `${kp}memory/work/`,
        {
          owner,
          ownerAgents: acl.ownerAgents,
          seeAlso: `${kp}owner/groups/team.ttl#group`,
          fragment: "group-team",
          agents: [amelia.person, amelia.agent, older],
        },
        { basedOn: { etag: acl.own.etag } },
      )
    ).status,
  ).toBe("written");
  const put = await sessions.owner.fetch(`${kp}owner/groups/team.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: `<#group> a <http://www.w3.org/2006/vcard/ns#Group> ;
  <http://www.w3.org/2006/vcard/ns#fn> "Team", "Other" ;
  <http://www.w3.org/2006/vcard/ns#hasMember> <${amelia.person}>, <${amelia.agent}>, <${older}> .
<${amelia.agent}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${amelia.person}> .
<${older}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${amelia.person}> .`,
  });
  await put.body?.cancel();
  expect(put.ok).toBe(true);
  const { writeGrantDirectory } = await import("./grants.js");
  expect(
    (
      await writeGrantDirectory(sessions.owner.fetch, {
        kp,
        owner,
        agent: older,
        person: amelia.person,
        containers: [`${kp}memory/work/`],
        basedOn: "none",
      })
    ).status,
  ).toBe("written");
  expect(
    await memberRemove(sessions.owner.fetch, {
      kp,
      owner,
      group: "team",
      person: amelia.person,
    }),
  ).toMatchObject({ status: "removed", topics: ["work"] });
  expect(await teamBlock(kp)).toEqual([]);
  expect(await reads()(kp)).toBe(403);
  // Its grant directory no longer names the topic either.
  const directory = await readGrantDirectory(sessions.owner.fetch, kp, older);
  expect(directory.status === "ok" ? directory.containers : []).toEqual([]);
});

test("kp group member remove of a group whose document is no Turtle takes out what is known and is not in effect while the block names anyone", async () => {
  const kp = await appFolder();
  await shareAddGroup(sessions.owner.fetch, team(kp));
  // An older agent of hers, which only the group document named.
  const older = `${base}reader/knowledge-pods/agents/older#id`;
  const acl = await aclOf(sessions.owner.fetch, team(kp));
  if ("status" in acl || acl.own === null) throw new Error("acl");
  await setGroupBlock(
    sessions.owner.fetch,
    `${kp}memory/work/`,
    {
      owner,
      ownerAgents: acl.ownerAgents,
      seeAlso: `${kp}owner/groups/team.ttl#group`,
      fragment: "group-team",
      agents: [amelia.person, amelia.agent, older],
    },
    { basedOn: { etag: acl.own.etag } },
  );
  const put = await sessions.owner.fetch(`${kp}owner/groups/team.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: "<#group> a <<< not turtle",
  });
  await put.body?.cancel();
  expect(
    await memberRemove(sessions.owner.fetch, {
      kp,
      owner,
      group: "team",
      person: amelia.person,
    }),
  ).toMatchObject({
    status: "removed",
    topics: ["work"],
    notInEffect: ["work"],
  });
  expect(await teamBlock(kp)).toEqual([older]);
  expect(await reads()(kp)).toBe(403);
  // Run again: still not in effect, since the older agent reads.
  const again = () =>
    memberRemove(sessions.owner.fetch, {
      kp,
      owner,
      group: "team",
      person: amelia.person,
    });
  expect(await again()).toMatchObject({ notInEffect: ["work"] });
  // Once the block names no one, the removal is done.
  const fresh = await aclOf(sessions.owner.fetch, team(kp));
  if ("status" in fresh || fresh.own === null) throw new Error("acl");
  await setGroupBlock(
    sessions.owner.fetch,
    `${kp}memory/work/`,
    {
      owner,
      ownerAgents: fresh.ownerAgents,
      seeAlso: `${kp}owner/groups/team.ttl#group`,
      fragment: "group-team",
      agents: [],
    },
    { basedOn: { etag: fresh.own.etag } },
  );
  expect(await again()).toMatchObject({ notInEffect: [] });
});

test("kp group member remove of a group whose document is no Turtle also checks a topic only its grant names", async () => {
  const kp = await appFolder();
  await shareAddGroup(sessions.owner.fetch, team(kp));
  const older = `${base}reader/knowledge-pods/agents/older#id`;
  const acl = await aclOf(sessions.owner.fetch, team(kp));
  if ("status" in acl || acl.own === null) throw new Error("acl");
  await setGroupBlock(
    sessions.owner.fetch,
    `${kp}memory/work/`,
    {
      owner,
      ownerAgents: acl.ownerAgents,
      seeAlso: `${kp}owner/groups/team.ttl#group`,
      fragment: "group-team",
      agents: [older],
    },
    { basedOn: { etag: acl.own.etag } },
  );
  // A hand edit took the topic off the topic list; its grant stays.
  const { Parser } = await import("n3");
  const { topicListUrl, writeTopicList } = await import("./topics.js");
  const url = topicListUrl(kp);
  const got = await sessions.owner.fetch(url);
  const etag = got.headers.get("etag");
  if (etag === null) throw new Error("etag");
  const quads = new Parser({ baseIRI: url })
    .parse(await got.text())
    .filter((q) => q.subject.value !== `${url}#work`);
  expect(await writeTopicList(sessions.owner.fetch, kp, quads, etag)).toBe(
    null,
  );
  const put = await sessions.owner.fetch(`${kp}owner/groups/team.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: "<#group> a <<< not turtle",
  });
  await put.body?.cancel();
  expect(
    await memberRemove(sessions.owner.fetch, {
      kp,
      owner,
      group: "team",
      person: amelia.person,
    }),
  ).toMatchObject({ status: "removed", notInEffect: ["work"] });
});

test("kp share remove --group whose record cannot be written stops before the block goes", async () => {
  const kp = await appFolder();
  await shareAddGroup(sessions.owner.fetch, team(kp));
  expect(
    await shareRemoveGroup(
      stoppingAt(sessions.owner.fetch, twice("PUT", "owner/sharing.ttl")()),
      team(kp),
    ),
  ).toMatchObject({ status: "stopped" });
  expect(await teamBlock(kp)).toEqual([amelia.agent, amelia.person].sort());
  expect(await groupGrantsOf(kp)).toMatchObject([{ state: "granted" }]);
  expect(await lineOf(kp, "work")).toBe('work: "Team"');
});

test("a group document naming a member that is no WebID is not valid", async () => {
  const kp = await appFolder();
  const put = await sessions.owner.fetch(`${kp}owner/groups/odd.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: `<#group> a <http://www.w3.org/2006/vcard/ns#Group> ;
  <http://www.w3.org/2006/vcard/ns#fn> "Odd" ;
  <http://www.w3.org/2006/vcard/ns#hasMember> <urn:example:someone> .`,
  });
  await put.body?.cancel();
  expect(put.ok).toBe(true);
  expect(
    await shareAddGroup(sessions.owner.fetch, { ...team(kp), group: "odd" }),
  ).toMatchObject({ status: "stopped", reason: "group-invalid" });
  expect(await groupGrantsOf(kp)).toEqual([]);
});

test("kp share cancel takes out the empty block of a group grant still adding", async () => {
  const kp = await appFolder();
  expect(
    await addGroup(sessions.owner.fetch, { kp, group: "solo", name: "Solo" }),
  ).toEqual({ status: "added", name: "Solo" });
  const solo = { ...team(kp), group: "solo" };
  expect(
    await shareAddGroup(
      stoppingAt(sessions.owner.fetch, nth("PUT", "owner/sharing.ttl", 2)()),
      solo,
    ),
  ).toMatchObject({ status: "stopped" });
  const acl = await aclOf(sessions.owner.fetch, solo);
  if ("status" in acl) throw new Error(acl.reason);
  expect(blockOf(acl, kp, "solo")?.agents).toEqual([]);
  expect(
    await shareCancel(sessions.owner.fetch, { kp, owner, topic: "work" }),
  ).toEqual({ status: "cancelled", removed: 1 });
  const after = await aclOf(sessions.owner.fetch, solo);
  if ("status" in after) throw new Error(after.reason);
  expect(blockOf(after, kp, "solo")).toBeUndefined();
  expect(await sync(kp)).toMatchObject({ blocksRemoved: [], stops: [] });
});

test("every run reports a contact grant without the contact's new default agent", async () => {
  const kp = await appFolder();
  expect(await bobReadsWork(kp)).toMatchObject({ status: "shared" });
  const second = `${base}member/knowledge-pods/agents/second#id`;
  expect(
    await setDefaultAgent(sessions.owner.fetch, {
      kp,
      handle: "bob",
      agent: second,
    }),
  ).toMatchObject({ status: "written" });
  expect(await sync(kp)).toMatchObject({
    stops: [{ topic: "work", stop: { reason: "replacement-unfinished" } }],
  });
});

test.each([
  ["another person's agent", "agent"],
  ["the owner", "owner"],
] as const)(
  "kp group member add refuses %s and writes nothing",
  async (_, what) => {
    const kp = await appFolder();
    const refused = await memberAdd(sessions.owner.fetch, {
      kp,
      owner,
      group: "team",
      ...(what === "owner"
        ? { person: owner, agent: agents.owner.webId }
        : { person: bob.person, agent: amelia.agent }),
    });
    expect(refused).toMatchObject({
      status: "stopped",
      reason: what === "owner" ? "contact-is-owner" : "agent-of-another-grant",
    });
    const group = await readGroup(sessions.owner.fetch, kp, "team");
    expect(group.status === "ok" && group.group.members).toEqual(
      [amelia.agent, amelia.person].sort(),
    );
  },
);

// ---- from the third agent review of this branch

const ctxOf = (kp: string) => ({
  fetch: sessions.owner.fetch,
  owner,
  kp,
  report: () => {},
});

test("kp share add --group completes a granted grant whose block was deleted by hand, after the command's own run", async () => {
  const kp = await appFolder();
  // Bob's own grant keeps the ACL when the block goes.
  await bobReadsWork(kp);
  await shareAddGroup(sessions.owner.fetch, team(kp));
  const acl = await aclOf(sessions.owner.fetch, team(kp));
  if ("status" in acl || acl.own === null) throw new Error("acl");
  expect(
    (
      await setGroupBlock(
        sessions.owner.fetch,
        `${kp}memory/work/`,
        {
          owner,
          ownerAgents: acl.ownerAgents,
          seeAlso: `${kp}owner/groups/team.ttl#group`,
          fragment: "group-team",
          agents: null,
        },
        { basedOn: { etag: acl.own.etag } },
      )
    ).status,
  ).toBe("written");
  await compareGroups(sessions.owner.fetch, {
    kp,
    owner,
    checkProfile,
    exceptGrants: [{ topic: "work", group: "team" }],
  });
  expect(await shareAddGroup(sessions.owner.fetch, team(kp))).toMatchObject({
    status: "shared",
    already: false,
  });
  expect(await teamBlock(kp)).toEqual([amelia.agent, amelia.person].sort());
});

test("kp contact remove is refused for a member of a group that is not valid", async () => {
  const kp = await appFolder();
  const put = await sessions.owner.fetch(`${kp}owner/groups/team.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: `<#group> a <http://www.w3.org/2006/vcard/ns#Group> ;
  <http://www.w3.org/2006/vcard/ns#fn> "Team", "Other" ;
  <http://www.w3.org/2006/vcard/ns#hasMember> <${amelia.person}> .`,
  });
  await put.body?.cancel();
  const refused = contactRemoveCommand(ctxOf(kp), "amelia");
  await expect(refused).rejects.toMatchObject({ code: "contact-in-use" });
  await expect(refused).rejects.toThrow(/correct .*owner\/groups\/team\.ttl/);
});

test("a block with a seeAlso that is no IRI is taken out, and a group document naming the owner gives them no place in a block", async () => {
  const kp = await appFolder();
  await shareAddGroup(sessions.owner.fetch, team(kp));
  const text = await aclText(kp, "work");
  if (text === null) throw new Error("acl");
  const odd = await sessions.owner.fetch(`${kp}memory/work/.acl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: `${text}
<#odd> <http://www.w3.org/2000/01/rdf-schema#seeAlso> "a b" ;
  <http://www.w3.org/ns/auth/acl#agent> <${bob.person}> ;
  <http://www.w3.org/ns/auth/acl#accessTo> <./> ;
  <http://www.w3.org/ns/auth/acl#mode> <http://www.w3.org/ns/auth/acl#Read> .`,
  });
  await odd.body?.cancel();
  expect(odd.ok).toBe(true);
  expect(await sync(kp)).toMatchObject({ blocksRemoved: [{ seeAlso: "a b" }] });
  expect(await aclText(kp, "work")).not.toContain(bob.person);

  const put = await sessions.owner.fetch(`${kp}owner/groups/team.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: `<#group> a <http://www.w3.org/2006/vcard/ns#Group> ;
  <http://www.w3.org/2006/vcard/ns#fn> "Team" ;
  <http://www.w3.org/2006/vcard/ns#hasMember> <${amelia.person}>, <${amelia.agent}>, <${owner}> .
<${amelia.agent}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${amelia.person}> .`,
  });
  await put.body?.cancel();
  // The owner's own profile names their default agent: it is not asked.
  const ownerUnchecked: ProfileCheck = (person) =>
    Promise.resolve(person === owner ? "default-agent-changed" : "ok");
  // An agent a hand edit ties to the owner is checked, and refused here.
  const tiedToOwner = `${base}member/knowledge-pods/agents/stray#id`;
  const withStray = await sessions.owner.fetch(`${kp}owner/groups/team.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: `<#group> a <http://www.w3.org/2006/vcard/ns#Group> ;
  <http://www.w3.org/2006/vcard/ns#fn> "Team" ;
  <http://www.w3.org/2006/vcard/ns#hasMember> <${amelia.person}>, <${amelia.agent}>, <${owner}>, <${tiedToOwner}> .
<${amelia.agent}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${amelia.person}> .
<${tiedToOwner}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${owner}> .`,
  });
  await withStray.body?.cancel();
  expect(
    await shareAddGroup(sessions.owner.fetch, {
      ...team(kp, "food"),
      checkProfile: ownerUnchecked,
    }),
  ).toMatchObject({ status: "stopped", reason: "default-agent-changed" });
  expect(await aclText(kp, "food")).toBeNull();
  await sessions.owner
    .fetch(`${kp}owner/groups/team.ttl`, {
      method: "PUT",
      headers: { "content-type": "text/turtle" },
      body: `<#group> a <http://www.w3.org/2006/vcard/ns#Group> ;
  <http://www.w3.org/2006/vcard/ns#fn> "Team" ;
  <http://www.w3.org/2006/vcard/ns#hasMember> <${amelia.person}>, <${amelia.agent}>, <${owner}> .
<${amelia.agent}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${amelia.person}> .`,
    })
    .then((r) => r.body?.cancel());
  expect(
    await shareAddGroup(sessions.owner.fetch, {
      ...team(kp, "food"),
      checkProfile: ownerUnchecked,
    }),
  ).toMatchObject({ status: "shared" });
  expect(await teamBlock(kp, "food")).toEqual(
    [amelia.agent, amelia.person].sort(),
  );
  // Nor does the next run miss the owner in a block.
  expect(await sync(kp)).toMatchObject({ additionsNotInEffect: [] });
});

// The owner is the reader of no grant directory: a group document edited
// by hand to say that a member's agent acts for the owner stops no run,
// and above all no removal.
test.each([
  [
    "another group",
    (kp: string) => shareRemoveGroupCommand(ctxOf(kp), "food", "other"),
    "food",
    bob.person,
  ],
  [
    "a contact",
    (kp: string) => shareRemoveCommand(ctxOf(kp), "work", "bob"),
    "work",
    bob.person,
  ],
  [
    "the group itself",
    (kp: string) => shareRemoveGroupCommand(ctxOf(kp), "work", "team"),
    "work",
    amelia.agent,
  ],
] as const)(
  "with a group document that ties a member's agent to the owner, kp sync runs and %s is taken away",
  async (_, removal, topic, gone) => {
    const kp = await appFolder();
    await addGroup(sessions.owner.fetch, { kp, group: "other", name: "Other" });
    await memberAdd(sessions.owner.fetch, {
      kp,
      owner,
      group: "other",
      ...bob,
    });
    await bobReadsWork(kp);
    expect(await shareAddGroup(sessions.owner.fetch, team(kp))).toMatchObject({
      status: "shared",
    });
    expect(
      await shareAddGroup(sessions.owner.fetch, {
        ...team(kp, "food"),
        group: "other",
      }),
    ).toMatchObject({ status: "shared" });
    const put = await sessions.owner.fetch(`${kp}owner/groups/team.ttl`, {
      method: "PUT",
      headers: { "content-type": "text/turtle" },
      body: `<#group> a <http://www.w3.org/2006/vcard/ns#Group> ;
  <http://www.w3.org/2006/vcard/ns#fn> "Team" ;
  <http://www.w3.org/2006/vcard/ns#hasMember> <${amelia.person}>, <${amelia.agent}>, <${owner}> .
<${amelia.agent}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${owner}> .`,
    });
    await put.body?.cancel();
    expect(put.ok).toBe(true);

    expect(await sync(kp)).toMatchObject({ status: "done", stops: [] });
    const granted = async () => {
      const acl = await aclOf(sessions.owner.fetch, { kp, owner, topic });
      if ("status" in acl) throw new Error(acl.reason);
      return acl.others;
    };
    expect(await granted()).toContain(gone);
    expect(await removal(kp)).toMatchObject({ exit: 0 });
    expect(await granted()).not.toContain(gone);
  },
);

test("a block whose rdfs:seeAlso is a blank node is taken out, and stays out", async () => {
  const kp = await appFolder();
  await shareAddGroup(sessions.owner.fetch, team(kp));
  const text = await aclText(kp, "work");
  if (text === null) throw new Error("acl");
  const odd = await sessions.owner.fetch(`${kp}memory/work/.acl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: `${text}
<#blank> <http://www.w3.org/2000/01/rdf-schema#seeAlso> [] ;
  <http://www.w3.org/ns/auth/acl#agent> <${bob.person}> ;
  <http://www.w3.org/ns/auth/acl#accessTo> <./> ;
  <http://www.w3.org/ns/auth/acl#mode> <http://www.w3.org/ns/auth/acl#Read> .`,
  });
  await odd.body?.cancel();
  expect(odd.ok).toBe(true);
  expect(await sync(kp)).toMatchObject({ blocksRemoved: [{ seeAlso: "_:" }] });
  expect(await aclText(kp, "work")).not.toContain(bob.person);
  expect(await sync(kp)).toMatchObject({ blocksRemoved: [] });
});

test("kp group member add whose review needs a decision exits 2 with the items", async () => {
  const kp = await appFolder();
  await addGroup(sessions.owner.fetch, { kp, group: "empty", name: "Empty" });
  await shareAddGroup(sessions.owner.fetch, { ...team(kp), group: "empty" });
  const secret = await item(kp, "work", "high", "A plan.");
  await expect(
    groupMemberAddCommand(
      ctxOf(kp),
      "empty",
      "bob",
      { everyRole: true },
      { checkProfile },
    ),
  ).rejects.toMatchObject({
    code: "decision-needed",
    exit: 2,
    extra: { items: [secret], notInEffect: ["work"] },
  });
});

test("kp share add --contact finishes a group removal under way before a pending rename copies the old ACL", async () => {
  const kp = await appFolder();
  // Bob's own grant keeps the ACL when the group's block goes.
  await bobReadsWork(kp);
  await shareAddGroup(sessions.owner.fetch, team(kp));
  // Something that is no item keeps the rename from being completed.
  const odd = await sessions.owner.fetch(`${kp}memory/work/sub/x.jsonld`, {
    method: "PUT",
    headers: { "content-type": "application/ld+json" },
    body: "{}",
  });
  await odd.body?.cancel();
  // No ACL can be written: the rename stops before the new name has one,
  // then the removal before the old one's is changed.
  const noAcl: typeof fetch = (input, init) =>
    init?.method === "PUT" &&
    (input instanceof Request ? input.url : input.toString()).endsWith("/.acl")
      ? Promise.resolve(new Response(null, { status: 500 }))
      : sessions.owner.fetch(input, init);
  expect(
    await renameTopic(noAcl, { kp, owner, from: "work", to: "jobs" }),
  ).toMatchObject({ status: "half-way" });
  await expect(
    shareRemoveGroupCommand({ ...ctxOf(kp), fetch: noAcl }, "work", "team"),
  ).rejects.toThrow();
  expect(await aclText(kp, "work")).toContain("reader/profile/card#me");

  await shareAddCommand(
    ctxOf(kp),
    "food",
    { contact: "bob", everyRole: true },
    { checkProfile },
  );
  for (const topic of ["work", "jobs"])
    expect((await aclText(kp, topic)) ?? "").not.toContain(
      "reader/profile/card#me",
    );
});

// A Pod whose rename of work to jobs stopped before jobs got an ACL, with
// amelia as a reader of work, through the group team or as a contact.
async function renamedHalfWay(
  reader: "the group" | "the contact",
  options: { stuck: boolean; bobReads: boolean },
) {
  const kp = await appFolder();
  if (options.bobReads) await bobReadsWork(kp);
  if (reader === "the group")
    await shareAddGroup(sessions.owner.fetch, team(kp));
  else
    await shareAdd(sessions.owner.fetch, {
      kp,
      owner,
      topic: "work",
      contact: { person: amelia.person, agents: [amelia.agent] },
    });
  expect(await aclText(kp, "work")).toContain("reader/profile/card#me");
  if (options.stuck) {
    // Something that is no item keeps the rename from being completed.
    const odd = await sessions.owner.fetch(`${kp}memory/work/sub/x.jsonld`, {
      method: "PUT",
      headers: { "content-type": "application/ld+json" },
      body: "{}",
    });
    await odd.body?.cancel();
  }
  /** Refuses every change of a document whose address ends so. */
  const refusing =
    (end: string): typeof fetch =>
    (input, init) =>
      ["PUT", "DELETE"].includes(init?.method ?? "") &&
      (input instanceof Request ? input.url : input.toString()).endsWith(end)
        ? Promise.resolve(new Response(null, { status: 500 }))
        : sessions.owner.fetch(input, init);
  expect(
    await renameTopic(refusing("/.acl"), {
      kp,
      owner,
      from: "work",
      to: "jobs",
    }),
  ).toMatchObject({ status: "half-way" });
  return {
    kp,
    refusing,
    removeReader: (named: string, fetchFn = sessions.owner.fetch) => {
      const ctx = { ...ctxOf(kp), fetch: fetchFn };
      return reader === "the group"
        ? shareRemoveGroupCommand(ctx, named, "team")
        : shareRemoveCommand(ctx, named, "amelia");
    },
    readsNeither: async () => {
      for (const topic of ["work", "jobs"])
        expect((await aclText(kp, topic)) ?? "", topic).not.toContain(
          "reader/profile/card#me",
        );
    },
    noGrantLeft: async () => {
      const record = await readSharingRecord(sessions.owner.fetch, kp);
      if (record.status !== "ok") throw new Error(record.status);
      expect(record.groupGrants).toEqual([]);
      expect(record.grants.map((g) => g.person)).not.toContain(amelia.person);
    },
  };
}

const runs = {
  "kp sync": (kp: string, fetchFn: typeof fetch) =>
    syncCommand({ ...ctxOf(kp), fetch: fetchFn }),
  "kp share add --contact": (kp: string, fetchFn: typeof fetch) =>
    shareAddCommand(
      { ...ctxOf(kp), fetch: fetchFn },
      "food",
      { contact: "bob", everyRole: true },
      { checkProfile },
    ),
};

test.each([
  ["the group", "jobs", "kp share add --contact", "completed", "the only"],
  ["the group", "jobs", "kp sync", "completed", "the only"],
  ["the group", "work", "kp sync", "stuck", "not the only"],
  ["the contact", "jobs", "kp sync", "completed", "the only"],
  ["the contact", "work", "kp sync", "stuck", "not the only"],
] as const)(
  "%s taken off %s while its rename is pending reads neither name after a stop and %s, the rename then %s, as %s reader",
  async (reader, named, command, rename, others) => {
    const { kp, refusing, removeReader, readsNeither, noGrantLeft } =
      await renamedHalfWay(reader, {
        stuck: rename === "stuck",
        bobReads: others === "not the only",
      });
    await expect(removeReader(named, refusing("/.acl"))).rejects.toThrow();

    await runs[command](kp, sessions.owner.fetch);
    await readsNeither();
    // The run after it finds nothing to give back either.
    await syncCommand(ctxOf(kp));
    await readsNeither();
    await noGrantLeft();
    expect(await status(sessions.owner, `${kp}memory/work/`)).toBe(
      rename === "completed" ? 404 : 200,
    );
  },
);

test.each([
  ["the group", "work"],
  ["the group", "jobs"],
  ["the contact", "work"],
  ["the contact", "jobs"],
] as const)(
  "%s taken off %s, stopped during a pending rename, is out of both names once the same command runs again",
  async (reader, named) => {
    const { kp, refusing, removeReader, readsNeither, noGrantLeft } =
      await renamedHalfWay(reader, { stuck: false, bobReads: true });
    await expect(removeReader(named, refusing("/.acl"))).rejects.toThrow();
    // One more run whose write of the old ACL fails copies nothing.
    await runs["kp share add --contact"](
      kp,
      refusing("memory/work/.acl"),
    ).catch(() => null);
    expect((await aclText(kp, "jobs")) ?? "").not.toContain(
      "reader/profile/card#me",
    );

    expect(await removeReader(named)).toMatchObject({
      result: { status: "removed" },
    });
    await readsNeither();
    await noGrantLeft();
    // The rename waited for the removal and is completed now.
    await syncCommand(ctxOf(kp));
    expect(await aclText(kp, "work")).toBeNull();
    expect(await aclText(kp, "jobs")).toContain("member/profile/card#me");
    await readsNeither();
  },
);

test.each(["the group", "the contact"] as const)(
  "%s taken off the old name is out of the new one when the command itself completes the rename",
  async (reader) => {
    const { kp, removeReader, readsNeither, noGrantLeft } =
      await renamedHalfWay(reader, { stuck: false, bobReads: true });
    expect(await removeReader("work")).toMatchObject({
      result: { status: "removed", topic: "jobs", hadGrant: true },
    });
    expect(await aclText(kp, "jobs")).toContain("member/profile/card#me");
    await readsNeither();
    await noGrantLeft();
  },
);

test.each([
  ["work", "the record", "owner/sharing.ttl"],
  ["jobs", "the record", "owner/sharing.ttl"],
  ["work", "the list of shared topics", "settings/shared-topics.ttl"],
])(
  "a contact taken off %s during a pending rename leaves both ACLs although %s cannot be written",
  async (named, _, end) => {
    const { kp, refusing, removeReader, readsNeither } = await renamedHalfWay(
      "the contact",
      { stuck: true, bobReads: true },
    );
    // Both names have their ACL now, the rename still stops.
    await syncCommand(ctxOf(kp));
    expect(await aclText(kp, "jobs")).toContain("reader/profile/card#me");
    await expect(removeReader(named, refusing(end))).rejects.toThrow();
    await readsNeither();
    await syncCommand(ctxOf(kp)).catch(() => null);
    await readsNeither();
  },
);

// Refuses the first read of the sharing record once `armed`.
const oneReadFailing = () => {
  const state = { armed: false };
  const fetchFn: typeof fetch = (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    if (
      state.armed &&
      (init?.method ?? "GET") === "GET" &&
      url.endsWith("owner/sharing.ttl")
    ) {
      state.armed = false;
      return Promise.resolve(new Response(null, { status: 500 }));
    }
    return sessions.owner.fetch(input, init);
  };
  return { state, fetchFn };
};

test("a pending rename copies no ACL when it cannot read whether a removal is open", async () => {
  const { kp, refusing, removeReader, readsNeither, noGrantLeft } =
    await renamedHalfWay("the contact", { stuck: false, bobReads: true });
  await expect(removeReader("jobs", refusing("/.acl"))).rejects.toThrow();
  // The removal is done for jobs, which has no ACL, and open for work.
  await runs["kp share add --contact"](kp, refusing("memory/work/.acl")).catch(
    () => null,
  );
  // The rename lists the old container, then reads the record once more.
  const { state, fetchFn } = oneReadFailing();
  let failed = false;
  const done = await completePendingRenames(
    (input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      if (url.endsWith("memory/work/") && !failed) failed = state.armed = true;
      return fetchFn(input, init);
    },
    { kp, owner },
  );
  expect([failed, state.armed]).toEqual([true, false]);
  expect(done).toMatchObject([{ from: "work", stop: { at: "record" } }]);
  expect((await aclText(kp, "jobs")) ?? "").not.toContain(
    "reader/profile/card#me",
  );

  await syncCommand(ctxOf(kp));
  await syncCommand(ctxOf(kp));
  await readsNeither();
  await noGrantLeft();
});

test("a removal during a pending rename marks both names although the first read of the record fails", async () => {
  const { kp } = await renamedHalfWay("the group", {
    stuck: false,
    bobReads: true,
  });
  const { state, fetchFn } = oneReadFailing();
  state.armed = true;
  await expect(
    removeFromNames(
      { ...ctxOf(kp), fetch: fetchFn },
      "jobs",
      ["work", "jobs"],
      { group: "team" },
      () => Promise.resolve({ status: "stopped", at: "acl", reason: "test" }),
    ),
  ).rejects.toThrow();
  expect(state.armed).toBe(false);
  expect(
    (await groupGrantsOf(kp)).map((g) => `${g.topic} ${g.state}`).sort(),
  ).toEqual(["jobs removing", "work removing"]);
});

test.each(["the group", "the contact"] as const)(
  "%s taken off the new name before its container exists is out of the old one, and the command succeeds",
  async (reader) => {
    const { kp, removeReader, readsNeither, noGrantLeft } =
      await renamedHalfWay(reader, { stuck: false, bobReads: true });
    const gone = await sessions.owner.fetch(`${kp}memory/jobs/`, {
      method: "DELETE",
    });
    await gone.body?.cancel();
    expect(gone.ok).toBe(true);
    // The command's own run cannot make the container either.
    const noFolder: typeof fetch = (input, init) =>
      init?.method === "PUT" &&
      (input instanceof Request ? input.url : input.toString()).endsWith(
        "memory/jobs/",
      )
        ? Promise.resolve(new Response(null, { status: 500 }))
        : sessions.owner.fetch(input, init);
    expect(await removeReader("jobs", noFolder)).toMatchObject({
      result: { status: "removed", topic: "work", hadGrant: true },
    });
    await readsNeither();
    await syncCommand(ctxOf(kp));
    await syncCommand(ctxOf(kp));
    await readsNeither();
    await noGrantLeft();
  },
);

test("any run writes a missing ACL again with the block of the group's grant", async () => {
  const kp = await appFolder();
  await shareAddGroup(sessions.owner.fetch, team(kp));
  const gone = await sessions.owner.fetch(`${kp}memory/work/.acl`, {
    method: "DELETE",
  });
  await gone.body?.cancel();
  expect(await reads()(kp)).toBe(403);
  expect(await sync(kp)).toMatchObject({ stops: [] });
  expect(await teamBlock(kp)).toEqual([amelia.agent, amelia.person].sort());
  expect(await reads()(kp)).toBe(200);
  expect(await groupGrantsOf(kp)).toMatchObject([{ state: "granted" }]);
});

test("a group block deleted by hand makes the grant an addition not finished, completed by kp share add --group", async () => {
  const kp = await appFolder();
  await bobReadsWork(kp);
  await shareAddGroup(sessions.owner.fetch, team(kp));
  const acl = await aclOf(sessions.owner.fetch, { kp, owner, topic: "work" });
  if ("status" in acl || acl.own === null) throw new Error("acl");
  const edited = await setGroupBlock(
    sessions.owner.fetch,
    `${kp}memory/work/`,
    {
      owner,
      ownerAgents: acl.ownerAgents,
      seeAlso: `${kp}owner/groups/team.ttl#group`,
      fragment: "group-team",
      agents: null,
    },
    { basedOn: { etag: acl.own.etag } },
  );
  expect(edited.status).toBe("written");
  expect(await reads()(kp)).toBe(403);

  expect(await sync(kp)).toMatchObject({
    additionUnfinished: [{ topic: "work", group: "team" }],
    stops: [],
  });
  expect(await groupGrantsOf(kp)).toMatchObject([{ state: "adding" }]);
  // Too many readers named, never too few.
  expect(await entryOf(kp, "work")).toEqual({
    topic: "work",
    groups: ["Team"],
    individual: 1,
  });
  expect(await shareAddGroup(sessions.owner.fetch, team(kp))).toMatchObject({
    status: "shared",
  });
  expect(await reads()(kp)).toBe(200);
  expect(await groupGrantsOf(kp)).toMatchObject([{ state: "granted" }]);
});

test("a group block added by hand, without a grant, is taken out, and the entry's readers are not known", async () => {
  const kp = await appFolder();
  await bobReadsWork(kp);
  await addGroup(sessions.owner.fetch, { kp, group: "family", name: "Family" });
  const acl = await aclOf(sessions.owner.fetch, { kp, owner, topic: "work" });
  if ("status" in acl || acl.own === null) throw new Error("acl");
  await setGroupBlock(
    sessions.owner.fetch,
    `${kp}memory/work/`,
    {
      owner,
      ownerAgents: acl.ownerAgents,
      seeAlso: `${kp}owner/groups/family.ttl#group`,
      fragment: "group-family",
      agents: [amelia.agent],
    },
    { basedOn: { etag: acl.own.etag } },
  );
  expect(await reads()(kp)).toBe(200);
  expect(await sync(kp)).toMatchObject({
    blocksRemoved: [
      { topic: "work", seeAlso: `${kp}owner/groups/family.ttl#group` },
    ],
    stops: [],
  });
  expect(await reads()(kp)).toBe(403);
  expect(await lineOf(kp, "work")).toBe("work: shared, readers not known");
});

test("an invalid group makes its topics 'shared, readers not known'", async () => {
  const kp = await appFolder();
  await shareAddGroup(sessions.owner.fetch, team(kp));
  const broken = await sessions.owner.fetch(`${kp}owner/groups/team.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: "<#group> a <http://www.w3.org/2006/vcard/ns#Group> .",
  });
  await broken.body?.cancel();
  expect(await sync(kp)).toMatchObject({
    invalid: [{ id: "team", problem: "not-valid" }],
  });
  expect(await lineOf(kp, "work")).toBe("work: shared, readers not known");
  expect(
    await shareAddGroup(sessions.owner.fetch, { ...team(kp), topic: "food" }),
  ).toMatchObject({ status: "stopped", reason: "group-invalid" });
});

test("two runs at once that leave a readable topic off the list are repaired by the next run", async () => {
  const kp = await appFolder();
  await shareAddGroup(sessions.owner.fetch, team(kp));
  // Another device's kp share cancel took the topic off the list.
  const { readSharedTopicsList: list, writeSharedTopicsList } =
    await import("./sharing.js");
  const listed = await list(sessions.owner.fetch, kp);
  if (listed.status !== "ok" || listed.etag === null) throw new Error("list");
  await writeSharedTopicsList(sessions.owner.fetch, {
    kp,
    entries: listed.entries.filter((e) => e.topic !== "work"),
    basedOn: { etag: listed.etag },
  });
  expect(await sync(kp)).toMatchObject({ repaired: ["work"], stops: [] });
  expect(await entryOf(kp, "work")).toEqual({
    topic: "work",
    groups: ["Team"],
    individual: 0,
  });
});

async function grantTopics(kp: string) {
  const record = await readSharingRecord(sessions.owner.fetch, kp);
  if (record.status !== "ok") throw new Error(record.status);
  return [...record.grants, ...record.groupGrants].map((g) => g.topic).sort();
}

test.each([
  ["without a stop", null],
  ["at the copy of the grants", nth("PUT", "owner/sharing.ttl", 1)],
  ["after the copy of the grants", nth("PUT", "settings/shared-topics.ttl", 1)],
  ["at the removal of the old grants", nth("PUT", "owner/sharing.ttl", 2)],
  ["after the removal of the old grants", nth("PUT", "settings/topics.ttl", 2)],
] as const)(
  "kp topic rename takes the grants of contacts and groups along, %s, and is completed forward",
  async (_, at) => {
    const kp = await appFolder();
    await bobReadsWork(kp);
    await shareAddGroup(sessions.owner.fetch, team(kp));
    const renamed = await renameTopic(
      at === null
        ? sessions.owner.fetch
        : stoppingAt(sessions.owner.fetch, at()),
      { kp, owner, from: "work", to: "job" },
    );
    if (at === null) expect(renamed).toEqual({ status: "renamed" });
    else {
      expect(renamed.status).toBe("half-way");
      // Until the last step, each name has its grants and its entry.
      for (const topic of ["work", "job"]) {
        const entry = await entryOf(kp, topic);
        if ((await grantTopics(kp)).includes(topic) && entry !== undefined)
          expect(entry).toEqual({ topic, groups: ["Team"], individual: 1 });
        if ((await reads(topic)(kp)) === 200)
          expect(entry?.groups).toContain("Team");
      }
      const done = await completePendingRenames(sessions.owner.fetch, {
        kp,
        owner,
      });
      expect(done).toMatchObject([{ from: "work", to: "job", stop: null }]);
      expect(await sync(kp)).toMatchObject({ stops: [] });
    }
    expect(await grantTopics(kp)).toEqual(["job", "job"]);
    expect(await groupGrantsOf(kp)).toMatchObject([
      { topic: "job", group: "team", state: "granted" },
    ]);
    expect(await entryOf(kp, "work")).toBeUndefined();
    expect(await entryOf(kp, "job")).toEqual({
      topic: "job",
      groups: ["Team"],
      individual: 1,
    });
    expect(await reads("job")(kp)).toBe(200);
    const directory = await readGrantDirectory(
      sessions.readerAgent.fetch,
      kp,
      agents.reader.webId,
      { asReader: true },
    );
    expect(directory.status === "ok" && directory.containers).toEqual([
      `${kp}memory/job/`,
    ]);
  },
);

// A valid team.ttl edited by hand: Amelia's agent said to act for Carol,
// a member no block names yet.
const carol = "https://carol.example/profile/card#me";
async function tieToCarol(kp: string) {
  const put = await sessions.owner.fetch(`${kp}owner/groups/team.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: `<#group> a <http://www.w3.org/2006/vcard/ns#Group> ;
  <http://www.w3.org/2006/vcard/ns#fn> "Team" ;
  <http://www.w3.org/2006/vcard/ns#hasMember> <${amelia.person}>, <${amelia.agent}>, <${carol}> .
<${amelia.agent}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${carol}> .`,
  });
  await put.body?.cancel();
  expect(put.ok).toBe(true);
}

test.each([
  ["with its ACL", false, true, "amelia"],
  ["whose ACL is missing", true, true, "amelia"],
  ["whose ACL is missing, without a contact grant", true, false, null],
] as const)(
  "a run hands a grant directory %s to nobody whom only a group document edited by hand names",
  async (_, missing, contactGrant, reader) => {
    const kp = await appFolder();
    if (contactGrant)
      expect(
        await shareAdd(sessions.owner.fetch, {
          kp,
          owner,
          topic: "food",
          contact: { person: amelia.person, agents: [amelia.agent] },
        }),
      ).toMatchObject({ status: "shared" });
    await shareAddGroup(sessions.owner.fetch, team(kp));
    const directory = `${await grantDirectoryUrl(kp, amelia.agent)}.acl`;
    if (missing) {
      const gone = await sessions.owner.fetch(directory, { method: "DELETE" });
      await gone.body?.cancel();
    }
    await tieToCarol(kp);

    await sync(kp);
    const acl = await sessions.owner.fetch(directory);
    const text = await acl.text();
    expect(acl.status).toBe(reader === null ? 404 : 200);
    expect(text).not.toContain("carol.example");
    if (reader !== null) expect(text).toContain("reader/profile/card#me");
  },
);

// Dave is no contact, but a member the block names.
test.each([
  ["its contact grant names", true, 200],
  ["the address book names", false, 404],
] as const)(
  "a group grant any run completes hands an agent's directory to nobody but the person %s, and reports it",
  async (_, contactGrant, expected) => {
    const kp = await appFolder();
    const dave = "https://dave.example/profile/card#me";
    if (contactGrant)
      await shareAdd(sessions.owner.fetch, {
        kp,
        owner,
        topic: "food",
        contact: { person: amelia.person, agents: [amelia.agent] },
      });
    const edit = async (person: string) => {
      const put = await sessions.owner.fetch(`${kp}owner/groups/team.ttl`, {
        method: "PUT",
        headers: { "content-type": "text/turtle" },
        body: `<#group> a <http://www.w3.org/2006/vcard/ns#Group> ;
  <http://www.w3.org/2006/vcard/ns#fn> "Team" ;
  <http://www.w3.org/2006/vcard/ns#hasMember> <${amelia.person}>, <${amelia.agent}>, <${dave}> .
<${amelia.agent}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${person}> .`,
      });
      await put.body?.cancel();
      expect(put.ok).toBe(true);
    };
    await edit(amelia.person);
    await shareAddGroup(
      stoppingAt(sessions.owner.fetch, nth("PUT", "owner/sharing.ttl", 2)()),
      team(kp),
    );
    expect(await groupGrantsOf(kp)).toMatchObject([{ state: "adding" }]);
    const directory = `${await grantDirectoryUrl(kp, amelia.agent)}.acl`;
    const gone = await sessions.owner.fetch(directory, { method: "DELETE" });
    await gone.body?.cancel();
    await edit(dave);

    // Every run reports it, until the group document is put right.
    for (let run = 0; run < 2; run++)
      expect((await sync(kp)).stops).toMatchObject([
        {
          topic: "work",
          group: "team",
          stop: { at: "grant-directory", reason: "person-not-confirmed" },
        },
      ]);
    expect(await groupGrantsOf(kp)).toMatchObject([{ state: "granted" }]);
    const acl = await sessions.owner.fetch(directory);
    const text = await acl.text();
    expect(acl.status).toBe(expected);
    expect(text).not.toContain("dave.example");

    await edit(amelia.person);
    expect(await sync(kp)).toMatchObject({ stops: [] });
    expect(
      await readGrantDirectory(sessions.readerAgent.fetch, kp, amelia.agent, {
        asReader: true,
      }),
    ).toMatchObject({ status: "ok" });
    expect(await reads("work")(kp)).toBe(200);
  },
);

test.each([
  ["missing", 404, "address-book-missing"],
  ["not valid", null, "address-book-invalid"],
  ["answered with 500", 500, "address-book-unreadable 500"],
] as const)(
  "a run hands no grant directory to a person the address book may not confirm while it is %s",
  async (_, answer, reason) => {
    const kp = await appFolder();
    const dave = "https://dave.example/profile/card#me";
    const put = async (path: string, body: string) => {
      const response = await sessions.owner.fetch(`${kp}${path}`, {
        method: "PUT",
        headers: { "content-type": "text/turtle" },
        body,
      });
      await response.body?.cancel();
      expect(response.ok).toBe(true);
    };
    const editTeam = (person: string) =>
      put(
        "owner/groups/team.ttl",
        `<#group> a <http://www.w3.org/2006/vcard/ns#Group> ;
  <http://www.w3.org/2006/vcard/ns#fn> "Team" ;
  <http://www.w3.org/2006/vcard/ns#hasMember> <${amelia.person}>, <${amelia.agent}>, <${dave}> .
<${amelia.agent}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${person}> .`,
      );
    await editTeam(amelia.person);
    await shareAddGroup(sessions.owner.fetch, team(kp));
    const directory = `${await grantDirectoryUrl(kp, amelia.agent)}.acl`;
    const gone = await sessions.owner.fetch(directory, { method: "DELETE" });
    await gone.body?.cancel();
    await editTeam(dave);
    if (answer === null) await put("owner/contacts.ttl", "not turtle");
    const fetchFn: typeof fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      return answer !== null && url === `${kp}owner/contacts.ttl`
        ? Promise.resolve(new Response("", { status: answer }))
        : sessions.owner.fetch(input, init);
    };

    const { stops } = await compareGroups(fetchFn, { kp, owner, checkProfile });
    expect(stops).toContainEqual({
      topic: "work",
      group: "team",
      stop: {
        status: "stopped",
        at: "contacts",
        reason,
      },
    });
    expect(await status(sessions.owner, directory)).toBe(404);
  },
);

test("a group grant any run completes hands no grant directory to someone the block does not name", async () => {
  const kp = await appFolder();
  await shareAddGroup(
    stoppingAt(sessions.owner.fetch, nth("PUT", ".ttl.acl")()),
    team(kp),
  );
  await tieToCarol(kp);

  await sync(kp);
  const directory = await grantDirectoryUrl(kp, amelia.agent);
  expect(await status(sessions.owner, `${directory}.acl`)).toBe(404);
});

const aclStatus = async (kp: string, agent: string) =>
  status(sessions.owner, `${await grantDirectoryUrl(kp, agent)}.acl`);

test("a contact grant already granted gets the missing ACL of its agent's directory from any run", async () => {
  const second = `${base}member/knowledge-pods/agents/second#id`;
  const kp = await appFolder();
  expect(await bobReadsWork(kp)).toMatchObject({ status: "shared" });
  // A replacement of the default agent stopped between the two writes.
  await replaceDefaultAgent(
    stoppingAt(sessions.owner.fetch, nth("PUT", ".ttl.acl")()),
    { kp, owner, handle: "bob", agent: second },
  );
  expect(await aclStatus(kp, second)).toBe(404);

  expect(await sync(kp)).toMatchObject({ status: "done", stops: [] });
  expect(await aclStatus(kp, second)).toBe(200);
});

test.each([
  ["amelia", amelia.agent, bob.agent],
  ["bob", bob.agent, amelia.agent],
])(
  "the directory ACL of %s that cannot be read holds back no other member's",
  async (_, failing, other) => {
    const kp = await appFolder();
    await memberAdd(sessions.owner.fetch, { kp, owner, group: "team", ...bob });
    await shareAddGroup(sessions.owner.fetch, team(kp));
    for (const agent of [failing, other]) {
      const gone = await sessions.owner.fetch(
        `${await grantDirectoryUrl(kp, agent)}.acl`,
        { method: "DELETE" },
      );
      await gone.body?.cancel();
      expect(await aclStatus(kp, agent)).toBe(404);
    }
    const unreadable = `${await grantDirectoryUrl(kp, failing)}.acl`;
    expect(
      await compareGroups(
        stoppingAt(sessions.owner.fetch, (_method, url) => url === unreadable),
        { kp, owner, checkProfile },
      ),
    ).toMatchObject({
      stops: [{ topic: "work", stop: { at: "grant-directory" } }],
    });
    expect(await aclStatus(kp, other)).toBe(200);
    expect(await aclStatus(kp, failing)).toBe(404);
  },
);

test("kp topic rename refuses a topic whose group grant is not granted", async () => {
  const kp = await appFolder();
  await item(kp, "work", "high", "A salary.");
  await shareAddGroup(sessions.owner.fetch, team(kp));
  expect(
    await renameTopic(sessions.owner.fetch, {
      kp,
      owner,
      from: "work",
      to: "job",
    }),
  ).toEqual({ status: "rename-grant-unfinished" });
});

test("kp topic remove takes a group's grant away first", async () => {
  const kp = await appFolder();
  await shareAddGroup(sessions.owner.fetch, team(kp, "education"));
  expect(
    await removeTopic(sessions.owner.fetch, { kp, owner, topic: "education" }),
  ).toEqual({ status: "removed" });
  expect(await groupGrantsOf(kp)).toEqual([]);
  expect(await entryOf(kp, "education")).toBeUndefined();
  expect(
    (await readGrantDirectory(sessions.owner.fetch, kp, agents.reader.webId))
      .status,
  ).toBe("none");
});

// ---- a group document edited by hand must not stop or bend a removal

// team.ttl edited by hand: Amelia's agent said to act for `person`.
async function tieAgentTo(kp: string, person: string, members: string[] = []) {
  const all = [
    ...new Set([amelia.person, amelia.agent, person, ...members]),
  ].map((m) => `<${m}>`);
  const put = await sessions.owner.fetch(`${kp}owner/groups/team.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: `<#group> a <http://www.w3.org/2006/vcard/ns#Group> ;
  <http://www.w3.org/2006/vcard/ns#fn> "Team" ;
  <http://www.w3.org/2006/vcard/ns#hasMember> ${all.join(", ")} .
<${amelia.agent}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${person}> .
${members.includes(bob.agent) ? `<${bob.agent}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${bob.person}> .` : ""}`,
  });
  await put.body?.cancel();
  expect(put.ok).toBe(true);
}

// The topics an agent's grant directory names; null without a directory.
async function directoryTopics(kp: string, agent: string) {
  const found = await readGrantDirectory(sessions.owner.fetch, kp, agent);
  if (found.status === "none") return null;
  if (found.status !== "ok") throw new Error(found.status);
  return found.containers.map((c) => c.slice(`${kp}memory/`.length, -1)).sort();
}

async function directoryAclText(kp: string, agent: string) {
  const response = await sessions.owner.fetch(
    `${await grantDirectoryUrl(kp, agent)}.acl`,
  );
  expect(response.status).toBe(200);
  return response.text();
}

// Amelia reads work through the group team and food through `food`.
async function ameliaReadsTwice(kp: string, food: "a group" | "a contact") {
  await shareAddGroup(sessions.owner.fetch, team(kp));
  if (food === "a contact")
    return shareAdd(sessions.owner.fetch, {
      kp,
      owner,
      topic: "food",
      contact: { person: amelia.person, agents: [amelia.agent] },
    });
  await addGroup(sessions.owner.fetch, { kp, group: "other", name: "Other" });
  await memberAdd(sessions.owner.fetch, {
    kp,
    owner,
    group: "other",
    ...amelia,
  });
  return shareAddGroup(sessions.owner.fetch, {
    ...team(kp, "food"),
    group: "other",
  });
}

test("a pending rename with an agent tied to the owner stops no run and no removal", async () => {
  const kp = await appFolder();
  await bobReadsWork(kp);
  await shareAddGroup(sessions.owner.fetch, team(kp));
  await shareAdd(sessions.owner.fetch, {
    kp,
    owner,
    topic: "food",
    contact: { person: bob.person, agents: [bob.agent] },
  });
  expect(
    await renameTopic(
      stoppingAt(sessions.owner.fetch, nth("PUT", "grants/")()),
      { kp, owner, from: "work", to: "job" },
    ),
  ).toMatchObject({ status: "half-way" });
  await tieAgentTo(kp, owner);

  expect(await shareRemoveCommand(ctxOf(kp), "food", "bob")).toMatchObject({
    exit: 0,
  });
  expect((await aclText(kp, "food")) ?? "").not.toContain(bob.person);
  await syncCommand(ctxOf(kp));
  expect(await status(sessions.owner, `${kp}memory/work/`)).toBe(404);
  expect(await directoryTopics(kp, amelia.agent)).toEqual(["job"]);
  expect(await directoryAclText(kp, amelia.agent)).toContain(
    "reader/profile/card#me",
  );
});

const directoryChanges = [
  [
    "kp share remove --group",
    (kp: string) => shareRemoveGroup(sessions.owner.fetch, team(kp)),
    { status: "removed" },
    ["food"],
  ],
  [
    "kp group member remove",
    (kp: string) =>
      memberRemove(sessions.owner.fetch, {
        kp,
        owner,
        group: "team",
        person: carol,
      }),
    { status: "removed", notInEffect: [] },
    ["food"],
  ],
  [
    "kp topic rename",
    (kp: string) =>
      renameTopic(sessions.owner.fetch, { kp, owner, from: "work", to: "job" }),
    { status: "renamed" },
    ["food", "job"],
  ],
] as const;
test.each(
  directoryChanges.flatMap(([name, run, outcome, topics]) =>
    (
      [
        ["the address book names", "a group", true],
        ["a contact grant names", "a contact", false],
        ["nobody else names", "a group", false],
      ] as const
    ).map(
      ([known, food, book]) =>
        [name, known, run, outcome, topics, food, book] as const,
    ),
  ),
)(
  "%s hands no directory to the person of an edited group document, for an agent whose person %s",
  async (_, __, run, outcome, topics, food, book) => {
    const kp = await appFolder();
    expect(await ameliaReadsTwice(kp, food)).toMatchObject({
      status: "shared",
    });
    await tieAgentTo(kp, carol);
    if (!book) {
      const gone = await sessions.owner.fetch(`${kp}owner/contacts.ttl`, {
        method: "DELETE",
      });
      await gone.body?.cancel();
      expect(gone.ok).toBe(true);
    }

    expect(await run(kp)).toMatchObject(outcome);
    expect(await directoryTopics(kp, amelia.agent)).toEqual(topics);
    const acl = await directoryAclText(kp, amelia.agent);
    expect(acl).not.toContain("carol.example");
    expect(acl).toContain("reader/profile/card#me");
  },
);

test.each([
  ["Carol, who is no contact", carol],
  ["the owner", owner],
])(
  "the comparison of every run takes a topic out of the directory of an agent tied to %s, and leaves its reader",
  async (_, person) => {
    const kp = await appFolder();
    await shareAddGroup(sessions.owner.fetch, team(kp));
    await shareAdd(sessions.owner.fetch, {
      kp,
      owner,
      topic: "food",
      contact: { person: bob.person, agents: [bob.agent] },
    });
    // Food is in Amelia's directory, though no ACL grants it to her agent.
    const before = await readGrantDirectory(
      sessions.owner.fetch,
      kp,
      amelia.agent,
    );
    if (before.status !== "ok" || before.etag === null) throw new Error("dir");
    await writeGrantDirectory(sessions.owner.fetch, {
      kp,
      owner,
      agent: amelia.agent,
      person: amelia.person,
      containers: [...before.containers, `${kp}memory/food/`],
      basedOn: { etag: before.etag },
    });
    await tieAgentTo(kp, person);

    await sync(kp);
    expect(await directoryTopics(kp, amelia.agent)).toEqual(["work"]);
    const acl = await directoryAclText(kp, amelia.agent);
    expect(acl).not.toContain("carol.example");
    expect(acl).toContain("reader/profile/card#me");
  },
);

test("a group taken away leaves the directory of an agent tied to the owner", async () => {
  const kp = await appFolder();
  await shareAddGroup(sessions.owner.fetch, team(kp));
  await tieAgentTo(kp, owner);
  expect(await shareRemoveGroup(sessions.owner.fetch, team(kp))).toMatchObject({
    status: "removed",
  });
  expect(await directoryTopics(kp, amelia.agent)).toBeNull();
});

test.each([
  ["with another default agent, a member before", true, true],
  ["with another default agent, no member before", true, false],
  ["without a default agent", false, false],
] as const)(
  "an agent an edited group document ties to a contact %s keeps its access, and the run reports it",
  async (_, hasAgent, member) => {
    const kp = await appFolder();
    if (member)
      await memberAdd(sessions.owner.fetch, {
        kp,
        owner,
        group: "team",
        ...bob,
      });
    expect(await ameliaReadsTwice(kp, "a contact")).toMatchObject({
      status: "shared",
    });
    if (!hasAgent)
      await setDefaultAgent(sessions.owner.fetch, {
        kp,
        handle: "bob",
        agent: null,
      });
    await tieAgentTo(kp, bob.person, member ? [bob.agent] : []);

    for (let run = 0; run < 2; run++) {
      expect((await sync(kp)).stops).toMatchObject([
        {
          topic: "work",
          group: "team",
          stop: { at: "grant-directory", reason: "person-not-confirmed" },
        },
      ]);
      expect(await reads("work")(kp)).toBe(200);
      expect(await reads("food")(kp)).toBe(200);
      expect(await directoryTopics(kp, amelia.agent)).toEqual(["food", "work"]);
    }
    // Nor does a change of that contact's own agent take it.
    expect(
      await replaceDefaultAgent(sessions.owner.fetch, {
        kp,
        owner,
        handle: "bob",
        agent: null,
      }),
    ).toEqual({ stops: [] });
    expect(await reads("work")(kp)).toBe(200);
    expect(await reads("food")(kp)).toBe(200);
    expect(await directoryAclText(kp, amelia.agent)).not.toContain(bob.person);
  },
);

test("an agent no contact grant and no address book names leaves as an old agent of the contact it is tied to, whom its directory does not get", async () => {
  const kp = await appFolder();
  expect(await ameliaReadsTwice(kp, "a group")).toMatchObject({
    status: "shared",
  });
  // Amelia is no contact any more; team.ttl says Bob, other.ttl Amelia.
  await removeContact(sessions.owner.fetch, { kp, handle: "amelia" });
  await tieAgentTo(kp, bob.person);
  const seen: string[] = [];
  const directory = `${await grantDirectoryUrl(kp, amelia.agent)}.acl`;
  await compareGroups(
    (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url === directory && init?.method === "PUT")
        seen.push(typeof init.body === "string" ? init.body : "");
      return sessions.owner.fetch(input, init);
    },
    { kp, owner, checkProfile },
  );
  expect(seen.join()).not.toContain("member/profile/card#me");
  expect(await reads("work")(kp)).toBe(403);
  expect(await reads("food")(kp)).toBe(200);
  expect(await directoryTopics(kp, amelia.agent)).toEqual(["food"]);
  expect(await directoryAclText(kp, amelia.agent)).toContain(
    "reader/profile/card#me",
  );
});

test.each([
  ["amelia", amelia.agent, bob.agent],
  ["bob", bob.agent, amelia.agent],
])(
  "the directory of %s that cannot be read keeps the topic in no other member's when a group is taken away",
  async (_, failing, other) => {
    const kp = await appFolder();
    await memberAdd(sessions.owner.fetch, { kp, owner, group: "team", ...bob });
    await shareAddGroup(sessions.owner.fetch, team(kp));
    const unreadable = await grantDirectoryUrl(kp, failing);
    expect(
      await shareRemoveGroup(
        stoppingAt(sessions.owner.fetch, (_method, url) => url === unreadable),
        team(kp),
      ),
    ).toMatchObject({ status: "stopped", at: "grant-directory" });
    expect(await directoryTopics(kp, other)).toBeNull();
    expect(await directoryTopics(kp, failing)).toEqual(["work"]);
    // The grant stays `removing`, so the next run finishes it.
    expect(await sync(kp)).toMatchObject({ stops: [] });
    expect(await directoryTopics(kp, failing)).toBeNull();
    expect(await groupGrantsOf(kp)).toEqual([]);
  },
);

test.each([
  ["another contact", bob.person, [bob.agent]],
  ["Carol, who is no contact", carol, []],
])(
  "a removed member's agent leaves a group document that ties it to %s, and comes back with nobody",
  async (_, person, others) => {
    const kp = await appFolder();
    await memberAdd(sessions.owner.fetch, { kp, owner, group: "team", ...bob });
    await shareAddGroup(sessions.owner.fetch, team(kp));
    await tieAgentTo(kp, person, [bob.person, bob.agent, ...others]);

    expect(
      await memberRemove(sessions.owner.fetch, {
        kp,
        owner,
        group: "team",
        person: amelia.person,
      }),
    ).toMatchObject({ status: "removed", notInEffect: [] });
    const group = await readGroup(sessions.owner.fetch, kp, "team");
    expect(group.status === "ok" && group.group.members).not.toContain(
      amelia.agent,
    );
    const { additionsNotInEffect } = await sync(kp);
    expect(additionsNotInEffect.map((a) => a.person)).not.toContain(bob.person);
    await memberAdd(sessions.owner.fetch, { kp, owner, group: "team", ...bob });
    expect(await teamBlock(kp)).not.toContain(amelia.agent);
    expect(await reads("work")(kp)).toBe(403);
  },
);

test("a removal of an old agent that stopped is completed though another contact has the same default agent", async () => {
  const kp = await appFolder();
  await bobReadsWork(kp);
  await shareAddGroup(sessions.owner.fetch, team(kp));
  await setDefaultAgent(sessions.owner.fetch, {
    kp,
    handle: "bob",
    agent: amelia.agent,
  });
  expect(
    await replaceDefaultAgent(
      stoppingAt(sessions.owner.fetch, nth("PUT", "memory/work/.acl")()),
      { kp, owner, handle: "amelia", agent: null },
    ),
  ).toMatchObject({ stops: [{ topic: "work" }] });
  expect(await reads("work")(kp)).toBe(200);

  await sync(kp);
  expect(await teamBlock(kp)).toEqual([amelia.person]);
  expect(await reads("work")(kp)).toBe(403);
});

test("an agent tied to a contact leaves a group its own person is not in, and keeps that person's contact grants and other groups", async () => {
  const kp = await appFolder();
  await ameliaReadsTwice(kp, "a group");
  await shareAdd(sessions.owner.fetch, {
    kp,
    owner,
    topic: "work",
    contact: { person: amelia.person, agents: [amelia.agent] },
  });
  await shareAddGroup(sessions.owner.fetch, team(kp, "food"));
  const put = await sessions.owner.fetch(`${kp}owner/groups/team.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: `<#group> a <http://www.w3.org/2006/vcard/ns#Group> ;
  <http://www.w3.org/2006/vcard/ns#fn> "Team" ;
  <http://www.w3.org/2006/vcard/ns#hasMember> <${bob.person}>, <${amelia.agent}> .
<${amelia.agent}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${bob.person}> .`,
  });
  await put.body?.cancel();
  expect(put.ok).toBe(true);

  for (let run = 0; run < 2; run++) {
    expect(await sync(kp)).toMatchObject({ stops: [] });
    expect(await teamBlock(kp, "work")).not.toContain(amelia.agent);
    expect(await teamBlock(kp, "food")).not.toContain(amelia.agent);
    expect(await reads("work")(kp)).toBe(200);
    expect(await reads("food")(kp)).toBe(200);
    expect(await directoryTopics(kp, amelia.agent)).toEqual(["food", "work"]);
  }
  const group = await readGroup(sessions.owner.fetch, kp, "team");
  expect(group.status === "ok" && group.group.members).not.toContain(
    amelia.agent,
  );
});

// ---- from the second round of agent reviews of this branch

// A group document edited by hand: its members, whom each agent among
// them acts for, and its names (two make it invalid).
async function editGroup(
  kp: string,
  members: string[],
  ties: Record<string, string>,
  options: { group?: string; names?: string[] } = {},
) {
  const group = options.group ?? "team";
  const names = options.names ?? [group === "team" ? "Team" : "Other"];
  const put = await sessions.owner.fetch(`${kp}owner/groups/${group}.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: `<#group> a <http://www.w3.org/2006/vcard/ns#Group> ;
  <http://www.w3.org/2006/vcard/ns#fn> ${names.map((n) => `"${n}"`).join(", ")} ;
  <http://www.w3.org/2006/vcard/ns#hasMember> ${members.map((m) => `<${m}>`).join(", ")} .
${Object.entries(ties)
  .map(
    ([a, p]) => `<${a}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${p}> .`,
  )
  .join("\n")}`,
  });
  await put.body?.cancel();
  expect(put.ok).toBe(true);
}

async function membersOf(kp: string, group = "team") {
  const found = await readGroup(sessions.owner.fetch, kp, group);
  if (found.status !== "ok") throw new Error(found.status);
  return found.group.members;
}

const everyone = [amelia.person, amelia.agent, bob.person, bob.agent];

test("a member is removed though a group document ties another agent to theirs", async () => {
  const kp = await appFolder();
  await memberAdd(sessions.owner.fetch, { kp, owner, group: "team", ...bob });
  await shareAddGroup(sessions.owner.fetch, team(kp));
  await editGroup(kp, everyone, { [bob.agent]: amelia.agent });

  expect(
    await memberRemove(sessions.owner.fetch, {
      kp,
      owner,
      group: "team",
      person: amelia.person,
    }),
  ).toMatchObject({ status: "removed", notInEffect: [] });
  expect(await reads("work")(kp)).toBe(403);
  // Bob's agent, confirmed for him, is back with him.
  await sync(kp);
  expect(await teamBlock(kp)).toEqual([bob.agent, bob.person].sort());
});

test("a contact whose own WebID a group document ties to another member stops no run and no removal", async () => {
  const kp = await appFolder();
  await memberAdd(sessions.owner.fetch, { kp, owner, group: "team", ...bob });
  await shareAddGroup(sessions.owner.fetch, team(kp));
  await shareAdd(sessions.owner.fetch, {
    kp,
    owner,
    topic: "food",
    contact: { person: bob.person, agents: [bob.agent] },
  });
  await editGroup(kp, [amelia.person, bob.person, bob.agent], {
    [bob.agent]: bob.person,
    [amelia.person]: bob.person,
  });

  await syncCommand(ctxOf(kp));
  expect(await shareRemoveCommand(ctxOf(kp), "food", "bob")).toMatchObject({
    exit: 0,
  });
  expect((await aclText(kp, "food")) ?? "").not.toContain(bob.person);
  expect(
    await shareRemoveGroupCommand(ctxOf(kp), "work", "team"),
  ).toMatchObject({ exit: 0 });
  expect(await reads("work")(kp)).toBe(403);
});

test("an agent two edited group documents tie to another contact stays in the group its own person is in", async () => {
  const kp = await appFolder();
  await memberAdd(sessions.owner.fetch, { kp, owner, group: "team", ...bob });
  await shareAddGroup(sessions.owner.fetch, team(kp));
  await addGroup(sessions.owner.fetch, { kp, group: "other", name: "Other" });
  await editGroup(kp, everyone, {
    [amelia.agent]: bob.person,
    [bob.agent]: bob.person,
  });
  await editGroup(
    kp,
    [bob.person, bob.agent, amelia.agent],
    { [amelia.agent]: bob.person, [bob.agent]: bob.person },
    { group: "other" },
  );

  expect((await sync(kp)).stops).toMatchObject([
    { group: "team", stop: { reason: "person-not-confirmed" } },
  ]);
  expect(await reads("work")(kp)).toBe(200);
  expect(await membersOf(kp)).toContain(amelia.agent);
  expect(await membersOf(kp, "other")).not.toContain(amelia.agent);
});

test.each([
  ["Carol, who is no contact", carol, [amelia.person]],
  ["the owner", owner, [amelia.person]],
  ["Carol, in a group the contact is not in", carol, []],
])(
  "an old agent the owner removes leaves a group document that ties it to %s",
  async (_, person, others) => {
    const kp = await appFolder();
    await shareAddGroup(sessions.owner.fetch, team(kp));
    await editGroup(kp, [amelia.agent, person, ...others], {
      [amelia.agent]: person,
    });
    expect(
      await replaceDefaultAgent(sessions.owner.fetch, {
        kp,
        owner,
        handle: "amelia",
        agent: null,
      }),
    ).toEqual({ stops: [] });
    expect(await reads("work")(kp)).toBe(403);
    expect(await membersOf(kp)).not.toContain(amelia.agent);
    // Nor does a yes to that person bring it back.
    await sync(kp, () => Promise.resolve(true));
    expect(await reads("work")(kp)).toBe(403);
  },
);

test("a member removed from a group that is not valid takes along the agent only their contact grant names", async () => {
  const kp = await appFolder();
  await ameliaReadsTwice(kp, "a contact");
  await setDefaultAgent(sessions.owner.fetch, {
    kp,
    handle: "amelia",
    agent: null,
  });
  await editGroup(
    kp,
    [amelia.person, amelia.agent, carol],
    { [amelia.agent]: carol },
    { names: ["Team", "Crew"] },
  );
  await memberRemove(sessions.owner.fetch, {
    kp,
    owner,
    group: "team",
    person: amelia.person,
  });
  expect(await reads("work")(kp)).toBe(403);
  expect(await reads("food")(kp)).toBe(200);
});

test("an agent two contacts share comes back with the other only after a yes, whichever way the one loses it", async () => {
  for (const way of ["member removed", "agent removed"] as const) {
    const kp = await appFolder();
    await shareAddGroup(sessions.owner.fetch, team(kp));
    await setDefaultAgent(sessions.owner.fetch, {
      kp,
      handle: "bob",
      agent: amelia.agent,
    });
    // Bob is entered by hand: no block names him yet.
    await editGroup(kp, [amelia.person, amelia.agent, bob.person], {
      [amelia.agent]: bob.person,
    });
    if (way === "member removed")
      await memberRemove(sessions.owner.fetch, {
        kp,
        owner,
        group: "team",
        person: amelia.person,
      });
    else
      expect(
        await replaceDefaultAgent(sessions.owner.fetch, {
          kp,
          owner,
          handle: "amelia",
          agent: null,
        }),
      ).toEqual({ stops: [] });
    expect(await reads("work")(kp), way).toBe(403);
    expect((await sync(kp)).additionsNotInEffect, way).toMatchObject([
      { group: "team", person: bob.person },
    ]);
    expect(await reads("work")(kp), way).toBe(403);
  }
});

test("a removed member's agent another member shares is asked about, not entered again", async () => {
  const kp = await appFolder();
  await memberAdd(sessions.owner.fetch, { kp, owner, group: "team", ...bob });
  await shareAddGroup(sessions.owner.fetch, team(kp));
  await setDefaultAgent(sessions.owner.fetch, {
    kp,
    handle: "bob",
    agent: amelia.agent,
  });
  await editGroup(kp, [amelia.person, amelia.agent, bob.person], {
    [amelia.agent]: bob.person,
  });
  await memberRemove(sessions.owner.fetch, {
    kp,
    owner,
    group: "team",
    person: amelia.person,
  });
  expect((await sync(kp)).additionsNotInEffect).toMatchObject([
    { group: "team", person: bob.person },
  ]);
  expect(await reads("work")(kp)).toBe(403);
});

test("a rename enters the new name in no directory that lacks the old one", async () => {
  const kp = await appFolder();
  await shareAddGroup(sessions.owner.fetch, team(kp));
  const gone = await sessions.owner.fetch(
    await grantDirectoryUrl(kp, amelia.agent),
    { method: "DELETE" },
  );
  await gone.body?.cancel();
  await tieAgentTo(kp, carol);
  expect(
    await renameTopic(sessions.owner.fetch, {
      kp,
      owner,
      from: "work",
      to: "job",
    }),
  ).toEqual({ status: "renamed" });
  expect(await directoryTopics(kp, amelia.agent)).toBeNull();
});

test.each([
  ["a default agent", true, false],
  ["a default agent, tied to the same member", true, true],
  ["no default agent", false, false],
])(
  "a contact with %s, whose own WebID a group document ties to another member, keeps their contact grant",
  async (_, hasAgent, agentToo) => {
    const kp = await appFolder();
    await addGroup(sessions.owner.fetch, { kp, group: "other", name: "Other" });
    await memberAdd(sessions.owner.fetch, {
      kp,
      owner,
      group: "other",
      ...bob,
    });
    await shareAddGroup(sessions.owner.fetch, { ...team(kp), group: "other" });
    await shareAdd(sessions.owner.fetch, {
      kp,
      owner,
      topic: "work",
      contact: { person: amelia.person, agents: [amelia.agent] },
    });
    if (!hasAgent)
      await setDefaultAgent(sessions.owner.fetch, {
        kp,
        handle: "amelia",
        agent: null,
      });
    const individual = async () => {
      const acl = await aclOf(sessions.owner.fetch, {
        kp,
        owner,
        topic: "work",
      });
      if ("status" in acl) throw new Error(acl.reason);
      return [...acl.plain].sort();
    };
    const before = await individual();
    expect(before).toContain(amelia.person);
    await editGroup(
      kp,
      [
        bob.person,
        bob.agent,
        amelia.person,
        ...(agentToo ? [amelia.agent] : []),
      ],
      {
        [bob.agent]: bob.person,
        [amelia.person]: bob.person,
        ...(agentToo ? { [amelia.agent]: bob.person } : {}),
      },
      { group: "other" },
    );
    for (let run = 0; run < 2; run++) {
      await sync(kp);
      // An agent the address book names no more leaves, as always.
      expect(await individual()).toEqual(hasAgent ? before : [amelia.person]);
    }
    // Out of the group it is no member of, as an agent would be.
    expect(await membersOf(kp, "other")).toEqual(
      [bob.agent, bob.person].sort(),
    );
    expect(await directoryTopics(kp, amelia.person)).toBeNull();
  },
);

test("an old agent the owner removes leaves the topic's ACL though another contact's grant names it too", async () => {
  const kp = await appFolder();
  await shareAddGroup(sessions.owner.fetch, team(kp));
  await shareAdd(sessions.owner.fetch, {
    kp,
    owner,
    topic: "work",
    contact: { person: bob.person, agents: [amelia.agent] },
  });
  await setDefaultAgent(sessions.owner.fetch, {
    kp,
    handle: "bob",
    agent: amelia.agent,
  });
  expect(
    await replaceDefaultAgent(sessions.owner.fetch, {
      kp,
      owner,
      handle: "amelia",
      agent: null,
    }),
  ).toEqual({ stops: [] });
  expect(await reads("work")(kp)).toBe(403);
  // Bob's grant without his agent in effect is reported.
  expect((await sync(kp)).stops).toMatchObject([
    { topic: "work", stop: { reason: "replacement-unfinished" } },
  ]);
});

test("a stopped removal of an old agent is completed though that agent is a contact itself", async () => {
  const kp = await appFolder();
  await bobReadsWork(kp);
  await shareAddGroup(sessions.owner.fetch, team(kp));
  await addContact(sessions.owner.fetch, {
    kp,
    contact: {
      handle: "helper",
      name: "helper",
      person: amelia.agent,
      defaultAgent: `${base}member/knowledge-pods/agents/helper#id`,
    },
  });
  expect(
    await replaceDefaultAgent(
      stoppingAt(sessions.owner.fetch, nth("PUT", "memory/work/.acl")()),
      { kp, owner, handle: "amelia", agent: null },
    ),
  ).toMatchObject({ stops: [{ topic: "work" }] });
  expect(await reads("work")(kp)).toBe(200);

  await sync(kp);
  expect(await reads("work")(kp)).toBe(403);
  expect(await teamBlock(kp)).toEqual([amelia.person]);
});
