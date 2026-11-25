// The ACL of a topic with readers (task 4.2): specification 1.2, "Topic
// containers and their ACL", built on ADR-0003 (written out per topic),
// ADR-0005 (the owner's agents read and write, never control) and
// ADR-0006 (a reader is a person's WebID and the agent of the chosen
// way of sharing). Group blocks follow with groups (task 5.6, M4).
import { aclAddress, read, write, type Refusal } from "@knowledge-pods/core";
import { DataFactory, Parser, Writer, type NamedNode, type Quad } from "n3";

// Every term of an ACL here is a named node.
const namedNode = (iri: string): NamedNode => DataFactory.namedNode(iri);
const quad = (subject: NamedNode, predicate: NamedNode, object: NamedNode) =>
  DataFactory.quad(subject, predicate, object);
const aclNs = "http://www.w3.org/ns/auth/acl#";
const turtleType = "text/turtle";
const rdfType = namedNode("http://www.w3.org/1999/02/22-rdf-syntax-ns#type");
const term = (local: string) => namedNode(`${aclNs}${local}`);

/** Who may do what in a topic container. */
export interface TopicAccess {
  /** The owner's WebID: read, write and control. */
  owner: string;
  /** The owner's agents: read and write (ADR-0005). */
  agents: string[];
  /** Individual readers, persons and agents alike: read only. */
  readers: string[];
}

export type TopicAclRead =
  /**
   * `etag` is the version the owner tool bases its next write on. It is
   * null when the server sends none (Community Solid Server 7.3.0 always
   * sends one); then no write can be based on this version, and the
   * owner tool reports it instead of writing without a condition.
   */
  | { status: "ok"; turtle: string; etag: string | null }
  /** The topic has no ACL of its own and inherits `memory/.acl`. */
  | { status: "none" }
  /** The server names no ACL directly in the topic container. */
  | { status: "no-acl" }
  /** The ACL came in another format, so no write can be based on it. */
  | { status: "not-turtle" }
  | Refusal;

export interface WriteTopicAclOptions {
  /**
   * The version the new ACL replaces: `"none"` when the topic had no ACL
   * of its own, otherwise the ETag read with `readTopicAcl`. A write on
   * anything else writes nothing (ADR-0009).
   */
  basedOn: "none" | { etag: string };
}

export type TopicAclWrite =
  /** Written and read back unchanged. */
  | { status: "written" }
  /** The ACL changed since the version the write was based on. */
  | { status: "changed-elsewhere" }
  /**
   * Written, but not confirmed: the ACL read back differs, could not be
   * read, or is no Turtle. The new ACL may be in effect; the next run of
   * the owner tool compares it again (ADR-0009).
   */
  | { status: "not-confirmed" }
  /** The server names no ACL directly in the topic container. */
  | { status: "no-acl" }
  | Refusal;

