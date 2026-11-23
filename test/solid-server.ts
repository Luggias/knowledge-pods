// Starts one Community Solid Server per test run, in memory, with the
// test accounts of seed.json, creates client credentials for each of
// them and stops the server at the end (ADR-0021). The configuration
// is memory-pod.json: default.json with the storage location of
// pod.json, so that CSS treats each Pod as its account's own and agents
// can be linked without a registration token (specification 1.3).
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { AppRunner } from "@solid/community-server";
import type { TestProject } from "vitest/node";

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
    account: { clientCredentials: string };
  };
}

const seedPath = fileURLToPath(new URL("./seed.json", import.meta.url));
const configPath = fileURLToPath(new URL("./memory-pod.json", import.meta.url));

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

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

// Signs in to the account and creates client credentials, as the
// account page of the server does.
async function clientCredentials(
  base: string,
  seed: Seed,
  pod: string,
): Promise<TestAccount> {
  const json = { "content-type": "application/json" };
  const index = await answer<AccountIndex>(await fetch(`${base}.account/`));
  const login = await answer<{ authorization: string }>(
    await fetch(index.controls.password.login, {
      method: "POST",
      headers: json,
      body: JSON.stringify({ email: seed.email, password: seed.password }),
    }),
  );
  const token = { authorization: `CSS-Account-Token ${login.authorization}` };
  const account = await answer<AccountIndex>(
    await fetch(`${base}.account/`, { headers: token }),
  );
  const webId = `${base}${pod}/profile/card#me`;
  const created = await answer<{
    id: string;
    secret: string;
    resource: string;
  }>(
    await fetch(account.controls.account.clientCredentials, {
      method: "POST",
      headers: { ...token, ...json },
      body: JSON.stringify({ name: "test", webId }),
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

export default async function setup(
  project: TestProject,
): Promise<() => Promise<void>> {
  const port = await freePort();
  const base = `http://localhost:${port}/`;
  const app = await new AppRunner().create({
    config: configPath,
    shorthand: { port, loggingLevel: "error", seedConfig: seedPath },
  });
  await app.start();
  await loadSignIn(base);

  const accounts: Record<string, TestAccount> = {};
  for (const seed of JSON.parse(readFileSync(seedPath, "utf8")) as Seed[]) {
    const pod = seed.pods[0].name;
    accounts[pod] = await clientCredentials(base, seed, pod);
  }

  project.provide("solidServerUrl", base);
  project.provide("solidAccounts", accounts);
  return () => app.stop();
}
