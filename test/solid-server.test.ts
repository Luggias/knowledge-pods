import { readFileSync } from "node:fs";
import { TokenOwnershipValidator } from "@solid/community-server";
import { linkWebId } from "@knowledge-pods/owner-tool";
import { expect, inject, test } from "vitest";
import { localServer } from "./local-server.js";
import { signedIn } from "./signed-in.js";

const base = inject("solidServerUrl");

// With the storage location of pod.json (specification 1.3) the server
// root is no storage, so its account interface is asked instead.
test("a fresh Solid server answers", async () => {
  const response = await fetch(`${base}.account/`);
  expect(response.status).toBe(200);
});

test("every test account names the server's issuer and the address of its credentials", async () => {
  const discovery = (await (
    await fetch(`${base}.well-known/openid-configuration`)
  ).json()) as { issuer: string };
  const accounts = inject("solidAccounts");
  for (const [name, account] of Object.entries(accounts)) {
    expect(account.issuer, name).toBe(discovery.issuer);
    expect(account.resource.startsWith(`${base}.account/`), name).toBe(true);
  }
});

test("the test accounts have a Pod with a profile", async () => {
  for (const name of ["owner", "reader", "member"]) {
    const response = await fetch(`${base}${name}/profile/card`);
    expect(response.status, name).toBe(200);
  }
});

test("a Pod is not writable without sign-in", async () => {
  const response = await fetch(`${base}owner/unsigned.txt`, {
    method: "PUT",
    body: "x",
  });
  expect(response.status).toBe(401);
});

test("the client credentials of every test account get a token", async () => {
  const accounts = inject("solidAccounts");
  expect(Object.keys(accounts)).toEqual(["owner", "reader", "member"]);
  for (const [name, account] of Object.entries(accounts)) {
    expect(account.webId, name).toBe(`${base}${name}/profile/card#me`);
    const response = await fetch(`${base}.oidc/token`, {
      method: "POST",
      headers: {
        authorization: `Basic ${btoa(`${encodeURIComponent(account.id)}:${encodeURIComponent(account.secret)}`)}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials&scope=webid",
    });
    expect(response.status, name).toBe(200);
  }
});

// Specification 1.3, "Creating an agent", steps 2 to 6: each person
// that shares or reads has a default agent of its own, so that tests
// grant and read as agents, as the prototype does (task 4.2).
test("the owner and the reader each have a default agent that signs in as itself", async () => {
  const agents = inject("solidAgents");
  expect(Object.keys(agents)).toEqual(["owner", "reader"]);
  for (const [name, agent] of Object.entries(agents)) {
    expect(agent.webId, name).toBe(
      `${base}${name}/knowledge-pods/agents/default#id`,
    );
    const session = await signedIn(agent);
    try {
      expect(session.webId, name).toBe(agent.webId);
    } finally {
      await session.close();
    }
  }
});

test("an agent document is readable without sign-in, its container is not listable", async () => {
  const document = await fetch(`${base}reader/knowledge-pods/agents/default`);
  expect(document.status).toBe(200);
  expect(await document.text()).toContain(`${base}reader/profile/card#me`);
  const listing = await fetch(`${base}reader/knowledge-pods/agents/`);
  expect(listing.status).toBe(401);
  await listing.body?.cancel();
});

// ADR-0085. That the setting works is tested on the test server
// (`account.test.ts` of the owner tool); the other two are only started
// by hand, so this keeps the file from being dropped there.
test("the development server and the stand load the setting that refuses foreign WebIDs", () => {
  const { scripts } = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  ) as { scripts: { solid: string } };
  expect(scripts.solid).toContain(" test/own-webids-only.json ");
  expect(
    readFileSync(new URL("../stand/server.ts", import.meta.url), "utf8"),
  ).toContain('"../test/own-webids-only.json"');
});

// Spike 8: a server without that setting asks for a registration token
// in the document, which the owner tool never writes. It is told by the
// server's own words, so they are taken from the server's code.
test("a server that asks for a registration token is told apart from one that refuses the link", async () => {
  const webId = `${base}owner/knowledge-pods/agents/default#id`;
  const asks = new TokenOwnershipValidator({
    get: () => Promise.resolve(undefined),
    set: () => Promise.resolve(),
  } as unknown as ConstructorParameters<typeof TokenOwnershipValidator>[0]);
  const message = await asks.handle({ webId }).then(
    () => "",
    (error: unknown) => (error as Error).message,
  );
  const server = await localServer((request, response) => {
    const get = request.method === "GET";
    response.writeHead(get ? 200 : 400, { "content-type": "application/json" });
    response.end(JSON.stringify(get ? { webIdLinks: {} } : { message }));
  });
  try {
    const account = {
      issuer: server.url,
      token: "CSS-Account-Token x",
      clientCredentials: `${server.url}cc/`,
      logout: null,
      webIdLinks: `${server.url}webid/`,
    };
    expect(await linkWebId(fetch, account, webId)).toEqual({
      status: "registration-token-required",
    });
  } finally {
    await server.close();
  }
});
