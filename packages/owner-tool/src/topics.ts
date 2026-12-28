// The owner's topic list, `settings/topics.ttl`, and `always_ask` in
// `privacy.md`, as `kp topic add`, `kp topic remove` and `kp topic
// rename` change them (specification 1.2, 1.5; ADR-0024, ADR-0041).
// Every write is conditional on the version read and read back; a
// change elsewhere stops at once (specification 1.5, Errors).
import {
  aclAddress,
  list,
  parsePrivacy,
  parseTopicList,
  read,
  readGrantDirectory,
  remove,
  withAlwaysAsk,
  write,
  type ListedTopic,
} from "@knowledge-pods/core";
import { DataFactory, Parser, Writer, type Quad } from "n3";
import {
  aclState,
  changeDirectory,
  directoryPerson,
  dropSharedEntry,
  enterRenamedEntry,
  isWebId,
  peopleConfirmedFor,
  removeTopicGrants,
  updateBoth,
} from "./share.js";
import { readAddressBook } from "./contacts.js";
import { newGrantId, readSharingRecord } from "./sharing.js";
import { readTopicAcl } from "./topic-acl.js";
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

// ------------------------------------------------------------ rename

export type RenameResult =
  | { status: "renamed" }
  | { status: "topic-unknown" }
  | { status: "topic-exists" }
  | { status: "rename-grant-unfinished" }
  /** Stopped after the rename was recorded: completed on the next run. */
  | { status: "half-way"; stop: ShareStop }
  | ShareStop;

/**
 * `kp topic rename <from> <to>` (ADR-0041; specification 1.5). A topic
 * with a grant that is not `granted`, or that owes the second look or
 * holds keep private answers (ADR-0077), is refused until that grant is
 * completed, cancelled or removed; the grants follow the rename (#139,
 * ADR-0078). Step 1
 * records the rename as pending on the old topic, with the new name
 * entered in the same write (ADR-0024); the rest is `completeRename`.
 * A rename of `from` to `to` that is pending already is completed.
 */
export async function renameTopic(
  fetchFn: typeof fetch,
  options: { kp: string; owner: string; from: string; to: string },
): Promise<RenameResult> {
  const { kp, from, to } = options;
  const listed = await readTopicList(fetchFn, kp);
  if ("status" in listed) return listed;
  const pending = listed.renamedTo.get(from);
  if (pending !== undefined && pending !== to)
    return { status: "topic-unknown" };
  if (pending === undefined) {
    if (!listed.topics.some((t) => t.identifier === from))
      return { status: "topic-unknown" };
    if (
      listed.topics.some((t) => t.identifier === to) ||
      [...listed.renamedTo.values()].includes(to)
    )
      return { status: "topic-exists" };
    const record = await readSharingRecord(fetchFn, kp);
    if (record.status === "invalid")
      return stopped("record", { status: "record-invalid" });
    if (record.status !== "ok" && record.status !== "none")
      return stopped("record", record);
    if (
      record.status === "ok" &&
      [...record.grants, ...record.groupGrants].some(
        (g) =>
          g.topic === from &&
          (g.state !== "granted" ||
            g.secondLookOwed === true ||
            (g.keepPrivate?.length ?? 0) > 0),
      )
    )
      return { status: "rename-grant-unfinished" };
    // privacy.md is checked before anything is written, so that an
    // invalid file cannot stop the rename half-way.
    const privacy = await readAlwaysAsk(
      fetchFn,
      kp,
      listed.topics.map((t) => t.identifier),
    );
    if (privacy !== null && "status" in privacy) return privacy;
    const subject = `${topicListUrl(kp)}#${from}`;
    const stop = await writeTopicList(
      fetchFn,
      kp,
      [
        ...listed.quads,
        quad(
          namedNode(subject),
          namedNode(`${ns.kp}renamedTo`),
          namedNode(`${topicListUrl(kp)}#${to}`),
        ),
        ...topicQuads(kp, to, null),
      ],
      listed.etag,
    );
    if (stop !== null) return stop;
  }
  const stop = await completeRename(fetchFn, options);
  return stop === null ? { status: "renamed" } : { status: "half-way", stop };
}

