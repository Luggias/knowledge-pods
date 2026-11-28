// Setting up a Pod in the layout of specification 1.2 (task 2.0;
// ADR-0005, ADR-0009, ADR-0024, ADR-0025, ADR-0035, ADR-0039): every
// container and ACL exists and reads back, and a second run changes
// nothing.
import { Parser } from "n3";
import { afterAll, beforeAll, expect, inject, test, vi } from "vitest";
import { localServer } from "../../../test/local-server.js";
import { signedIn } from "../../../test/signed-in.js";
import { setUpPod } from "./pod-setup.js";

// A setup makes some thirty requests. Alone a test takes under a second,
// but every test file shares one local Solid server, and in a full run
// the setup tests took three to eight times as long and crossed the
// default of 5 s.
vi.setConfig({ testTimeout: 20_000 });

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

test("every ACL holds exactly the blocks of specifications 1.2 and 1.3; the agents' blocks name nobody yet", async () => {
  const pod = podRoot();
  const kp = `${pod}knowledge-pods/`;
  await setUpPod(owner.fetch, { pod, owner: accounts.member.webId });
  const me = accounts.member.webId;
  const read = `${acl}Read`;
  const write = `${acl}Write`;
  const all = [`${acl}Control`, read, write];
  const ownerBlock = (folder: string) => ({
    agents: [me],
    agentClasses: [],
    modes: all,
    accessTo: [folder],
    default: [folder],
  });
  // A block without agents grants nothing; creating an agent enters it
  // (specification 1.3, step 8).
  const agentsBlock = (folder: string, modes: string[]) => ({
    agents: [],
    agentClasses: [],
    modes,
    accessTo: [folder],
    default: [folder],
  });
  const expected: [string, Record<string, object>][] = [
    [kp, { owner: ownerBlock(kp) }],
    [
      `${kp}memory/`,
      {
        owner: ownerBlock(`${kp}memory/`),
        agents: agentsBlock(`${kp}memory/`, [read, write]),
      },
    ],
    [
      `${kp}settings/`,
      {
        owner: ownerBlock(`${kp}settings/`),
        agents: agentsBlock(`${kp}settings/`, [read]),
      },
    ],
    [
      `${kp}agents/`,
      {
        owner: ownerBlock(`${kp}agents/`),
        // Everyone reads the documents, nobody but the owner lists them.
        public: {
          agents: [],
          agentClasses: ["http://xmlns.com/foaf/0.1/Agent"],
          modes: [read],
          accessTo: [],
          default: [`${kp}agents/`],
        },
      },
    ],
  ];

  for (const [folder, blocks] of expected) {
    const url = `${folder}.acl`;
    const { body } = await get(owner, url);
    const subjects = new Set(quads(body, url).map((q) => q.subject.value));
    expect(subjects, url).toEqual(
      new Set(Object.keys(blocks).map((name) => `${url}#${name}`)),
    );
    for (const [name, block] of Object.entries(blocks))
      expect(blockOf(body, url, name), `${url}#${name}`).toEqual(block);
  }
});

test("nobody else reads or writes the app folder, memory or settings", async () => {
  const pod = podRoot();
  const kp = `${pod}knowledge-pods/`;
  await setUpPod(owner.fetch, { pod, owner: accounts.member.webId });

  for (const url of [
    kp,
    `${kp}memory/`,
    `${kp}memory/health/`,
    `${kp}settings/`,
    `${kp}settings/privacy.md`,
    `${kp}owner/`,
    `${kp}grants/`,
    `${kp}role-views/`,
  ]) {
    expect((await get(stranger, url)).status, url).toBe(403);
    expect((await get(null, url)).status, url).toBe(401);
  }
  for (const url of [`${kp}memory/health/x.txt`, `${kp}settings/x.txt`]) {
    const response = await stranger.fetch(url, {
      method: "PUT",
      headers: { "content-type": "text/plain" },
      body: "x",
    });
    await response.body?.cancel();
    expect(response.status, url).toBe(403);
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

// The owner's own topic list, written before the setup runs.
async function ownTopicList(kp: string, identifiers: string[]) {
  const put = await owner.fetch(`${kp}settings/topics.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: identifiers
      .map(
        (id) =>
          `<#${id}> a <${kpNs}Topic> ; <${kpNs}topicIdentifier> "${id}" .`,
      )
      .join("\n"),
  });
  expect(put.status).toBe(201);
}

test("a Pod set up in part is completed, and what the owner wrote stays", async () => {
  const pod = podRoot();
  const kp = `${pod}knowledge-pods/`;
  // The app folder and the owner's own topic list exist; nothing else.
  await ownTopicList(kp, ["work"]);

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
  expect(quads((await get(owner, topicsUrl)).body, topicsUrl)).toHaveLength(2);
  expect((await get(stranger, kp)).status).toBe(403);
  // The list names work, whose container is missing: reported, never
  // created, since a removal stopped halfway deletes the container
  // first (ADR-0024); completing it is a later run's (task 5.1).
  expect(result).toMatchObject({ listedWithoutFolder: ["work"] });
  expect((await get(owner, `${kp}memory/work/`)).status).toBe(404);
});

test("a topic list whose topics all have their container reports none missing", async () => {
  const pod = podRoot();
  const kp = `${pod}knowledge-pods/`;
  await ownTopicList(kp, ["work"]);
  const folder = await owner.fetch(`${kp}memory/work/`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
  });
  expect(folder.status).toBe(201);

  const result = await setUpPod(owner.fetch, {
    pod,
    owner: accounts.member.webId,
  });

  expect(result).toMatchObject({ status: "set-up", listedWithoutFolder: [] });
});

