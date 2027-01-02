// Personal groups (task 5.6; ADR-0003, ADR-0006, ADR-0009, ADR-0042,
// ADR-0044, ADR-0054, ADR-0078; specification 1.5, "How an entry is kept,
// for groups"): sharing a topic with a group and taking it away, the
// members of a group, its name, and the group documents themselves.
// Signed in as the owner. As for a contact, every step is written on the
// version read and read back, and each finds what an earlier run did:
// the group grant enters the sharing record before the ACL grants the
// group and leaves it only after the ACL without the group's block was
// read back, and every entry is written from the record, so that it never
// names fewer readers than read (ADR-0044, invariant 1).
import { groupName, read, sameGroupName } from "@knowledge-pods/core";
import {
  readAddressBook,
  readContactProfile,
  type AddressBookEntry,
} from "./contacts.js";
import {
  deleteGroup,
  agentsTiedIn,
  listGroups,
  peopleOf,
  readGroup,
  tiedTo,
  withMember,
  withoutMembers,
  writeGroup,
  type GroupDocument,
  type GroupState,
} from "./groups.js";
import {
  aclState,
  changeDirectory,
  directoryPerson,
  enterInDirectory,
  entryContext,
  entryFor,
  finishKeptPrivate,
  firstReaderOf,
  grantsOthers,
  isNobody,
  isWebId,
  itemsOf,
  moveArrivals,
  peopleConfirmedFor,
  review,
  secondLook,
  topicFolder,
  updateBoth,
  updateList,
  withEntry,
  withoutSources,
  type AclState,
  type GroupBlock,
  type RecordGrants,
  type ReviewQuestions,
  type ReviewTarget,
} from "./share.js";
import {
  groupIri,
  newGrantId,
  readSharedTopicsList,
  readSharingRecord,
  type GroupGrant,
} from "./sharing.js";
import { stopped, type ShareStop } from "./stops.js";
import { setGroupBlock } from "./topic-acl.js";

/** Where a group command runs: the owner's app folder and WebID. */
export interface GroupWhere {
  kp: string;
  owner: string;
}

/** A topic and a group. */
export interface GroupTarget extends GroupWhere {
  topic: string;
  group: string;
}

/**
 * Whether a member's profile still names the default agent the address
 * book holds (specification 1.5, "A changed default agent"): a member
 * whose profile names another, or cannot be read, gets nothing new.
 */
export type ProfileCheck = (
  person: string,
  confirmed: string | null,
) => Promise<"ok" | "default-agent-changed" | "contact-profile-unreadable">;

/**
 * Whether step 3 of a replacement still grants `agent` in this ACL: one
 * of its own that grants the contact's WebID and not the agent. A topic
 * step 3 skips is never a replacement not finished (specification 1.5).
 */
export function stillToGrant(
  acl: { own: unknown; readers: string[] },
  person: string,
  agent: string,
): boolean {
  return (
    acl.own !== null &&
    acl.readers.includes(person) &&
    !acl.readers.includes(agent)
  );
}

/** Reads the profile with a fetch without sign-in (specification 1.3). */
export const profileCheckWith =
  (publicFetch: typeof fetch): ProfileCheck =>
  async (person, confirmed) => {
    let profile: Awaited<ReturnType<typeof readContactProfile>>;
    try {
      profile = await readContactProfile(publicFetch, person);
    } catch {
      return "contact-profile-unreadable";
    }
    if (profile.status === "contact-profile-unreadable") return profile.status;
    // An agent document that does not name the person, or cannot be
    // read, is reported as a profile that cannot be read (the comparison
    // of every run does the same).
    if (profile.status === "agent-not-theirs")
      return "contact-profile-unreadable";
    return profile.status === "ok" && profile.defaultAgent === confirmed
      ? "ok"
      : "default-agent-changed";
  };

/** The profile check with the global fetch, which signs nothing in. */
export const readProfileCheck: ProfileCheck = (person, confirmed) =>
  profileCheckWith(globalThis.fetch)(person, confirmed);

export type GroupShareResult =
  | {
      status: "shared";
      /** The group's grant was `granted` already: nothing was written. */
      already: boolean;
      firstReader: boolean;
      released: number;
      keptPrivate: number;
      movedAway: number;
      stayReleased?: string[];
      /**
       * For a topic that had readers before: how many released items the
       * group's members will read (ADR-0014).
       */
      releasedItems?: number;
    }
  | { status: "decision-needed"; items: string[]; stayReleased?: string[] }
  | ShareStop;

export type GroupRemoveResult =
  | {
      status: "removed";
      /** Whether the record held a grant; null when it could not be read. */
      hadGrant: boolean | null;
    }
  | ShareStop;

// ------------------------------------------------------------ helpers

/** The topic's ACL; the contact named is the owner, so none is checked. */
export const aclOf = (
  fetchFn: typeof fetch,
  where: GroupWhere & { topic: string },
) =>
  aclState(fetchFn, {
    ...where,
    contact: { person: where.owner, agents: [] },
  });

/** The topic's block of the group, found by its `rdfs:seeAlso`. */
export const blockOf = (
  acl: AclState,
  kp: string,
  group: string,
): GroupBlock | undefined =>
  acl.groupBlocks.find((b) => b.seeAlso === groupIri(kp, group));

// Sets the group's block (null takes it out) on the version just read.
async function putBlock(
  fetchFn: typeof fetch,
  where: GroupWhere & { topic: string },
  acl: AclState,
  seeAlso: string,
  fragment: string,
  agents: string[] | null,
): Promise<ShareStop | null> {
  if (acl.own === null && agents === null) return null;
  const written = await setGroupBlock(
    fetchFn,
    topicFolder(where.kp, where.topic),
    {
      owner: where.owner,
      ownerAgents: acl.ownerAgents,
      seeAlso,
      fragment,
      // The owner reads every topic anyway: a group document that names
      // them (a hand edit) gives them no place in a block.
      agents: agents === null ? null : agents.filter((a) => a !== where.owner),
    },
    { basedOn: acl.own === null ? "none" : { etag: acl.own.etag } },
  );
  return written.status === "written" || written.status === "deleted"
    ? null
    : stopped("acl", written);
}

const groupBlock = (
  fetchFn: typeof fetch,
  target: GroupTarget,
  acl: AclState,
  agents: string[] | null,
) =>
  putBlock(
    fetchFn,
    target,
    acl,
    groupIri(target.kp, target.group),
    `group-${target.group}`,
    agents,
  );

async function groupsOf(
  fetchFn: typeof fetch,
  kp: string,
): Promise<Map<string, GroupState> | ShareStop> {
  const listed = await listGroups(fetchFn, kp);
  if (listed.status !== "ok") return stopped("groups", listed);
  return new Map(listed.groups.map((g) => [g.id, g]));
}

/**
 * Refuses an agent that would be tied to `person` while it is the owner,
 * another contact, or another person's agent in a grant, a group or the
 * address book: a later removal of either would take it from both, as
 * kp share add refuses it (specification 1.5, "Adding a reader", step
 * 1). Null when the agent is free; a read that fails refuses.
 */
async function agentClaimed(
  fetchFn: typeof fetch,
  where: GroupWhere,
  person: string,
  agent: string,
): Promise<ShareStop | null> {
  const claimed = stopped("check", { status: "agent-of-another-grant" });
  if (agent === where.owner || person === where.owner)
    return stopped("check", { status: "contact-is-owner" });
  const record = await recordOf(fetchFn, where.kp, "check");
  if ("status" in record) return record;
  const groups = await groupsOf(fetchFn, where.kp);
  if ("status" in groups) return groups;
  const book = await readAddressBook(fetchFn, where.kp);
  if (book.status !== "ok" && book.status !== "none")
    return stopped("contacts", book);
  const others = (p: string) => p !== person;
  if (
    record.grants.some(
      (g) =>
        others(g.person) && (g.person === agent || g.agents.includes(agent)),
    ) ||
    (book.status === "ok" &&
      book.contacts.some(
        (c) =>
          others(c.person) && (c.person === agent || c.defaultAgent === agent),
      )) ||
    [...groups.values()].some(
      (g) =>
        g.status === "valid" &&
        g.group.members.includes(agent) &&
        g.group.actsFor[agent] !== person,
    )
  )
    return claimed;
  return null;
}

async function recordOf(
  fetchFn: typeof fetch,
  kp: string,
  at: string,
): Promise<RecordGrants | ShareStop> {
  const record = await readSharingRecord(fetchFn, kp);
  if (record.status === "none") return { grants: [], groupGrants: [] };
  if (record.status === "invalid")
    return stopped(at, { status: "record-invalid" });
  if (record.status !== "ok") return stopped(at, record);
  return { grants: record.grants, groupGrants: record.groupGrants };
}

/**
 * Writes the topic's entry from the record (specification 1.5, "The
 * entry"): `enter` puts a topic not on the list on it (the review's step
 * 1); `without` leaves a group's grant out, and with no grant left and
 * nobody reading the topic leaves the list, as a removal's last write
 * does. A topic not on the list is otherwise left off.
 */
export async function writeEntry(
  fetchFn: typeof fetch,
  where: GroupWhere & { topic: string },
  options: { enter?: boolean; without?: string } = {},
): Promise<ShareStop | null> {
  const record = await recordOf(fetchFn, where.kp, "list");
  if ("status" in record) return record;
  const ctx = await entryContext(fetchFn, where.kp);
  if ("status" in ctx) return ctx;
  const acl = await aclOf(fetchFn, where);
  if ("status" in acl) return acl;
  const groupGrants = ctx.groupGrants.filter(
    (g) => !(g.topic === where.topic && g.group === options.without),
  );
  const done = await updateList(fetchFn, where.kp, "list", (entries) => {
    const current = entries.find((e) => e.topic === where.topic);
    if (current === undefined && options.enter !== true) return entries;
    const left =
      record.grants.some((g) => g.topic === where.topic) ||
      groupGrants.some((g) => g.topic === where.topic);
    if (
      options.without !== undefined &&
      !left &&
      isNobody(acl) &&
      acl.groupBlocks.length === 0
    )
      return entries.filter((e) => e.topic !== where.topic);
    return withEntry(
      entries,
      entryFor(where.topic, record.grants, acl, current, {
        ...ctx,
        groupGrants,
      }),
    );
  });
  return Array.isArray(done) ? null : done;
}

// Enters the topic in the grant directories of the agents of a block:
// each agent the group document says acts for a person (a person's own
// WebID has none).
async function enterDirectories(
  fetchFn: typeof fetch,
  target: GroupWhere & { topic: string },
  agents: string[],
  actsFor: Record<string, string>,
): Promise<ShareStop | null> {
  let first: ShareStop | null = null;
  for (const agent of agents) {
    const person = actsFor[agent];
    if (person === undefined) continue;
    // A grant changed by hand can name the owner, who is never the
    // reader of a grant directory (specification 1.5, `grant-invalid`).
    if (person === target.owner || agent === target.owner) continue;
    // A directory that cannot be entered holds back no other agent's.
    const stop = await enterInDirectory(fetchFn, target, agent, person);
    first ??= stop;
  }
  return first;
}

// Takes the topic out of the grant directories of `agents`, whomever a
// group document ties them to: who reads the directory with the agent
// comes from `confirmedFor` (`directoryPerson`). `keep` names agents
// another block still grants: their directory keeps the topic. One that
// fails holds back no other agent's.
async function leaveDirectories(
  fetchFn: typeof fetch,
  target: GroupWhere & { topic: string },
  agents: string[],
  confirmedFor: ConfirmedPeople,
  keep: Set<string>,
): Promise<ShareStop | null> {
  let first: ShareStop | null = null;
  for (const agent of agents) {
    if (agent === target.owner || keep.has(agent) || !isWebId(agent)) continue;
    const stop = await changeDirectory(
      fetchFn,
      target,
      agent,
      directoryPerson(target.owner, confirmedFor(agent)),
      false,
    );
    first ??= stop;
  }
  return first;
}

