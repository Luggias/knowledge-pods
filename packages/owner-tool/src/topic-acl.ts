// The ACL of a topic with readers (task 4.2): specification 1.2, "Topic
// containers and their ACL", built on ADR-0003 (written out per topic),
// ADR-0005 (the owner's agents read and write, never control) and
// ADR-0006 (a reader is a person's WebID and the agent of the chosen
// way of sharing). Group blocks (task 5.6): one per group that reads the
// topic, identified by its `rdfs:seeAlso` (specification 1.2).
import {
  aclAddress,
  notInIri,
  read,
  remove,
  webId,
  write,
  type Refusal,
} from "@knowledge-pods/core";
import {
  DataFactory,
  Parser,
  Writer,
  type NamedNode,
  type Quad,
  type Term,
} from "n3";

// Every term of an ACL here is a named node.
const namedNode = (iri: string): NamedNode => DataFactory.namedNode(iri);
const quad = (subject: NamedNode, predicate: NamedNode, object: NamedNode) =>
  DataFactory.quad(subject, predicate, object);
const aclNs = "http://www.w3.org/ns/auth/acl#";
const turtleType = "text/turtle";
const rdfType = namedNode("http://www.w3.org/1999/02/22-rdf-syntax-ns#type");
const term = (local: string) => namedNode(`${aclNs}${local}`);
const seeAlso = namedNode("http://www.w3.org/2000/01/rdf-schema#seeAlso");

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
  | { status: "ok"; url: string; turtle: string; etag: string | null }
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
  /** The ACL to change is no Turtle this code can read (`editTopicAcl`). */
  | { status: "not-turtle" }
  /**
   * The block for individual grants grants more than Read on the topic,
   * or a block besides `#owner` grants Control, so a reader added there
   * would get more than reading (`editTopicAcl`; invariants 2 and 3).
   */
  | { status: "individual-block-differs" }
  /** The edit would take the owner out; nothing is written. */
  | { status: "removes-owner" }
  | Refusal;

