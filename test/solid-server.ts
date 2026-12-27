// Starts one Community Solid Server per test run, in memory, with the
// test accounts of seed.json, creates client credentials for each of
// them, a default agent for the owner and the reader, and stops the
// server at the end (ADR-0021). The configuration is memory-pod.json:
// default.json with the storage location of pod.json, so that CSS
// treats each Pod as its account's own and agents can be linked
// without a registration token (specification 1.3), and without
// logging, which slowed every request; own-webids-only.json next to it
// refuses every WebID outside the account's own Pods (ADR-0085).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AppRunner } from "@solid/community-server";
import type { TestProject } from "vitest/node";
import { freePort } from "./free-port.js";
import { signedIn } from "./signed-in.js";

/** A test account with the client credentials of its WebID. */
export interface TestAccount {
  webId: string;
  /** The Solid-OIDC issuer: the server's base URL. */
  issuer: string;
  id: string;
  secret: string;
  /** Address of the client credentials in the account, to delete them. */
  resource: string;
}

declare module "vitest" {
  export interface ProvidedContext {
    /** Base URL of the Solid server of this test run, with a trailing slash. */
    solidServerUrl: string;
    /** The test accounts by Pod name: owner, reader, member. */
    solidAccounts: Record<string, TestAccount>;
    /** The default agent of a person, by Pod name: owner, reader. */
    solidAgents: Record<string, TestAccount>;
  }
}

interface Seed {
  email: string;
  password: string;
  pods: { name: string }[];
}

interface AccountIndex {
  controls: {
    password: { login: string };
    account: { clientCredentials: string; webId: string };
  };
}

/** A signed-in account of the server's account interface. */
interface Account {
  token: Record<string, string>;
  controls: AccountIndex["controls"];
}

const seedPath = fileURLToPath(new URL("./seed.json", import.meta.url));
const configPaths = ["./memory-pod.json", "./own-webids-only.json"].map(
  (path) => fileURLToPath(new URL(path, import.meta.url)),
);
const json = { "content-type": "application/json" };
const turtle = { "content-type": "text/turtle" };

// The people that get a default agent: the one who shares and the one
// who reads. "member" stays without, as a WebID nobody granted.
const withAgent = ["owner", "reader"];

// The server loads its sign-in library on the first request that needs
// it, and through Jest when NODE_ENV is "test", which Vitest sets as
// well. That fails with "jest is not defined". So the first such request
// is made here, with NODE_ENV cleared; the library stays loaded.
async function loadSignIn(base: string): Promise<void> {
  const environment = process.env.NODE_ENV;
  delete process.env.NODE_ENV;
  try {
    await fetch(`${base}.well-known/openid-configuration`);
  } finally {
    if (environment !== undefined) process.env.NODE_ENV = environment;
  }
}

// Reads a JSON answer of the server and reports its status if it failed.
async function answer<T>(response: Response): Promise<T> {
  if (!response.ok) {
    throw new Error(`Solid server: ${response.status} for ${response.url}`);
  }
  return (await response.json()) as T;
}

// Throws on a failed write, so that a broken setup stops the run.
async function written(response: Response): Promise<void> {
  await response.body?.cancel();
  if (!response.ok) {
    throw new Error(`Solid server: ${response.status} for ${response.url}`);
  }
}

// Signs in to the account interface, as the account page of the server
// does (specification 1.3, "Creating an agent", step 4).
async function signInToAccount(base: string, seed: Seed): Promise<Account> {
  const index = await answer<AccountIndex>(await fetch(`${base}.account/`));
  const login = await answer<{ authorization: string }>(
    await fetch(index.controls.password.login, {
      method: "POST",
      headers: json,
      body: JSON.stringify({ email: seed.email, password: seed.password }),
    }),
  );
  const token = { authorization: `CSS-Account-Token ${login.authorization}` };
  const signedInIndex = await answer<AccountIndex>(
    await fetch(`${base}.account/`, { headers: token }),
  );
  return { token, controls: signedInIndex.controls };
}

