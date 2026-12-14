// Sets up the demo's test accounts on the local Solid server
// (`pnpm run solid` at the root, ADR-0021): for each person of seed.json
// an account with a Pod, and the person's default agent by steps 2 to 5
// of "Creating an agent" (specification 1.3): the container `agents/`
// with its ACL, the agent document, and the link of its WebID to the
// account, so that the consent page offers it. What exists already is
// left as it is, so the script can run again.
import { Session } from "@inrupt/solid-client-authn-node";
import people from "../seed.json" with { type: "json" };

export const solidServer = "http://localhost:3000/";

export interface Person {
  email: string;
  password: string;
  pod: string;
}

export interface Controls {
  account: {
    create?: string;
    logout: string;
    pod: string;
    webId: string;
    clientCredentials: string;
  };
  password: { create: string; login: string };
}

const json = { "content-type": "application/json" };
const turtle = { "content-type": "text/turtle" };

// The error of a failed request, with the server's explanation.
export async function failure(response: Response): Promise<Error> {
  const text = (await response.text()).slice(0, 300);
  return new Error(
    `Solid server: ${response.status} for ${response.url}${text ? `: ${text}` : ""}`,
  );
}

// Reads a JSON answer and reports the status if the request failed.
export async function answer<T>(response: Response): Promise<T> {
  if (!response.ok) throw await failure(response);
  return (await response.json()) as T;
}

async function written(response: Response): Promise<void> {
  if (!response.ok) throw await failure(response);
  await response.body?.cancel();
}

export async function controls(token?: string): Promise<Controls> {
  const headers: Record<string, string> = token
    ? { authorization: `CSS-Account-Token ${token}` }
    : {};
  const index = await answer<{ controls: Controls }>(
    await fetch(`${solidServer}.account/`, { headers }),
  );
  // Passwords, the account token and client secrets go to the addresses
  // the server names: only to the local server, whatever answers on its
  // port.
  for (const group of Object.values(index.controls))
    for (const address of Object.values(group as Record<string, unknown>))
      if (typeof address === "string") onLocalServer(address);
  return index.controls;
}

/** The address, if it lies on the local Solid server; throws otherwise. */
export function onLocalServer(address: string): string {
  if (new URL(address).origin !== new URL(solidServer).origin)
    throw new Error(
      `The server on ${solidServer} names an address on another server; nothing was sent there.`,
    );
  return address;
}

// Signs in to the account, or creates it. The server answers an unknown
// email and a wrong password alike (403), so as not to tell a stranger
// which emails exist; an account is created on 403 only, and if the
// email turns out to be taken, the script stops rather than going on
// with the wrong account. The empty account it created then stays; the
// server offers no way to delete it.
export async function account(person: Person): Promise<string> {
  const anonymous = await controls();
  const login = await fetch(anonymous.password.login, {
    method: "POST",
    headers: json,
    body: JSON.stringify({ email: person.email, password: person.password }),
  });
  if (login.ok) {
    return (await answer<{ authorization: string }>(login)).authorization;
  }
  if (login.status !== 403) throw await failure(login);
  await login.body?.cancel();

  const created = await answer<{ authorization: string }>(
    await fetch(anonymous.account.create!, { method: "POST" }),
  );
  const token = created.authorization;
  const own = await controls(token);
  const password = await fetch(own.password.create, {
    method: "POST",
    headers: { authorization: `CSS-Account-Token ${token}`, ...json },
    body: JSON.stringify({ email: person.email, password: person.password }),
  });
  if (!password.ok) {
    const error = await failure(password);
    await logOut(token, own);
    throw new Error(
      `${person.email} exists with another password than seed.json's ` +
        `(${error.message})`,
    );
  }
  await password.body?.cancel();
  return token;
}

// Creates the person's Pod unless the account has it already.
async function ensurePod(
  token: string,
  own: Controls,
  person: Person,
): Promise<void> {
  const authorization = `CSS-Account-Token ${token}`;
  const { pods } = await answer<{ pods: Record<string, string> }>(
    await fetch(own.account.pod, { headers: { authorization } }),
  );
  if (`${solidServer}${person.pod}/` in pods) return;
  await written(
    await fetch(own.account.pod, {
      method: "POST",
      headers: { authorization, ...json },
      body: JSON.stringify({ name: person.pod }),
    }),
  );
}

