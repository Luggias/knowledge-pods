// The owner's groups (ADR-0003, ADR-0006, ADR-0009, ADR-0044;
// specification 1.2, "Group documents" and "Names"): one document per
// group, `<kp>owner/groups/<group>.ttl`, readable by the owner only
// (inherited from owner/). It names the group, its members (each
// person's WebID and the agent of the chosen way of sharing) and, for
// every agent, the person it acts for. The group document is the desired
// state for membership (ADR-0009); every write is conditional on the
// version read and read back.
import {
  isGroupName,
  isTopicIdentifier,
  list,
  read,
  remove,
  sameGroupName,
  webId,
  write,
  type Refusal,
} from "@knowledge-pods/core";
import { DataFactory, Parser, Writer, type Quad } from "n3";
import type { DocumentWrite } from "./sharing.js";

function isWebId(value: string): boolean {
  try {
    webId(value);
    return true;
  } catch {
    return false;
  }
}

const ns = {
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  vcard: "http://www.w3.org/2006/vcard/ns#",
  prov: "http://www.w3.org/ns/prov#",
};
const turtleType = "text/turtle";
const namedNode = (iri: string) => DataFactory.namedNode(iri);

/** A group as its document states it. */
export interface GroupDocument {
  /** The identifier: the file name without `.ttl`. */
  id: string;
  /** `vcard:fn`, in the stored form of "Names". */
  name: string;
  /** Every WebID entered for the group, persons and agents, sorted. */
  members: string[];
  /** For every agent among the members, the person it acts for. */
  actsFor: Record<string, string>;
}

export type GroupRead =
  | { status: "ok"; group: GroupDocument; etag: string | null }
  | { status: "none" }
  /** Not in the form of specification 1.2, or no Turtle. */
  | { status: "invalid" }
  | Refusal;

/** One group as a run finds it. */
export type GroupState =
  | { id: string; status: "valid"; group: GroupDocument; etag: string | null }
  | {
      id: string;
      status: "invalid";
      /**
       * `not-valid`: the document is not in its form; `unreadable`: it
       * cannot be read; `name-taken`: another group holds the same name.
       */
      problem: "not-valid" | "unreadable" | "name-taken";
      /** The name it states, where it states one. */
      name?: string;
    };

export type GroupList =
  | { status: "ok"; groups: GroupState[] }
  /** owner/groups/ is no container: nothing in it can be read. */
  | { status: "not-container" }
  | Refusal;

export const groupsFolder = (kp: string) => `${kp}owner/groups/`;
export const groupUrl = (kp: string, id: string) =>
  `${groupsFolder(kp)}${id}.ttl`;

/** The persons among a group's members: those that act for nobody. */
export function peopleOf(group: GroupDocument): string[] {
  return group.members.filter((m) => !(m in group.actsFor));
}

/** Every WebID of a group tied to `person`: theirs and their agents'. */
export function tiedTo(group: GroupDocument, person: string): string[] {
  return group.members.filter(
    (m) => m === person || group.actsFor[m] === person,
  );
}

/** The group with a person and the agent of the chosen way (ADR-0006). */
export function withMember(
  group: GroupDocument,
  member: { person: string; agent: string },
): GroupDocument {
  return {
    ...group,
    members: [
      ...new Set([...group.members, member.person, member.agent]),
    ].sort(),
    actsFor: sortedRecord({ ...group.actsFor, [member.agent]: member.person }),
  };
}

/** The group without the person and every agent it ties to them. */
export function withoutMember(
  group: GroupDocument,
  person: string,
): GroupDocument {
  const leaving = new Set(tiedTo(group, person));
  return {
    ...group,
    members: group.members.filter((m) => !leaving.has(m)),
    actsFor: sortedRecord(
      Object.fromEntries(
        Object.entries(group.actsFor).filter(([a]) => !leaving.has(a)),
      ),
    ),
  };
}

const sortedRecord = (value: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(value).sort(([a], [b]) => a.localeCompare(b)),
  );

