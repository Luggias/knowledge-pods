// The owner's topic list, `settings/topics.ttl`, and `always_ask` in
// `privacy.md`, as `kp topic add`, `kp topic remove` and `kp topic
// rename` change them (specification 1.2, 1.5; ADR-0024, ADR-0041).
// Every write is conditional on the version read and read back; a
// change elsewhere stops at once (specification 1.5, Errors).
import {
  list,
  parsePrivacy,
  parseTopicList,
  read,
  remove,
  withAlwaysAsk,
  write,
  type ListedTopic,
} from "@knowledge-pods/core";
import { DataFactory, Parser, Writer, type Quad } from "n3";
import { dropSharedEntry, removeTopicGrants } from "./share.js";
import { stopped, type ShareStop } from "./stops.js";

const turtleType = "text/turtle";
const ns = {
  kp: "https://knowledge-pods.example/vocab#",
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  rdfs: "http://www.w3.org/2000/01/rdf-schema#",
};
const namedNode = (iri: string) => DataFactory.namedNode(iri);
const literal = (value: string) => DataFactory.literal(value);
const quad = (
  subject: ReturnType<typeof namedNode>,
  predicate: ReturnType<typeof namedNode>,
  object: ReturnType<typeof namedNode> | ReturnType<typeof literal>,
) => DataFactory.quad(subject, predicate, object);

export const topicListUrl = (kp: string) => `${kp}settings/topics.ttl`;
const privacyUrl = (kp: string) => `${kp}settings/privacy.md`;
const folderOf = (kp: string, topic: string) => `${kp}memory/${topic}/`;

export interface TopicList {
  quads: Quad[];
  topics: ListedTopic[];
  /** The topics a pending rename goes to (`kp:renamedTo`), by old name. */
  renamedTo: Map<string, string>;
  etag: string;
}

/** Reads the topic list with the version to write on. */
export async function readTopicList(
  fetchFn: typeof fetch,
  kp: string,
): Promise<TopicList | ShareStop> {
  const url = topicListUrl(kp);
  const got = await read(fetchFn, url, { accept: turtleType });
  if (got.status !== "ok") return stopped("topics", got);
  const parsed = parseTopicList(got.body, url);
  let quads: Quad[];
  try {
    quads = new Parser({ baseIRI: url }).parse(got.body);
  } catch {
    return stopped("topics", { status: "topics-invalid" });
  }
  if (parsed.status !== "ok")
    return stopped("topics", { status: "topics-invalid" });
  if (got.etag === null) return stopped("topics", { status: "no-version" });
  const renamedTo = new Map<string, string>();
  for (const q of quads)
    if (
      q.predicate.value === `${ns.kp}renamedTo` &&
      q.subject.value.startsWith(`${url}#`) &&
      q.object.value.startsWith(`${url}#`)
    )
      renamedTo.set(
        q.subject.value.slice(url.length + 1),
        q.object.value.slice(url.length + 1),
      );
  return { quads, topics: parsed.topics, renamedTo, etag: got.etag };
}

/** The statements of one topic of the list (specification 1.2). */
export function topicQuads(
  kp: string,
  identifier: string,
  label: string | null,
): Quad[] {
  const subject = namedNode(`${topicListUrl(kp)}#${identifier}`);
  return [
    quad(subject, namedNode(`${ns.rdf}type`), namedNode(`${ns.kp}Topic`)),
    quad(subject, namedNode(`${ns.kp}topicIdentifier`), literal(identifier)),
    ...(label === null
      ? []
      : [quad(subject, namedNode(`${ns.rdfs}label`), literal(label))]),
  ];
}

/** The list without every statement about `identifier`. */
export function withoutTopic(
  kp: string,
  quads: Quad[],
  identifier: string,
): Quad[] {
  const subject = `${topicListUrl(kp)}#${identifier}`;
  return quads.filter((q) => q.subject.value !== subject);
}

