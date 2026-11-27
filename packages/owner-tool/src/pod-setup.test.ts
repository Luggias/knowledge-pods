// Setting up a Pod in the layout of specification 1.2 (task 2.0;
// ADR-0005, ADR-0009, ADR-0024, ADR-0025, ADR-0035, ADR-0039): every
// container and ACL exists and reads back, and a second run changes
// nothing.
import { Parser } from "n3";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { signedIn } from "../../../test/signed-in.js";
import { setUpPod } from "./pod-setup.js";

const base = inject("solidServerUrl");
const accounts = inject("solidAccounts");
type Session = Awaited<ReturnType<typeof signedIn>>;
let owner: Session;
let stranger: Session;

beforeAll(async () => {
  owner = await signedIn(accounts.member);
  stranger = await signedIn(accounts.reader);
});

afterAll(async () => {
  await owner.close();
  await stranger.close();
});

// A Pod root of its own per test, inside the member's Pod, which only
// the member controls; the app folder lies directly in it.
const podRoot = () => `${base}member/s-${crypto.randomUUID()}/`;

const topics = [
  "work-contact",
  "work",
  "about-me",
  "health",
  "beliefs",
  "finances",
  "personal",
  "food",
  "hobbies",
  "education",
];

const containers = (kp: string) => [
  kp,
  `${kp}memory/`,
  ...topics.map((topic) => `${kp}memory/${topic}/`),
  `${kp}memory/private/`,
  `${kp}settings/`,
  `${kp}agents/`,
  `${kp}owner/`,
  `${kp}grants/`,
  `${kp}role-views/`,
];

const documents = (kp: string) => [
  `${kp}settings/topics.ttl`,
  `${kp}settings/shared-topics.ttl`,
  `${kp}settings/privacy.md`,
  `${kp}settings/preferences.ttl`,
];

const acls = (kp: string) => [
  `${kp}.acl`,
  `${kp}memory/.acl`,
  `${kp}settings/.acl`,
  `${kp}agents/.acl`,
];

async function get(session: Session | null, url: string) {
  const response = await (session?.fetch ?? fetch)(url, {
    headers: { accept: "text/turtle, text/markdown;q=0.9" },
  });
  return {
    status: response.status,
    body: await response.text(),
    etag: response.headers.get("etag"),
  };
}

const quads = (turtle: string, url: string) =>
  new Parser({ baseIRI: url }).parse(turtle);

const acl = "http://www.w3.org/ns/auth/acl#";
const kpNs = "https://knowledge-pods.example/vocab#";

// The agents and modes of one block of an ACL.
function blockOf(turtle: string, url: string, name: string) {
  const subject = `${url}#${name}`;
  const of = quads(turtle, url).filter((q) => q.subject.value === subject);
  const values = (local: string) =>
    of
      .filter((q) => q.predicate.value === `${acl}${local}`)
      .map((q) => q.object.value)
      .sort();
  return {
    agents: values("agent"),
    agentClasses: values("agentClass"),
    modes: values("mode"),
    accessTo: values("accessTo"),
    default: values("default"),
  };
}

test("after setup every container, document and ACL of specification 1.2 exists and reads back", async () => {
  const pod = podRoot();
  const kp = `${pod}knowledge-pods/`;

  const result = await setUpPod(owner.fetch, {
    pod,
    owner: accounts.member.webId,
  });

  expect(result.status).toBe("set-up");
  for (const url of [...containers(kp), ...documents(kp), ...acls(kp)])
    expect((await get(owner, url)).status, url).toBe(200);
  expect(result.created.sort()).toEqual(
    [...containers(kp), ...documents(kp), ...acls(kp)].sort(),
  );
  expect(result.existed).toEqual([]);
});

