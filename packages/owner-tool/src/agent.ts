// The steps of "Creating an agent" in the person's own Pod
// (specification 1.3; ADR-0005): the agent document (step 3), the agent
// in the #agents blocks of the ACLs (step 8) and, for the default agent,
// `kp:defaultAgent` in the profile (step 9). Signed in as the person;
// the account steps are in account.ts, the credentials file belongs to
// the entry package.
import {
  aclAddress,
  appFolder,
  webId as checkedWebId,
  list,
  notInIri,
  read,
  write,
  type Refusal,
} from "@knowledge-pods/core";
import { DataFactory, Parser, Writer, type NamedNode, type Quad } from "n3";

const ns = {
  acl: "http://www.w3.org/ns/auth/acl#",
  foaf: "http://xmlns.com/foaf/0.1/",
  kp: "https://knowledge-pods.example/vocab#",
  prov: "http://www.w3.org/ns/prov#",
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  rdfs: "http://www.w3.org/2000/01/rdf-schema#",
  solid: "http://www.w3.org/ns/solid/terms#",
};
const namedNode = (iri: string): NamedNode => DataFactory.namedNode(iri);
const turtleType = "text/turtle";

// The topic rule of specification 1.2; `private` is never a topic.
const topicIdentifier = /^[a-z][a-z0-9-]{0,39}$/;

/** The WebID of an agent by the last segment of its address (spec 1.3). */
export function agentWebId(kp: string, segment: string): string {
  if (segment !== "default" && !/^[0-9a-f-]{36}$/.test(segment))
    throw new TypeError("an agent is named default or by a UUID");
  return `${appFolder(kp)}agents/${segment}#id`;
}

/**
 * Whether a value names a default agent as this project makes them
 * (specification 1.3, "Addresses"), in whichever Pod. The profile may
 * hold anything there, also the person's own WebID.
 */
