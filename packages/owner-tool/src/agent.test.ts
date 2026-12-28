// The steps of "Creating an agent" in the person's own Pod
// (specification 1.3, steps 3, 8 and 9; ADR-0005): the agent document,
// the agent in the #agents blocks, and the default agent in the profile.
import { Parser } from "n3";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { signedIn } from "../../../test/signed-in.js";
import {
  agentWebId,
  defaultAgentsOf,
  enterAgent,
  nameDefaultAgent,
  writeAgentDocument,
} from "./agent.js";
import { setUpPod } from "./pod-setup.js";

const base = inject("solidServerUrl");
const accounts = inject("solidAccounts");
type Session = Awaited<ReturnType<typeof signedIn>>;
let member: Session;
let reader: Session;

beforeAll(async () => {
  member = await signedIn(accounts.member);
  reader = await signedIn(accounts.reader);
});
afterAll(async () => {
  await member.close();
  await reader.close();
});

const acl = "http://www.w3.org/ns/auth/acl#";
const kpNs = "https://knowledge-pods.example/vocab#";

async function setUp(): Promise<string> {
  const pod = `${base}member/g-${crypto.randomUUID()}/`;
  const result = await setUpPod(member.fetch, {
    pod,
    owner: accounts.member.webId,
  });
  expect(result.status).toBe("set-up");
  return `${pod}knowledge-pods/`;
}

async function text(session: Session | null, url: string) {
  const response = await (session?.fetch ?? fetch)(url, {
    headers: { accept: "text/turtle" },
  });
  return { status: response.status, body: await response.text() };
}

const agentsOf = (turtle: string, aclUrl: string) =>
  new Parser({ baseIRI: aclUrl })
    .parse(turtle)
    .filter(
      (q) =>
        q.subject.value === `${aclUrl}#agents` &&
        q.predicate.value === `${acl}agent`,
    )
    .map((q) => q.object.value);

test("the agent document holds the three triples, is public to read, and is reused", async () => {
  const kp = await setUp();
  const webId = agentWebId(kp, "default");
  const options = { kp, owner: accounts.member.webId, issuer: base };

  expect(await writeAgentDocument(member.fetch, options)).toEqual({
    status: "created",
  });
  expect(await writeAgentDocument(member.fetch, options)).toEqual({
    status: "existed",
  });

  const { status, body } = await text(null, `${kp}agents/default`);
  expect(status).toBe(200);
  const lines = new Parser({ baseIRI: `${kp}agents/default` })
    .parse(body)
    .map((q) => `${q.subject.value} ${q.predicate.value} ${q.object.value}`)
    .sort();
  expect(lines).toEqual(
    [
      `${webId} http://www.w3.org/1999/02/22-rdf-syntax-ns#type http://www.w3.org/ns/prov#SoftwareAgent`,
      `${webId} http://www.w3.org/ns/prov#actedOnBehalfOf ${accounts.member.webId}`,
      `${webId} http://www.w3.org/ns/solid/terms#oidcIssuer ${base}`,
    ].sort(),
  );
});

test("an agent document that says something else is reported, not overwritten", async () => {
  const kp = await setUp();
  const put = await member.fetch(`${kp}agents/default`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: `<#id> a <http://www.w3.org/ns/prov#SoftwareAgent> .`,
  });
  expect(put.status).toBe(201);

  expect(
    await writeAgentDocument(member.fetch, {
      kp,
      owner: accounts.member.webId,
      issuer: base,
    }),
  ).toEqual({ status: "differs" });
});

