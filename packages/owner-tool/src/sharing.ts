// The sharing record and the list of shared topics, as the owner tool
// reads and writes them (task 4.1). The record (ADR-0054; specification
// 1.2, "The sharing record") holds one grant per topic and contact with
// its state; the list (ADR-0014, ADR-0044; specification 1.2, "The list
// of shared topics") names the shared topics and, per topic, the groups
// and the number of individual people who read it. Both are written on
// the version read and read back; anything not in their form is
// "invalid", never read as "no grant" or "not shared".
import {
  isTopicIdentifier,
  itemFileName,
  parseSharedTopics,
  read,
  webId,
  write,
  type Refusal,
} from "@knowledge-pods/core";
import { DataFactory, Parser, Writer, type Quad } from "n3";

const kpNs = "https://knowledge-pods.example/vocab#";
const rdfType = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const xsdInteger = "http://www.w3.org/2001/XMLSchema#integer";
const xsdBoolean = "http://www.w3.org/2001/XMLSchema#boolean";
const turtleType = "text/turtle";
const namedNode = (iri: string) => DataFactory.namedNode(iri);
const states = ["adding", "granted", "removing"] as const;

export type GrantState = (typeof states)[number];

/** One grant of the record: a topic shared with one contact. */
export interface Grant {
  /** The fragment of the grant in the record, free and unique. */
  id: string;
  topic: string;
  /** The contact's WebID, as in the address book. */
  person: string;
  /** Every agent of theirs the topic's ACL grants or is about to. */
  agents: string[];
  state: GrantState;
  /**
   * The reader joined a review not finished and the owner still owes
   * them the second look (ADR-0077); only on a grant `adding`, and
   * written only there.
   */
  secondLookOwed?: true;
  /**
   * The items the owner answered keep private on that look whose move
   * to /memory/private/ has not finished (ADR-0077), by identifier,
   * sorted; on a grant in any state.
   */
  keepPrivate?: string[];
}

/** A new fragment for a grant. */
export function newGrantId(): string {
  return `g-${crypto.randomUUID()}`;
}

export type DocumentWrite =
  /** Written and read back unchanged. */
  | { status: "written" }
  /** The document changed, appeared or went since it was read. */
  | { status: "changed-elsewhere" }
  /** Maybe written: no answer, a server error, or a read-back that differs. */
  | { status: "not-confirmed" }
  | Refusal;

export type SharingRecordRead =
  | { status: "ok"; grants: Grant[]; etag: string | null }
  /** No record: no individual grant was ever made. */
  | { status: "none" }
  /** A record not in the form of specification 1.2. */
  | { status: "invalid" }
  | Refusal;

const recordUrl = (kp: string) => `${kp}owner/sharing.ttl`;
const listUrl = (kp: string) => `${kp}settings/shared-topics.ttl`;

function parse(turtle: string, base: string): Quad[] | null {
  try {
    return new Parser({ baseIRI: base }).parse(turtle);
  } catch {
    return null;
  }
}

function parseRecord(turtle: string, url: string): Grant[] | null {
  const quads = parse(turtle, url);
  if (quads === null) return null;
  const bySubject = new Map<string, Quad[]>();
  for (const q of quads) {
    const list = bySubject.get(q.subject.value) ?? [];
    list.push(q);
    bySubject.set(q.subject.value, list);
  }
  const grants: Grant[] = [];
  for (const [subject, own] of bySubject) {
    // Only a fragment the owner tool itself would write (`newGrantId`).
    if (
      !subject.startsWith(`${url}#`) ||
      !/^[A-Za-z0-9-]{1,64}$/.test(subject.slice(url.length + 1))
    )
      return null;
    const of = (local: string) =>
      own.filter((q) => q.predicate.value === `${kpNs}${local}`);
    const type = own.filter((q) => q.predicate.value === rdfType);
    const [topic] = of("topic");
    const [person] = of("person");
    const [state] = of("grantState");
    const owed = of("secondLookOwed");
    const kept = of("keepPrivate");
    const known =
      type.length +
      of("topic").length +
      of("person").length +
      of("grantState").length +
      of("grantedAgent").length +
      owed.length +
      kept.length;
    const stateName = state?.object.value.startsWith(kpNs)
      ? state.object.value.slice(kpNs.length)
      : null;
    if (
      known !== own.length ||
      type.length !== 1 ||
      type[0]?.object.value !== `${kpNs}Grant` ||
      of("topic").length !== 1 ||
      of("person").length !== 1 ||
      of("grantState").length !== 1 ||
      topic?.object.termType !== "Literal" ||
      !isTopicIdentifier(topic.object.value) ||
      person?.object.termType !== "NamedNode" ||
      !isWebId(person.object.value) ||
      state?.object.termType !== "NamedNode" ||
      !(states as readonly string[]).includes(stateName ?? "") ||
      of("grantedAgent").some(
        (q) => q.object.termType !== "NamedNode" || !isWebId(q.object.value),
      ) ||
      owed.length > 1 ||
      owed.some(
        (q) =>
          stateName !== "adding" ||
          q.object.termType !== "Literal" ||
          q.object.value !== "true" ||
          q.object.datatype.value !== xsdBoolean,
      ) ||
      kept.some(
        (q) => q.object.termType !== "NamedNode" || !isItemId(q.object.value),
      )
    )
      return null;
    grants.push({
      id: subject.slice(url.length + 1),
      topic: topic.object.value,
      person: person.object.value,
      agents: of("grantedAgent")
        .map((q) => q.object.value)
        .sort(),
      state: stateName as GrantState,
      ...(owed.length === 1 ? { secondLookOwed: true as const } : {}),
      ...(kept.length > 0
        ? { keepPrivate: kept.map((q) => q.object.value).sort() }
        : {}),
    });
  }
  if (!unique(grants)) return null;
  return grants.sort((a, b) => a.id.localeCompare(b.id));
}

