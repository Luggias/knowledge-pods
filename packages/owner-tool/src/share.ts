// Sharing a topic with one contact, and taking it away (task 4.1;
// specification 1.5, "Sharing"; ADR-0014, ADR-0042, ADR-0044, ADR-0054).
// Signed in as the owner. Every step is written on the version read and
// read back, and each step finds what an earlier run did, so a stopped
// run is completed by running it again (or, for a removal, by any run:
// `completeStopped`). The grant enters the sharing record before the ACL
// grants the contact and leaves it only after the ACL without them was
// read back, so the entry in the list of shared topics never names fewer
// people than read (ADR-0044, invariant 1).
import {
  itemFileName,
  list,
  meetsRule,
  parseItem,
  parsePrivacy,
  parseTopicList,
  read,
  readGrantDirectory,
  remove,
  webId,
  write,
  type MemoryItem,
} from "@knowledge-pods/core";
import { Parser } from "n3";
import { writeGrantDirectory } from "./grants.js";
import {
  newGrantId,
  readSharedTopicsList,
  readSharingRecord,
  writeSharedTopicsList,
  writeSharingRecord,
  type Grant,
  type SharedEntry,
} from "./sharing.js";
import { readTopicAcl, writeTopicAcl, type TopicAccess } from "./topic-acl.js";

const aclNs = "http://www.w3.org/ns/auth/acl#";
const jsonLd = "application/ld+json";
const turtleType = "text/turtle";
// Three tries of a conditional write (specification 1.5, Assumptions
// confirmed in the review of #178).
const tries = 3;

/** A contact as the address book names them: WebID and agents. */
export interface Contact {
  person: string;
  agents: string[];
}

export interface ShareTarget {
  /** The app folder of the owner's Pod. */
  kp: string;
  /** The owner's WebID. */
  owner: string;
  topic: string;
  contact: Contact;
}

/** An item the review before the first reader asks about. */
export interface ReviewItem {
  identifier: string;
  content: string;
  sensitivity: MemoryItem["sensitivity"];
}

export type Decision = "release" | "keep-private";

/** A step that could not be done; nothing after it was written. */
export interface ShareStop {
  status: "stopped";
  /** What the run was about to do. */
  at: string;
  /** The answer that stopped it. */
  reason: string;
}

export type ShareAddResult =
  | {
      status: "shared";
      /** The review before the first reader ran (ADR-0014). */
      firstReader: boolean;
      released: number;
      keptPrivate: number;
      /** Items that arrived during the review, moved away (step 6). */
      movedAway: number;
    }
  /** Items need the owner's decision; the review waits for it. */
  | { status: "decision-needed"; items: string[] }
  | ShareStop;

export type ShareRemoveResult =
  { status: "removed"; hadGrant: boolean } | ShareStop;

const stopped = (
  at: string,
  answer: { status: string; httpStatus?: number },
): ShareStop => ({
  status: "stopped",
  at,
  reason:
    answer.httpStatus === undefined
      ? answer.status
      : `${answer.status} ${answer.httpStatus}`,
});

const topicFolder = (kp: string, topic: string) => `${kp}memory/${topic}/`;

function checkTarget(target: ShareTarget): void {
  webId(target.owner);
  webId(target.contact.person);
  target.contact.agents.forEach((a) => webId(a));
}

// ---------------------------------------------------------------- record

type RecordChange = Grant[] | ShareStop;

// Reads the record, applies `change`, writes it on the version read;
// again on a change elsewhere, three times at most.
async function updateRecord(
  fetchFn: typeof fetch,
  kp: string,
  at: string,
  change: (grants: Grant[]) => Grant[],
): Promise<RecordChange> {
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const record = await readSharingRecord(fetchFn, kp);
    if (record.status === "invalid")
      return stopped(at, { status: "record-invalid" });
    if (record.status !== "ok" && record.status !== "none")
      return stopped(at, record);
    const before = record.status === "ok" ? record.grants : [];
    const after = change(before);
    if (JSON.stringify(after) === JSON.stringify(before)) return before;
    const basedOn =
      record.status === "none"
        ? ("none" as const)
        : record.etag === null
          ? null
          : { etag: record.etag };
    if (basedOn === null) return stopped(at, { status: "no-version" });
    const written = await writeSharingRecord(fetchFn, {
      kp,
      grants: after,
      basedOn,
    });
    if (written.status === "written") return after;
    if (written.status !== "changed-elsewhere") return stopped(at, written);
  }
  return stopped(at, { status: "shared-list-busy" });
}