test("the app folder is the owner's only; memory/ and settings/ name the owner's agents, none yet", async () => {
  const pod = podRoot();
  const kp = `${pod}knowledge-pods/`;
  await setUpPod(owner.fetch, { pod, owner: accounts.member.webId });
  const me = accounts.member.webId;
  const all = [`${acl}Control`, `${acl}Read`, `${acl}Write`];

  const app = await get(owner, `${kp}.acl`);
  expect(blockOf(app.body, `${kp}.acl`, "owner")).toEqual({
    agents: [me],
    agentClasses: [],
    modes: all,
    accessTo: [kp],
    default: [kp],
  });
  expect(
    new Set(quads(app.body, `${kp}.acl`).map((q) => q.subject.value)),
  ).toEqual(new Set([`${kp}.acl#owner`]));

  for (const [folder, modes] of [
    ["memory/", [`${acl}Read`, `${acl}Write`]],
    ["settings/", [`${acl}Read`]],
  ] as const) {
    const url = `${kp}${folder}.acl`;
    const { body } = await get(owner, url);
    expect(blockOf(body, url, "owner").agents).toEqual([me]);
    expect(blockOf(body, url, "owner").modes).toEqual(all);
    // A block without agents grants nothing; creating an agent enters it
    // (specification 1.3, step 8).
    expect(blockOf(body, url, "agents")).toEqual({
      agents: [],
      agentClasses: [],
      modes: [...modes],
      accessTo: [`${kp}${folder}`],
      default: [`${kp}${folder}`],
    });
  }
});

test("nobody else reads the app folder, memory or settings", async () => {
  const pod = podRoot();
  const kp = `${pod}knowledge-pods/`;
  await setUpPod(owner.fetch, { pod, owner: accounts.member.webId });

  for (const url of [
    kp,
    `${kp}memory/`,
    `${kp}memory/health/`,
    `${kp}settings/privacy.md`,
    `${kp}owner/`,
    `${kp}grants/`,
  ]) {
    expect((await get(stranger, url)).status, url).toBe(403);
    expect((await get(null, url)).status, url).toBe(401);
  }
});

test("agent documents are public to read, but agents/ cannot be listed by others", async () => {
  const pod = podRoot();
  const kp = `${pod}knowledge-pods/`;
  await setUpPod(owner.fetch, { pod, owner: accounts.member.webId });
  const document = `${kp}agents/default`;
  const put = await owner.fetch(document, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: "<#id> a <http://www.w3.org/ns/prov#SoftwareAgent> .",
  });
  expect(put.status).toBe(201);

  expect((await get(null, document)).status).toBe(200);
  expect((await get(null, `${kp}agents/`)).status).toBe(401);
  expect((await get(stranger, `${kp}agents/`)).status).toBe(403);
  expect((await get(owner, `${kp}agents/`)).status).toBe(200);
  const { body } = await get(owner, `${kp}agents/.acl`);
  expect(blockOf(body, `${kp}agents/.acl`, "public")).toEqual({
    agents: [],
    agentClasses: ["http://xmlns.com/foaf/0.1/Agent"],
    modes: [`${acl}Read`],
    accessTo: [],
    default: [`${kp}agents/`],
  });
});

test("the settings hold the ten default topics, an empty list of shared topics, privacy.md and the defaults", async () => {
  const pod = podRoot();
  const kp = `${pod}knowledge-pods/`;
  await setUpPod(owner.fetch, { pod, owner: accounts.member.webId });

  const topicsUrl = `${kp}settings/topics.ttl`;
  const listed = quads((await get(owner, topicsUrl)).body, topicsUrl)
    .filter((q) => q.predicate.value === `${kpNs}topicIdentifier`)
    .map((q) => [q.subject.value, q.object.value]);
  expect(listed.sort()).toEqual(
    topics.map((topic) => [`${topicsUrl}#${topic}`, topic]).sort(),
  );

  const sharedUrl = `${kp}settings/shared-topics.ttl`;
  expect(quads((await get(owner, sharedUrl)).body, sharedUrl)).toEqual([]);

  const privacy = (await get(owner, `${kp}settings/privacy.md`)).body;
  expect(privacy).toMatch(
    /^---\nconfidence_threshold: 0\.7\nalways_ask:\n {2}- health\n {2}- finances\n {2}- personal\n---\n/,
  );
  for (const heading of ["My data", "People", "Contexts", "In general"])
    expect(privacy).toContain(`\n## ${heading}\n`);

  const preferencesUrl = `${kp}settings/preferences.ttl`;
  const values = Object.fromEntries(
    quads((await get(owner, preferencesUrl)).body, preferencesUrl).map((q) => [
      q.predicate.value.replace(kpNs, ""),
      q.object.value,
    ]),
  );
  expect(values).toEqual({
    recallReturnAllUpTo: "30",
    recallDefaultLimit: "10",
    recallMaxLimit: "50",
    recallMaxResultChars: "8000",
  });
});