test("a topic list that is no Turtle stops the setup before privacy.md", async () => {
  // Read as empty, it would write privacy.md without the topics that
  // always ask (ADR-0025).
  const pod = podRoot();
  const kp = `${pod}knowledge-pods/`;
  const topicsUrl = `${kp}settings/topics.ttl`;
  const put = await owner.fetch(topicsUrl, {
    method: "PUT",
    headers: { "content-type": "text/plain" },
    body: "this is { no turtle",
  });
  expect(put.status).toBe(201);

  const result = await setUpPod(owner.fetch, {
    pod,
    owner: accounts.member.webId,
  });

  expect(result).toMatchObject({
    status: "stopped",
    at: topicsUrl,
    reason: { status: "topic-list-invalid" },
  });
  expect((await get(owner, `${kp}settings/privacy.md`)).status).toBe(404);
});

test.each([["Health"], ["private"], ["../x"]])(
  "a topic list naming %s, which breaks the topic rule, stops the setup",
  async (bad) => {
    // No container can exist for it, so the list could never be
    // complete (specification 1.2, "Names" and Errors).
    const pod = podRoot();
    const kp = `${pod}knowledge-pods/`;
    const topicsUrl = `${kp}settings/topics.ttl`;
    const put = await owner.fetch(topicsUrl, {
      method: "PUT",
      headers: { "content-type": "text/turtle" },
      body: `<#a> <${kpNs}topicIdentifier> "${bad}" .`,
    });
    expect(put.status).toBe(201);

    const result = await setUpPod(owner.fetch, {
      pod,
      owner: accounts.member.webId,
    });

    expect(result).toMatchObject({
      status: "stopped",
      at: topicsUrl,
      reason: { status: "topic-list-invalid" },
    });
  },
);

test("a topic named twice in the list is reported once", async () => {
  const pod = podRoot();
  const kp = `${pod}knowledge-pods/`;
  await ownTopicList(kp, ["work", "work"]);

  const result = await setUpPod(owner.fetch, {
    pod,
    owner: accounts.member.webId,
  });

  expect(result).toMatchObject({ listedWithoutFolder: ["work"] });
});

test("a run that stopped after the topics' containers is completed", async () => {
  const pod = podRoot();
  const kp = `${pod}knowledge-pods/`;
  for (const topic of topics) {
    const folder = await owner.fetch(`${kp}memory/${topic}/`, {
      method: "PUT",
      headers: { "content-type": "text/turtle" },
    });
    expect(folder.status).toBe(201);
  }

  const result = await setUpPod(owner.fetch, {
    pod,
    owner: accounts.member.webId,
  });

  expect(result).toMatchObject({ status: "set-up", listedWithoutFolder: [] });
  expect(result.existed).toEqual(
    expect.arrayContaining(topics.map((topic) => `${kp}memory/${topic}/`)),
  );
  expect(result.created).toContain(`${kp}settings/topics.ttl`);
});

