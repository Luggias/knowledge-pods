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
  namesAfterMove,
  parseItem,
  parseTopicList,
  read,
  remove,
  supersededBy,
  supersedesOf,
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

export type MoveByIdResult =
  | {
      status: "moved";
      topic: string;
      /** Waiting in /memory/private/ for the owner's release (ADR-0014). */
      held: boolean;
      /** Whether the target is on the list of shared topics. */
      shared: boolean;
      item: MemoryItem;
      /** What it waited to replace in the topic it left (ADR-0084). */
      dropped: string[];
    }
  /** It lies in the target already: nothing to do. */
  | { status: "unchanged"; topic: string; item: MemoryItem }
  | { status: "not-found" }
  | { status: "item-without-topic" }
  | { status: "item-invalid"; error: string }
  | ShareStop;

/**
 * Moves an item into another topic (`kp item move <id> <topic>`,
 * specification 1.5; ADR-0013, ADR-0014, ADR-0016): written first, with
 * the target as its topic and without its release and confirmation,
 * since a release covers one topic, and deleted where it lay after. A
 * rule always waits, and so does every item moved into a topic on the
 * list of shared topics, whether or not it meets a rule of ADR-0014
 * (specification 1.5; Lukas, 2026-12-05). A waiting item lies in
 * /memory/private/ with `confirmation` `waiting`.
 */
export async function moveById(
  fetchFn: typeof fetch,
  kp: string,
  identifier: string,
  target: string,
): Promise<MoveByIdResult> {
  const found = await findItem(fetchFn, kp, identifier);
  if (found.status !== "ok") return found;
  const item = found.item;
  if (item.topic === undefined) return { status: "item-without-topic" };
  if (found.place === "topic" && found.topic === target)
    return { status: "unchanged", topic: target, item };
  // Without a version, the delete below could remove a newer one.
  if (found.etag === null) return stopped("move", { status: "no-version" });
  // As `kp item release`: never into a topic whose rename is pending
  // (ADR-0041), nor into one whose container is missing.
  const listed = await listedTopic(fetchFn, kp, target);
  if (listed !== undefined && "status" in listed) return listed;
  if (listed === undefined || listed.renamed)
    return stopped("move", { status: "topic-unknown" });
  const folder = await read(fetchFn, `${kp}memory/${target}/`, {
    accept: turtleType,
  });
  if (folder.status === "not-found")
    return stopped("move", { status: "topic-folder-missing" });
  if (folder.status !== "ok") return stopped("move", folder);
  // A list that cannot be read says nothing about who reads the
  // target: the move stops rather than guess.
  const list_ = await readSharedTopicsList(fetchFn, kp);
  if (list_.status === "invalid" || list_.status === "none")
    return stopped("list", { status: `list-${list_.status}` });
  if (list_.status !== "ok") return stopped("list", list_);
  const shared = list_.entries.some((e) => e.topic === target);
  const held = item.memoryType === "procedural" || shared;

  const moved: MemoryItem = { ...item, topic: target };
  delete moved.releasedAt;
  delete moved.confirmation;
  // Into a topic with readers it always waits, so the source address
  // never goes there here; the release drops it (ADR-0030).
  if (held) moved.confirmation = "waiting";
  const names = await namesAfterMove(
    fetchFn,
    `${kp}memory/`,
    { item, container: found.place === "private" ? "private" : found.topic },
    target,
  );
  if (names.status !== "ok") return stopped("move", names);
  const supersedes = supersedesOf(names.kept);
  if (supersedes === undefined) delete moved.supersedes;
  else moved.supersedes = supersedes;
  const destination = `${kp}memory/${held ? "private" : target}/${itemFileName(identifier)}`;
  const body = JSON.stringify(moved);
  const done = {
    status: "moved",
    topic: target,
    held,
    shared,
    item: moved,
    dropped: names.dropped,
  } as const;
  // Within /memory/private/ the item is rewritten in place.
  if (destination === found.url) {
    const written = await write(fetchFn, destination, body, {
      contentType: jsonLd,
      ifMatch: found.etag,
    });
    return written.status === "written" ? done : stopped("move", written);
  }
  // Written first, read back, deleted after (ADR-0016): two copies at
  // worst, never none.
  const written = await write(fetchFn, destination, body, {
    contentType: jsonLd,
    ifNoneMatch: "*",
  });
  if (written.status !== "written" && written.status !== "changed-elsewhere")
    return stopped("move", written);
  const back = await read(fetchFn, destination, { accept: jsonLd });
  if (back.status !== "ok") return stopped("move", back);
  // There already: from a run that stopped after this write, or
  // something else, which is never overwritten.
  // The links may differ, since what the item waited to replace may have
  // been deleted or moved since; only what is dropped now must not be
  // named there.
  if (
    written.status === "changed-elsewhere" &&
    (!sameJson(back.body, body, ["supersedes"]) ||
      supersededBy(JSON.parse(back.body) as MemoryItem).some((id) =>
        names.dropped.includes(id),
      ))
  )
    return stopped("move", { status: "target-exists" });
  const gone = await remove(fetchFn, found.url, { ifMatch: found.etag });
  if (gone.status !== "deleted" && gone.status !== "not-found")
    return stopped("move", gone);
  return done;
}

export type AssignTopicResult =
  | { status: "assigned" }
  | { status: "item-has-topic"; topic: string }
  | { status: "not-found" }
  | { status: "item-invalid"; error: string }
  | ShareStop;

/**
 * Gives an item without a topic its topic (`kp item assign-topic`,
 * ADR-0045), written into `topic` on the version read. It stays where
 * it waits, in /memory/private/: the rules of ADR-0014 apply when the
 * owner releases or declines it.
 */