test("the preferences repeat the classification of the start values", async () => {
  const pod = podRoot();
  const kp = `${pod}knowledge-pods/`;
  await setUpPod(owner.fetch, {
    pod,
    owner: accounts.member.webId,
    classification: {
      endpoint: "https://classifier.example/v1",
      model: 'model "1"',
    },
  });

  const url = `${kp}settings/preferences.ttl`;
  const found = quads((await get(owner, url)).body, url);
  const value = (local: string) =>
    found.find((q) => q.predicate.value === `${kpNs}${local}`)?.object;
  expect(value("classificationEndpoint")?.termType).toBe("NamedNode");
  expect(value("classificationEndpoint")?.value).toBe(
    "https://classifier.example/v1",
  );
  expect(value("classificationModel")?.value).toBe('model "1"');
});

test("a second run changes nothing and names everything as existing", async () => {
  const pod = podRoot();
  const kp = `${pod}knowledge-pods/`;
  await setUpPod(owner.fetch, { pod, owner: accounts.member.webId });
  const everything = [...containers(kp), ...documents(kp), ...acls(kp)];
  const before = await Promise.all(everything.map((url) => get(owner, url)));

  const again = await setUpPod(owner.fetch, {
    pod,
    owner: accounts.member.webId,
  });

  expect(again.status).toBe("set-up");
  expect(again.created).toEqual([]);
  expect([...again.existed].sort()).toEqual([...everything].sort());
  const after = await Promise.all(everything.map((url) => get(owner, url)));
  expect(after.map((a) => a.etag)).toEqual(before.map((b) => b.etag));
});

test("a Pod set up in part is completed, and what the owner wrote stays", async () => {
  const pod = podRoot();
  const kp = `${pod}knowledge-pods/`;
  // The app folder and the owner's own topic list exist; nothing else.
  const own = "<#work> a <https://knowledge-pods.example/vocab#Topic> .\n";
  const put = await owner.fetch(`${kp}settings/topics.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: own,
  });
  expect(put.status).toBe(201);

  const result = await setUpPod(owner.fetch, {
    pod,
    owner: accounts.member.webId,
  });

  expect(result.status).toBe("set-up");
  expect(result.existed).toEqual(
    expect.arrayContaining([kp, `${kp}settings/`, `${kp}settings/topics.ttl`]),
  );
  expect(result.created).toContain(`${kp}.acl`);
  const topicsUrl = `${kp}settings/topics.ttl`;
  expect(quads((await get(owner, topicsUrl)).body, topicsUrl)).toHaveLength(1);
  expect((await get(stranger, kp)).status).toBe(403);
});

test("a refused write stops the setup and says where", async () => {
  const pod = podRoot();
  // The stranger may not write into the member's Pod.
  const result = await setUpPod(stranger.fetch, {
    pod,
    owner: accounts.reader.webId,
  });

  expect(result).toEqual({
    status: "stopped",
    at: `${pod}knowledge-pods/`,
    reason: { status: "forbidden" },
    created: [],
    existed: [],
  });
});

test.each([
  ["a Pod root without a trailing slash", { pod: "https://pod.example/x" }],
  ["a Pod root with a query", { pod: "https://pod.example/x/?a=1" }],
  ["a Pod root that is no http address", { pod: "ftp://pod.example/x/" }],
  ["an owner that is no WebID", { owner: "not a webid" }],
])("refuses %s before anything is sent", async (_, wrong) => {
  let sent = false;
  const spy: typeof fetch = () => {
    sent = true;
    return Promise.reject(new Error("not expected"));
  };
  await expect(
    setUpPod(spy, {
      pod: "https://pod.example/x/",
      owner: "https://pod.example/x/profile/card#me",
      ...wrong,
    }),
  ).rejects.toThrow(TypeError);
  expect(sent).toBe(false);
});
