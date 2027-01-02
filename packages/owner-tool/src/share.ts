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
  isTopicIdentifier,
  isGroupName,
  itemFileName,
  list,
  meetsRule,
  rulesMet,
  parseItem,
  parsePrivacy,
  parseTopicList,
  read,
  readGrantDirectory,
  remove,
  webId,
  write,
  type MemoryItem,
  type PrivacyResult,
  type Rule,
} from "@knowledge-pods/core";
import { Parser, type Quad } from "n3";
import { printableLine } from "./account.js";
import { readAddressBook, type AddressBookEntry } from "./contacts.js";
import { putMissingDirectoryAcl, writeGrantDirectory } from "./grants.js";
import { listGroups, type GroupState } from "./groups.js";
import { sameJson, stopped, type ShareStop } from "./stops.js";
import {
  groupIri,
  newGrantId,
  readSharedTopicsList,
  readSharingRecord,
  writeSharedTopicsList,
  writeSharingRecord,
  type Grant,
  type GroupGrant,
  type SharedEntry,
} from "./sharing.js";
import {
  editTopicAcl,
  readTopicAcl,
  seeAlsoKey,
  writeTopicAcl,
} from "./topic-acl.js";

const aclNs = "http://www.w3.org/ns/auth/acl#";
const actedFor = "http://www.w3.org/ns/prov#actedOnBehalfOf";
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
  /** A procedural item is named as a rule for the owner's agents (#308). */
  memoryType: MemoryItem["memoryType"];
  /** The rules of ADR-0014 the item meets, at least one (#150). */
  rules: Rule[];
}

/**
 * An item the second look lists (specification 1.5, "A review that
 * stopped"): released already, so no rule is named for it.
 */
export type ReleasedItem = Omit<ReviewItem, "rules">;

/**
 * An item as a question or a list before one shows it: the whole fact,
 * in one line, and a rule named as one (#308).
 */
export const shownItem = (i: ReleasedItem): string =>
  `${i.memoryType === "procedural" ? "[a rule for your agents]  " : ""}${printableLine(i.content)}`;

export type Decision = "release" | "keep-private";

/**
 * The owner's second look at an item released while the review named
 * other readers (specification 1.5, "A review that stopped"): it stays
 * released, or it is declined and kept private.
 */
export type SecondLook = "stays-released" | "keep-private";

/** The questions of the review before the first reader, in a terminal. */
export interface ReviewQuestions {
  /**
   * The items that meet a rule, and the WebIDs of every reader the
   * sharing record names for the topic, so that the question names them
   * all.
   */
  decide?: (
    items: ReviewItem[],
    readers: string[],
  ) => Promise<Record<string, Decision>>;
  /**
   * The items released before the review named every reader: asked when
   * a review not finished goes on with a reader it did not name. With
   * `known`, `readers` are those the review named when the items were
   * released; without, those are not known (a run stopped before the
   * entry counted its reader) and `readers` are every reader of the
   * topic. Without an answer an item keeps its release.
   */
  recheck?: (
    items: ReleasedItem[],
    readers: string[],
    known: boolean,
  ) => Promise<Record<string, SecondLook>>;
}

export type { ShareStop } from "./stops.js";

export type ShareAddResult =
  | {
      status: "shared";
      /** The review before the first reader ran (ADR-0014). */
      firstReader: boolean;
      released: number;
      keptPrivate: number;
      /** Items that arrived during the review, moved away (step 6). */
      movedAway: number;
      /** Items the second look named that keep their release. */
      stayReleased?: string[];
    }
  /** Items need the owner's decision; the review waits for it. */
  | { status: "decision-needed"; items: string[]; stayReleased?: string[] }
  | ShareStop;

export type ShareRemoveResult =
  | {
      status: "removed";
      /** Whether the record held a grant; null when it could not be read. */
      hadGrant: boolean | null;
      /**
       * Agents whose document could not be read (`agent-not-checked`):
       * removed unless another grant of the topic names them.
       */
      agentNotChecked: string[];
      /**
       * The contact reads on through what the owner tool does not write
       * (memory/.acl, a class of readers): `readers-not-known`.
       */
      stillReads: boolean;
    }
  | ShareStop;

/** A topic's container. Internal to the package. */
export const topicFolder = (kp: string, topic: string) =>
  `${kp}memory/${topic}/`;

/** A contact no command may share with: the owner. */
class NotAContact extends TypeError {}

function checkTarget(target: ShareTarget): void {
  const owner = webId(target.owner);
  const named = [target.contact.person, ...target.contact.agents].map(webId);
  // The owner holds control of every topic; as a contact they would be
  // a reader of their own Pod (specification 1.2, invariant 2).
  if (named.includes(owner))
    throw new NotAContact("the owner is no contact of their own");
}

// ---------------------------------------------------------------- record

type RecordChange = Grant[] | ShareStop;

/** Both kinds of grant the record holds. */
export interface RecordGrants {
  grants: Grant[];
  groupGrants: GroupGrant[];
}

// A grant without the mark that it owes the second look (ADR-0077).
function withoutMark<G extends Grant | GroupGrant>(g: G): G {
  const copy = { ...g };
  delete copy.secondLookOwed;
  return copy;
}

// A grant without the keep private answers `done` names (ADR-0077).
function withoutAnswers<G extends Grant | GroupGrant>(
  g: G,
  done: Set<string>,
): G {
  const left = (g.keepPrivate ?? []).filter((i) => !done.has(i));
  const copy = { ...g };
  delete copy.keepPrivate;
  return left.length === 0 ? copy : { ...copy, keepPrivate: left };
}

/**
 * Reads the record, applies `change` to both kinds of grant, writes it
 * on the version read; again on a change elsewhere, three times at most
 * (`shared-list-busy`). Internal to the package.
 */
export async function updateBoth(
  fetchFn: typeof fetch,
  kp: string,
  at: string,
  change: (record: RecordGrants) => RecordGrants,
): Promise<RecordGrants | ShareStop> {
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const record = await readSharingRecord(fetchFn, kp);
    if (record.status === "invalid")
      return stopped(at, { status: "record-invalid" });
    if (record.status !== "ok" && record.status !== "none")
      return stopped(at, record);
    const before: RecordGrants =
      record.status === "ok"
        ? { grants: record.grants, groupGrants: record.groupGrants }
        : { grants: [], groupGrants: [] };
    const changed = change(before);
    // Only a grant `adding` owes the second look (ADR-0077).
    const after: RecordGrants = {
      grants: changed.grants.map((g) =>
        g.state === "adding" ? g : withoutMark(g),
      ),
      groupGrants: changed.groupGrants.map((g) =>
        g.state === "adding" ? g : withoutMark(g),
      ),
    };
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
      grants: after.grants,
      groupGrants: after.groupGrants,
      basedOn,
    });
    if (written.status === "written") return after;
    if (written.status !== "changed-elsewhere") return stopped(at, written);
  }
  return stopped(at, { status: "shared-list-busy" });
}

// The contact grants only; the group grants stay as they are.
async function updateRecord(
  fetchFn: typeof fetch,
  kp: string,
  at: string,
  change: (grants: Grant[]) => Grant[],
): Promise<RecordChange> {
  const done = await updateBoth(fetchFn, kp, at, (r) => ({
    grants: change(r.grants),
    groupGrants: r.groupGrants,
  }));
  return "status" in done ? done : done.grants;
}

// ------------------------------------------------------------------ list

