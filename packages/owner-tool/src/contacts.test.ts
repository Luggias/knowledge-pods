// The address book (task 4.1, part 2; ADR-0007; specification 1.2, "The
// address book"; specification 1.3, "Checking that an agent belongs to
// a person"): a contact's public profile and agent document read without
// sign-in, the agent checked both ways, and the contact written into
// `<kp>owner/contacts.ttl` on the version read and read back. The
// contact's profile lies on a server of its own (a local test server),
// as another person's profile would; the address book in the owner's Pod.
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { localServer } from "../../../test/local-server.js";
import { signedIn } from "../../../test/signed-in.js";
import { accountLogin, accountLogout } from "./account.js";
import { enterAgent } from "./agent.js";
import {
  addContact,
  contactOf,
  proposeHandle,
  readAddressBook,
  readContactProfile,
} from "./contacts.js";
import { setUpPod } from "./pod-setup.js";

const base = inject("solidServerUrl");
const accounts = inject("solidAccounts");
const agents = inject("solidAgents");
type Session = Awaited<ReturnType<typeof signedIn>>;
let owner: Session;
let ownerAgent: Session;

// The documents the contact's server answers with, by path.
const documents = new Map<
  string,
  { status: number; body: string; type?: string }
>();
let contactServer: Awaited<ReturnType<typeof localServer>>;
// Answers held open by a document with status 0, ended after the tests.
const held: { destroy: () => void }[] = [];

beforeAll(async () => {
  owner = await signedIn(accounts.owner);
  ownerAgent = await signedIn(agents.owner);
  contactServer = await localServer((request, response) => {
    const found = documents.get(request.url ?? "");
    if (found?.status === 0) {
      held.push(response);
      return;
    }
    if (found === undefined) {
      response.writeHead(404);
      response.end();
      return;
    }
    response.writeHead(found.status, {
      "content-type": found.type ?? "text/turtle",
    });
    response.end(found.body);
  });
});

afterAll(async () => {
  await owner.close();
  await ownerAgent.close();
  for (const response of held) response.destroy();
  await contactServer.close();
});

// A Pod of its own per test, at the root as on a real server, created
// for the owner's WebID through the account interface with the seed's
// local test login (test/seed.json).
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
      name: `c${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`,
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
  expect(
    (await setUpPod(owner.fetch, { pod, owner: accounts.owner.webId })).status,
  ).toBe("set-up");
  const kp = `${pod}knowledge-pods/`;
  expect((await enterAgent(owner.fetch, kp, agents.owner.webId)).status).toBe(
    "entered",
  );
  return kp;
}

// A person on the contact's server with a profile and an agent document;
// `with` changes what either of them says.
function person(
  name: string,
  with_: {
    profile?: (lines: string[]) => string[];
    agentActsFor?: string | null;
    agentStatus?: number;
  } = {},
) {
  const id = crypto.randomUUID().slice(0, 8);
  const profilePath = `/${id}/profile/card`;
  const agentPath = `/${id}/knowledge-pods/agents/default`;
  const webId = `${contactServer.url.slice(0, -1)}${profilePath}#me`;
  const agent = `${contactServer.url.slice(0, -1)}${agentPath}#id`;
  const lines = [
    "@prefix foaf: <http://xmlns.com/foaf/0.1/> .",
    "@prefix kp: <https://knowledge-pods.example/vocab#> .",
    `<#me> a foaf:Person ; foaf:name ${JSON.stringify(name)} ; kp:defaultAgent <${agent}> .`,
  ];
  documents.set(profilePath, {
    status: 200,
    body: (with_.profile ?? ((l) => l))(lines).join("\n"),
  });
  const actsFor = with_.agentActsFor === undefined ? webId : with_.agentActsFor;
  documents.set(agentPath, {
    status: with_.agentStatus ?? 200,
    body: [
      "@prefix prov: <http://www.w3.org/ns/prov#> .",
      actsFor === null
        ? "<#id> a prov:SoftwareAgent ."
        : actsFor === "LITERAL"
          ? `<#id> a prov:SoftwareAgent ; prov:actedOnBehalfOf "${webId}" .`
          : `<#id> a prov:SoftwareAgent ; prov:actedOnBehalfOf <${actsFor}> .`,
    ].join("\n"),
  });
  return { webId, agent, name };
}