// ------------------------------------------------------------------ list

async function updateList(
  fetchFn: typeof fetch,
  kp: string,
  at: string,
  change: (entries: SharedEntry[]) => SharedEntry[],
): Promise<SharedEntry[] | ShareStop> {
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const listed = await readSharedTopicsList(fetchFn, kp);
    if (listed.status === "invalid" || listed.status === "none")
      return stopped(at, { status: `list-${listed.status}` });
    if (listed.status !== "ok") return stopped(at, listed);
    const after = change(listed.entries);
    if (JSON.stringify(after) === JSON.stringify(listed.entries))
      return listed.entries;
    if (listed.etag === null) return stopped(at, { status: "no-version" });
    const written = await writeSharedTopicsList(fetchFn, {
      kp,
      entries: after,
      basedOn: { etag: listed.etag },
    });
    if (written.status === "written") return after;
    if (written.status !== "changed-elsewhere") return stopped(at, written);
  }
  return stopped(at, { status: "shared-list-busy" });
}

// The entry of `topic` counted from the record (ADR-0054), as long as
// the ACL grants nobody outside it; else "readers not known", which no
// addition or removal turns back into a number (specification 1.5).
function entryFor(
  topic: string,
  grants: Grant[],
  readers: string[],
  current: SharedEntry | undefined,
): SharedEntry {
  const own = grants.filter((g) => g.topic === topic);
  const known = new Set(own.flatMap((g) => [g.person, ...g.agents]));
  const outsider = readers.some((r) => !known.has(r));
  return {
    topic,
    groups: current?.groups ?? [],
    individual:
      (current !== undefined && current.individual === null) || outsider
        ? null
        : own.length,
  };
}

const withEntry = (entries: SharedEntry[], entry: SharedEntry) =>
  [...entries.filter((e) => e.topic !== entry.topic), entry].sort((a, b) =>
    a.topic.localeCompare(b.topic),
  );

// ------------------------------------------------------------------- ACL

// The agents named in a block of an ACL, by its fragment.
function blockAgents(turtle: string, aclUrl: string, name: string): string[] {
  let quads;
  try {
    quads = new Parser({ baseIRI: aclUrl }).parse(turtle);
  } catch {
    return [];
  }
  return quads
    .filter(
      (q) =>
        q.subject.value === `${aclUrl}#${name}` &&
        q.predicate.value === `${aclNs}agent`,
    )
    .map((q) => q.object.value);
}

interface AclState {
  access: TopicAccess;
  basedOn: "none" | { etag: string };
}

// The topic's ACL as it is: the owner's agents and the individual
// readers. A topic without readers has none and inherits memory/.acl,
// whose #agents block names the owner's agents.
async function aclState(
  fetchFn: typeof fetch,
  target: ShareTarget,
): Promise<AclState | ShareStop> {
  const folder = topicFolder(target.kp, target.topic);
  const acl = await readTopicAcl(fetchFn, folder);
  if (acl.status === "ok") {
    if (acl.etag === null) return stopped("acl", { status: "no-version" });
    return {
      access: {
        owner: target.owner,
        agents: blockAgents(acl.turtle, acl.url, "agents"),
        readers: blockAgents(acl.turtle, acl.url, "individual"),
      },
      basedOn: { etag: acl.etag },
    };
  }
  if (acl.status !== "none") return stopped("acl", acl);
  const memoryAcl = `${target.kp}memory/.acl`;
  const inherited = await read(fetchFn, memoryAcl, { accept: turtleType });
  if (inherited.status !== "ok") return stopped("acl", inherited);
  return {
    access: {
      owner: target.owner,
      agents: blockAgents(inherited.body, memoryAcl, "agents"),
      readers: [],
    },
    basedOn: "none",
  };
}