// The agents of a block that a run enters in their grant directories
// without asking: those whose person the block names too, and whom no
// contact grant and no contact of the address book ties to someone else
// only. A group document edited by hand can tie an agent to a person the
// owner has not confirmed for it (ADR-0042); a run enters nothing there,
// and `stop` reports it. An address book that is missing or cannot be
// read confirms nobody: whom it names is not known.
async function enteredUnasked(
  fetchFn: typeof fetch,
  target: Pick<GroupTarget, "kp" | "owner">,
  block: string[],
  actsFor: Record<string, string>,
  grants: RecordGrants["grants"],
): Promise<{ agents: string[]; stop: ShareStop | null }> {
  const book = await readAddressBook(fetchFn, target.kp);
  const contacts = book.status === "ok" ? book.contacts : [];
  const bookRead = book.status === "ok";
  const confirmed = (agent: string) => {
    const person = actsFor[agent] ?? "";
    const known = peopleConfirmedFor(agent, grants, contacts);
    return (
      block.includes(person) &&
      (known.length === 0 ? bookRead : known.includes(person))
    );
  };
  const passedOver = block.some(
    (a) =>
      actsFor[a] !== undefined &&
      actsFor[a] !== target.owner &&
      a !== target.owner &&
      !confirmed(a),
  );
  return {
    agents: block.filter(confirmed),
    stop: !passedOver
      ? null
      : bookRead
        ? stopped("grant-directory", { status: "person-not-confirmed" })
        : stopped("contacts", {
            ...book,
            status:
              book.status === "none"
                ? "address-book-missing"
                : book.status === "invalid"
                  ? "address-book-invalid"
                  : "address-book-unreadable",
          }),
  };
}

// Agents that read the topic through another block than the group's.
const readingElsewhere = (acl: AclState, seeAlso: string) =>
  new Set([
    ...acl.plain,
    ...acl.groupBlocks
      .filter((b) => b.seeAlso !== seeAlso)
      .flatMap((b) => b.agents),
  ]);

type ConfirmedPeople = (agent: string) => string[];

// The people confirmed for an agent (`peopleConfirmedFor`), for a
// removal: a record or an address book that cannot be read names nobody
// and stops no removal.
async function confirmedPeople(
  fetchFn: typeof fetch,
  kp: string,
): Promise<ConfirmedPeople> {
  const record = await readSharingRecord(fetchFn, kp);
  const book = await readAddressBook(fetchFn, kp);
  return (agent) =>
    peopleConfirmedFor(
      agent,
      record.status === "ok" ? record.grants : [],
      book.status === "ok" ? book.contacts : [],
    );
}

// The people every grant of the topic names, for the question.
function readersFor(
  record: RecordGrants,
  groups: Map<string, GroupState>,
  topic: string,
): string[] {
  return [
    ...new Set([
      ...record.grants
        .filter((g) => g.topic === topic && g.state !== "removing")
        .map((g) => g.person),
      ...record.groupGrants
        .filter((g) => g.topic === topic && g.state !== "removing")
        .flatMap((g) => {
          const found = groups.get(g.group);
          return found?.status === "valid" ? peopleOf(found.group) : [];
        }),
    ]),
  ].sort();
}

// Whether the group names `person` as a person: a hand edit can tie their
// own WebID to another member, and then no agent can act for them there.
const isPersonIn = (group: GroupDocument, person: string) =>
  group.members.includes(person) && !(person in group.actsFor);

const isGroupGrant = (topic: string, group: string) => (g: GroupGrant) =>
  g.topic === topic && g.group === group;

// The members whose profile names another default agent, or cannot be
// read (specification 1.5, "A changed default agent"). The agents come
// from the group document, the ones the block grants, so that nothing
// the block grants goes unchecked when the address book cannot be read.
async function membersChecked(
  group: GroupDocument,
  check: ProfileCheck,
  owner: { webId: string; agents: string[] },
): Promise<string | null> {
  for (const person of peopleOf(group)) {
    const found = await memberChecked(group, person, check, owner);
    if (found !== null) return found;
  }
  return null;
}

// The agents that are the owner's agents in every one of the topics.
const ownerAgentsIn = (topics: { acl: AclState }[]): string[] =>
  (topics[0]?.acl.ownerAgents ?? []).filter((a) =>
    topics.every(({ acl }) => acl.ownerAgents.includes(a)),
  );

async function memberChecked(
  group: GroupDocument,
  person: string,
  check: ProfileCheck,
  owner: { webId: string; agents: string[] },
): Promise<string | null> {
  const agents = Object.keys(group.actsFor).filter(
    (a) => group.actsFor[a] === person && !owner.agents.includes(a),
  );
  // The owner and the owner's agents are in no block (putBlock,
  // readersOf): of a group document that names the owner (a hand edit),
  // only another agent tied to them is checked.
  if (person === owner.webId && agents.length === 0) return null;
  for (const agent of agents.length === 0 ? [null] : agents) {
    const found = await check(person, agent);
    if (found !== "ok") return found;
  }
  return null;
}

// How many released items a topic holds (ADR-0014: a new reader reads
// them all).
async function releasedIn(
  fetchFn: typeof fetch,
  kp: string,
  topic: string,
): Promise<number> {
  const found = await itemsOf(fetchFn, kp, topic);
  return "status" in found
    ? 0
    : found.items.filter((s) => s.item.releasedAt !== undefined).length;
}

// ---------------------------------------------------- sharing with a group

interface AddCounts {
  released: number;
  keptPrivate: number;
  movedAway: number;
  stayReleased?: string[];
}

// A step 5 that cannot move what arrived would leave it readable: the
// block is taken out again, read back, and the grant stays `adding`.
async function withdrawBlock(
  fetchFn: typeof fetch,
  target: GroupTarget,
  stop: ShareStop,
): Promise<ShareStop> {
  const acl = await aclOf(fetchFn, target);
  if ("status" in acl) return stopped(stop.at, { status: "withdraw-failed" });
  if (blockOf(acl, target.kp, target.group) === undefined) return stop;
  const out = await groupBlock(fetchFn, target, acl, null);
  return out === null ? stop : stopped(stop.at, { status: "withdraw-failed" });
}

/**
 * Shares a topic with a group (`kp share add --group`; specification 1.5,
 * "Sharing a topic with a group", steps 1 to 8). For the topic's first
 * reader the review before the first reader runs between the entry and
 * the block, as for a contact.
 */
export async function shareAddGroup(
  fetchFn: typeof fetch,
  target: GroupTarget & ReviewQuestions & { checkProfile?: ProfileCheck },
): Promise<GroupShareResult> {
  const { kp, topic, group } = target;
  const counts: AddCounts = { released: 0, keptPrivate: 0, movedAway: 0 };
  const shared = (firstReader: boolean, already: boolean) => ({
    status: "shared" as const,
    already,
    firstReader,
    ...counts,
  });
  const recordBefore = await recordOf(fetchFn, kp, "record");
  if ("status" in recordBefore) return recordBefore;
  const groups = await groupsOf(fetchFn, kp);
  if ("status" in groups) return groups;
  const before = await aclOf(fetchFn, target);
  if ("status" in before) return before;
  const state = groups.get(group);
  const grantBefore = recordBefore.groupGrants.find(isGroupGrant(topic, group));
  const blockBefore = blockOf(before, kp, group);
  // Refused, writing nothing.
  if (
    state === undefined &&
    grantBefore === undefined &&
    blockBefore === undefined
  )
    return stopped("check", { status: "group-unknown" });
  if (state?.status !== "valid")
    return stopped("check", { status: "group-invalid" });
  if (grantBefore?.state === "removing")
    return stopped("check", { status: "removal-not-finished" });
  if (grantBefore?.state === "granted") return shared(false, true);
  const profiles = await membersChecked(
    state.group,
    target.checkProfile ?? readProfileCheck,
    { webId: target.owner, agents: before.ownerAgents },
  );
  if (profiles !== null) return stopped("check", { status: profiles });
  // No record while a topic has readers or a group block: nothing is
  // granted (specification 1.5, Errors, record-missing; ADR-0078).
  const { recordMissing } = await import("./share.js");
  const missing = await recordMissing(
    fetchFn,
    { ...target, contact: { person: target.owner, agents: [] } },
    before,
  );
  if (missing !== null) return missing;
  // Only the block of this grant's earlier run counts as written; one
  // without a grant is rewritten after the review.
  const ownBlock = grantBefore?.state === "adding" ? blockBefore : undefined;
  const listedBefore = await readSharedTopicsList(fetchFn, kp);
  const onList =
    listedBefore.status === "ok" &&
    listedBefore.entries.some((e) => e.topic === topic);

  // Step 1: the grant enters the record as `adding`; where the topic has
  // a review not finished, with the mark of the second look (ADR-0077).
  let stoppedBefore = false;
  const entered = await updateBoth(fetchFn, kp, "record", (r) => {
    const own = r.groupGrants.find(isGroupGrant(topic, group));
    stoppedBefore = own?.state === "adding";
    if (own !== undefined) return r;
    const owes =
      isNobody(before) &&
      (r.grants.some(
        (g) =>
          g.topic === topic &&
          g.state === "adding" &&
          !before.readers.includes(g.person),
      ) ||
        r.groupGrants.some(
          (g) =>
            g.topic === topic &&
            g.state === "adding" &&
            blockOf(before, kp, g.group) === undefined,
        ));
    return {
      grants: r.grants,
      groupGrants: [
        ...r.groupGrants,
        {
          id: newGrantId(),
          topic,
          group,
          state: "adding" as const,
          ...(owes ? { secondLookOwed: true as const } : {}),
        },
      ],
    };
  });
  if ("status" in entered) return entered;
  const own = entered.groupGrants.find(isGroupGrant(topic, group));
  if (own === undefined || own.state === "removing")
    return stopped("record", { status: "removal-not-finished" });
  if (own.state === "granted") return shared(false, true);
  // A group grant already `adding` when the run began, whose block the
  // ACL does not hold, is a first reader whatever the list says.
  const firstReader =
    firstReaderOf(kp, topic, entered, before, onList, { group }) ||
    (stoppedBefore && ownBlock === undefined);
  const reviewTarget: ReviewTarget = {
    kp,
    owner: target.owner,
    topic,
    ref: { group },
    ...(target.decide === undefined ? {} : { decide: target.decide }),
    ...(target.recheck === undefined ? {} : { recheck: target.recheck }),
  };

  // Step 2: the entry, naming the group; for a first reader the topic
  // with it (the review's step 1).
  const named = await writeEntry(fetchFn, target, { enter: true });
  if (named !== null) return named;

  if (ownBlock === undefined) {
    // Keep private answers a second look of the topic recorded move
    // first, whoever this run is for (ADR-0077).
    const finished = await finishKeptPrivate(fetchFn, kp, topic, [
      ...entered.grants,
      ...entered.groupGrants,
    ]);
    if (typeof finished !== "number") return finished;
    counts.keptPrivate += finished;
    const readers = readersFor(entered, groups, topic);
    if (own.secondLookOwed === true) {
      const looked = await secondLook(
        fetchFn,
        reviewTarget,
        readers,
        false,
        counts,
      );
      if (looked !== null) return looked;
      const cleared = await updateBoth(fetchFn, kp, "record", (r) => ({
        grants: r.grants,
        groupGrants: r.groupGrants.map((g) => {
          if (!isGroupGrant(topic, group)(g)) return g;
          const copy = { ...g };
          delete copy.secondLookOwed;
          delete copy.keepPrivate;
          return copy;
        }),
      }));
      if ("status" in cleared) return cleared;
    }
    if (firstReader) {
      // Step 3: the review's steps 2 to 4, and the checks of its step 5.
      const reviewed = await review(fetchFn, reviewTarget, readers, counts);
      // The review answers a decision or a stop, never "shared".
      if (reviewed !== null && reviewed.status !== "shared") return reviewed;
    } else {
      // Step 4's checks: the topic still on the list, the grant still
      // `adding`.
      const listed = await readSharedTopicsList(fetchFn, kp);
      const record = await recordOf(fetchFn, kp, "review");
      if ("status" in record) return record;
      const now = record.groupGrants.find(isGroupGrant(topic, group));
      if (now?.state === "granted") return shared(firstReader, false);
      if (
        listed.status !== "ok" ||
        !listed.entries.some((e) => e.topic === topic) ||
        now?.state !== "adding"
      )
        return stopped("review", { status: "review-changed" });
    }
    // Step 4: the block, one acl:agent per WebID of the group document
    // as it is now.
    const current = await readGroup(fetchFn, kp, group);
    if (current.status !== "ok")
      return stopped("check", { status: "group-invalid" });
    const acl = await aclOf(fetchFn, target);
    if ("status" in acl) return acl;
    const put = await groupBlock(fetchFn, target, acl, current.group.members);
    if (put !== null) return put;
  } else {
    // A block an earlier run wrote is rewritten from the group document
    // as it is now (specification 1.5), so no stray agent gets a grant
    // directory in step 6.
    const current = await readGroup(fetchFn, kp, group);
    if (current.status !== "ok")
      return stopped("check", { status: "group-invalid" });
    const members = [...current.group.members].sort();
    if (
      JSON.stringify([...ownBlock.agents].sort()) !== JSON.stringify(members)
    ) {
      const acl = await aclOf(fetchFn, target);
      if ("status" in acl) return acl;
      const put = await groupBlock(fetchFn, target, acl, members);
      if (put !== null) return put;
    }
  }

  // Step 5: for a first reader, the review's step 6.
  if (firstReader) {
    const moved = await moveArrivals(fetchFn, kp, topic, target.owner);
    if (typeof moved !== "number") return withdrawBlock(fetchFn, target, moved);
    counts.movedAway += moved;
    const sources = await withoutSources(fetchFn, kp, topic);
    if (sources !== null) return withdrawBlock(fetchFn, target, sources);
  }

  // Step 6: the grant directories of every WebID the block names.
  const after = await aclOf(fetchFn, target);
  if ("status" in after) return after;
  const block = blockOf(after, kp, group)?.agents ?? [];
  const current = await readGroup(fetchFn, kp, group);
  const actsFor = current.status === "ok" ? current.group.actsFor : {};
  const written = await enterDirectories(fetchFn, target, block, actsFor);
  if (written !== null) return written;

  // Step 7: the entry again; a person with a contact grant who now reads
  // through the group leaves the count.
  const again = await writeEntry(fetchFn, target);
  if (again !== null) return again;

  // Step 8: `granted`, only from `adding`.
  let changed = false;
  let elsewhere = false;
  const done = await updateBoth(fetchFn, kp, "record", (r) => {
    const now = r.groupGrants.find(isGroupGrant(topic, group));
    elsewhere = now?.state === "granted";
    changed = now?.state !== "adding" && !elsewhere;
    if (changed || elsewhere) return r;
    return {
      grants: r.grants,
      groupGrants: r.groupGrants.map((g) =>
        isGroupGrant(topic, group)(g) ? { ...g, state: "granted" as const } : g,
      ),
    };
  });
  if ("status" in done) return done;
  if (changed) {
    // A removal set it `removing` or took it away meanwhile: this run's
    // block and grant directories are taken back.
    const keep = readingElsewhere(after, groupIri(kp, group));
    const back = await leaveDirectories(
      fetchFn,
      target,
      block,
      await confirmedPeople(fetchFn, kp),
      keep,
    );
    return withdrawBlock(
      fetchFn,
      target,
      back ?? stopped("record", { status: "review-changed" }),
    );
  }
  return {
    ...shared(firstReader, false),
    ...(firstReader
      ? {}
      : { releasedItems: await releasedIn(fetchFn, kp, topic) }),
  };
}