function parse(turtle: string, base: string): Quad[] | null {
  try {
    return new Parser({ baseIRI: base }).parse(turtle);
  } catch {
    return null;
  }
}

/**
 * The agents a group document ties to `person` with
 * `prov:actedOnBehalfOf`, read whether or not the document is valid, so
 * that a removal from a group that is not valid takes them out too; null
 * when the document cannot be read as Turtle.
 */
export async function agentsTiedIn(
  fetchFn: typeof fetch,
  kp: string,
  id: string,
  person: string,
): Promise<string[] | null> {
  if (!isTopicIdentifier(id)) throw new TypeError("not a group identifier");
  const url = groupUrl(kp, id);
  const got = await read(fetchFn, url, { accept: turtleType });
  if (got.status !== "ok") return null;
  const quads = parse(got.body, url);
  if (quads === null) return null;
  return quads
    .filter(
      (q) =>
        q.predicate.value === `${ns.prov}actedOnBehalfOf` &&
        q.object.value === person &&
        q.subject.termType === "NamedNode",
    )
    .map((q) => q.subject.value);
}

/**
 * Every WebID a group document names with `vcard:hasMember`, read
 * whether or not the document is valid; null when it cannot be read as
 * Turtle.
 */
export async function membersIn(
  fetchFn: typeof fetch,
  kp: string,
  id: string,
): Promise<string[] | null> {
  if (!isTopicIdentifier(id)) throw new TypeError("not a group identifier");
  const url = groupUrl(kp, id);
  const got = await read(fetchFn, url, { accept: turtleType });
  if (got.status !== "ok") return null;
  const quads = parse(got.body, url);
  if (quads === null) return null;
  return quads
    .filter((q) => q.predicate.value === `${ns.vcard}hasMember`)
    .map((q) => q.object.value);
}

// The group a document states, or null when it is not valid alone
// (specification 1.2): exactly one `<#group> a vcard:Group`, exactly one
// `vcard:fn` on it in its stored form, members only as IRIs, and for
// every agent among them exactly one `prov:actedOnBehalfOf` naming a
// member that is a person.
function parseGroup(
  turtle: string,
  url: string,
  id: string,
): GroupDocument | null {
  const quads = parse(turtle, url);
  if (quads === null) return null;
  const subject = `${url}#group`;
  const on = (s: string, p: string) =>
    quads.filter((q) => q.subject.value === s && q.predicate.value === p);
  const groups = quads.filter(
    (q) =>
      q.predicate.value === `${ns.rdf}type` &&
      q.object.value === `${ns.vcard}Group`,
  );
  const names = on(subject, `${ns.vcard}fn`);
  const memberQuads = on(subject, `${ns.vcard}hasMember`);
  const [name] = names;
  if (
    groups.length !== 1 ||
    groups[0]?.subject.value !== subject ||
    names.length !== 1 ||
    name?.object.termType !== "Literal" ||
    name.object.language !== "" ||
    !isGroupName(name.object.value) ||
    // Every member is a WebID the ACL can name (as in the sharing
    // record), so that no later write of a block fails on it.
    memberQuads.some(
      (q) => q.object.termType !== "NamedNode" || !isWebId(q.object.value),
    )
  )
    return null;
  const members = [...new Set(memberQuads.map((q) => q.object.value))].sort();
  const actsFor: Record<string, string> = {};
  const isAgent = (m: string) => on(m, `${ns.prov}actedOnBehalfOf`).length > 0;
  for (const m of members) {
    const principals = on(m, `${ns.prov}actedOnBehalfOf`);
    if (principals.length === 0) continue;
    const [principal] = principals;
    if (
      principals.length !== 1 ||
      principal?.object.termType !== "NamedNode" ||
      !members.includes(principal.object.value) ||
      isAgent(principal.object.value)
    )
      return null;
    actsFor[m] = principal.object.value;
  }
  return {
    id,
    name: name.object.value,
    members,
    actsFor: sortedRecord(actsFor),
  };
}

