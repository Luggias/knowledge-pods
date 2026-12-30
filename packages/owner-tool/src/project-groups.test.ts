// The shared groups of a Project Pod (task P.3; specification "Shared
// groups of a Project Pod") against the local Community Solid Server: a
// contributor group gets two blocks and a reader group one; an addition
// writes the group document first and a removal the blocks first; and a
// stop after each write leaves too few readers, never too many.
import { Parser, type Quad } from "n3";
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
import { readGroupAt, withoutMember, writeGroupAt } from "./groups.js";
import {
  projectMemberAdd,
  projectMemberLevel,
  projectMemberRemove,
  projectOwnerAdd,
  projectOwnerRemove,
  projectShow,
  type ProjectContext,
} from "./project.js";
import {
  projectGroupAdd,
  projectGroupJoin,
  projectGroupLeave,
  projectGroupLevel,
  projectGroupMemberAdd,
  projectGroupMemberRemove,
  projectGroupRemove,
} from "./project-groups.js";

const base = inject("solidServerUrl");
const accounts = inject("solidAccounts");
const agents = inject("solidAgents");
const acl = "http://www.w3.org/ns/auth/acl#";
const rdfs = "http://www.w3.org/2000/01/rdf-schema#";

type Session = Awaited<ReturnType<typeof signedIn>>;
const sessions: Record<string, Session> = {};
beforeAll(async () => {
  sessions.owner = await signedIn(accounts.owner);
  sessions.readerAgent = await signedIn(agents.reader);
});
afterAll(async () => {
  for (const s of Object.values(sessions)) await s.close();
});

const amelia = { person: accounts.reader.webId, agent: agents.reader.webId };
const web = publicWebWith([
  [amelia.person, amelia.agent],
  [accounts.owner.webId, agents.owner.webId],
]);

function ctx(project: TestProject, fetchFn?: typeof fetch): ProjectContext {
  return {
    fetch: fetchFn ?? sessions.owner.fetch,
    publicFetch: web,
    person: accounts.owner.webId,
    project: project.root,
    report: () => {},
    ownPod: `${base}owner/`,
  };
}

async function refused(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof CommandError) return error.code;
    throw error;
  }
  throw new Error("not refused");
}

async function aclOf(
  resource: string,
): Promise<{ url: string; quads: Quad[] }> {
  const url = `${resource}.acl`;
  const response = await sessions.owner.fetch(url, {
    headers: { accept: "text/turtle" },
  });
  expect(response.status).toBe(200);
  return {
    url,
    quads: new Parser({ baseIRI: url }).parse(await response.text()),
  };
}

// The blocks naming a group document, each with its modes, whether it is
// inherited, and its agents.
async function blocksOf(resource: string, iri: string) {
  const { quads } = await aclOf(resource);
  const subjects = quads
    .filter(
      (q) => q.predicate.value === `${rdfs}seeAlso` && q.object.value === iri,
    )
    .map((q) => q.subject.value);
  const of = (s: string, p: string) =>
    quads
      .filter((q) => q.subject.value === s && q.predicate.value === p)
      .map((q) => q.object.value)
      .sort();
  return subjects.sort().map((s) => ({
    fragment: s.slice(s.indexOf("#") + 1),
    modes: of(s, `${acl}mode`).map((m) => m.slice(acl.length)),
    inherited: of(s, `${acl}default`).length > 0,
    agents: of(s, `${acl}agent`),
  }));
}

const both = [amelia.person, amelia.agent].sort();