/**
 * Completes every rename the topic list records as pending, except
 * that of `except` (ADR-0041: on the next run). Returns each with its
 * stop, or null where it was completed.
 */
export async function completePendingRenames(
  fetchFn: typeof fetch,
  options: { kp: string; owner: string; except?: string },
): Promise<{ from: string; to: string; stop: ShareStop | null }[] | ShareStop> {
  const listed = await readTopicList(fetchFn, options.kp);
  if ("status" in listed) return listed;
  const done = [];
  for (const [from, to] of listed.renamedTo) {
    if (from === options.except) continue;
    const stop = await completeRename(fetchFn, {
      kp: options.kp,
      owner: options.owner,
      from,
      to,
    });
    done.push({ from, to, stop });
  }
  return done;
}

// Steps 1 (its other half) to 7 of ADR-0041, each one done again
// without harm, so that a run that stopped goes on from where it was.
async function completeRename(
  fetchFn: typeof fetch,
  options: { kp: string; owner: string; from: string; to: string },
): Promise<ShareStop | null> {
  const { kp, from, to } = options;
  const oldFolder = folderOf(kp, from);
  const newFolder = folderOf(kp, to);
  const ids = async () => {
    const listed = await readTopicList(fetchFn, kp);
    return "status" in listed ? listed : listed.topics.map((t) => t.identifier);
  };

  // 1. The grants of the old topic, copied to the new name in one write
  // of the record, read back (#139, ADR-0078); then the entry in the
  // list of shared topics, and always_ask: the new identifier enters
  // while the old is still there (ADR-0024).
  const grantsCopied = await copyGrants(fetchFn, kp, from, to);
  if (grantsCopied !== null) return grantsCopied;
  const entry = await enterRenamedEntry(fetchFn, options);
  if (entry !== null) return entry;
  const topics = await ids();
  if (!Array.isArray(topics)) return topics;
  const asked = await changeAlwaysAsk(fetchFn, kp, topics, (a) =>
    a.includes(from) && !a.includes(to) ? [...a, to] : a,
  );
  if (asked !== null) return asked;

  // 2. The new container, with the old one's ACL and so its readers.
  const made = await ensureFolder(fetchFn, newFolder);
  if (made !== null) return made;
  const members = await list(fetchFn, oldFolder);
  const oldThere = members.status === "ok";
  if (!oldThere && members.status !== "not-found")
    return stopped("copy", members);
  if (oldThere) {
    // The old ACL still grants a reader whose removal is not finished: it
    // is copied only once that reader is out of it.
    const record = await readSharingRecord(fetchFn, kp);
    if (record.status === "invalid")
      return stopped("record", { status: "record-invalid" });
    if (record.status !== "ok" && record.status !== "none")
      return stopped("record", record);
    if (
      record.status === "ok" &&
      [...record.grants, ...record.groupGrants].some(
        (g) => g.topic === from && g.state === "removing",
      )
    )
      return stopped("acl", { status: "removal-not-finished" });
    const acl = await copyAcl(fetchFn, oldFolder, newFolder);
    if (acl !== null) return acl;
  }

  // 3. Every member copied, `topic` rewritten; a copy under the new name
  // that is there already is the one kept.
  const copied: string[] = [];
  if (oldThere) {
    if (members.dropped.length > 0)
      return stopped("copy", { status: "not-an-item" });
    for (const member of members.members) {
      const name = member.slice(oldFolder.length);
      if (name.endsWith("/")) return stopped("copy", { status: "not-an-item" });
      const got = await read(fetchFn, member);
      if (got.status !== "ok") return stopped("copy", got);
      const body = retopic(got.body, from, to) ?? got.body;
      const written = await write(fetchFn, `${newFolder}${name}`, body, {
        contentType: got.contentType,
        ifNoneMatch: "*",
      });
      if (
        written.status !== "written" &&
        written.status !== "changed-elsewhere"
      )
        return stopped("copy", written);
      copied.push(member);
    }
  }

  // 4. The items in /memory/private/ that name the old topic.
  const privateStop = await rewritePrivate(fetchFn, kp, from, to);
  if (privateStop !== null) return privateStop;

  // 5. The grant directories: every agent the new container's ACL
  // grants lists it in place of the old one.
  const dirs = await moveDirectories(fetchFn, options);
  if (dirs !== null) return dirs;

  // 6. The copied members, then the old container with its ACL.
  if (oldThere) {
    for (const member of copied) {
      const gone = await remove(fetchFn, member);
      if (gone.status !== "deleted" && gone.status !== "not-found")
        return stopped("delete", gone);
    }
    const gone = await remove(fetchFn, oldFolder);
    if (gone.status !== "deleted" && gone.status !== "not-found")
      return stopped("delete", gone);
  }

  // The old name's grants leave the record, its container and ACL gone.
  const left = await updateBoth(fetchFn, kp, "record", (r) => ({
    grants: r.grants.filter((g) => g.topic !== from),
    groupGrants: r.groupGrants.filter((g) => g.topic !== from),
  }));
  if ("status" in left) return left;

  // 7. The old name leaves always_ask, then the topic list with the
  // pending record, then the list of shared topics.
  const before = await ids();
  if (!Array.isArray(before)) return before;
  const unasked = await changeAlwaysAsk(fetchFn, kp, before, (a) =>
    a.filter((t) => t !== from),
  );
  if (unasked !== null) return unasked;
  const listed = await readTopicList(fetchFn, kp);
  if ("status" in listed) return listed;
  if (listed.topics.some((t) => t.identifier === from)) {
    const stop = await writeTopicList(
      fetchFn,
      kp,
      withoutTopic(kp, listed.quads, from),
      listed.etag,
    );
    if (stop !== null) return stop;
  }
  return dropSharedEntry(fetchFn, kp, from);
}

