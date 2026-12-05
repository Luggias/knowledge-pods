// The owner's decision on one item, found by its identifier alone
// (`kp item release <id>`, `kp item keep-private <id>`; specification
// 1.5, "Items"; ADR-0014, ADR-0015, ADR-0045). An item in a topic is one
// the review before the first reader lists: released where it lies, or
// moved to /memory/private/ as declined (share.ts). An item waiting in
// /memory/private/ is moved into its topic on release, marked released
// only if the topic is shared, or stays there marked declined.
import {
  isTopicIdentifier,
  itemFileName,
  list,
  parseItem,
  parseTopicList,
  read,
  remove,
  write,
  type MemoryItem,
} from "@knowledge-pods/core";
import { keepPrivate, releaseItem } from "./share.js";
import { sameJson, stopped, type ShareStop } from "./stops.js";
import { readSharedTopicsList } from "./sharing.js";

const jsonLd = "application/ld+json";
const turtleType = "text/turtle";

export type FoundItem =
  | {
      status: "ok";
      place: "topic";
      topic: string;
      url: string;
      item: MemoryItem;
      etag: string | null;
    }
  | {
      status: "ok";
      place: "private";
      url: string;
      item: MemoryItem;
      etag: string | null;
    };

export type FindItemResult =
  | FoundItem
  | { status: "not-found" }
  /** The document fails a check of specification 1.1. */
  | { status: "item-invalid"; error: string }
  | ShareStop;

export type ReleaseByIdResult =
  | {
      status: "released";
      topic: string;
      /** Marked released: the topic has readers, or a review lists it. */
      marked: boolean;
    }
  /** In a topic nobody reads and no review lists: nothing is marked. */
  | { status: "not-shared"; topic: string }
  | { status: "not-found" }
  | { status: "item-without-topic" }
  | { status: "item-invalid"; error: string }
  | ShareStop;

export type KeepPrivateByIdResult =
  | { status: "kept-private" }
  | { status: "not-found" }
  | { status: "item-without-topic" }
  | { status: "item-invalid"; error: string }
  | ShareStop;

async function readAt(
  fetchFn: typeof fetch,
  url: string,
): Promise<
  | { status: "ok"; item: MemoryItem; etag: string | null }
  | { status: "not-found" }
  | { status: "item-invalid"; error: string }
  | ShareStop
> {
  const got = await read(fetchFn, url, { accept: jsonLd });
  if (got.status === "not-found") return { status: "not-found" };
  if (got.status !== "ok") return stopped("item", got);
  const parsed = parseItem(got.body, url);
  if (!parsed.ok) return { status: "item-invalid", error: parsed.error };
  return { status: "ok", item: parsed.item, etag: got.etag };
}

/**
 * Finds an item by its identifier: waiting in /memory/private/ first,
 * then in each topic container. The identifier must be a lowercase
 * urn:uuid (specification 1.1); anything else is thrown before anything
 * is read.
 */
export async function findItem(
  fetchFn: typeof fetch,
  kp: string,
  identifier: string,
): Promise<FindItemResult> {
  const file = itemFileName(identifier);
  const memory = `${kp}memory/`;
  const inPrivate = await readAt(fetchFn, `${memory}private/${file}`);
  if (inPrivate.status === "ok")
    return { ...inPrivate, place: "private", url: `${memory}private/${file}` };
  if (inPrivate.status !== "not-found") return inPrivate;
  const listed = await list(fetchFn, memory);
  if (listed.status !== "ok") return stopped("item", listed);
  for (const member of listed.members) {
    const topic = member.slice(memory.length, -1);
    if (!member.endsWith("/") || !isTopicIdentifier(topic)) continue;
    const url = `${member}${file}`;
    const found = await readAt(fetchFn, url);
    if (found.status === "ok") return { ...found, place: "topic", topic, url };
    if (found.status !== "not-found") return found;
  }
  return { status: "not-found" };
}

/** Whether `topic` is on the owner's topic list (specification 1.2). */
export async function isOwnersTopic(
  fetchFn: typeof fetch,
  kp: string,
  topic: string,
): Promise<boolean | ShareStop> {
  const listed = await listedTopic(fetchFn, kp, topic);
  return typeof listed === "object" && "status" in listed
    ? listed
    : listed !== undefined;
}

// The topic as the owner's topic list names it, if it does.
async function listedTopic(
  fetchFn: typeof fetch,
  kp: string,
  topic: string,
): Promise<{ renamed: boolean } | undefined | ShareStop> {
  const url = `${kp}settings/topics.ttl`;
  const got = await read(fetchFn, url, { accept: turtleType });
  if (got.status !== "ok") return stopped("topics", got);
  const parsed = parseTopicList(got.body, url);
  if (parsed.status !== "ok")
    return stopped("topics", { status: "topics-invalid" });
  return parsed.topics.find((t) => t.identifier === topic);
}

/**
 * Releases an item (`kp item release <id>`, ADR-0015). One in a topic is
 * marked released where it lies; one waiting in /memory/private/ moves
 * into its topic, written there first and deleted here after, marked
 * released only if the topic is on the list of shared topics (a release
 * covers a topic's readers, ADR-0014).
 */