/**
 * Takes a topic away from a group (`kp share remove --group`;
 * specification 1.5, "Taking a group away", steps 1 to 6). Runs for an
 * invalid group too, its document missing included; without a grant,
 * steps 3 and 4 still run where the ACL has the group's block.
 */
export async function shareRemoveGroup(
  fetchFn: typeof fetch,
  target: GroupTarget,
): Promise<GroupRemoveResult> {
  const { kp, topic, group } = target;
  // Step 1.
  const before = await readSharingRecord(fetchFn, kp);
  const lost = before.status !== "ok" && before.status !== "none";
  let own: GroupGrant | undefined;
  if (!lost) {
    const recorded = await updateBoth(fetchFn, kp, "record", (r) => ({
      grants: r.grants,
      groupGrants: r.groupGrants.map((g) =>
        isGroupGrant(topic, group)(g)
          ? { ...g, state: "removing" as const }
          : g,
      ),
    }));
    // A record that cannot be written stops before the block goes: the
    // grant stays as it was, and so does the entry that counts it.
    if ("status" in recorded) return recorded;
    own = recorded.groupGrants.find(isGroupGrant(topic, group));
  }

  // Step 2: the entry; a person with a contact grant who read only
  // through this group is counted again. Without a record to count, the
  // entry's readers are not known before the block goes, so it never
  // shows too few (ADR-0044).
  if (own !== undefined) {
    const counted = await writeEntry(fetchFn, target);
    if (counted !== null) return counted;
  } else if (lost) {
    const unknown = await updateList(fetchFn, kp, "list", (entries) =>
      entries.some((e) => e.topic === topic)
        ? withEntry(entries, { topic, groups: [], individual: null })
        : entries,
    );
    if (!Array.isArray(unknown)) return unknown;
  }

  // Step 3: the ACL without the group's block.
  const acl = await aclOf(fetchFn, target);
  if ("status" in acl) return acl;
  const block = blockOf(acl, kp, group);
  if (block !== undefined) {
    const out = await groupBlock(fetchFn, target, acl, null);
    if (out !== null) return out;
  }

  // Step 4: the grant directories of the block's agents, unless another
  // block still grants them. Run again after the block is gone, it takes
  // the agents of the group document.
  {
    const current = await readGroup(fetchFn, kp, group);
    const doc = current.status === "ok" ? current.group : null;
    const keep = readingElsewhere(acl, groupIri(kp, group));
    const dirs = await leaveDirectories(
      fetchFn,
      target,
      block?.agents ?? doc?.members ?? [],
      await confirmedPeople(fetchFn, kp),
      keep,
    );
    if (dirs !== null) return dirs;
  }

  if (lost) {
    // No record to count: the entry's readers are not known, or the
    // topic leaves the list with nobody left.
    const after = await aclOf(fetchFn, target);
    if ("status" in after) return after;
    const done = await updateList(fetchFn, kp, "list", (entries) => {
      if (!entries.some((e) => e.topic === topic)) return entries;
      if (isNobody(after) && after.groupBlocks.length === 0)
        return entries.filter((e) => e.topic !== topic);
      return withEntry(entries, { topic, groups: [], individual: null });
    });
    return Array.isArray(done) ? { status: "removed", hadGrant: null } : done;
  }
  if (own === undefined) return { status: "removed", hadGrant: false };

  // Step 5: the entry without this grant, or the topic off the list.
  const last = await writeEntry(fetchFn, target, { without: group });
  if (last !== null) return last;

  // Step 6: the grant leaves the record, once its keep private answers
  // have moved (ADR-0077).
  const finished = await finishKeptPrivate(fetchFn, kp, topic, [own]);
  if (typeof finished !== "number") return finished;
  const gone = await updateBoth(fetchFn, kp, "record", (r) => ({
    grants: r.grants,
    groupGrants: r.groupGrants.filter((g) => !isGroupGrant(topic, group)(g)),
  }));
  if ("status" in gone) return gone;
  return { status: "removed", hadGrant: true };
}

// ------------------------------------------------------------- members

export interface MemberResult {
  status: "added" | "removed";
  /** The topics of the group the change reached. */
  topics: string[];
  /** The topics where it is not in effect yet (exit 3). */
  notInEffect: string[];
  /** Why each topic not in effect stopped. */
  stops: { topic: string; stop: ShareStop }[];
}

// The group's grants whose block a member change writes: `granted`, or
// `adding` with the block in the ACL (specification 1.5).
async function blockTopics(
  fetchFn: typeof fetch,
  where: GroupWhere,
  group: string,
  record: RecordGrants,
): Promise<{ topic: string; grant: GroupGrant; acl: AclState }[] | ShareStop> {
  const found: { topic: string; grant: GroupGrant; acl: AclState }[] = [];
  for (const grant of record.groupGrants.filter((g) => g.group === group)) {
    if (grant.state === "removing") continue;
    const acl = await aclOf(fetchFn, { ...where, topic: grant.topic });
    if ("status" in acl) return acl;
    if (
      grant.state === "granted" ||
      blockOf(acl, where.kp, group) !== undefined
    )
      found.push({ topic: grant.topic, grant, acl });
  }
  return found;
}

// The old and the new name of every rename the topic list records as
// pending (ADR-0041).
async function renamingTopics(
  fetchFn: typeof fetch,
  kp: string,
): Promise<Set<string> | ShareStop> {
  const { readTopicList } = await import("./topics.js");
  const listed = await readTopicList(fetchFn, kp);
  if ("status" in listed) return listed;
  return new Set([...listed.renamedTo.keys(), ...listed.renamedTo.values()]);
}

/**
 * Steps 2 to 4 of "Adding a member" (specification 1.5): every block of
 * the group gets the person's WebIDs, read back, with the review before
 * the first reader where the person is a topic's first reader; then the
 * grant directories and the entries. Also the yes to a member addition
 * not in effect. A topic that stops is reported, and the others go on; so
 * is each name of a pending rename (`rename-pending`): completing it
 * copies items to the new name that a review there would not have shown.
 */
export async function completeMemberAddition(
  fetchFn: typeof fetch,
  target: GroupWhere & ReviewQuestions & { group: string; person: string },
): Promise<MemberResult | ShareStop> {
  const { kp, group } = target;
  const result: MemberResult = {
    status: "added",
    topics: [],
    notInEffect: [],
    stops: [],
  };
  const record = await recordOf(fetchFn, kp, "record");
  if ("status" in record) return record;
  const groups = await groupsOf(fetchFn, kp);
  if ("status" in groups) return groups;
  const topics = await blockTopics(fetchFn, target, group, record);
  if ("status" in topics) return topics;
  const renaming = await renamingTopics(fetchFn, kp);
  if ("status" in renaming) return renaming;
  const listed = await readSharedTopicsList(fetchFn, kp);
  for (const { topic, grant, acl } of topics) {
    const where = { kp, owner: target.owner, topic };
    const stop = await addToTopic(
      fetchFn,
      { ...target, topic },
      record,
      groups,
      grant,
      acl,
      listed.status === "ok" && listed.entries.some((e) => e.topic === topic),
      renaming.has(topic),
    );
    if (stop !== null) {
      result.notInEffect.push(topic);
      result.stops.push({ topic, stop });
      continue;
    }
    // Step 4: the entry; where the person has a contact grant, they
    // leave the count.
    const entry = await writeEntry(fetchFn, where);
    if (entry !== null) {
      result.notInEffect.push(topic);
      result.stops.push({ topic, stop: entry });
      continue;
    }
    result.topics.push(topic);
  }
  return result;
}