/** The list read, changed and written on its version. Internal. */
export async function updateList(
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

/**
 * What an entry is written from besides the contact grants and the ACL:
 * the group grants of the record, the owner's groups as their documents
 * state them (null when they could not be listed), and the WebIDs the
 * address book holds as contacts or their agents (null when it could not
 * be read). Internal to the package.
 */
export interface EntryContext {
  groupGrants: GroupGrant[];
  groups: Map<string, GroupState> | null;
  book: Set<string> | null;
}

/** Reads what `entryFor` needs besides the record's contact grants. */
export async function entryContext(
  fetchFn: typeof fetch,
  kp: string,
): Promise<EntryContext | ShareStop> {
  const record = await readSharingRecord(fetchFn, kp);
  if (record.status === "invalid")
    return stopped("record", { status: "record-invalid" });
  if (record.status !== "ok" && record.status !== "none")
    return stopped("record", record);
  // A read that is refused stops the write: "readers not known" stays
  // until task 5.1, so only content that is there and not valid gives it.
  const listed = await listGroups(fetchFn, kp);
  if (listed.status !== "ok") return stopped("groups", listed);
  if (
    listed.groups.some(
      (g) => g.status === "invalid" && g.problem === "unreadable",
    )
  )
    return stopped("groups", { status: "group-unreadable" });
  const book = await readAddressBook(fetchFn, kp);
  if (
    book.status !== "ok" &&
    book.status !== "none" &&
    book.status !== "invalid"
  )
    return stopped("contacts", book);
  return {
    groupGrants: record.status === "ok" ? record.groupGrants : [],
    groups: new Map(listed.groups.map((g) => [g.id, g])),
    book:
      book.status === "ok"
        ? new Set(
            book.contacts.flatMap((c) =>
              c.defaultAgent === null ? [c.person] : [c.person, c.defaultAgent],
            ),
          )
        : book.status === "none"
          ? new Set()
          : null,
  };
}

/**
 * Whether the topic's ACL, outside its group blocks, grants anyone no
 * contact grant of the topic names: a class, a foreign group or an
 * origin, an agent in `#owner` or `#agents` that is none of the owner's,
 * or a WebID or agent of no grant (specification 1.5, "Readers not
 * known"). Internal to the package.
 */
export function grantsOthers(
  topic: string,
  grants: Grant[],
  acl: Readers,
): boolean {
  const known = new Set(
    grants
      .filter((g) => g.topic === topic)
      .flatMap((g) => [g.person, ...g.agents]),
  );
  return (
    acl.foreign || acl.forced.length > 0 || acl.plain.some((r) => !known.has(r))
  );
}

/**
 * The entry of `topic` as the record gives it (specification 1.5, "How an
 * entry is kept, for groups"): the current name of every group with a
 * grant of the topic, in any state, and the number of the topic's
 * contact grants in any state, less each person whom both the group
 * document and the topic's block of a group whose grant is `adding` or
 * `granted` name. "Readers not known" (null, no names) when the ACL
 * grants anyone the record does not account for, a group with a grant or
 * a block is invalid, a group block has no grant of its group, or the
 * entry is "readers not known" already, which no write turns back into a
 * number before task 5.1. Internal to the package.
 */
export function entryFor(
  topic: string,
  grants: Grant[],
  acl: Readers,
  current: SharedEntry | undefined,
  ctx: EntryContext,
): SharedEntry {
  const unknown: SharedEntry = { topic, groups: [], individual: null };
  if (current !== undefined && current.individual === null) return unknown;
  const own = grants.filter((g) => g.topic === topic);
  const ownGroups = ctx.groupGrants.filter((g) => g.topic === topic);
  if (grantsOthers(topic, grants, acl)) return unknown;
  const groupOf = (id: string) => {
    const found = ctx.groups?.get(id);
    return found?.status === "valid" ? found.group : null;
  };
  if (
    (ctx.groups === null &&
      (ownGroups.length > 0 || acl.groupBlocks.length > 0)) ||
    ownGroups.some((g) => groupOf(g.group) === null)
  )
    return unknown;
  for (const block of acl.groupBlocks) {
    const group = block.group === null ? null : groupOf(block.group);
    if (
      group === null ||
      !ownGroups.some((g) => g.group === block.group) ||
      block.agents.some(
        (a) => !group.members.includes(a) && ctx.book?.has(a) !== true,
      )
    )
      return unknown;
  }
  const throughGroup = (person: string) =>
    ownGroups.some((g) => {
      if (g.state === "removing") return false;
      const group = groupOf(g.group);
      const block = acl.groupBlocks.find((b) => b.group === g.group);
      return (
        group !== null &&
        group.members.includes(person) &&
        block?.agents.includes(person) === true
      );
    });
  const names = ownGroups.map((g) => groupOf(g.group)?.name ?? "");
  if (!names.every(isGroupName)) return unknown;
  return {
    topic,
    groups: [...new Set(names)].sort(),
    individual: own.filter((g) => !throughGroup(g.person)).length,
  };
}

/** The list with `entry` in place of the topic's own. Internal. */
export const withEntry = (entries: SharedEntry[], entry: SharedEntry) =>
  [...entries.filter((e) => e.topic !== entry.topic), entry].sort((a, b) =>
    a.topic.localeCompare(b.topic),
  );

// ------------------------------------------------------------------- ACL

const aclTerm = (local: string) => `${aclNs}${local}`;
// Statements that grant more than named agents: a class, a group of
// another kind than the owner tool writes (`acl:agentGroup`), an origin
// (specification 1.5, "Readers not known").
const wider = new Set(["agentClass", "agentGroup", "origin"].map(aclTerm));

function parseAcl(turtle: string, aclUrl: string): Quad[] | null {
  try {
    return new Parser({ baseIRI: aclUrl }).parse(turtle);
  } catch {
    return null;
  }
}

// The agents a block of an ACL names, by the block's address.
const agentsOf = (quads: Quad[], block: string) =>
  quads
    .filter(
      (q) =>
        q.subject.value === block && q.predicate.value === aclTerm("agent"),
    )
    .map((q) => q.object.value);

/** A block of an ACL with `rdfs:seeAlso`: a group block. */
export interface GroupBlock {
  /** The address `rdfs:seeAlso` names. */
  seeAlso: string;
  /**
   * The group it names, or null for an address that is no group
   * document's `#group` in `owner/groups/` (a hand edit).
   */
  group: string | null;
  /** The agents it names, owner and owner's agents left out. */
  agents: string[];
}

/** Who an ACL grants besides the owner and the owner's agents. */
export interface Readers {
  /** Every agent any block names. */
  others: string[];
  /**
   * Agents `#owner` or `#agents` name: outsiders whatever the record
   * holds (specification 1.5, "Readers not known").
   */
  forced: string[];
  /**
   * Agents the other blocks without `rdfs:seeAlso` name, the block for
   * individual grants among them.
   */
  plain: string[];
  /** The group blocks (specification 1.2). */
  groupBlocks: GroupBlock[];
  /** A block grants a class, a group or an origin. */
  foreign: boolean;
}

/** No block grants anyone: a group block without members grants no one. */
export const isNobody = (r: Readers) => r.others.length === 0 && !r.foreign;

const rdfsSeeAlso = "http://www.w3.org/2000/01/rdf-schema#seeAlso";

// The group a group block's rdfs:seeAlso names, or null.
function groupNamed(kp: string, iri: string): string | null {
  const prefix = `${kp}owner/groups/`;
  if (!iri.startsWith(prefix) || !iri.endsWith(".ttl#group")) return null;
  const id = iri.slice(prefix.length, -".ttl#group".length);
  return isTopicIdentifier(id) ? id : null;
}

function readersOf(
  quads: Quad[],
  aclUrl: string,
  owner: string,
  ownerAgents: string[],
  kp: string,
): Readers {
  const outside = (a: string) => a !== owner && !ownerAgents.includes(a);
  const named = quads
    .filter((q) => q.predicate.value === aclTerm("agent"))
    .map((q) => q.object.value);
  const linked = new Map<string, string[]>();
  for (const q of quads.filter((q) => q.predicate.value === rdfsSeeAlso))
    linked.set(q.subject.value, [
      ...(linked.get(q.subject.value) ?? []),
      seeAlsoKey(q.object),
    ]);
  const ownerBlocks = new Set([`${aclUrl}#owner`, `${aclUrl}#agents`]);
  const plain = quads
    .filter(
      (q) =>
        q.predicate.value === aclTerm("agent") &&
        !linked.has(q.subject.value) &&
        !ownerBlocks.has(q.subject.value),
    )
    .map((q) => q.object.value);
  return {
    others: [...new Set(named)].filter(outside),
    forced: [
      ...new Set([
        ...agentsOf(quads, `${aclUrl}#owner`),
        ...agentsOf(quads, `${aclUrl}#agents`),
      ]),
    ].filter(outside),
    plain: [...new Set(plain)].filter(outside),
    // A block that names two addresses names no one group: a hand edit.
    groupBlocks: [...linked].map(([subject, also]) => ({
      seeAlso: also[0] ?? "",
      group: also.length === 1 ? groupNamed(kp, also[0] ?? "") : null,
      agents: [...new Set(agentsOf(quads, subject))].filter(outside),
    })),
    foreign: quads.some((q) => wider.has(q.predicate.value)),
  };
}

/** A topic's ACL as the sharing code reads it. Internal to the package. */
export interface AclState extends Readers {
  /** The topic's own ACL; null when it has none and inherits memory/.acl. */
  own: { url: string; etag: string } | null;
  /** The owner's agents: those `memory/.acl#agents` names (`enterAgent`). */
  ownerAgents: string[];
  /** The agents the block for individual grants names. */
  readers: string[];
  /**
   * Who `memory/.acl` grants besides the owner and the owner's agents:
   * they read the topic whenever it has no ACL of its own.
   */
  inherited: Readers;
}

// The topic's ACL as it is, every block of it; without one of its own,
// what it inherits from memory/.acl. One that cannot be read as Turtle
// stops the run: read as "no readers" it would let a removal report
// success and an addition skip the count (fail closed). Internal.
export async function aclState(
  fetchFn: typeof fetch,
  target: ShareTarget,
): Promise<AclState | ShareStop> {
  const memoryAcl = `${target.kp}memory/.acl`;
  const memoryRead = await read(fetchFn, memoryAcl, { accept: turtleType });
  if (memoryRead.status !== "ok") return stopped("acl", memoryRead);
  const memoryQuads = parseAcl(memoryRead.body, memoryAcl);
  if (memoryQuads === null) return stopped("acl", { status: "acl-invalid" });
  const ownerAgents = agentsOf(memoryQuads, `${memoryAcl}#agents`);
  const fromMemory = readersOf(
    memoryQuads,
    memoryAcl,
    target.owner,
    ownerAgents,
    target.kp,
  );
  // Nothing in memory/.acl is the owner tool's grant of a reader.
  const inherited: Readers = {
    ...fromMemory,
    forced: fromMemory.others,
    plain: fromMemory.others,
    groupBlocks: [],
  };
  const acl = await readTopicAcl(fetchFn, topicFolder(target.kp, target.topic));
  if (acl.status === "none")
    return { own: null, ownerAgents, readers: [], ...inherited, inherited };
  if (acl.status === "not-turtle")
    return stopped("acl", { status: "acl-invalid" });
  if (acl.status !== "ok") return stopped("acl", acl);
  if (acl.etag === null) return stopped("acl", { status: "no-version" });
  const quads = parseAcl(acl.turtle, acl.url);
  if (quads === null) return stopped("acl", { status: "acl-invalid" });
  return {
    own: { url: acl.url, etag: acl.etag },
    ownerAgents,
    readers: agentsOf(quads, `${acl.url}#individual`),
    ...readersOf(quads, acl.url, target.owner, ownerAgents, target.kp),
    inherited,
  };
}

/**
 * Whether the topic's ACL, or what it inherits, grants anyone besides
 * the owner and the owner's agents (`kp share list`: a review is not
 * finished while it grants nobody; specification 1.5, "Sharing").
 */
export async function topicHasReader(
  fetchFn: typeof fetch,
  where: { kp: string; owner: string; topic: string },
): Promise<boolean | ShareStop> {
  const acl = await aclState(fetchFn, {
    ...where,
    contact: { person: where.owner, agents: [] },
  });
  return "status" in acl ? acl : !isNobody(acl);
}

// Who reads once `leaving` is out of the blocks a contact's removal
// writes: with nobody left in the topic's own ACL it is deleted, and what
// memory/.acl grants reads. The group blocks stay as they are.
function readersAfter(state: AclState, leaving: Set<string>): Readers {
  // Without an ACL of its own nothing was written: memory/.acl grants
  // what it granted.
  if (state.own === null) return state.inherited;
  const inGroup = (a: string) =>
    state.groupBlocks.some((b) => b.agents.includes(a));
  const left: Readers = {
    others: state.others.filter((a) => !leaving.has(a) || inGroup(a)),
    forced: state.forced.filter((a) => !leaving.has(a)),
    plain: state.plain.filter((a) => !leaving.has(a)),
    groupBlocks: state.groupBlocks,
    foreign: state.foreign,
  };
  return isNobody(left) && left.groupBlocks.length === 0
    ? state.inherited
    : left;
}

// Writes the topic's ACL. One that exists is changed and keeps what the
// owner tool did not write; with nobody left but the owner and the
// owner's agents it is deleted, at the address it was read from, and
// read back as gone, so that the topic inherits memory/.acl again
// (specification 1.2); a new one names the owner, the owner's agents
// and `add`.
async function writeAcl(
  fetchFn: typeof fetch,
  target: ShareTarget,
  state: AclState,
  change: { add: string[]; remove: Set<string> },
): Promise<ShareStop | null> {
  const folder = topicFolder(target.kp, target.topic);
  if (state.own === null) {
    if (change.add.length === 0) return null;
    const created = await writeTopicAcl(
      fetchFn,
      folder,
      { owner: target.owner, agents: state.ownerAgents, readers: change.add },
      { basedOn: "none" },
    );
    return created.status === "written" ? null : stopped("acl", created);
  }
  const inGroup = (a: string) =>
    state.groupBlocks.some((b) => b.agents.includes(a));
  const left = [
    ...state.others.filter((a) => !change.remove.has(a) || inGroup(a)),
    ...change.add,
  ];
  // A group block stays, the block of a group without members too
  // (ADR-0003): the ACL goes only with nobody and no group left.
  if (left.length === 0 && !state.foreign && state.groupBlocks.length === 0) {
    const gone = await remove(fetchFn, state.own.url, {
      ifMatch: state.own.etag,
    });
    if (gone.status !== "deleted" && gone.status !== "not-found")
      return stopped("acl", gone);
    const back = await read(fetchFn, state.own.url, { accept: turtleType });
    return back.status === "not-found"
      ? null
      : stopped("acl", { status: "not-confirmed" });
  }
  const written = await editTopicAcl(
    fetchFn,
    folder,
    { owner: target.owner, add: change.add, remove: [...change.remove] },
    { basedOn: { etag: state.own.etag } },
  );
  return written.status === "written" ? null : stopped("acl", written);
}

// An agent document is read for at most this long, and this much of it.
const documentTimeout = 5_000;
const documentBytes = 64 * 1024;

// Whom an agent's document says the agent acts for (specification 1.3),
// or null when it cannot be read in time. Agent documents are public, so
// they are read without the owner's sign-in: an address a hand edit put
// in an ACL gets no token, and a server that answers slowly or without
// end holds nothing up. Limit: any address in the ACL is asked, one on
// the local network too; only the owner can write the ACL.
async function actingFor(agent: string): Promise<string[] | null> {
  let document: URL;
  try {
    document = new URL(agent);
  } catch {
    return null;
  }
  if (document.protocol !== "http:" && document.protocol !== "https:")
    return null;
  document.hash = "";
  try {
    const response = await globalThis.fetch(document.href, {
      headers: { accept: turtleType },
      redirect: "manual",
      signal: AbortSignal.timeout(documentTimeout),
    });
    if (!response.ok || response.body === null) {
      await response.body?.cancel();
      return null;
    }
    const reader = response.body.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > documentBytes) {
        await reader.cancel();
        return null;
      }
      parts.push(value);
    }
    const body = new TextDecoder().decode(
      parts.reduce((all, part) => {
        const joined = new Uint8Array(all.byteLength + part.byteLength);
        joined.set(all);
        joined.set(part, all.byteLength);
        return joined;
      }, new Uint8Array()),
    );
    const quads = parseAcl(body, document.href);
    if (quads === null) return null;
    return quads
      .filter(
        (q) => q.subject.value === agent && q.predicate.value === actedFor,
      )
      .map((q) => q.object.value);
  } catch {
    return null;
  }
}