// ------------------------------------------------------------- profiles

test("a contact's profile gives the name and the default agent, checked both ways", async () => {
  const amelia = person("Amelia Example");
  expect(await readContactProfile(fetch, amelia.webId)).toEqual({
    status: "ok",
    person: amelia.webId,
    name: "Amelia Example",
    organization: null,
    role: null,
    defaultAgent: amelia.agent,
    storage: null,
  });
});

test("a profile gives the organisation and the role it states, cleaned as the name", async () => {
  const amelia = person("Amelia Example", {
    profile: (lines) => [
      "@prefix vcard: <http://www.w3.org/2006/vcard/ns#> .",
      ...lines,
      `<#me> vcard:organization-name "Merrin\tTechnologies " ; vcard:role "Founder" .`,
    ],
  });
  expect(await readContactProfile(fetch, amelia.webId)).toMatchObject({
    status: "ok",
    organization: "Merrin Technologies",
    role: "Founder",
  });
});

test("a contact's profile proposes its one Pod root, and none it cannot accept", async () => {
  const storage = (address: string) => (lines: string[]) => [
    ...lines,
    `<#me> <http://www.w3.org/ns/pim/space#storage> <${address}> .`,
  ];
  const root = contactServer.url;
  const proposed = async (...addresses: string[]) => {
    const amelia = person("Amelia Example", {
      profile: (lines) =>
        addresses.reduce((all, address) => storage(address)(all), lines),
    });
    const profile = await readContactProfile(fetch, amelia.webId);
    return profile.status === "ok" ? profile.storage : "not ok";
  };
  expect(await proposed(`${root}amelia/`)).toBe(`${root}amelia/`);
  // Two, none ending with a slash, or a character a shell would read.
  expect(await proposed(`${root}a/`, `${root}b/`)).toBeNull();
  expect(await proposed(`${root}amelia`)).toBeNull();
  expect(await proposed(`${root}a$b/`)).toBeNull();
});

test.each([
  [
    "an agent document that names someone else",
    { agentActsFor: "https://elsewhere.example/profile/card#me" },
    true,
  ],
  ["an agent document that names nobody", { agentActsFor: null }, true],
  ["an agent document that is gone", { agentStatus: 404 }, true],
  [
    "an agent document that names the person as a literal",
    { agentActsFor: "LITERAL" },
    true,
  ],
  // A server that does not answer may be down for a moment.
  ["an agent document that cannot be read", { agentStatus: 503 }, false],
])("%s fails the check of the default agent", async (_, with_, answered) => {
  const amelia = person("Amelia Example", with_);
  expect(await readContactProfile(fetch, amelia.webId)).toEqual({
    status: "agent-not-theirs",
    agent: amelia.agent,
    answered,
  });
});

test("a profile that names no default agent says so", async () => {
  const amelia = person("Amelia Example", {
    profile: (lines) => [
      lines[0] ?? "",
      lines[1] ?? "",
      `<#me> a <http://xmlns.com/foaf/0.1/Person> ; <http://xmlns.com/foaf/0.1/name> "Amelia Example" .`,
    ],
  });
  expect(await readContactProfile(fetch, amelia.webId)).toEqual({
    status: "no-default-agent",
  });
});

test("a profile that names two default agents is not guessed from", async () => {
  const amelia = person("Amelia Example", {
    profile: (lines) => [
      ...lines,
      `<#me> <https://knowledge-pods.example/vocab#defaultAgent> <https://elsewhere.example/agents/default#id> .`,
    ],
  });
  expect(await readContactProfile(fetch, amelia.webId)).toEqual({
    status: "default-agent-unclear",
  });
});

