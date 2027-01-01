// The owners and individual members of a Project Pod (task P.2;
// specification "Project Pod and shared groups", "Owners and members")
// against the local Community Solid Server: what a contributor's agent
// and a reader may do in a memory container, an owner who rewrites every
// ACL with acl:Control and no acl:Write, two owners who remove each other
// at once, a conditional write on a changed version, and the last owner
// rule.
import { DataFactory, Parser } from "n3";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  test,
} from "vitest";
import {
  memoryContainer,
  newProjectPod,
  publicWebWith,
  type TestProject,
} from "../../../test/project-pod.js";
import { signedIn } from "../../../test/signed-in.js";
import { CommandError } from "./commands.js";
import { projectGroupAdd } from "./project-groups.js";
import {
  projectMemberAdd,
  projectMemberLevel,
  projectMemberRemove,
  projectOwnerAdd,
  projectOwnerRemove,
  projectRoot,
  projectShow,
  readProject,
  type ProjectContext,
} from "./project.js";

const base = inject("solidServerUrl");
const accounts = inject("solidAccounts");
const agents = inject("solidAgents");
const aclNs = "http://www.w3.org/ns/auth/acl#";

type Session = Awaited<ReturnType<typeof signedIn>>;
const sessions: Record<string, Session> = {};

beforeAll(async () => {
  sessions.owner = await signedIn(accounts.owner);
  sessions.reader = await signedIn(accounts.reader);
  sessions.readerAgent = await signedIn(agents.reader);
});
afterAll(async () => {
  for (const s of Object.values(sessions)) await s.close();
});

const amelia = { person: accounts.reader.webId, agent: agents.reader.webId };
const lukasAgent = agents.owner.webId;
// An agent whose document says it acts for Amelia, though her profile
// does not name it: tied one way only, as anyone could write it.
const strayAgent = "https://agents.example/stray#id";
const publicWeb = publicWebWith(
  [
    [amelia.person, amelia.agent],
    [accounts.owner.webId, lukasAgent],
  ],
  {
    [strayAgent]: `<${strayAgent}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${amelia.person}>.`,
  },
);

function ctx(
  project: TestProject,
  who: "owner" | "reader" = "owner",
  fetchFn?: typeof fetch,
): ProjectContext & { reports: string[] } {
  const reports: string[] = [];
  return {
    fetch: fetchFn ?? sessions[who].fetch,
    publicFetch: publicWeb,
    person: accounts[who].webId,
    project: project.root,
    report: (text) => reports.push(text),
    reports,
  };
}

async function refused(
  promise: Promise<unknown>,
): Promise<{ code: string; exit: number }> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof CommandError)
      return { code: error.code, exit: error.exit };
    throw error;
  }
  throw new Error("not refused");
}

// The agents of a block of an ACL, read as the given session.
async function block(
  fetchFn: typeof fetch,
  resource: string,
  fragment: string,
): Promise<string[]> {
  const aclUrl = `${resource}.acl`;
  const response = await fetchFn(aclUrl, {
    headers: { accept: "text/turtle" },
  });
  expect(response.status).toBe(200);
  const quads = new Parser({ baseIRI: aclUrl }).parse(await response.text());
  return quads
    .filter(
      (q) =>
        q.subject.value === `${aclUrl}#${fragment}` &&
        q.predicate.value === `${aclNs}agent`,
    )
    .map((q) => q.object.value)
    .sort();
}

const etagOf = async (fetchFn: typeof fetch, url: string) =>
  (await fetchFn(url, { method: "HEAD" })).headers.get("etag");

const item = (id: string) =>
  `@prefix kp: <https://w3id.org/knowledge-pods#>.\n<#it> kp:id "${id}".\n`;