/** Whether an ACL or a record names a WebID there. Internal. */
export const isWebId = (value: string) => {
  try {
    webId(value);
    return true;
  } catch {
    return false;
  }
};

// --------------------------------------------------------- grant directory

/**
 * The people the contact grants and the address book name for an agent:
 * what the owner confirmed, unlike a group document, which a hand edit
 * can change (ADR-0042). Internal.
 */
export const peopleConfirmedFor = (
  agent: string,
  grants: Pick<Grant, "person" | "agents">[],
  contacts: Pick<AddressBookEntry, "person" | "defaultAgent">[],
): string[] => [
  ...new Set([
    ...grants.filter((g) => g.agents.includes(agent)).map((g) => g.person),
    ...contacts.filter((c) => c.defaultAgent === agent).map((c) => c.person),
  ]),
];

/**
 * The person who reads an agent's grant directory with it when a topic
 * leaves it or is renamed: the one of `confirmed`, the people confirmed
 * for the agent. Null when there is none, or more than one: the
 * directory's ACL then stays as it is. The owner, whom a hand edit can
 * name, is never that person. Internal.
 */
export function directoryPerson(
  owner: string,
  confirmed: string[],
): string | null {
  const [person, ...more] = confirmed.filter((p) => p !== owner);
  return person === undefined || more.length > 0 ? null : person;
}

/**
 * Adds or removes the topic in one agent's grant directory. Without a
 * person (`directoryPerson`) its ACL stays as it is, and a directory that
 * does not exist is not made. Internal.
 */