// Every grant of `from`, with its state and agents, copied to `to` in
// one write of the record; nothing once `to` has grants, or once the
// old name's grants have left.
async function copyGrants(
  fetchFn: typeof fetch,
  kp: string,
  from: string,
  to: string,
): Promise<ShareStop | null> {
  const record = await readSharingRecord(fetchFn, kp);
  if (record.status === "none") return null;
  if (record.status === "invalid")
    return stopped("record", { status: "record-invalid" });
  if (record.status !== "ok") return stopped("record", record);
  const all = [...record.grants, ...record.groupGrants];
  if (!all.some((g) => g.topic === from) || all.some((g) => g.topic === to))
    return null;
  const done = await updateBoth(fetchFn, kp, "record", (r) =>
    [...r.grants, ...r.groupGrants].some((g) => g.topic === to)
      ? r
      : {
          grants: [
            ...r.grants,
            ...r.grants
              .filter((g) => g.topic === from)
              .map((g) => ({ ...g, id: newGrantId(), topic: to })),
          ],
          groupGrants: [
            ...r.groupGrants,
            ...r.groupGrants
              .filter((g) => g.topic === from)
              .map((g) => ({ ...g, id: newGrantId(), topic: to })),
          ],
        },
  );
  return "status" in done ? done : null;
}

// Step 5: the grant directory of each agent the new container's ACL
// grants, other than the owner's, gets the new container in place of the
// old one. The person comes from the contact grants and the address book,
// never from a group document, which a hand edit can change; for an agent
// neither names, the directory's ACL stays as it is.
async function moveDirectories(
  fetchFn: typeof fetch,
  options: { kp: string; owner: string; from: string; to: string },
): Promise<ShareStop | null> {
  const { kp, owner, from, to } = options;
  const acl = await aclState(fetchFn, {
    kp,
    owner,
    topic: to,
    contact: { person: owner, agents: [] },
  });
  if ("status" in acl) return acl;
  // A read that is refused stops the rename half-way, so that the next
  // run moves the directories it could not.
  const book = await readAddressBook(fetchFn, kp);
  if (
    book.status !== "ok" &&
    book.status !== "none" &&
    book.status !== "invalid"
  )
    return stopped("contacts", book);
  const record = await readSharingRecord(fetchFn, kp);
  if (
    record.status !== "ok" &&
    record.status !== "none" &&
    record.status !== "invalid"
  )
    return stopped("record", record);
  for (const agent of acl.others) {
    if (!isWebId(agent)) continue;
    // A directory that lacks the old name does not get the new one: the
    // comparison of every run enters what is missing, or reports it.
    const now = await readGrantDirectory(fetchFn, kp, agent);
    if (now.status !== "ok" && now.status !== "none")
      return stopped("grant-directory", now);
    if (now.status === "none" || !now.containers.includes(folderOf(kp, from)))
      continue;
    const person = directoryPerson(
      owner,
      peopleConfirmedFor(
        agent,
        record.status === "ok" ? record.grants : [],
        book.status === "ok" ? book.contacts : [],
      ),
    );
    const added = await changeDirectory(
      fetchFn,
      { kp, owner, topic: to },
      agent,
      person,
      true,
    );
    if (added !== null) return added;
    const gone = await changeDirectory(
      fetchFn,
      { kp, owner, topic: from },
      agent,
      person,
      false,
    );
    if (gone !== null) return gone;
  }
  return null;
}

