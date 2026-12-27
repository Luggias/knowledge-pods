// The account steps of specification 1.3 and 1.5 on Community Solid
// Server 7.3.0: the issuer from the profile, signing in to the account
// with email and password, and listing, creating and deleting client
// credentials. The test accounts' email and password are those of
// test/seed.json.
import { expect, inject, test } from "vitest";
import { localServer } from "../../../test/local-server.js";
import {
  accountLogin,
  accountLogout,
  agentCredentialsName,
  createClientCredentials,
  deleteAgentCredentials,
  deleteClientCredentials,
  isOfMachine,
  linkWebId,
  listClientCredentials,
  ownerCredentialsName,
  readIssuer,
  type Account,
} from "./account.js";

const base = inject("solidServerUrl");
const { member } = inject("solidAccounts");
const email = "member@example.test";
const password = "local-test-only";

async function signedInAccount(): Promise<Account> {
  const result = await accountLogin(fetch, base, email, password);
  if (result.status !== "ok") throw new Error(`login: ${result.status}`);
  return result.account;
}

test("reads the issuer from the person's profile", async () => {
  expect(await readIssuer(fetch, member.webId)).toEqual({
    status: "ok",
    issuer: base,
  });
});

test("a wrong password is refused, and the answer holds no password", async () => {
  const result = await accountLogin(fetch, base, email, "not-the-password");

  expect(result).toEqual({ status: "wrong-login" });
});

test("creates, lists and deletes client credentials by name", async () => {
  const account = await signedInAccount();
  const machine = crypto.randomUUID();
  const name = ownerCredentialsName(machine);

  const created = await createClientCredentials(
    fetch,
    account,
    name,
    member.webId,
  );
  if (created.status !== "ok") throw new Error(created.status);
  const listed = await listClientCredentials(fetch, account);
  if (listed.status !== "ok") throw new Error(listed.status);

  expect(listed.sets).toContainEqual({
    id: created.credentials.id,
    resource: created.credentials.resource,
  });
  expect(created.credentials.webId).toBe(member.webId);
  expect(created.credentials.issuer).toBe(base);

  expect(
    await deleteClientCredentials(fetch, account, created.credentials.resource),
  ).toEqual({ status: "ok" });
  const after = await listClientCredentials(fetch, account);
  if (after.status !== "ok") throw new Error(after.status);
  expect(after.sets.map((set) => set.id)).not.toContain(created.credentials.id);
  await accountLogout(fetch, account);
});

test("the sets of one machine are told apart from every other set", async () => {
  const account = await signedInAccount();
  const mine = crypto.randomUUID();
  const other = crypto.randomUUID();
  const a = await createClientCredentials(
    fetch,
    account,
    ownerCredentialsName(mine),
    member.webId,
  );
  const b = await createClientCredentials(
    fetch,
    account,
    ownerCredentialsName(other),
    member.webId,
  );
  if (a.status !== "ok" || b.status !== "ok") throw new Error("create");
  const listed = await listClientCredentials(fetch, account);
  if (listed.status !== "ok") throw new Error(listed.status);

  const ofMine = listed.sets.filter((set) => isOfMachine(set.id, mine));

  expect(ofMine.map((set) => set.id)).toEqual([a.credentials.id]);
  for (const created of [a, b])
    await deleteClientCredentials(fetch, account, created.credentials.resource);
  await accountLogout(fetch, account);
});

// Sets for WebIDs in the member's own Pod, made as on several machines.
async function createdFor(account: Account, name: string, webId: string) {
  const linked = await linkWebId(fetch, account, webId);
  if (linked.status !== "linked") throw new Error(linked.status);
  const created = await createClientCredentials(fetch, account, name, webId);
  if (created.status !== "ok") throw new Error(created.status);
  return created.credentials;
}

const agentInPod = () =>
  `${member.webId.replace(/profile\/card#me$/, "")}${crypto.randomUUID()}/knowledge-pods/agents/default#id`;

const idsOf = async (account: Account) => {
  const listed = await listClientCredentials(fetch, account);
  if (listed.status !== "ok") throw new Error(listed.status);
  return listed.sets.map((set) => set.id);
};