test("a profile without a name is read with no name", async () => {
  const amelia = person("Amelia Example", {
    profile: (lines) => [
      lines[0] ?? "",
      lines[1] ?? "",
      (lines[2] ?? "").replace(` foaf:name "Amelia Example" ;`, ""),
    ],
  });
  expect(await readContactProfile(fetch, amelia.webId)).toMatchObject({
    status: "ok",
    name: null,
  });
});

test.each([
  ["that is not there", 404, "text/turtle", ""],
  ["that is no Turtle", 200, "text/html", "<html></html>"],
  ["that redirects elsewhere", 302, "text/turtle", ""],
])("a profile %s cannot be read", async (_, status, type, body) => {
  const amelia = person("Amelia Example");
  const path = new URL(amelia.webId).pathname;
  documents.set(path, { status, type, body });
  expect(await readContactProfile(fetch, amelia.webId)).toEqual({
    status: "contact-profile-unreadable",
  });
});

test("a WebID that is no http or https address is refused before anything is read", async () => {
  await expect(
    readContactProfile(fetch, "mailto:amelia@example.test"),
  ).rejects.toThrow(TypeError);
});

// -------------------------------------------------------------- handles

test.each([
  ["Amelia Example", [], "amelia"],
  ["Émile Zola", [], "emile"],
  ["Amelia Example", ["amelia"], "amelia-2"],
  ["Amelia Example", ["amelia", "amelia-2"], "amelia-3"],
  ["42 Answers", [], null],
  ["", [], null],
  [null, [], null],
  ["private", [], null],
  // A word that names the reader or a role would make recall say "You
  // wrote:" (ADR-0073): no proposal, the owner types the handle.
  ["You Smith", [], null],
  ["Ich Bin", [], null],
  ["User", [], null],
  ["Assistant Bot", [], null],
  ["System", [], null],
  ["Sie Müller", [], null],
  ["Wir Alle", [], null],
  ["We Two", [], null],
  ["Benutzer X", [], null],
  ["Anwender", [], null],
  ["Human Being", [], null],
  ["Owner", [], null],
  ["Agent Smith", [], null],
])(
  "the handle proposed for %s, with %j taken, is %s",
  (name, taken, expected) => {
    expect(proposeHandle(name, taken)).toBe(expected);
  },
);

// ---------------------------------------------------------- address book

test("the first contact creates the address book, readable by the owner only", async () => {
  const kp = await appFolder();
  const amelia = person("Amelia Example");
  expect(await readAddressBook(owner.fetch, kp)).toEqual({ status: "none" });

  expect(
    await addContact(owner.fetch, {
      kp,
      contact: {
        handle: "amelia",
        name: "Amelia Example",
        person: amelia.webId,
        defaultAgent: amelia.agent,
      },
    }),
  ).toEqual({ status: "added" });

  const book = await readAddressBook(owner.fetch, kp);
  expect(book.status === "ok" && book.contacts).toEqual([
    {
      handle: "amelia",
      name: "Amelia Example",
      person: amelia.webId,
      defaultAgent: amelia.agent,
    },
  ]);
  // Not even the owner's own agent reads it (specification 1.2).
  const asAgent = await ownerAgent.fetch(`${kp}owner/contacts.ttl`);
  await asAgent.body?.cancel();
  expect(asAgent.status).toBe(403);
});

test("a second contact joins the address book on the version read", async () => {
  const kp = await appFolder();
  const amelia = person("Amelia Example");
  const bob = person("Bob Example");
  await addContact(owner.fetch, {
    kp,
    contact: {
      handle: "amelia",
      name: amelia.name,
      person: amelia.webId,
      defaultAgent: amelia.agent,
    },
  });
  expect(
    await addContact(owner.fetch, {
      kp,
      contact: {
        handle: "bob",
        name: bob.name,
        person: bob.webId,
        defaultAgent: bob.agent,
      },
    }),
  ).toEqual({ status: "added" });
  const book = await readAddressBook(owner.fetch, kp);
  expect(book.status === "ok" && book.contacts.map((c) => c.handle)).toEqual([
    "amelia",
    "bob",
  ]);
});

