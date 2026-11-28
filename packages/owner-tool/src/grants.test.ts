// Grant directories (task 4.3; specification 1.2, "Grant directories";
// ADR-0004): one document per agent entered as a reader, in the owner's
// Pod, naming the containers granted to that agent, readable only by the
// owner, that agent and the person it belongs to.
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { signedIn } from "../../../test/signed-in.js";
import {
  grantDirectoryUrl,
  readGrantDirectory,
  writeGrantDirectory,
} from "./grants.js";
import { setUpPod } from "./pod-setup.js";

const base = inject("solidServerUrl");
const accounts = inject("solidAccounts");
const agents = inject("solidAgents");
type Session = Awaited<ReturnType<typeof signedIn>>;
const sessions: Record<string, Session> = {};

beforeAll(async () => {
  sessions.owner = await signedIn(accounts.owner);
  sessions.reader = await signedIn(accounts.reader);
  sessions.readerAgent = await signedIn(agents.reader);
  sessions.member = await signedIn(accounts.member);
});

afterAll(async () => {
  for (const session of Object.values(sessions)) await session.close();
});

// A Pod set up in the layout of specification 1.2, of its own per test.
async function appFolder(): Promise<string> {
  const pod = `${base}owner/gd-${crypto.randomUUID()}/`;
  const result = await setUpPod(sessions.owner.fetch, {
    pod,
    owner: accounts.owner.webId,
  });
  expect(result.status).toBe("set-up");
  return `${pod}knowledge-pods/`;
}

const status = async (session: Session | null, url: string) => {
  const response = await (session?.fetch ?? fetch)(url);
  await response.body?.cancel();
  return response.status;
};

const reader = {
  agent: agents.reader.webId,
  person: accounts.reader.webId,
};

test("the address of a grant directory is the SHA-256 of the agent's WebID", async () => {
  const kp = "https://pod.example/julia/knowledge-pods/";
  const agent =
    "https://server.example/amelia/knowledge-pods/agents/default#id";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(agent),
  );
  const hash = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  expect(await grantDirectoryUrl(kp, agent)).toBe(`${kp}grants/${hash}.ttl`);
});

test.each([
  ["a host in capitals", "https://Server.example/amelia/agents/default#id"],
  ["a default port", "https://server.example:443/amelia/agents/default#id"],
  ["no http address", "urn:uuid:5f0c9b1e-7a24-4d83-b6f1-2e8a4c7d9035"],
])(
  "a WebID with %s is refused, so that one agent never has two names",
  async (_, agent) => {
    await expect(
      grantDirectoryUrl("https://pod.example/julia/knowledge-pods/", agent),
    ).rejects.toThrow(TypeError);
  },
);

test("written, the directory names the containers and only its agent and person read it", async () => {
  const kp = await appFolder();
  const containers = [`${kp}memory/food/`, `${kp}memory/work/`];

  expect(
    await writeGrantDirectory(sessions.owner.fetch, {
      kp,
      owner: accounts.owner.webId,
      ...reader,
      containers,
      basedOn: "none",
    }),
  ).toEqual({ status: "written" });

  const url = await grantDirectoryUrl(kp, reader.agent);
  expect(await status(sessions.readerAgent, url)).toBe(200);
  expect(await status(sessions.reader, url)).toBe(200);
  expect(await status(sessions.member, url)).toBe(403);
  expect(await status(null, url)).toBe(401);

  const read = await readGrantDirectory(sessions.owner.fetch, kp, reader.agent);
  expect(read.status).toBe("ok");
  if (read.status === "ok") expect(read.containers.sort()).toEqual(containers);
});

test("a write on an outdated version changes nothing", async () => {
  const kp = await appFolder();
  const options = {
    kp,
    owner: accounts.owner.webId,
    ...reader,
    containers: [`${kp}memory/food/`],
  };
  await writeGrantDirectory(sessions.owner.fetch, {
    ...options,
    basedOn: "none",
  });
  const first = await readGrantDirectory(
    sessions.owner.fetch,
    kp,
    reader.agent,
  );
  if (first.status !== "ok" || first.etag === null)
    throw new Error("no version");
  await writeGrantDirectory(sessions.owner.fetch, {
    ...options,
    containers: [`${kp}memory/food/`, `${kp}memory/work/`],
    basedOn: { etag: first.etag },
  });

  expect(
    await writeGrantDirectory(sessions.owner.fetch, {
      ...options,
      containers: [],
      basedOn: { etag: first.etag },
    }),
  ).toEqual({ status: "changed-elsewhere" });
  const now = await readGrantDirectory(sessions.owner.fetch, kp, reader.agent);
  expect(now.status === "ok" && now.containers.length).toBe(2);
});

test("a directory with no container left is deleted, and then answers as any other", async () => {
  const kp = await appFolder();
  const options = { kp, owner: accounts.owner.webId, ...reader };
  await writeGrantDirectory(sessions.owner.fetch, {
    ...options,
    containers: [`${kp}memory/food/`],
    basedOn: "none",
  });
  const read = await readGrantDirectory(sessions.owner.fetch, kp, reader.agent);
  if (read.status !== "ok" || read.etag === null) throw new Error("no version");

  expect(
    await writeGrantDirectory(sessions.owner.fetch, {
      ...options,
      containers: [],
      basedOn: { etag: read.etag },
    }),
  ).toEqual({ status: "deleted" });

  const url = await grantDirectoryUrl(kp, reader.agent);
  expect(
    await readGrantDirectory(sessions.owner.fetch, kp, reader.agent),
  ).toEqual({ status: "none" });
  // Specification 1.2: an agent without grants gets 403 signed in.
  expect(await status(sessions.readerAgent, url)).toBe(403);
});

test.each([
  [
    "a container of another Pod",
    "https://elsewhere.example/x/knowledge-pods/memory/food/",
  ],
  ["the private container", "private"],
  ["a document, not a container", "memory/food/item.jsonld"],
  ["an address outside memory/", "settings/"],
])(
  "a directory naming %s is refused before anything is written",
  async (_, container) => {
    const kp = "https://pod.example/julia/knowledge-pods/";
    let sent = false;
    const spy: typeof fetch = () => {
      sent = true;
      return Promise.reject(new Error("not expected"));
    };
    const address = container.startsWith("https://")
      ? container
      : container === "private"
        ? `${kp}memory/private/`
        : `${kp}${container}`;
    await expect(
      writeGrantDirectory(spy, {
        kp,
        owner: "https://pod.example/julia/profile/card#me",
        ...reader,
        containers: [address],
        basedOn: "none",
      }),
    ).rejects.toThrow(TypeError);
    expect(sent).toBe(false);
  },
);