test("with a topic list of the owner, no default topic comes back that the list lacks", async () => {
  // A topic the owner removed loses its container first, then its entry
  // (ADR-0024); a later setup must not bring the container back, so
  // that a topic is listed exactly when its container exists
  // (specification 1.2, invariant 4).
  const pod = podRoot();
  const kp = `${pod}knowledge-pods/`;
  await ownTopicList(kp, ["work", "health"]);

  await setUpPod(owner.fetch, { pod, owner: accounts.member.webId });

  for (const topic of ["food", "finances", "personal"])
    expect((await get(owner, `${kp}memory/${topic}/`)).status, topic).toBe(404);
  expect((await get(owner, `${kp}memory/private/`)).status).toBe(200);
  // privacy.md names only topics of the list (ADR-0024).
  const privacy = (await get(owner, `${kp}settings/privacy.md`)).body;
  expect(privacy).toMatch(
    /^---\nconfidence_threshold: 0\.7\nalways_ask:\n {2}- health\n---\n/,
  );
});

test("privacy.md asks for no topic when the owner's list holds none of the three", async () => {
  const pod = podRoot();
  const kp = `${pod}knowledge-pods/`;
  await ownTopicList(kp, ["work"]);

  await setUpPod(owner.fetch, { pod, owner: accounts.member.webId });

  const privacy = (await get(owner, `${kp}settings/privacy.md`)).body;
  expect(privacy).toMatch(
    /^---\nconfidence_threshold: 0\.7\nalways_ask: \[\]\n---\n/,
  );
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
    listedWithoutFolder: [],
    aclDiffers: [],
  });
});

test("an owner that is not the one signed in gets nothing, and the right one can still set up the Pod", async () => {
  // Amelia's review of PR #160: with another WebID as `owner`, the app
  // folder's ACL would name only that person, who could then read and
  // write it, and no later run could repair it.
  const pod = podRoot();
  const kp = `${pod}knowledge-pods/`;

  const wrong = await setUpPod(owner.fetch, {
    pod,
    owner: accounts.reader.webId,
  });

  expect(wrong).toMatchObject({
    status: "stopped",
    at: kp,
    reason: { status: "owner-mismatch" },
  });
  expect((await get(stranger, kp)).status).toBe(403);
  const put = await stranger.fetch(`${kp}x.txt`, {
    method: "PUT",
    headers: { "content-type": "text/plain" },
    body: "x",
  });
  await put.body?.cancel();
  expect(put.status).toBe(403);

  const right = await setUpPod(owner.fetch, {
    pod,
    owner: accounts.member.webId,
  });
  expect(right.status).toBe("set-up");
});

test("an ACL that existed and grants more than specification 1.2 is reported, and left alone", async () => {
  // Amelia's review of PR #160: until task 5.1 compares ACLs on every
  // run, a Pod must not be reported as set up without saying that an
  // existing ACL differs.
  const pod = podRoot();
  const kp = `${pod}knowledge-pods/`;
  const memoryAcl = `${kp}memory/.acl`;
  const folder = await owner.fetch(`${kp}memory/`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
  });
  expect(folder.status).toBe(201);
  const open = [
    "@prefix acl: <http://www.w3.org/ns/auth/acl#> .",
    "@prefix foaf: <http://xmlns.com/foaf/0.1/> .",
    `<#owner> a acl:Authorization ; acl:agent <${accounts.member.webId}> ;`,
    "  acl:accessTo <./> ; acl:default <./> ;",
    "  acl:mode acl:Read, acl:Write, acl:Control .",
    "<#public> a acl:Authorization ; acl:agentClass foaf:Agent ;",
    "  acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read .",
  ].join("\n");
  const put = await owner.fetch(memoryAcl, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: open,
  });
  expect(put.status).toBe(201);

  const result = await setUpPod(owner.fetch, {
    pod,
    owner: accounts.member.webId,
  });

  expect(result).toMatchObject({ status: "set-up", aclDiffers: [memoryAcl] });
  expect((await get(owner, memoryAcl)).body).toContain("public");
});

