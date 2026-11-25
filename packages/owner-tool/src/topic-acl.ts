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
  /** `etag` is the version the owner tool bases its next write on. */
  | { status: "ok"; turtle: string; etag: string | null }
  /** The topic has no ACL of its own and inherits `memory/.acl`. */
  | { status: "none" }
  | { status: "no-acl" }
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
  /** Written, but what was read back differs from what was written. */
  | { status: "not-confirmed" }
  | { status: "no-acl" }
  | Refusal;

// A WebID must be an http or https address (specification 1.3); it is
// checked before anything is sent, as a wrong one is a bug of the caller.
function webId(value: string): string {
  const parsed = new URL(value);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
    throw new TypeError(`${value} is no http or https WebID`);
  return parsed.href;
}

// The address of a topic container, normalised once and used for every
// request and every IRI in the ACL alike: an address written otherwise
// (dot segments, a character that would end an IRI in Turtle) must
// neither govern another address nor add a block.
function container(topicUrl: string): string {
  const parsed = new URL(topicUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
    throw new TypeError(`${topicUrl} is no http or https address`);
  parsed.hash = "";
  parsed.search = "";
  if (!parsed.pathname.endsWith("/"))
    throw new TypeError(`${topicUrl} is no container`);
  return parsed.href;
}

// The ACL's address, normalised, on the topic's own origin.
function aclOf(topic: string, aclUrl: string): string {
  const parsed = new URL(aclUrl);
  if (parsed.origin !== new URL(topic).origin)
    throw new TypeError(`${aclUrl} is not on the origin of ${topic}`);
  parsed.hash = "";
  return parsed.href;
}

function checked(access: TopicAccess): TopicAccess {
  const unique = (values: string[]) => [...new Set(values.map(webId))];
  return {
    owner: webId(access.owner),
    agents: unique(access.agents),
    readers: unique(access.readers),
  };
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
  ];
  if (access.readers.length > 0)
    blocks.push(
      block(aclUrl, topicUrl, "individual", access.readers, ["Read"]),
    );
  return blocks.flat();
}

/**
 * The Turtle of a topic ACL in the order of specification 1.2: `#owner`,
 * `#agents`, then `#individual` when there are readers. Addresses are
 * written relative to the ACL, as in the specification's examples.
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
// written with what the server returns, whatever its serialisation.
function canonical(turtle: string, base: string): string {
  const lines = new Parser({ baseIRI: base })
    .parse(turtle)
    .map(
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
  const address = await aclAddress(fetchFn, container(topicUrl));
  if (address.status !== "ok") return address;
  const result = await read(fetchFn, address.url);
  if (result.status === "not-found") return { status: "none" };
  if (result.status !== "ok") return result;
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
  const turtle = await topicAcl(wanted, topic, address.url);
  const written = await write(fetchFn, address.url, turtle, {
    contentType: "text/turtle",
    ...(options.basedOn === "none"
      ? { ifNoneMatch: "*" as const }
      : { ifMatch: options.basedOn.etag }),
  });
  if (written.status !== "written") return written;
  const back = await read(fetchFn, address.url);
  if (back.status !== "ok") return back;
  return canonical(back.body, address.url) === canonical(turtle, address.url)
    ? { status: "written" }
    : { status: "not-confirmed" };
}