// Creates client credentials for a WebID of the account (step 6).
async function clientCredentials(
  base: string,
  account: Account,
  webId: string,
  name: string,
): Promise<TestAccount> {
  const created = await answer<{
    id: string;
    secret: string;
    resource: string;
  }>(
    await fetch(account.controls.account.clientCredentials, {
      method: "POST",
      headers: { ...account.token, ...json },
      body: JSON.stringify({ name, webId }),
    }),
  );
  return {
    webId,
    issuer: base,
    id: created.id,
    secret: created.secret,
    resource: created.resource,
  };
}

// Creates the person's default agent by steps 2 to 6 of "Creating an
// agent" (specification 1.3): the container `agents/` with its ACL, the
// agent document, the link of its WebID to the account, and its client
// credentials. Steps 7 to 10 belong to the owner tool; a test that
// needs the agent's rights in the person's own Pod grants them itself.
async function defaultAgent(
  base: string,
  account: Account,
  person: TestAccount,
  pod: string,
): Promise<TestAccount> {
  const agents = `${base}${pod}/knowledge-pods/agents/`;
  const webId = `${agents}default#id`;
  const session = await signedIn(person);
  try {
    // Steps 2 and 3 in order: the container agents/, its ACL, then the
    // document, so that the document is never there without its rules.
    await written(
      await session.fetch(agents, { method: "PUT", headers: turtle }),
    );
    // The ACL of agents/ (specification 1.3): documents public, the
    // container not listable. CSS names the ACL of a container `.acl`
    // inside it; the test helper relies on that.
    await written(
      await session.fetch(`${agents}.acl`, {
        method: "PUT",
        headers: turtle,
        body: [
          "@prefix acl: <http://www.w3.org/ns/auth/acl#> .",
          "@prefix foaf: <http://xmlns.com/foaf/0.1/> .",
          "",
          "<#owner> a acl:Authorization ;",
          `  acl:agent <${person.webId}> ;`,
          "  acl:accessTo <./> ; acl:default <./> ;",
          "  acl:mode acl:Read, acl:Write, acl:Control .",
          "<#public> a acl:Authorization ;",
          "  acl:agentClass foaf:Agent ;",
          "  acl:default <./> ;",
          "  acl:mode acl:Read .",
          "",
        ].join("\n"),
      }),
    );
    await written(
      await session.fetch(`${agents}default`, {
        method: "PUT",
        headers: turtle,
        body: [
          "@prefix prov: <http://www.w3.org/ns/prov#> .",
          "@prefix solid: <http://www.w3.org/ns/solid/terms#> .",
          "",
          `<#id> a prov:SoftwareAgent ;`,
          `  prov:actedOnBehalfOf <${person.webId}> ;`,
          `  solid:oidcIssuer <${base}> .`,
          "",
        ].join("\n"),
      }),
    );
  } finally {
    await session.close();
  }
  await written(
    await fetch(account.controls.account.webId, {
      method: "POST",
      headers: { ...account.token, ...json },
      body: JSON.stringify({ webId }),
    }),
  );
  return clientCredentials(base, account, webId, "knowledge-pods default");
}

export default async function setup(
  project: TestProject,
): Promise<() => Promise<void>> {
  const port = await freePort();
  const base = `http://localhost:${port}/`;
  const app = await new AppRunner().create({
    config: configPaths,
    shorthand: { port, seedConfig: seedPath },
  });
  await app.start();
  await loadSignIn(base);

  const accounts: Record<string, TestAccount> = {};
  const agents: Record<string, TestAccount> = {};
  for (const seed of JSON.parse(readFileSync(seedPath, "utf8")) as Seed[]) {
    const pod = seed.pods[0].name;
    const account = await signInToAccount(base, seed);
    const webId = `${base}${pod}/profile/card#me`;
    accounts[pod] = await clientCredentials(base, account, webId, "test");
    if (withAgent.includes(pod)) {
      agents[pod] = await defaultAgent(base, account, accounts[pod], pod);
    }
  }

  project.provide("solidServerUrl", base);
  project.provide("solidAccounts", accounts);
  project.provide("solidAgents", agents);
  return () => app.stop();
}