function isItemId(value: string): boolean {
  try {
    itemFileName(value);
    return true;
  } catch {
    return false;
  }
}

function isWebId(value: string): boolean {
  try {
    webId(value);
    return true;
  } catch {
    return false;
  }
}

// One grant per topic and contact (specification 1.2).
const unique = (grants: Grant[]) =>
  new Set(grants.map((g) => `${g.topic} ${g.person}`)).size === grants.length;

/** Reads the sharing record, signed in as the owner. */
export async function readSharingRecord(
  fetchFn: typeof fetch,
  kp: string,
): Promise<SharingRecordRead> {
  const url = recordUrl(kp);
  const result = await read(fetchFn, url, { accept: turtleType });
  if (result.status === "not-found") return { status: "none" };
  if (result.status !== "ok") return result;
  const grants = parseRecord(result.body, url);
  if (grants === null) return { status: "invalid" };
  return { status: "ok", grants, etag: result.etag };
}

function recordQuads(url: string, grants: Grant[]): Quad[] {
  return grants.flatMap((g) => {
    const subject = namedNode(`${url}#${g.id}`);
    const quad = (predicate: string, object: Quad["object"]) =>
      DataFactory.quad(subject, namedNode(predicate), object);
    return [
      quad(rdfType, namedNode(`${kpNs}Grant`)),
      quad(`${kpNs}topic`, DataFactory.literal(g.topic)),
      quad(`${kpNs}person`, namedNode(g.person)),
      ...[...new Set(g.agents)]
        .sort()
        .map((a) => quad(`${kpNs}grantedAgent`, namedNode(a))),
      quad(`${kpNs}grantState`, namedNode(`${kpNs}${g.state}`)),
      // Only a grant `adding` owes the look (specification 1.2).
      ...(g.secondLookOwed === true && g.state === "adding"
        ? [
            quad(
              `${kpNs}secondLookOwed`,
              DataFactory.literal("true", namedNode(xsdBoolean)),
            ),
          ]
        : []),
      ...[...new Set(g.keepPrivate ?? [])]
        .sort()
        .map((i) => quad(`${kpNs}keepPrivate`, namedNode(i))),
    ];
  });
}

/**
 * Writes the whole sharing record: `basedOn` `"none"` creates it and
 * refuses to replace one; an ETag replaces exactly that version. A
 * record that would break its own form is a bug of the caller, thrown
 * before anything is sent.
 */
export async function writeSharingRecord(
  fetchFn: typeof fetch,
  options: {
    kp: string;
    grants: Grant[];
    basedOn: "none" | { etag: string };
  },
): Promise<DocumentWrite> {
  const url = recordUrl(options.kp);
  for (const g of options.grants) {
    webId(g.person);
    g.agents.forEach((a) => webId(a));
    if (!isTopicIdentifier(g.topic) || !/^[A-Za-z0-9-]{1,64}$/.test(g.id))
      throw new TypeError("a grant names a topic and a fragment");
  }
  if (!unique(options.grants))
    throw new TypeError("one grant per topic and contact");
  const body = await serialise(recordQuads(url, options.grants), url);
  const done = await conditionalWrite(fetchFn, url, body, options.basedOn);
  if (done !== null) return done;
  const back = await read(fetchFn, url, { accept: turtleType });
  if (back.status !== "ok") return { status: "not-confirmed" };
  const grants = parseRecord(back.body, url);
  const expected = parseRecord(body, url);
  return grants !== null && JSON.stringify(grants) === JSON.stringify(expected)
    ? { status: "written" }
    : { status: "not-confirmed" };
}

/** An entry of the list of shared topics (ADR-0044). */
export interface SharedEntry {
  topic: string;
  /** The names of the groups that read it. */
  groups: string[];
  /** Individual people who read it; null: "readers not known". */
  individual: number | null;
}