test("deletes an agent's sets of every machine, and neither the person's nor another agent's of the same name (#162)", async () => {
  const account = await signedInAccount();
  const agent = agentInPod();
  // The default agent of another Pod of the same account: its sets have
  // the same name, so only the WebID tells them apart.
  const other = agentInPod();
  const [laptop, desktop] = [crypto.randomUUID(), crypto.randomUUID()];
  const here = await createdFor(
    account,
    agentCredentialsName("default", laptop),
    agent,
  );
  const elsewhere = await createdFor(
    account,
    agentCredentialsName("default", desktop),
    agent,
  );
  const otherPod = await createdFor(
    account,
    agentCredentialsName("default", laptop),
    other,
  );
  const person = await createClientCredentials(
    fetch,
    account,
    ownerCredentialsName(laptop),
    member.webId,
  );
  if (person.status !== "ok") throw new Error(person.status);

  const result = await deleteAgentCredentials(fetch, account, agent);

  expect(result.status).toBe("ok");
  expect([...result.deleted].sort()).toEqual([here.id, elsewhere.id].sort());
  const left = await idsOf(account);
  expect(left).not.toContain(here.id);
  expect(left).not.toContain(elsewhere.id);
  expect(left).toContain(otherPod.id);
  expect(left).toContain(person.credentials.id);
  // A second run finds nothing left.
  expect(await deleteAgentCredentials(fetch, account, agent)).toEqual({
    status: "ok",
    deleted: [],
  });
  for (const set of [otherPod, person.credentials])
    await deleteClientCredentials(fetch, account, set.resource);
  await accountLogout(fetch, account);
});

test("a set that cannot be deleted is reported, and the others are deleted all the same (#162)", async () => {
  const account = await signedInAccount();
  const agent = agentInPod();
  const name = () => agentCredentialsName("default", crypto.randomUUID());
  const stuck = await createdFor(account, name(), agent);
  const gone = await createdFor(account, name(), agent);
  const failing: typeof fetch = (input, init) =>
    init?.method === "DELETE" && input === stuck.resource
      ? Promise.resolve(new Response(null, { status: 500 }))
      : fetch(input, init);

  expect(await deleteAgentCredentials(failing, account, agent)).toEqual({
    status: "failed",
    httpStatus: 500,
    deleted: [gone.id],
  });

  expect(await deleteAgentCredentials(fetch, account, agent)).toEqual({
    status: "ok",
    deleted: [stuck.id],
  });
  await accountLogout(fetch, account);
});

test("a set that cannot be read, or names no WebID, is reported, and one gone meanwhile is not (#162)", async () => {
  const account = await signedInAccount();
  const agent = agentInPod();
  const made = await createdFor(
    account,
    agentCredentialsName("default", crypto.randomUUID()),
    agent,
  );
  const answering =
    (response: () => Response): typeof fetch =>
    (input, init) =>
      input === made.resource
        ? Promise.resolve(response())
        : fetch(input, init);
  const run = (response: () => Response) =>
    deleteAgentCredentials(answering(response), account, agent);

  expect(await run(() => new Response(null, { status: 500 }))).toEqual({
    status: "failed",
    httpStatus: 500,
    deleted: [],
  });
  expect(await run(() => Response.json({ id: made.id }))).toEqual({
    status: "failed",
    httpStatus: 200,
    deleted: [],
  });
  // Listed, but always 404: nothing shows that it is gone.
  expect(await run(() => new Response(null, { status: 404 }))).toEqual({
    status: "failed",
    httpStatus: 404,
    deleted: [],
  });
  // Deleted by someone else between the list and the look at it.
  const meanwhile: typeof fetch = async (input, init) => {
    if (input === made.resource)
      await deleteClientCredentials(fetch, account, made.resource);
    return fetch(input, init);
  };
  expect(await deleteAgentCredentials(meanwhile, account, agent)).toEqual({
    status: "ok",
    deleted: [],
  });
  await accountLogout(fetch, account);
});

test("an account interface that names an address on another server is refused", async () => {
  // The password and the account token must never leave the issuer.
  const sent: string[] = [];
  const server = await localServer((request, response) => {
    sent.push(`${request.method} ${request.url}`);
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        controls: {
          password: { login: "https://elsewhere.example/login/" },
        },
      }),
    );
  });
  try {
    const result = await accountLogin(fetch, server.url, email, password);

    expect(result).toEqual({ status: "foreign-address" });
    expect(sent).toEqual(["GET /.account/"]);
  } finally {
    await server.close();
  }
});

test("an issuer that is no https address is refused before anything is sent", async () => {
  let sent = false;
  const spy: typeof fetch = () => {
    sent = true;
    return Promise.reject(new Error("not expected"));
  };

  await expect(
    accountLogin(spy, "http://pod.example/", email, password),
  ).rejects.toThrow(TypeError);
  expect(sent).toBe(false);
});