// Writes the topic's ACL with `readers`; with none left it is deleted,
// so that the topic inherits memory/.acl again (specification 1.2).
async function writeReaders(
  fetchFn: typeof fetch,
  target: ShareTarget,
  state: AclState,
  readers: string[],
): Promise<ShareStop | null> {
  const folder = topicFolder(target.kp, target.topic);
  if (readers.length === 0) {
    if (state.basedOn === "none") return null;
    const gone = await remove(fetchFn, `${folder}.acl`, {
      ifMatch: state.basedOn.etag,
    });
    if (gone.status === "deleted" || gone.status === "not-found") return null;
    return stopped("acl", gone);
  }
  const written = await writeTopicAcl(
    fetchFn,
    folder,
    { ...state.access, readers: [...new Set(readers)].sort() },
    { basedOn: state.basedOn },
  );
  return written.status === "written" ? null : stopped("acl", written);
}

// --------------------------------------------------------- grant directory

async function changeDirectory(
  fetchFn: typeof fetch,
  target: ShareTarget,
  agent: string,
  person: string,
  add: boolean,
): Promise<ShareStop | null> {
  const folder = topicFolder(target.kp, target.topic);
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const current = await readGrantDirectory(fetchFn, target.kp, agent);
    if (current.status !== "ok" && current.status !== "none")
      return stopped("grant-directory", current);
    const before = current.status === "ok" ? current.containers : [];
    const after = add
      ? [...new Set([...before, folder])]
      : before.filter((c) => c !== folder);
    if (
      after.length === before.length &&
      after.every((c) => before.includes(c))
    )
      return null;
    const basedOn =
      current.status === "none"
        ? ("none" as const)
        : current.etag === null
          ? null
          : { etag: current.etag };
    if (basedOn === null)
      return stopped("grant-directory", { status: "no-version" });
    const written = await writeGrantDirectory(fetchFn, {
      kp: target.kp,
      owner: target.owner,
      agent,
      person,
      containers: after,
      basedOn,
    });
    if (written.status === "written" || written.status === "deleted")
      return null;
    if (written.status !== "changed-elsewhere")
      return stopped("grant-directory", written);
  }
  return stopped("grant-directory", { status: "shared-list-busy" });
}

// ----------------------------------------------------------------- items

interface StoredItem {
  url: string;
  item: MemoryItem;
  etag: string | null;
}

/** Something in a topic container that is no valid item. */
interface Stray {
  url: string;
  body: string;
  contentType: string;
  etag: string | null;
}

// The items of a topic, and whatever else lies there: a file of another
// kind, an item that does not pass the checks of specification 1.1, or
// a container. The review cannot judge a stray, so it never passes one
// unasked (fail closed).
async function itemsOf(
  fetchFn: typeof fetch,
  kp: string,
  topic: string,
): Promise<{ items: StoredItem[]; strays: Stray[] } | ShareStop> {
  const listed = await list(fetchFn, topicFolder(kp, topic));
  if (listed.status !== "ok") return stopped("review", listed);
  const items: StoredItem[] = [];
  const strays: Stray[] = [];
  for (const url of listed.members) {
    // Asked as JSON-LD only where an item can lie: the server refuses to
    // convert another kind (501), and the stray is read as it is.
    const got = await read(
      fetchFn,
      url,
      url.endsWith(".jsonld") ? { accept: jsonLd } : {},
    );
    if (got.status === "not-found") continue;
    if (got.status !== "ok") return stopped("review", got);
    const parsed = url.endsWith(".jsonld") ? parseItem(got.body, url) : null;
    if (parsed?.ok === true)
      items.push({ url, item: parsed.item, etag: got.etag });
    else
      strays.push({
        url,
        body: got.body,
        contentType: got.contentType,
        etag: got.etag,
      });
  }
  return { items, strays };
}

async function privacyOf(fetchFn: typeof fetch, kp: string) {
  const topics = await read(fetchFn, `${kp}settings/topics.ttl`, {
    accept: turtleType,
  });
  const privacy = await read(fetchFn, `${kp}settings/privacy.md`);
  const listed =
    topics.status === "ok"
      ? parseTopicList(topics.body, `${kp}settings/topics.ttl`)
      : ({ status: "invalid" } as const);
  if (privacy.status !== "ok" || listed.status !== "ok")
    return { status: "invalid" } as const;
  return parsePrivacy(
    privacy.body,
    listed.topics.map((t) => t.identifier),
  );
}

