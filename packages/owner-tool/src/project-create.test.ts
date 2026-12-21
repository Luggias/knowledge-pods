// `kp project create` (task P.1; specification "Project Pod and shared
// groups", "Creating a Project Pod") against the local Community Solid
// Server: the account, the Pod, the root ACL and the ACLs of `<kp>`,
// `<kp>memory/` and `<kp>groups/` with the creator as first owner, the
// setup credentials deleted, a second run changing nothing, and a stop
// after each step completed by running the command again.
import { DataFactory, Parser, type Quad } from "n3";
import { describe, expect, inject, test } from "vitest";
import { signedIn } from "../../../test/signed-in.js";
import {
  accountLogin,
  accountLogout,
  listClientCredentials,
  type CreatedCredentials,
} from "./account.js";
import {
  createProjectPod,
  isProjectSetupSet,
  type ProjectCreateOptions,
} from "./project-create.js";

const base = inject("solidServerUrl");
const { owner } = inject("solidAccounts");
const acl = "http://www.w3.org/ns/auth/acl#";

// A Pod name and an email nobody used before in this test run.
function fresh(): { name: string; email: string; password: string } {
  const id = crypto.randomUUID().slice(0, 8);
  return {
    name: `project-${id}`,
    email: `project-${id}@example.test`,
    password: `local-test-${id}`,
  };
}

// The sign-in with the setup credentials, as the CLI does it in memory.
async function signIn(credentials: CreatedCredentials) {
  const session = await signedIn(credentials);
  return { fetch: session.fetch, close: () => session.close() };
}

function options(
  given: { name: string; email: string; password: string },
  more: Partial<ProjectCreateOptions> = {},
): ProjectCreateOptions {
  return {
    server: base,
    ...given,
    creator: owner.webId,
    fetch,
    signIn,
    ...more,
  };
}

// A process that ends right after the server took the matching request:
// that request goes through, and from then on no request is sent, on any
// fetch the crash wraps (the cleanup in `finally` does not reach the
// server either).
class Stopped extends Error {}
function crash(matches: (method: string, url: string) => boolean) {
  let dead = false;
  return (fetchFn: typeof fetch): typeof fetch =>
    async (input, init) => {
      if (dead) throw new Stopped("stopped");
      const response = await fetchFn(input, init);
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      if (matches(init?.method ?? "GET", url)) {
        dead = true;
        await response.body?.cancel();
        throw new Stopped("stopped");
      }
      return response;
    };
}

// A run that stopped: it threw, or ended without a complete Project Pod.
async function expectStopped(run: Promise<unknown>) {
  const out = await run.then(
    (r) => r,
    (e: unknown) => e,
  );
  expect(out).not.toMatchObject({ status: "created" });
}

// The ACLs of a Project Pod as the creator reads them.
async function readAcls(root: string) {
  const session = await signedIn(owner);
  try {
    const read = async (address: string) => {
      const response = await session.fetch(address, {
        headers: { accept: "text/turtle" },
      });
      return {
        status: response.status,
        etag: response.headers.get("etag"),
        body: await response.text(),
      };
    };
    const kp = `${root}knowledge-pods/`;
    return {
      root: await read(`${root}.acl`),
      kp: await read(`${kp}.acl`),
      memory: await read(`${kp}memory/.acl`),
      groups: await read(`${kp}groups/.acl`),
    };
  } finally {
    await session.close();
  }
}

function block(turtle: string, url: string, fragment: string): Quad[] {
  const subject = DataFactory.namedNode(`${url}#${fragment}`);
  return new Parser({ baseIRI: url })
    .parse(turtle)
    .filter((q) => q.subject.equals(subject));
}
const values = (quads: Quad[], local: string) =>
  quads
    .filter((q) => q.predicate.value === `${acl}${local}`)
    .map((q) => q.object.value)
    .sort();

async function setupSets(given: { email: string; password: string }) {
  const login = await accountLogin(fetch, base, given.email, given.password);
  if (login.status !== "ok") throw new Error(login.status);
  const listed = await listClientCredentials(fetch, login.account);
  await accountLogout(fetch, login.account);
  if (listed.status !== "ok") throw new Error(listed.status);
  return listed.sets.filter((s) => isProjectSetupSet(s.id));
}

