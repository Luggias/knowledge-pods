// The run of the owner tool for topics shared with contacts (task 5.1;
// specification 1.5, "Any run", "A changed default agent", "Readers not
// known", `kp sync`; ADR-0009, ADR-0042, ADR-0054, ADR-0055), and the
// stop points of task 4.1 that come with its second part: `kp share
// cancel` of a contact's review and the replacement of a contact's
// default agent (specification 1.5, "Sharing", "Stop points").
import {
  itemContext,
  itemFileName,
  readGrantDirectory,
} from "@knowledge-pods/core";
import { afterAll, beforeAll, expect, inject, test, vi } from "vitest";
import { localServer } from "../../../test/local-server.js";
import { signedIn } from "../../../test/signed-in.js";
import { accountLogin, accountLogout } from "./account.js";
import { enterAgent } from "./agent.js";
import {
  contactAdd,
  contactProfile,
  contactRemoveCommand,
  contactRemoveOldAgent,
  privacyThresholdCommand,
  shareAddCommand,
  type OwnerCommandContext,
} from "./commands.js";
import { addContact, readAddressBook } from "./contacts.js";
import { groupMemberAddCommand, syncCommand } from "./group-commands.js";
import {
  aclOf,
  addGroup,
  memberAdd,
  replaceDefaultAgent,
  shareAddGroup,
  shareCancel,
} from "./group-share.js";
import { editTopicAcl } from "./topic-acl.js";
import { writeGrantDirectory } from "./grants.js";
import { setUpPod } from "./pod-setup.js";
import { addTopic } from "./topics.js";
import { shareAdd, shareRemove } from "./share.js";
import { readSharedTopicsList, readSharingRecord } from "./sharing.js";
import { ownPodOf, setSourceEntry, sourcePods } from "./sources.js";

// Each test chains several owner-tool runs (see group-share.test.ts).
vi.setConfig({ testTimeout: 60_000 });

const base = inject("solidServerUrl");
const accounts = inject("solidAccounts");
const agents = inject("solidAgents");
type Session = Awaited<ReturnType<typeof signedIn>>;
const sessions: Record<string, Session> = {};

// The documents a contact's own server answers with, by path: the CSS
// test profiles name no default agent (the owner tool's step 8).
const documents = new Map<string, string>();
// Paths whose server answers 503, as one that is down for a moment.
const failing = new Set<string>();
let profiles: Awaited<ReturnType<typeof localServer>>;

beforeAll(async () => {
  sessions.owner = await signedIn(accounts.owner);
  sessions.readerAgent = await signedIn(agents.reader);
  profiles = await localServer((request, response) => {
    if (failing.has(request.url ?? "")) {
      response.writeHead(503);
      response.end();
      return;
    }
    const body = documents.get(request.url ?? "");
    response.writeHead(body === undefined ? 404 : 200, {
      "content-type": "text/turtle",
    });
    response.end(body ?? "");
  });
});

afterAll(async () => {
  for (const session of Object.values(sessions)) await session.close();
  await profiles.close();
});

const owner = accounts.owner.webId;
// Amelia's profile names her default agent (test/solid-server.ts).
const amelia = { person: accounts.reader.webId, agent: agents.reader.webId };
// The member's account has no agent in the test setup; the address book
// names one that only the ACLs and grant directories use.
const bob = {
  person: accounts.member.webId,
  agent: `${base}member/knowledge-pods/agents/default#id`,
};
// An agent of Amelia's that no profile names.
const second = `${base}reader/knowledge-pods/agents/second#id`;

// Dana, on a server of her own: her profile names `agent`, whose
// document names her; `old` is an agent she had before.
interface Dana {
  person: string;
  agent: string;
  old: string;
}

function dana(): Dana {
  const id = crypto.randomUUID().slice(0, 8);
  const root = `${profiles.url.slice(0, -1)}/${id}`;
  const person = `${root}/profile/card#me`;
  const agent = `${root}/knowledge-pods/agents/default#id`;
  documents.set(
    `/${id}/profile/card`,
    `<#me> a <http://xmlns.com/foaf/0.1/Person> ; <https://knowledge-pods.example/vocab#defaultAgent> <${agent}> .`,
  );
  documents.set(
    `/${id}/knowledge-pods/agents/default`,
    `<#id> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${person}> .`,
  );
  return { person, agent, old: `${root}/knowledge-pods/agents/old#id` };
}

// Dana as a contact who reads `food`; with `changed`, the address book
// and her grant name her old agent, which her profile no longer names.
async function danaReadsFood(kp: string, changed: boolean): Promise<Dana> {
  const d = dana();
  const agent = changed ? d.old : d.agent;
  expect(
    (
      await addContact(sessions.owner.fetch, {
        kp,
        contact: {
          handle: "dana",
          name: "dana",
          person: d.person,
          defaultAgent: agent,
        },
      })
    ).status,
  ).toBe("added");
  expect(await share(kp, { person: d.person, agent })).toMatchObject({
    status: "shared",
  });
  return d;
}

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
      name: `y${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`,
      settings: { webId: owner },
    }),
  });
  const created = (await response.json()) as { pod?: string };
  await accountLogout(fetch, login.account);
  if (created.pod === undefined) throw new Error(`pod: ${response.status}`);
  return created.pod;
}

// A Pod set up with the owner's agent and the contacts amelia and bob.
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
  return kp;
}

async function item(kp: string, topic: string, content: string) {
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
        sensitivity: "high",
        confidence: 0.9,
        onwardSharing: "allowed",
        aboutOtherPerson: false,
        "prov:wasAttributedTo": agents.owner.webId,
        "prov:generatedAtTime": "2026-12-20T10:00:00Z",
      }),
    },
  );
  await response.body?.cancel();
  expect(response.ok).toBe(true);
}

const status = async (session: Session, url: string) => {
  const response = await session.fetch(url);
  await response.body?.cancel();
  return response.status;
};

const share = (kp: string, c: { person: string; agent: string }) =>
  shareAdd(sessions.owner.fetch, {
    kp,
    owner,
    topic: "food",
    contact: { person: c.person, agents: [c.agent] },
  });

const unshare = (
  fetchFn: typeof fetch,
  kp: string,
  c: { person: string; agent: string },
) =>
  shareRemove(fetchFn, {
    kp,
    owner,
    topic: "food",
    contact: { person: c.person, agents: [c.agent] },
  });