test.each([
  [
    "a host that only starts like the account's",
    "https://idp.example.evil.net/x",
  ],
  ["a user part that hides another host", "https://idp.example@evil.net/x"],
  [
    "a sibling path",
    "https://idp.example/account/a/client-credentials-other/x",
  ],
])("deleting refuses %s, before anything is sent", async (_, resource) => {
  let sent = false;
  const spy: typeof fetch = () => {
    sent = true;
    return Promise.reject(new Error("not expected"));
  };
  const account: Account = {
    issuer: "https://idp.example/",
    token: "CSS-Account-Token x",
    clientCredentials: "https://idp.example/account/a/client-credentials",
    logout: null,
    webIdLinks: null,
  };

  expect(await deleteClientCredentials(spy, account, resource)).toEqual({
    status: "foreign-address",
  });
  expect(sent).toBe(false);
});

test.each([
  [
    "a literal instead of an address",
    '<#me> <http://www.w3.org/ns/solid/terms#oidcIssuer> "https://idp.example/\u001b[2J" .',
    { status: "no-issuer" },
  ],
  [
    "an issuer named for another subject only",
    "<#friend> <http://www.w3.org/ns/solid/terms#oidcIssuer> <https://other.example/> .",
    { status: "no-issuer" },
  ],
  [
    "one issuer named under two spellings of the WebID",
    "<#me> <http://www.w3.org/ns/solid/terms#oidcIssuer> <https://idp.example/> .\n<HTTP://127.0.0.1:PORT/profile#me> <http://www.w3.org/ns/solid/terms#oidcIssuer> <https://IDP.example/> .",
    { status: "ok", issuer: "https://idp.example/" },
  ],
  [
    "the WebID as its subject, written otherwise than the URL parser writes it",
    "<HTTP://127.0.0.1:PORT/profile#me> <http://www.w3.org/ns/solid/terms#oidcIssuer> <https://idp.example/> .",
    { status: "ok", issuer: "https://idp.example/" },
  ],
  [
    "an address written otherwise than the URL parser writes it",
    "<#me> <http://www.w3.org/ns/solid/terms#oidcIssuer> <HTTPS://IDP.example> .",
    { status: "ok", issuer: "https://idp.example/" },
  ],
])("the issuer of a profile with %s", async (_, turtle, expected) => {
  const server = await localServer((__, response) => {
    response.writeHead(200, { "content-type": "text/turtle" });
    response.end(turtle.replace("PORT", new URL(server.url).port));
  });
  try {
    expect(await readIssuer(fetch, `${server.url}profile#me`)).toEqual(
      expected,
    );
  } finally {
    await server.close();
  }
});

test("links a WebID in the account's own Pod, and a second link of it is done already", async () => {
  // Specification 1.3, step 5, and its Errors: a WebID already linked is
  // treated as done.
  const account = await signedInAccount();
  const webId = `${base}member/l-${crypto.randomUUID()}/knowledge-pods/agents/default#id`;

  expect(await linkWebId(fetch, account, webId)).toEqual({ status: "linked" });
  expect(await linkWebId(fetch, account, webId)).toEqual({ status: "linked" });
  await accountLogout(fetch, account);
});

test("the project's Solid servers refuse a person's and an agent's WebID to every other account, and offer no registration token", async () => {
  // ADR-0085: with a token, whoever holds the person's sign-in could
  // write it into the document and keep credentials for the WebID in an
  // account of their own, which the person neither sees nor ends.
  const account = await signedInAccount();
  const { reader } = inject("solidAccounts");
  const { reader: agent } = inject("solidAgents");

  for (const webId of [reader.webId, agent.webId]) {
    expect(await linkWebId(fetch, account, webId)).toEqual({
      status: "link-refused",
      message: "The provided WebID is not accepted by this server.",
    });
    expect(
      (await createClientCredentials(fetch, account, "other", webId)).status,
    ).not.toBe("ok");
  }
  await accountLogout(fetch, account);
});

// An account interface that refuses every link with this message.
const refusingLinks = (message: string) =>
  localServer((request, response) => {
    if (request.method === "GET") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ webIdLinks: {} }));
      return;
    }
    response.writeHead(400, { "content-type": "application/json" });
    response.end(JSON.stringify({ message }));
  });