// Characters Turtle does not allow in an IRI (IRIREF), and that the URL
// parser lets through in a path or fragment.
const notInIri = /[\u0000-\u0020<>"{}|^`\\]/;

// A WebID must be an http or https address (specification 1.3), written
// as entered: the Solid server compares the WebID of a token with
// `acl:agent` exactly, so a WebID in another spelling (a capital in the
// host, a default port) would grant nobody. It is checked before
// anything is sent, as a wrong one is a bug of the caller.
function webId(value: string): string {
  if (notInIri.test(value))
    throw new TypeError(`${value} holds a character no IRI may hold`);
  const parsed = new URL(value);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
    throw new TypeError(`${value} is no http or https WebID`);
  if (parsed.href !== value)
    throw new TypeError(`${value} is not written as ${parsed.href}`);
  return value;
}

// The address of a topic container, normalised once and used for every
// request and every IRI in the ACL alike: an address written otherwise
// (dot segments, a character that would end an IRI in Turtle) must
// neither govern another address nor add a block.
// Only a topic container takes this ACL: one segment directly in
// `<kp>memory/` (ADR-0035) under the topic rule of specification 1.2,
// never `memory/`, `private/` or anything above, where `acl:default`
// would grant readers everything below and the owner's agents write
// outside `memory/` (specification 1.2, invariant 3).
// Anchored at both ends: the app folder lies at the Pod's root, which is
// one path segment on a server with Pods in paths and none on a server
// with a host per Pod.
const topicPath =
  /^\/(?:[^/]+\/)?knowledge-pods\/memory\/([a-z][a-z0-9-]{0,39})\/$/;

function container(topicUrl: string): string {
  if (notInIri.test(topicUrl))
    throw new TypeError(`${topicUrl} holds a character no IRI may hold`);
  const parsed = new URL(topicUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
    throw new TypeError(`${topicUrl} is no http or https address`);
  parsed.hash = "";
  parsed.search = "";
  const topic = topicPath.exec(parsed.pathname)?.[1];
  if (topic === undefined || topic === "private")
    throw new TypeError(`${topicUrl} is no topic container in memory/`);
  return parsed.href;
}

// Whether an ACL address lies directly in the topic container: only
// that one is the topic's own, not memory/.acl or another topic's.
function inside(topic: string, aclUrl: string): boolean {
  const parsed = new URL(aclUrl);
  parsed.hash = "";
  return (
    parsed.href.startsWith(topic) &&
    parsed.search === "" &&
    !parsed.href.slice(topic.length).includes("/") &&
    parsed.href.length > topic.length
  );
}

// The ACL's address, normalised, directly in the topic container.
function aclOf(topic: string, aclUrl: string): string {
  if (!inside(topic, aclUrl))
    throw new TypeError(`${aclUrl} is not an ACL directly in ${topic}`);
  const parsed = new URL(aclUrl);
  parsed.hash = "";
  return parsed.href;
}

function checked(access: TopicAccess): TopicAccess {
  const unique = (values: string[]) => [...new Set(values.map(webId))];
  const result = {
    owner: webId(access.owner),
    agents: unique(access.agents),
    readers: unique(access.readers),
  };
  // Specification 1.2: a topic without readers has no ACL of its own and
  // inherits memory/.acl; removing the last reader deletes the ACL.
  if (result.readers.length === 0)
    throw new TypeError("a topic without readers has no ACL of its own");
  // Only the owner holds control (invariants 2 and 3); an owner that is
  // also an agent or a reader points to a mix-up of the caller.
  if (
    result.agents.includes(result.owner) ||
    result.readers.includes(result.owner)
  )
    throw new TypeError(`${result.owner} is the owner, not an agent or reader`);
  return result;
}

// One authorization: the given agents, the container and its members,
// and the modes. A block without agents grants nothing.
function block(
  aclUrl: string,
  topicUrl: string,
  name: string,
  agents: string[],
  modes: string[],
): Quad[] {
  const subject = namedNode(`${aclUrl}#${name}`);
  const topic = namedNode(topicUrl);
  return [
    quad(subject, rdfType, term("Authorization")),
    ...agents.map((agent) => quad(subject, term("agent"), namedNode(agent))),
    quad(subject, term("accessTo"), topic),
    quad(subject, term("default"), topic),
    ...modes.map((mode) => quad(subject, term("mode"), term(mode))),
  ];
}

function quads(access: TopicAccess, topicUrl: string, aclUrl: string): Quad[] {
  const blocks = [
    block(
      aclUrl,
      topicUrl,
      "owner",
      [access.owner],
      ["Read", "Write", "Control"],
    ),
    block(aclUrl, topicUrl, "agents", access.agents, ["Read", "Write"]),
    block(aclUrl, topicUrl, "individual", access.readers, ["Read"]),
  ];
  return blocks.flat();
}

/**
 * The Turtle of a topic ACL in the order of specification 1.2: `#owner`,
 * `#agents`, then `#individual`. Addresses are written relative to the
 * ACL, as in the specification's examples. A topic without readers has
 * no ACL of its own, so `readers` must not be empty.
 */
export async function topicAcl(
  access: TopicAccess,
  topicUrl: string,
  aclUrl: string,
): Promise<string> {
  const topic = container(topicUrl);
  const acl = aclOf(topic, aclUrl);
  const writer = new Writer({ prefixes: { acl: aclNs }, baseIRI: acl });
  writer.addQuads(quads(checked(access), topic, acl));
  return new Promise((resolve, reject) => {
    writer.end((error, result: string) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
}

// The quads of a Turtle document as a set of lines, to compare what was
// written with what the server returns, whatever its serialisation;
// null for a body that is no Turtle.
function canonical(turtle: string, base: string): string | null {
  let parsed: Quad[];
  try {
    parsed = new Parser({ baseIRI: base }).parse(turtle);
  } catch {
    return null;
  }
  const lines = parsed.map(
    (q) =>
      `${q.subject.value} ${q.predicate.value} ${q.object.termType}:${q.object.value}`,
  );
  return [...new Set(lines)].sort().join("\n");
}

/** Reads the topic's own ACL and the version to base a write on. */
export async function readTopicAcl(
  fetchFn: typeof fetch,
  topicUrl: string,
): Promise<TopicAclRead> {
  const topic = container(topicUrl);
  const address = await aclAddress(fetchFn, topic);
  if (address.status !== "ok") return address;
  if (!inside(topic, address.url)) return { status: "no-acl" };
  const result = await read(fetchFn, address.url, { accept: turtleType });
  if (result.status === "not-found") return { status: "none" };
  if (result.status !== "ok") return result;
  // A body in another format is no ACL this code can read or base a
  // write on.
  if (!result.contentType.includes(turtleType)) return { status: "not-turtle" };
  return { status: "ok", turtle: result.body, etag: result.etag };
}

/**
 * Writes the topic's ACL in full, only on the version it is based on
 * (ADR-0009), and reads it back. Signed in as the owner: only the owner
 * holds control (specification 1.2, invariant 2).
 */
export async function writeTopicAcl(
  fetchFn: typeof fetch,
  topicUrl: string,
  access: TopicAccess,
  options: WriteTopicAclOptions,
): Promise<TopicAclWrite> {
  const wanted = checked(access);
  const topic = container(topicUrl);
  const address = await aclAddress(fetchFn, topic);
  if (address.status !== "ok") return address;
  if (!inside(topic, address.url)) return { status: "no-acl" };
  const turtle = await topicAcl(wanted, topic, address.url);
  if (options.basedOn !== "none") {
    // Community Solid Server 7.3.0 creates a missing resource whatever the
    // If-Match says, so an ACL deleted since it was read (the last reader
    // removed on another device) would come back. It is checked first;
    // what remains is the moment between this check and the write.
    const current = await read(fetchFn, address.url, { accept: turtleType });
    if (current.status === "not-found") return { status: "changed-elsewhere" };
    if (current.status !== "ok") return current;
  }
  const written = await write(fetchFn, address.url, turtle, {
    contentType: "text/turtle",
    ...(options.basedOn === "none"
      ? { ifNoneMatch: "*" as const }
      : { ifMatch: options.basedOn.etag }),
  });
  // An answer that was lost, or an error of the server, may come after the
  // ACL was stored: it may be in effect, so it is not "nothing written".
  if (
    written.status === "unreachable" ||
    (written.status === "failed" && written.httpStatus >= 500)
  )
    return { status: "not-confirmed" };
  if (written.status !== "written") return written;
  // From here on the new ACL may be in effect, so every failure to
  // confirm it is reported as such, never as nothing written.
  const back = await read(fetchFn, address.url, { accept: turtleType });
  if (back.status !== "ok" || !back.contentType.includes(turtleType))
    return { status: "not-confirmed" };
  const found = canonical(back.body, address.url);
  return found !== null && found === canonical(turtle, address.url)
    ? { status: "written" }
    : { status: "not-confirmed" };
}