async function entryOf(kp: string, topic = "food") {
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

// Every agent and WebID the topic's ACL grants besides the owner and
// the owner's agents, sorted.
async function aclAgents(kp: string, topic = "food") {
  const acl = await aclOf(sessions.owner.fetch, { kp, owner, topic });
  if ("status" in acl) throw new Error(acl.reason);
  return [...acl.others].sort();
}

async function directoryOf(kp: string, agent: string) {
  const found = await readGrantDirectory(sessions.owner.fetch, kp, agent);
  return found.status === "ok" ? found.containers : [];
}

// A fetch that fails, as a stopped run, at the request `matches` picks.
function stoppingAt(
  fetchFn: typeof fetch,
  matches: (method: string, url: string) => boolean,
): typeof fetch {
  return (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? "GET";
    if (matches(method, url))
      return Promise.reject(
        Object.assign(new TypeError("fetch failed"), {
          cause: new Error("stop"),
        }),
      );
    return fetchFn(input, init);
  };
}

// The nth request of `method` to an address that holds `part`, counted
// from the start of each run.
type StopAt = () => (method: string, url: string) => boolean;
const nth =
  (method: string, part: string, n = 1): StopAt =>
  () => {
    let seen = 0;
    return (m, url) =>
      m === method && url.split("?")[0].includes(part) && ++seen === n;
  };

type Answer = "remove" | "replace" | "later";

type Ask = (
  handle: string,
  agent: string | null,
  old: string | null,
  later?: boolean,
) => Promise<Answer>;

// `kp sync` as the command line runs it, with what it reports.
async function sync(
  kp: string,
  askDefaultAgent?: Ask,
  fetchFn: typeof fetch = sessions.owner.fetch,
) {
  const reports: string[] = [];
  const ctx: OwnerCommandContext = {
    fetch: fetchFn,
    owner,
    kp,
    report: (text) => reports.push(text),
    ...(askDefaultAgent === undefined ? {} : { askDefaultAgent }),
  };
  const done = await syncCommand(ctx);
  return { ...done, reports: reports.join("\n") };
}

// ------------------------------------------------ task 4.1, second part

test("kp share cancel of a contact's review, stopped after removing the grants, takes the topic off the list when run again", async () => {
  const kp = await appFolder();
  await item(kp, "food", "An allergy.");
  expect(await share(kp, amelia)).toMatchObject({ status: "decision-needed" });
  expect(
    await shareCancel(
      stoppingAt(
        sessions.owner.fetch,
        nth("PUT", "settings/shared-topics.ttl")(),
      ),
      { kp, owner, topic: "food" },
    ),
  ).toMatchObject({ status: "stopped" });
  expect(await grantsOf(kp)).toEqual([]);
  // The topic is still on the list: a stop never names fewer readers.
  expect(await entryOf(kp)).toBeDefined();
  expect(
    await shareCancel(sessions.owner.fetch, { kp, owner, topic: "food" }),
  ).toMatchObject({ status: "cancelled" });
  expect(await entryOf(kp)).toBeUndefined();
  expect(
    await shareCancel(sessions.owner.fetch, { kp, owner, topic: "food" }),
  ).toEqual({ status: "no-review" });
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
});

test("kp share cancel completes a contact's grant removing before it ends the review", async () => {
  const kp = await appFolder();
  await item(kp, "food", "An allergy.");
  expect(await share(kp, amelia)).toMatchObject({ status: "decision-needed" });
  expect(await share(kp, bob)).toMatchObject({ status: "decision-needed" });
  await unshare(
    stoppingAt(
      sessions.owner.fetch,
      nth("PUT", "settings/shared-topics.ttl")(),
    ),
    kp,
    bob,
  );
  expect(
    (await grantsOf(kp)).find((g) => g.person === bob.person),
  ).toMatchObject({ state: "removing" });

  expect(
    await shareCancel(sessions.owner.fetch, { kp, owner, topic: "food" }),
  ).toMatchObject({ status: "cancelled" });
  expect(await grantsOf(kp)).toEqual([]);
  expect(await entryOf(kp)).toBeUndefined();
  expect(await aclAgents(kp)).toEqual([]);
});

test.each([
  ["after step 1, the address book", nth("PUT", "owner/sharing.ttl"), false],
  ["after step 2, the grant", nth("PUT", "memory/food/.acl"), false],
  ["after step 3, the ACL", nth("PUT", "grants/"), true],
  ["after step 3", nth("PUT", "memory/food/.acl", 2), true],
  ["after step 4, the ACL", nth("DELETE", "grants/"), true],
  ["after step 4", nth("PUT", "owner/sharing.ttl", 2), true],
] as const)(
  "the replacement of a contact's default agent stopped %s is completed by any run and the same command again",
  async (_, at, newReads) => {
    const kp = await appFolder();
    expect(await share(kp, amelia)).toMatchObject({ status: "shared" });
    const stopped = await replaceDefaultAgent(
      stoppingAt(sessions.owner.fetch, at()),
      { kp, owner, handle: "amelia", agent: second },
    );
    expect("stops" in stopped && stopped.stops.length === 0).toBe(false);
    // At every stop the entry names at least the people the ACL grants,
    // and the new agent reads only after step 3.
    expect(await entryOf(kp)).toMatchObject({ individual: 1 });
    expect((await aclAgents(kp)).includes(second)).toBe(newReads);

    await sync(kp);
    expect(
      await replaceDefaultAgent(sessions.owner.fetch, {
        kp,
        owner,
        handle: "amelia",
        agent: second,
      }),
    ).toEqual({ stops: [] });
    expect(await aclAgents(kp)).toEqual([amelia.person, second].sort());
    expect(await grantsOf(kp)).toMatchObject([
      { person: amelia.person, agents: [second], state: "granted" },
    ]);
    expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
    expect(await directoryOf(kp, amelia.agent)).toEqual([]);
    expect(await directoryOf(kp, second)).toEqual([`${kp}memory/food/`]);
    expect(await entryOf(kp)).toMatchObject({ individual: 1 });
  },
);

test.each([
  ["after step 1, the address book", nth("PUT", "memory/food/.acl")],
  ["after step 4, the ACL", nth("DELETE", "grants/")],
  ["after step 4", nth("PUT", "owner/sharing.ttl")],
] as const)(
  "the removal of a contact's old default agent stopped %s is completed by any run and the same command again",
  async (_, at) => {
    const kp = await appFolder();
    expect(await share(kp, amelia)).toMatchObject({ status: "shared" });
    const stopped = await replaceDefaultAgent(
      stoppingAt(sessions.owner.fetch, at()),
      { kp, owner, handle: "amelia", agent: null },
    );
    expect("stops" in stopped && stopped.stops.length === 0).toBe(false);
    expect(await entryOf(kp)).toMatchObject({ individual: 1 });

    await sync(kp);
    expect(
      await replaceDefaultAgent(sessions.owner.fetch, {
        kp,
        owner,
        handle: "amelia",
        agent: null,
      }),
    ).toEqual({ stops: [] });
    expect(await aclAgents(kp)).toEqual([amelia.person]);
    expect(await grantsOf(kp)).toMatchObject([
      { person: amelia.person, agents: [], state: "granted" },
    ]);
    expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
    expect(await directoryOf(kp, amelia.agent)).toEqual([]);
    const book = await readAddressBook(sessions.owner.fetch, kp);
    expect(
      book.status === "ok" &&
        book.contacts.find((c) => c.handle === "amelia")?.defaultAgent,
    ).toBe(null);
  },
);

// ------------------------------------------------------------- task 5.1

test("kp sync completes a contact's removal that stopped after the ACL write", async () => {
  const kp = await appFolder();
  expect(await share(kp, amelia)).toMatchObject({ status: "shared" });
  await unshare(
    stoppingAt(sessions.owner.fetch, nth("DELETE", "grants/")()),
    kp,
    amelia,
  );
  expect(await grantsOf(kp)).toMatchObject([{ state: "removing" }]);

  expect(await sync(kp)).toMatchObject({ exit: 0 });
  expect(await grantsOf(kp)).toEqual([]);
  expect(await entryOf(kp)).toBeUndefined();
  expect(await status(sessions.readerAgent, `${kp}memory/food/`)).toBe(403);
});

test("kp sync asks nothing about a contact's addition that stopped, reports it, and kp share add asks again", async () => {
  const kp = await appFolder();
  await item(kp, "food", "An allergy.");
  await shareAdd(
    stoppingAt(
      sessions.owner.fetch,
      nth("PUT", "settings/shared-topics.ttl")(),
    ),
    {
      kp,
      owner,
      topic: "food",
      contact: { person: amelia.person, agents: [amelia.agent] },
    },
  );
  expect(await grantsOf(kp)).toMatchObject([{ state: "adding" }]);

  const { reports } = await sync(kp);
  expect(reports).toContain(
    "Sharing food with amelia is not in effect; run kp share add food --contact amelia --every-role, or kp share remove.",
  );
  expect(await grantsOf(kp)).toMatchObject([{ state: "adding" }]);
  // kp share add asks again: the review runs from its first step.
  expect(await share(kp, amelia)).toMatchObject({ status: "decision-needed" });
});

test("kp sync reports a class of readers added by hand to a topic only a contact reads, and its readers are not known", async () => {
  const kp = await appFolder();
  expect(await share(kp, amelia)).toMatchObject({ status: "shared" });
  const patched = await sessions.owner.fetch(`${kp}memory/food/.acl`, {
    method: "PATCH",
    headers: { "content-type": "text/n3" },
    body: `@prefix solid: <http://www.w3.org/ns/solid/terms#>. @prefix acl: <http://www.w3.org/ns/auth/acl#>. @prefix foaf: <http://xmlns.com/foaf/0.1/>. _:p a solid:InsertDeletePatch; solid:inserts { <#individual> acl:agentClass foaf:Agent. }.`,
  });
  await patched.body?.cancel();
  expect(patched.ok).toBe(true);

  const { reports, exit } = await sync(kp);
  expect(exit).toBe(0);
  expect(reports).toContain(
    'food\'s ACL lets someone read whom the sharing record does not hold; the question now says "shared, readers not known".',
  );
  expect(await entryOf(kp)).toEqual({
    topic: "food",
    groups: [],
    individual: null,
  });
  // A report, not a correction: the class stays, and anyone reads.
  const open = await fetch(`${kp}memory/food/`);
  await open.body?.cancel();
  expect(open.status).toBe(200);
});

test("kp sync writes a contact's grant directory deleted by hand, and takes a topic out of one whose agent the ACL does not grant", async () => {
  const kp = await appFolder();
  expect(await share(kp, amelia)).toMatchObject({ status: "shared" });
  const before = await readGrantDirectory(
    sessions.owner.fetch,
    kp,
    amelia.agent,
  );
  if (before.status !== "ok" || before.etag === null) throw new Error("dir");
  expect(
    await writeGrantDirectory(sessions.owner.fetch, {
      kp,
      owner,
      agent: amelia.agent,
      person: amelia.person,
      containers: [],
      basedOn: { etag: before.etag },
    }),
  ).toMatchObject({ status: "deleted" });
  expect(
    await writeGrantDirectory(sessions.owner.fetch, {
      kp,
      owner,
      agent: bob.agent,
      person: bob.person,
      containers: [`${kp}memory/food/`],
      basedOn: "none",
    }),
  ).toMatchObject({ status: "written" });

  expect(await sync(kp)).toMatchObject({ exit: 0 });
  expect(await directoryOf(kp, amelia.agent)).toEqual([`${kp}memory/food/`]);
  expect(await directoryOf(kp, bob.agent)).toEqual([]);
});

test("kp sync removes an entry of the source list whose contact is gone, reports it, and keeps the others", async () => {
  const kp = await appFolder();
  const own = ownPodOf(owner, kp);
  const stranger = `${base}stranger/profile/card#me`;
  for (const [person, pod] of [
    [amelia.person, `${base}reader/`],
    [stranger, `${base}stranger/`],
  ] as const)
    expect(
      await setSourceEntry(sessions.owner.fetch, {
        kp,
        own,
        owner: person,
        pod,
      }),
    ).toEqual({ status: "written" });

  const { reports } = await sync(kp);
  expect(reports).toContain(
    `The source list named ${stranger}, who is no contact; the entry was removed.`,
  );
  const pods = await sourcePods(sessions.owner.fetch, kp, own);
  expect(pods.status === "ok" && [...pods.pods.keys()]).toEqual([
    amelia.person,
  ]);
});

test("kp sync keeps the source entry of a contact added on another device while it runs", async () => {
  const kp = await appFolder();
  const own = ownPodOf(owner, kp);
  const d = dana();
  let added = false;
  // `kp contact add` on another device, as the run reads the source
  // list: the address book first, then the source list (spec 1.5).
  const otherDevice: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (
      !added &&
      (init?.method ?? "GET") === "GET" &&
      url.includes("settings/sources.ttl")
    ) {
      added = true;
      expect(
        (
          await addContact(sessions.owner.fetch, {
            kp,
            contact: {
              handle: "dana",
              name: "dana",
              person: d.person,
              defaultAgent: d.agent,
            },
          })
        ).status,
      ).toBe("added");
      expect(
        await setSourceEntry(sessions.owner.fetch, {
          kp,
          own,
          owner: d.person,
          pod: `${base}dana/`,
        }),
      ).toEqual({ status: "written" });
    }
    return sessions.owner.fetch(input, init);
  };

  const { reports } = await sync(kp, undefined, otherDevice);
  expect(added).toBe(true);
  expect(reports).not.toContain("who is no contact");
  const pods = await sourcePods(sessions.owner.fetch, kp, own);
  expect(pods.status === "ok" && [...pods.pods.keys()]).toEqual([d.person]);
});