export async function changeDirectory(
  fetchFn: typeof fetch,
  target: Pick<ShareTarget, "kp" | "owner" | "topic">,
  agent: string,
  person: string | null,
  add: boolean,
): Promise<ShareStop | null> {
  const folder = topicFolder(target.kp, target.topic);
  // A refused write is read and compared again once, then reported
  // (specification 1.5, Errors: 412); only the record and the list are
  // tried three times.
  for (let attempt = 0; attempt < 2; attempt += 1) {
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
    if (person === null && current.status === "none") return null;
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
  return stopped("grant-directory", { status: "changed-elsewhere" });
}

/**
 * Enters the topic in one agent's grant directory. One that names it
 * already gets its ACL where that is missing: a run that stopped between
 * the two writes leaves it readable by the owner only. A directory that
 * goes meanwhile is entered anew, so that the caller goes on to the step
 * that notices a removal on another device. Internal.
 */
export async function enterInDirectory(
  fetchFn: typeof fetch,
  target: Pick<ShareTarget, "kp" | "owner" | "topic">,
  agent: string,
  person: string,
): Promise<ShareStop | null> {
  const now = await readGrantDirectory(fetchFn, target.kp, agent);
  if (
    now.status === "ok" &&
    now.containers.includes(topicFolder(target.kp, target.topic))
  ) {
    const acl = await putMissingDirectoryAcl(fetchFn, {
      kp: target.kp,
      owner: target.owner,
      agent,
      person,
    });
    if (acl.status === "there") return null;
    if (acl.status !== "changed-elsewhere")
      return stopped("grant-directory", acl);
  }
  return changeDirectory(fetchFn, target, agent, person, true);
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
export async function itemsOf(
  fetchFn: typeof fetch,
  kp: string,
  topic: string,
): Promise<{ items: StoredItem[]; strays: Stray[] } | ShareStop> {
  const listed = await list(fetchFn, topicFolder(kp, topic));
  if (listed.status !== "ok") return stopped("review", listed);
  // A member the listing names but cannot count (an encoded slash in its
  // name) cannot be judged either.
  if (listed.dropped.length > 0)
    return stopped("review", { status: "not-an-item" });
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

/** The front matter of `privacy.md`, read as the rules of ADR-0014 need it. */
export async function privacyOf(fetchFn: typeof fetch, kp: string) {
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
  owner: string,
): Promise<
  { pending: StoredItem[]; strays: Stray[]; privacy: PrivacyResult } | ShareStop
> {
  const found = await itemsOf(fetchFn, kp, topic);
  if ("status" in found) return found;
  const privacy = await privacyOf(fetchFn, kp);
  return {
    pending: found.items.filter(
      (s) =>
        s.item.releasedAt === undefined &&
        meetsRule(s.item, topic, privacy, owner),
    ),
    strays: found.strays,
    privacy,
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
  if (!isTopicIdentifier(at.topic) || at.topic === "private")
    throw new TypeError(`${at.topic} is no topic an item is shared from`);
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

async function moveToPrivate(
  fetchFn: typeof fetch,
  kp: string,
  stored: StoredItem,
  confirmation: "declined" | "waiting",
): Promise<{ status: "moved" } | ShareStop> {
  const moved: MemoryItem = { ...stored.item, confirmation };
  delete moved.releasedAt;
  const target = `${kp}memory/private/${itemFileName(stored.item.identifier)}`;
  // Moved onto itself, the delete below would remove the only copy.
  if (stored.url === target)
    return stopped("keep-private", { status: "already-private" });
  // Without a version, the delete below could remove a newer one.
  if (stored.etag === null)
    return stopped("keep-private", { status: "no-version" });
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
  // A copy that differs only in how it is confirmed is this item from a
  // move that stopped (step 6 wrote it as waiting): it gets this move's.
  if (written.status === "changed-elsewhere" && !sameJson(back.body, body)) {
    if (!sameJson(back.body, body, ["confirmation", "releasedAt"]))
      return stopped("keep-private", { status: "target-exists" });
    if (back.etag === null)
      return stopped("keep-private", { status: "no-version" });
    const confirmed = await write(fetchFn, target, body, {
      contentType: jsonLd,
      ifMatch: back.etag,
    });
    if (confirmed.status !== "written")
      return stopped("keep-private", confirmed);
  }
  const gone = await remove(fetchFn, stored.url, { ifMatch: stored.etag });
  if (gone.status !== "deleted" && gone.status !== "not-found")
    return stopped("keep-private", gone);
  return { status: "moved" };
}

// Step 6 of the review: what arrived during it and meets a rule is moved
// to /memory/private/ as waiting, without asking (ADR-0014); so is what
// is no valid item, as it lies, since nothing can say it may be read. A
// stray that cannot be moved as text (a container, binary data) stops
// the run before the grant counts as granted.
export async function moveArrivals(
  fetchFn: typeof fetch,
  kp: string,
  topic: string,
  owner: string,
): Promise<number | ShareStop> {
  const found = await pendingItems(fetchFn, kp, topic, owner);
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
    // Without a version, the delete below could remove a newer one.
    if (stray.etag === null) return stopped("review", { status: "no-version" });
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
    const gone = await remove(fetchFn, stray.url, { ifMatch: stray.etag });
    if (gone.status !== "deleted" && gone.status !== "not-found")
      return stopped("review", gone);
  }
  return found.pending.length + found.strays.length;
}

// ------------------------------------------------------------------- add

const sameGrant = (g: Grant, target: ShareTarget) =>
  g.topic === target.topic && g.person === target.contact.person;

// The review before the first reader runs for a grant unless the topic
// is on the list of shared topics and another grant of the record is
// `granted` and read through the ACL (specification 1.5, "A first
// reader"): once too often rather than once too seldom.
// A group grant reads through the ACL when its block names a WebID: a
// group without members reads nothing (ADR-0078).
export function groupReads(kp: string, g: GroupGrant, acl: Readers): boolean {
  return acl.groupBlocks.some(
    (b) => b.seeAlso === groupIri(kp, g.group) && b.agents.length > 0,
  );
}

/**
 * Whether a grant is the topic's first reader (specification 1.5, "A
 * first reader, for both kinds of grant"): unless the topic is on the
 * list and another grant of it is `granted` and read through the ACL.
 * `other` tells the grant itself apart. Internal to the package.
 */
export function firstReaderOf(
  kp: string,
  topic: string,
  record: RecordGrants,
  acl: AclState,
  onList: boolean,
  other: { person?: string; group?: string },
): boolean {
  const anotherReads =
    record.grants.some(
      (g) =>
        g.topic === topic &&
        g.state === "granted" &&
        g.person !== other.person &&
        acl.readers.includes(g.person),
    ) ||
    record.groupGrants.some(
      (g) =>
        g.topic === topic &&
        g.state === "granted" &&
        g.group !== other.group &&
        groupReads(kp, g, acl),
    );
  return !(onList && anotherReads);
}

function isFirstReader(
  grants: Grant[],
  target: ShareTarget,
  acl: AclState,
  onList: boolean,
  groupGrants: GroupGrant[],
): boolean {
  return firstReaderOf(
    target.kp,
    target.topic,
    { grants, groupGrants },
    acl,
    onList,
    { person: target.contact.person },
  );
}

// No record while an ACL of a shared topic grants a reader: the record
// was lost, and a count from an empty record would name fewer people
// than read (ADR-0044, invariant 1). Nothing is granted until it is put
// right.
/**
 * `record-missing` while the record is absent and the topic's ACL
 * (`before`, where read) or that of a topic on the list grants a reader
 * or has a group block (ADR-0078).
 */
export async function recordMissing(
  fetchFn: typeof fetch,
  target: ShareTarget,
  before: AclState | null,
): Promise<ShareStop | null> {
  const record = await readSharingRecord(fetchFn, target.kp);
  if (record.status !== "none") return null;
  const lost = stopped("record", { status: "record-missing" });
  const reads = (s: AclState) =>
    s.readers.length > 0 || s.groupBlocks.length > 0;
  if (before !== null && reads(before)) return lost;
  const listed = await readSharedTopicsList(fetchFn, target.kp);
  if (listed.status === "invalid" || listed.status === "none")
    return stopped("list", { status: `list-${listed.status}` });
  if (listed.status !== "ok") return stopped("list", listed);
  for (const entry of listed.entries) {
    const state = await aclState(fetchFn, { ...target, topic: entry.topic });
    if ("status" in state) return state;
    if (reads(state)) return lost;
  }
  return null;
}

// A step 6 that cannot move what arrived would leave it readable: the
// contact is taken back out of the ACL, the grant stays `adding`, and
// the stop is reported (fail closed, ADR-0014). Where that fails too,
// the contact still reads what was not moved, and the stop says so
// (`withdraw-failed`) instead of the step that failed first.
async function withdrawn(
  fetchFn: typeof fetch,
  target: ShareTarget,
  stop: ShareStop,
): Promise<ShareStop> {
  const stillReads = stopped(stop.at, { status: "withdraw-failed" });
  const state = await aclState(fetchFn, target);
  if ("status" in state) return stillReads;
  const leaving = new Set(
    [target.contact.person, ...target.contact.agents].filter((a) =>
      state.others.includes(a),
    ),
  );
  if (leaving.size === 0) return stop;
  const acl = await writeAcl(fetchFn, target, state, {
    add: [],
    remove: leaving,
  });
  return acl === null ? stop : stillReads;
}

// Every item of the topic written again without `prov:wasDerivedFrom`,
// on the version read (ADR-0030).
export async function withoutSources(
  fetchFn: typeof fetch,
  kp: string,
  topic: string,
): Promise<ShareStop | null> {
  const found = await itemsOf(fetchFn, kp, topic);
  if ("status" in found) return found;
  for (const stored of found.items) {
    if (stored.item["prov:wasDerivedFrom"] === undefined) continue;
    if (stored.etag === null)
      return stopped("review", { status: "no-version" });
    const next: MemoryItem = { ...stored.item };
    delete next["prov:wasDerivedFrom"];
    const written = await write(fetchFn, stored.url, JSON.stringify(next), {
      contentType: jsonLd,
      ifMatch: stored.etag,
    });
    if (written.status !== "written") return stopped("review", written);
  }
  return null;
}

// Review step 6 as any run does it for a first reader who may already
// read: what arrived and meets a rule is moved away, and what stays
// loses its source address (ADR-0030), as in `shareAdd`.
export async function sweep(
  fetchFn: typeof fetch,
  kp: string,
  topic: string,
  owner: string,
): Promise<ShareStop | null> {
  const moved = await moveArrivals(fetchFn, kp, topic, owner);
  if (typeof moved !== "number") return moved;
  return withoutSources(fetchFn, kp, topic);
}

// The keep private answers of a second look that the sharing record
// holds for a grant of the topic (ADR-0077): each item still in the
// topic moves to /memory/private/ as declined, then the answers leave
// the record. Every addition does this before the ACL grants anyone,
// and every removal before its grant leaves the record, with or without
// a terminal. Returns how many moved.
export async function finishKeptPrivate(
  fetchFn: typeof fetch,
  kp: string,
  topic: string,
  grants: { topic: string; keepPrivate?: string[] }[],
): Promise<number | ShareStop> {
  const answered = new Set(
    grants.filter((g) => g.topic === topic).flatMap((g) => g.keepPrivate ?? []),
  );
  if (answered.size === 0) return 0;
  const found = await itemsOf(fetchFn, kp, topic);
  if ("status" in found) return found;
  const left = found.items.filter((s) => answered.has(s.item.identifier));
  for (const [i, s] of left.entries()) {
    const moved = await moveToPrivate(fetchFn, kp, s, "declined");
    if (moved.status !== "moved")
      return {
        ...moved,
        notKeptPrivate: left
          .slice(i)
          .map((d) => d.item.identifier)
          .sort(),
        recorded: true,
      };
  }
  const cleared = await updateBoth(fetchFn, kp, "record", (r) => ({
    grants: r.grants.map((g) =>
      g.topic === topic ? withoutAnswers(g, answered) : g,
    ),
    groupGrants: r.groupGrants.map((g) =>
      g.topic === topic ? withoutAnswers(g, answered) : g,
    ),
  }));
  return "status" in cleared ? cleared : left.length;
}

const asReleasedItem = (p: StoredItem): ReleasedItem => ({
  identifier: p.item.identifier,
  content: p.item.content,
  sensitivity: p.item.sensitivity,
  memoryType: p.item.memoryType,
});

// The second look of a review continued with another reader
// (specification 1.5, "A review that stopped"; Lukas, 2026-11-25): the
// items of the topic released before the review named every reader go
// to `recheck` with `readers` (see `ReviewQuestions`); one kept private
// moves to `/memory/private/` as declined (step 3), which drops its
// release with it; every other keeps its release, since a release covers
// the topic (ADR-0014). Without `recheck` nothing is asked.
/** Which grant a second look or a review is for. Internal. */
export type GrantRef = { person: string } | { group: string };

/** Where a review runs, and the questions it asks. Internal. */
export type ReviewTarget = Pick<ShareTarget, "kp" | "owner" | "topic"> &
  ReviewQuestions & {
    ref: GrantRef;
    /**
     * Whether the grant may still be given its reader at step 5; by
     * default, whether it is still `adding`. A member's addition asks
     * instead whether the group's grant still reads (specification 1.5,
     * "Adding a member").
     */
    still?: (record: RecordGrants) => boolean;
  };

const isRef = (ref: GrantRef, topic: string) => ({
  grant: (g: Grant) =>
    "person" in ref && g.topic === topic && g.person === ref.person,
  group: (g: GroupGrant) =>
    "group" in ref && g.topic === topic && g.group === ref.group,
});

const asReviewTarget = (
  target: ShareTarget & ReviewQuestions,
): ReviewTarget => ({ ...target, ref: { person: target.contact.person } });

export async function secondLook(
  fetchFn: typeof fetch,
  target: ReviewTarget,
  readers: string[],
  known: boolean,
  result: { keptPrivate: number; stayReleased?: string[] },
): Promise<ShareStop | null> {
  if (target.recheck === undefined) return null;
  const found = await itemsOf(fetchFn, target.kp, target.topic);
  if ("status" in found) return found;
  const released = found.items.filter((s) => s.item.releasedAt !== undefined);
  if (released.length === 0) return null;
  const answers = await target.recheck(
    released.map(asReleasedItem),
    readers,
    known,
  );
  // The answers enter the record before anything moves (ADR-0077): a
  // run that stops after this write leaves them there, and the next
  // addition or removal of the topic moves them, with or without a
  // terminal. A stop at this write records nothing; the mark stays, and
  // the stop names the answers as not recorded.
  const declined = released.filter(
    (s) => answers[s.item.identifier] === "keep-private",
  );
  const ids = declined.map((d) => d.item.identifier).sort();
  if (ids.length > 0) {
    const is = isRef(target.ref, target.topic);
    const answered = <G extends Grant | GroupGrant>(g: G): G => ({
      ...g,
      keepPrivate: [...new Set([...(g.keepPrivate ?? []), ...ids])].sort(),
    });
    const noted = await updateBoth(fetchFn, target.kp, "record", (r) => ({
      grants: r.grants.map((g) => (is.grant(g) ? answered(g) : g)),
      groupGrants: r.groupGrants.map((g) => (is.group(g) ? answered(g) : g)),
    }));
    if ("status" in noted) return { ...noted, notKeptPrivate: ids };
  }
  for (const [i, s] of declined.entries()) {
    const moved = await moveToPrivate(fetchFn, target.kp, s, "declined");
    if (moved.status !== "moved")
      return {
        ...moved,
        notKeptPrivate: declined
          .slice(i)
          .map((d) => d.item.identifier)
          .sort(),
        recorded: true,
      };
    result.keptPrivate += 1;
  }
  // Named in the answer too, for a caller that shows no reports.
  result.stayReleased = released
    .filter((s) => answers[s.item.identifier] !== "keep-private")
    .map((s) => s.item.identifier)
    .sort();
  if (result.stayReleased.length === 0) delete result.stayReleased;
  return null;
}

// The review before the first reader, steps 2 to 5 (ADR-0014): items
// that meet a rule and are not released go to `decide`, declined ones
// first; then the list must still name the topic and the grant still be
// `adding`. Null when it is done and the ACL may grant the contact.
export async function review(
  fetchFn: typeof fetch,
  target: ReviewTarget,
  readers: string[],
  result: { released: number; keptPrivate: number },
): Promise<ShareAddResult | null> {
  // Review steps 2 to 4: items that meet a rule and are not released.
  const found = await pendingItems(
    fetchFn,
    target.kp,
    target.topic,
    target.owner,
  );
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
        ...asReleasedItem(p),
        rules: rulesMet(p.item, target.topic, found.privacy, target.owner),
      })),
      readers,
    );
    const decided = (p: StoredItem, decision: Decision) =>
      decisions[p.item.identifier] === decision;
    // Anything but an answer of the two leaves the item open.
    const open = pending.filter(
      (p) => !decided(p, "release") && !decided(p, "keep-private"),
    );
    // Declined items go first, before any release (ADR-0014 step 3).
    for (const p of pending.filter((p) => decided(p, "keep-private"))) {
      const moved = await moveToPrivate(fetchFn, target.kp, p, "declined");
      if (moved.status !== "moved") return moved;
      result.keptPrivate += 1;
    }
    for (const p of pending.filter((p) => decided(p, "release"))) {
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
  // No item a reader may read names its source (ADR-0030): the field is
  // removed from every item of the topic, earlier versions included,
  // before the ACL is written; `content` stays as written (ADR-0016).
  const sources = await withoutSources(fetchFn, target.kp, target.topic);
  if (sources !== null) return sources;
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
  const is = isRef(target.ref, target.topic);
  const still =
    record.grants.find(is.grant)?.state ??
    record.groupGrants.find(is.group)?.state;
  if (
    entry === undefined ||
    (target.still === undefined
      ? still !== "adding"
      : !target.still({
          grants: record.grants,
          groupGrants: record.groupGrants,
        }))
  )
    return stopped("review", { status: "review-changed" });
  // The entry still names every reader the record gives: a count or a
  // group name missing means the record changed since step 1.
  const ctx = await entryContext(fetchFn, target.kp);
  if ("status" in ctx) return stopped("review", { status: ctx.reason });
  const acl = await aclState(fetchFn, {
    ...target,
    contact: { person: target.owner, agents: [] },
  });
  if ("status" in acl) return acl;
  const expected = entryFor(target.topic, record.grants, acl, entry, ctx);
  if (
    entry.individual !== null &&
    expected.individual !== null &&
    (entry.individual < expected.individual ||
      expected.groups.some((n) => !entry.groups.includes(n)))
  )
    return stopped("review", { status: "review-changed" });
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
  target: ShareTarget & ReviewQuestions,
): Promise<ShareAddResult> {
  checkTarget(target);
  const result: AddCounts = { released: 0, keptPrivate: 0, movedAway: 0 };
  const added = await addGrant(fetchFn, target, result);
  // The look is done and its mark gone once it named these: every
  // answer names them, since no later run names them again.
  const stay = result.stayReleased;
  return stay === undefined || added.status === "shared"
    ? added
    : { ...added, stayReleased: stay };
}

interface AddCounts {
  released: number;
  keptPrivate: number;
  movedAway: number;
  stayReleased?: string[];
}

async function addGrant(
  fetchFn: typeof fetch,
  target: ShareTarget & ReviewQuestions,
  result: AddCounts,
): Promise<ShareAddResult> {
  const before = await aclState(fetchFn, target);
  if ("status" in before) return before;
  const missing = await recordMissing(fetchFn, target, before);
  if (missing !== null) return missing;
  const granting = new Set([target.contact.person, ...target.contact.agents]);
  const aclGrants = [...granting].every((r) => before.readers.includes(r));
  const listedBefore = await readSharedTopicsList(fetchFn, target.kp);
  const onList =
    listedBefore.status === "ok" &&
    listedBefore.entries.some((e) => e.topic === target.topic);

  // Step 1: the grant enters the record as `adding`. A grant `granted`
  // whose ACL does not grant the contact's WebID (a missing ACL, a hand
  // edit) is an addition again; one whose ACL grants the WebID but not
  // every agent is a replacement not finished, which only
  // `kp contact add --confirm-default-agent` completes.
  let replacement = false;
  // Already `adding` when this run began: an earlier run entered it and
  // stopped, possibly in a review whose own step 1 put the topic on the
  // list (specification 1.5, "A first reader").
  let stoppedBefore = false;
  // A reader the topic's entry did not name when this run began: new to
  // the record, or counted by no entry yet, since a run that entered the
  // grant may have stopped before the entry (specification 1.5).
  let unnamed = false;
  // The grant is new to the record and the topic's entry counted every
  // grant before it: the readers the review named before it are known
  // then.
  let known = false;
  const entryBefore =
    listedBefore.status === "ok"
      ? listedBefore.entries.find((e) => e.topic === target.topic)
      : undefined;
  // An agent another grant of the topic names would be taken from both
  // people by a removal of either: such a contact is refused.
  let claimed = false;
  // The group grants as the record held them when the grant entered.
  let groupsNow: GroupGrant[] = [];
  const change = (all: Grant[]): Grant[] => {
    replacement = false;
    const own = all.find((g) => sameGrant(g, target));
    stoppedBefore = own?.state === "adding";
    // `null`: the entry does not know its readers (ADR-0044).
    const counted = entryBefore?.individual;
    const short =
      counted === null ||
      (counted !== undefined &&
        counted < all.filter((g) => g.topic === target.topic).length);
    unnamed = own === undefined || short;
    known = own === undefined && counted !== undefined && !short;
    // A reader who joins a review not finished (the topic's ACL grants
    // nobody yet) owes the owner the second look; the mark enters with
    // the grant, before anything is asked (ADR-0077).
    const owes =
      unnamed &&
      isNobody(before) &&
      (all.some(
        (g) =>
          g.topic === target.topic &&
          !sameGrant(g, target) &&
          g.state === "adding" &&
          !before.readers.includes(g.person),
      ) ||
        groupsNow.some(
          (g) =>
            g.topic === target.topic &&
            g.state === "adding" &&
            !before.groupBlocks.some((b) => b.group === g.group),
        ));
    const mark = (g: Grant): Grant =>
      owes ? { ...g, secondLookOwed: true } : g;
    claimed = all.some(
      (g) =>
        g.topic === target.topic &&
        !sameGrant(g, target) &&
        g.agents.some((a) => target.contact.agents.includes(a)),
    );
    if (claimed) return all;
    if (own === undefined)
      return [
        ...all,
        mark({
          id: newGrantId(),
          topic: target.topic,
          person: target.contact.person,
          agents: [...target.contact.agents].sort(),
          state: "adding" as const,
        }),
      ];
    if (own.state === "removing") return all;
    const agents = [
      ...new Set([...own.agents, ...target.contact.agents]),
    ].sort();
    if (own.state === "granted") {
      const complete =
        aclGrants &&
        agents.length === own.agents.length &&
        own.agents.every((a) => before.readers.includes(a));
      if (complete) return all;
      if (before.readers.includes(own.person)) {
        replacement = true;
        return all;
      }
      return all.map((g) =>
        g === own ? mark({ ...g, agents, state: "adding" as const }) : g,
      );
    }
    return all.map((g) => (g === own ? mark({ ...g, agents }) : g));
  };
  const both = await updateBoth(fetchFn, target.kp, "record", (r) => {
    groupsNow = r.groupGrants;
    return { grants: change(r.grants), groupGrants: r.groupGrants };
  });
  if ("status" in both) return both;
  const grants = both.grants;
  const ctx = await entryContext(fetchFn, target.kp);
  if ("status" in ctx) return ctx;
  if (claimed) return stopped("record", { status: "agent-of-another-grant" });
  if (replacement)
    return stopped("record", { status: "replacement-unfinished" });
  const own = grants.find((g) => sameGrant(g, target));
  if (own?.state === "removing")
    return stopped("record", { status: "removal-not-finished" });
  if (own?.state === "granted")
    return { status: "shared", firstReader: false, ...result };
  // A stopped grant the ACL does not grant yet is reviewed again,
  // whatever the list says now: the list no longer tells whether its
  // review finished.
  const firstReader =
    isFirstReader(grants, target, before, onList, ctx.groupGrants) ||
    (stoppedBefore && !before.readers.includes(target.contact.person));
  // Every reader the record names for the topic, for the question; and
  // those a review not finished named before this reader.
  const ofTopic = grants.filter(
    (g) => g.topic === target.topic && g.state !== "removing",
  );
  // The people of the topic's groups too, so that the question names
  // every reader the record gives.
  const groupPeople = ctx.groupGrants
    .filter((g) => g.topic === target.topic && g.state !== "removing")
    .flatMap((g) => {
      const found = ctx.groups?.get(g.group);
      return found?.status === "valid"
        ? found.group.members.filter((m) => !(m in found.group.actsFor))
        : [];
    });
  const readers = [
    ...new Set([...ofTopic.map((g) => g.person), ...groupPeople]),
  ].sort();
  const earlier = ofTopic
    .filter(
      (g) =>
        !sameGrant(g, target) &&
        g.state === "adding" &&
        !before.readers.includes(g.person),
    )
    .map((g) => g.person)
    .sort();

  // Step 2: the entry, and for a first reader the topic with it, in one
  // write (the review's step 1); also when the ACL grants the contact
  // already (a stopped run, a hand edit), since the grant is new to the
  // count then.
  const entered = await updateList(fetchFn, target.kp, "list", (entries) =>
    withEntry(
      entries,
      entryFor(
        target.topic,
        grants,
        before,
        entries.find((e) => e.topic === target.topic),
        ctx,
      ),
    ),
  );
  if (!Array.isArray(entered)) return entered;

  if (!aclGrants) {
    // Keep private answers a second look of the topic recorded and did
    // not finish move first, whoever this run is for (ADR-0077).
    const finished = await finishKeptPrivate(
      fetchFn,
      target.kp,
      target.topic,
      grants,
    );
    if (typeof finished !== "number") {
      if (![...granting].some((r) => before.readers.includes(r)))
        return finished;
      const out = await withdrawn(fetchFn, target, finished);
      return {
        ...out,
        notKeptPrivate: finished.notKeptPrivate,
        recorded: true,
      };
    }
    result.keptPrivate += finished;
    if (firstReader) {
      // The WebID or one of the agents may read already (a stop after
      // the ACL write, then a hand edit or a changed agent): what arrived
      // is moved away before anything is asked.
      if ([...granting].some((r) => before.readers.includes(r))) {
        const moved = await moveArrivals(
          fetchFn,
          target.kp,
          target.topic,
          target.owner,
        );
        if (typeof moved !== "number") return withdrawn(fetchFn, target, moved);
        result.movedAway = moved;
      }
    }
    // The second look the grant owes (ADR-0077; specification 1.5, "A
    // review that stopped"), whether or not the topic still has no
    // reader. A stop keeps the mark, so the next run looks again; where
    // the WebID or an agent may read already, it leaves the ACL first,
    // as in step 6.
    if (own?.secondLookOwed === true) {
      const named = known && earlier.length > 0;
      const looked = await secondLook(
        fetchFn,
        asReviewTarget(target),
        named ? earlier : readers,
        named,
        result,
      );
      if (looked !== null) {
        if (![...granting].some((r) => before.readers.includes(r)))
          return looked;
        const out = await withdrawn(fetchFn, target, looked);
        return looked.notKeptPrivate === undefined
          ? out
          : { ...out, notKeptPrivate: looked.notKeptPrivate };
      }
      // The look is done: the mark and the answers it moved leave
      // before the ACL grants anyone.
      const cleared = await updateRecord(fetchFn, target.kp, "record", (all) =>
        all.map((g) =>
          sameGrant(g, target)
            ? withoutAnswers(withoutMark(g), new Set(g.keepPrivate ?? []))
            : g,
        ),
      );
      if (!Array.isArray(cleared)) return cleared;
    }
    if (firstReader) {
      const reviewed = await review(
        fetchFn,
        asReviewTarget(target),
        readers,
        result,
      );
      if (reviewed !== null) return reviewed;
    }

    // Step 3: the ACL grants the contact's WebID and agents.
    const state = await aclState(fetchFn, target);
    if ("status" in state) return state;
    const acl = await writeAcl(fetchFn, target, state, {
      add: [...granting],
      remove: new Set(),
    });
    if (acl !== null) return acl;
  }

  // Review step 6, also when a stopped first reader is completed: what
  // arrived meanwhile and meets a rule is moved away first, before any
  // grant directory names the topic.
  if (firstReader) {
    const moved = await moveArrivals(
      fetchFn,
      target.kp,
      target.topic,
      target.owner,
    );
    if (typeof moved !== "number") return withdrawn(fetchFn, target, moved);
    result.movedAway += moved;
    // What arrived and stays, from a writer that kept its source, loses
    // it as well (ADR-0030).
    const sources = await withoutSources(fetchFn, target.kp, target.topic);
    if (sources !== null) return withdrawn(fetchFn, target, sources);
    // A first reader the ACL granted before this run: then the review
    // again from its step 1, where it can ask; without a terminal the
    // run stops here, the reader reading (ADR-0054).
    if (aclGrants) {
      if (target.decide === undefined)
        return stopped("review", { status: "review-unfinished" });
      const reviewed = await review(
        fetchFn,
        asReviewTarget(target),
        readers,
        result,
      );
      if (reviewed !== null) return reviewed;
    }
  }

  // Step 4: the grant directory of each of the contact's agents.
  for (const agent of target.contact.agents) {
    const directory = await enterInDirectory(
      fetchFn,
      target,
      agent,
      target.contact.person,
    );
    if (directory !== null) return directory;
  }

  // Step 5: the grant becomes `granted`, only from `adding`. A grant a
  // removal on another device set `removing` or took away meanwhile
  // gets nothing from this run: its ACL write and its grant directories
  // are taken back, since that removal may be past its own steps. One
  // another run completed meanwhile is shared.
  let changed = false;
  let completedElsewhere = false;
  const done = await updateRecord(fetchFn, target.kp, "record", (all) => {
    const now = all.find((g) => sameGrant(g, target));
    completedElsewhere = now?.state === "granted";
    changed = now?.state !== "adding" && !completedElsewhere;
    if (changed || completedElsewhere) return all;
    return all.map((g) =>
      sameGrant(g, target) ? { ...g, state: "granted" as const } : g,
    );
  });
  if (!Array.isArray(done)) return done;
  if (completedElsewhere) return { status: "shared", firstReader, ...result };
  if (changed) {
    const taken = stopped("record", { status: "review-changed" });
    for (const agent of target.contact.agents) {
      const directory = await changeDirectory(
        fetchFn,
        target,
        agent,
        target.contact.person,
        false,
      );
      if (directory !== null) return withdrawn(fetchFn, target, directory);
    }
    return withdrawn(fetchFn, target, taken);
  }
  return { status: "shared", firstReader, ...result };
}

// ---------------------------------------------------------------- remove

/**
 * Takes a topic away from a contact (`kp share remove --contact`): the
 * grant becomes `removing`, every block of the ACL is written without
 * the contact's WebID and agents, their grant directories without the
 * topic, the entry is set (or the topic leaves the list with its last
 * reader), and only then the grant leaves the record. Also without a
 * grant: then the ACL and the directories are put right and the entry
 * stays. A record that cannot be read or is not valid stops no removal:
 * it goes on from the ACL, and the entry becomes "readers not known".
 */
export async function shareRemove(
  fetchFn: typeof fetch,
  target: ShareTarget,
): Promise<ShareRemoveResult> {
  checkTarget(target);
  const person = target.contact.person;
  // Step 1. A record that cannot be read is lost; one whose write fails
  // still tells the grant's agents, and the removal goes on with them
  // and reports the stop once the contact is out of the ACL.
  const before = await readSharingRecord(fetchFn, target.kp);
  const lost = before.status !== "ok" && before.status !== "none";
  let grants = before.status === "ok" ? before.grants : [];
  let recordStop: ShareStop | null = null;
  if (!lost) {
    const recorded = await updateRecord(fetchFn, target.kp, "record", (all) =>
      all.map((g) =>
        sameGrant(g, target) ? { ...g, state: "removing" as const } : g,
      ),
    );
    if (Array.isArray(recorded)) grants = recorded;
    else if (recorded.reason === "shared-list-busy") return recorded;
    else recordStop = recorded;
  }
  const own = grants.find((g) => sameGrant(g, target));

  // Step 2, first for the agents known to be the contact's: the grant's
  // and the address book's; no other server is asked before they are
  // out of the ACL.
  const first = await aclState(fetchFn, target);
  if ("status" in first) return first;
  const notOwners = (values: Iterable<string>, state: AclState) =>
    new Set(
      [...values].filter(
        (a) => a !== target.owner && !state.ownerAgents.includes(a),
      ),
    );
  const known = notOwners(
    [person, ...target.contact.agents, ...(own?.agents ?? [])],
    first,
  );
  let state = first;
  if (state.others.some((a) => known.has(a))) {
    const acl = await writeAcl(fetchFn, target, state, {
      add: [],
      remove: known,
    });
    if (acl !== null) return acl;
    const next = await aclState(fetchFn, target);
    if ("status" in next) return next;
    state = next;
  }

  // Then any other agent no grant of the topic names (those are their
  // contacts', ADR-0054): out when its document says it acts for the
  // contact, and out when its document cannot be read, unless the record
  // could not be read, since then nobody knows whose it is
  // (specification 1.5, "An agent that cannot be checked").
  const namedByGrant = (a: string) =>
    grants.some(
      (g) =>
        g.topic === target.topic && (g.person === a || g.agents.includes(a)),
    );
  // Only the topic's own ACL is the owner tool's to change: what a topic
  // without one inherits from memory/.acl stays, and keeps counting.
  // An agent only a group block names is its group's member, kept by the
  // group commands (specification 1.5, "A person who reads both ways").
  const onlyInGroups = (a: string) =>
    !state.plain.includes(a) && !state.forced.includes(a);
  const unknown =
    state.own === null
      ? []
      : state.others.filter(
          (a) => !known.has(a) && !namedByGrant(a) && !onlyInGroups(a),
        );
  // At most this many documents at once.
  const checked: { agent: string; actsFor: string[] | null }[] = [];
  for (let i = 0; i < unknown.length; i += 8)
    checked.push(
      ...(await Promise.all(
        unknown
          .slice(i, i + 8)
          .map(async (a) => ({ agent: a, actsFor: await actingFor(a) })),
      )),
    );
  const agentNotChecked = checked
    .filter((c) => c.actsFor === null)
    .map((c) => c.agent)
    .sort();
  const theirs = checked
    .filter((c) => c.actsFor?.includes(person) === true)
    .map((c) => c.agent);
  const extra = notOwners([...theirs, ...(lost ? [] : agentNotChecked)], state);
  if (extra.size > 0) {
    const acl = await writeAcl(fetchFn, target, state, {
      add: [],
      remove: extra,
    });
    if (acl !== null) return acl;
  }
  const after = readersAfter(state, extra);

  // Step 3: the grant directories of the agents the grant and the
  // address book name for the contact; any other agent's directory names
  // another person as its reader and is not this removal's to write.
  // An agent that reads on through a group block keeps the topic.
  const directories = [
    ...new Set([...target.contact.agents, ...(own?.agents ?? [])]),
  ].filter(
    (a) =>
      a !== person &&
      isWebId(a) &&
      !after.groupBlocks.some((b) => b.agents.includes(a)),
  );
  for (const agent of directories) {
    const directory = await changeDirectory(
      fetchFn,
      target,
      agent,
      person,
      false,
    );
    if (directory !== null) return directory;
  }

  if (recordStop !== null) return recordStop;
  // Whether the contact reads on, through what the owner tool does not
  // write (memory/.acl, a class): reported, never hidden by "removed".
  const stillReads =
    after.foreign ||
    [person, ...target.contact.agents].some(
      (a) => after.plain.includes(a) || after.forced.includes(a),
    );

  if (lost) {
    // Step 4 without a record to count: nobody left, the topic leaves
    // the list; else its readers are not known.
    const entered = await updateList(fetchFn, target.kp, "list", (entries) => {
      const current = entries.find((e) => e.topic === target.topic);
      if (current === undefined) return entries;
      if (
        isNobody(after) &&
        after.groupBlocks.length === 0 &&
        current.groups.length === 0
      )
        return entries.filter((e) => e.topic !== target.topic);
      return withEntry(entries, {
        topic: target.topic,
        groups: [],
        individual: null,
      });
    });
    if (!Array.isArray(entered)) return entered;
    return { status: "removed", hadGrant: null, agentNotChecked, stillReads };
  }

  if (own === undefined)
    return { status: "removed", hadGrant: false, agentNotChecked, stillReads };

  // Step 4: the entry from the record less this grant; with no grant
  // left and nobody else reading, the topic leaves the list.
  const rest = grants.filter((g) => g !== own);
  const ctx = await entryContext(fetchFn, target.kp);
  if ("status" in ctx) return ctx;
  const entered = await updateList(fetchFn, target.kp, "list", (entries) => {
    const current = entries.find((e) => e.topic === target.topic);
    if (current === undefined) return entries;
    const left = rest.filter((g) => g.topic === target.topic);
    const groupsLeft = ctx.groupGrants.some((g) => g.topic === target.topic);
    if (
      left.length === 0 &&
      !groupsLeft &&
      isNobody(after) &&
      after.groupBlocks.length === 0
    )
      return entries.filter((e) => e.topic !== target.topic);
    return withEntry(
      entries,
      entryFor(target.topic, rest, after, current, ctx),
    );
  });
  if (!Array.isArray(entered)) return entered;

  // The keep private answers the grant holds move before it leaves the
  // record with them (ADR-0077); a stop leaves the grant `removing`.
  const finished = await finishKeptPrivate(fetchFn, target.kp, target.topic, [
    own,
  ]);
  if (typeof finished !== "number") return finished;

  // Step 5: only now the grant leaves the record.
  const done = await updateRecord(fetchFn, target.kp, "record", (all) =>
    all.filter((g) => !sameGrant(g, target)),
  );
  if (!Array.isArray(done)) return done;
  return { status: "removed", hadGrant: true, agentNotChecked, stillReads };
}

// --------------------------------------------------------------- any run

/** A grant by its topic and contact. */
export interface GrantName {
  topic: string;
  person: string;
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
  reviewUnfinished: GrantName[];
  /**
   * Grants `adding` whose ACL does not grant the contact and every agent
   * it names, a missing ACL's among them (`addition-unfinished`): only
   * `kp share add` for that contact completes them.
   */
  additionUnfinished: GrantName[];
  /** Grants this run could not complete; it went on with the others. */
  stops: (GrantName & { stop: ShareStop })[];
  /** What the removals it completed could not check (`agent-not-checked`). */
  agentNotChecked: string[];
  /**
   * The record could not be read or is not valid: nothing was completed,
   * and the command's own removal still goes on (specification 1.2).
   */
  recordUnusable: boolean;
}

// A grant a hand edit made that no command could have written (the
// owner as its contact) is reported, and the run goes on with the next.
async function guarded<T>(run: () => Promise<T>): Promise<T | ShareStop> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof NotAContact)
      return stopped("record", { status: "grant-invalid" });
    throw error;
  }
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