// Items of the topic that meet a rule of ADR-0014 and are not released.
async function pendingItems(
  fetchFn: typeof fetch,
  kp: string,
  topic: string,
): Promise<{ pending: StoredItem[]; strays: Stray[] } | ShareStop> {
  const found = await itemsOf(fetchFn, kp, topic);
  if ("status" in found) return found;
  const privacy = await privacyOf(fetchFn, kp);
  return {
    pending: found.items.filter(
      (s) =>
        s.item.releasedAt === undefined && meetsRule(s.item, topic, privacy),
    ),
    strays: found.strays,
  };
}

export interface ItemAddress {
  kp: string;
  topic: string;
  identifier: string;
}

async function readItem(
  fetchFn: typeof fetch,
  at: ItemAddress,
): Promise<StoredItem | { status: "not-found" } | ShareStop> {
  const url = `${topicFolder(at.kp, at.topic)}${itemFileName(at.identifier)}`;
  const got = await read(fetchFn, url, { accept: jsonLd });
  if (got.status === "not-found") return { status: "not-found" };
  if (got.status !== "ok") return stopped("item", got);
  const parsed = parseItem(got.body, url);
  if (!parsed.ok) return stopped("item", { status: parsed.error });
  return { url, item: parsed.item, etag: got.etag };
}

/**
 * Marks an item released where it lies (`kp item release`, ADR-0015),
 * on the version read.
 */
export async function releaseItem(
  fetchFn: typeof fetch,
  at: ItemAddress,
): Promise<{ status: "released" } | { status: "not-found" } | ShareStop> {
  const stored = await readItem(fetchFn, at);
  if (!("item" in stored)) return stored;
  return release(fetchFn, stored);
}

async function release(
  fetchFn: typeof fetch,
  stored: StoredItem,
): Promise<{ status: "released" } | ShareStop> {
  if (stored.etag === null) return stopped("release", { status: "no-version" });
  // At most one of confirmation and releasedAt (specification 1.1).
  const released: MemoryItem = {
    ...stored.item,
    releasedAt: new Date().toISOString(),
  };
  delete released.confirmation;
  const written = await write(fetchFn, stored.url, JSON.stringify(released), {
    contentType: jsonLd,
    ifMatch: stored.etag,
  });
  return written.status === "written"
    ? { status: "released" }
    : stopped("release", written);
}

/**
 * Declines an item and moves it to `/memory/private/`, marked declined
 * (`kp item keep-private`, ADR-0014 step 3): written there first, then
 * deleted here, so it is never lost and never readable in between.
 */
export async function keepPrivate(
  fetchFn: typeof fetch,
  at: ItemAddress,
): Promise<{ status: "moved" } | { status: "not-found" } | ShareStop> {
  const stored = await readItem(fetchFn, at);
  if (!("item" in stored)) return stored;
  return moveToPrivate(fetchFn, at.kp, stored, "declined");
}

// Two JSON documents alike, whatever the order of their keys.
function sameJson(a: string, b: string): boolean {
  const sorted = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(sorted)
      : value !== null && typeof value === "object"
        ? Object.fromEntries(
            Object.entries(value)
              .sort(([x], [y]) => x.localeCompare(y))
              .map(([k, v]) => [k, sorted(v)]),
          )
        : value;
  try {
    return (
      JSON.stringify(sorted(JSON.parse(a))) ===
      JSON.stringify(sorted(JSON.parse(b)))
    );
  } catch {
    return false;
  }
}