// What a complete Project Pod looks like after `kp project create`.
async function expectComplete(
  root: string,
  given: { email: string; password: string },
) {
  const acls = await readAcls(root);
  const kp = `${root}knowledge-pods/`;
  for (const [name, url, resource, modes] of [
    ["root", `${root}.acl`, root, ["Control", "Read"]],
    ["kp", `${kp}.acl`, kp, ["Control", "Read"]],
    ["memory", `${kp}memory/.acl`, `${kp}memory/`, ["Control", "Read"]],
    [
      "groups",
      `${kp}groups/.acl`,
      `${kp}groups/`,
      ["Control", "Read", "Write"],
    ],
  ] as const) {
    const got = acls[name];
    expect(got.status, name).toBe(200);
    const owners = block(got.body, url, "owners");
    expect(values(owners, "agent"), name).toEqual([owner.webId]);
    expect(values(owners, "accessTo"), name).toEqual([resource]);
    expect(values(owners, "default"), name).toEqual([resource]);
    expect(
      values(owners, "mode").map((m) => m.slice(acl.length)),
      name,
    ).toEqual([...modes]);
  }
  expect(await setupSets(given)).toEqual([]);
}

describe("kp project create", () => {
  test("makes the account, the Pod and its four ACLs with the creator as first owner", async () => {
    const given = fresh();
    const result = await createProjectPod(options(given));
    if (result.status !== "created") throw new Error(result.status);

    expect(result.root).toBe(`${base}${given.name}/`);
    expect(result.webId).toBe(`${base}${given.name}/profile/card#me`);
    await expectComplete(result.root, given);

    // The server's own blocks of the root ACL stay (specification,
    // "The root, the app folder and memory/"): the Pod's WebID keeps
    // its rights next to #owners.
    const rootAcl = (await readAcls(result.root)).root.body;
    const quads = new Parser({ baseIRI: `${result.root}.acl` }).parse(rootAcl);
    expect(
      quads.some(
        (q) =>
          q.predicate.value === `${acl}agent` &&
          q.object.value === result.webId,
      ),
    ).toBe(true);
  });

  test("a second run changes nothing", async () => {
    const given = fresh();
    const first = await createProjectPod(options(given));
    if (first.status !== "created") throw new Error(first.status);
    const before = await readAcls(first.root);

    const second = await createProjectPod(options(given));

    expect(second).toEqual(first);
    expect(await readAcls(first.root)).toEqual(before);
    expect(await setupSets(given)).toEqual([]);
  });

  test("setup credentials that cannot be deleted are reported, and the next run deletes them", async () => {
    const given = fresh();
    // The server refuses the delete of the setup credentials once.
    const refuseDelete: typeof fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (init?.method === "DELETE" && url.includes("/client-credentials/"))
        return new Response(null, { status: 500 });
      return fetch(input, init);
    };
    const first = await createProjectPod(
      options(given, { fetch: refuseDelete }),
    );
    expect(first).toMatchObject({ status: "incomplete" });
    expect(await setupSets(given)).toHaveLength(1);

    const again = await createProjectPod(options(given));
    if (again.status !== "created") throw new Error(again.status);
    await expectComplete(again.root, given);
  });

  test("an email with an account under another password is refused, and nothing is created", async () => {
    const given = fresh();
    const first = await createProjectPod(options(given));
    if (first.status !== "created") throw new Error(first.status);

    const result = await createProjectPod(
      options({ ...given, name: fresh().name, password: "another-one" }),
    );

    expect(result).toEqual({ status: "login-refused" });
  });

  test("a Pod name another account holds is refused", async () => {
    const taken = fresh();
    const first = await createProjectPod(options(taken));
    if (first.status !== "created") throw new Error(first.status);

    const result = await createProjectPod(
      options({ ...fresh(), name: taken.name }),
    );

    expect(result).toEqual({ status: "project-name-taken" });
  });

  test("a Pod whose WebID is the creator's own is refused", async () => {
    // An account and Pod, then run again by the WebID of that very Pod,
    // as when someone types their personal account and Pod.
    const given = fresh();
    const first = await createProjectPod(options(given));
    if (first.status !== "created") throw new Error(first.status);
    const before = await readAcls(first.root);
    const own = await createProjectPod(
      options(given, { creator: first.webId }),
    );
    expect(own).toEqual({ status: "project-pod-own" });
    expect(await readAcls(first.root)).toEqual(before);
    expect(await setupSets(given)).toEqual([]);
  });

  test("a new Pod in an account that holds the creator's WebID is refused", async () => {
    const given = fresh();
    const first = await createProjectPod(options(given));
    if (first.status !== "created") throw new Error(first.status);
    const other = `${given.name}-b`;
    const own = await createProjectPod(
      options({ ...given, name: other }, { creator: first.webId }),
    );
    expect(own).toEqual({ status: "project-pod-own" });
    // No Pod of that name was made.
    expect((await fetch(first.root.replace(given.name, other))).status).toBe(
      404,
    );
  });

  test("a creator that is no WebID is refused before anything is sent", async () => {
    let sent = false;
    const result = createProjectPod(
      options(fresh(), {
        creator: "not a webid",
        fetch: (...args) => {
          sent = true;
          return fetch(...args);
        },
      }),
    );
    await expect(result).rejects.toThrow(TypeError);
    expect(sent).toBe(false);
  });

  // Every step of the procedure, each one stopped right after the server
  // took it; the run again completes the Project Pod.
  const accountSteps: [string, (m: string, u: string) => boolean][] = [
    [
      "the password login",
      (m, u) =>
        m === "POST" &&
        u.includes("/login/password/") &&
        !u.endsWith("/.account/login/password/"),
    ],
    ["the Pod", (m, u) => m === "POST" && u.endsWith("/pod/")],
    [
      "the setup credentials",
      (m, u) => m === "POST" && u.endsWith("/client-credentials/"),
    ],
  ];
  for (const [step, matches] of accountSteps)
    test(`a stop after ${step} is completed by running it again`, async () => {
      const given = fresh();
      await expectStopped(
        createProjectPod(options(given, { fetch: crash(matches)(fetch) })),
      );

      const again = await createProjectPod(options(given));
      if (again.status !== "created") throw new Error(again.status);
      await expectComplete(again.root, given);
    });

  const podSteps: [string, (m: string, u: string) => boolean][] = [
    ["<kp>", (m, u) => m === "PUT" && u.endsWith("/knowledge-pods/")],
    [
      "<kp>memory/",
      (m, u) => m === "PUT" && u.endsWith("/knowledge-pods/memory/"),
    ],
    [
      "<kp>groups/",
      (m, u) => m === "PUT" && u.endsWith("/knowledge-pods/groups/"),
    ],
    [
      "the root ACL",
      (m, u) => m === "PUT" && /\/project-[0-9a-f]{8}\/\.acl$/.test(u),
    ],
    ["<kp>.acl", (m, u) => m === "PUT" && u.endsWith("/knowledge-pods/.acl")],
    ["<kp>memory/.acl", (m, u) => m === "PUT" && u.endsWith("/memory/.acl")],
    ["<kp>groups/.acl", (m, u) => m === "PUT" && u.endsWith("/groups/.acl")],
  ];
  for (const [step, matches] of podSteps)
    test(`a stop after writing ${step} is completed by running it again`, async () => {
      const given = fresh();
      const stop = crash(matches);
      await expectStopped(
        createProjectPod(
          options(given, {
            fetch: stop(fetch),
            signIn: async (credentials) => {
              const session = await signIn(credentials);
              return { ...session, fetch: stop(session.fetch) };
            },
          }),
        ),
      );
      // The stopped run left its setup credentials behind.
      expect(await setupSets(given)).toHaveLength(1);

      const again = await createProjectPod(options(given));
      if (again.status !== "created") throw new Error(again.status);
      await expectComplete(again.root, given);
    });
});