test("kp sync writes nothing to a source list that is not valid, and says so", async () => {
  const kp = await appFolder();
  const url = `${kp}settings/sources.ttl`;
  const put = await sessions.owner.fetch(url, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: "<> <https://knowledge-pods.example/vocab#source> 42 .",
  });
  await put.body?.cancel();
  expect(put.ok).toBe(true);

  const { reports, exit } = await sync(kp);
  expect(exit).toBe(0);
  expect(reports).toContain(
    "The source list is not in the form of specification 1.2; nothing is written to it.",
  );
  expect(await (await sessions.owner.fetch(url)).text()).toBe(
    "<> <https://knowledge-pods.example/vocab#source> 42 .",
  );
});

test("kp sync reports a contact whose profile names another default agent, and grants nothing new without a terminal", async () => {
  const kp = await appFolder();
  const dana = await danaReadsFood(kp, true);

  const { reports, exit } = await sync(kp);
  expect(exit).toBe(0);
  expect(reports).toContain(
    "dana's profile names another default agent; it gets nothing until you confirm it with kp contact add; removing the old one is preselected.",
  );
  expect(await aclAgents(kp)).toEqual([dana.person, dana.old].sort());
});

test("kp sync reports a contact whose profile cannot be read", async () => {
  const kp = await appFolder();
  expect(
    (
      await addContact(sessions.owner.fetch, {
        kp,
        contact: {
          handle: "carol",
          name: "carol",
          person: `${base}nobody/profile/card#me`,
          defaultAgent: `${base}nobody/knowledge-pods/agents/default#id`,
        },
      })
    ).status,
  ).toBe("added");

  const { reports, exit } = await sync(kp);
  expect(exit).toBe(0);
  expect(reports).toContain(
    "carol's profile cannot be read; carol gets nothing new until it can.",
  );
});