// The topics of the owner's topic list, or null when it cannot be read.
// The topics of the topic list; neither name of a pending rename counts
// (specification 1.5, `kp topic rename`): the rename completes them.
async function listedTopics(
  fetchFn: typeof fetch,
  kp: string,
): Promise<string[] | null> {
  const url = `${kp}settings/topics.ttl`;
  const got = await read(fetchFn, url, { accept: turtleType });
  if (got.status !== "ok") return null;
  const parsed = parseTopicList(got.body, url);
  if (parsed.status !== "ok") return null;
  const renaming = renamingTopics(got.body, url);
  return parsed.topics.map((t) => t.identifier).filter((t) => !renaming.has(t));
}

async function renamingOf(
  fetchFn: typeof fetch,
  kp: string,
): Promise<Set<string>> {
  const url = `${kp}settings/topics.ttl`;
  const got = await read(fetchFn, url, { accept: turtleType });
  return got.status === "ok" ? renamingTopics(got.body, url) : new Set();
}

/** Both names of every rename the topic list records as pending. */
export function renamingTopics(turtle: string, url: string): Set<string> {
  const names = new Set<string>();
  try {
    for (const q of new Parser({ baseIRI: url }).parse(turtle))
      if (
        q.predicate.value ===
          "https://knowledge-pods.example/vocab#renamedTo" &&
        q.subject.value.startsWith(`${url}#`) &&
        q.object.value.startsWith(`${url}#`)
      ) {
        names.add(q.subject.value.slice(url.length + 1));
        names.add(q.object.value.slice(url.length + 1));
      }
  } catch {
    // The topic list was parsed already; nothing is pending.
  }
  return names;
}