async function moveToPrivate(
  fetchFn: typeof fetch,
  kp: string,
  stored: StoredItem,
  confirmation: "declined" | "waiting",
): Promise<{ status: "moved" } | ShareStop> {
  const moved: MemoryItem = { ...stored.item, confirmation };
  delete moved.releasedAt;
  const target = `${kp}memory/private/${itemFileName(stored.item.identifier)}`;
  const body = JSON.stringify(moved);
  const written = await write(fetchFn, target, body, {
    contentType: jsonLd,
    ifNoneMatch: "*",
  });
  if (written.status !== "written" && written.status !== "changed-elsewhere")
    return stopped("keep-private", written);
  const back = await read(fetchFn, target, { accept: jsonLd });
  if (back.status !== "ok") return stopped("keep-private", back);
  // There already: from a run that stopped after this write, or something
  // else, which is never overwritten and keeps the original where it is.
  if (written.status === "changed-elsewhere" && !sameJson(back.body, body))
    return stopped("keep-private", { status: "target-exists" });
  const gone = await remove(
    fetchFn,
    stored.url,
    stored.etag === null ? {} : { ifMatch: stored.etag },
  );
  if (gone.status !== "deleted" && gone.status !== "not-found")
    return stopped("keep-private", gone);
  return { status: "moved" };
}

// Step 6 of the review: what arrived during it and meets a rule is moved
// to /memory/private/ as waiting, without asking (ADR-0014); so is what
// is no valid item, as it lies, since nothing can say it may be read. A
// stray that cannot be moved as text (a container, binary data) stops
// the run before the grant counts as granted.
async function moveArrivals(
  fetchFn: typeof fetch,
  kp: string,
  topic: string,
): Promise<number | ShareStop> {
  const found = await pendingItems(fetchFn, kp, topic);
  if ("status" in found) return found;
  for (const stored of found.pending) {
    const moved = await moveToPrivate(fetchFn, kp, stored, "waiting");
    if (moved.status !== "moved") return moved;
  }
  for (const stray of found.strays) {
    const name = stray.url.slice(stray.url.lastIndexOf("/") + 1);
    const text = /^(text\/|application\/(ld\+)?json)/.test(stray.contentType);
    if (name === "" || !text)
      return stopped("review", { status: "not-an-item" });
    const target = `${kp}memory/private/${name}`;
    const written = await write(fetchFn, target, stray.body, {
      contentType: stray.contentType.split(";")[0] ?? "text/plain",
      ifNoneMatch: "*",
    });
    if (written.status !== "written" && written.status !== "changed-elsewhere")
      return stopped("review", written);
    if (written.status === "changed-elsewhere") {
      const there = await read(fetchFn, target);
      if (there.status !== "ok") return stopped("review", there);
      if (there.body !== stray.body)
        return stopped("review", { status: "target-exists" });
    }
    const gone = await remove(
      fetchFn,
      stray.url,
      stray.etag === null ? {} : { ifMatch: stray.etag },
    );
    if (gone.status !== "deleted" && gone.status !== "not-found")
      return stopped("review", gone);
  }
  return found.pending.length + found.strays.length;
}

// ------------------------------------------------------------------- add

const sameGrant = (g: Grant, target: ShareTarget) =>
  g.topic === target.topic && g.person === target.contact.person;

// No record while an ACL of a shared topic grants a reader: the record
// was lost, and a count from an empty record would name fewer people
// than read (ADR-0044, invariant 1). Nothing is granted until it is put
// right.
async function recordMissing(
  fetchFn: typeof fetch,
  target: ShareTarget,
  before: AclState,
): Promise<ShareStop | null> {
  const record = await readSharingRecord(fetchFn, target.kp);
  if (record.status !== "none") return null;
  const lost = stopped("record", { status: "record-missing" });
  if (before.access.readers.length > 0) return lost;
  const listed = await readSharedTopicsList(fetchFn, target.kp);
  if (listed.status !== "ok") return null;
  for (const entry of listed.entries) {
    const state = await aclState(fetchFn, { ...target, topic: entry.topic });
    if ("status" in state) return state;
    if (state.access.readers.length > 0) return lost;
  }
  return null;
}

/**
 * Shares `topic` with a contact (`kp share add --contact`). For the
 * topic's first reader, the review before the first reader runs between
 * the entry and the ACL; items that meet a rule are passed to `decide`,
 * or, without it, returned as `decision-needed`, and the run is repeated
 * once they are decided (`releaseItem`, `keepPrivate`).
 */