test.each([
  ["remove", (d: Dana) => [d.person], () => null],
  ["replace", (d: Dana) => [d.person, d.agent].sort(), (d: Dana) => d.agent],
  ["later", (d: Dana) => [d.person, d.old].sort(), (d: Dana) => d.old],
] as const)(
  "kp sync in a terminal asks about a changed default agent, and %s does what it says",
  async (answer, acl, book) => {
    const kp = await appFolder();
    const dana = await danaReadsFood(kp, true);
    const asked: [string, string | null][] = [];

    // The CSS profiles of amelia and bob name no agent: they are asked
    // about too, and left as they are.
    await sync(kp, (handle, agent) => {
      asked.push([handle, agent]);
      return Promise.resolve(handle === "dana" ? answer : "later");
    });
    expect(asked.filter(([h]) => h === "dana")).toEqual([["dana", dana.agent]]);
    expect(await aclAgents(kp)).toEqual(acl(dana));
    const found = await readAddressBook(sessions.owner.fetch, kp);
    expect(
      found.status === "ok" &&
        found.contacts.find((c) => c.handle === "dana")?.defaultAgent,
    ).toBe(book(dana));
  },
);

test("kp sync asks nothing about a contact whose profile names the agent the address book holds", async () => {
  const kp = await appFolder();
  await danaReadsFood(kp, false);
  const asked: string[] = [];
  const { reports } = await sync(kp, (handle) => {
    asked.push(handle);
    return Promise.resolve("later");
  });
  expect(asked).not.toContain("dana");
  expect(reports).not.toContain("dana's profile");
});

// ------------------------------------- a changed default agent, refused

// `kp share add --contact` as the command line runs it.
async function shareAddAs(kp: string, topic: string, ask?: Ask) {
  const ctx: OwnerCommandContext = {
    fetch: sessions.owner.fetch,
    owner,
    kp,
    report: () => undefined,
    ...(ask === undefined ? {} : { askDefaultAgent: ask }),
  };
  return shareAddCommand(ctx, topic, { contact: "dana", everyRole: true });
}

test("kp share add in a terminal grants nothing to an agent the run's question removed", async () => {
  const kp = await appFolder();
  const dana = await danaReadsFood(kp, true);
  expect(
    await addTopic(sessions.owner.fetch, { kp, topic: "drinks", label: null }),
  ).toMatchObject({ status: "added" });
  await item(kp, "drinks", "A preference.");

  await expect(
    shareAddAs(kp, "drinks", (handle) =>
      Promise.resolve(handle === "dana" ? "remove" : "later"),
    ),
  ).rejects.toMatchObject({ code: "no-default-agent" });
  expect(await aclAgents(kp, "drinks")).toEqual([]);
  expect(await aclAgents(kp)).toEqual([dana.person]);
  expect((await grantsOf(kp)).filter((g) => g.topic === "drinks")).toEqual([]);
});

test("kp share add without a terminal refuses a contact whose profile names another default agent", async () => {
  const kp = await appFolder();
  await danaReadsFood(kp, true);
  expect(
    await addTopic(sessions.owner.fetch, { kp, topic: "drinks", label: null }),
  ).toMatchObject({ status: "added" });
  await item(kp, "drinks", "A preference.");

  await expect(shareAddAs(kp, "drinks")).rejects.toMatchObject({
    code: "default-agent-changed",
  });
  expect(await aclAgents(kp, "drinks")).toEqual([]);
});

test("kp sync whose change of a default agent stops reports it, goes on and exits 3", async () => {
  const kp = await appFolder();
  const dana = await danaReadsFood(kp, true);

  const stopped = await sync(
    kp,
    (handle) => Promise.resolve(handle === "dana" ? "replace" : "later"),
    stoppingAt(sessions.owner.fetch, nth("PUT", "memory/food/.acl")()),
  );
  expect(stopped.exit).toBe(3);
  expect(stopped.result).toMatchObject({ notInEffect: ["dana"] });
  expect(stopped.reports).toContain("Compared groups, blocks");
  expect(stopped.reports).toContain(
    "dana's new default agent is not in effect in food; run kp contact add with --confirm-default-agent.",
  );

  // Any run completes the removal of the old agent; the new one reads
  // only once `kp contact add --confirm-default-agent` confirms it again
  // (specification 1.5), although the address book names it already.
  const again = await sync(kp);
  expect(again.exit).toBe(0);
  // The grant names the new agent, the ACL does not grant it yet.
  expect(again.reports).toContain(
    "Could not complete a change for food (replacement-unfinished).",
  );
  expect(await aclAgents(kp)).toEqual([dana.person]);
  const shown = await contactProfile(globalThis.fetch, dana.person, dana.agent);
  expect(
    await contactAdd(
      {
        fetch: sessions.owner.fetch,
        owner,
        kp,
        report: () => undefined,
      },
      shown,
      { noPod: true, publicFetch: globalThis.fetch },
      undefined,
    ),
  ).toMatchObject({ result: { status: "default-agent-replaced" }, exit: 0 });
  expect(await aclAgents(kp)).toEqual([dana.person, dana.agent].sort());
});

test("kp contact add --confirm-default-agent for a contact with nothing unfinished says it is a contact already", async () => {
  const kp = await appFolder();
  const dana = await danaReadsFood(kp, false);
  const shown = await contactProfile(globalThis.fetch, dana.person, dana.agent);
  expect(
    await contactAdd(
      { fetch: sessions.owner.fetch, owner, kp, report: () => undefined },
      shown,
      { noPod: true, publicFetch: globalThis.fetch },
      undefined,
    ),
  ).toMatchObject({ result: { status: "exists" } });
});