describe("a contributor and a reader in a memory container", () => {
  let project: TestProject;
  let notes: string;
  beforeAll(async () => {
    project = await newProjectPod(base, accounts.owner.webId);
    notes = await memoryContainer(project, "notes", {
      owners: [accounts.owner.webId],
      contributors: [accounts.owner.webId, lukasAgent],
    });
  });

  test("a contributor's agent creates an item and is refused changing one; a reader is refused creating one", async () => {
    const owner = ctx(project);
    const added = await projectMemberAdd(owner, amelia, {
      level: "contributor",
      everyRole: true,
    });
    expect(added).toMatchObject({
      exit: 0,
      result: { status: "added", level: "contributor", containers: 1 },
    });
    expect(
      await block(sessions.owner.fetch, notes, "contributors-append"),
    ).toEqual(
      [accounts.owner.webId, amelia.person, amelia.agent, lukasAgent].sort(),
    );

    // The agent creates an item by POST with Slug, and the server keeps
    // the name the Slug asks for.
    const agentFetch = sessions.readerAgent.fetch;
    const created = await agentFetch(notes, {
      method: "POST",
      headers: { "content-type": "text/turtle", slug: "first-item" },
      body: item("first-item"),
    });
    expect(created.status).toBe(201);
    const location = new URL(created.headers.get("location") ?? "", notes).href;
    expect(location).toBe(`${notes}first-item`);
    expect((await agentFetch(location)).status).toBe(200);
    // Changing it, replacing it or deleting it is refused: acl:Append on
    // the container is not inherited by the items (ADR-0001).
    const put = await agentFetch(location, {
      method: "PUT",
      headers: { "content-type": "text/turtle" },
      body: item("changed"),
    });
    expect(put.status).toBe(403);
    const patch = await agentFetch(location, {
      method: "PATCH",
      headers: { "content-type": "text/n3" },
      body: "@prefix solid: <http://www.w3.org/ns/solid/terms#>. _:p a solid:InsertDeletePatch; solid:inserts { <#a> <#b> <#c>. }.",
    });
    expect(patch.status).toBe(403);
    expect((await agentFetch(location, { method: "DELETE" })).status).toBe(403);

    // The show lists her with her agent, found by the agent's document.
    const shown = await projectShow(owner);
    expect(shown.result).toMatchObject({
      owners: [accounts.owner.webId],
      members: [
        { person: amelia.person, level: "contributor", agents: [amelia.agent] },
      ],
    });

    // A reader is refused creating one, person and agent alike.
    const lowered = await projectMemberLevel(owner, amelia.person, {
      level: "reader",
    });
    expect(lowered).toMatchObject({ exit: 0, result: { level: "reader" } });
    expect(await block(sessions.owner.fetch, notes, "readers")).toEqual(
      [amelia.person, amelia.agent].sort(),
    );
    expect(
      await block(sessions.owner.fetch, notes, "contributors-append"),
    ).toEqual([accounts.owner.webId, lukasAgent].sort());
    for (const fetchFn of [agentFetch, sessions.reader.fetch]) {
      const post = await fetchFn(notes, {
        method: "POST",
        headers: { "content-type": "text/turtle", slug: "second-item" },
        body: item("second-item"),
      });
      expect(post.status).toBe(403);
      expect((await fetchFn(location)).status).toBe(200);
    }

    // Removed, she reads nothing; the empty #readers goes.
    const removed = await projectMemberRemove(owner, amelia.person);
    expect(removed).toMatchObject({ exit: 0, result: { status: "removed" } });
    expect((await agentFetch(location)).status).toBe(403);
    expect(await block(sessions.owner.fetch, notes, "readers")).toEqual([]);
  });

  test("an agent tied one way only is taken out and given no level", async () => {
    const owner = ctx(project);
    // Added with the stray agent, which says it acts for her; her
    // profile names another default agent.
    await projectMemberAdd(
      owner,
      { person: amelia.person, agent: strayAgent },
      { level: "reader", everyRole: true },
    );
    expect(await block(sessions.owner.fetch, notes, "readers")).toEqual(
      [amelia.person, strayAgent].sort(),
    );
    const shown = ctx(project);
    // Whose it is, is not known: it is listed on its own, so the owner
    // sees every WebID that holds a level.
    expect((await projectShow(shown)).result).toMatchObject({
      // The owner's agent, a contributor, is shown with the owner.
      ownerAgents: [{ person: accounts.owner.webId, agents: [lukasAgent] }],
      members: [
        { person: amelia.person, level: "reader", agents: [] },
        { person: strayAgent, level: "reader", agents: [] },
      ],
    });
    expect(shown.reports.join("\n")).toContain("no profile names it back");
    // Raised to contributor, the stray agent is not raised with her: it
    // leaves every block, and the command says so (exit 3).
    const raised = await projectMemberLevel(owner, amelia.person, {
      level: "contributor",
    });
    expect(raised.exit).toBe(3);
    expect(JSON.stringify(raised.result)).toContain("does not name it back");
    expect(
      await block(sessions.owner.fetch, notes, "contributors-append"),
    ).toEqual([accounts.owner.webId, amelia.person, lukasAgent].sort());
    expect(await block(sessions.owner.fetch, notes, "readers")).toEqual([]);
    await projectMemberRemove(owner, amelia.person);
    expect(
      await block(sessions.owner.fetch, notes, "contributors-read"),
    ).toEqual([accounts.owner.webId, lukasAgent].sort());
  });

  test("a WebID that only the person's profile names stays where it is", async () => {
    const owner = ctx(project);
    const kim = accounts.member.webId;
    const kimAgent = "https://agents.example/kim#id";
    // Amelia's profile names Kim's own WebID as her default agent.
    const web = publicWebWith(
      [
        [amelia.person, kim],
        [kim, kimAgent],
      ],
      {
        [kimAgent]: `<${kimAgent}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${kim}>.`,
      },
    );
    const withWeb = { ...owner, publicFetch: web };
    await projectMemberAdd(
      withWeb,
      { person: kim, agent: kimAgent },
      { level: "reader", everyRole: true },
    );
    await projectMemberAdd(withWeb, amelia, {
      level: "reader",
      everyRole: true,
    });
    const removed = await projectMemberRemove(withWeb, amelia.person);
    expect(removed.exit).toBe(3);
    expect(await block(sessions.owner.fetch, notes, "readers")).toEqual(
      [kim, kimAgent].sort(),
    );
    // Kim stays, and it is said that Amelia's profile names her; her real
    // agent names her in its document, so it left with her.
    expect(JSON.stringify(removed.result)).toContain(
      "only their profile names it",
    );
    await projectMemberRemove(withWeb, kim);
    expect(await block(sessions.owner.fetch, notes, "readers")).toEqual([]);
  });

  test("an agent whose person was removed is still shown with its level", async () => {
    const owner = ctx(project);
    await projectMemberAdd(owner, amelia, { level: "reader", everyRole: true });
    // Before the removal her agent's document names nobody (#289, point
    // 17): it is not known whose it is, so it stays.
    const blank = publicWebWith([[amelia.person, amelia.agent]], {
      [amelia.agent]: `<${amelia.agent}> a <http://www.w3.org/ns/prov#SoftwareAgent>.`,
    });
    expect(
      (
        await projectMemberRemove(
          { ...owner, publicFetch: blank },
          amelia.person,
        )
      ).exit,
    ).toBe(3);
    expect(await block(sessions.owner.fetch, notes, "readers")).toEqual([
      amelia.agent,
    ]);
    // Its document names her again: it is shown on its own, with its level.
    const shown = ctx(project);
    expect((await projectShow(shown)).result).toMatchObject({
      members: [{ person: amelia.agent, level: "reader", agents: [] }],
    });
    expect(shown.reports.join("\n")).toContain("holds no level of their own");
    await projectMemberRemove(owner, amelia.agent);
    expect(await block(sessions.owner.fetch, notes, "readers")).toEqual([]);
  });

  test("a WebID only in #contributors-read can be taken out", async () => {
    // A hand-edited ACL names a WebID in the read block of contributors
    // only: show lists it, so member remove must reach it.
    const stray = accounts.member.webId;
    const aclUrl = `${notes}.acl`;
    const got = await sessions.owner.fetch(aclUrl, {
      headers: { accept: "text/turtle" },
    });
    const put = await sessions.owner.fetch(aclUrl, {
      method: "PUT",
      headers: {
        "content-type": "text/turtle",
        "if-match": got.headers.get("etag") ?? "",
      },
      body: `${await got.text()}\n<#contributors-read> <${aclNs}agent> <${stray}>.\n`,
    });
    expect(put.ok).toBe(true);
    expect(
      await block(sessions.owner.fetch, notes, "contributors-read"),
    ).toContain(stray);
    expect((await projectMemberRemove(ctx(project), stray)).exit).toBe(0);
    expect(
      await block(sessions.owner.fetch, notes, "contributors-read"),
    ).not.toContain(stray);
  });

  test("an owner who removes themselves leaves every ACL", async () => {
    const own = await newProjectPod(base, accounts.owner.webId);
    const plans = await memoryContainer(own, "plans", {
      owners: [accounts.owner.webId],
      contributors: [accounts.owner.webId, lukasAgent],
    });
    await projectGroupAdd(ctx(own), "team", "Team");
    await projectOwnerAdd(ctx(own), amelia, { everyRole: true });
    // Once out of the root ACL, the owner cannot read back what they
    // wrote; the removal goes on all the same.
    const left = await projectOwnerRemove(ctx(own), accounts.owner.webId, {});
    expect(left).toMatchObject({ exit: 0, result: { status: "removed" } });
    const other = sessions.reader.fetch;
    for (const resource of [
      own.root,
      own.kp,
      `${own.kp}memory/`,
      `${own.kp}groups/`,
      plans,
    ])
      expect(await block(other, resource, "owners")).toEqual([amelia.person]);
    expect(await block(other, plans, "contributors-append")).toEqual(
      [amelia.person, amelia.agent].sort(),
    );
    expect(
      await block(other, `${own.kp}groups/team.ttl`, "pod-owners"),
    ).toEqual([amelia.person]);
    expect(await block(other, plans, "readers")).toEqual([]);
  });

  test("an owner named twice in #owners is still the last owner", async () => {
    // A hand-edited root ACL names the only owner twice.
    const solo = await newProjectPod(base, accounts.owner.webId);
    const rootAcl = `${solo.root}.acl`;
    const got = await sessions.owner.fetch(rootAcl, {
      headers: { accept: "text/turtle" },
    });
    const etag = got.headers.get("etag") ?? "";
    const text = await got.text();
    const put = await sessions.owner.fetch(rootAcl, {
      method: "PUT",
      headers: { "content-type": "text/turtle", "if-match": etag },
      body: `${text}\n<#owners> <http://www.w3.org/ns/auth/acl#agent> <${accounts.owner.webId}>.\n`,
    });
    expect(put.ok).toBe(true);
    expect(
      await refused(projectOwnerRemove(ctx(solo), accounts.owner.webId, {})),
    ).toMatchObject({ code: "project-last-owner" });
  });

  test("an owner or a member at another level is refused a second level", async () => {
    const owner = ctx(project);
    expect(
      await refused(
        projectMemberAdd(
          owner,
          { person: accounts.owner.webId, agent: lukasAgent },
          { level: "reader", everyRole: true },
        ),
      ),
    ).toEqual({ code: "project-member-exists", exit: 1 });
    expect(
      await refused(
        projectMemberLevel(owner, accounts.owner.webId, { level: "reader" }),
      ),
    ).toEqual({ code: "project-member-owner", exit: 1 });
    await projectMemberAdd(owner, amelia, { level: "reader", everyRole: true });
    expect(
      await refused(
        projectMemberAdd(owner, amelia, {
          level: "contributor",
          everyRole: true,
        }),
      ),
    ).toEqual({ code: "project-member-exists", exit: 1 });
    // The same level again completes and writes nothing new.
    const before = await etagOf(sessions.owner.fetch, `${notes}.acl`);
    expect(
      await projectMemberAdd(owner, amelia, {
        level: "reader",
        everyRole: true,
      }),
    ).toMatchObject({ exit: 0 });
    expect(await etagOf(sessions.owner.fetch, `${notes}.acl`)).toBe(before);
    await projectMemberRemove(owner, amelia.person);
    expect(await refused(projectMemberRemove(owner, amelia.person))).toEqual({
      code: "project-member-unknown",
      exit: 1,
    });
    expect(
      await refused(
        projectMemberAdd(owner, amelia, {
          level: "owner",
          everyRole: true,
        }),
      ),
    ).toEqual({ code: "project-level-invalid", exit: 2 });
    expect(
      await refused(
        projectMemberAdd(owner, amelia, {
          level: "reader",
          everyRole: false,
          role: "https://example.test/agent#id",
        }),
      ),
    ).toEqual({ code: "role-agents-later", exit: 1 });
  });

  test("a person who is no owner is refused, and so is a root out of form", async () => {
    expect(await refused(projectShow(ctx(project, "reader")))).toEqual({
      code: "project-not-owner",
      exit: 1,
    });
    for (const root of [
      project.root.slice(0, -1),
      `${project.root}?x`,
      "http://example.test/project/",
    ])
      expect(() => projectRoot(root)).toThrow(
        expect.objectContaining({ code: "project-address-invalid" }),
      );
  });
});