/** Reads one group document, signed in as the owner. */
export async function readGroup(
  fetchFn: typeof fetch,
  kp: string,
  id: string,
): Promise<GroupRead> {
  if (!isTopicIdentifier(id)) throw new TypeError("not a group identifier");
  return readGroupAt(fetchFn, groupUrl(kp, id), id);
}

/**
 * Reads a group document at its address: an owner's own group, or a
 * shared group of a Project Pod (`<kp>groups/<group>.ttl`, specification
 * "Shared group documents"), which has the same form.
 */
export async function readGroupAt(
  fetchFn: typeof fetch,
  url: string,
  id: string,
): Promise<GroupRead> {
  const got = await read(fetchFn, url, { accept: turtleType });
  if (got.status === "not-found") return { status: "none" };
  if (got.status !== "ok") return got;
  const group = parseGroup(got.body, url, id);
  return group === null
    ? { status: "invalid" }
    : { status: "ok", group, etag: got.etag };
}

// The name a document states, valid or not, for the report and for the
// check that a new name is not taken.
function statedName(turtle: string, url: string): string | undefined {
  const quads = parse(turtle, url) ?? [];
  const found = quads.find(
    (q) =>
      q.subject.value === `${url}#group` &&
      q.predicate.value === `${ns.vcard}fn` &&
      q.object.termType === "Literal",
  );
  return found?.object.value;
}

/**
 * Every group document of the owner, checked: each alone, then the names
 * across them; two documents with the same name make both invalid
 * (specification 1.2). A file in owner/groups/ whose name is no group
 * identifier is no group and is left out.
 */
export async function listGroups(
  fetchFn: typeof fetch,
  kp: string,
): Promise<GroupList> {
  const folder = groupsFolder(kp);
  const listed = await list(fetchFn, folder);
  if (listed.status === "not-found") return { status: "ok", groups: [] };
  if (listed.status !== "ok") return listed;
  const found: (GroupState & { stated?: string })[] = [];
  for (const url of listed.members) {
    const file = url.slice(folder.length);
    if (!file.endsWith(".ttl")) continue;
    const id = file.slice(0, -".ttl".length);
    if (!isTopicIdentifier(id)) continue;
    const got = await read(fetchFn, url, { accept: turtleType });
    if (got.status === "not-found") continue;
    if (got.status !== "ok") {
      found.push({ id, status: "invalid", problem: "unreadable" });
      continue;
    }
    const group = parseGroup(got.body, url, id);
    const stated = statedName(got.body, url);
    found.push(
      group === null
        ? {
            id,
            status: "invalid",
            problem: "not-valid",
            ...(stated === undefined ? {} : { name: stated }),
          }
        : { id, status: "valid", group, etag: got.etag },
    );
  }
  const nameOf = (g: GroupState) =>
    g.status === "valid" ? g.group.name : g.name;
  const groups = found.map((g): GroupState => {
    const name = nameOf(g);
    if (g.status !== "valid" || name === undefined) return g;
    const taken = found.some((o) => {
      const other = nameOf(o);
      return o.id !== g.id && other !== undefined && sameGroupName(name, other);
    });
    return taken
      ? { id: g.id, status: "invalid", problem: "name-taken", name }
      : g;
  });
  // A valid document whose name a document that is not valid holds is
  // invalid as well, and the other stays invalid with its own problem.
  return {
    status: "ok",
    groups: groups.sort((a, b) => a.id.localeCompare(b.id)),
  };
}

function groupQuads(url: string, group: GroupDocument): Quad[] {
  const subject = namedNode(`${url}#group`);
  return [
    DataFactory.quad(
      subject,
      namedNode(`${ns.rdf}type`),
      namedNode(`${ns.vcard}Group`),
    ),
    DataFactory.quad(
      subject,
      namedNode(`${ns.vcard}fn`),
      DataFactory.literal(group.name),
    ),
    ...group.members.map((m) =>
      DataFactory.quad(
        subject,
        namedNode(`${ns.vcard}hasMember`),
        namedNode(m),
      ),
    ),
    ...Object.entries(group.actsFor).map(([agent, person]) =>
      DataFactory.quad(
        namedNode(agent),
        namedNode(`${ns.prov}actedOnBehalfOf`),
        namedNode(person),
      ),
    ),
  ];
}