test("kp contact add that cannot read the source list says that the server did not answer and that the contact is in the address book", async () => {
  const kp = await appFolder();
  const dana = await danaReadsFood(kp, false);
  const listAway = stoppingAt(sessions.owner.fetch, (_, url) =>
    url.includes("sources"),
  );
  await expect(
    addDana(kp, dana, { confirm: true }, listAway),
  ).rejects.toMatchObject({
    code: "server-unreachable",
    message:
      "The Solid server did not answer. Try again later. dana is in the address book.",
  });
});

test("kp share add whose server goes away after the ACL is written says where it stopped", async () => {
  const kp = await appFolder();
  const dana = await danaReadsFood(kp, false);
  expect(
    await addTopic(sessions.owner.fetch, { kp, topic: "drinks", label: null }),
  ).toMatchObject({ status: "added" });
  // The ACL is written and read back; the grant directory after it gets
  // no answer any more.
  let written = false;
  const away = stoppingAt(sessions.owner.fetch, (method, url) => {
    if (method === "PUT" && url.includes("memory/drinks/.acl")) written = true;
    return written && url.includes("/grants/");
  });
  const failed: unknown = await shareAddCommand(
    { fetch: away, owner, kp, report: () => undefined },
    "drinks",
    { contact: "dana", everyRole: true },
  ).catch((error: unknown) => error);
  expect(await aclAgents(kp, "drinks")).toContain(dana.person);
  expect(failed).toMatchObject({
    code: "server-unreachable",
    message:
      "The Solid server did not answer. Try again later. Stopped at grant-directory.",
  });
});

test("a write whose answer is lost says that it may have been done", async () => {
  const kp = await appFolder();
  const reader = await danaReadsFood(kp, false);
  const lost = (part: string): OwnerCommandContext => ({
    fetch: stoppingAt(
      sessions.owner.fetch,
      (method, url) => method === "PUT" && url.includes(part),
    ),
    owner,
    kp,
    report: () => undefined,
  });
  const words = "The Solid server did not answer. Try again later.";
  await expect(
    privacyThresholdCommand(lost("privacy.md"), "0.5"),
  ).rejects.toMatchObject({
    code: "server-unreachable",
    message: `${words} privacy.md may have been written; run kp privacy show to see.`,
  });
  const shown = await contactProfile(
    globalThis.fetch,
    reader.person,
    reader.agent,
  );
  await expect(
    contactAdd(
      lost("sources.ttl"),
      shown,
      { pod: await newPod(), publicFetch: globalThis.fetch },
      undefined,
    ),
  ).rejects.toMatchObject({
    code: "server-unreachable",
    message: `${words} dana is in the address book. The source list may have been written; run kp contact list to see.`,
  });

  await unshare(sessions.owner.fetch, kp, reader);
  await expect(
    contactRemoveCommand(lost("contacts.ttl"), "dana"),
  ).rejects.toMatchObject({
    code: "server-unreachable",
    message: `${words} dana may still be in the address book; run kp contact remove again.`,
  });
  // Someone else, not in the address book yet.
  const other = dana();
  const erin = await contactProfile(
    globalThis.fetch,
    other.person,
    other.agent,
  );
  await expect(
    contactAdd(
      lost("contacts.ttl"),
      erin,
      { handle: "erin", publicFetch: globalThis.fetch },
      undefined,
    ),
  ).rejects.toMatchObject({
    code: "server-unreachable",
    message: `${words} erin may not have been added; run kp contact add again.`,
  });
});

test("a group whose document gets no answer is not called invalid", async () => {
  const kp = await appFolder();
  await danaReadsFood(kp, false);
  await expect(
    groupMemberAddCommand(
      {
        fetch: stoppingAt(sessions.owner.fetch, (_, url) =>
          url.endsWith("/team.ttl"),
        ),
        owner,
        kp,
        report: () => undefined,
      },
      "team",
      "dana",
      { everyRole: true },
    ),
  ).rejects.toMatchObject({
    code: "server-unreachable",
    message: "The Solid server did not answer. Try again later.",
  });
});

test("kp share add refuses a contact whose agent document does not name them as a profile that cannot be read", async () => {
  const kp = await appFolder();
  const dana = await danaReadsFood(kp, false);
  expect(
    await addTopic(sessions.owner.fetch, { kp, topic: "drinks", label: null }),
  ).toMatchObject({ status: "added" });
  documents.set(
    new URL(dana.agent).pathname,
    `<#id> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${owner}> .`,
  );
  await expect(shareAddAs(kp, "drinks")).rejects.toMatchObject({
    code: "contact-profile-unreadable",
  });
});

test("kp sync asks nothing while the sharing record cannot be used", async () => {
  const kp = await appFolder();
  await danaReadsFood(kp, true);
  const put = await sessions.owner.fetch(`${kp}owner/sharing.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: "<> <https://knowledge-pods.example/vocab#grant> 42 .",
  });
  await put.body?.cancel();
  expect(put.ok).toBe(true);
  const asked: string[] = [];

  const { reports } = await sync(kp, (handle) => {
    asked.push(handle);
    return Promise.resolve("remove");
  });
  expect(reports).toContain("The sharing record cannot be used");
  expect(asked).toEqual([]);
});

test.each([
  ["names someone else", "foreign"],
  ["is gone", "gone"],
] as const)(
  "kp sync asks about a default agent whose document %s, later preselected",
  async (_, how) => {
    for (const answer of ["later", "remove"] as const) {
      const kp = await appFolder();
      const dana = await danaReadsFood(kp, false);
      const path = new URL(dana.agent).pathname;
      if (how === "gone") documents.delete(path);
      else
        documents.set(
          path,
          `<#id> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${owner}> .`,
        );
      const asked: [string, string | null, string | null, boolean][] = [];

      const { reports, exit } = await sync(kp, (handle, agent, old, later) => {
        asked.push([handle, agent, old, later === true]);
        return Promise.resolve(handle === "dana" ? answer : "later");
      });
      expect(exit).toBe(0);
      expect(asked.filter(([h]) => h === "dana")).toEqual([
        ["dana", null, dana.agent, true],
      ]);
      expect(reports).toContain(
        "dana's default agent no longer acts for dana (its agent document is gone or names someone else); it gets nothing new, and keeping it until you decide is preselected; without a terminal, remove it with kp contact add --remove-old-agent.",
      );
      expect(await aclAgents(kp)).toEqual(
        answer === "remove" ? [dana.person] : [dana.person, dana.agent].sort(),
      );
    }
  },
);

test("kp sync reports a default agent whose server does not answer, and asks nothing", async () => {
  const kp = await appFolder();
  const dana = await danaReadsFood(kp, false);
  failing.add(new URL(dana.agent).pathname);
  const asked: string[] = [];

  const { reports, exit } = await sync(kp, (handle) => {
    asked.push(handle);
    return Promise.resolve("remove");
  });
  expect(exit).toBe(0);
  expect(asked).not.toContain("dana");
  expect(reports).toContain(
    "dana's default agent cannot be checked (its agent document cannot be read); dana gets nothing new until it can.",
  );
  expect(await aclAgents(kp)).toEqual([dana.person, dana.agent].sort());
});