test("a contact entered again with the same default agent changes nothing", async () => {
  const kp = await appFolder();
  const amelia = person("Amelia Example");
  const contact = {
    handle: "amelia",
    name: amelia.name,
    person: amelia.webId,
    defaultAgent: amelia.agent,
  };
  await addContact(owner.fetch, { kp, contact });
  const before = await readAddressBook(owner.fetch, kp);
  expect(
    await addContact(owner.fetch, {
      kp,
      contact: { ...contact, handle: "other" },
    }),
  ).toEqual({ status: "exists", handle: "amelia" });
  const after = await readAddressBook(owner.fetch, kp);
  expect(after.status === "ok" && before.status === "ok" && after.etag).toBe(
    before.status === "ok" && before.etag,
  );
});

test("a contact whose default agent changed is reported, and nothing is written", async () => {
  const kp = await appFolder();
  const amelia = person("Amelia Example");
  await addContact(owner.fetch, {
    kp,
    contact: {
      handle: "amelia",
      name: amelia.name,
      person: amelia.webId,
      defaultAgent: amelia.agent,
    },
  });
  const newAgent = "https://elsewhere.example/agents/default#id";
  expect(
    await addContact(owner.fetch, {
      kp,
      contact: {
        handle: "amelia",
        name: amelia.name,
        person: amelia.webId,
        defaultAgent: newAgent,
      },
    }),
  ).toEqual({
    status: "default-agent-changed",
    handle: "amelia",
    confirmed: amelia.agent,
  });
  const book = await readAddressBook(owner.fetch, kp);
  expect(book.status === "ok" && book.contacts[0]?.defaultAgent).toBe(
    amelia.agent,
  );
});

test("a handle another contact has is refused", async () => {
  const kp = await appFolder();
  const amelia = person("Amelia Example");
  const other = person("Amelia Other");
  await addContact(owner.fetch, {
    kp,
    contact: {
      handle: "amelia",
      name: amelia.name,
      person: amelia.webId,
      defaultAgent: amelia.agent,
    },
  });
  expect(
    await addContact(owner.fetch, {
      kp,
      contact: {
        handle: "amelia",
        name: other.name,
        person: other.webId,
        defaultAgent: other.agent,
      },
    }),
  ).toEqual({ status: "handle-taken", handle: "amelia" });
});

test.each([["Amelia"], ["private"], ["1amelia"], ["a".repeat(41)]])(
  "the handle %s is refused before anything is written",
  async (handle) => {
    const kp = await appFolder();
    const amelia = person("Amelia Example");
    await expect(
      addContact(owner.fetch, {
        kp,
        contact: {
          handle,
          name: amelia.name,
          person: amelia.webId,
          defaultAgent: amelia.agent,
        },
      }),
    ).rejects.toThrow(TypeError);
    expect(await readAddressBook(owner.fetch, kp)).toEqual({ status: "none" });
  },
);

test("a name with quotes and a line break is written and read back as it is", async () => {
  const kp = await appFolder();
  const amelia = person('Amelia "Mia"\nExample');
  await addContact(owner.fetch, {
    kp,
    contact: {
      handle: "amelia",
      name: amelia.name,
      person: amelia.webId,
      defaultAgent: amelia.agent,
    },
  });
  const book = await readAddressBook(owner.fetch, kp);
  expect(book.status === "ok" && book.contacts[0]?.name).toBe(
    'Amelia "Mia"\nExample',
  );
});

test("an address book not in the form of specification 1.2 is invalid, and no contact is added", async () => {
  const kp = await appFolder();
  const put = await owner.fetch(`${kp}owner/contacts.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: `@prefix vcard: <http://www.w3.org/2006/vcard/ns#> . <#x> a vcard:Group .`,
  });
  await put.body?.cancel();
  expect(put.ok).toBe(true);
  expect(await readAddressBook(owner.fetch, kp)).toEqual({ status: "invalid" });
  const amelia = person("Amelia Example");
  expect(
    await addContact(owner.fetch, {
      kp,
      contact: {
        handle: "amelia",
        name: amelia.name,
        person: amelia.webId,
        defaultAgent: amelia.agent,
      },
    }),
  ).toEqual({ status: "stopped", reason: "address-book-invalid" });
});