test("the agent is entered in the #agents blocks of memory/, settings/ and every topic with readers, once", async () => {
  const kp = await setUp();
  const webId = agentWebId(kp, "default");
  const topic = `${kp}memory/work/`;
  // A topic with a reader has an ACL of its own (specification 1.2).
  const shared = await member.fetch(`${topic}.acl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: [
      `@prefix acl: <${acl}> .`,
      `<#owner> a acl:Authorization ; acl:agent <${accounts.member.webId}> ;`,
      "  acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read, acl:Write, acl:Control .",
      "<#agents> a acl:Authorization ; acl:accessTo <./> ; acl:default <./> ;",
      "  acl:mode acl:Read, acl:Write .",
      `<#individual> a acl:Authorization ; acl:agent <${accounts.reader.webId}> ;`,
      "  acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read .",
    ].join("\n"),
  });
  expect(shared.status).toBe(201);

  expect(await enterAgent(member.fetch, kp, webId)).toEqual({
    status: "entered",
  });
  expect(await enterAgent(member.fetch, kp, webId)).toEqual({
    status: "entered",
  });

  for (const url of [
    `${kp}memory/.acl`,
    `${kp}settings/.acl`,
    `${topic}.acl`,
  ]) {
    const { body } = await text(member, url);
    expect(agentsOf(body, url), url).toEqual([webId]);
  }
  // A topic without readers keeps inheriting memory/.acl.
  expect((await text(member, `${kp}memory/health/.acl`)).status).toBe(404);
});