test.each([
  ["remove", null],
  ["later", null],
  ["replace", "agent"],
] as const)(
  "kp sync asks about a contact without an agent whose profile names one, and %s does what it says",
  async (answer, book) => {
    const kp = await appFolder();
    const d = dana();
    expect(
      (
        await addContact(sessions.owner.fetch, {
          kp,
          contact: {
            handle: "dana",
            name: "dana",
            person: d.person,
            defaultAgent: null,
          },
        })
      ).status,
    ).toBe("added");
    const asked: [string, string | null, string | null][] = [];

    const { reports } = await sync(kp, (handle, agent, old) => {
      asked.push([handle, agent, old]);
      return Promise.resolve(handle === "dana" ? answer : "later");
    });
    expect(asked.filter(([h]) => h === "dana")).toEqual([
      ["dana", d.agent, null],
    ]);
    expect(reports).toContain(
      "dana's profile names a default agent, and the address book names none; it gets nothing until you confirm it with kp contact add.",
    );
    const found = await readAddressBook(sessions.owner.fetch, kp);
    expect(
      found.status === "ok" &&
        found.contacts.find((c) => c.handle === "dana")?.defaultAgent,
    ).toBe(book === null ? null : d.agent);
  },
);

test("kp sync reports a profile that names two default agents, and asks nothing", async () => {
  const kp = await appFolder();
  const dana = await danaReadsFood(kp, false);
  const id = new URL(dana.person).pathname.split("/")[1];
  documents.set(
    `/${id}/profile/card`,
    `<#me> a <http://xmlns.com/foaf/0.1/Person> ; <https://knowledge-pods.example/vocab#defaultAgent> <${dana.agent}>, <${dana.old}> .`,
  );
  const asked: string[] = [];

  const { reports, exit } = await sync(kp, (handle) => {
    asked.push(handle);
    return Promise.resolve("remove");
  });
  expect(exit).toBe(0);
  expect(asked).not.toContain("dana");
  expect(reports).toContain(
    "dana's profile names more than one default agent, or one whose address is not accepted; dana gets nothing new until it names one.",
  );
  expect(await aclAgents(kp)).toEqual([dana.person, dana.agent].sort());
});

// ------------------------------------- from the final review of this branch

test("kp sync reports a profile that names another agent whose document does not name the contact, and asks nothing", async () => {
  const kp = await appFolder();
  const dana = await danaReadsFood(kp, false);
  const id = new URL(dana.person).pathname.split("/")[1];
  // The profile names `old`, which has no document: the agent the
  // address book names is fine.
  documents.set(
    `/${id}/profile/card`,
    `<#me> a <http://xmlns.com/foaf/0.1/Person> ; <https://knowledge-pods.example/vocab#defaultAgent> <${dana.old}> .`,
  );
  const asked: string[] = [];

  const { reports } = await sync(kp, (handle) => {
    asked.push(handle);
    return Promise.resolve("remove");
  });
  expect(asked).not.toContain("dana");
  expect(reports).toContain(
    "dana's profile names another default agent, whose agent document does not name dana; it gets nothing until that is put right.",
  );
  expect(reports).not.toContain("no longer acts for dana");
  expect(await aclAgents(kp)).toEqual([dana.person, dana.agent].sort());
});

test("kp sync does not report a replacement as unfinished where the ACL no longer grants the contact", async () => {
  const kp = await appFolder();
  const dana = await danaReadsFood(kp, false);
  const acl = await aclOf(sessions.owner.fetch, { kp, owner, topic: "food" });
  if ("status" in acl || acl.own === null) throw new Error("no ACL");
  expect(
    await editTopicAcl(
      sessions.owner.fetch,
      `${kp}memory/food/`,
      { owner, add: [], remove: [dana.person, dana.agent] },
      { basedOn: { etag: acl.own.etag } },
    ),
  ).toMatchObject({ status: "written" });

  const { reports } = await sync(kp);
  expect(reports).not.toContain("replacement-unfinished");
});

test("kp sync carries a stopped change of a default agent into an addition not in effect", async () => {
  const kp = await appFolder();
  await item(kp, "work", "A plan.");
  expect(
    await addGroup(sessions.owner.fetch, { kp, group: "team", name: "Team" }),
  ).toMatchObject({ status: "added" });
  expect(
    await shareAddGroup(sessions.owner.fetch, {
      kp,
      owner,
      topic: "work",
      group: "team",
      checkProfile: () => Promise.resolve("ok" as const),
      decide: (items) =>
        Promise.resolve(
          Object.fromEntries(items.map((i) => [i.identifier, "release"])),
        ),
    }),
  ).toMatchObject({ status: "shared" });
  await memberAdd(
    stoppingAt(sessions.owner.fetch, nth("PUT", "memory/work/.acl")()),
    { kp, owner, group: "team", ...bob },
  );
  await danaReadsFood(kp, true);

  const reports: string[] = [];
  const error = await syncCommand({
    fetch: stoppingAt(sessions.owner.fetch, nth("PUT", "memory/food/.acl")()),
    owner,
    kp,
    report: (text) => reports.push(text),
    askDefaultAgent: (handle) =>
      Promise.resolve(handle === "dana" ? "replace" : "later"),
  }).catch((e: unknown) => e);
  expect(error).toMatchObject({
    code: "addition-unfinished",
    extra: { agentsNotInEffect: ["dana"] },
  });
});

test("kp sync reports another agent whose document does not name a contact without an agent", async () => {
  const kp = await appFolder();
  const d = dana();
  expect(
    (
      await addContact(sessions.owner.fetch, {
        kp,
        contact: {
          handle: "dana",
          name: "dana",
          person: d.person,
          defaultAgent: null,
        },
      })
    ).status,
  ).toBe("added");
  documents.set(
    new URL(d.agent).pathname,
    `<#id> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${owner}> .`,
  );

  const { reports } = await sync(kp);
  expect(reports).toContain(
    "dana's profile names another default agent, whose agent document does not name dana; it gets nothing until that is put right.",
  );
});

test("kp contact add --remove-old-agent without a readable profile completes a removal under way", async () => {
  const kp = await appFolder();
  expect(await share(kp, amelia)).toMatchObject({ status: "shared" });
  const stopped = await replaceDefaultAgent(
    stoppingAt(sessions.owner.fetch, nth("PUT", "memory/food/.acl")()),
    { kp, owner, handle: "amelia", agent: null },
  );
  expect("stops" in stopped && stopped.stops.length === 0).toBe(false);
  expect(await aclAgents(kp)).toContain(amelia.agent);

  expect(
    await contactRemoveOldAgent(
      { fetch: sessions.owner.fetch, owner, kp, report: () => undefined },
      amelia.person,
      { publicFetch: globalThis.fetch },
    ),
  ).toMatchObject({ exit: 0 });
  expect(await aclAgents(kp)).toEqual([amelia.person]);
});