test("a write on an address book that changed meanwhile is tried again on the new version", async () => {
  const kp = await appFolder();
  const amelia = person("Amelia Example");
  const bob = person("Bob Example");
  await addContact(owner.fetch, {
    kp,
    contact: {
      handle: "amelia",
      name: amelia.name,
      person: amelia.webId,
      defaultAgent: amelia.agent,
    },
  });
  // Another device adds Bob between this run's read and its write.
  let raced = false;
  const racing: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!raced && init?.method === "PUT" && url.endsWith("contacts.ttl")) {
      raced = true;
      await addContact(owner.fetch, {
        kp,
        contact: {
          handle: "bob",
          name: bob.name,
          person: bob.webId,
          defaultAgent: bob.agent,
        },
      });
    }
    return owner.fetch(input, init);
  };
  const carol = person("Carol Example");
  expect(
    await addContact(racing, {
      kp,
      contact: {
        handle: "carol",
        name: carol.name,
        person: carol.webId,
        defaultAgent: carol.agent,
      },
    }),
  ).toEqual({ status: "added" });
  const book = await readAddressBook(owner.fetch, kp);
  expect(book.status === "ok" && book.contacts.map((c) => c.handle)).toEqual([
    "amelia",
    "bob",
    "carol",
  ]);
});

test("contactOf finds a contact by handle, and says when there is none", async () => {
  const kp = await appFolder();
  const amelia = person("Amelia Example");
  const contact = {
    handle: "amelia",
    name: amelia.name,
    person: amelia.webId,
    defaultAgent: amelia.agent,
  };
  expect(await contactOf(owner.fetch, kp, "amelia")).toEqual({
    status: "not-found",
  });
  await addContact(owner.fetch, { kp, contact });
  expect(await contactOf(owner.fetch, kp, "amelia")).toEqual({
    status: "ok",
    contact,
  });
  expect(await contactOf(owner.fetch, kp, "bob")).toEqual({
    status: "not-found",
  });
});

// ---- from the first review of this branch

test.each([
  [
    "holds characters a shell would read",
    "https://evil.example/a;reboot;$(id)#id",
  ],
  [
    "is plain http on another machine",
    "http://elsewhere.example/agents/default#id",
  ],
])("a default agent whose address %s is not accepted", async (_, agent) => {
  const amelia = person("Amelia Example", {
    profile: (lines) => [
      lines[0] ?? "",
      lines[1] ?? "",
      `<#me> <http://xmlns.com/foaf/0.1/name> "Amelia" ; kp:defaultAgent <${agent}> .`,
    ],
  });
  expect(await readContactProfile(fetch, amelia.webId)).toEqual({
    status: "default-agent-unclear",
  });
});

test("a name with control characters is read without them, on one line, and not too long", async () => {
  const amelia = person(`Amelia\n\u001b[8mExample${"x".repeat(300)}`);
  const read = await readContactProfile(fetch, amelia.webId);
  const name = read.status === "ok" ? read.name : "";
  expect(name).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
  expect(name?.startsWith("Amelia [8mExample")).toBe(true);
  expect(name?.length).toBeLessThanOrEqual(200);
});

test("a profile that never answers is unreadable after a while, not a wait without end", async () => {
  const amelia = person("Amelia Example");
  documents.set(new URL(amelia.webId).pathname, { status: 0, body: "" });
  const started = Date.now();
  expect(await readContactProfile(fetch, amelia.webId)).toEqual({
    status: "contact-profile-unreadable",
  });
  expect(Date.now() - started).toBeLessThan(15_000);
});

test("a profile larger than a profile is unreadable", async () => {
  const amelia = person("Amelia Example");
  const path = new URL(amelia.webId).pathname;
  const profile = documents.get(path);
  documents.set(path, {
    status: 200,
    body: `${profile?.body ?? ""}\n# ${"x".repeat(200 * 1024)}`,
  });
  expect(await readContactProfile(fetch, amelia.webId)).toEqual({
    status: "contact-profile-unreadable",
  });
});