function serialise(quads: Quad[], base: string): Promise<string> {
  const writer = new Writer({
    baseIRI: base,
    prefixes: { vcard: ns.vcard, prov: ns.prov },
  });
  writer.addQuads(quads);
  return new Promise((resolve, reject) => {
    writer.end((error, result: string) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
}

/**
 * Writes a group document in full: `"none"` creates it and refuses to
 * replace one (`If-None-Match: *`); an ETag replaces exactly that
 * version. Read back. A group that breaks the form is a bug of the
 * caller, thrown before anything is sent.
 */
export async function writeGroup(
  fetchFn: typeof fetch,
  kp: string,
  group: GroupDocument,
  basedOn: "none" | { etag: string },
): Promise<DocumentWrite> {
  return writeGroupAt(fetchFn, groupUrl(kp, group.id), group, basedOn);
}

/** Writes a group document at its address, as `writeGroup` does. */
export async function writeGroupAt(
  fetchFn: typeof fetch,
  url: string,
  group: GroupDocument,
  basedOn: "none" | { etag: string },
): Promise<DocumentWrite> {
  if (!isTopicIdentifier(group.id) || !isGroupName(group.name))
    throw new TypeError("a group has an identifier and a stored name");
  group.members.forEach((m) => webId(m));
  for (const [agent, person] of Object.entries(group.actsFor))
    if (
      !group.members.includes(agent) ||
      !group.members.includes(person) ||
      person in group.actsFor
    )
      throw new TypeError("an agent acts for a member that is a person");
  const body = await serialise(groupQuads(url, group), url);
  if (basedOn !== "none") {
    // Community Solid Server 7.3.0 creates a missing resource whatever
    // If-Match says.
    const current = await read(fetchFn, url, { accept: turtleType });
    if (current.status === "not-found") return { status: "changed-elsewhere" };
    if (current.status !== "ok") return current;
    if (current.etag !== null && current.etag !== basedOn.etag)
      return { status: "changed-elsewhere" };
  }
  const written = await write(fetchFn, url, body, {
    contentType: turtleType,
    ...(basedOn === "none"
      ? { ifNoneMatch: "*" as const }
      : { ifMatch: basedOn.etag }),
  });
  if (
    written.status === "unreachable" ||
    (written.status === "failed" && written.httpStatus >= 500)
  )
    return { status: "not-confirmed" };
  if (written.status !== "written") return written;
  const back = await read(fetchFn, url, { accept: turtleType });
  if (back.status !== "ok") return { status: "not-confirmed" };
  return JSON.stringify(parseGroup(back.body, url, group.id)) ===
    JSON.stringify(parseGroup(body, url, group.id))
    ? { status: "written" }
    : { status: "not-confirmed" };
}

/** Deletes a group document on the version read, and reads it back as gone. */
export async function deleteGroup(
  fetchFn: typeof fetch,
  kp: string,
  id: string,
  etag: string,
): Promise<DocumentWrite> {
  return deleteGroupAt(fetchFn, groupUrl(kp, id), etag);
}

/** Deletes a group document at its address, as `deleteGroup` does. */
export async function deleteGroupAt(
  fetchFn: typeof fetch,
  url: string,
  etag: string,
): Promise<DocumentWrite> {
  const gone = await remove(fetchFn, url, { ifMatch: etag });
  if (gone.status !== "deleted" && gone.status !== "not-found")
    return gone.status === "changed-elsewhere"
      ? { status: "changed-elsewhere" }
      : { status: "not-confirmed" };
  const back = await read(fetchFn, url, { accept: turtleType });
  return back.status === "not-found"
    ? { status: "written" }
    : { status: "not-confirmed" };
}