test("the profile names the default agent once, and another default agent is reported", async () => {
  // The reader's profile, which no other test changes.
  const profile = accounts.reader.webId.replace(/#.*$/, "");
  const agent = `${base}reader/knowledge-pods/agents/default#id`;
  const other = `${base}reader/knowledge-pods/agents/other#id`;
  const named = async () =>
    new Parser({ baseIRI: profile })
      .parse((await text(null, profile)).body)
      .filter(
        (q) =>
          q.subject.value === accounts.reader.webId &&
          q.predicate.value === `${kpNs}defaultAgent`,
      )
      .map((q) => q.object.value);
  try {
    expect(
      await nameDefaultAgent(reader.fetch, accounts.reader.webId, agent),
    ).toEqual({ status: "named" });
    expect(
      await nameDefaultAgent(reader.fetch, accounts.reader.webId, agent),
    ).toEqual({ status: "named" });
    expect(await named()).toEqual([agent]);

    expect(
      await nameDefaultAgent(reader.fetch, accounts.reader.webId, other),
    ).toEqual({ status: "other-default", agent });
    expect(await named()).toEqual([agent]);
  } finally {
    // Leave the profile as it was.
    const response = await reader.fetch(profile, {
      method: "PATCH",
      headers: { "content-type": "text/n3" },
      body: `@prefix solid: <http://www.w3.org/ns/solid/terms#>.
_:p a solid:InsertDeletePatch; solid:deletes { <${accounts.reader.webId}> <${kpNs}defaultAgent> <${agent}>. }.`,
    });
    await response.body?.cancel();
  }
});

test.each([
  ["memory/", "acl:Read, acl:Write, acl:Control"],
  ["settings/", "acl:Read, acl:Write"],
])(
  "an #agents block in %s that grants %s is not widened by an agent",
  async (folder, modes) => {
    // ADR-0005: agents read and write memory/, read settings/, never
    // control; an ACL that existed may say otherwise (kp init reports
    // it only).
    const kp = await setUp();
    const url = `${kp}${folder}.acl`;
    const current = await text(member, url);
    const wider = current.body.replace(
      /(<#agents>[\s\S]*?acl:mode )[^.;]*/,
      `$1${modes}`,
    );
    expect(wider).not.toBe(current.body);
    const put = await member.fetch(url, {
      method: "PUT",
      headers: { "content-type": "text/turtle" },
      body: wider,
    });
    await put.body?.cancel();
    expect(put.ok).toBe(true);

    expect(
      await enterAgent(member.fetch, kp, agentWebId(kp, "default")),
    ).toEqual({ status: "agents-block-differs", at: url });
    expect(agentsOf((await text(member, url)).body, url)).toEqual([]);
  },
);

test("an agent listed to be replaced is taken out of the profile also when the right one stands next to it", async () => {
  const { webId } = accounts.reader;
  const agent = `${base}reader/a/knowledge-pods/agents/default#id`;
  const other = `${base}reader/b/knowledge-pods/agents/default#id`;
  const patch = async (verb: "inserts" | "deletes", ...agents: string[]) => {
    const response = await reader.fetch(webId.replace(/#.*$/, ""), {
      method: "PATCH",
      headers: { "content-type": "text/n3" },
      body: `@prefix solid: <http://www.w3.org/ns/solid/terms#>.
_:p a solid:InsertDeletePatch; solid:${verb} { ${agents.map((a) => `<${webId}> <${kpNs}defaultAgent> <${a}>.`).join(" ")} }.`,
    });
    await response.body?.cancel();
    expect(response.ok).toBe(true);
  };
  await patch("inserts", agent, other);
  let left: string[] = [agent, other];
  try {
    expect(
      await nameDefaultAgent(reader.fetch, webId, agent, { replace: [other] }),
    ).toEqual({ status: "named" });
    const named = await defaultAgentsOf(reader.fetch, webId);
    if (!Array.isArray(named)) throw new Error(named.status);
    left = named;
    expect(named).toEqual([agent]);
  } finally {
    await patch("deletes", ...left);
  }
});

test("a profile that names two default agents names no single one", async () => {
  const profile = accounts.reader.webId.replace(/#.*$/, "");
  const agent = `${base}reader/knowledge-pods/agents/default#id`;
  const other = `${base}reader/knowledge-pods/agents/other#id`;
  const patch = (verb: "inserts" | "deletes") =>
    reader.fetch(profile, {
      method: "PATCH",
      headers: { "content-type": "text/n3" },
      body: `@prefix solid: <http://www.w3.org/ns/solid/terms#>.
_:p a solid:InsertDeletePatch; solid:${verb} { <${accounts.reader.webId}> <${kpNs}defaultAgent> <${agent}>, <${other}>. }.`,
    });
  await (await patch("inserts")).body?.cancel();
  try {
    expect(
      await nameDefaultAgent(reader.fetch, accounts.reader.webId, agent),
    ).toEqual({ status: "other-default", agent: other });
    // Not an agent's address (specification 1.3, "Addresses"): never
    // taken out of the profile, also when it is listed.
    expect(
      await nameDefaultAgent(reader.fetch, accounts.reader.webId, agent, {
        replace: [other],
      }),
    ).toEqual({ status: "other-default", agent: other });
  } finally {
    await (await patch("deletes")).body?.cancel();
  }
});

test.each([
  ["everyone as a class", "acl:agentClass <http://xmlns.com/foaf/0.1/Agent> ;"],
  ["an origin", "acl:origin <https://app.example> ;"],
  ["a group", "acl:agentGroup <https://pod.example/groups#team> ;"],
])(
  "an #agents block in memory/ that also names %s is not widened by an agent",
  async (_, extra) => {
    const kp = await setUp();
    const url = `${kp}memory/.acl`;
    const body = [
      `@prefix acl: <${acl}> .`,
      `<#owner> a acl:Authorization ; acl:agent <${accounts.member.webId}> ;`,
      "  acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read, acl:Write, acl:Control .",
      `<#agents> a acl:Authorization ; ${extra}`,
      "  acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read, acl:Write .",
    ].join("\n");
    const put = await member.fetch(url, {
      method: "PUT",
      headers: { "content-type": "text/turtle" },
      body,
    });
    await put.body?.cancel();
    expect(put.ok).toBe(true);

    expect(
      await enterAgent(member.fetch, kp, agentWebId(kp, "default")),
    ).toEqual({ status: "agents-block-differs", at: url });
  },
);

test("an #agents block that governs another container is not used", async () => {
  const kp = await setUp();
  const url = `${kp}memory/.acl`;
  const body = [
    `@prefix acl: <${acl}> .`,
    `<#owner> a acl:Authorization ; acl:agent <${accounts.member.webId}> ;`,
    "  acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read, acl:Write, acl:Control .",
    "<#agents> a acl:Authorization ; acl:accessTo <../> ; acl:default <../> ;",
    "  acl:mode acl:Read, acl:Write .",
  ].join("\n");
  const put = await member.fetch(url, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body,
  });
  await put.body?.cancel();
  expect(put.ok).toBe(true);

  expect(await enterAgent(member.fetch, kp, agentWebId(kp, "default"))).toEqual(
    { status: "agents-block-differs", at: url },
  );
});

test.each([
  ["a bare question mark", "https://pod.example/julia/knowledge-pods/?"],
  ["a bare hash", "https://pod.example/julia/knowledge-pods/#"],
  ["a query", "https://pod.example/julia/knowledge-pods/?a=b"],
  ["another last segment", "https://pod.example/julia/other/"],
])("an app folder with %s is refused", (_, kp) => {
  expect(() => agentWebId(kp, "default")).toThrow(TypeError);
});