// Steps 2 and 3 of a member's addition for one topic.
async function addToTopic(
  fetchFn: typeof fetch,
  target: GroupWhere &
    ReviewQuestions & { group: string; person: string; topic: string },
  record: RecordGrants,
  groups: Map<string, GroupState>,
  grant: GroupGrant,
  acl: AclState,
  onList: boolean,
  renaming: boolean,
): Promise<ShareStop | null> {
  const { kp, group, person, topic } = target;
  const state = groups.get(group);
  if (state?.status !== "valid")
    return stopped("check", { status: "group-invalid" });
  const tied = tiedTo(state.group, person);
  const block = blockOf(acl, kp, group);
  if (tied.length === 0) return stopped("check", { status: "review-changed" });
  if (block !== undefined && tied.every((a) => block.agents.includes(a)))
    return null;
  if (renaming) return stopped("check", { status: "rename-pending" });
  // First reader unless the topic is on the list and another grant that
  // is `granted` reads through the ACL; the person's own group counts
  // where its block, for a grant `granted`, names a WebID besides theirs.
  const ownReads =
    grant.state === "granted" &&
    block !== undefined &&
    block.agents.some((a) => !tied.includes(a));
  const firstReader =
    firstReaderOf(kp, topic, record, acl, onList, { group }) && !ownReads;
  const still = (r: RecordGrants) => {
    const now = r.groupGrants.find(isGroupGrant(topic, group));
    return now?.state === "granted" || now?.state === "adding";
  };
  if (firstReader) {
    const reviewed = await review(
      fetchFn,
      {
        kp,
        owner: target.owner,
        topic,
        ref: { group },
        still,
        ...(target.decide === undefined ? {} : { decide: target.decide }),
        ...(target.recheck === undefined ? {} : { recheck: target.recheck }),
      },
      readersFor(record, groups, topic),
      { released: 0, keptPrivate: 0 },
    );
    if (reviewed !== null)
      return reviewed.status === "stopped"
        ? reviewed
        : {
            ...stopped("review", { status: "decision-needed" }),
            items: reviewed.status === "decision-needed" ? reviewed.items : [],
          };
  }
  // Just before the block gets the person: the topic still on the list
  // (for a first reader, checked by the review), the grant still reads,
  // and the group document still names the person.
  const record2 = await recordOf(fetchFn, kp, "review");
  if ("status" in record2) return record2;
  const doc = await readGroup(fetchFn, kp, group);
  if (
    !still(record2) ||
    doc.status !== "ok" ||
    !doc.group.members.includes(person)
  )
    return stopped("review", { status: "review-changed" });
  const fresh = await aclOf(fetchFn, target);
  if ("status" in fresh) return fresh;
  const now = blockOf(fresh, kp, group)?.agents ?? [];
  const put = await groupBlock(fetchFn, target, fresh, [...now, ...tied]);
  if (put !== null) return put;
  if (firstReader) {
    const moved = await moveArrivals(fetchFn, kp, topic, target.owner);
    const sources =
      typeof moved === "number"
        ? await withoutSources(fetchFn, kp, topic)
        : moved;
    if (sources !== null) {
      // The person's WebIDs leave the block again; the block stays.
      const again = await aclOf(fetchFn, target);
      if ("status" in again)
        return stopped("review", { status: "withdraw-failed" });
      const left = (blockOf(again, kp, group)?.agents ?? []).filter(
        (a) => !tied.includes(a),
      );
      const out = await groupBlock(fetchFn, target, again, left);
      return out === null
        ? sources
        : stopped("review", { status: "withdraw-failed" });
    }
  }
  // Step 3: the grant directories.
  return enterDirectories(fetchFn, target, tied, doc.group.actsFor);
}

/**
 * Adds a person to a group (`kp group member add`; specification 1.5,
 * "Adding a member"): (1) the group document, read back; then steps 2 to
 * 4 for every topic of the group. The command checks the contact before.
 */
export async function memberAdd(
  fetchFn: typeof fetch,
  target: GroupWhere &
    ReviewQuestions & { group: string; person: string; agent: string },
): Promise<MemberResult | ShareStop> {
  const groups = await groupsOf(fetchFn, target.kp);
  if ("status" in groups) return groups;
  const state = groups.get(target.group);
  if (state === undefined) return stopped("check", { status: "group-unknown" });
  if (state.status !== "valid" || state.etag === null)
    return stopped("check", { status: "group-invalid" });
  const claimed = await agentClaimed(
    fetchFn,
    target,
    target.person,
    target.agent,
  );
  if (claimed !== null) return claimed;
  const { recordMissing } = await import("./share.js");
  const missing = await recordMissing(
    fetchFn,
    {
      kp: target.kp,
      owner: target.owner,
      topic: "",
      contact: { person: target.owner, agents: [] },
    },
    null,
  );
  if (missing !== null) return missing;
  // Read again for step 2; a list that cannot be read stops before step 1.
  const renaming = await renamingTopics(fetchFn, target.kp);
  if ("status" in renaming) return renaming;
  const next = withMember(state.group, {
    person: target.person,
    agent: target.agent,
  });
  if (JSON.stringify(next) !== JSON.stringify(state.group)) {
    const written = await writeGroup(fetchFn, target.kp, next, {
      etag: state.etag,
    });
    if (written.status !== "written") return stopped("group", written);
  }
  return completeMemberAddition(fetchFn, target);
}

/**
 * Takes a person out of a group (`kp group member remove`; specification
 * 1.5, "Removing a member"): (1) the group document without the person,
 * every agent it ties to them and every agent confirmed for them; (2) the entries of the group's topics;
 * (3) every block without those WebIDs, tried again once; (4) the grant
 * directories. Also the completion of a removal under way.
 */
export async function memberRemove(
  fetchFn: typeof fetch,
  target: GroupWhere & { group: string; person: string },
): Promise<MemberResult | ShareStop> {
  const { kp, group, person } = target;
  const current = await readGroup(fetchFn, kp, group);
  if (current.status === "none")
    return stopped("check", { status: "group-unknown" });
  const book = await readAddressBook(fetchFn, kp);
  const contact =
    book.status === "ok"
      ? book.contacts.find((c) => c.person === person)
      : undefined;
  // The person's agents as the owner confirmed them, whomever a hand edit
  // of the group document ties them to.
  const recorded = await readSharingRecord(fetchFn, kp);
  const own = [
    ...(contact?.defaultAgent == null ? [] : [contact.defaultAgent]),
    ...(recorded.status === "ok" ? recorded.grants : [])
      .filter((g) => g.person === person)
      .flatMap((g) => g.agents),
  ];
  // An invalid group gets nothing new while removals go on (specification
  // 1.5, "Invalid groups"): its document is left as it is, and the person
  // with their agent leaves every block.
  if (current.status === "invalid") {
    if (book.status !== "ok" && book.status !== "none")
      return stopped("contacts", book);
    // Every agent the document ties to the person, read leniently. A
    // document that is no Turtle names none: what is known leaves, and
    // the removal is reported not in effect, since an older agent the
    // document named may still read.
    const tied = await agentsTiedIn(fetchFn, kp, group, person);
    const leaving = new Set([person, ...(tied ?? []), ...own]);
    const removed = await removeFromBlocks(fetchFn, target, leaving);
    if (tied !== null || removed.status !== "removed") return removed;
    // Every topic whose block still names someone, whom the document no
    // longer tells apart, a run again included.
    const { readTopicList } = await import("./topics.js");
    const listed = await readTopicList(fetchFn, kp);
    if ("status" in listed) return stopped("topics", listed);
    const unread = stopped("check", { status: "group-invalid" });
    // The same topics removeFromBlocks went through, and those it reached.
    // A record that cannot be read again stops the run rather than
    // check fewer topics.
    const record = await recordOf(fetchFn, kp, "record");
    if ("status" in record) return record;
    const covered = [
      ...new Set([
        ...record.groupGrants
          .filter((g) => g.group === group)
          .map((g) => g.topic),
        ...listed.topics.map((t) => t.identifier),
        ...listed.renamedTo.keys(),
        ...listed.renamedTo.values(),
        ...removed.topics,
      ]),
    ].sort();
    const still: string[] = [];
    for (const topic of covered) {
      const acl = await aclOf(fetchFn, { ...target, topic });
      const block = "status" in acl ? undefined : blockOf(acl, kp, group);
      if ("status" in acl || (block !== undefined && block.agents.length > 0))
        still.push(topic);
    }
    const fresh = still.filter((t) => !removed.notInEffect.includes(t));
    return {
      ...removed,
      notInEffect: [...removed.notInEffect, ...fresh].sort(),
      stops: [
        ...removed.stops,
        ...fresh.map((topic) => ({ topic, stop: unread })),
      ],
    };
  }
  if (current.status !== "ok") return stopped("check", current);
  const { group: doc } = current;
  const leaving = new Set([person, ...tiedTo(doc, person), ...own]);
  // Step 1. An agent left in the document would come back with the member
  // it is tied to; it stays only for one it is confirmed for as well,
  // whose addition the next run then asks about.
  const confirmedFor = await confirmedPeople(fetchFn, kp);
  const out = doc.members.filter(
    (m) =>
      leaving.has(m) &&
      (doc.actsFor[m] === undefined ||
        doc.actsFor[m] === person ||
        !confirmedFor(m).includes(doc.actsFor[m])),
  );
  if (out.length > 0) {
    if (current.etag === null)
      return stopped("group", { status: "no-version" });
    const written = await writeGroup(fetchFn, kp, withoutMembers(doc, out), {
      etag: current.etag,
    });
    if (written.status !== "written") return stopped("group", written);
  }
  return removeFromBlocks(fetchFn, target, leaving);
}

// Steps 2 to 4 of a member's removal, for every topic with a grant or a
// block of the group.
async function removeFromBlocks(
  fetchFn: typeof fetch,
  target: GroupWhere & { group: string },
  leaving: Set<string>,
): Promise<MemberResult | ShareStop> {
  const { kp, group } = target;
  const result: MemberResult = {
    status: "removed",
    topics: [],
    notInEffect: [],
    stops: [],
  };
  const record = await recordOf(fetchFn, kp, "record");
  if ("status" in record) return record;
  // The topics of the group's grants, and every topic whose ACL carries
  // the group's block without a grant (a record lost or edited by
  // hand), both names of a pending rename included.
  const { readTopicList } = await import("./topics.js");
  const listed = await readTopicList(fetchFn, kp);
  if ("status" in listed) return stopped("topics", listed);
  const topics = [
    ...new Set([
      ...record.groupGrants
        .filter((g) => g.group === group)
        .map((g) => g.topic),
      ...listed.topics.map((t) => t.identifier),
      ...listed.renamedTo.keys(),
      ...listed.renamedTo.values(),
    ]),
  ].sort();
  const confirmedFor = await confirmedPeople(fetchFn, kp);
  for (const topic of topics) {
    const where = { kp, owner: target.owner, topic };
    const acl = await aclOf(fetchFn, where);
    if ("status" in acl) {
      result.notInEffect.push(topic);
      result.stops.push({ topic, stop: acl });
      continue;
    }
    const block = blockOf(acl, kp, group);
    const out = block?.agents.filter((a) => leaving.has(a)) ?? [];
    if (out.length === 0) continue;
    result.topics.push(topic);
    // Step 2: the entry; where the person has a contact grant, they are
    // counted again.
    const entry = await writeEntry(fetchFn, where);
    // Step 3, tried again once.
    let stop = entry;
    for (let attempt = 0; stop === null && attempt < 2; attempt += 1) {
      const fresh = attempt === 0 ? acl : await aclOf(fetchFn, where);
      if ("status" in fresh) {
        stop = fresh;
        break;
      }
      const agents = (blockOf(fresh, kp, group)?.agents ?? []).filter(
        (a) => !leaving.has(a),
      );
      const put = await groupBlock(fetchFn, { ...where, group }, fresh, agents);
      if (put === null) break;
      stop = attempt === 0 ? null : put;
      if (attempt === 0) continue;
    }
    if (stop !== null) {
      result.notInEffect.push(topic);
      result.stops.push({ topic, stop });
      continue;
    }
    // Step 4.
    const dirs = await leaveDirectories(
      fetchFn,
      where,
      out,
      confirmedFor,
      readingElsewhere(acl, groupIri(kp, group)),
    );
    if (dirs !== null) {
      result.notInEffect.push(topic);
      result.stops.push({ topic, stop: dirs });
    }
  }
  return result;
}