describe("owners", () => {
  let project: TestProject;
  let notes: string;
  beforeEach(async () => {
    project = await newProjectPod(base, accounts.owner.webId);
    notes = await memoryContainer(project, "notes", {
      owners: [accounts.owner.webId],
      contributors: [accounts.owner.webId, lukasAgent],
      readers: [amelia.person, amelia.agent],
    });
  });

  test("an owner with acl:Control and no acl:Write rewrites every ACL", async () => {
    const added = await projectOwnerAdd(ctx(project), amelia, {
      everyRole: true,
    });
    expect(added).toMatchObject({ exit: 0, result: { status: "added" } });
    // Her own WebID in #owners of every ACL; her WebIDs in the
    // contributor blocks and out of #readers.
    for (const resource of [
      project.root,
      project.kp,
      `${project.kp}memory/`,
      `${project.kp}groups/`,
      notes,
    ])
      expect(await block(sessions.owner.fetch, resource, "owners")).toContain(
        amelia.person,
      );
    expect(
      await block(sessions.owner.fetch, notes, "contributors-read"),
    ).toEqual(
      [accounts.owner.webId, amelia.person, amelia.agent, lukasAgent].sort(),
    );
    expect(await block(sessions.owner.fetch, notes, "readers")).toEqual([]);

    // She holds no acl:Write on memory/ or on the container.
    const amel = sessions.reader.fetch;
    const container = await amel(`${project.kp}memory/new/`, {
      method: "PUT",
      headers: { "content-type": "text/turtle" },
    });
    expect(container.status).toBe(403);
    const overwrite = await amel(`${notes}x`, {
      method: "PUT",
      headers: { "content-type": "text/turtle" },
      body: item("x"),
    });
    expect(overwrite.status).toBe(403);

    // With acl:Control only, she takes the creator's owner level away:
    // the root ACL, the folders and the container, all rewritten.
    const removed = await projectOwnerRemove(
      ctx(project, "reader"),
      accounts.owner.webId,
      { keepAs: "reader" },
    );
    expect(removed).toMatchObject({
      exit: 0,
      result: { status: "removed", keptAs: "reader" },
    });
    for (const resource of [
      project.root,
      project.kp,
      `${project.kp}memory/`,
      `${project.kp}groups/`,
      notes,
    ])
      expect(await block(amel, resource, "owners")).toEqual([amelia.person]);
    expect(await block(amel, notes, "readers")).toEqual(
      [accounts.owner.webId, lukasAgent].sort(),
    );
    expect(await block(amel, notes, "contributors-append")).toEqual(
      [amelia.person, amelia.agent].sort(),
    );
    // The last owner is refused, and nothing is written.
    const before = await etagOf(amel, `${project.root}.acl`);
    expect(
      await refused(
        projectOwnerRemove(ctx(project, "reader"), amelia.person, {}),
      ),
    ).toEqual({ code: "project-last-owner", exit: 1 });
    expect(await etagOf(amel, `${project.root}.acl`)).toBe(before);
  });

  // Both send their write of the root ACL at the same moment, each
  // conditional on the version it read.
  function together(rootAcl: string) {
    let waiting: (() => void)[] = [];
    const statuses: number[] = [];
    const gated =
      (fetchFn: typeof fetch): typeof fetch =>
      async (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url !== rootAcl || init?.method !== "PUT")
          return fetchFn(input, init);
        await new Promise<void>((resolve) => {
          waiting.push(resolve);
          if (waiting.length === 2) {
            for (const go of waiting) go();
            waiting = [];
          }
        });
        const response = await fetchFn(input, init);
        statuses.push(response.status);
        return response;
      };
    return { gated, statuses };
  }

  test("two owners who remove each other at once: one write is refused and one owner stays", async () => {
    await projectOwnerAdd(ctx(project), amelia, { everyRole: true });
    const { gated, statuses } = together(`${project.root}.acl`);
    const results = await Promise.allSettled([
      projectOwnerRemove(
        ctx(project, "owner", gated(sessions.owner.fetch)),
        amelia.person,
        {},
      ),
      projectOwnerRemove(
        ctx(project, "reader", gated(sessions.reader.fetch)),
        accounts.owner.webId,
        {},
      ),
    ]);
    // Community Solid Server 7.3.0 checks the second write's rights after
    // the first one is stored: its author holds no acl:Control any more,
    // so it gets 403 (measured; a server that checked first would answer
    // 412, and the owner tool would read the root ACL again and be
    // refused the same way).
    expect(statuses.sort()).toEqual([205, 403]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected");
    expect(
      lost?.status === "rejected" && (lost.reason as CommandError).code,
    ).toBe("project-not-owner");
    // One owner stays, in the root ACL and in every container: the
    // removal that failed took nobody out anywhere.
    const winner =
      results[0].status === "fulfilled" ? accounts.owner : accounts.reader;
    const stays = winner === accounts.owner ? sessions.owner : sessions.reader;
    for (const resource of [project.root, project.kp, notes])
      expect(await block(stays.fetch, resource, "owners")).toEqual([
        winner.webId,
      ]);
  });

  test("a write on a version that changed gets 412, and the owners are counted again", async () => {
    const third = accounts.member.webId;
    await projectOwnerAdd(ctx(project), amelia, { everyRole: true });
    await projectOwnerAdd(
      ctx(project),
      {
        person: third,
        agent: `${base}member/knowledge-pods/agents/default#id`,
      },
      { everyRole: true },
    );
    // Two owners take the same third owner out at once: both keep their
    // acl:Control, so the second write is refused on its version.
    const { gated, statuses } = together(`${project.root}.acl`);
    const results = await Promise.all([
      projectOwnerRemove(
        ctx(project, "owner", gated(sessions.owner.fetch)),
        third,
        {},
      ),
      projectOwnerRemove(
        ctx(project, "reader", gated(sessions.reader.fetch)),
        third,
        {},
      ),
    ]);
    expect(statuses.sort()).toEqual([205, 412]);
    // The one that got 412 read the root ACL again, found the WebID gone
    // and wrote nothing more; both completed the containers.
    expect(results.map((r) => (r.result as { status: string }).status)).toEqual(
      ["removed", "removed"],
    );
    expect(await block(sessions.owner.fetch, project.root, "owners")).toEqual(
      [accounts.owner.webId, amelia.person].sort(),
    );
    expect(await block(sessions.owner.fetch, notes, "owners")).toEqual(
      [accounts.owner.webId, amelia.person].sort(),
    );
  });

  test("the last owner is refused", async () => {
    const before = await etagOf(sessions.owner.fetch, `${project.root}.acl`);
    expect(
      await refused(projectOwnerRemove(ctx(project), accounts.owner.webId, {})),
    ).toEqual({ code: "project-last-owner", exit: 1 });
    expect(await etagOf(sessions.owner.fetch, `${project.root}.acl`)).toBe(
      before,
    );
  });

  test("a WebID in a container's #owners that the root ACL does not name is reported", async () => {
    const state = await readProject(ctx(project));
    const container = state.containers[0];
    if (container === undefined) throw new Error("no container");
    const extra = DataFactory.quad(
      DataFactory.namedNode(`${container.url}#owners`),
      DataFactory.namedNode(`${aclNs}agent`),
      DataFactory.namedNode(amelia.person),
    );
    const { writeAcl } = await import("./project-acl.js");
    expect(
      (
        await writeAcl(
          sessions.owner.fetch,
          container.url,
          [...container.quads, extra],
          { etag: container.etag },
        )
      ).status,
    ).toBe("written");
    const shown = ctx(project);
    await projectShow(shown);
    expect(shown.reports.join("\n")).toContain("a removal not in effect");
  });
});