export function isDefaultAgentAddress(value: string): boolean {
  return (
    URL.canParse(value) &&
    !notInIri.test(value) &&
    /^https?:\/\/[^?#]+\/knowledge-pods\/agents\/default#id$/.test(value)
  );
}

function turtle(quads: Quad[], base: string, prefixes: (keyof typeof ns)[]) {
  const writer = new Writer({
    baseIRI: base,
    prefixes: Object.fromEntries(prefixes.map((p) => [p, ns[p]])),
  });
  writer.addQuads(quads);
  let result = "";
  writer.end((error, text: string) => {
    if (error) throw error;
    result = text;
  });
  return result;
}

const lines = (quads: Quad[]) =>
  new Set(
    quads.map(
      (q) =>
        `${q.subject.value} ${q.predicate.value} ${q.object.termType}:${q.object.value}`,
    ),
  );

const sameLines = (a: Set<string>, b: Set<string>) =>
  a.size === b.size && [...a].every((line) => b.has(line));

function parse(text: string, base: string): Quad[] | null {
  try {
    return new Parser({ baseIRI: base }).parse(text);
  } catch {
    return null;
  }
}

/**
 * Writes the agent document of the default agent with its three triples
 * (step 3), public to read through the ACL of `agents/`. A document that
 * exists with the same triples is reused; one that says something else
 * is reported, not overwritten.
 */
export async function writeAgentDocument(
  fetchFn: typeof fetch,
  options: { kp: string; owner: string; issuer: string },
): Promise<
  | { status: "created" }
  | { status: "existed" }
  | { status: "differs" }
  | Refusal
> {
  const owner = checkedWebId(options.owner);
  if (!URL.canParse(options.issuer) || notInIri.test(options.issuer))
    throw new TypeError("the issuer must be an address");
  const issuer = new URL(options.issuer).href;
  const id = agentWebId(options.kp, "default");
  const url = id.replace(/#id$/, "");
  const subject = namedNode(id);
  const wanted = [
    DataFactory.quad(
      subject,
      namedNode(`${ns.rdf}type`),
      namedNode(`${ns.prov}SoftwareAgent`),
    ),
    DataFactory.quad(
      subject,
      namedNode(`${ns.prov}actedOnBehalfOf`),
      namedNode(owner),
    ),
    DataFactory.quad(
      subject,
      namedNode(`${ns.solid}oidcIssuer`),
      namedNode(issuer),
    ),
  ];
  const result = await write(
    fetchFn,
    url,
    turtle(wanted, url, ["prov", "solid"]),
    {
      contentType: turtleType,
      ifNoneMatch: "*",
    },
  );
  if (result.status === "written") return { status: "created" };
  if (result.status !== "changed-elsewhere") return result;
  const current = await read(fetchFn, url, { accept: turtleType });
  if (current.status !== "ok") return current;
  const found = parse(current.body, url);
  return found !== null && sameLines(lines(found), lines(wanted))
    ? { status: "existed" }
    : { status: "differs" };
}

// Adds the agent to the #agents block of one ACL, on the version read
// (ADR-0009), and reads it back.
async function enterIn(
  fetchFn: typeof fetch,
  aclUrl: string,
  container: string,
  modes: string[],
  agent: string,
): Promise<
  | { status: "entered" }
  | { status: "no-agents-block"; at: string }
  | { status: "agents-block-differs"; at: string }
  | { status: "not-confirmed"; at: string }
  | { status: "changed-elsewhere"; at: string }
  | (Refusal & { at: string })
> {
  const current = await read(fetchFn, aclUrl, { accept: turtleType });
  if (current.status !== "ok") return { ...current, at: aclUrl };
  const quads = parse(current.body, aclUrl);
  const block = namedNode(`${aclUrl}#agents`);
  const isBlock =
    quads?.some(
      (q) =>
        q.subject.equals(block) &&
        q.predicate.value === `${ns.rdf}type` &&
        q.object.value === `${ns.acl}Authorization`,
    ) ?? false;
  if (quads === null || !isBlock || current.etag === null)
    return { status: "no-agents-block", at: aclUrl };
  // The block grants exactly the rights of specification 1.2 on this
  // container and below, and is no wider for the agent entered: an ACL
  // that existed may say otherwise (ADR-0005, invariant 3).
  const of = (local: string) =>
    quads
      .filter(
        (q) =>
          q.subject.equals(block) && q.predicate.value === `${ns.acl}${local}`,
      )
      .map((q) => q.object.value)
      .sort();
  const same = (a: string[], b: string[]) =>
    a.length === b.length && a.every((value, i) => value === b[i]);
  const others = quads.filter(
    (q) =>
      q.subject.equals(block) &&
      ![
        `${ns.rdf}type`,
        `${ns.acl}agent`,
        `${ns.acl}mode`,
        `${ns.acl}accessTo`,
        `${ns.acl}default`,
      ].includes(q.predicate.value),
  );
  if (
    others.length > 0 ||
    !same(of("mode"), modes.map((mode) => `${ns.acl}${mode}`).sort()) ||
    !same(of("accessTo"), [container]) ||
    !same(of("default"), [container])
  )
    return { status: "agents-block-differs", at: aclUrl };
  const has = (all: Quad[]) =>
    all.some(
      (q) =>
        q.subject.equals(block) &&
        q.predicate.value === `${ns.acl}agent` &&
        q.object.value === agent,
    );
  if (has(quads)) return { status: "entered" };
  const next = [
    ...quads,
    DataFactory.quad(block, namedNode(`${ns.acl}agent`), namedNode(agent)),
  ];
  const written = await write(
    fetchFn,
    aclUrl,
    turtle(next, aclUrl, ["acl", "foaf", "rdfs"]),
    { contentType: turtleType, ifMatch: current.etag },
  );
  if (written.status === "changed-elsewhere")
    return { status: "changed-elsewhere", at: aclUrl };
  if (written.status !== "written") return { ...written, at: aclUrl };
  const back = await read(fetchFn, aclUrl, { accept: turtleType });
  const backQuads = back.status === "ok" ? parse(back.body, aclUrl) : null;
  return backQuads !== null && has(backQuads)
    ? { status: "entered" }
    : { status: "not-confirmed", at: aclUrl };
}

/**
 * Enters an agent of the owner in the #agents blocks of `memory/.acl`,
 * `settings/.acl` and every topic that has an ACL of its own (step 8,
 * specification 1.2). A topic without readers inherits `memory/.acl`.
 */
export async function enterAgent(
  fetchFn: typeof fetch,
  kp: string,
  agent: string,
): Promise<
  | { status: "entered" }
  | { status: "no-agents-block"; at: string }
  | { status: "agents-block-differs"; at: string }
  | { status: "not-confirmed"; at: string }
  | { status: "changed-elsewhere"; at: string }
  | { status: "no-acl"; at: string }
  | (Refusal & { at: string })
> {
  const folder = appFolder(kp);
  const id = checkedWebId(agent);
  const memory = `${folder}memory/`;
  const listed = await list(fetchFn, memory);
  if (listed.status === "not-container")
    return { status: "no-acl", at: memory };
  if (listed.status !== "ok") return { ...listed, at: memory };
  const topics = listed.members.filter((member) => {
    const name = member.slice(memory.length, -1);
    return (
      member.endsWith("/") && topicIdentifier.test(name) && name !== "private"
    );
  });
  const acls: { url: string; container: string; modes: string[] }[] = [];
  for (const container of [memory, `${folder}settings/`, ...topics]) {
    const address = await aclAddress(fetchFn, container);
    if (address.status !== "ok") {
      if (address.status === "no-acl")
        return { status: "no-acl", at: container };
      return { ...address, at: container };
    }
    const rest = address.url.slice(container.length);
    if (!address.url.startsWith(container) || rest === "" || /[/?#]/.test(rest))
      return { status: "no-acl", at: container };
    if (topics.includes(container)) {
      // A topic without an ACL of its own inherits memory/.acl.
      const own = await read(fetchFn, address.url, { accept: turtleType });
      if (own.status === "not-found") continue;
    }
    acls.push({
      url: address.url,
      container,
      modes: container === `${folder}settings/` ? ["Read"] : ["Read", "Write"],
    });
  }
  for (const { url, container, modes } of acls) {
    const result = await enterIn(fetchFn, url, container, modes, id);
    if (result.status !== "entered") return result;
  }
  return { status: "entered" };
}

/**
 * The default agents the person's profile names. A value that is no
 * address comes in quotes, so that it is never taken for one.
 */
export async function defaultAgentsOf(
  fetchFn: typeof fetch,
  owner: string,
): Promise<string[] | Refusal> {
  const person = checkedWebId(owner);
  const profile = new URL(person);
  profile.hash = "";
  const current = await read(fetchFn, profile.href, { accept: turtleType });
  if (current.status !== "ok") return current;
  const named = (parse(current.body, profile.href) ?? [])
    .filter(
      (q) =>
        q.subject.value === person &&
        q.predicate.value === `${ns.kp}defaultAgent`,
    )
    .map((q) =>
      q.object.termType === "NamedNode"
        ? q.object.value
        : JSON.stringify(q.object.value),
    );
  // The same triple written twice names one agent.
  return [...new Set(named)];
}

/**
 * Names the default agent in the person's profile (step 9) with an N3
 * Patch that inserts one triple and leaves every other one. The profile
 * names exactly one default agent: another one is reported, or taken
 * out in the same patch if `replace` lists it (`kp agent replace-default`,
 * which lists the agents whose credentials it deleted).
 */
export async function nameDefaultAgent(
  fetchFn: typeof fetch,
  owner: string,
  agent: string,
  options: { replace?: string[] } = {},
): Promise<
  | { status: "named" }
  | { status: "other-default"; agent: string }
  | { status: "not-confirmed" }
  | Refusal
> {
  const person = checkedWebId(owner);
  const id = checkedWebId(agent);
  const profile = new URL(person);
  profile.hash = "";
  const named = () => defaultAgentsOf(fetchFn, person);
  const before = await named();
  if (!Array.isArray(before)) return before;
  // Exactly one default agent (specification 1.3): another one, also
  // next to this one, is reported.
  const others = before.filter((value) => value !== id);
  // Only an agent's address is taken out, and written into the patch.
  const kept = others.find(
    (value) =>
      !isDefaultAgentAddress(value) || !options.replace?.includes(value),
  );
  if (kept !== undefined) return { status: "other-default", agent: kept };
  if (before.length === 1 && before[0] === id) return { status: "named" };
  const triples = (agents: string[]) =>
    agents.map((a) => `<${person}> <${ns.kp}defaultAgent> <${a}>.`).join(" ");
  const clauses = [
    ...(others.length > 0 ? [`solid:deletes { ${triples(others)} }`] : []),
    ...(before.includes(id) ? [] : [`solid:inserts { ${triples([id])} }`]),
  ];
  let response: Response;
  try {
    response = await fetchFn(profile.href, {
      method: "PATCH",
      redirect: "manual",
      headers: { "content-type": "text/n3" },
      body: `@prefix solid: <${ns.solid}>.\n_:patch a solid:InsertDeletePatch;\n  ${clauses.join(";\n  ")}.\n`,
    });
  } catch {
    return { status: "unreachable" };
  }
  await response.body?.cancel();
  if (!response.ok) return { status: "failed", httpStatus: response.status };
  const after = await named();
  return Array.isArray(after) && after.length === 1 && after[0] === id
    ? { status: "named" }
    : { status: "not-confirmed" };
}