function serialise(quads: Quad[], base: string): Promise<string> {
  const writer = new Writer({
    baseIRI: base,
    prefixes: { kp: ns.kp, rdfs: ns.rdfs },
  });
  writer.addQuads(quads);
  return new Promise((resolve, reject) => {
    writer.end((error, result: string) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
}

// The list as the parser reads it, with the pending renames, to compare
// what was written with what was meant.
const shape = (quads: string, url: string) => {
  const parsed = parseTopicList(quads, url);
  if (parsed.status !== "ok") return null;
  return JSON.stringify(
    [...parsed.topics].sort((a, b) => a.identifier.localeCompare(b.identifier)),
  );
};

/**
 * Writes the topic list on the version read and reads it back; null
 * when it was written.
 */
export async function writeTopicList(
  fetchFn: typeof fetch,
  kp: string,
  quads: Quad[],
  basedOn: string,
): Promise<ShareStop | null> {
  const url = topicListUrl(kp);
  const body = await serialise(quads, url);
  // CSS 7.3.0 creates a missing resource whatever If-Match says.
  const current = await read(fetchFn, url, { accept: turtleType });
  if (current.status === "not-found")
    return stopped("topics", { status: "changed-elsewhere" });
  if (current.status !== "ok") return stopped("topics", current);
  if (current.etag !== null && current.etag !== basedOn)
    return stopped("topics", { status: "changed-elsewhere" });
  const written = await write(fetchFn, url, body, {
    contentType: turtleType,
    ifMatch: basedOn,
  });
  if (written.status !== "written") return stopped("topics", written);
  const back = await read(fetchFn, url, { accept: turtleType });
  if (back.status !== "ok")
    return stopped("topics", { status: "not-confirmed" });
  const renames = (text: string) =>
    [...text.matchAll(/renamedTo/g)].length.toString();
  return shape(back.body, url) === shape(body, url) &&
    renames(back.body) === renames(body)
    ? null
    : stopped("topics", { status: "not-confirmed" });
}

/**
 * `always_ask` as `privacy.md` names it now, with the version to write
 * on; null when there is no `privacy.md`. A file that is not valid
 * against the topic list stops: nothing is written over it (ADR-0024).
 */
export async function readAlwaysAsk(
  fetchFn: typeof fetch,
  kp: string,
  topics: string[],
): Promise<
  { ask: string[]; markdown: string; etag: string } | null | ShareStop
> {
  const got = await read(fetchFn, privacyUrl(kp));
  if (got.status === "not-found") return null;
  if (got.status !== "ok") return stopped("privacy", got);
  const parsed = parsePrivacy(got.body, topics);
  if (parsed.status !== "ok")
    return stopped("privacy", { status: "privacy-invalid" });
  if (got.etag === null) return stopped("privacy", { status: "no-version" });
  return { ask: parsed.alwaysAsk, markdown: got.body, etag: got.etag };
}

/**
 * Changes `always_ask` in `privacy.md`, everything else kept, on the
 * version read, and reads it back; `topics` is the topic list the
 * result must be valid against. Nothing is written when nothing
 * changes or there is no `privacy.md`.
 */
export async function changeAlwaysAsk(
  fetchFn: typeof fetch,
  kp: string,
  topics: string[],
  change: (ask: string[]) => string[],
): Promise<ShareStop | null> {
  const current = await readAlwaysAsk(fetchFn, kp, topics);
  if (current === null) return null;
  if ("status" in current) return current;
  const ask = change(current.ask);
  if (JSON.stringify(ask) === JSON.stringify(current.ask)) return null;
  const body = withAlwaysAsk(current.markdown, topics, ask);
  if (body === null) return stopped("privacy", { status: "privacy-invalid" });
  const written = await write(fetchFn, privacyUrl(kp), body, {
    contentType: "text/markdown",
    ifMatch: current.etag,
  });
  if (written.status !== "written") return stopped("privacy", written);
  const back = await read(fetchFn, privacyUrl(kp));
  return back.status === "ok" && back.body === body
    ? null
    : stopped("privacy", { status: "not-confirmed" });
}

export type AddTopicResult = { status: "added" } | { status: "exists" };

/**
 * `kp topic add` (specification 1.5): the container first, then the
 * entry (ADR-0024; specification 1.2). A container that is there
 * already, left by an addition that stopped, is kept. A name the list
 * holds, or that a pending rename goes to, exists.
 */
export async function addTopic(
  fetchFn: typeof fetch,
  options: { kp: string; topic: string; label: string | null },
): Promise<AddTopicResult | ShareStop> {
  const { kp, topic, label } = options;
  const listed = await readTopicList(fetchFn, kp);
  if ("status" in listed) return listed;
  if (
    listed.topics.some((t) => t.identifier === topic) ||
    [...listed.renamedTo.values()].includes(topic)
  )
    return { status: "exists" };
  const folder = await ensureFolder(fetchFn, folderOf(kp, topic));
  if (folder !== null) return folder;
  const stop = await writeTopicList(
    fetchFn,
    kp,
    [...listed.quads, ...topicQuads(kp, topic, label)],
    listed.etag,
  );
  return stop ?? { status: "added" };
}

/** Creates an empty container where there is none. */
export async function ensureFolder(
  fetchFn: typeof fetch,
  url: string,
): Promise<ShareStop | null> {
  const there = await read(fetchFn, url, { accept: turtleType });
  if (there.status === "ok") return null;
  if (there.status !== "not-found") return stopped("folder", there);
  const made = await write(fetchFn, url, "", {
    contentType: turtleType,
    ifNoneMatch: "*",
  });
  return made.status === "written" ? null : stopped("folder", made);
}

export type RemoveTopicResult =
  | { status: "removed" }
  | { status: "topic-unknown" }
  | { status: "topic-not-empty"; members: number };

/**
 * `kp topic remove` (specification 1.5; ADR-0024, ADR-0041): an empty
 * topic only. Every grant of the topic leaves the sharing record first,
 * as a removal does; then the container, the identifier in
 * `always_ask`, the entry of the topic list, and last the entry of the
 * list of shared topics. A removal that stopped after its container
 * was gone is completed from there.
 */
export async function removeTopic(
  fetchFn: typeof fetch,
  options: { kp: string; owner: string; topic: string },
): Promise<RemoveTopicResult | ShareStop> {
  const { kp, topic } = options;
  const listed = await readTopicList(fetchFn, kp);
  if ("status" in listed) return listed;
  const entry = listed.topics.find((t) => t.identifier === topic);
  if (entry === undefined || entry.renamed) return { status: "topic-unknown" };
  const folder = folderOf(kp, topic);
  const members = await list(fetchFn, folder);
  if (members.status === "ok") {
    const count = members.members.length + members.dropped.length;
    if (count > 0) return { status: "topic-not-empty", members: count };
  } else if (members.status !== "not-found") return stopped("folder", members);
  // privacy.md is checked before anything goes, so that an invalid file
  // does not stop the removal half-way.
  const identifiers = listed.topics.map((t) => t.identifier);
  const privacy = await readAlwaysAsk(fetchFn, kp, identifiers);
  if (privacy !== null && "status" in privacy) return privacy;

  const grants = await removeTopicGrants(fetchFn, options);
  if (!Array.isArray(grants)) return grants;
  if (members.status === "ok") {
    const gone = await remove(fetchFn, folder);
    if (gone.status !== "deleted" && gone.status !== "not-found")
      return stopped("folder", gone);
    const back = await read(fetchFn, folder, { accept: turtleType });
    if (back.status !== "not-found")
      return stopped("folder", { status: "not-confirmed" });
  }
  const ask = await changeAlwaysAsk(fetchFn, kp, identifiers, (a) =>
    a.filter((t) => t !== topic),
  );
  if (ask !== null) return ask;
  const again = await readTopicList(fetchFn, kp);
  if ("status" in again) return again;
  const stop = await writeTopicList(
    fetchFn,
    kp,
    withoutTopic(kp, again.quads, topic),
    again.etag,
  );
  if (stop !== null) return stop;
  return (await dropSharedEntry(fetchFn, kp, topic)) ?? { status: "removed" };
}