/**
 * What every run completes before its own change, asking nothing
 * (specification 1.5, "Any run"): every grant `removing` first; then a
 * missing ACL, whose grants `granted` become `adding`; then every grant
 * `adding` whose ACL grants the contact and all the agents it names,
 * from step 4. For a topic's first reader that is only the review's
 * step 6, and the grant stays `adding` until `kp share add`. A grant
 * that cannot be completed is reported and the run goes on; `except`
 * names the grants the command itself changes.
 */
export async function completeStopped(
  fetchFn: typeof fetch,
  options: { kp: string; owner: string; except?: GrantName[] },
): Promise<StoppedDone | ShareStop> {
  const done: StoppedDone = {
    status: "done",
    completed: 0,
    reviewUnfinished: [],
    additionUnfinished: [],
    stops: [],
    agentNotChecked: [],
    recordUnusable: false,
  };
  const unusable = (): StoppedDone => ({ ...done, recordUnusable: true });
  const skipped = (g: Grant) =>
    options.except?.some((e) => e.topic === g.topic && e.person === g.person) ??
    false;
  const nameOf = (g: Grant): GrantName => ({
    topic: g.topic,
    person: g.person,
  });
  const targetOf = (g: Grant): ShareTarget => ({
    kp: options.kp,
    owner: options.owner,
    topic: g.topic,
    contact: { person: g.person, agents: g.agents },
  });

  const first = await readGrants(fetchFn, options.kp);
  if (!Array.isArray(first)) return unusable();
  for (const g of first.filter((g) => g.state === "removing" && !skipped(g))) {
    const removed = await guarded(() => shareRemove(fetchFn, targetOf(g)));
    if (removed.status === "removed") {
      done.completed += 1;
      done.agentNotChecked.push(...removed.agentNotChecked);
    } else done.stops.push({ ...nameOf(g), stop: removed });
  }

  // A missing ACL: absent while the record holds a grant `granted` for a
  // topic of the topic list. Its grants become `adding` before anything
  // else, read back (ADR-0042, ADR-0054). So does a grant `granted`
  // whose ACL does not grant its WebID (a hand edit): it reads nothing,
  // and only `kp share add` gives it back.
  const second = await readGrants(fetchFn, options.kp);
  if (!Array.isArray(second)) return unusable();
  const listed = await listedTopics(fetchFn, options.kp);
  const renaming = await renamingOf(fetchFn, options.kp);
  const notInEffect = new Set<string>();
  const granted = second.filter(
    (g) => g.state === "granted" && !skipped(g) && !renaming.has(g.topic),
  );
  for (const topic of [...new Set(granted.map((g) => g.topic))]) {
    const ofTopic = granted.filter((o) => o.topic === topic);
    const state = await aclState(fetchFn, targetOf(ofTopic[0]));
    if ("status" in state) {
      for (const o of ofTopic) done.stops.push({ ...nameOf(o), stop: state });
      continue;
    }
    // A topic list that cannot be read counts every topic: setting a
    // grant `adding` takes nothing from anyone who reads.
    for (const o of ofTopic)
      if (
        state.own === null
          ? listed === null || listed.includes(topic)
          : !state.readers.includes(o.person)
      )
        notInEffect.add(o.id);
  }
  if (notInEffect.size > 0) {
    const set = await updateRecord(fetchFn, options.kp, "record", (all) =>
      all.map((g) =>
        g.state === "granted" && notInEffect.has(g.id)
          ? { ...g, state: "adding" as const }
          : g,
      ),
    );
    if (!Array.isArray(set))
      for (const g of second.filter((o) => notInEffect.has(o.id)))
        done.stops.push({ ...nameOf(g), stop: set });
  }

  const grants = await readGrants(fetchFn, options.kp);
  if (!Array.isArray(grants)) return unusable();
  const third = await readSharingRecord(fetchFn, options.kp);
  const groupGrants = third.status === "ok" ? third.groupGrants : [];
  const shared = await readSharedTopicsList(fetchFn, options.kp);
  for (const g of grants.filter((g) => g.state === "adding" && !skipped(g))) {
    const state = await aclState(fetchFn, targetOf(g));
    if ("status" in state) {
      done.stops.push({ ...nameOf(g), stop: state });
      continue;
    }
    const named = [g.person, ...g.agents];
    const onList =
      shared.status === "ok" && shared.entries.some((e) => e.topic === g.topic);
    if (!named.every((r) => state.readers.includes(r))) {
      // An address of the contact that reads already (the WebID or any
      // agent), as a first reader: what arrived is moved away first and
      // source addresses removed (review step 6), as `shareAdd` does.
      if (
        named.some((r) => state.readers.includes(r)) &&
        isFirstReader(grants, targetOf(g), state, onList, groupGrants)
      ) {
        const swept = await sweep(fetchFn, options.kp, g.topic, options.owner);
        if (swept !== null) {
          done.stops.push({
            ...nameOf(g),
            stop: await withdrawn(fetchFn, targetOf(g), swept),
          });
          continue;
        }
      }
      // Not in effect: no grant directory names the topic for an agent
      // the ACL does not grant.
      let stop: ShareStop | null = null;
      for (const agent of g.agents.filter(
        (a) => isWebId(a) && !state.readers.includes(a),
      )) {
        stop = await changeDirectory(
          fetchFn,
          targetOf(g),
          agent,
          g.person,
          false,
        );
        if (stop !== null) break;
      }
      if (stop !== null) done.stops.push({ ...nameOf(g), stop });
      else done.additionUnfinished.push(nameOf(g));
      continue;
    }
    if (isFirstReader(grants, targetOf(g), state, onList, groupGrants)) {
      const swept = await sweep(fetchFn, options.kp, g.topic, options.owner);
      if (swept !== null)
        done.stops.push({
          ...nameOf(g),
          stop: await withdrawn(fetchFn, targetOf(g), swept),
        });
      else done.reviewUnfinished.push(nameOf(g));
      continue;
    }
    const added = await guarded(() => shareAdd(fetchFn, targetOf(g)));
    if (added.status === "shared") done.completed += 1;
    else
      done.stops.push({
        ...nameOf(g),
        stop:
          added.status === "stopped"
            ? added
            : stopped("record", { status: added.status }),
      });
  }
  return done;
}