/** A change of an ACL that exists, everything else in it kept. */
export interface TopicAclEdit {
  /** The owner's WebID, which no edit takes out (`removes-owner`). */
  owner: string;
  /**
   * Agents that leave every block but the group blocks: a person who
   * reads through a group keeps that (specification 1.5, "A person who
   * reads both ways").
   */
  remove: string[];
  /** Agents the block for individual grants names in addition. */
  add: string[];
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

/**
 * The quads of a Turtle document as a set of lines, to compare what was
 * written with what the server returns, whatever its serialisation;
 * null for a body that is no Turtle.
 */
export function canonical(turtle: string, base: string): string | null {
  let parsed: Quad[];
  try {
    parsed = new Parser({ baseIRI: base }).parse(turtle);
  } catch {
    return null;
  }
  // Blank nodes get labels of their own on every parse; they are named
  // by the order in which they first appear in the statements sorted
  // without them. Equal results mean the same statements; a server that
  // reorders blank nodes alike in all else can make an equal document
  // compare unequal, which reads as not confirmed and is safe.
  const key = (t: Quad["subject"] | Quad["object"]) =>
    t.termType === "BlankNode" ? "_" : `${t.termType}:${t.value}`;
  const labels = new Map<string, string>();
  for (const q of [...parsed].sort((a, b) =>
    `${key(a.subject)} ${a.predicate.value} ${key(a.object)}`.localeCompare(
      `${key(b.subject)} ${b.predicate.value} ${key(b.object)}`,
    ),
  ))
    for (const t of [q.subject, q.object])
      if (t.termType === "BlankNode" && !labels.has(t.value))
        labels.set(t.value, `_:b${labels.size.toString()}`);
  const name = (t: Quad["subject"] | Quad["object"]) =>
    t.termType === "BlankNode" ? (labels.get(t.value) ?? "_") : t.value;
  const lines = parsed.map(
    (q) =>
      `${name(q.subject)} ${q.predicate.value} ${q.object.termType}:${name(q.object)}`,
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
  return {
    status: "ok",
    url: address.url,
    turtle: result.body,
    etag: result.etag,
  };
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
  return confirmed(fetchFn, address.url, turtle);
}

// From a write on, the new ACL may be in effect, so every failure to
// confirm it is reported as such, never as nothing written.
async function confirmed(
  fetchFn: typeof fetch,
  aclUrl: string,
  turtle: string,
): Promise<TopicAclWrite> {
  const back = await read(fetchFn, aclUrl, { accept: turtleType });
  if (back.status !== "ok" || !back.contentType.includes(turtleType))
    return { status: "not-confirmed" };
  const found = canonical(back.body, aclUrl);
  return found !== null && found === canonical(turtle, aclUrl)
    ? { status: "written" }
    : { status: "not-confirmed" };
}

// Whether a reader added to the block for individual grants gets Read
// on the topic and nothing more: that block, where it exists, is the one
// specification 1.2 writes, and no block besides #owner grants Control.
function readOnly(
  quads: Quad[],
  individual: NamedNode,
  topic: string,
  acl: string,
): boolean {
  const owner = `${acl}#owner`;
  if (
    quads.some(
      (q) =>
        q.predicate.equals(term("mode")) &&
        q.object.equals(term("Control")) &&
        q.subject.value !== owner,
    )
  )
    return false;
  const own = quads.filter((q) => q.subject.equals(individual));
  if (own.length === 0) return true;
  const values = (local: string) =>
    own
      .filter((q) => q.predicate.equals(term(local)))
      .map((q) => q.object.value);
  // Whom else the block names changes nothing of what a reader added
  // to it gets; its modes and the resources they cover do.
  const allowed = [
    "agent",
    "agentClass",
    "agentGroup",
    "origin",
    "mode",
    "accessTo",
    "default",
  ].map((l) => `${aclNs}${l}`);
  return (
    own.every(
      (q) =>
        allowed.includes(q.predicate.value) ||
        (q.predicate.equals(rdfType) && q.object.equals(term("Authorization"))),
    ) &&
    values("mode").join() === `${aclNs}Read` &&
    values("accessTo").join() === topic &&
    values("default").join() === topic
  );
}

/**
 * Changes the topic's ACL that exists, on the version it is based on
 * (ADR-0009), and reads it back: `remove` leaves every block, `add`
 * joins the block for individual grants; every other statement stays as
 * it is, so that what the owner tool did not write is neither lost nor
 * granted anew (specification 1.5, "Removing a reader", step 2).
 */
export async function editTopicAcl(
  fetchFn: typeof fetch,
  topicUrl: string,
  edit: TopicAclEdit,
  options: { basedOn: { etag: string } },
): Promise<TopicAclWrite> {
  const topic = container(topicUrl);
  const adding = [...new Set(edit.add.map(webId))];
  const leaving = new Set(edit.remove);
  // Without the owner in #owner, nobody could change the ACL again. A
  // refusal, not a throw, so that a run goes on with its other grants;
  // compared in the normal form of a WebID.
  const owner = new URL(webId(edit.owner)).href;
  if (edit.remove.some((a) => URL.canParse(a) && new URL(a).href === owner))
    return { status: "removes-owner" };
  const address = await aclAddress(fetchFn, topic);
  if (address.status !== "ok") return address;
  if (!inside(topic, address.url)) return { status: "no-acl" };
  const acl = aclOf(topic, address.url);
  const current = await read(fetchFn, acl, { accept: turtleType });
  // Gone since it was read: CSS 7.3.0 would create it whatever If-Match
  // says (see writeTopicAcl).
  if (current.status === "not-found") return { status: "changed-elsewhere" };
  if (current.status !== "ok") return current;
  if (current.etag !== options.basedOn.etag)
    return { status: "changed-elsewhere" };
  let quadsNow: Quad[];
  try {
    quadsNow = new Parser({ baseIRI: acl }).parse(current.body);
  } catch {
    return { status: "not-turtle" };
  }
  const agent = term("agent");
  const individual = namedNode(`${acl}#individual`);
  // A group block is any block with `rdfs:seeAlso` (specification 1.2);
  // its members are its group's, kept by the group commands.
  const groupBlocks = new Set(
    quadsNow
      .filter((q) => q.predicate.equals(seeAlso))
      .map((q) => q.subject.value),
  );
  const kept = quadsNow.filter(
    (q) =>
      !(
        q.predicate.equals(agent) &&
        leaving.has(q.object.value) &&
        !groupBlocks.has(q.subject.value)
      ),
  );
  const hasBlock = kept.some(
    (q) =>
      q.subject.equals(individual) &&
      q.predicate.equals(rdfType) &&
      q.object.equals(term("Authorization")),
  );
  const named = new Set(
    kept
      .filter((q) => q.subject.equals(individual) && q.predicate.equals(agent))
      .map((q) => q.object.value),
  );
  const fresh = adding.filter((a) => !named.has(a));
  // A reader another block names already would keep what that block
  // grants besides reading. A group block grants reading only, written
  // so by the owner tool, so a member of a group may hold a contact's
  // grant as well (specification 1.5, "A person who reads both ways").
  const elsewhere = kept.some(
    (q) =>
      q.predicate.equals(agent) &&
      !q.subject.equals(individual) &&
      !groupBlocks.has(q.subject.value) &&
      adding.includes(q.object.value),
  );
  if (
    fresh.length > 0 &&
    (elsewhere || !readOnly(kept, individual, topic, acl))
  )
    return { status: "individual-block-differs" };
  const next =
    hasBlock || fresh.length === 0
      ? [
          ...kept,
          ...fresh.map((a) =>
            DataFactory.quad(individual, agent, namedNode(a)),
          ),
        ]
      : [...kept, ...block(acl, topic, "individual", fresh, ["Read"])];
  const writer = new Writer({ prefixes: { acl: aclNs }, baseIRI: acl });
  writer.addQuads(next);
  const turtle = await new Promise<string>((resolve, reject) => {
    writer.end((error, result: string) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
  const written = await write(fetchFn, acl, turtle, {
    contentType: turtleType,
    ifMatch: options.basedOn.etag,
  });
  if (
    written.status === "unreachable" ||
    (written.status === "failed" && written.httpStatus >= 500)
  )
    return { status: "not-confirmed" };
  if (written.status !== "written") return written;
  return confirmed(fetchFn, acl, turtle);
}

/** The group block a write sets: its group and exactly these agents. */
/**
 * How a block's `rdfs:seeAlso` is named between two reads: its value, or
 * `_:` for a blank node, whose label a parser makes anew on every read (a
 * hand edit; every such block is found, and taken out, together).
 */
export const seeAlsoKey = (object: Term): string =>
  object.termType === "BlankNode" ? "_:" : object.value;

export interface GroupBlockChange {
  /** The owner's WebID: `#owner` of a new ACL. */
  owner: string;
  /** The owner's agents: `#agents` of a new ACL. */
  ownerAgents: string[];
  /**
   * The address the block's `rdfs:seeAlso` names, by which it is found:
   * a group document's `#group`, or what a hand edit wrote.
   */
  seeAlso: string;
  /** The block's fragment for a new block, `group-<group>`. */
  fragment: string;
  /**
   * The agents the block names afterwards (none for a group without
   * members, whose block stays: ADR-0003); null takes the block out.
   */
  agents: string[] | null;
}

export type GroupBlockWrite =
  | TopicAclWrite
  /** The ACL is gone: nobody but the owner and the owner's agents was left. */
  | { status: "deleted" };

/**
 * Sets one group block of the topic's ACL, on the version it is based
 * on (`"none"`: the topic has no ACL of its own yet), and reads it back
 * (specification 1.5, "How an entry is kept, for groups"). Every other
 * statement stays. A new ACL gets `#owner`, `#agents` and the block, as
 * specification 1.2 writes it. Taking out the last block of an ACL that
 * then grants nobody but the owner and the owner's agents deletes it, so
 * that the topic inherits `memory/.acl` again (specification 1.2).
 */
export async function setGroupBlock(
  fetchFn: typeof fetch,
  topicUrl: string,
  change: GroupBlockChange,
  options: WriteTopicAclOptions,
): Promise<GroupBlockWrite> {
  const topic = container(topicUrl);
  const owner = webId(change.owner);
  const agents =
    change.agents === null ? null : [...new Set(change.agents.map(webId))];
  if (agents?.includes(owner))
    throw new TypeError(`${owner} is the owner, not a reader`);
  if (!/^group-[a-z][a-z0-9-]{0,39}$/.test(change.fragment))
    throw new TypeError(`${change.fragment} is no group block's fragment`);
  // Only a block that is written needs its address as an IRI; one found
  // by a hand-written rdfs:seeAlso that is no IRI can still be taken out.
  if (agents !== null && notInIri.test(change.seeAlso))
    throw new TypeError(`${change.seeAlso} holds a character no IRI may hold`);
  const address = await aclAddress(fetchFn, topic);
  if (address.status !== "ok") return address;
  if (!inside(topic, address.url)) return { status: "no-acl" };
  const acl = aclOf(topic, address.url);
  let before: Quad[] = [];
  if (options.basedOn === "none") {
    if (agents === null) return { status: "written" };
    before = quads(
      {
        owner,
        agents: [...new Set(change.ownerAgents.map(webId))],
        readers: [],
      },
      topic,
      acl,
    ).filter((q) => !q.subject.equals(namedNode(`${acl}#individual`)));
  } else {
    const current = await read(fetchFn, acl, { accept: turtleType });
    // Gone since it was read: CSS 7.3.0 would create it whatever If-Match
    // says (see writeTopicAcl).
    if (current.status === "not-found") return { status: "changed-elsewhere" };
    if (current.status !== "ok") return current;
    if (current.etag !== options.basedOn.etag)
      return { status: "changed-elsewhere" };
    try {
      before = new Parser({ baseIRI: acl }).parse(current.body);
    } catch {
      return { status: "not-turtle" };
    }
  }
  // The block found by its rdfs:seeAlso, whatever its fragment.
  const subjects = new Set(
    before
      .filter(
        (q) =>
          q.predicate.equals(seeAlso) &&
          seeAlsoKey(q.object) === change.seeAlso,
      )
      .map((q) => q.subject.value),
  );
  const rest = before.filter((q) => !subjects.has(q.subject.value));
  const [found] = [...subjects];
  const subject = namedNode(found ?? `${acl}#${change.fragment}`);
  // A fragment another block holds already would merge two blocks.
  if (
    found === undefined &&
    agents !== null &&
    rest.some((q) => q.subject.equals(subject))
  )
    return { status: "individual-block-differs" };
  const next =
    agents === null
      ? rest
      : [
          ...rest,
          quad(subject, rdfType, term("Authorization")),
          ...agents.map((a) => quad(subject, term("agent"), namedNode(a))),
          quad(subject, seeAlso, namedNode(change.seeAlso)),
          quad(subject, term("accessTo"), namedNode(topic)),
          quad(subject, term("default"), namedNode(topic)),
          quad(subject, term("mode"), term("Read")),
        ];
  if (options.basedOn !== "none") {
    // Nobody left but the owner and the owner's agents: the ACL goes.
    const ownerBlocks = new Set([`${acl}#owner`, `${acl}#agents`]);
    const grantsMore = next.some(
      (q) =>
        !ownerBlocks.has(q.subject.value) &&
        (q.predicate.equals(term("agent")) ||
          q.predicate.equals(term("agentClass")) ||
          q.predicate.equals(term("agentGroup")) ||
          q.predicate.equals(term("origin")) ||
          q.predicate.equals(seeAlso)),
    );
    if (!grantsMore) {
      const gone = await remove(fetchFn, acl, {
        ifMatch: options.basedOn.etag,
      });
      if (gone.status !== "deleted" && gone.status !== "not-found")
        return gone.status === "changed-elsewhere"
          ? { status: "changed-elsewhere" }
          : { status: "not-confirmed" };
      const back = await read(fetchFn, acl, { accept: turtleType });
      return back.status === "not-found"
        ? { status: "deleted" }
        : { status: "not-confirmed" };
    }
  }
  const writer = new Writer({
    prefixes: { acl: aclNs, rdfs: "http://www.w3.org/2000/01/rdf-schema#" },
    baseIRI: acl,
  });
  writer.addQuads(next);
  const turtle = await new Promise<string>((resolve, reject) => {
    writer.end((error, result: string) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
  const written = await write(fetchFn, acl, turtle, {
    contentType: turtleType,
    ...(options.basedOn === "none"
      ? { ifNoneMatch: "*" as const }
      : { ifMatch: options.basedOn.etag }),
  });
  if (
    written.status === "unreachable" ||
    (written.status === "failed" && written.httpStatus >= 500)
  )
    return { status: "not-confirmed" };
  if (written.status !== "written") return written;
  return confirmed(fetchFn, acl, turtle);
}