test("a server that asks for a registration token is told apart from one that refuses the link", async () => {
  // Spike 8: CSS asks for a token in the document, which the owner tool
  // never writes. The wording is that of CSS 7.3.0, shortened.
  const server = await refusingLinks(
    'Verification token not found. Please add the RDF triple <x> <http://www.w3.org/ns/solid/terms#oidcIssuerRegistrationToken> "t".',
  );
  try {
    const account: Account = {
      issuer: server.url,
      token: "CSS-Account-Token x",
      clientCredentials: `${server.url}cc/`,
      logout: null,
      webIdLinks: `${server.url}webid/`,
    };
    expect(
      await linkWebId(fetch, account, `${server.url}x/agents/default#id`),
    ).toEqual({ status: "registration-token-required" });
  } finally {
    await server.close();
  }
});

test("the message of a refused link keeps no character that could steer the terminal", async () => {
  const server = await refusingLinks(
    "no\u009b2J\u200e\u2028\u061c\u001b[2J way",
  );
  try {
    const account: Account = {
      issuer: server.url,
      token: "CSS-Account-Token x",
      clientCredentials: `${server.url}cc/`,
      logout: null,
      webIdLinks: `${server.url}webid/`,
    };
    expect(
      await linkWebId(fetch, account, `${server.url}x/agents/default#id`),
    ).toEqual({ status: "link-refused", message: "no2J[2J way" });
  } finally {
    await server.close();
  }
});

// #181: an account interface that accepts the login and then fails.
// What the scripted server answers to the index signed in, and every
// request it received, with the authorization it carried.
async function scriptedAccount(
  signedIn: (origin: string) => {
    status: number;
    body?: unknown;
  },
) {
  const sent: string[] = [];
  const server = await localServer((request, response) => {
    const origin = `http://${request.headers.host}`;
    const auth = request.headers.authorization ?? "";
    sent.push(`${request.method} ${request.url} ${auth}`.trim());
    const reply = (status: number, body?: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(body === undefined ? "" : JSON.stringify(body));
    };
    if (request.method === "GET" && request.url === "/.account/" && !auth)
      return reply(200, {
        controls: { password: { login: `${origin}/.account/login/` } },
      });
    if (request.method === "POST" && request.url === "/.account/login/")
      return reply(200, { authorization: "token-1" });
    if (request.method === "GET" && request.url === "/.account/") {
      const { status, body } = signedIn(origin);
      return reply(status, body);
    }
    if (request.method === "POST" && request.url === "/.account/a/logout/")
      return reply(200, {});
    reply(404);
  });
  return { server, sent };
}

test("a login whose client credentials control is foreign logs the token out again", async () => {
  const { server, sent } = await scriptedAccount((origin) => ({
    status: 200,
    body: {
      controls: {
        account: {
          clientCredentials: "https://elsewhere.example/credentials/",
          logout: `${origin}/.account/a/logout/`,
        },
      },
    },
  }));
  try {
    expect(await accountLogin(fetch, server.url, email, password)).toEqual({
      status: "foreign-address",
    });
    expect(sent).toContain(
      "POST /.account/a/logout/ CSS-Account-Token token-1",
    );
  } finally {
    await server.close();
  }
});

test("a foreign logout control is never sent the token", async () => {
  const { server, sent } = await scriptedAccount(() => ({
    status: 200,
    body: {
      controls: {
        account: {
          clientCredentials: "https://elsewhere.example/credentials/",
          logout: "https://elsewhere.example/logout/",
        },
      },
    },
  }));
  // Every address the fetch was asked for, also one that would fail.
  const asked: string[] = [];
  const recording: typeof fetch = (input, init) => {
    asked.push(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url,
    );
    return fetch(input, init);
  };
  try {
    expect(await accountLogin(recording, server.url, email, password)).toEqual({
      status: "foreign-address",
    });
    const issuer = new URL(server.url).origin;
    expect(asked.every((url) => new URL(url).origin === issuer)).toBe(true);
    expect(sent).toEqual([
      "GET /.account/",
      "POST /.account/login/",
      "GET /.account/ CSS-Account-Token token-1",
    ]);
  } finally {
    await server.close();
  }
});

test("a login whose signed-in index fails reports it; no logout address is known (Limit)", async () => {
  const { server, sent } = await scriptedAccount(() => ({ status: 500 }));
  try {
    expect(await accountLogin(fetch, server.url, email, password)).toEqual({
      status: "failed",
      httpStatus: 500,
    });
    expect(sent.filter((line) => line.includes("logout"))).toEqual([]);
  } finally {
    await server.close();
  }
});