describe("shared groups of a Project Pod", () => {
  let project: TestProject;
  let notes: string;
  let plans: string;
  let backend: string;
  beforeEach(async () => {
    project = await newProjectPod(base, accounts.owner.webId);
    const access = {
      owners: [accounts.owner.webId],
      contributors: [accounts.owner.webId, agents.owner.webId],
    };
    notes = await memoryContainer(project, "notes", access);
    plans = await memoryContainer(project, "plans", access);
    backend = `${project.kp}groups/backend.ttl#group`;
    expect(
      (await projectGroupAdd(ctx(project), "backend", "Backend")).result,
    ).toMatchObject({ status: "added", iri: backend });
  });

  test("a contributor group gets two blocks, a reader group one", async () => {
    // Its ACL names the owners in #pod-owners, and an owner added later.
    const groupAcl = await aclOf(`${project.kp}groups/backend.ttl`);
    expect(
      groupAcl.quads
        .filter(
          (q) =>
            q.subject.value === `${groupAcl.url}#pod-owners` &&
            q.predicate.value === `${acl}agent`,
        )
        .map((q) => q.object.value),
    ).toEqual([accounts.owner.webId]);

    await projectGroupMemberAdd(ctx(project), "backend", amelia, {
      everyRole: true,
    });
    const joined = await projectGroupJoin(ctx(project), backend, {
      level: "contributor",
    });
    expect(joined).toMatchObject({
      exit: 0,
      result: { level: "contributor", containers: 2 },
    });
    for (const c of [notes, plans])
      expect(await blocksOf(c, backend)).toEqual([
        {
          fragment: "group-backend-append",
          modes: ["Append"],
          inherited: false,
          agents: both,
        },
        {
          fragment: "group-backend-read",
          modes: ["Read"],
          inherited: true,
          agents: both,
        },
      ]);
    // Through the group her agent adds an item.
    const posted = await sessions.readerAgent.fetch(notes, {
      method: "POST",
      headers: { "content-type": "text/turtle", slug: "via-group" },
      body: '<#it> <https://knowledge-pods.example/vocab#id> "via-group".',
    });
    expect(posted.status).toBe(201);

    // A reader group: one block.
    await projectGroupAdd(ctx(project), "design", "Design");
    const design = `${project.kp}groups/design.ttl#group`;
    await projectGroupJoin(ctx(project), design, { level: "reader" });
    expect(await blocksOf(notes, design)).toEqual([
      {
        fragment: "group-design",
        modes: ["Read"],
        inherited: true,
        agents: [],
      },
    ]);

    // Lowered, the contributor group has one block, and her agent can
    // no longer add.
    await projectGroupLevel(ctx(project), backend, { level: "reader" });
    expect(await blocksOf(notes, backend)).toEqual([
      {
        fragment: "group-backend",
        modes: ["Read"],
        inherited: true,
        agents: both,
      },
    ]);
    const refusedPost = await sessions.readerAgent.fetch(notes, {
      method: "POST",
      headers: { "content-type": "text/turtle" },
      body: '<#it> <https://knowledge-pods.example/vocab#id> "no".',
    });
    expect(refusedPost.status).toBe(403);

    // The show lists both groups with their levels and members.
    expect((await projectShow(ctx(project))).result).toMatchObject({
      groups: [
        { id: "backend", level: "reader", members: [amelia.person] },
        { id: "design", level: "reader", members: [] },
      ],
    });

    // A group that is a member cannot be removed; after leave it can.
    expect(await refused(projectGroupRemove(ctx(project), "backend"))).toBe(
      "group-has-topics",
    );
    await projectGroupLeave(ctx(project), backend);
    expect(await blocksOf(notes, backend)).toEqual([]);
    expect((await projectGroupRemove(ctx(project), "backend")).exit).toBe(0);
    expect(
      (
        await readGroupAt(
          sessions.owner.fetch,
          backend.replace("#group", ""),
          "backend",
        )
      ).status,
    ).toBe("none");

    // An owner added later is in #pod-owners of the group documents.
    await projectOwnerAdd(ctx(project), amelia, { everyRole: true });
    const designAcl = await aclOf(`${project.kp}groups/design.ttl`);
    expect(
      designAcl.quads
        .filter(
          (q) =>
            q.subject.value === `${designAcl.url}#pod-owners` &&
            q.predicate.value === `${acl}agent`,
        )
        .map((q) => q.object.value)
        .sort(),
    ).toEqual([accounts.owner.webId, amelia.person].sort());
  });

  test("refusals: a group as owner, a group of another Pod, a name taken", async () => {
    expect(
      await refused(
        projectGroupJoin(ctx(project), backend, { level: "owner" }),
      ),
    ).toBe("project-group-owner");
    expect(
      await refused(
        projectGroupJoin(
          ctx(project),
          "https://org.example/acme/knowledge-pods/groups/backend.ttl#group",
          {
            level: "reader",
          },
        ),
      ),
    ).toBe("org-groups-later");
    expect(
      await refused(
        projectGroupJoin(
          ctx(project),
          `${base}owner/knowledge-pods/owner/groups/team.ttl#group`,
          {
            level: "reader",
          },
        ),
      ),
    ).toBe("group-not-shared");
    expect(
      await refused(projectGroupAdd(ctx(project), "other", " backend ")),
    ).toBe("group-name-taken");
    expect(
      await refused(projectGroupAdd(ctx(project), "backend", "Another")),
    ).toBe("group-exists");
  });

  test("a group is not removed while the ACL of a memory container cannot be read", async () => {
    await projectGroupJoin(ctx(project), backend, { level: "reader" });
    // The ACL of notes, which names the group, cannot be read.
    const blind: typeof fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url === `${notes}.acl`) return new Response(null, { status: 500 });
      return sessions.owner.fetch(input, init);
    };
    // Plans does not name the group any more.
    await projectGroupLeave(ctx(project), backend);
    await projectGroupJoin(ctx(project, blind), backend, {
      level: "reader",
    }).catch(() => undefined);
    expect(await blocksOf(plans, backend)).toHaveLength(1);
    await projectGroupLeave(ctx(project, blind), backend).catch(
      () => undefined,
    );
    expect(await blocksOf(plans, backend)).toEqual([]);
    expect(
      await refused(projectGroupRemove(ctx(project, blind), "backend")),
    ).toBe("group-has-topics");
    expect(
      (
        await readGroupAt(
          sessions.owner.fetch,
          backend.replace("#group", ""),
          "backend",
        )
      ).status,
    ).toBe("ok");
  });

  test("a removal run again names the memory container it could not read", async () => {
    await projectGroupMemberAdd(ctx(project), "backend", amelia, {
      everyRole: true,
    });
    await projectGroupJoin(ctx(project), backend, { level: "reader" });
    const unreadable: typeof fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      return url === `${notes}.acl`
        ? Promise.resolve(new Response(null, { status: 500 }))
        : sessions.owner.fetch(input, init);
    };
    const remove = (fetchFn?: typeof fetch) =>
      projectGroupMemberRemove(ctx(project, fetchFn), "backend", amelia.person);
    const first = await remove(unreadable);
    expect(first.exit).toBe(3);
    expect(JSON.stringify(first.result)).toContain(notes);
    // Still in the block there, so "no member" alone would mislead.
    await expect(remove(unreadable)).rejects.toMatchObject({
      code: "project-member-unknown",
      message: expect.stringContaining(notes) as string,
    });
    const agentsThere = async () =>
      (await aclOf(notes)).quads
        .filter((q) => q.predicate.value === `${acl}agent`)
        .map((q) => q.object.value);
    expect(await agentsThere()).toContain(amelia.person);
    // The next command that can read it takes the person out.
    await projectGroupAdd(ctx(project), "design", "Design");
    expect(await agentsThere()).not.toContain(amelia.person);
    expect(await agentsThere()).not.toContain(amelia.agent);
  });

  test("two noes in one run take both people out of the group document", async () => {
    await projectGroupJoin(ctx(project), backend, { level: "reader" });
    const kim = accounts.member.webId;
    const kimAgent = "https://agents.example/kim#id";
    const both2 = publicWebWith(
      [
        [amelia.person, amelia.agent],
        [kim, kimAgent],
      ],
      {
        [kimAgent]: `<${kimAgent}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${kim}>.`,
      },
    );
    const withKim = (f?: typeof fetch) => ({
      ...ctx(project, f),
      publicFetch: both2,
    });
    // Two additions that stopped after the group document was written.
    const stopAfterDoc: typeof fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (init?.method === "PUT" && url.endsWith(".acl"))
        throw new Error("stopped");
      return sessions.owner.fetch(input, init);
    };
    await projectGroupMemberAdd(withKim(stopAfterDoc), "backend", amelia, {
      everyRole: true,
    }).catch(() => undefined);
    // Kim's addition stopped the same way: in the document, no block.
    const read = await readGroupAt(
      sessions.owner.fetch,
      backend.replace("#group", ""),
      "backend",
    );
    if (read.status !== "ok" || read.etag === null)
      throw new Error(read.status);
    expect(
      (
        await writeGroupAt(
          sessions.owner.fetch,
          backend.replace("#group", ""),
          { ...read.group, members: [...read.group.members, kim, kimAgent] },
          { etag: read.etag },
        )
      ).status,
    ).toBe("written");
    const doc = () =>
      readGroupAt(
        sessions.owner.fetch,
        backend.replace("#group", ""),
        "backend",
      );
    expect((await doc()).status === "ok" && (await doc())).toMatchObject({
      group: { members: [...both, kim, kimAgent].sort() },
    });
    const shown = await projectShow(withKim(), {
      ask: () => Promise.resolve(false),
    });
    expect(shown.exit).toBe(0);
    expect(await doc()).toMatchObject({ group: { members: [] } });
    expect(await blocksOf(notes, backend)).toEqual([
      {
        fragment: "group-backend",
        modes: ["Read"],
        inherited: true,
        agents: [],
      },
    ]);
  });

  test("an addition that stopped holds up no command that only takes away", async () => {
    const kim = accounts.member.webId;
    const kimAgent = "https://agents.example/kim#id";
    const rea = "https://people.example/rea#me";
    const reaAgent = "https://agents.example/rea#id";
    const actsFor = (agent: string, person: string) =>
      `<${agent}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${person}>.`;
    const publicFetch = publicWebWith(
      [
        [amelia.person, amelia.agent],
        [accounts.owner.webId, agents.owner.webId],
        [kim, kimAgent],
      ],
      {
        [kimAgent]: actsFor(kimAgent, kim),
        [rea]: `<${rea}> <https://knowledge-pods.example/vocab#defaultAgent> <${reaAgent}>.`,
        [reaAgent]: actsFor(reaAgent, rea),
      },
    );
    const own = (f?: typeof fetch) => ({ ...ctx(project, f), publicFetch });
    const design = `${project.kp}groups/design.ttl#group`;
    await projectGroupJoin(own(), backend, { level: "reader" });
    await projectGroupAdd(own(), "design", "Design");
    await projectGroupJoin(own(), design, { level: "reader" });
    const kimBoth = { person: kim, agent: kimAgent };
    const everyRole = { everyRole: true };
    await projectGroupMemberAdd(own(), "design", kimBoth, everyRole);
    await projectMemberAdd(own(), kimBoth, {
      level: "contributor",
      everyRole: true,
    });
    await projectOwnerAdd(own(), { person: rea, agent: reaAgent }, everyRole);

    // Amelia's addition to backend stops after the group document.
    const stopAfterDoc: typeof fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (init?.method === "PUT" && url.endsWith(".acl"))
        throw new Error("stopped");
      return sessions.owner.fetch(input, init);
    };
    await projectGroupMemberAdd(
      own(stopAfterDoc),
      "backend",
      amelia,
      everyRole,
    ).catch(() => undefined);
    const open = {
      exit: 3,
      result: {
        notInEffect: [],
        openAdditions: [
          {
            group: "backend",
            person: amelia.person,
            containers: [notes, plans],
          },
        ],
      },
    };
    const named = async () =>
      (await aclOf(notes)).quads
        .filter((q) => q.predicate.value === `${acl}agent`)
        .map((q) => [
          q.subject.value.slice(q.subject.value.indexOf("#") + 1),
          q.object.value,
        ]);
    const blocksNaming = async (webId: string) =>
      (await named())
        .filter(([, w]) => w === webId)
        .map(([f]) => f)
        .sort();

    // Lowering asks nobody, with a terminal either.
    const never = () => Promise.reject(new Error("asked"));
    expect(
      await projectMemberLevel(own(), kim, { level: "reader" }, { ask: never }),
    ).toMatchObject(open);
    expect(await blocksNaming(kim)).toEqual(["group-design", "readers"]);
    // Raising is no removal: it stops before it changes anything.
    expect(
      await refused(projectMemberLevel(own(), kim, { level: "contributor" })),
    ).toBe("decision-needed");
    expect(await blocksNaming(kim)).toEqual(["group-design", "readers"]);

    expect(await projectMemberRemove(own(), kim)).toMatchObject(open);
    expect(await blocksNaming(kim)).toEqual(["group-design"]);
    expect(await projectGroupMemberRemove(own(), "design", kim)).toMatchObject(
      open,
    );
    expect(await blocksNaming(kim)).toEqual([]);
    expect(await projectGroupLeave(own(), design)).toMatchObject(open);
    expect(await blocksOf(notes, design)).toEqual([]);
    const lines: string[] = [];
    expect(
      await projectOwnerRemove(
        { ...own(), report: (line) => lines.push(line) },
        rea,
        {},
      ),
    ).toMatchObject(open);
    expect(await blocksNaming(rea)).toEqual([]);
    // The report names the commands that settle the addition.
    expect(lines.join("\n")).toContain("kp project group member add backend");
    expect(lines.join("\n")).toContain(
      "kp project group member remove backend",
    );

    // Amelia's addition is still open: in the document, in no block.
    expect(await blocksNaming(amelia.person)).toEqual([]);
    expect(
      await readGroupAt(
        sessions.owner.fetch,
        backend.replace("#group", ""),
        "backend",
      ),
    ).toMatchObject({ group: { members: both } });
    expect(await refused(projectShow(own()))).toBe("decision-needed");
  });

  // The owner's fetch, with every matching write refused by 503.
  const failingPut =
    (matches: (url: string) => boolean): typeof fetch =>
    async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (init?.method === "PUT" && matches(url))
        return new Response("", { status: 503 });
      return sessions.owner.fetch(input, init);
    };

  test("group add run again completes a stopped one and reports nothing missing", async () => {
    const add = (fetchFn?: typeof fetch) =>
      projectGroupAdd(ctx(project, fetchFn), "design", "Design");
    const stopped = await add(failingPut((u) => u.endsWith("/design.ttl.acl")));
    expect(stopped.exit).toBe(3);
    const again = await add();
    expect(again.result).toMatchObject({ status: "added", group: "design" });
    expect(again.exit).toBe(0);
    expect(await refused(add())).toBe("group-exists");
  });

  test("group add names the memory container a no could not reach", async () => {
    await projectGroupJoin(ctx(project), backend, { level: "reader" });
    // An addition that stopped after it reached plans.
    await projectGroupMemberAdd(
      ctx(
        project,
        failingPut((u) => u === `${notes}.acl`),
      ),
      "backend",
      amelia,
      { everyRole: true },
    );
    const added = await projectGroupAdd(
      ctx(project, (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        return url === `${plans}.acl`
          ? Promise.resolve(new Response(null, { status: 500 }))
          : sessions.owner.fetch(input, init);
      }),
      "design",
      "Design",
      { ask: () => Promise.resolve(false) },
    );
    // The no took them out where it could; plans still names them.
    expect((await blocksOf(plans, backend))[0]?.agents).toContain(
      amelia.person,
    );
    expect(added.exit).toBe(3);
    expect(JSON.stringify(added.result)).toContain(plans);
  });

  test("a no holds for the join it was asked in, though the document still lists the person", async () => {
    await projectGroupJoin(ctx(project), backend, { level: "contributor" });
    await projectGroupMemberAdd(
      ctx(
        project,
        failingPut((u) => u.endsWith(".acl")),
      ),
      "backend",
      amelia,
      { everyRole: true },
    );
    // The no cannot take her out of the document: that write fails.
    const joined = await projectGroupJoin(
      ctx(
        project,
        failingPut((u) => u.endsWith("/backend.ttl")),
      ),
      backend,
      { level: "contributor" },
      { ask: () => Promise.resolve(false) },
    );
    expect(joined.exit).toBe(3);
    for (const container of [notes, plans])
      for (const b of await blocksOf(container, backend))
        expect(b.agents).toEqual([]);
  });

  test("a no holds for the level change it was asked in, though a block still names the person", async () => {
    await projectGroupJoin(ctx(project), backend, { level: "reader" });
    // Her addition reaches the first container only.
    await projectGroupMemberAdd(
      ctx(
        project,
        failingPut((u) => u === `${plans}.acl`),
      ),
      "backend",
      amelia,
      { everyRole: true },
    );
    // The first write to that container, which would take her out, fails.
    let failed = false;
    const once = failingPut((u) => {
      if (failed || u !== `${notes}.acl`) return false;
      failed = true;
      return true;
    });
    const raised = await projectGroupLevel(
      ctx(project, once),
      backend,
      { level: "contributor" },
      { ask: () => Promise.resolve(false) },
    );
    expect(failed).toBe(true);
    expect(raised.exit).toBe(3);
    for (const container of [notes, plans])
      for (const b of await blocksOf(container, backend))
        expect(b.agents).toEqual([]);
  });

  test("a level change names the containers the group is missing from", async () => {
    await projectGroupJoin(
      ctx(
        project,
        failingPut((u) => u === `${plans}.acl`),
      ),
      backend,
      { level: "reader" },
    );
    const raised = await projectGroupLevel(ctx(project), backend, {
      level: "contributor",
    });
    expect(raised.exit).toBe(3);
    expect(JSON.stringify(raised.result)).toContain(plans);
    // Joining at that level completes it.
    expect(
      (await projectGroupJoin(ctx(project), backend, { level: "contributor" }))
        .exit,
    ).toBe(0);
    expect(await blocksOf(plans, backend)).toHaveLength(2);
  });

  test("member add writes the tie of an agent the document lists without it", async () => {
    const doc = backend.replace("#group", "");
    const read = await readGroupAt(sessions.owner.fetch, doc, "backend");
    if (read.status !== "ok" || read.etag === null) throw new Error("group");
    await writeGroupAt(
      sessions.owner.fetch,
      doc,
      { ...read.group, members: both, actsFor: {} },
      { etag: read.etag },
    );
    await projectGroupMemberAdd(ctx(project), "backend", amelia, {
      everyRole: true,
    });
    expect(
      await readGroupAt(sessions.owner.fetch, doc, "backend"),
    ).toMatchObject({ group: { actsFor: { [amelia.agent]: amelia.person } } });
  });

  test("a group that leaves takes its own open addition with it", async () => {
    await projectGroupJoin(ctx(project), backend, { level: "reader" });
    await projectGroupMemberAdd(
      ctx(
        project,
        failingPut((u) => u.endsWith(".acl")),
      ),
      "backend",
      amelia,
      { everyRole: true },
    );
    expect(await projectGroupLeave(ctx(project), backend)).toMatchObject({
      exit: 0,
      result: { openAdditions: [] },
    });
  });

  test("leaving with a group that is no member is refused", async () => {
    const typo = `${project.kp}groups/backned.ttl#group`;
    expect(await refused(projectGroupLeave(ctx(project), typo))).toBe(
      "project-member-unknown",
    );
    expect(await refused(projectGroupLeave(ctx(project), backend))).toBe(
      "project-member-unknown",
    );
  });

  test("a removal from a group that the run cannot write is reported", async () => {
    await projectGroupJoin(ctx(project), backend, { level: "reader" });
    await projectGroupMemberAdd(ctx(project), "backend", amelia, {
      everyRole: true,
    });
    // Another client took her out of the document only.
    const doc = backend.replace("#group", "");
    const read = await readGroupAt(sessions.owner.fetch, doc, "backend");
    if (read.status !== "ok" || read.etag === null) throw new Error("group");
    await writeGroupAt(
      sessions.owner.fetch,
      doc,
      withoutMember(read.group, amelia.person),
      { etag: read.etag },
    );
    const lines: string[] = [];
    const shown = await projectShow({
      ...ctx(
        project,
        failingPut((u) => u.endsWith(".acl")),
      ),
      report: (line) => lines.push(line),
    });
    expect(shown.exit).toBe(3);
    expect(lines.join("\n")).toContain("a removal from a group");
  });

  test("a group joined before there is a memory container is told so", async () => {
    const empty = await newProjectPod(base, accounts.owner.webId);
    await projectGroupAdd(ctx(empty), "team", "Team");
    const lines: string[] = [];
    await projectGroupJoin(
      { ...ctx(empty), report: (line) => lines.push(line) },
      `${empty.kp}groups/team.ttl#group`,
      { level: "reader" },
    );
    expect(lines.join("\n")).toContain("no memory container yet");
  });

  test("the blocks of a group whose document is gone can still be taken out", async () => {
    await projectGroupMemberAdd(ctx(project), "backend", amelia, {
      everyRole: true,
    });
    await projectGroupJoin(ctx(project), backend, { level: "contributor" });
    // The document is deleted by hand, or by a remove that raced a join.
    const head = await sessions.owner.fetch(backend.replace("#group", ""), {
      method: "HEAD",
    });
    expect(
      (
        await sessions.owner.fetch(backend.replace("#group", ""), {
          method: "DELETE",
          headers: { "if-match": head.headers.get("etag") ?? "*" },
        })
      ).ok,
    ).toBe(true);
    expect(await blocksOf(notes, backend)).toHaveLength(2);
    expect((await projectGroupLeave(ctx(project), backend)).exit).toBe(0);
    for (const c of [notes, plans])
      expect(await blocksOf(c, backend)).toEqual([]);
  });

  test("an addition writes the group document first, a removal the blocks first", async () => {
    await projectGroupJoin(ctx(project), backend, { level: "contributor" });
    const writes: string[] = [];
    const recording: typeof fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (init?.method === "PUT") writes.push(url.slice(project.kp.length));
      return sessions.owner.fetch(input, init);
    };
    await projectGroupMemberAdd(ctx(project, recording), "backend", amelia, {
      everyRole: true,
    });
    expect(writes).toEqual([
      "groups/backend.ttl",
      "memory/notes/.acl",
      "memory/plans/.acl",
    ]);
    writes.length = 0;
    await projectGroupMemberRemove(
      ctx(project, recording),
      "backend",
      amelia.person,
    );
    expect(writes).toEqual([
      "memory/notes/.acl",
      "memory/plans/.acl",
      "groups/backend.ttl",
    ]);
  });

  test("a stop after each write leaves too few readers, never too many", async () => {
    await projectGroupJoin(ctx(project), backend, { level: "contributor" });
    // Every WebID in a block of the group is listed in its document.
    const neverTooMany = async () => {
      const doc = await readGroupAt(
        sessions.owner.fetch,
        backend.replace("#group", ""),
        "backend",
      );
      const listed = doc.status === "ok" ? doc.group.members : [];
      for (const c of [notes, plans])
        for (const b of await blocksOf(c, backend))
          for (const w of b.agents) expect(listed).toContain(w);
      return listed;
    };
    // A process that ends right after its n-th write: from then on no
    // request reaches the server.
    const stopAfter = (n: number): typeof fetch => {
      let writes = 0;
      return async (input, init) => {
        if (writes >= n) throw new Error("stopped");
        const response = await sessions.owner.fetch(input, init);
        if (init?.method === "PUT" || init?.method === "DELETE") writes++;
        return response;
      };
    };
    for (const n of [1, 2]) {
      await projectGroupMemberAdd(
        ctx(project, stopAfter(n)),
        "backend",
        amelia,
        { everyRole: true },
      ).catch(() => undefined);
      expect(await neverTooMany()).toEqual(both);
      // Another command asks about the addition that stopped; without a
      // terminal it exits 2 and names the two commands.
      const asked = await projectShow(ctx(project)).catch((e: unknown) => e);
      expect(asked).toMatchObject({ code: "decision-needed", exit: 2 });
      expect((asked as Error).message).toContain(
        "kp project group member remove backend",
      );
      // Run again, the addition is completed.
      expect(
        (
          await projectGroupMemberAdd(ctx(project), "backend", amelia, {
            everyRole: true,
          })
        ).exit,
      ).toBe(0);
      for (const c of [notes, plans])
        for (const b of await blocksOf(c, backend))
          expect(b.agents).toEqual(both);
      await projectGroupMemberRemove(ctx(project), "backend", amelia.person);
    }
    await projectGroupMemberAdd(ctx(project), "backend", amelia, {
      everyRole: true,
    });
    for (const n of [1, 2]) {
      await projectGroupMemberRemove(
        ctx(project, stopAfter(n)),
        "backend",
        amelia.person,
      ).catch(() => undefined);
      expect(await neverTooMany()).toEqual(both);
      expect(
        (await projectGroupMemberRemove(ctx(project), "backend", amelia.person))
          .exit,
      ).toBe(0);
      expect(await neverTooMany()).toEqual([]);
      for (const c of [notes, plans])
        for (const b of await blocksOf(c, backend))
          expect(b.agents).toEqual([]);
      await projectGroupMemberAdd(ctx(project), "backend", amelia, {
        everyRole: true,
      });
    }
    // A no to the addition that stopped takes her out of the group.
    await projectGroupMemberRemove(ctx(project), "backend", amelia.person);
    await projectGroupMemberAdd(ctx(project, stopAfter(1)), "backend", amelia, {
      everyRole: true,
    }).catch(() => undefined);
    await projectShow(ctx(project), { ask: () => Promise.resolve(false) });
    expect(await neverTooMany()).toEqual([]);
  });
});