// A JSON-LD document whose `topic` is `from`, with `to` in its place;
// null for anything else, which is copied as it is.
function retopic(body: string, from: string, to: string): string | null {
  try {
    const value = JSON.parse(body) as unknown;
    if (
      value === null ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      (value as { topic?: unknown }).topic !== from
    )
      return null;
    return JSON.stringify({ ...value, topic: to });
  } catch {
    return null;
  }
}

async function rewritePrivate(
  fetchFn: typeof fetch,
  kp: string,
  from: string,
  to: string,
): Promise<ShareStop | null> {
  const members = await list(fetchFn, `${kp}memory/private/`);
  if (members.status === "not-found") return null;
  if (members.status !== "ok") return stopped("private", members);
  for (const member of members.members) {
    if (member.endsWith("/")) continue;
    const got = await read(fetchFn, member);
    if (got.status !== "ok") return stopped("private", got);
    const body = retopic(got.body, from, to);
    if (body === null) continue;
    if (got.etag === null) return stopped("private", { status: "no-version" });
    const written = await write(fetchFn, member, body, {
      contentType: got.contentType,
      ifMatch: got.etag,
    });
    if (written.status !== "written") return stopped("private", written);
  }
  return null;
}

// The old container's own ACL, written for the new one with its
// addresses moved; nothing when it has none (both inherit memory/.acl)
// or the new one has its own already (a run that stopped after it).
async function copyAcl(
  fetchFn: typeof fetch,
  oldFolder: string,
  newFolder: string,
): Promise<ShareStop | null> {
  const old = await readTopicAcl(fetchFn, oldFolder);
  if (old.status === "none") return null;
  if (old.status === "not-turtle")
    return stopped("acl", { status: "acl-invalid" });
  if (old.status !== "ok") return stopped("acl", old);
  const address = await aclAddress(fetchFn, newFolder);
  if (address.status !== "ok") return stopped("acl", address);
  const rest = address.url.slice(newFolder.length);
  if (!address.url.startsWith(newFolder) || rest === "" || /[/?#]/.test(rest))
    return stopped("acl", { status: "no-acl" });
  let quads: Quad[];
  try {
    quads = new Parser({ baseIRI: old.url }).parse(old.turtle);
  } catch {
    return stopped("acl", { status: "acl-invalid" });
  }
  const moved = (term: Quad["subject"] | Quad["object"]) => {
    if (term.termType !== "NamedNode") return term;
    if (term.value === oldFolder) return namedNode(newFolder);
    if (term.value.startsWith(`${old.url}#`))
      return namedNode(`${address.url}${term.value.slice(old.url.length)}`);
    return term;
  };
  const rebased = quads.map((q) =>
    DataFactory.quad(
      moved(q.subject) as Quad["subject"],
      q.predicate,
      moved(q.object),
    ),
  );
  const writer = new Writer({
    baseIRI: address.url,
    prefixes: { acl: "http://www.w3.org/ns/auth/acl#" },
  });
  writer.addQuads(rebased);
  const body = await new Promise<string>((resolve, reject) => {
    writer.end((error, result: string) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
  const written = await write(fetchFn, address.url, body, {
    contentType: turtleType,
    ifNoneMatch: "*",
  });
  return written.status === "written" || written.status === "changed-elsewhere"
    ? null
    : stopped("acl", written);
}

// ------------------------------------------- tags and privacy.md

/** The old name as a whole word: not inside another identifier. */
const word = (name: string) =>
  new RegExp(`(?<![a-z0-9-])${name}(?![a-z0-9-])`, "g");

export interface NameUses {
  /** Items in the new topic and in /memory/private/ tagged with it. */
  tags: { url: string; etag: string; body: string }[];
  /** The lines below the front matter of privacy.md that name it. */
  lines: string[];
  privacy: { markdown: string; etag: string } | null;
}

/**
 * What still holds the old name after a rename (ADR-0041): the tags of
 * the items of the renamed topic and of /memory/private/, and the
 * lines of privacy.md below its front matter.
 */
export async function nameUses(
  fetchFn: typeof fetch,
  kp: string,
  from: string,
  to: string,
): Promise<NameUses | ShareStop> {
  const tags: NameUses["tags"] = [];
  for (const folder of [folderOf(kp, to), `${kp}memory/private/`]) {
    const members = await list(fetchFn, folder);
    if (members.status === "not-found") continue;
    if (members.status !== "ok") return stopped("tags", members);
    for (const member of members.members) {
      if (member.endsWith("/")) continue;
      const got = await read(fetchFn, member);
      if (got.status !== "ok") return stopped("tags", got);
      let value: unknown;
      try {
        value = JSON.parse(got.body);
      } catch {
        continue;
      }
      const t = (value as { tags?: unknown } | null)?.tags;
      if (Array.isArray(t) && t.includes(from) && got.etag !== null)
        tags.push({ url: member, etag: got.etag, body: got.body });
    }
  }
  const got = await read(fetchFn, privacyUrl(kp));
  if (got.status === "not-found") return { tags, lines: [], privacy: null };
  if (got.status !== "ok") return stopped("privacy", got);
  const front = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(got.body);
  const below = front === null ? got.body : got.body.slice(front[0].length);
  const lines = below.split("\n").filter((l) => word(from).test(l));
  return {
    tags,
    lines,
    privacy: got.etag === null ? null : { markdown: got.body, etag: got.etag },
  };
}

/** Replaces the old name in each tag, in place, on the version read. */
export async function replaceTags(
  fetchFn: typeof fetch,
  uses: NameUses["tags"],
  from: string,
  to: string,
): Promise<ShareStop | null> {
  for (const use of uses) {
    const value = JSON.parse(use.body) as { tags: unknown[] };
    const body = JSON.stringify({
      ...value,
      tags: value.tags.map((t) => (t === from ? to : t)),
    });
    const written = await write(fetchFn, use.url, body, {
      contentType: "application/ld+json",
      ifMatch: use.etag,
    });
    if (written.status !== "written") return stopped("tags", written);
  }
  return null;
}

/**
 * Replaces the old name below the front matter of privacy.md, on the
 * version read, and only if the file is still valid (ADR-0024).
 */
export async function replaceInPrivacy(
  fetchFn: typeof fetch,
  kp: string,
  privacy: { markdown: string; etag: string },
  from: string,
  to: string,
): Promise<ShareStop | null> {
  const listed = await readTopicList(fetchFn, kp);
  if ("status" in listed) return listed;
  const front = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(privacy.markdown);
  if (front === null) return stopped("privacy", { status: "privacy-invalid" });
  const body =
    front[0] + privacy.markdown.slice(front[0].length).replace(word(from), to);
  if (
    parsePrivacy(
      body,
      listed.topics.map((t) => t.identifier),
    ).status !== "ok"
  )
    return stopped("privacy", { status: "privacy-invalid" });
  const written = await write(fetchFn, privacyUrl(kp), body, {
    contentType: "text/markdown",
    ifMatch: privacy.etag,
  });
  return written.status === "written" ? null : stopped("privacy", written);
}

/**
 * The pending rename `topic` is the old or the new name of, if any: no
 * reader is added to either and neither is removed or renamed again
 * until it is completed, and a reader removed from one is removed from
 * both, so that the copy of an ACL cannot keep a reader taken away.
 */
export async function pendingRenameOf(
  fetchFn: typeof fetch,
  kp: string,
  topic: string,
): Promise<{ from: string; to: string } | null | ShareStop> {
  const listed = await readTopicList(fetchFn, kp);
  if ("status" in listed) return listed;
  for (const [from, to] of listed.renamedTo)
    if (from === topic || to === topic) return { from, to };
  return null;
}