// --------------------------------------------------- group documents

export type GroupNameRefusal =
  "group-name-empty" | "group-name-invalid" | "group-name-taken";

/** The stored form of a new name, or why it is refused. */
async function checkedName(
  fetchFn: typeof fetch,
  kp: string,
  typed: string,
  self: string | null,
): Promise<{ name: string } | { refused: GroupNameRefusal } | ShareStop> {
  const checked = groupName(typed);
  if (checked.status !== "ok") return { refused: checked.status };
  const listed = await listGroups(fetchFn, kp);
  if (listed.status !== "ok") return stopped("groups", listed);
  const taken = listed.groups.some((g) => {
    if (g.id === self) return false;
    const other = g.status === "valid" ? g.group.name : g.name;
    return other !== undefined && sameGroupName(other, checked.name);
  });
  return taken ? { refused: "group-name-taken" } : { name: checked.name };
}

/** `kp group add <id> --name <text>`: a new, empty group. */
export async function addGroup(
  fetchFn: typeof fetch,
  options: { kp: string; group: string; name: string },
): Promise<
  | { status: "added"; name: string }
  | { status: "group-exists" }
  | { status: GroupNameRefusal }
  | ShareStop
> {
  const name = await checkedName(fetchFn, options.kp, options.name, null);
  if ("status" in name) return name;
  if ("refused" in name) return { status: name.refused };
  const written = await writeGroup(
    fetchFn,
    options.kp,
    { id: options.group, name: name.name, members: [], actsFor: {} },
    "none",
  );
  if (written.status === "changed-elsewhere") return { status: "group-exists" };
  if (written.status !== "written") return stopped("group", written);
  return { status: "added", name: name.name };
}

/**
 * `kp group rename <id> <name>`: (1) the group document's name, read
 * back; (2) the entries of the topics the group has a grant of. Renaming
 * to the group's own name in another case or form is allowed.
 */
export async function renameGroup(
  fetchFn: typeof fetch,
  options: GroupWhere & { group: string; name: string },
): Promise<
  | { status: "renamed"; name: string; entriesNotWritten: string[] }
  | { status: "group-unknown" }
  | { status: GroupNameRefusal }
  | ShareStop
> {
  const { kp, group } = options;
  const name = await checkedName(fetchFn, kp, options.name, group);
  if ("status" in name) return name;
  if ("refused" in name) return { status: name.refused };
  const current = await readGroup(fetchFn, kp, group);
  if (current.status === "none") return { status: "group-unknown" };
  if (current.status !== "ok")
    return stopped("check", { status: "group-invalid" });
  if (current.etag === null) return stopped("group", { status: "no-version" });
  if (current.group.name !== name.name) {
    const written = await writeGroup(
      fetchFn,
      kp,
      { ...current.group, name: name.name },
      { etag: current.etag },
    );
    if (written.status !== "written") return stopped("group", written);
  }
  // Step 2.
  const record = await recordOf(fetchFn, kp, "record");
  if ("status" in record) return record;
  const entriesNotWritten: string[] = [];
  const topics = [
    ...new Set(
      record.groupGrants.filter((g) => g.group === group).map((g) => g.topic),
    ),
  ];
  for (const topic of topics) {
    const stop = await writeEntry(fetchFn, { kp, owner: options.owner, topic });
    if (stop !== null) entriesNotWritten.push(topic);
  }
  return { status: "renamed", name: name.name, entriesNotWritten };
}

/**
 * `kp group remove <id>`: refused while the record holds a grant of the
 * group or a topic's ACL has its block; otherwise the group document is
 * deleted.
 */
export async function removeGroup(
  fetchFn: typeof fetch,
  options: GroupWhere & { group: string; topics: string[] },
): Promise<
  | { status: "removed" }
  | { status: "group-unknown" }
  | { status: "group-has-topics"; topics: string[] }
  | ShareStop
> {
  const { kp, group } = options;
  const record = await recordOf(fetchFn, kp, "record");
  if ("status" in record) return record;
  const topics = new Set(
    record.groupGrants.filter((g) => g.group === group).map((g) => g.topic),
  );
  for (const topic of options.topics) {
    const acl = await aclOf(fetchFn, { kp, owner: options.owner, topic });
    if ("status" in acl) return acl;
    if (blockOf(acl, kp, group) !== undefined) topics.add(topic);
  }
  if (topics.size > 0)
    return { status: "group-has-topics", topics: [...topics].sort() };
  const current = await readGroup(fetchFn, kp, group);
  if (current.status === "none") return { status: "group-unknown" };
  if (current.status !== "ok" && current.status !== "invalid")
    return stopped("group", current);
  // An invalid document can be removed too; its version is read again.
  const got = await read(fetchFn, `${kp}owner/groups/${group}.ttl`);
  if (got.status === "not-found") return { status: "group-unknown" };
  if (got.status !== "ok" || got.etag === null)
    return stopped("group", {
      status: got.status === "ok" ? "no-version" : got.status,
    });
  const gone = await deleteGroup(fetchFn, kp, group, got.etag);
  return gone.status === "written"
    ? { status: "removed" }
    : stopped("group", gone);
}

// ------------------------------------------------------ share cancel

export type CancelResult =
  | { status: "cancelled"; removed: number }
  | { status: "no-review" }
  | { status: "review-has-reader" }
  | ShareStop;

/**
 * `kp share cancel <topic>` (specification 1.5): ends a review that was
 * not finished. The topic's grants `adding` leave the record, each once
 * its keep private answers have moved (ADR-0077); those `removing` are
 * completed; then the topic and its entry leave the list.
 */
export async function shareCancel(
  fetchFn: typeof fetch,
  where: GroupWhere & { topic: string },
): Promise<CancelResult> {
  const { kp, topic } = where;
  const record = await recordOf(fetchFn, kp, "record");
  if ("status" in record) return record;
  const acl = await aclOf(fetchFn, where);
  if ("status" in acl) return acl;
  // A group block without members grants no one (ADR-0078).
  if (!isNobody(acl)) return { status: "review-has-reader" };
  const listed = await readSharedTopicsList(fetchFn, kp);
  const onList =
    listed.status === "ok" && listed.entries.some((e) => e.topic === topic);
  const all = [
    ...record.grants.filter((g) => g.topic === topic),
    ...record.groupGrants.filter((g) => g.topic === topic),
  ];
  const review =
    (onList && !all.some((g) => g.state === "granted")) ||
    (all.length > 0 && all.every((g) => g.state === "adding"));
  if (!review) return { status: "no-review" };
  let removed = 0;
  for (const g of record.grants.filter(
    (g) => g.topic === topic && g.state === "removing",
  )) {
    const { shareRemove } = await import("./share.js");
    const done = await shareRemove(fetchFn, {
      ...where,
      contact: { person: g.person, agents: g.agents },
    });
    if (done.status === "stopped") return done;
    removed += 1;
  }
  for (const g of record.groupGrants.filter(
    (g) => g.topic === topic && g.state === "removing",
  )) {
    const done = await shareRemoveGroup(fetchFn, { ...where, group: g.group });
    if (done.status === "stopped") return done;
    removed += 1;
  }
  const adding = all.filter((g) => g.state === "adding");
  for (const g of adding) {
    const finished = await finishKeptPrivate(fetchFn, kp, topic, [g]);
    if (typeof finished !== "number") return finished;
    // The block a stopped addition already wrote (it grants no one,
    // above) leaves before its grant, so no run finds it without one.
    if ("group" in g) {
      const now = await aclOf(fetchFn, where);
      if ("status" in now) return now;
      if (blockOf(now, kp, g.group) !== undefined) {
        const out = await groupBlock(
          fetchFn,
          { ...where, group: g.group },
          now,
          null,
        );
        if (out !== null) return out;
      }
    }
    const gone = await updateBoth(fetchFn, kp, "record", (r) => ({
      grants: r.grants.filter((o) => o.id !== g.id),
      groupGrants: r.groupGrants.filter((o) => o.id !== g.id),
    }));
    if ("status" in gone) return gone;
    removed += 1;
  }
  const off = await updateList(fetchFn, kp, "list", (entries) =>
    entries.filter((e) => e.topic !== topic),
  );
  if (!Array.isArray(off)) return off;
  return { status: "cancelled", removed };
}

// ----------------------------------------------- a changed default agent

export interface AgentChange {
  /** The contact's WebID. */
  person: string;
  /** The agents that leave: the old default agent. */
  leaving: string[];
  /** The new default agent; null when the old one is removed. */
  agent: string | null;
  /**
   * Whether the new agent enters the contact's own grants (steps 2 and
   * 3): only the owner's confirmation does that (`kp contact add
   * --confirm-default-agent`); any run completes the rest.
   */
  contactGrants: boolean;
  /**
   * The default agent the address book named for the contact until this
   * change; after it, only their contact grants say it was theirs.
   */
  confirmed?: string | null;
}

/**
 * Steps 2 to 5 of "A changed default agent" (specification 1.5), for the
 * contact's grants and for every group document that names the contact:
 * the new agent enters the grants and group documents, then the ACLs
 * and blocks, read back; then the ACLs and blocks lose the old agent,
 * read back, before the grants and group documents do, so that at every
 * stop no block names an agent that neither its group document nor the
 * address book holds.
 */