// ------------------------------------------------------ topics, contacts

/**
 * The first topic the contact reads, or null (`kp contact remove`,
 * specification 1.5): a grant of theirs in the sharing record, in any
 * state, or their WebID or an agent of theirs named by memory/.acl or a
 * topic's own ACL, a hand edit included. An ACL that cannot be read
 * stops the check (fail closed).
 */
export async function contactReads(
  fetchFn: typeof fetch,
  options: { kp: string; person: string; agents: string[]; topics: string[] },
): Promise<string | null | ShareStop> {
  const { kp, person } = options;
  const record = await readSharingRecord(fetchFn, kp);
  if (record.status === "invalid")
    return stopped("record", { status: "record-invalid" });
  if (record.status !== "ok" && record.status !== "none")
    return stopped("record", record);
  const grant = (record.status === "ok" ? record.grants : []).find(
    (g) => g.person === person,
  );
  if (grant !== undefined) return grant.topic;
  const theirs = new Set([person, ...options.agents]);
  const names = (quads: Quad[]) =>
    quads.some(
      (q) =>
        q.predicate.value === aclTerm("agent") && theirs.has(q.object.value),
    );
  const memoryAcl = `${kp}memory/.acl`;
  const memory = await read(fetchFn, memoryAcl, { accept: turtleType });
  if (memory.status !== "ok") return stopped("acl", memory);
  const memoryQuads = parseAcl(memory.body, memoryAcl);
  if (memoryQuads === null) return stopped("acl", { status: "acl-invalid" });
  if (names(memoryQuads)) return "memory";
  for (const topic of options.topics) {
    const acl = await readTopicAcl(fetchFn, topicFolder(kp, topic));
    if (acl.status === "none" || acl.status === "not-found") continue;
    if (acl.status === "not-turtle")
      return stopped("acl", { status: "acl-invalid" });
    if (acl.status !== "ok") return stopped("acl", acl);
    const quads = parseAcl(acl.turtle, acl.url);
    if (quads === null) return stopped("acl", { status: "acl-invalid" });
    if (names(quads)) return topic;
  }
  return null;
}