export async function shareAdd(
  fetchFn: typeof fetch,
  target: ShareTarget & {
    decide?: (items: ReviewItem[]) => Promise<Record<string, Decision>>;
  },
): Promise<ShareAddResult> {
  checkTarget(target);
  const result = { released: 0, keptPrivate: 0, movedAway: 0 };

  const before = await aclState(fetchFn, target);
  if ("status" in before) return before;
  const missing = await recordMissing(fetchFn, target, before);
  if (missing !== null) return missing;
  const granting = new Set([target.contact.person, ...target.contact.agents]);
  const othersRead = before.access.readers.filter(
    (r) => !granting.has(r) && !before.access.agents.includes(r),
  );
  const aclGrants = [...granting].every((r) =>
    before.access.readers.includes(r),
  );

  // Step 1: the grant enters the record as `adding`.
  const grants = await updateRecord(fetchFn, target.kp, "record", (all) => {
    const own = all.find((g) => sameGrant(g, target));
    if (own === undefined)
      return [
        ...all,
        {
          id: newGrantId(),
          topic: target.topic,
          person: target.contact.person,
          agents: [...target.contact.agents].sort(),
          state: "adding" as const,
        },
      ];
    if (own.state === "removing") return all;
    const agents = [
      ...new Set([...own.agents, ...target.contact.agents]),
    ].sort();
    return all.map((g) => (g === own ? { ...g, agents } : g));
  });
  if (!Array.isArray(grants)) return grants;
  const own = grants.find((g) => sameGrant(g, target));
  if (own?.state === "removing")
    return stopped("record", { status: "removal-not-finished" });
  if (own?.state === "granted" && aclGrants)
    return { status: "shared", firstReader: false, ...result };

  // A first reader: nobody but this contact, the owner and the owner's
  // agents reads, and no other grant of the topic is granted.
  const firstReader =
    othersRead.length === 0 &&
    !grants.some(
      (g) => g.topic === target.topic && g.state === "granted" && g !== own,
    );

  // Step 2: the entry, and for a first reader the topic with it, in one
  // write (the review's step 1). Also when the ACL grants the contact
  // already (a stopped run, or a hand edit): the grant is new to the
  // count then.
  if (!aclGrants || own?.state !== "granted") {
    const entered = await updateList(fetchFn, target.kp, "list", (entries) =>
      withEntry(
        entries,
        entryFor(
          target.topic,
          grants,
          before.access.readers,
          entries.find((e) => e.topic === target.topic),
        ),
      ),
    );
    if (!Array.isArray(entered)) return entered;
  }

  if (!aclGrants) {
    if (firstReader) {
      // Review steps 2 to 4: items that meet a rule and are not released.
      const found = await pendingItems(fetchFn, target.kp, target.topic);
      if ("status" in found) return found;
      // Nothing that is no item passes the review unasked (fail closed).
      if (found.strays.length > 0)
        return stopped("review", { status: "not-an-item" });
      const pending = found.pending;
      if (pending.length > 0) {
        if (target.decide === undefined)
          return {
            status: "decision-needed",
            items: pending.map((p) => p.item.identifier).sort(),
          };
        const decisions = await target.decide(
          pending.map((p) => ({
            identifier: p.item.identifier,
            content: p.item.content,
            sensitivity: p.item.sensitivity,
          })),
        );
        const open = pending.filter(
          (p) => decisions[p.item.identifier] === undefined,
        );
        // Declined items go first, before any release (ADR-0014 step 3).
        for (const p of pending.filter(
          (p) => decisions[p.item.identifier] === "keep-private",
        )) {
          const moved = await moveToPrivate(fetchFn, target.kp, p, "declined");
          if (moved.status !== "moved") return moved;
          result.keptPrivate += 1;
        }
        for (const p of pending.filter(
          (p) => decisions[p.item.identifier] === "release",
        )) {
          const done = await release(fetchFn, p);
          if (done.status !== "released") return done;
          result.released += 1;
        }
        if (open.length > 0)
          return {
            status: "decision-needed",
            items: open.map((p) => p.item.identifier).sort(),
          };
      }
      // Review step 5: the list still names the topic, and the grant is
      // still `adding`.
      const listed = await readSharedTopicsList(fetchFn, target.kp);
      if (listed.status === "invalid" || listed.status === "none")
        return stopped("review", { status: `list-${listed.status}` });
      if (listed.status !== "ok") return stopped("review", listed);
      const record = await readSharingRecord(fetchFn, target.kp);
      if (record.status === "invalid")
        return stopped("review", { status: "record-invalid" });
      if (record.status === "none")
        return stopped("review", { status: "record-missing" });
      if (record.status !== "ok") return stopped("review", record);
      const entry = listed.entries.find((e) => e.topic === target.topic);
      const still = record.grants.find((g) => sameGrant(g, target));
      if (
        entry === undefined ||
        still?.state !== "adding" ||
        (entry.individual !== null &&
          entry.individual <
            record.grants.filter((g) => g.topic === target.topic).length)
      )
        return stopped("review", { status: "review-changed" });
    }

    // Step 3: the ACL grants the contact's WebID and agents.
    const state = await aclState(fetchFn, target);
    if ("status" in state) return state;
    const acl = await writeReaders(fetchFn, target, state, [
      ...state.access.readers,
      ...granting,
    ]);
    if (acl !== null) return acl;
  }

  // Review step 6, also when a stopped first reader is completed: what
  // arrived meanwhile and meets a rule is moved away first.
  if (firstReader) {
    const moved = await moveArrivals(fetchFn, target.kp, target.topic);
    if (typeof moved !== "number") return moved;
    result.movedAway = moved;
  }

  // Step 4: the grant directory of each of the contact's agents.
  for (const agent of target.contact.agents) {
    const directory = await changeDirectory(
      fetchFn,
      target,
      agent,
      target.contact.person,
      true,
    );
    if (directory !== null) return directory;
  }

  // Step 5: the grant becomes `granted`.
  const done = await updateRecord(fetchFn, target.kp, "record", (all) =>
    all.map((g) =>
      sameGrant(g, target) ? { ...g, state: "granted" as const } : g,
    ),
  );
  if (!Array.isArray(done)) return done;
  return { status: "shared", firstReader, ...result };
}