export async function completeAgentChange(
  fetchFn: typeof fetch,
  where: GroupWhere,
  change: AgentChange,
): Promise<{ stops: { topic: string; stop: ShareStop }[] } | ShareStop> {
  const { kp } = where;
  const { person, agent } = change;
  const leaving = new Set(change.leaving.filter((a) => a !== agent));
  const stops: { topic: string; stop: ShareStop }[] = [];
  const { editTopicAcl } = await import("./topic-acl.js");

  // Step 2: the contact's grants, then the group documents.
  if (agent !== null && change.contactGrants) {
    const named = await updateBoth(fetchFn, kp, "record", (r) => ({
      grants: r.grants.map((g) =>
        g.person === person &&
        g.state !== "removing" &&
        !g.agents.includes(agent)
          ? { ...g, agents: [...g.agents, agent].sort() }
          : g,
      ),
      groupGrants: r.groupGrants,
    }));
    if ("status" in named) return named;
  }
  const groups = await groupsOf(fetchFn, kp);
  if ("status" in groups) return groups;
  const theirs = [...groups.values()].filter(
    (g): g is Extract<GroupState, { status: "valid" }> =>
      g.status === "valid" && isPersonIn(g.group, person),
  );
  if (agent !== null)
    for (const g of theirs) {
      if (g.group.members.includes(agent) || g.etag === null) continue;
      const written = await writeGroup(
        fetchFn,
        kp,
        withMember(g.group, { person, agent }),
        { etag: g.etag },
      );
      if (written.status !== "written") return stopped("group", written);
    }
  const record = await recordOf(fetchFn, kp, "record");
  if ("status" in record) return record;

  // Step 3: each ACL that grants the contact's WebID, and each block of
  // their groups, grants the new agent too.
  if (agent !== null) {
    if (change.contactGrants)
      for (const g of record.grants.filter(
        (g) => g.person === person && g.state !== "removing",
      )) {
        const where2 = { ...where, topic: g.topic };
        const acl = await aclOf(fetchFn, where2);
        if ("status" in acl) {
          stops.push({ topic: g.topic, stop: acl });
          continue;
        }
        if (acl.own === null || !acl.readers.includes(person)) continue;
        if (stillToGrant(acl, person, agent)) {
          const written = await editTopicAcl(
            fetchFn,
            topicFolder(kp, g.topic),
            { owner: where.owner, add: [agent], remove: [] },
            { basedOn: { etag: acl.own.etag } },
          );
          if (written.status !== "written") {
            stops.push({ topic: g.topic, stop: stopped("acl", written) });
            continue;
          }
        }
        const dir = await changeDirectory(fetchFn, where2, agent, person, true);
        if (dir !== null) stops.push({ topic: g.topic, stop: dir });
      }
    for (const g of theirs) {
      const topics = await blockTopics(fetchFn, where, g.id, record);
      if ("status" in topics) return topics;
      for (const { topic, acl } of topics) {
        const block = blockOf(acl, kp, g.id);
        if (block === undefined || !block.agents.includes(person)) continue;
        const where2 = { ...where, topic };
        if (!block.agents.includes(agent)) {
          const put = await groupBlock(
            fetchFn,
            { ...where2, group: g.id },
            acl,
            [...block.agents, agent],
          );
          if (put !== null) {
            stops.push({ topic, stop: put });
            continue;
          }
        }
        const dir = await changeDirectory(fetchFn, where2, agent, person, true);
        if (dir !== null) stops.push({ topic, stop: dir });
      }
    }
  }
  if (stops.length > 0) return { stops };

  // Step 4: the ACLs and the blocks lose the old agent.
  const confirmedFor = await confirmedPeople(fetchFn, kp);
  // The contact's own agent leaves every ACL (ADR-0054); one that only a
  // group document ties to them keeps what it reads for someone else.
  const isOwn = (a: string) =>
    change.confirmed === a || confirmedFor(a).includes(person);
  // Whether a group document keeps an agent that leaves. The contact's own
  // stays only with another member it is tied to and confirmed for, whose
  // addition is then asked about. One that is not theirs stays where the
  // document ties it to someone else, or names a member it is confirmed
  // for (who also has a place in `block`, where one is given).
  const staysIn = (group: GroupDocument, a: string, block?: string[]) => {
    const tied = group.actsFor[a];
    const others = confirmedFor(a).filter(
      (p) =>
        p !== person &&
        group.members.includes(p) &&
        (block === undefined || block.includes(p)),
    );
    return isOwn(a)
      ? tied !== undefined && others.includes(tied)
      : tied !== person || others.length > 0;
  };
  const withLeaving = new Set(
    [...groups.values()]
      .filter(
        (g) =>
          g.status === "valid" && g.group.members.some((m) => leaving.has(m)),
      )
      .map((g) => g.id),
  );
  const topics = [
    ...new Set([
      ...record.grants.filter((g) => g.person === person).map((g) => g.topic),
      ...record.groupGrants
        .filter(
          (g) =>
            theirs.some((t) => t.id === g.group) ||
            // A group that is not valid does not say whom it names; a
            // removal goes on in its blocks (ADR-0078).
            groups.get(g.group)?.status !== "valid" ||
            // A hand edit can leave the agent without the contact.
            withLeaving.has(g.group),
        )
        .map((g) => g.topic),
    ]),
  ];
  // What an agent that is not the contact's own reads for someone else: by
  // another contact's grant of the topic, or in the block of a group that
  // keeps it. A hand edit can also make another contact's own WebID an
  // agent: their grant keeps it as well.
  const grantedToOther = (topic: string, a: string) =>
    !isOwn(a) &&
    record.grants.some(
      (g) =>
        g.topic === topic &&
        g.state === "granted" &&
        g.person !== person &&
        (g.person === a || g.agents.includes(a)),
    );
  const blockOfOther = (block: GroupBlock, a: string) => {
    const g = groups.get(block.group ?? "");
    return (
      !isOwn(a) && g?.status === "valid" && staysIn(g.group, a, block.agents)
    );
  };
  for (const topic of topics) {
    const where2 = { ...where, topic };
    const acl = await aclOf(fetchFn, where2);
    if ("status" in acl) {
      stops.push({ topic, stop: acl });
      continue;
    }
    const out = [...leaving].filter(
      (a) =>
        acl.others.includes(a) &&
        (acl.forced.includes(a) || !grantedToOther(topic, a)),
    );
    // An ACL a stopped run already wrote without the old agent still
    // leaves its grant directory to rewrite (below).
    let state: AclState = acl;
    if (
      out.some((a) => acl.plain.includes(a) || acl.forced.includes(a)) &&
      acl.own !== null
    ) {
      const written = await editTopicAcl(
        fetchFn,
        topicFolder(kp, topic),
        { owner: where.owner, add: [], remove: out },
        { basedOn: { etag: acl.own.etag } },
      );
      if (written.status !== "written") {
        stops.push({ topic, stop: stopped("acl", written) });
        continue;
      }
      const again = await aclOf(fetchFn, where2);
      if ("status" in again) {
        stops.push({ topic, stop: again });
        continue;
      }
      state = again;
    }
    let failed = false;
    for (const block of state.groupBlocks) {
      const stays = block.agents.filter(
        (a) => !leaving.has(a) || blockOfOther(block, a),
      );
      if (stays.length === block.agents.length) continue;
      if (block.group === null) continue;
      const fresh = await aclOf(fetchFn, where2);
      if ("status" in fresh) {
        stops.push({ topic, stop: fresh });
        failed = true;
        break;
      }
      const put = await putBlock(
        fetchFn,
        where2,
        fresh,
        block.seeAlso,
        `group-${block.group}`,
        stays,
      );
      if (put !== null) {
        stops.push({ topic, stop: put });
        failed = true;
        break;
      }
    }
    if (failed) continue;
    const final = await aclOf(fetchFn, where2);
    if ("status" in final) {
      stops.push({ topic, stop: final });
      continue;
    }
    for (const a of leaving) {
      // It reads through a block of no group, which the next run takes
      // out, or through the ACL of memory/ (changes made by hand): the
      // grant keeps naming it, and every run says so while it reads.
      if (final.others.includes(a)) {
        // What it reads for another person stays, its directory with it.
        if (
          !final.forced.includes(a) &&
          (grantedToOther(topic, a) || !final.plain.includes(a)) &&
          final.groupBlocks.every(
            (b) => !b.agents.includes(a) || blockOfOther(b, a),
          )
        )
          continue;
        stops.push({
          topic,
          stop: stopped("acl", { status: "agent-still-reads" }),
        });
        continue;
      }
      const dir = await changeDirectory(
        fetchFn,
        where2,
        a,
        directoryPerson(where.owner, confirmedFor(a)),
        false,
      );
      if (dir !== null) stops.push({ topic, stop: dir });
    }
  }
  if (stops.length > 0) return { stops };

  // Step 5: the grants and the group documents lose the old agent.
  const cleared = await updateBoth(fetchFn, kp, "record", (r) => ({
    grants: r.grants.map((g) =>
      g.person === person && g.agents.some((a) => leaving.has(a))
        ? { ...g, agents: g.agents.filter((a) => !leaving.has(a)) }
        : g,
    ),
    groupGrants: r.groupGrants,
  }));
  if ("status" in cleared) return cleared;
  const now = await groupsOf(fetchFn, kp);
  if ("status" in now) return now;
  for (const g of now.values()) {
    if (g.status !== "valid" || g.etag === null) continue;
    // Whomever a hand edit ties it to: left there, it would come back with
    // that member.
    const old = g.group.members.filter(
      (m) => leaving.has(m) && !staysIn(g.group, m),
    );
    if (old.length === 0) continue;
    const written = await writeGroup(
      fetchFn,
      kp,
      withoutMembers(g.group, old),
      { etag: g.etag },
    );
    if (written.status !== "written") return stopped("group", written);
  }
  return { stops };
}

// The agents the contact's grants and the group documents name for them.
// An agent that contact grants or the address book name for other people
// only is none of theirs in a group one of those people is a member of,
// whatever its document, edited by hand, says: a run takes no access from
// it there (specification 1.2, "Grant directories").
const agentsNamedFor = (
  record: RecordGrants,
  groups: Map<string, GroupState>,
  contacts: AddressBookEntry[],
  person: string,
): Set<string> =>
  new Set([
    ...record.grants
      .filter((g) => g.person === person)
      .flatMap((g) => g.agents),
    ...[...groups.values()].flatMap((g) =>
      g.status === "valid"
        ? Object.entries(g.group.actsFor)
            .filter(([, p]) => p === person)
            .map(([a]) => a)
            .filter((a) => {
              const known = peopleConfirmedFor(a, record.grants, contacts);
              return (
                known.includes(person) ||
                !known.some((p) => g.group.members.includes(p))
              );
            })
        : [],
    ),
  ]);

/**
 * The contact's agents other than `agent` that a grant or a group
 * document still names: a stopped run leaves them there after the address
 * book names them no more. A stop (`record-missing`) where the record is
 * lost while someone reads, since nothing then says who does.
 */
export async function agentsLeft(
  fetchFn: typeof fetch,
  where: GroupWhere,
  person: string,
  agent: string | null,
): Promise<string[] | ShareStop> {
  if ((await readSharingRecord(fetchFn, where.kp)).status === "none") {
    const { readTopicList } = await import("./topics.js");
    const listed = await readTopicList(fetchFn, where.kp);
    if ("status" in listed) return listed;
    for (const { identifier } of listed.topics) {
      const acl = await aclOf(fetchFn, { ...where, topic: identifier });
      if ("status" in acl) return acl;
      if (acl.others.length > 0 || acl.groupBlocks.length > 0)
        return stopped("record", { status: "record-missing" });
    }
  }
  const record = await recordOf(fetchFn, where.kp, "record");
  if ("status" in record) return record;
  const groups = await groupsOf(fetchFn, where.kp);
  if ("status" in groups) return groups;
  const book = await readAddressBook(fetchFn, where.kp);
  if (book.status !== "ok" && book.status !== "none")
    return stopped("contacts", book);
  const contacts = book.status === "ok" ? book.contacts : [];
  return [...agentsNamedFor(record, groups, contacts, person)].filter(
    (a) => a !== agent,
  );
}

/**
 * `kp contact add --confirm-default-agent` or `--remove-old-agent` for a
 * contact whose profile names another default agent: step 1, the address
 * book, then `completeAgentChange`, also for an agent an earlier run left
 * in the grants. Nothing is written while the record cannot be used.
 * With `onlyRemove` the agent the address book names already stays, and
 * only the others leave: nothing confirms it again.
 */