/**
 * Takes every grant of the topic out of the sharing record as a removal
 * does, steps 1 to 5 (`kp topic remove`, specification 1.5): the
 * contact leaves the ACL, the grant directories and the entry, then the
 * record. Returns the people whose grant was removed.
 */
export async function removeTopicGrants(
  fetchFn: typeof fetch,
  options: { kp: string; owner: string; topic: string },
): Promise<string[] | ShareStop> {
  const record = await readSharingRecord(fetchFn, options.kp);
  if (record.status === "invalid")
    return stopped("record", { status: "record-invalid" });
  if (record.status === "none") return [];
  if (record.status !== "ok") return stopped("record", record);
  const removed: string[] = [];
  for (const grant of record.grants.filter((g) => g.topic === options.topic)) {
    const done = await shareRemove(fetchFn, {
      ...options,
      contact: { person: grant.person, agents: grant.agents },
    });
    if (done.status === "stopped") return done;
    removed.push(grant.person);
  }
  // A group's grant, steps 1 to 6 of "Taking a group away" (ADR-0078).
  const { shareRemoveGroup } = await import("./group-share.js");
  for (const grant of record.groupGrants.filter(
    (g) => g.topic === options.topic,
  )) {
    const done = await shareRemoveGroup(fetchFn, {
      ...options,
      group: grant.group,
    });
    if (done.status === "stopped") return done;
    removed.push(grant.group);
  }
  return removed;
}

/**
 * Takes the topic's entry off the list of shared topics, if it has one
 * (`kp topic remove`: last, after its container and ACL are gone).
 */
export async function dropSharedEntry(
  fetchFn: typeof fetch,
  kp: string,
  topic: string,
): Promise<ShareStop | null> {
  const listed = await readSharedTopicsList(fetchFn, kp);
  if (listed.status === "none") return null;
  const done = await updateList(fetchFn, kp, "list", (entries) =>
    entries.filter((e) => e.topic !== topic),
  );
  return Array.isArray(done) ? null : done;
}

/**
 * Step 1 of a rename (ADR-0041; specification 1.5): when the topic has
 * readers or a review not finished, the new name enters the list of
 * shared topics with the old one's entry; a topic with neither stays
 * off the list. Nothing is written once the new name has an entry.
 */
export async function enterRenamedEntry(
  fetchFn: typeof fetch,
  options: { kp: string; owner: string; from: string; to: string },
): Promise<ShareStop | null> {
  const { kp, from, to } = options;
  const listed = await readSharedTopicsList(fetchFn, kp);
  if (listed.status === "invalid" || listed.status === "none")
    return stopped("list", { status: `list-${listed.status}` });
  if (listed.status !== "ok") return stopped("list", listed);
  if (listed.entries.some((e) => e.topic === to)) return null;
  const old = listed.entries.find((e) => e.topic === from);
  if (old === undefined) {
    const reads = await topicHasReader(fetchFn, {
      kp,
      owner: options.owner,
      topic: from,
    });
    // The old container is gone: the rename is past its step 6.
    if (typeof reads !== "boolean" && reads.reason.startsWith("not-found"))
      return null;
    if (typeof reads !== "boolean") return reads;
    if (!reads) return null;
  }
  const done = await updateList(fetchFn, kp, "list", (entries) => [
    ...entries,
    {
      topic: to,
      groups: old?.groups ?? [],
      individual: old === undefined ? null : old.individual,
    },
  ]);
  return Array.isArray(done) ? null : done;
}