test("agents entered in the #agents blocks are no difference", async () => {
  // Creating an agent enters it there (specification 1.3, step 8).
  const pod = podRoot();
  const kp = `${pod}knowledge-pods/`;
  await setUpPod(owner.fetch, { pod, owner: accounts.member.webId });
  for (const folder of ["memory/", "settings/"]) {
    const url = `${kp}${folder}.acl`;
    const { body, etag } = await get(owner, url);
    const agent = `${kp}agents/default#id`;
    const withAgent = body.replace(
      /(<#agents>[^.]*?)acl:accessTo/,
      `$1acl:agent <${agent}> ; acl:accessTo`,
    );
    expect(withAgent).not.toBe(body);
    const put = await owner.fetch(url, {
      method: "PUT",
      headers: {
        "content-type": "text/turtle",
        ...(etag === null ? {} : { "if-match": etag }),
      },
      body: withAgent,
    });
    await put.body?.cancel();
    expect(put.ok, url).toBe(true);
  }

  const again = await setUpPod(owner.fetch, {
    pod,
    owner: accounts.member.webId,
  });

  expect(again).toMatchObject({ status: "set-up", aclDiffers: [] });
});

test("an ACL the server names outside the container is never written", async () => {
  // A server that names the ACL of the parent for the app folder would
  // have the setup write one rule for everything above it.
  const writes: string[] = [];
  const server = await localServer((request, response) => {
    if (request.method === "PUT") {
      writes.push(request.url ?? "");
      response.writeHead(201).end();
      return;
    }
    if (
      request.method === "HEAD" &&
      request.url === "/x/knowledge-pods/" &&
      writes.length > 0
    ) {
      response.writeHead(200, { link: '<../.acl>; rel="acl"' }).end();
      return;
    }
    response.writeHead(404).end();
  });
  try {
    const pod = `${server.url}x/`;
    const result = await setUpPod(fetch, {
      pod,
      owner: `${server.url}x/profile/card#me`,
    });

    expect(result).toMatchObject({
      status: "stopped",
      at: `${pod}knowledge-pods/`,
      reason: { status: "no-acl" },
    });
    expect(writes).toEqual(["/x/knowledge-pods/"]);
  } finally {
    await server.close();
  }
});

test.each([
  ["a Pod root without a trailing slash", { pod: "https://pod.example/x" }],
  ["a Pod root with a query", { pod: "https://pod.example/x/?a=1" }],
  ["a Pod root that is no http address", { pod: "ftp://pod.example/x/" }],
  ["an owner that is no WebID", { owner: "not a webid" }],
  [
    "an endpoint that is no http address",
    { classification: { endpoint: "ftp://classifier.example/" } },
  ],
  [
    "an endpoint with a user in it",
    { classification: { endpoint: "https://secret-key@classifier.example/" } },
  ],
  [
    "an endpoint with a query",
    {
      classification: {
        endpoint: "https://classifier.example/v1?key=secret-key",
      },
    },
  ],
  [
    "an endpoint with a password",
    {
      classification: {
        endpoint: "https://user:secret-key@classifier.example/",
      },
    },
  ],
  [
    "an endpoint with a fragment",
    { classification: { endpoint: "https://classifier.example/#secret-key" } },
  ],
  [
    "an endpoint on http elsewhere than this machine",
    { classification: { endpoint: "http://classifier.example/v1" } },
  ],
  [
    "an endpoint with a bare query",
    { classification: { endpoint: "https://classifier.example/v1?" } },
  ],
  [
    "an endpoint that is no address",
    { classification: { endpoint: "secret-key" } },
  ],
  [
    "a Pod root with a password",
    { pod: "https://user:secret-key@pod.example/x/" },
  ],
  ["a Pod root that is no address", { pod: "secret-key" }],
  [
    "an owner written otherwise than its address",
    { owner: "HTTPS://pod.example/x/secret-key#me" },
  ],
])("refuses %s before anything is sent", async (_, wrong) => {
  let sent = false;
  const spy: typeof fetch = () => {
    sent = true;
    return Promise.reject(new Error("not expected"));
  };
  const error: unknown = await setUpPod(spy, {
    pod: "https://pod.example/x/",
    owner: "https://pod.example/x/profile/card#me",
    ...wrong,
  }).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(TypeError);
  // An endpoint may hold a key; the message never repeats it.
  expect((error as TypeError).message).not.toContain("secret-key");
  expect(sent).toBe(false);
});

test.each([["?"], ["#"]])(
  "a Pod root that ends in a bare %s is refused before anything is sent",
  async (end) => {
    // The URL parser reports an empty query or fragment, but keeps the
    // sign, so the app folder would land in it.
    let sent = false;
    const spy: typeof fetch = () => {
      sent = true;
      return Promise.reject(new Error("not expected"));
    };
    await expect(
      setUpPod(spy, {
        pod: `https://pod.example/julia/${end}`,
        owner: "https://pod.example/julia/profile/card#me",
      }),
    ).rejects.toThrow(TypeError);
    expect(sent).toBe(false);
  },
);