export async function replaceDefaultAgent(
  fetchFn: typeof fetch,
  where: GroupWhere & {
    handle: string;
    agent: string | null;
    onlyRemove?: boolean;
  },
): Promise<{ stops: { topic: string; stop: ShareStop }[] } | ShareStop> {
  const book = await readAddressBook(fetchFn, where.kp);
  if (book.status !== "ok")
    return stopped("contacts", {
      status: book.status === "none" ? "contact-unknown" : book.status,
    });
  const contact = book.contacts.find((c) => c.handle === where.handle);
  if (contact === undefined)
    return stopped("contacts", { status: "contact-unknown" });
  if (where.agent !== null && where.onlyRemove !== true) {
    const claimed = await agentClaimed(
      fetchFn,
      where,
      contact.person,
      where.agent,
    );
    if (claimed !== null) return claimed;
  }
  const left = await agentsLeft(fetchFn, where, contact.person, where.agent);
  if ("status" in left) return left;
  const { setDefaultAgent } = await import("./contacts.js");
  const set = await setDefaultAgent(fetchFn, {
    kp: where.kp,
    handle: where.handle,
    agent: where.agent,
  });
  if (set.status === "not-found")
    return stopped("contacts", { status: "contact-unknown" });
  if (set.status === "stopped")
    return stopped("contacts", { status: set.reason });
  return completeAgentChange(fetchFn, where, {
    person: contact.person,
    leaving: [
      ...left,
      ...(contact.defaultAgent === null ? [] : [contact.defaultAgent]),
    ],
    agent: where.agent,
    contactGrants: where.onlyRemove !== true,
    confirmed: contact.defaultAgent,
  });
}

// ----------------------------------------------- the comparison of every run

/** What the comparison of every run did and found, for groups. */
export interface GroupRunDone {
  status: "done";
  /** Groups found invalid (`group-invalid`), with what makes them so. */
  invalid: { id: string; problem: string }[];
  /** Changes completed: removals, additions, member removals, agents. */
  completed: number;
  /** Group grants `adding` whose ACL has no block (`addition-unfinished`). */
  additionUnfinished: { topic: string; group: string }[];
  /** Group blocks without a grant, taken out (a change made by hand). */
  blocksRemoved: { topic: string; seeAlso: string }[];
  /**
   * Member additions not in effect, not asked or answered later;
   * `renamePending` where a pending rename puts the question off.
   */
  additionsNotInEffect: {
    group: string;
    person: string;
    topics: string[];
    renamePending?: true;
  }[];
  /** What could not be completed; the run went on with the rest. */
  stops: { topic?: string; group?: string; stop: ShareStop }[];
  /**
   * Topics a reader could read while they were off the list (two runs
   * at once): entered again, with step 6 of the review run; items
   * written meanwhile may have been readable.
   */
  repaired: string[];
  /**
   * Topics of the list whose ACL grants someone, outside the group
   * blocks, whom no contact grant names (`readers-not-known`): a hand
   * edit, reported on every run while it stays.
   */
  notKnown: string[];
  /** The record could not be read or is not valid: blocks stay. */
  recordUnusable: boolean;
}

/**
 * The comparison of every run, for groups (specification 1.5, steps (1)
 * to (8)), before the command's own change: invalid groups reported; a
 * missing ACL written with the blocks of the group grants `granted`;
 * every group grant `removing` completed; member removals under way and
 * agent changes completed, group blocks without a grant taken out; a
 * grant `granted` whose block is absent set `adding`; grants `adding`
 * whose block the ACL holds completed; member additions not in effect
 * asked about (`ask`), one at a time; every entry that differs written;
 * the grant directories brought in line. `except` names the group grants
 * and members the command itself changes. No question stops a removal.
 */