test("an address book whose handle is a tagged literal is invalid", async () => {
  const kp = await appFolder();
  const put = await owner.fetch(`${kp}owner/contacts.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: [
      "@prefix vcard: <http://www.w3.org/2006/vcard/ns#> .",
      `<#amelia> a vcard:Individual ; vcard:nickname "amelia"@en ; vcard:url <https://pod.example/amelia/profile/card#me> .`,
    ].join("\n"),
  });
  await put.body?.cancel();
  expect(put.ok).toBe(true);
  expect(await readAddressBook(owner.fetch, kp)).toEqual({ status: "invalid" });
});

test("a Pod that is not set up gets no address book, whatever its root's ACL grants", async () => {
  const pod = await newPod();
  const kp = `${pod}knowledge-pods/`;
  const amelia = person("Amelia Example");
  expect(
    await addContact(owner.fetch, {
      kp,
      contact: {
        handle: "amelia",
        name: amelia.name,
        person: amelia.webId,
        defaultAgent: amelia.agent,
      },
    }),
  ).toEqual({ status: "stopped", reason: "pod-not-set-up" });
  const there = await owner.fetch(kp);
  await there.body?.cancel();
  expect(there.status).toBe(404);
});

test("a proposed handle is valid however many contacts share the name", () => {
  const base = "a".repeat(37);
  const taken = [
    base,
    ...Array.from({ length: 120 }, (_, i) => `${base}-${(i + 2).toString()}`),
  ];
  // Numbered on, the name cut so that the number fits in 40.
  expect(proposeHandle(base, taken)).toBe(`${"a".repeat(36)}-100`);
});

// ---- from the second review of this branch

test("a name cut at its length keeps whole characters, and is written and read back", async () => {
  const kp = await appFolder();
  const amelia = person(`${"x".repeat(199)}\u{1F600}y`);
  const read = await readContactProfile(fetch, amelia.webId);
  if (read.status !== "ok" || read.name === null) throw new Error("profile");
  expect(read.name).toBe(`${"x".repeat(199)}\u{1F600}`);
  expect(
    await addContact(owner.fetch, {
      kp,
      contact: {
        handle: "amelia",
        name: read.name,
        person: amelia.webId,
        defaultAgent: amelia.agent,
      },
    }),
  ).toEqual({ status: "added" });
});

test("a default agent stated twice is one default agent", async () => {
  const amelia = person("Amelia Example", {
    profile: (lines) => [...lines, lines[2] ?? ""],
  });
  expect(await readContactProfile(fetch, amelia.webId)).toMatchObject({
    status: "ok",
  });
});

test("a name is read without invisible characters", async () => {
  const amelia = person("Ame​lia﻿ Example");
  expect(await readContactProfile(fetch, amelia.webId)).toMatchObject({
    name: "Amelia Example",
  });
});

test("a profile on another machine may not name an agent on this one", async () => {
  // The profile is read as if it lay on https://contact.example/.
  const local = contactServer.url;
  const remote: typeof fetch = (input, init) =>
    fetch(
      String(input instanceof Request ? input.url : input).replace(
        "https://contact.example/",
        local,
      ),
      init,
    );
  const amelia = person("Amelia Example");
  const path = new URL(amelia.webId).pathname;
  expect(
    await readContactProfile(remote, `https://contact.example${path}#me`),
  ).toEqual({ status: "default-agent-unclear" });
});

test("an app folder without its owner folder, as after a kp init that stopped, gets no address book", async () => {
  const pod = await newPod();
  const kp = `${pod}knowledge-pods/`;
  const made = await owner.fetch(kp, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
  });
  await made.body?.cancel();
  expect(made.ok).toBe(true);
  const amelia = person("Amelia Example");
  expect(
    await addContact(owner.fetch, {
      kp,
      contact: {
        handle: "amelia",
        name: amelia.name,
        person: amelia.webId,
        defaultAgent: amelia.agent,
      },
    }),
  ).toEqual({ status: "stopped", reason: "pod-not-set-up" });
});