describe("what a stopped change or an unreadable document leaves", () => {
  let project: TestProject;
  let notes: string;
  beforeEach(async () => {
    project = await newProjectPod(base, accounts.owner.webId);
    notes = await memoryContainer(project, "notes", {
      owners: [accounts.owner.webId],
      contributors: [accounts.owner.webId, lukasAgent],
    });
  });

  // The owner's fetch, with every write to one address refused by 503.
  const failingPut =
    (address: string): typeof fetch =>
    async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (init?.method === "PUT" && url === address)
        return new Response("", { status: 503 });
      return sessions.owner.fetch(input, init);
    };
  // Amelia's profile cannot be reached.
  const noProfile: typeof fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === amelia.person.replace(/#.*$/, ""))
      return Promise.reject(new TypeError("fetch failed"));
    return publicWeb(input, init);
  };
  // Adds a statement to the container's ACL, as an edit by hand would.
  const byHand = async (statement: string) => {
    const aclUrl = `${notes}.acl`;
    const got = await sessions.owner.fetch(aclUrl, {
      headers: { accept: "text/turtle" },
    });
    const put = await sessions.owner.fetch(aclUrl, {
      method: "PUT",
      headers: {
        "content-type": "text/turtle",
        "if-match": got.headers.get("etag") ?? "",
      },
      body: `${await got.text()}\n${statement}\n`,
    });
    expect(put.ok).toBe(true);
  };
  const append = () =>
    block(sessions.owner.fetch, notes, "contributors-append");
  const readers = () => block(sessions.owner.fetch, notes, "readers");
  const ofOwner = [accounts.owner.webId, lukasAgent].sort();

  test.each([
    "mailto:kim@example.org",
    "https://[x",
    "https://u:p@agents.example/kim#id",
  ])("an agent %s does not stop an owner's removal", async (odd) => {
    await projectOwnerAdd(ctx(project), amelia, { everyRole: true });
    await byHand(`<#contributors-read> <${aclNs}agent> <${odd}>.`);

    const removed = await projectOwnerRemove(ctx(project), amelia.person, {});
    // It is not known whose that address is: it stays and is reported.
    expect(removed.exit).toBe(3);
    expect(JSON.stringify(removed.result)).toContain(odd);
    for (const resource of [project.kp, `${project.kp}memory/`, notes])
      expect(await block(sessions.owner.fetch, resource, "owners")).toEqual([
        accounts.owner.webId,
      ]);
    expect((await projectShow(ctx(project))).exit).toBe(0);
  });

  test("an owner's removal that stopped at a group document is completed by running it again", async () => {
    await projectGroupAdd(ctx(project), "team", "Team");
    await projectOwnerAdd(ctx(project), amelia, { everyRole: true });
    const team = `${project.kp}groups/team.ttl`;
    expect(
      (
        await projectOwnerRemove(
          ctx(project, "owner", failingPut(`${team}.acl`)),
          amelia.person,
          {},
        )
      ).exit,
    ).toBe(3);
    expect(await block(sessions.owner.fetch, team, "pod-owners")).toContain(
      amelia.person,
    );
    expect(
      (await projectOwnerRemove(ctx(project), amelia.person, {})).exit,
    ).toBe(0);
    expect(await block(sessions.owner.fetch, team, "pod-owners")).toEqual([
      accounts.owner.webId,
    ]);
  });

  test("a person still in #owners of a container is sent to owner remove", async () => {
    await projectOwnerAdd(ctx(project), amelia, { everyRole: true });
    expect(
      (
        await projectOwnerRemove(
          ctx(project, "owner", failingPut(`${notes}.acl`)),
          amelia.person,
          {},
        )
      ).exit,
    ).toBe(3);
    // Neither command would take the acl:Control away, so neither
    // reports a success.
    const reader = { level: "reader", everyRole: true };
    await expect(
      projectMemberAdd(ctx(project), amelia, reader),
    ).rejects.toMatchObject({
      code: "project-member-exists",
      message: expect.stringContaining("kp project owner remove") as string,
    });
    for (const command of [
      () => projectMemberLevel(ctx(project), amelia.person, reader),
      () => projectMemberRemove(ctx(project), amelia.person),
    ])
      await expect(command()).rejects.toMatchObject({
        code: "project-member-owner",
        message: expect.stringContaining("kp project owner remove") as string,
      });
    expect(
      (await projectOwnerRemove(ctx(project), amelia.person, {})).exit,
    ).toBe(0);
    expect(await block(sessions.owner.fetch, notes, "owners")).toEqual([
      accounts.owner.webId,
    ]);
    expect(await append()).toEqual(ofOwner);
  });

  test("a person whose agent kept another level is not added beside it", async () => {
    await projectMemberAdd(ctx(project), amelia, {
      level: "contributor",
      everyRole: true,
    });
    // The agent's document names nobody when she is removed: it stays.
    const blank = publicWebWith([[amelia.person, amelia.agent]], {
      [amelia.agent]: `<${amelia.agent}> a <http://www.w3.org/ns/prov#SoftwareAgent>.`,
    });
    await projectMemberRemove(
      { ...ctx(project), publicFetch: blank },
      amelia.person,
    );
    expect(await append()).toEqual([...ofOwner, amelia.agent].sort());

    const reader = { level: "reader", everyRole: true };
    expect(
      await refused(projectMemberAdd(ctx(project), amelia, reader)),
    ).toEqual({ code: "project-member-exists", exit: 1 });
    // The command it names gives both the level asked for.
    expect(
      (await projectMemberLevel(ctx(project), amelia.person, reader)).exit,
    ).toBe(0);
    expect(await readers()).toEqual([amelia.person, amelia.agent].sort());
    expect(await append()).toEqual(ofOwner);
  });

  test("a profile that cannot be read strips no agent of its level", async () => {
    await projectMemberAdd(ctx(project), amelia, {
      level: "reader",
      everyRole: true,
    });
    const raised = await projectMemberLevel(
      { ...ctx(project), publicFetch: noProfile },
      amelia.person,
      { level: "contributor" },
    );
    expect(raised.exit).toBe(3);
    expect(JSON.stringify(raised.result)).toContain("profile cannot be read");
    expect(await readers()).toEqual([amelia.agent]);
    expect(await append()).toEqual([...ofOwner, amelia.person].sort());
    // Run again with the profile there, the agent follows.
    expect(
      (
        await projectMemberLevel(ctx(project), amelia.person, {
          level: "contributor",
        })
      ).exit,
    ).toBe(0);
    expect(await readers()).toEqual([]);
    expect(await append()).toEqual(
      [...ofOwner, amelia.person, amelia.agent].sort(),
    );
    // A removal needs no profile: what says it acts for her goes too.
    expect(
      (
        await projectMemberRemove(
          { ...ctx(project), publicFetch: noProfile },
          amelia.person,
        )
      ).exit,
    ).toBe(0);
    expect(await append()).toEqual(ofOwner);
  });

  test("an agent not written as a WebID is taken out, not written back", async () => {
    // A capital in the host: such an address grants nobody anything, and
    // no block is written with it.
    const odd = "https://Agents.example/kim#id";
    const names = `<${odd}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${amelia.person}>.`;
    const web = publicWebWith([[amelia.person, odd]], {
      [odd]: names,
      [odd.toLowerCase()]: names,
    });
    await projectOwnerAdd(ctx(project), amelia, { everyRole: true });
    await byHand(`<#contributors-read> <${aclNs}agent> <${odd}>.`);
    const kept = await projectOwnerRemove(
      { ...ctx(project), publicFetch: web },
      amelia.person,
      { keepAs: "reader" },
    );
    expect(kept.exit).toBe(3);
    for (const resource of [project.kp, `${project.kp}memory/`, notes])
      expect(await block(sessions.owner.fetch, resource, "owners")).toEqual([
        accounts.owner.webId,
      ]);
    expect(
      await block(sessions.owner.fetch, notes, "contributors-read"),
    ).not.toContain(odd);
    expect(await readers()).toEqual([amelia.person]);
  });

  // Amelia's agent's document cannot be reached.
  const noAgentDocument: typeof fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === amelia.agent.replace(/#.*$/, ""))
      return Promise.reject(new TypeError("fetch failed"));
    return publicWeb(input, init);
  };

  test("show says that a member's agent holds another level than the member", async () => {
    await projectMemberAdd(ctx(project), amelia, {
      level: "contributor",
      everyRole: true,
    });
    const lowered = await projectMemberLevel(
      { ...ctx(project), publicFetch: noAgentDocument },
      amelia.person,
      { level: "reader" },
    );
    expect(lowered.exit).toBe(3);
    // The document is back: the agent is listed with her, and still a
    // contributor.
    const shown = ctx(project);
    expect((await projectShow(shown)).result).toMatchObject({
      members: [
        { person: amelia.person, level: "reader", agents: [amelia.agent] },
      ],
    });
    expect(shown.reports.join("\n")).toContain(
      `${amelia.agent} is a contributor in ${notes}`,
    );
  });

  test("member remove run again takes out the agent the first run left", async () => {
    await projectMemberAdd(ctx(project), amelia, {
      level: "contributor",
      everyRole: true,
    });
    const without = (publicFetch: typeof fetch) =>
      projectMemberRemove({ ...ctx(project), publicFetch }, amelia.person);
    expect((await without(noAgentDocument)).exit).toBe(3);
    expect(await append()).toEqual([...ofOwner, amelia.agent].sort());
    // Still not known whose it is: said, not hidden behind "no member".
    await expect(without(noAgentDocument)).rejects.toMatchObject({
      code: "project-member-unknown",
      message: expect.stringContaining(amelia.agent) as string,
    });
    expect((await without(noProfile)).exit).toBe(0);
    expect(await append()).toEqual(ofOwner);
  });

  // The owner's fetch, where another owner's command runs to its end just
  // before the first write to the ACL of a memory container.
  const overtakenBy = (other: () => Promise<unknown>): typeof fetch => {
    let done = false;
    return async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (
        !done &&
        init?.method === "PUT" &&
        url.startsWith(`${project.kp}memory/`) &&
        url.endsWith("/.acl") &&
        url !== `${project.kp}memory/.acl`
      ) {
        done = true;
        await other();
      }
      return sessions.owner.fetch(input, init);
    };
  };

  // A fetch before whose first request something else runs to its end.
  const beforeFirst = (
    fetchFn: typeof fetch,
    other: () => Promise<unknown>,
  ): typeof fetch => {
    let done = false;
    return async (input, init) => {
      if (!done) {
        done = true;
        await other();
      }
      return fetchFn(input, init);
    };
  };

  test("a level is not given back to someone removed meanwhile", async () => {
    await projectMemberAdd(ctx(project), amelia, {
      level: "contributor",
      everyRole: true,
    });
    const changed = await projectMemberLevel(
      ctx(
        project,
        "owner",
        overtakenBy(() => projectMemberRemove(ctx(project), amelia.person)),
      ),
      amelia.person,
      { level: "reader" },
    );
    expect(changed.exit).toBe(3);
    expect(JSON.stringify(changed.result)).toContain("taken out by another");
    expect(await readers()).toEqual([]);
    expect(await append()).toEqual(ofOwner);
  });

  test("someone removed meanwhile gets no level when the removal had to leave their agent", async () => {
    const plans = await memoryContainer(project, "zzz", {
      owners: [accounts.owner.webId],
      contributors: [accounts.owner.webId, lukasAgent],
    });
    await projectMemberAdd(ctx(project), amelia, {
      level: "contributor",
      everyRole: true,
    });
    // The other owner cannot read the agent's document: the agent stays.
    const changed = await projectMemberLevel(
      ctx(
        project,
        "owner",
        overtakenBy(() =>
          projectMemberRemove(
            { ...ctx(project), publicFetch: noAgentDocument },
            amelia.person,
          ),
        ),
      ),
      amelia.person,
      { level: "reader" },
    );
    expect(changed.exit).toBe(3);
    // Nothing is given, and what this command knows as her agent leaves
    // every container.
    for (const container of [notes, plans]) {
      const of = (fragment: string) =>
        block(sessions.owner.fetch, container, fragment);
      expect(await of("readers")).toEqual([]);
      expect(await of("contributors-append")).toEqual(ofOwner);
      expect(await of("contributors-read")).toEqual(ofOwner);
    }
  });

  test("someone whose agent alone was left is not given a level when both are removed meanwhile", async () => {
    await projectMemberAdd(ctx(project), amelia, {
      level: "contributor",
      everyRole: true,
    });
    await projectMemberRemove(
      { ...ctx(project), publicFetch: noAgentDocument },
      amelia.person,
    );
    expect(await append()).toEqual([...ofOwner, amelia.agent].sort());
    const changed = await projectMemberLevel(
      ctx(
        project,
        "owner",
        overtakenBy(() => projectMemberRemove(ctx(project), amelia.person)),
      ),
      amelia.person,
      { level: "reader" },
    );
    expect(changed.exit).toBe(3);
    expect(await readers()).toEqual([]);
    expect(await append()).toEqual(ofOwner);
  });

  test("a removal made meanwhile is looked for first where the person is named", async () => {
    await projectMemberAdd(ctx(project), amelia, {
      level: "contributor",
      everyRole: true,
    });
    // A container that names only her agent, listed before the other.
    const agentOnly = await memoryContainer(project, "aaa", {
      owners: [accounts.owner.webId],
      contributors: [accounts.owner.webId, lukasAgent, amelia.agent],
    });
    const memory = `${project.kp}memory/`;
    // The other removal leaves the agent, so nothing changes in that one.
    const overtaken = overtakenBy(() =>
      projectMemberRemove(
        { ...ctx(project), publicFetch: noAgentDocument },
        amelia.person,
      ),
    );
    const agentOnlyFirst: typeof fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const response = await overtaken(input, init);
      if (url !== memory || (init?.method ?? "GET") !== "GET") return response;
      await response.body?.cancel();
      return new Response(
        `<${memory}> <http://www.w3.org/ns/ldp#contains> <${agentOnly}>, <${notes}>.`,
        { headers: { "content-type": "text/turtle" } },
      );
    };
    const changed = await projectMemberLevel(
      ctx(project, "owner", agentOnlyFirst),
      amelia.person,
      { level: "reader" },
    );
    expect(changed.exit).toBe(3);
    for (const container of [notes, agentOnly])
      expect(await block(sessions.owner.fetch, container, "readers")).toEqual(
        [],
      );
  });

  test("an owner removed meanwhile gets no level where they were not named before", async () => {
    await projectOwnerAdd(ctx(project), amelia, { everyRole: true });
    // Containers her addition never reached, before and after the one
    // where the other removal is seen.
    const others = [];
    for (const topic of ["aaa", "zzz"])
      others.push(
        await memoryContainer(project, topic, {
          owners: [accounts.owner.webId],
          contributors: [accounts.owner.webId, lukasAgent],
        }),
      );
    const kept = await projectOwnerRemove(
      ctx(
        project,
        "owner",
        overtakenBy(() => projectOwnerRemove(ctx(project), amelia.person, {})),
      ),
      amelia.person,
      { keepAs: "contributor" },
    );
    expect(kept.exit).toBe(3);
    for (const container of [notes, ...others])
      expect(
        await block(sessions.owner.fetch, container, "contributors-append"),
      ).toEqual(ofOwner);
  });

  test("a stopped addition is not completed for someone removed meanwhile", async () => {
    // She is a reader in one container; the other was never reached.
    await projectMemberAdd(ctx(project), amelia, {
      level: "reader",
      everyRole: true,
    });
    const plans = await memoryContainer(project, "zzz", {
      owners: [accounts.owner.webId],
      contributors: [accounts.owner.webId, lukasAgent],
    });
    // The first container needs no change, so only the write to the other
    // one could notice.
    const changed = await projectMemberLevel(
      {
        ...ctx(project),
        // The other owner's removal ends while the agents are looked up.
        publicFetch: beforeFirst(publicWeb, () =>
          projectMemberRemove(ctx(project), amelia.person),
        ),
      },
      amelia.person,
      { level: "reader" },
    );
    expect(changed.exit).toBe(3);
    expect(JSON.stringify(changed.result)).toContain("taken out by another");
    expect(await readers()).toEqual([]);
    expect(await block(sessions.owner.fetch, plans, "readers")).toEqual([]);
  });

  test("an owner in no container who is removed meanwhile is not kept at a level", async () => {
    // As after an owner add that stopped behind the root ACL.
    const plain = await newProjectPod(base, accounts.owner.webId);
    const only = await memoryContainer(plain, "notes", {
      owners: [accounts.owner.webId],
      contributors: [accounts.owner.webId, lukasAgent],
    });
    const stopped: typeof fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      return init?.method === "PUT" && url !== `${plain.root}.acl`
        ? new Response("", { status: 503 })
        : sessions.owner.fetch(input, init);
    };
    await projectOwnerAdd(ctx(plain, "owner", stopped), amelia, {
      everyRole: true,
    });
    let done = false;
    const overtaken: typeof fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!done && init?.method === "PUT" && url === `${plain.root}.acl`) {
        done = true;
        await projectOwnerRemove(ctx(plain), amelia.person, {});
      }
      return sessions.owner.fetch(input, init);
    };
    const kept = await projectOwnerRemove(
      ctx(plain, "owner", overtaken),
      amelia.person,
      { keepAs: "contributor" },
    );
    expect(done).toBe(true);
    expect(kept.exit).toBe(3);
    expect(
      await block(sessions.owner.fetch, only, "contributors-append"),
    ).toEqual(ofOwner);
  });

  test("an owner removed meanwhile is not kept at a level", async () => {
    await projectOwnerAdd(ctx(project), amelia, { everyRole: true });
    const kept = await projectOwnerRemove(
      ctx(
        project,
        "owner",
        overtakenBy(() => projectOwnerRemove(ctx(project), amelia.person, {})),
      ),
      amelia.person,
      { keepAs: "contributor" },
    );
    // The other removal finds her out of the root ACL already and takes
    // her out of the rest.
    expect(kept.exit).toBe(3);
    expect(await block(sessions.owner.fetch, notes, "owners")).toEqual([
      accounts.owner.webId,
    ]);
    expect(await append()).toEqual(ofOwner);
  });

  test("a person is not called unknown without naming the ACLs that cannot be read", async () => {
    const unreadable: typeof fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      return url === `${notes}.acl` && (init?.method ?? "GET") === "GET"
        ? new Response("", { status: 503 })
        : sessions.owner.fetch(input, init);
    };
    for (const command of [
      () =>
        projectOwnerRemove(
          ctx(project, "owner", unreadable),
          amelia.person,
          {},
        ),
      () =>
        projectMemberRemove(ctx(project, "owner", unreadable), amelia.person),
    ])
      await expect(command()).rejects.toMatchObject({
        code: "project-member-unknown",
        message: expect.stringContaining(notes) as string,
      });
  });

  test("an agent's document cannot send show to a service on this machine", async () => {
    const agent = "https://agents.example/local#id";
    const local = "http://127.0.0.1:9/service#me";
    const asked: string[] = [];
    const web = publicWebWith([], {
      [agent]: `<${agent}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${local}>.`,
    });
    await projectMemberAdd(
      ctx(project),
      { person: amelia.person, agent },
      { level: "reader", everyRole: true },
    );
    await projectShow({
      ...ctx(project),
      publicFetch: (input, init) => {
        asked.push(input instanceof Request ? input.url : String(input));
        return web(input, init);
      },
    });
    expect(asked).toContain("https://agents.example/local");
    expect(asked.filter((u) => u.startsWith("http://127.0.0.1:9"))).toEqual([]);
  });

  test("an agent lowered without the profile gains no container", async () => {
    await projectMemberAdd(ctx(project), amelia, {
      level: "contributor",
      everyRole: true,
    });
    // A container the agent is in no block of.
    const plans = await memoryContainer(project, "plans", {
      owners: [accounts.owner.webId],
      contributors: [accounts.owner.webId, lukasAgent, amelia.person],
    });
    const unread = { ...ctx(project), publicFetch: noProfile };
    await projectMemberLevel(unread, amelia.person, { level: "reader" });
    expect(await readers()).toEqual([amelia.person, amelia.agent].sort());
    expect(await block(sessions.owner.fetch, plans, "readers")).toEqual([
      amelia.person,
    ]);
  });

  test("a level is lowered for the agent too when the profile cannot be read", async () => {
    // Otherwise a member could keep the agent's rights by taking their
    // own profile offline.
    const unread = { ...ctx(project), publicFetch: noProfile };
    await projectMemberAdd(ctx(project), amelia, {
      level: "contributor",
      everyRole: true,
    });
    const lowered = await projectMemberLevel(unread, amelia.person, {
      level: "reader",
    });
    expect(lowered.exit).toBe(3);
    expect(await append()).toEqual(ofOwner);
    expect(await readers()).toEqual([amelia.person, amelia.agent].sort());
    await projectMemberRemove(ctx(project), amelia.person);

    await projectOwnerAdd(ctx(project), amelia, { everyRole: true });
    const kept = await projectOwnerRemove(unread, amelia.person, {
      keepAs: "reader",
    });
    expect(kept.exit).toBe(3);
    expect(await append()).toEqual(ofOwner);
    expect(await readers()).toEqual([amelia.person, amelia.agent].sort());
  });

  test("an owner kept at a level keeps the agent when the profile cannot be read", async () => {
    await projectOwnerAdd(ctx(project), amelia, { everyRole: true });
    const removed = await projectOwnerRemove(
      { ...ctx(project), publicFetch: noProfile },
      amelia.person,
      { keepAs: "contributor" },
    );
    expect(removed.exit).toBe(3);
    expect(JSON.stringify(removed.result)).toContain("kp project member level");
    expect(await append()).toEqual(
      [...ofOwner, amelia.person, amelia.agent].sort(),
    );
  });

  test("a server that cannot be reached is not reported as a missing owner", async () => {
    const offline: typeof fetch = () =>
      Promise.reject(new TypeError("fetch failed"));
    expect(await refused(projectShow(ctx(project, "owner", offline)))).toEqual({
      code: "server-unreachable",
      exit: 1,
    });
  });
});
