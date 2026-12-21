// A Project Pod for a test (tasks P.2 and P.3): made with `kp project
// create` for a creator, and memory containers set up by hand, since who
// creates the topics of a Project Pod is open (#289, point 2; the
// specification: "the tests of the plan set memory containers up by
// hand"). Only the Project Pod's own account can create one; it grants
// itself Write on `<kp>memory/` for that moment and takes it back.
import {
  accountLogin,
  accountLogout,
  blockQuads,
  createClientCredentials,
  createProjectPod,
  deleteClientCredentials,
  readAcl,
  writeAcl,
  type CreatedCredentials,
} from "@knowledge-pods/owner-tool";
import { signedIn } from "./signed-in.js";

export interface TestProject {
  root: string;
  kp: string;
  webId: string;
  email: string;
  password: string;
}

async function session(credentials: CreatedCredentials) {
  const s = await signedIn(credentials);
  return { fetch: s.fetch, close: () => s.close() };
}

/** A new Project Pod with `creator` as its first owner. */
export async function newProjectPod(
  base: string,
  creator: string,
): Promise<TestProject> {
  const id = crypto.randomUUID().slice(0, 8);
  const given = {
    name: `pp-${id}`,
    email: `pp-${id}@example.test`,
    password: `local-test-${id}`,
  };
  const made = await createProjectPod({
    server: base,
    ...given,
    creator,
    fetch,
    signIn: session,
  });
  if (made.status !== "created") throw new Error(`project: ${made.status}`);
  return {
    root: made.root,
    kp: `${made.root}knowledge-pods/`,
    webId: made.webId,
    email: given.email,
    password: given.password,
  };
}

/** Who a memory container's ACL names when it is set up. */
export interface ContainerAccess {
  owners: string[];
  /** The WebIDs of every owner and individual contributor (ADR-0006). */
  contributors: string[];
  readers?: string[];
}

/**
 * Sets up `<kp>memory/<topic>/` with its ACL in the blocks of the
 * specification ("A memory container"), signed in as the Project Pod's
 * own WebID, and returns its address.
 */
export async function memoryContainer(
  project: TestProject,
  topic: string,
  access: ContainerAccess,
): Promise<string> {
  const login = await accountLogin(
    fetch,
    new URL(project.root).origin + "/",
    project.email,
    project.password,
  );
  if (login.status !== "ok") throw new Error(`login: ${login.status}`);
  const made = await createClientCredentials(
    fetch,
    login.account,
    "test setup",
    project.webId,
  );
  if (made.status !== "ok") throw new Error(`credentials: ${made.status}`);
  const pod = await signedIn(made.credentials);
  const memory = `${project.kp}memory/`;
  const container = `${memory}${topic}/`;
  try {
    const before = await readAcl(pod.fetch, memory, { refusedToo: true });
    if (before.status !== "ok") throw new Error(`memory acl: ${before.status}`);
    const grant = blockQuads(before.url, {
      fragment: "test-setup",
      agents: [project.webId],
      modes: ["Read", "Write"],
      resource: memory,
      // Inherited: creating the container needs Write on it too.
      inherited: true,
    });
    const opened = await writeAcl(
      pod.fetch,
      before.url,
      [...before.quads, ...grant],
      { etag: before.etag },
    );
    if (opened.status !== "written") throw new Error(`open: ${opened.status}`);
    const put = await pod.fetch(container, {
      method: "PUT",
      headers: { "content-type": "text/turtle" },
    });
    await put.body?.cancel();
    if (!put.ok) throw new Error(`container: ${put.status.toString()}`);
    const acl = `${container}.acl`;
    const blocks = [
      blockQuads(acl, {
        fragment: "owners",
        agents: access.owners,
        modes: ["Read", "Control"],
        resource: container,
        inherited: true,
      }),
      blockQuads(acl, {
        fragment: "contributors-read",
        agents: access.contributors,
        modes: ["Read"],
        resource: container,
        inherited: true,
      }),
      blockQuads(acl, {
        fragment: "contributors-append",
        agents: access.contributors,
        modes: ["Append"],
        resource: container,
        inherited: false,
      }),
      ...(access.readers === undefined || access.readers.length === 0
        ? []
        : [
            blockQuads(acl, {
              fragment: "readers",
              agents: access.readers,
              modes: ["Read"],
              resource: container,
              inherited: true,
            }),
          ]),
    ].flat();
    const written = await writeAcl(pod.fetch, acl, blocks, "none");
    if (written.status !== "written") throw new Error(`acl: ${written.status}`);
    const after = await readAcl(pod.fetch, memory, { refusedToo: true });
    if (after.status !== "ok") throw new Error(`memory acl: ${after.status}`);
    const closed = await writeAcl(pod.fetch, after.url, before.quads, {
      etag: after.etag,
    });
    if (closed.status !== "written") throw new Error(`close: ${closed.status}`);
  } finally {
    await pod.close();
    await deleteClientCredentials(
      fetch,
      login.account,
      made.credentials.resource,
    );
    await accountLogout(fetch, login.account);
  }
  return container;
}

/**
 * The public web as the tests of a Project Pod need it: each person's
 * profile names their default agent (specification 1.3, step 9, which
 * the test setup leaves out), and each document in `documents`, by the
 * IRI it describes, exists with that Turtle.
 */
export function publicWebWith(
  defaultAgents: [person: string, agent: string][],
  documents: Record<string, string> = {},
): typeof fetch {
  const doc = (iri: string) => iri.replace(/#.*$/, "");
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const made = Object.entries(documents).find(([iri]) => doc(iri) === url);
    if (made !== undefined)
      return new Response(made[1], {
        headers: { "content-type": "text/turtle" },
      });
    const response = await fetch(input, init);
    const named = defaultAgents.find(([person]) => doc(person) === url);
    if (named === undefined || !response.ok) return response;
    return new Response(
      `${await response.text()}\n<${named[0]}> <https://knowledge-pods.example/vocab#defaultAgent> <${named[1]}>.\n`,
      { headers: { "content-type": "text/turtle" } },
    );
  };
}