export async function releaseById(
  fetchFn: typeof fetch,
  kp: string,
  identifier: string,
): Promise<ReleaseByIdResult> {
  const found = await findItem(fetchFn, kp, identifier);
  if (found.status !== "ok") return found;
  if (found.place === "topic") {
    // A release covers a topic's readers (ADR-0014): in a topic nobody
    // reads and no review lists, nothing is marked, and the review
    // before its first reader asks about the item then.
    // A list that cannot be read says nothing about who reads the
    // topic: the release stops rather than say it has no readers.
    const shared = await readSharedTopicsList(fetchFn, kp);
    if (shared.status === "invalid" || shared.status === "none")
      return stopped("list", { status: `list-${shared.status}` });
    if (shared.status !== "ok") return stopped("list", shared);
    if (!shared.entries.some((e) => e.topic === found.topic))
      return { status: "not-shared", topic: found.topic };
    const done = await releaseItem(fetchFn, {
      kp,
      topic: found.topic,
      identifier,
    });
    return done.status === "released"
      ? { status: "released", topic: found.topic, marked: true }
      : done;
  }
  const topic = found.item.topic;
  if (topic === undefined) return { status: "item-without-topic" };
  // Without a version, the delete below could remove a newer one.
  if (found.etag === null) return stopped("release", { status: "no-version" });
  // As remember and promote: never into a topic whose rename is pending
  // (ADR-0041), nor into one whose container is missing, which the
  // server would make without an ACL of its own (specification 1.2).
  const listed = await listedTopic(fetchFn, kp, topic);
  if (listed !== undefined && "status" in listed) return listed;
  if (listed === undefined || listed.renamed)
    return stopped("release", { status: "topic-unknown" });
  const folder = await read(fetchFn, `${kp}memory/${topic}/`, {
    accept: turtleType,
  });
  if (folder.status === "not-found")
    return stopped("release", { status: "topic-folder-missing" });
  if (folder.status !== "ok") return stopped("release", folder);
  const shared = await readSharedTopicsList(fetchFn, kp);
  // A list that cannot be read marks nothing released: the review asks
  // again rather than once too seldom.
  const marked =
    shared.status === "ok" && shared.entries.some((e) => e.topic === topic);
  const moved: MemoryItem = { ...found.item };
  delete moved.confirmation;
  delete moved.releasedAt;
  if (marked) moved.releasedAt = new Date().toISOString();
  // The source address never goes into a topic with readers (ADR-0030);
  // nor where the list could not be read, since it may have some.
  if (marked || shared.status !== "ok") delete moved["prov:wasDerivedFrom"];
  const body = JSON.stringify(moved);
  const target = `${kp}memory/${topic}/${itemFileName(identifier)}`;
  const written = await write(fetchFn, target, body, {
    contentType: jsonLd,
    ifNoneMatch: "*",
  });
  if (written.status !== "written" && written.status !== "changed-elsewhere")
    return stopped("release", written);
  const back = await read(fetchFn, target, { accept: jsonLd });
  if (back.status !== "ok") return stopped("release", back);
  // There already: from a run that stopped after this write, or
  // something else, which is never overwritten.
  if (
    written.status === "changed-elsewhere" &&
    !sameJson(back.body, body, ["releasedAt"])
  )
    return stopped("release", { status: "target-exists" });
  const gone = await remove(fetchFn, found.url, { ifMatch: found.etag });
  if (gone.status !== "deleted" && gone.status !== "not-found")
    return stopped("release", gone);
  return { status: "released", topic, marked };
}

/**
 * Declines an item (`kp item keep-private <id>`, ADR-0014): one in a
 * topic moves to /memory/private/ as declined; one waiting there stays,
 * marked declined, on the version read.
 */
export async function keepPrivateById(
  fetchFn: typeof fetch,
  kp: string,
  identifier: string,
): Promise<KeepPrivateByIdResult> {
  const found = await findItem(fetchFn, kp, identifier);
  if (found.status !== "ok") return found;
  if (found.place === "topic") {
    const done = await keepPrivate(fetchFn, {
      kp,
      topic: found.topic,
      identifier,
    });
    return done.status === "moved" ? { status: "kept-private" } : done;
  }
  // A declined item must have a topic (ADR-0045).
  if (found.item.topic === undefined) return { status: "item-without-topic" };
  if (found.etag === null)
    return stopped("keep-private", { status: "no-version" });
  if (
    found.item.confirmation !== "declined" ||
    found.item.releasedAt !== undefined
  ) {
    // At most one of confirmation and releasedAt (specification 1.1).
    const declined: MemoryItem = { ...found.item, confirmation: "declined" };
    delete declined.releasedAt;
    const written = await write(fetchFn, found.url, JSON.stringify(declined), {
      contentType: jsonLd,
      ifMatch: found.etag,
    });
    if (written.status !== "written") return stopped("keep-private", written);
  }
  // A release that stopped after its write left a copy in the topic: it
  // goes too, or the item would be readable while it says private.
  const copy = `${kp}memory/${found.item.topic}/${itemFileName(identifier)}`;
  const there = await read(fetchFn, copy, { accept: jsonLd });
  if (there.status === "ok") {
    if (there.etag === null)
      return stopped("keep-private", { status: "no-version" });
    const gone = await remove(fetchFn, copy, { ifMatch: there.etag });
    if (gone.status !== "deleted" && gone.status !== "not-found")
      return stopped("keep-private", gone);
  } else if (there.status !== "not-found")
    return stopped("keep-private", there);
  return { status: "kept-private" };
}