export async function compareGroups(
  fetchFn: typeof fetch,
  options: GroupWhere & {
    exceptGrants?: { topic: string; group: string }[];
    exceptMembers?: { group: string; person: string }[];
    ask?: (group: string, person: string, topics: string[]) => Promise<boolean>;
    /** Checks a member's profile before a yes completes their addition. */
    checkProfile?: ProfileCheck;
    /** The review a yes runs where the member is a first reader. */
    review?: ReviewQuestions;
    /** The topics of the topic list; read when not given. */
    topics?: string[];
  },
): Promise<GroupRunDone> {
  const { kp } = options;
  const where = { kp, owner: options.owner };
  const done: GroupRunDone = {
    status: "done",
    invalid: [],
    completed: 0,
    additionUnfinished: [],
    blocksRemoved: [],
    additionsNotInEffect: [],
    stops: [],
    repaired: [],
    notKnown: [],
    recordUnusable: false,
  };
  const skipped = (topic: string, group: string) =>
    options.exceptGrants?.some((e) => e.topic === topic && e.group === group) ??
    false;

  // (1) Every group document, checked.
  const groups = await groupsOf(fetchFn, kp);
  if ("status" in groups) {
    done.stops.push({ stop: groups });
    return done;
  }
  for (const g of groups.values())
    if (g.status === "invalid")
      done.invalid.push({ id: g.id, problem: g.problem });
  const { readTopicList } = await import("./topics.js");
  const topicList =
    options.topics ??
    (await (async () => {
      const listed = await readTopicList(fetchFn, kp);
      if ("status" in listed) return null;
      const renaming = new Set([
        ...listed.renamedTo.keys(),
        ...listed.renamedTo.values(),
      ]);
      return listed.topics
        .map((t) => t.identifier)
        .filter((t) => !renaming.has(t));
    })());
  let record = await recordOf(fetchFn, kp, "record");
  if ("status" in record) {
    done.recordUnusable = true;
    return done;
  }
  const valid = (id: string) => {
    const g = groups.get(id);
    return g?.status === "valid" ? g.group : null;
  };

  // (2) A missing ACL: absent while the record holds a group grant
  // `granted` or `removing` for a topic of the topic list. Written with
  // the block of every group grant `granted` of a valid group; the grant
  // of an invalid group becomes `adding`.
  const toAdding = new Set<string>();
  for (const topic of [
    ...new Set(
      record.groupGrants
        .filter((g) => g.state === "granted" || g.state === "removing")
        .map((g) => g.topic),
    ),
  ]) {
    if (topicList !== null && !topicList.includes(topic)) continue;
    const acl = await aclOf(fetchFn, { ...where, topic });
    if ("status" in acl) {
      done.stops.push({ topic, stop: acl });
      continue;
    }
    if (acl.own !== null) continue;
    for (const g of record.groupGrants.filter(
      (g) => g.topic === topic && g.state === "granted",
    )) {
      const group = valid(g.group);
      if (group === null) {
        toAdding.add(g.id);
        continue;
      }
      const fresh = await aclOf(fetchFn, { ...where, topic });
      if ("status" in fresh) {
        done.stops.push({ topic, group: g.group, stop: fresh });
        break;
      }
      const put = await groupBlock(
        fetchFn,
        { ...where, topic, group: g.group },
        fresh,
        group.members,
      );
      if (put !== null) done.stops.push({ topic, group: g.group, stop: put });
      else done.completed += 1;
    }
  }
  if (toAdding.size > 0) {
    const set = await updateBoth(fetchFn, kp, "record", (r) => ({
      grants: r.grants,
      groupGrants: r.groupGrants.map((g) =>
        toAdding.has(g.id) && g.state === "granted"
          ? { ...g, state: "adding" as const }
          : g,
      ),
    }));
    if ("status" in set) done.stops.push({ stop: set });
  }

  // (3) Every group grant `removing`, from step 2.
  for (const g of record.groupGrants.filter((g) => g.state === "removing")) {
    if (skipped(g.topic, g.group)) continue;
    const removed = await shareRemoveGroup(fetchFn, {
      ...where,
      topic: g.topic,
      group: g.group,
    });
    if (removed.status === "removed") done.completed += 1;
    else done.stops.push({ topic: g.topic, group: g.group, stop: removed });
  }

  // (4) Agent changes and member removals under way, and group blocks
  // without a grant. The address book names each contact's agent.
  const book = await readAddressBook(fetchFn, kp);
  if (book.status === "ok")
    for (const contact of book.contacts) {
      const record2 = await recordOf(fetchFn, kp, "record");
      if ("status" in record2) break;
      const old = agentsNamedFor(
        record2,
        groups,
        book.contacts,
        contact.person,
      );
      old.delete(contact.defaultAgent ?? "");
      const lacking =
        contact.defaultAgent !== null &&
        [...groups.values()].some(
          (g) =>
            g.status === "valid" &&
            isPersonIn(g.group, contact.person) &&
            !g.group.members.includes(contact.defaultAgent ?? ""),
        );
      if (old.size === 0 && !lacking) continue;
      const changed = await completeAgentChange(fetchFn, where, {
        person: contact.person,
        leaving: [...old],
        agent: contact.defaultAgent,
        contactGrants: false,
      });
      if ("status" in changed) done.stops.push({ stop: changed });
      else if (changed.stops.length > 0)
        done.stops.push(...changed.stops.map((s) => ({ ...s })));
      else done.completed += 1;
    }
  // A contact grant without the contact's default agent, or naming it
  // while its ACL does not grant it, is a replacement not finished
  // (specification 1.5, "A changed default agent"): every run reports
  // it; only kp contact add --confirm-default-agent ends it. An ACL that
  // cannot be read is reported where it is read.
  const afterAgents = await recordOf(fetchFn, kp, "record");
  if (book.status === "ok" && !("status" in afterAgents))
    for (const g of afterAgents.grants) {
      const agent = book.contacts.find(
        (c) => c.person === g.person,
      )?.defaultAgent;
      if (g.state !== "granted" || agent === undefined || agent === null)
        continue;
      let unfinished = !g.agents.includes(agent);
      if (!unfinished) {
        const acl = await aclOf(fetchFn, { ...where, topic: g.topic });
        unfinished = !("status" in acl) && stillToGrant(acl, g.person, agent);
      }
      if (unfinished)
        done.stops.push({
          topic: g.topic,
          stop: stopped("record", { status: "replacement-unfinished" }),
        });
    }
  // A record that is absent holds no grant to check a block against
  // (ADR-0078): every block stays, and its topic's readers are not known.
  const recordMissing =
    (await readSharingRecord(fetchFn, kp)).status === "none";
  record = await recordOf(fetchFn, kp, "record");
  if ("status" in record) {
    done.recordUnusable = true;
    return done;
  }
  const now = await groupsOf(fetchFn, kp);
  const current = "status" in now ? groups : now;
  const docOf = (id: string) => {
    const g = current.get(id);
    return g?.status === "valid" ? g.group : null;
  };
  for (const topic of topicList ?? []) {
    const where2 = { ...where, topic };
    const acl = await aclOf(fetchFn, where2);
    if ("status" in acl) {
      done.stops.push({ topic, stop: acl });
      continue;
    }
    if (recordMissing && (acl.others.length > 0 || acl.groupBlocks.length > 0))
      done.recordUnusable = true;
    for (const block of acl.groupBlocks) {
      const grant =
        block.group === null
          ? undefined
          : record.groupGrants.find(
              (g) => g.topic === topic && g.group === block.group,
            );
      if (grant === undefined) {
        // A change made by hand: the entry first, then the block goes.
        const entry = await writeEntry(fetchFn, where2);
        if (entry !== null) {
          done.stops.push({ topic, stop: entry });
          continue;
        }
        if (recordMissing) continue;
        const fresh = await aclOf(fetchFn, where2);
        if ("status" in fresh) {
          done.stops.push({ topic, stop: fresh });
          continue;
        }
        const out = await putBlock(
          fetchFn,
          where2,
          fresh,
          block.seeAlso,
          "group-x",
          null,
        );
        if (out !== null) done.stops.push({ topic, stop: out });
        else done.blocksRemoved.push({ topic, seeAlso: block.seeAlso });
        continue;
      }
      if (block.group === null || skipped(topic, block.group)) continue;
      const doc = await readGroup(fetchFn, kp, block.group);
      if (doc.status !== "ok") continue;
      const stray = block.agents.filter((a) => !doc.group.members.includes(a));
      if (stray.length === 0) continue;
      // A removal under way, or a WebID no known person holds: the entry
      // first, then the block without them, then the directories.
      const removed = await removeFromBlocks(
        fetchFn,
        { ...where, group: block.group },
        new Set(stray),
      );
      if (removed.status === "stopped")
        done.stops.push({ topic, stop: removed });
      else if (removed.notInEffect.length > 0)
        done.stops.push(
          ...removed.stops.map((s) => ({ ...s, group: block.group ?? "" })),
        );
      else done.completed += 1;
    }
  }

  // (5) A group grant `granted` whose block is absent from an ACL that
  // exists becomes `adding` (`addition-unfinished`), the command's own
  // grant too, so that kp share add --group completes it from step 2.
  const lost = new Set<string>();
  for (const g of record.groupGrants.filter((g) => g.state === "granted")) {
    const acl = await aclOf(fetchFn, { ...where, topic: g.topic });
    if ("status" in acl) continue;
    if (acl.own !== null && blockOf(acl, kp, g.group) === undefined)
      lost.add(g.id);
  }
  if (lost.size > 0) {
    const set = await updateBoth(fetchFn, kp, "record", (r) => ({
      grants: r.grants,
      groupGrants: r.groupGrants.map((g) =>
        lost.has(g.id) && g.state === "granted"
          ? { ...g, state: "adding" as const }
          : g,
      ),
    }));
    if ("status" in set) done.stops.push({ stop: set });
  }

  // (6) Group grants `adding`: completed where the ACL holds the block,
  // reported where it does not; member additions not in effect asked.
  record = await recordOf(fetchFn, kp, "record");
  if ("status" in record) return done;
  for (const g of record.groupGrants.filter((g) => g.state === "adding")) {
    if (skipped(g.topic, g.group)) continue;
    const target = { ...where, topic: g.topic, group: g.group };
    const acl = await aclOf(fetchFn, target);
    if ("status" in acl) {
      done.stops.push({ topic: g.topic, group: g.group, stop: acl });
      continue;
    }
    if (blockOf(acl, kp, g.group) === undefined) {
      done.additionUnfinished.push({ topic: g.topic, group: g.group });
      continue;
    }
    const completed = await completeGroupGrant(fetchFn, target, record, acl);
    if (completed === null) done.completed += 1;
    else done.stops.push({ topic: g.topic, group: g.group, stop: completed });
  }
  record = await recordOf(fetchFn, kp, "record");
  if ("status" in record) return done;
  // A yes could not complete an addition to a topic whose rename is
  // pending: it is reported, and asked about once the rename is done.
  const renaming = await renamingTopics(fetchFn, kp);
  const canComplete = (topics: string[]) =>
    !("status" in renaming) && !topics.some((t) => renaming.has(t));
  for (const g of current.values()) {
    if (g.status !== "valid") continue;
    const topics = await blockTopics(fetchFn, where, g.id, record);
    if ("status" in topics) continue;
    for (const person of peopleOf(g.group)) {
      if (
        options.exceptMembers?.some(
          (e) => e.group === g.id && e.person === person,
        )
      )
        continue;
      const tied = tiedTo(g.group, person);
      const missing = topics
        .filter(({ acl }) => {
          const block = blockOf(acl, kp, g.id);
          // The owner and the owner's agents are in no block (putBlock,
          // readersOf): a group document naming them misses nobody.
          const expected = tied.filter(
            (a) => a !== where.owner && !acl.ownerAgents.includes(a),
          );
          return (
            block !== undefined &&
            !expected.every((a) => block.agents.includes(a))
          );
        })
        .map((t) => t.topic);
      if (missing.length === 0) continue;
      const yes =
        options.ask === undefined || !canComplete(missing)
          ? null
          : await options.ask(g.id, person, missing);
      if (yes === null) {
        done.additionsNotInEffect.push({
          group: g.id,
          person,
          topics: missing,
          ...(!("status" in renaming) && !canComplete(missing)
            ? { renamePending: true as const }
            : {}),
        });
        continue;
      }
      // As for kp group member add: a profile that names another
      // default agent, or cannot be read, grants nothing.
      const profile = yes
        ? await memberChecked(
            g.group,
            person,
            options.checkProfile ?? readProfileCheck,
            {
              webId: where.owner,
              // Passed over only where they are the owner's agents in
              // every topic the addition reaches.
              agents: ownerAgentsIn(
                topics.filter((t) => missing.includes(t.topic)),
              ),
            },
          )
        : null;
      if (profile !== null) {
        done.stops.push({
          group: g.id,
          stop: stopped("check", { status: profile }),
        });
        done.additionsNotInEffect.push({
          group: g.id,
          person,
          topics: missing,
        });
        continue;
      }
      const answered = yes
        ? await completeMemberAddition(fetchFn, {
            ...where,
            ...options.review,
            group: g.id,
            person,
          })
        : await memberRemove(fetchFn, { ...where, group: g.id, person });
      if (answered.status === "stopped")
        done.stops.push({ group: g.id, stop: answered });
      else if (answered.notInEffect.length > 0)
        done.additionsNotInEffect.push({
          group: g.id,
          person,
          topics: answered.notInEffect,
        });
      else done.completed += 1;
    }
  }

  // (7) Every entry that differs from what the record gives; a topic
  // that has a grant and that its ACL lets someone read, but that is off
  // the list, enters it again (two runs at once, "one device at a
  // time"), and step 6 of the review runs for it.
  const listed = await readSharedTopicsList(fetchFn, kp);
  if (listed.status === "ok") {
    for (const entry of listed.entries) {
      const stop = await writeEntry(fetchFn, { ...where, topic: entry.topic });
      if (stop !== null) done.stops.push({ topic: entry.topic, stop });
      const acl = await aclOf(fetchFn, { ...where, topic: entry.topic });
      if (!("status" in acl) && grantsOthers(entry.topic, record.grants, acl))
        done.notKnown.push(entry.topic);
    }
    const granted = new Set(
      [...record.grants, ...record.groupGrants]
        .filter((g) => g.state !== "removing")
        .map((g) => g.topic),
    );
    for (const topic of [...granted].sort()) {
      if (listed.entries.some((e) => e.topic === topic)) continue;
      if (topicList !== null && !topicList.includes(topic)) continue;
      const acl = await aclOf(fetchFn, { ...where, topic });
      if ("status" in acl || isNobody(acl)) continue;
      const entered = await writeEntry(
        fetchFn,
        { ...where, topic },
        {
          enter: true,
        },
      );
      const moved =
        entered ?? (await moveArrivals(fetchFn, kp, topic, options.owner));
      const stop =
        typeof moved === "number"
          ? await withoutSources(fetchFn, kp, topic)
          : moved;
      if (stop !== null) done.stops.push({ topic, stop });
      else done.repaired.push(topic);
    }
  }

  // (8) The grant directories in line with the ACLs: the agents of the
  // blocks of the grants `granted` list the topic; an agent of a group
  // member or a contact that no block of the topic names does not.
  for (const g of record.groupGrants.filter((g) => g.state === "granted")) {
    const doc = docOf(g.group);
    if (doc === null) continue;
    const target = { ...where, topic: g.topic };
    const acl = await aclOf(fetchFn, target);
    if ("status" in acl) continue;
    const block = blockOf(acl, kp, g.group);
    if (block === undefined) continue;
    const { agents, stop: passedOver } = await enteredUnasked(
      fetchFn,
      target,
      block.agents,
      doc.actsFor,
      record.grants,
    );
    const entered = await enterDirectories(
      fetchFn,
      target,
      agents,
      doc.actsFor,
    );
    const stop = entered ?? passedOver;
    if (stop !== null)
      done.stops.push({ topic: g.topic, group: g.group, stop });
  }
  // The agents of each contact grant `granted` that the ACL grants list
  // the topic (specification 1.2, invariant 6).
  for (const g of record.grants.filter((g) => g.state === "granted")) {
    const target = { ...where, topic: g.topic };
    const acl = await aclOf(fetchFn, target);
    if ("status" in acl) continue;
    const granted = g.agents.filter((a) => acl.others.includes(a));
    const stop = await enterDirectories(
      fetchFn,
      target,
      granted,
      Object.fromEntries(granted.map((a) => [a, g.person])),
    );
    if (stop !== null) done.stops.push({ topic: g.topic, stop });
  }
  const confirmedFor = await confirmedPeople(fetchFn, kp);
  const known = new Set([
    ...(book.status === "ok"
      ? book.contacts.flatMap((c) => c.defaultAgent ?? [])
      : []),
    ...record.grants.flatMap((g) => g.agents),
    ...[...current.values()].flatMap((g) =>
      g.status === "valid" ? Object.keys(g.group.actsFor) : [],
    ),
  ]);
  for (const topic of new Set(
    [...record.grants, ...record.groupGrants].map((g) => g.topic),
  )) {
    const target = { ...where, topic };
    const acl = await aclOf(fetchFn, target);
    if ("status" in acl) continue;
    const stop = await leaveDirectories(
      fetchFn,
      target,
      [...known].sort(),
      confirmedFor,
      new Set(acl.others),
    );
    if (stop !== null) done.stops.push({ topic, stop });
  }
  return done;
}

// Steps 6 to 8 of "Sharing a topic with a group" for a grant `adding`
// whose ACL holds the block, as any run completes it, asking nothing;
// for a first reader the topic enters the list first and the review's
// step 6 runs (ADR-0057), without the review again. An invalid group's
// grant is completed too: it adds no reader.
async function completeGroupGrant(
  fetchFn: typeof fetch,
  target: GroupTarget,
  record: RecordGrants,
  acl: AclState,
): Promise<ShareStop | null> {
  const { kp, topic, group } = target;
  const listed = await readSharedTopicsList(fetchFn, kp);
  const onList =
    listed.status === "ok" && listed.entries.some((e) => e.topic === topic);
  if (firstReaderOf(kp, topic, record, acl, onList, { group })) {
    const entered = await writeEntry(fetchFn, target, { enter: true });
    if (entered !== null) return entered;
    const moved = await moveArrivals(fetchFn, kp, topic, target.owner);
    if (typeof moved !== "number") return withdrawBlock(fetchFn, target, moved);
    const sources = await withoutSources(fetchFn, kp, topic);
    if (sources !== null) return withdrawBlock(fetchFn, target, sources);
  }
  const block = blockOf(acl, kp, group)?.agents ?? [];
  const doc = await readGroup(fetchFn, kp, group);
  const actsFor = doc.status === "ok" ? doc.group.actsFor : {};
  // The comparison of the directories that follows reports the others.
  const { agents } = await enteredUnasked(
    fetchFn,
    target,
    block,
    actsFor,
    record.grants,
  );
  const dirs = await enterDirectories(fetchFn, target, agents, actsFor);
  if (dirs !== null) return dirs;
  const entry = await writeEntry(fetchFn, target);
  if (entry !== null) return entry;
  const done = await updateBoth(fetchFn, kp, "record", (r) => ({
    grants: r.grants,
    groupGrants: r.groupGrants.map((g) =>
      isGroupGrant(topic, group)(g) && g.state === "adding"
        ? { ...g, state: "granted" as const }
        : g,
    ),
  }));
  return "status" in done ? done : null;
}