// ---------------------------------------------------------------- remove

/**
 * Takes a topic away from a contact (`kp share remove --contact`): the
 * grant becomes `removing`, the ACL is written without the contact's
 * WebID and agents, their grant directories without the topic, the
 * entry is set (or the topic leaves the list with its last reader), and
 * only then the grant leaves the record. Also without a grant: then the
 * ACL and the directories are put right and the entry stays.
 */
export async function shareRemove(
  fetchFn: typeof fetch,
  target: ShareTarget,
): Promise<ShareRemoveResult> {
  checkTarget(target);
  // Step 1. A record that is not valid stops no removal: it goes on from
  // the ACL, and the entry becomes "readers not known".
  const recorded = await updateRecord(fetchFn, target.kp, "record", (all) =>
    all.map((g) =>
      sameGrant(g, target) ? { ...g, state: "removing" as const } : g,
    ),
  );
  const invalid =
    !Array.isArray(recorded) && recorded.reason === "record-invalid";
  if (!Array.isArray(recorded) && !invalid) return recorded;
  const grants = Array.isArray(recorded) ? recorded : [];
  const own = grants.find((g) => sameGrant(g, target));
  const leaving = new Set([
    target.contact.person,
    ...target.contact.agents,
    ...(own?.agents ?? []),
  ]);

  // Step 2: every block that is no group block; `#owner` names the
  // owner alone whenever it is written.
  const state = await aclState(fetchFn, target);
  if ("status" in state) return state;
  const readers = state.access.readers.filter((r) => !leaving.has(r));
  const agents = state.access.agents.filter((a) => !leaving.has(a));
  if (
    readers.length !== state.access.readers.length ||
    agents.length !== state.access.agents.length
  ) {
    const acl = await writeReaders(
      fetchFn,
      target,
      { ...state, access: { ...state.access, agents } },
      readers,
    );
    if (acl !== null) return acl;
  }

  // Step 3.
  for (const agent of [...leaving].filter((a) => a !== target.contact.person)) {
    const directory = await changeDirectory(
      fetchFn,
      target,
      agent,
      target.contact.person,
      false,
    );
    if (directory !== null) return directory;
  }

  if (invalid) {
    // Step 4 without a record to count: nobody left, the topic leaves
    // the list; else its readers are not known.
    const entered = await updateList(fetchFn, target.kp, "list", (entries) => {
      const current = entries.find((e) => e.topic === target.topic);
      if (current === undefined) return entries;
      if (readers.length === 0 && current.groups.length === 0)
        return entries.filter((e) => e.topic !== target.topic);
      return withEntry(entries, { ...current, individual: null });
    });
    if (!Array.isArray(entered)) return entered;
    return { status: "removed", hadGrant: false };
  }

  if (own === undefined) return { status: "removed", hadGrant: false };

  // Step 4: the entry from the record less this grant; with no grant
  // left and nobody else reading, the topic leaves the list.
  const rest = grants.filter((g) => g !== own);
  const entered = await updateList(fetchFn, target.kp, "list", (entries) => {
    const current = entries.find((e) => e.topic === target.topic);
    if (current === undefined) return entries;
    const left = rest.filter((g) => g.topic === target.topic);
    if (
      left.length === 0 &&
      readers.length === 0 &&
      current.groups.length === 0
    )
      return entries.filter((e) => e.topic !== target.topic);
    return withEntry(entries, entryFor(target.topic, rest, readers, current));
  });
  if (!Array.isArray(entered)) return entered;

  // Step 5: only now the grant leaves the record.
  const done = await updateRecord(fetchFn, target.kp, "record", (all) =>
    all.filter((g) => !sameGrant(g, target)),
  );
  if (!Array.isArray(done)) return done;
  return { status: "removed", hadGrant: true };
}