export async function assignTopicById(
  fetchFn: typeof fetch,
  kp: string,
  identifier: string,
  topic: string,
): Promise<AssignTopicResult> {
  const found = await findItem(fetchFn, kp, identifier);
  if (found.status !== "ok") return found;
  if (found.item.topic !== undefined)
    return {
      status: "item-has-topic",
      topic: found.place === "topic" ? found.topic : found.item.topic,
    };
  const listed = await listedTopic(fetchFn, kp, topic);
  if (listed !== undefined && "status" in listed) return listed;
  if (listed === undefined || listed.renamed)
    return stopped("assign-topic", { status: "topic-unknown" });
  if (found.etag === null)
    return stopped("assign-topic", { status: "no-version" });
  const written = await write(
    fetchFn,
    found.url,
    JSON.stringify({ ...found.item, topic }),
    { contentType: jsonLd, ifMatch: found.etag },
  );
  return written.status === "written"
    ? { status: "assigned" }
    : stopped("assign-topic", written);
}

export type EditByIdResult =
  | {
      status: "edited";
      identifier: string;
      state: "stored" | "released" | "waiting" | "declined";
    }
  | { status: "not-found" }
  | { status: "item-invalid"; error: string }
  | ShareStop;

/**
 * Writes a new version of an item with new content (`kp item edit`,
 * specification 1.5; ADR-0016, ADR-0070): by the owner, with the old
 * item's `confidence` (the edit does not classify again), in the old
 * item's container, with its topic, type and the keys the
 * policy reads. The new version is released only with `release`, the
 * owner's yes to the topic's readers of now; the old item's release was
 * a yes to the readers of then and is not inherited (ADR-0070).
 * A semantic or procedural one supersedes the old one, which is not
 * changed; an episodic one is added and the old one withdrawn
 * (ADR-0029). In /memory/private/ nothing replaces (core, valid.ts), so
 * there the old one is withdrawn as well.
 */
export async function editById(
  fetchFn: typeof fetch,
  kp: string,
  identifier: string,
  content: string,
  owner: string,
  /** The owner confirmed that the topic's readers see the new text. */
  options: { release?: boolean } = {},
): Promise<EditByIdResult> {
  const found = await findItem(fetchFn, kp, identifier);
  if (found.status !== "ok") return found;
  const old = found.item;
  const withdraws = old.memoryType === "episodic" || found.place === "private";
  // Without a version, the withdrawal below could change a newer one.
  if (withdraws && found.etag === null)
    return stopped("edit", { status: "no-version" });
  const now = new Date().toISOString();
  const next: MemoryItem = {
    ...old,
    identifier: `urn:uuid:${crypto.randomUUID()}`,
    content,
    "prov:wasAttributedTo": owner,
    "prov:generatedAtTime": now,
  };
  delete next.supersedes;
  delete next.invalidatedAt;
  // The text is the owner's now, not taken from a source.
  delete next["prov:wasDerivedFrom"];
  // What the new version replaces: the old one, or, where the old one
  // is withdrawn, the version that one replaced, so that the chain
  // holds once the new version is released.
  if (old.memoryType !== "episodic")
    next.supersedes = withdraws
      ? (old.supersedes ?? old.identifier)
      : old.identifier;
  // A release is a yes to readers (ADR-0014): the old one's does not
  // pass to a text nobody was asked about, so that the review before
  // the next first reader lists it.
  delete next.releasedAt;
  if (options.release === true) next.releasedAt = now;
  const folder = found.url.slice(0, found.url.lastIndexOf("/") + 1);
  const written = await write(
    fetchFn,
    `${folder}${itemFileName(next.identifier)}`,
    JSON.stringify(next),
    { contentType: jsonLd, ifNoneMatch: "*" },
  );
  if (written.status !== "written") return stopped("edit", written);
  // Added first, withdrawn after: two valid versions at worst, never none.
  if (withdraws) {
    const gone = await withdrawAt(fetchFn, found.url, old, found.etag);
    if (gone.status !== "withdrawn") return gone;
  }
  return {
    status: "edited",
    identifier: next.identifier,
    state:
      old.confirmation ??
      (next.releasedAt === undefined ? "stored" : "released"),
  };
}

export type WithdrawResult =
  | { status: "withdrawn" }
  | { status: "not-found" }
  | { status: "item-invalid"; error: string }
  | ShareStop;

/**
 * Marks an item withdrawn (`kp item withdraw`, ADR-0016): `invalidatedAt`
 * set on the version read; one withdrawn already keeps its date.
 */
export async function withdrawById(
  fetchFn: typeof fetch,
  kp: string,
  identifier: string,
): Promise<WithdrawResult> {
  const found = await findItem(fetchFn, kp, identifier);
  if (found.status !== "ok") return found;
  if (found.item.invalidatedAt !== undefined) return { status: "withdrawn" };
  return withdrawAt(fetchFn, found.url, found.item, found.etag);
}

/** Sets `invalidatedAt` on the item at `url`, on version `etag`. */
export async function withdrawAt(
  fetchFn: typeof fetch,
  url: string,
  item: MemoryItem,
  etag: string | null,
): Promise<{ status: "withdrawn" } | ShareStop> {
  if (etag === null) return stopped("withdraw", { status: "no-version" });
  const written = await write(
    fetchFn,
    url,
    JSON.stringify({ ...item, invalidatedAt: new Date().toISOString() }),
    { contentType: jsonLd, ifMatch: etag },
  );
  return written.status === "written"
    ? { status: "withdrawn" }
    : stopped("withdraw", written);
}