// Every write of the ACL of `food` fails, as while its server refuses it.
const foodAclFails = () =>
  stoppingAt(
    sessions.owner.fetch,
    (method, url) => method === "PUT" && url.includes("memory/food/.acl"),
  );

test("kp contact add --remove-old-agent exits 3 while a removal under way still cannot be completed", async () => {
  const kp = await appFolder();
  const dana = await danaReadsFood(kp, true);
  const failing = foodAclFails();
  await replaceDefaultAgent(failing, {
    kp,
    owner,
    handle: "dana",
    agent: null,
  });
  const ctx = { fetch: failing, owner, kp, report: () => undefined };
  const left = {
    result: { status: "default-agent-removed", notInEffect: ["food"] },
    exit: 3,
  };

  // Without a usable profile, then with one that names another agent.
  expect(
    await contactRemoveOldAgent(ctx, dana.person, {
      publicFetch: globalThis.fetch,
    }),
  ).toMatchObject(left);
  expect(
    await contactAdd(
      ctx,
      await contactProfile(globalThis.fetch, dana.person, undefined),
      { removeOldAgent: true, publicFetch: globalThis.fetch },
      undefined,
    ),
  ).toMatchObject(left);
  expect(await aclAgents(kp)).toContain(dana.old);
});

test("kp contact add --confirm-default-agent takes out the old agent the run before it could not", async () => {
  const kp = await appFolder();
  const dana = await danaReadsFood(kp, true);
  await replaceDefaultAgent(foodAclFails(), {
    kp,
    owner,
    handle: "dana",
    agent: dana.agent,
  });

  // The run's own write fails once; the command's writes do not.
  expect(
    await contactAdd(
      {
        fetch: stoppingAt(
          sessions.owner.fetch,
          nth("PUT", "memory/food/.acl")(),
        ),
        owner,
        kp,
        report: () => undefined,
      },
      await contactProfile(globalThis.fetch, dana.person, dana.agent),
      { publicFetch: globalThis.fetch },
      undefined,
    ),
  ).toMatchObject({ result: { status: "default-agent-replaced" }, exit: 0 });
  expect(await aclAgents(kp)).toEqual([dana.person, dana.agent].sort());
});

test("while the sharing record is missing and a contact reads, the run asks nothing and no agent is reported as removed", async () => {
  const kp = await appFolder();
  const dana = await danaReadsFood(kp, true);
  const gone = await sessions.owner.fetch(`${kp}owner/sharing.ttl`, {
    method: "DELETE",
  });
  await gone.body?.cancel();
  expect(gone.ok).toBe(true);
  const asked: string[] = [];

  const { reports } = await sync(kp, (handle) => {
    asked.push(handle);
    return Promise.resolve("remove");
  });
  expect(asked).toEqual([]);
  expect(reports).toContain("The sharing record cannot be used");

  const said: string[] = [];
  await expect(
    contactRemoveOldAgent(
      {
        fetch: sessions.owner.fetch,
        owner,
        kp,
        report: (text) => said.push(text),
      },
      dana.person,
      { publicFetch: globalThis.fetch },
    ),
  ).rejects.toMatchObject({ code: "record-missing" });
  expect(said.join("\n")).toContain("dana's default agent is not changed.");
  // The address book still names the agent, so the command can run again.
  const book = await readAddressBook(sessions.owner.fetch, kp);
  expect(
    book.status === "ok" &&
      book.contacts.find((c) => c.handle === "dana")?.defaultAgent,
  ).toBe(dana.old);
  expect(await aclAgents(kp)).toContain(dana.old);
});

test("kp contact add --remove-old-agent without a readable profile takes --no-pod and says that --handle was not used", async () => {
  const kp = await appFolder();
  const dana = await danaReadsFood(kp, false);
  const own = ownPodOf(owner, kp);
  expect(
    await setSourceEntry(sessions.owner.fetch, {
      kp,
      own,
      owner: dana.person,
      pod: `${profiles.url}pod/`,
    }),
  ).toMatchObject({ status: "written" });
  documents.delete(new URL(dana.person).pathname);
  const said: string[] = [];

  expect(
    await contactRemoveOldAgent(
      {
        fetch: sessions.owner.fetch,
        owner,
        kp,
        report: (text) => said.push(text),
      },
      dana.person,
      { handle: "other", noPod: true, publicFetch: globalThis.fetch },
    ),
  ).toMatchObject({
    result: { status: "default-agent-removed", pod: null },
    exit: 0,
  });
  const sources = await sourcePods(sessions.owner.fetch, kp, own);
  expect(sources.status === "ok" && sources.pods.has(dana.person)).toBe(false);
  expect(said.join("\n")).toContain("--handle other was not used");
});

test("kp sync goes on past a grant that names the owner as contact", async () => {
  const kp = await appFolder();
  const dana = await danaReadsFood(kp, false);
  const url = `${kp}owner/sharing.ttl`;
  const text = await (await sessions.owner.fetch(url)).text();
  expect(text).toContain(dana.person);
  const put = await sessions.owner.fetch(url, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: text.replaceAll(dana.person, owner),
  });
  await put.body?.cancel();
  expect(put.ok).toBe(true);
  const directory = await readGrantDirectory(
    sessions.owner.fetch,
    kp,
    dana.agent,
  );
  if (directory.status !== "ok" || directory.etag === null)
    throw new Error(directory.status);
  await writeGrantDirectory(sessions.owner.fetch, {
    kp,
    owner,
    agent: dana.agent,
    person: dana.person,
    containers: [],
    basedOn: { etag: directory.etag },
  });

  expect(await sync(kp)).toMatchObject({ exit: 0 });
});

// `kp contact add` for dana, whose profile names her new agent.
const addDana = async (
  kp: string,
  d: Dana,
  options: { confirm: boolean },
  fetchFn: typeof fetch = sessions.owner.fetch,
) =>
  contactAdd(
    { fetch: fetchFn, owner, kp, report: () => undefined },
    await contactProfile(
      globalThis.fetch,
      d.person,
      options.confirm ? d.agent : undefined,
    ),
    {
      ...(options.confirm ? {} : { removeOldAgent: true }),
      publicFetch: globalThis.fetch,
    },
    undefined,
  );

const removeDana = (kp: string, d: Dana, said: string[] = []) =>
  contactRemoveOldAgent(
    {
      fetch: sessions.owner.fetch,
      owner,
      kp,
      report: (text) => said.push(text),
    },
    d.person,
    { publicFetch: globalThis.fetch },
  );

async function putTurtle(url: string, body: string) {
  const put = await sessions.owner.fetch(url, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body,
  });
  await put.body?.cancel();
  expect(put.ok).toBe(true);
}