export interface StoppedDone {
  status: "done";
  /** Grants this run completed. */
  completed: number;
  /**
   * First readers whose ACL grants them while the review before the
   * first reader is not finished (`review-unfinished`): what arrived
   * meanwhile was moved away; `kp share add` for them completes it.
   */
  reviewUnfinished: { topic: string; person: string }[];
}

async function readGrants(
  fetchFn: typeof fetch,
  kp: string,
): Promise<Grant[] | ShareStop> {
  const record = await readSharingRecord(fetchFn, kp);
  if (record.status === "none") return [];
  if (record.status === "invalid")
    return stopped("record", { status: "record-invalid" });
  if (record.status !== "ok") return stopped("record", record);
  return record.grants;
}

/**
 * What every run completes before its own change, asking nothing
 * (specification 1.5, "Any run"): every grant `removing` first; then
 * every grant `adding` whose ACL grants the contact and all the agents
 * it names, from step 4. For a topic's first reader that is only the
 * review's step 6, and the grant stays `adding` until `kp share add`.
 */
export async function completeStopped(
  fetchFn: typeof fetch,
  options: { kp: string; owner: string },
): Promise<StoppedDone | ShareStop> {
  const done: StoppedDone = {
    status: "done",
    completed: 0,
    reviewUnfinished: [],
  };
  const targetOf = (g: Grant): ShareTarget => ({
    kp: options.kp,
    owner: options.owner,
    topic: g.topic,
    contact: { person: g.person, agents: g.agents },
  });
  const first = await readGrants(fetchFn, options.kp);
  if (!Array.isArray(first)) return first;
  for (const g of first.filter((g) => g.state === "removing")) {
    const removed = await shareRemove(fetchFn, targetOf(g));
    if (removed.status !== "removed") return removed;
    done.completed += 1;
  }
  const grants = await readGrants(fetchFn, options.kp);
  if (!Array.isArray(grants)) return grants;
  for (const g of grants.filter((g) => g.state === "adding")) {
    const state = await aclState(fetchFn, targetOf(g));
    if ("status" in state) return state;
    const named = [g.person, ...g.agents];
    if (!named.every((r) => state.access.readers.includes(r))) continue;
    const firstReader =
      state.access.readers.every(
        (r) => named.includes(r) || state.access.agents.includes(r),
      ) &&
      !grants.some(
        (o) => o.topic === g.topic && o.state === "granted" && o !== g,
      );
    if (firstReader) {
      const moved = await moveArrivals(fetchFn, options.kp, g.topic);
      if (typeof moved !== "number") return moved;
      done.reviewUnfinished.push({ topic: g.topic, person: g.person });
      continue;
    }
    const added = await shareAdd(fetchFn, targetOf(g));
    if (added.status === "stopped") return added;
    if (added.status !== "shared")
      return stopped("record", { status: added.status });
    done.completed += 1;
  }
  return done;
}