// Logs out of the account. It runs after other steps, often after one
// failed, so its own failure is reported and never replaces theirs.
export async function logOut(token: string, own: Controls): Promise<void> {
  try {
    await written(
      await fetch(own.account.logout, {
        method: "POST",
        headers: { authorization: `CSS-Account-Token ${token}` },
      }),
    );
  } catch (error) {
    console.error(
      `Logging out of the account failed: ${error instanceof Error ? error.message : "unknown error"}`,
    );
  }
}

// Writes `agents/`, its ACL and the agent document, signed in as the
// person with client credentials that are deleted again afterwards.
async function agentDocuments(
  token: string,
  own: Controls,
  person: string,
  agents: string,
): Promise<void> {
  const headers = { authorization: `CSS-Account-Token ${token}`, ...json };
  const credentials = await answer<{
    id: string;
    secret: string;
    resource: string;
  }>(
    await fetch(own.account.clientCredentials, {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "demo seed", webId: person }),
    }),
  );
  const session = new Session();
  let failed: unknown;
  try {
    await session.login({
      clientId: credentials.id,
      clientSecret: credentials.secret,
      oidcIssuer: solidServer,
      tokenType: "DPoP",
    });
    // In this order, so that the document is never there without its
    // rules. A container left by an earlier run that stopped half way
    // answers 409, since CSS does not replace a container by PUT; the
    // ACL and the document are written again.
    const container = await session.fetch(agents, {
      method: "PUT",
      headers: turtle,
    });
    if (container.status !== 409) await written(container);
    else await container.body?.cancel();
    // The ACL of agents/ (specification 1.3): documents public, the
    // container not listable.
    await written(
      await session.fetch(`${agents}.acl`, {
        method: "PUT",
        headers: turtle,
        body: [
          "@prefix acl: <http://www.w3.org/ns/auth/acl#> .",
          "@prefix foaf: <http://xmlns.com/foaf/0.1/> .",
          "",
          "<#owner> a acl:Authorization ;",
          `  acl:agent <${person}> ;`,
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
          "<#id> a prov:SoftwareAgent ;",
          `  prov:actedOnBehalfOf <${person}> ;`,
          `  solid:oidcIssuer <${solidServer}> .`,
          "",
        ].join("\n"),
      }),
    );
  } catch (error) {
    failed = error;
  }
  // The client credentials go in any case, and a failure to delete them
  // does not hide the error that came first.
  await session.logout().catch(() => undefined);
  const removed = await fetch(credentials.resource, {
    method: "DELETE",
    headers: { authorization: `CSS-Account-Token ${token}` },
  });
  if (!removed.ok) {
    const error = await failure(removed);
    if (failed === undefined) throw error;
    console.error(`Temporary client credentials left: ${error.message}`);
  } else {
    await removed.body?.cancel();
  }
  if (failed !== undefined) {
    throw failed instanceof Error
      ? failed
      : new Error("Writing the agent failed.", { cause: failed });
  }
}

async function seedPerson(person: Person): Promise<void> {
  const token = await account(person);
  let own: Controls | undefined;
  try {
    own = await controls(token);
    await ensurePod(token, own, person);
    await defaultAgent(token, own, person);
  } finally {
    if (own) await logOut(token, own);
  }
}

// The default agent, by steps 2 to 5 of "Creating an agent".
async function defaultAgent(
  token: string,
  own: Controls,
  person: Person,
): Promise<void> {
  const pod = `${solidServer}${person.pod}/`;
  const agents = `${pod}knowledge-pods/agents/`;
  const agent = `${agents}default#id`;

  // The agent document is public once written. Before that the server
  // answers 401 rather than 404, so as not to tell a stranger what the
  // Pod holds.
  const document = await fetch(`${agents}default`, { method: "HEAD" });
  if (document.status === 401 || document.status === 404) {
    await agentDocuments(token, own, `${pod}profile/card#me`, agents);
  } else if (!document.ok) {
    throw new Error(`Solid server: ${document.status} for ${document.url}`);
  }

  const links = await answer<{ webIdLinks: Record<string, string> }>(
    await fetch(own.account.webId, {
      headers: { authorization: `CSS-Account-Token ${token}` },
    }),
  );
  if (!(agent in links.webIdLinks)) {
    await written(
      await fetch(own.account.webId, {
        method: "POST",
        headers: { authorization: `CSS-Account-Token ${token}`, ...json },
        body: JSON.stringify({ webId: agent }),
      }),
    );
  }
}

/** Sets up every person of seed.json; safe to run again. */
export async function seed(): Promise<void> {
  for (const person of people) await seedPerson(person);
}

if (import.meta.main) {
  await seed();
  console.log(`Seeded ${people.map((p) => p.pod).join(", ")}.`);
}
