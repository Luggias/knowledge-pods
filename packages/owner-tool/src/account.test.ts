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
  createClientCredentials,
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

test("a WebID in another account's Pod is refused, and named as the registration token CSS asks for", async () => {
  // Spike 8: CSS asks for a registration token in the document, which the
  // owner tool never writes.
  const account = await signedInAccount();
  const webId = `${base}reader/l-${crypto.randomUUID()}/agents/default#id`;

  expect(await linkWebId(fetch, account, webId)).toEqual({
    status: "registration-token-required",
  });
  await accountLogout(fetch, account);
});

test("the message of a refused link keeps no character that could steer the terminal", async () => {
  const server = await localServer((request, response) => {
    if (request.method === "GET") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ webIdLinks: {} }));
      return;
    }
    response.writeHead(400, { "content-type": "application/json" });
    response.end(
      JSON.stringify({ message: "no\u009b2J\u200e\u2028\u061c\u001b[2J way" }),
    );
  });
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