// Dana reads `topic` only as a member of the group team, with her old agent.
async function danaInTeam(kp: string, topic: string): Promise<Dana> {
  const d = dana();
  await addContact(sessions.owner.fetch, {
    kp,
    contact: {
      handle: "dana",
      name: "dana",
      person: d.person,
      defaultAgent: d.old,
    },
  });
  await addGroup(sessions.owner.fetch, { kp, group: "team", name: "Team" });
  await memberAdd(sessions.owner.fetch, {
    kp,
    owner,
    group: "team",
    person: d.person,
    agent: d.old,
  });
  expect(
    await shareAddGroup(sessions.owner.fetch, {
      kp,
      owner,
      topic,
      group: "team",
      checkProfile: () => Promise.resolve("ok" as const),
    }),
  ).toMatchObject({ status: "shared" });
  return d;
}

test.each([
  ["--confirm-default-agent", true, "default-agent-replaced"],
  ["--remove-old-agent", false, "default-agent-removed"],
] as const)(
  "kp contact add %s after a replacement that left the old agent takes it out, or exits 3",
  async (_, confirm, status) => {
    const kp = await appFolder();
    const d = await danaReadsFood(kp, true);
    // The new agent entered, the write that takes the old one out failed.
    await replaceDefaultAgent(
      stoppingAt(sessions.owner.fetch, nth("PUT", "memory/food/.acl", 2)()),
      { kp, owner, handle: "dana", agent: d.agent },
    );
    expect(await aclAgents(kp)).toContain(d.old);

    expect(await addDana(kp, d, { confirm }, foodAclFails())).toMatchObject({
      result: { status, notInEffect: ["food"] },
      exit: 3,
    });
    // The run before the command takes it out by itself.
    expect(await addDana(kp, d, { confirm })).toMatchObject({ exit: 0 });
    expect(await aclAgents(kp)).toEqual([d.person, d.agent].sort());
  },
);

test("kp contact add --confirm-default-agent completes a stopped replacement of a contact who reads through a group", async () => {
  const kp = await appFolder();
  const d = await danaInTeam(kp, "food");
  await replaceDefaultAgent(foodAclFails(), {
    kp,
    owner,
    handle: "dana",
    agent: d.agent,
  });

  expect(await addDana(kp, d, { confirm: true })).toMatchObject({ exit: 0 });
  const agents = await aclAgents(kp);
  expect(agents).toContain(d.agent);
  expect(agents).not.toContain(d.old);
});

test("an old agent is taken out of the block of a group whose document is not valid", async () => {
  const kp = await appFolder();
  const d = await danaInTeam(kp, "food");
  await putTurtle(`${kp}owner/groups/team.ttl`, "<#x> <#y> <#z> .");

  expect(await removeDana(kp, d)).toMatchObject({ exit: 0 });
  expect(await aclAgents(kp)).not.toContain(d.old);
});

test("an old agent a hand edit put into the block of the owner's agents is taken out", async () => {
  const kp = await appFolder();
  const d = await danaReadsFood(kp, true);
  const url = `${kp}memory/food/.acl`;
  const acl = await (await sessions.owner.fetch(url)).text();
  await putTurtle(
    url,
    `${acl.replaceAll(`<${d.old}>`, `<${d.person}>`)}
<${url}#agents> <http://www.w3.org/ns/auth/acl#agent> <${d.old}> .
`,
  );

  expect(await removeDana(kp, d)).toMatchObject({ exit: 0 });
  expect(await aclAgents(kp)).toEqual([d.person]);
  // The owner's own agent keeps its access.
  const left = await (await sessions.owner.fetch(url)).text();
  expect(left).toContain("/owner/knowledge-pods/agents/default#id");
});

test("an old agent that still reads through a block of no group is a stop, and the next run completes it", async () => {
  const kp = await appFolder();
  const d = await danaReadsFood(kp, true);
  const url = `${kp}memory/food/.acl`;
  const acl = await (await sessions.owner.fetch(url)).text();
  await putTurtle(
    url,
    `${acl}
<${url}#by-hand> a <http://www.w3.org/ns/auth/acl#Authorization> ;
  <http://www.w3.org/2000/01/rdf-schema#seeAlso> <${base}elsewhere> ;
  <http://www.w3.org/ns/auth/acl#agent> <${d.old}> ;
  <http://www.w3.org/ns/auth/acl#accessTo> <${kp}memory/food/> ;
  <http://www.w3.org/ns/auth/acl#mode> <http://www.w3.org/ns/auth/acl#Read> .
`,
  );

  expect(
    await replaceDefaultAgent(sessions.owner.fetch, {
      kp,
      owner,
      handle: "dana",
      agent: null,
    }),
  ).toMatchObject({
    stops: [{ topic: "food", stop: { reason: "agent-still-reads" } }],
  });
  await sync(kp);
  expect(await removeDana(kp, d)).toMatchObject({ exit: 0 });
  expect(await aclAgents(kp)).toEqual([d.person]);
});

test("kp share add for a contact who reads the topic already does not need the profile", async () => {
  const kp = await appFolder();
  const d = await danaReadsFood(kp, true);
  expect(await shareAddAs(kp, "food")).toMatchObject({ exit: 0 });
  expect(await aclAgents(kp)).toEqual([d.person, d.old].sort());
});

test("a removal is refused before anything is written while the record is missing, also for a topic off the list", async () => {
  const kp = await appFolder();
  const d = await danaInTeam(kp, "food");
  await replaceDefaultAgent(foodAclFails(), {
    kp,
    owner,
    handle: "dana",
    agent: null,
  });
  const gone = await sessions.owner.fetch(`${kp}owner/sharing.ttl`, {
    method: "DELETE",
  });
  await gone.body?.cancel();
  await putTurtle(`${kp}settings/shared-topics.ttl`, "");
  const writes: string[] = [];
  const counted: typeof fetch = (input, init) => {
    const method = init?.method ?? "GET";
    if (method !== "GET" && method !== "HEAD") writes.push(method);
    return sessions.owner.fetch(input, init);
  };

  await expect(
    contactRemoveOldAgent(
      { fetch: counted, owner, kp, report: () => undefined },
      d.person,
      { publicFetch: globalThis.fetch },
    ),
  ).rejects.toMatchObject({ code: "record-missing" });
  expect(writes).toEqual([]);
});

test("kp sync leaves the source list alone while the address book is missing, and says so", async () => {
  const kp = await appFolder();
  const own = ownPodOf(owner, kp);
  await setSourceEntry(sessions.owner.fetch, {
    kp,
    own,
    owner: amelia.person,
    pod: `${base}reader/`,
  });
  const gone = await sessions.owner.fetch(`${kp}owner/contacts.ttl`, {
    method: "DELETE",
  });
  await gone.body?.cancel();
  expect(gone.ok).toBe(true);

  const { reports } = await sync(kp);
  expect(reports).toContain(
    "The address book is missing; the source list stays as it is.",
  );
  const pods = await sourcePods(sessions.owner.fetch, kp, own);
  expect(pods.status === "ok" && pods.pods.has(amelia.person)).toBe(true);
});