export type SharedTopicsRead =
  | { status: "ok"; entries: SharedEntry[]; etag: string | null }
  | { status: "none" }
  | { status: "invalid" }
  | Refusal;

function parseList(turtle: string, url: string): SharedEntry[] | null {
  // The memory server's reading of the list decides what is valid.
  const valid = parseSharedTopics(turtle, url);
  if (valid.status !== "ok") return null;
  const quads = parse(turtle, url) ?? [];
  const entries: SharedEntry[] = [];
  for (const topic of [...new Set(valid.topics)].sort()) {
    const own = quads.filter((q) => q.subject.value === `${url}#${topic}`);
    const groups = own
      .filter((q) => q.predicate.value === `${kpNs}readingGroupName`)
      .map((q) => q.object.value)
      .sort();
    const counts = own.filter(
      (q) => q.predicate.value === `${kpNs}individualReaders`,
    );
    const [count] = counts;
    if (
      counts.length > 1 ||
      (count !== undefined &&
        (count.object.termType !== "Literal" ||
          count.object.datatype.value !== xsdInteger ||
          !/^(0|[1-9][0-9]*)$/.test(count.object.value)))
    )
      return null;
    entries.push({
      topic,
      groups,
      individual: count === undefined ? null : Number(count.object.value),
    });
  }
  return entries;
}

/** Reads the list of shared topics, signed in as the owner. */
export async function readSharedTopicsList(
  fetchFn: typeof fetch,
  kp: string,
): Promise<SharedTopicsRead> {
  const url = listUrl(kp);
  const result = await read(fetchFn, url, { accept: turtleType });
  if (result.status === "not-found") return { status: "none" };
  if (result.status !== "ok") return result;
  const entries = parseList(result.body, url);
  if (entries === null) return { status: "invalid" };
  return { status: "ok", entries, etag: result.etag };
}

function listQuads(url: string, entries: SharedEntry[]): Quad[] {
  const self = namedNode(url);
  return entries.flatMap((e) => {
    const node = namedNode(`${url}#${e.topic}`);
    return [
      DataFactory.quad(
        self,
        namedNode(`${kpNs}sharedTopic`),
        DataFactory.literal(e.topic),
      ),
      ...[...e.groups]
        .sort()
        .map((g) =>
          DataFactory.quad(
            node,
            namedNode(`${kpNs}readingGroupName`),
            DataFactory.literal(g),
          ),
        ),
      ...(e.individual === null
        ? []
        : [
            DataFactory.quad(
              node,
              namedNode(`${kpNs}individualReaders`),
              DataFactory.literal(String(e.individual), namedNode(xsdInteger)),
            ),
          ]),
    ];
  });
}

/**
 * Writes the whole list of shared topics on the version read, as `kp
 * init` created it; read back. An entry that breaks the form is a bug of
 * the caller, thrown before anything is sent.
 */
export async function writeSharedTopicsList(
  fetchFn: typeof fetch,
  options: { kp: string; entries: SharedEntry[]; basedOn: { etag: string } },
): Promise<DocumentWrite> {
  const url = listUrl(options.kp);
  for (const e of options.entries)
    if (
      !isTopicIdentifier(e.topic) ||
      (e.individual !== null &&
        (!Number.isInteger(e.individual) || e.individual < 0))
    )
      throw new TypeError("an entry names a topic and a count of 0 or more");
  if (
    new Set(options.entries.map((e) => e.topic)).size !== options.entries.length
  )
    throw new TypeError("one entry per topic");
  const body = await serialise(listQuads(url, options.entries), url);
  const done = await conditionalWrite(fetchFn, url, body, options.basedOn);
  if (done !== null) return done;
  const back = await read(fetchFn, url, { accept: turtleType });
  if (back.status !== "ok") return { status: "not-confirmed" };
  const entries = parseList(back.body, url);
  const expected = parseList(body, url);
  return entries !== null &&
    JSON.stringify(entries) === JSON.stringify(expected)
    ? { status: "written" }
    : { status: "not-confirmed" };
}

// A write on the version read: null when it was written, else the
// answer. Community Solid Server creates a missing resource whatever
// If-Match says, so a document gone since it was read is checked first.
async function conditionalWrite(
  fetchFn: typeof fetch,
  url: string,
  body: string,
  basedOn: "none" | { etag: string },
): Promise<DocumentWrite | null> {
  if (basedOn !== "none") {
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
  if (written.status === "written") return null;
  if (
    written.status === "unreachable" ||
    (written.status === "failed" && written.httpStatus >= 500)
  )
    return { status: "not-confirmed" };
  return written;
}

function serialise(quads: Quad[], base: string): Promise<string> {
  const writer = new Writer({ baseIRI: base, prefixes: { kp: kpNs } });
  writer.addQuads(quads);
  return new Promise((resolve, reject) => {
    writer.end((error, result: string) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
}
