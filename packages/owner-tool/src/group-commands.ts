// The owner commands of personal groups (task 5.6; specification 1.5,
// "Groups", "How an entry is kept, for groups"; ADR-0078): `kp group`,
// `kp share add|remove --group`, `kp share cancel` and `kp sync`. As in
// commands.ts, the command line and the app run the same steps and bring
// only their sign-in, their way of asking and their way of showing.
import { isTopicIdentifier } from "@knowledge-pods/core";
import { printable } from "./account.js";
import {
  CommandError,
  askSecondLook,
  completeRenames,
  groupRun,
  handlesOf,
  placeReady,
  refusePendingRename,
  reportAnyRun,
  spoken,
  stopError,
  type CommandResult,
  type OwnerCommandContext,
} from "./commands.js";
import { contactOf } from "./contacts.js";
import {
  addGroup,
  aclOf,
  blockOf,
  memberAdd,
  memberRemove,
  readProfileCheck,
  removeGroup,
  renameGroup,
  replaceDefaultAgent,
  shareAddGroup,
  shareCancel,
  shareRemoveGroup,
  type MemberResult,
  type ProfileCheck,
} from "./group-share.js";
import { listGroups, peopleOf, readGroup, tiedTo } from "./groups.js";
import { isOwnersTopic } from "./items.js";
import {
  completeStopped,
  itemsOf,
  type Decision,
  type ReleasedItem,
  type ReviewItem,
  type ReviewQuestions,
  type SecondLook,
  type ShareStop,
} from "./share.js";
import { readSharingRecord } from "./sharing.js";
import { stopped } from "./stops.js";
import { pendingRenameOf, readTopicList } from "./topics.js";

/** How a group command asks, where someone can be asked. */
export interface GroupQuestions {
  /** The review before the first reader (specification 1.5). */
  decide?: (
    items: ReviewItem[],
    readers: string,
  ) => Promise<Record<string, Decision>>;
  /** The second look of a review continued with another reader. */
  recheck?: (items: ReleasedItem[]) => Promise<Record<string, SecondLook>>;
  /** A member addition not in effect: yes completes it, no takes it back. */
  ask?: (group: string, person: string, topics: string[]) => Promise<boolean>;
  /** Whether a member's profile still names the confirmed default agent. */
  checkProfile?: ProfileCheck;
}

/** Whether a value is a group identifier: the characters of a topic. */
export function checkGroupIdentifier(group: string): string {
  if (!isTopicIdentifier(group))
    throw new CommandError(
      "usage",
      "A group identifier has the characters of a topic: lowercase letters, digits and hyphens.",
      2,
    );
  return group;
}

const nameMessages: Record<string, string> = {
  "group-name-empty": "A group needs a name. Give one with --name.",
  "group-name-invalid":
    "A group name may not hold quotation marks or control characters, and has at most 100 characters.",
};

// The hint of `kp group add` and `kp group rename` (specification 1.5).
const nameHint = (name: string) =>
  `The name "${name}" is shown to your agents in the confirmation question, so a name like a person's or a diagnosis tells them more than "Team".`;

// The comparison of every run, groups and contacts, before the command's
// own change (specification 1.5: "Every command that changes groups,
// members, readers, contacts or agents runs the owner tool's comparison
// first").
async function anyRun(
  ctx: OwnerCommandContext,
  options: Parameters<typeof groupRun>[1] & {
    except?: { topic: string; person: string }[];
    renameExcept?: string;
  } = {},
): Promise<{ agentsNotInEffect: string[] }> {
  await completeRenames(ctx, options.renameExcept);
  const groups = await groupRun(ctx, options);
  reportAnyRun(
    ctx,
    await completeStopped(ctx.fetch, {
      kp: ctx.kp,
      owner: ctx.owner,
      except: options.except ?? [],
    }),
    await handlesOf(ctx),
  );
  return { agentsNotInEffect: groups.agentsNotInEffect };
}

// A group the command names, or `group-unknown` / `group-invalid`.
// The review a yes to a member addition not in effect runs, with the
// readers named by handle.
function reviewQuestions(
  ctx: OwnerCommandContext,
  ask: GroupQuestions,
): ReviewQuestions {
  const named = async (readers: string[]) => {
    const handles = await handlesOf(ctx);
    return spoken(readers.map((w) => handles.get(w) ?? printable(w)).sort());
  };
  const decide = ask.decide;
  return {
    recheck: async (items, readers, known) =>
      askSecondLook(ctx, items, await named(readers), known, ask.recheck),
    ...(decide === undefined
      ? {}
      : {
          decide: async (items: ReviewItem[], readers: string[]) =>
            decide(items, await named(readers)),
        }),
  };
}

async function knownGroup(ctx: OwnerCommandContext, group: string) {
  const found = await readGroup(ctx.fetch, ctx.kp, group);
  if (found.status === "none")
    throw new CommandError(
      "group-unknown",
      `No group ${group}. Create it with kp group add.`,
    );
  if (found.status !== "ok")
    throw new CommandError(
      "group-invalid",
      `The group ${group} is not valid; topics it reads show "shared, readers not known" and it gets nothing new until it is put right.`,
    );
  return found.group;
}

function nameRefusal(status: string, typed: string): CommandError {
  if (status === "group-name-taken")
    return new CommandError(
      status,
      `A group named ${printable(typed.trim())} exists already. Choose another name.`,
    );
  return new CommandError(status, nameMessages[status] ?? status);
}

// --------------------------------------------------------- kp group

/**
 * `kp group list`: every group with its name, members (people), the
 * topics it reads with each grant's state, and what makes an invalid
 * group invalid.
 */
export async function groupList(
  ctx: OwnerCommandContext,
): Promise<CommandResult> {
  await placeReady(ctx.fetch, ctx.kp);
  const listed = await listGroups(ctx.fetch, ctx.kp);
  if (listed.status !== "ok") throw stopError(stopped("groups", listed));
  const record = await readSharingRecord(ctx.fetch, ctx.kp);
  const grants = record.status === "ok" ? record.groupGrants : [];
  const handles = await handlesOf(ctx);
  const groups = listed.groups
    .map((g) => {
      const topics = grants
        .filter((t) => t.group === g.id)
        .map((t) => ({ topic: t.topic, state: t.state }))
        .sort((a, b) => a.topic.localeCompare(b.topic));
      if (g.status === "invalid")
        return {
          id: g.id,
          name: g.name ?? null,
          valid: false,
          problem: g.problem,
          members: [],
          topics,
        };
      return {
        id: g.id,
        name: g.group.name,
        valid: true,
        members: peopleOf(g.group).map((person) => ({
          handle: handles.get(person) ?? null,
          person,
        })),
        topics,
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
  return { result: { groups }, exit: 0 };
}

/** `kp group add <id> --name <text>`: a new, empty group. */
export async function groupAddCommand(
  ctx: OwnerCommandContext,
  group: string,
  name: string,
): Promise<CommandResult> {
  checkGroupIdentifier(group);
  await placeReady(ctx.fetch, ctx.kp);
  await anyRun(ctx);
  const added = await addGroup(ctx.fetch, { kp: ctx.kp, group, name });
  if (added.status === "stopped") throw stopError(added);
  if (added.status === "group-exists")
    throw new CommandError(
      "group-exists",
      `A group ${group} exists already; choose another identifier or rename it with kp group rename.`,
    );
  if (added.status !== "added") throw nameRefusal(added.status, name);
  ctx.report(
    `Added the group ${group} ("${added.name}"). ${nameHint(added.name)}`,
  );
  return { result: { status: "added", group, name: added.name }, exit: 0 };
}

/**
 * `kp group rename <id> <name>`: the group document, then the entries of
 * the group's topics; an entry not written is completed by the next run
 * (exit 3).
 */
export async function groupRenameCommand(
  ctx: OwnerCommandContext,
  group: string,
  name: string,
): Promise<CommandResult> {
  checkGroupIdentifier(group);
  await placeReady(ctx.fetch, ctx.kp);
  await anyRun(ctx);
  const renamed = await renameGroup(ctx.fetch, {
    kp: ctx.kp,
    owner: ctx.owner,
    group,
    name,
  });
  if (renamed.status === "stopped") throw stopError(renamed);
  if (renamed.status === "group-unknown")
    throw new CommandError(
      "group-unknown",
      `No group ${group}. Create it with kp group add.`,
    );
  if (renamed.status !== "renamed") throw nameRefusal(renamed.status, name);
  ctx.report(
    `Renamed ${group} to "${renamed.name}". ${nameHint(renamed.name)}`,
  );
  const missing = renamed.entriesNotWritten;
  if (missing.length > 0)
    ctx.report(
      `The new name is not shown yet for ${spoken(missing)}; the next run (kp sync) writes it.`,
    );
  return {
    result: {
      status: "renamed",
      group,
      name: renamed.name,
      ...(missing.length > 0 ? { notInEffect: missing } : {}),
    },
    exit: missing.length > 0 ? 3 : 0,
  };
}

/**
 * `kp group remove <id>`: refused while the record holds a grant of the
 * group or a topic's ACL has its block.
 */
export async function groupRemoveCommand(
  ctx: OwnerCommandContext,
  group: string,
): Promise<CommandResult> {
  checkGroupIdentifier(group);
  await placeReady(ctx.fetch, ctx.kp);
  await anyRun(ctx, { removal: true });
  const listed = await readTopicList(ctx.fetch, ctx.kp);
  if ("status" in listed) throw stopError(listed);
  const removed = await removeGroup(ctx.fetch, {
    kp: ctx.kp,
    owner: ctx.owner,
    group,
    topics: listed.topics.map((t) => t.identifier),
  });
  if (removed.status === "stopped") throw stopError(removed);
  if (removed.status === "group-unknown")
    throw new CommandError(
      "group-unknown",
      `No group ${group}. Create it with kp group add.`,
    );
  if (removed.status === "group-has-topics")
    throw new CommandError(
      "group-has-topics",
      `${group} reads ${spoken(removed.topics)}; take them away with kp share remove --group ${group} first.`,
      1,
      { topics: removed.topics },
    );
  ctx.report(`Removed the group ${group}.`);
  return { result: { status: "removed", group }, exit: 0 };
}

// The contact a member command names, with their confirmed agent.
async function memberContact(ctx: OwnerCommandContext, handle: string) {
  const found = await contactOf(ctx.fetch, ctx.kp, handle);
  if (found.status === "invalid")
    throw new CommandError(
      "address-book-invalid",
      "The address book is not in the form of specification 1.2.",
    );
  if (found.status === "not-found" || found.status === "none")
    throw new CommandError(
      "contact-unknown",
      `No contact ${handle}. Enter them with kp contact add <webid>.`,
    );
  if (!("contact" in found))
    throw new CommandError("failed", "The address book cannot be read.");
  return found.contact;
}

function memberDone(
  ctx: OwnerCommandContext,
  done: MemberResult,
  group: string,
  handle: string,
  verb: "Addition" | "Removal",
): CommandResult {
  const n = done.notInEffect.length;
  // A topic may be in both lists: reached, then stopped.
  const m = new Set([...done.topics, ...done.notInEffect]).size;
  for (const s of done.stops)
    ctx.report(
      `${s.topic}: ${s.stop.reason.startsWith("decision-needed") ? "items need your decision; run the command again in a terminal" : printable(s.stop.reason)}.`,
    );
  if (n > 0)
    ctx.report(
      `${verb} of ${handle} ${verb === "Addition" ? "to" : "from"} ${group} not in effect in ${n.toString()} of ${m.toString()} topics.`,
    );
  else
    ctx.report(
      verb === "Addition"
        ? `Added ${handle} to ${group}.`
        : `Removed ${handle} from ${group}.`,
    );
  // The review before the first reader without a terminal (specification
  // 1.5, review step 2): exit 2 with the items to decide.
  const items = [
    ...new Set(
      done.stops.flatMap((s) =>
        s.stop.reason.startsWith("decision-needed") ? (s.stop.items ?? []) : [],
      ),
    ),
  ].sort();
  if (verb === "Addition" && items.length > 0)
    throw new CommandError(
      "decision-needed",
      `${items.length.toString()} items need your decision: ${items.join(", ")}. Run kp item release <id> or kp item keep-private <id> for each, then kp group member add ${group} ${handle} --every-role again.`,
      2,
      { items, topics: done.topics, notInEffect: done.notInEffect },
    );
  return {
    result: {
      status: done.status,
      group,
      handle,
      topics: done.topics,
      ...(n > 0 ? { notInEffect: done.notInEffect } : {}),
    },
    exit: n > 0 ? 3 : 0,
  };
}

/**
 * `kp group member add <group> <handle> --every-role`: refused, writing
 * nothing, for an invalid group, an unknown contact, one without a
 * confirmed default agent or whose profile names another or cannot be
 * read, and with `--role`. Before step 1 it says how many released items
 * the person will read, in which topics (ADR-0014).
 */
export async function groupMemberAddCommand(
  ctx: OwnerCommandContext,
  group: string,
  handle: string,
  options: { everyRole: boolean; role?: string },
  ask: GroupQuestions = {},
): Promise<CommandResult> {
  checkGroupIdentifier(group);
  if (options.role !== undefined)
    throw new CommandError(
      "role-agents-later",
      "Sharing with a role agent comes after the prototype; use --every-role.",
    );
  if (!options.everyRole)
    throw new CommandError(
      "usage",
      "Give --every-role: the contact's WebID and confirmed default agent (role agents come after the prototype).",
      2,
    );
  await placeReady(ctx.fetch, ctx.kp);
  const before = await memberContact(ctx, handle);
  if (before.defaultAgent === null)
    throw new CommandError(
      "no-default-agent",
      `${handle} has no confirmed default agent; confirm one with kp contact add --confirm-default-agent.`,
    );
  await knownGroup(ctx, group);
  await anyRun(ctx, {
    exceptMembers: [{ group, person: before.person }],
    ...(ask.ask === undefined ? {} : { ask: ask.ask }),
    ...(ask.checkProfile === undefined
      ? {}
      : { checkProfile: ask.checkProfile }),
    review: reviewQuestions(ctx, ask),
  });
  // The run may have changed the default agent (a question in a
  // terminal): the member is added with the agent as it is now.
  const contact = await memberContact(ctx, handle);
  if (contact.defaultAgent === null)
    throw new CommandError(
      "no-default-agent",
      `${handle} has no confirmed default agent; confirm one with kp contact add --confirm-default-agent.`,
    );
  const agent = contact.defaultAgent;
  const doc = await knownGroup(ctx, group);
  const profile = await (ask.checkProfile ?? readProfileCheck)(
    contact.person,
    agent,
  );
  if (profile !== "ok")
    throw new CommandError(
      profile,
      profile === "default-agent-changed"
        ? `${handle}'s profile names another default agent; they get nothing until you confirm it with kp contact add.`
        : `${handle}'s profile cannot be read; they get nothing new until it can be.`,
    );
  // ADR-0014: the released items of the group's topics.
  const record = await readSharingRecord(ctx.fetch, ctx.kp);
  const topics =
    record.status === "ok"
      ? [
          ...new Set(
            record.groupGrants
              .filter((g) => g.group === group && g.state !== "removing")
              .map((g) => g.topic),
          ),
        ].sort()
      : [];
  if (!doc.members.includes(contact.person) && topics.length > 0) {
    const counts = [];
    for (const topic of topics) {
      const found = await itemsOf(ctx.fetch, ctx.kp, topic);
      const released =
        "status" in found
          ? 0
          : found.items.filter((i) => i.item.releasedAt !== undefined).length;
      counts.push(`${topic} (${released.toString()})`);
    }
    ctx.report(
      `${handle} will read the released items of ${spoken(counts)}; kp item list --topic <id> lists them.`,
    );
  }
  const handles = await handlesOf(ctx);
  const done = await memberAdd(ctx.fetch, {
    kp: ctx.kp,
    owner: ctx.owner,
    group,
    person: contact.person,
    agent,
    ...(ask.decide === undefined
      ? {}
      : {
          decide: (items: ReviewItem[], readers: string[]) =>
            (ask.decide as NonNullable<GroupQuestions["decide"]>)(
              items,
              spoken(readers.map((w) => handles.get(w) ?? printable(w)).sort()),
            ),
        }),
  });
  if (done.status === "stopped") throw stopError(done);
  return memberDone(ctx, done, group, handle, "Addition");
}

/**
 * `kp group member remove <group> <handle>`: the group document, the
 * entries, every block (tried again once), the grant directories; a
 * removal not in effect everywhere exits 3.
 */
export async function groupMemberRemoveCommand(
  ctx: OwnerCommandContext,
  group: string,
  handle: string,
): Promise<CommandResult> {
  checkGroupIdentifier(group);
  await placeReady(ctx.fetch, ctx.kp);
  const contact = await memberContact(ctx, handle);
  await anyRun(ctx, {
    exceptMembers: [{ group, person: contact.person }],
    removal: true,
  });
  const done = await memberRemove(ctx.fetch, {
    kp: ctx.kp,
    owner: ctx.owner,
    group,
    person: contact.person,
  });
  if (done.status === "stopped") {
    if (done.reason.startsWith("group-unknown"))
      throw new CommandError(
        "group-unknown",
        `No group ${group}. Create it with kp group add.`,
      );
    throw stopError(done);
  }
  return memberDone(ctx, done, group, handle, "Removal");
}

// ------------------------------------------------- kp share --group

// A topic a sharing command names, as `shareTarget` checks it.
async function sharedTopic(
  ctx: OwnerCommandContext,
  topic: string,
  forRemoval: boolean,
): Promise<void> {
  if (!isTopicIdentifier(topic))
    throw new CommandError(
      "usage",
      "A topic has the characters of a topic.",
      2,
    );
  if (forRemoval) return;
  const known = await isOwnersTopic(ctx.fetch, ctx.kp, topic);
  if (typeof known !== "boolean") throw stopError(known);
  if (!known)
    throw new CommandError(
      "topic-unknown",
      `No topic ${topic}. See kp topic list.`,
    );
}

/**
 * `kp share add <topic> --group <group>` (specification 1.5, "Sharing a
 * topic with a group"): any run first, then steps 1 to 8, with the
 * review before the first reader where the group is the topic's first.
 */
export async function shareAddGroupCommand(
  ctx: OwnerCommandContext,
  topic: string,
  group: string,
  ask: GroupQuestions = {},
): Promise<CommandResult> {
  checkGroupIdentifier(group);
  await sharedTopic(ctx, topic, false);
  await anyRun(ctx, {
    exceptGrants: [{ topic, group }],
    ...(ask.ask === undefined ? {} : { ask: ask.ask }),
    ...(ask.checkProfile === undefined
      ? {}
      : { checkProfile: ask.checkProfile }),
    review: reviewQuestions(ctx, ask),
  });
  await refusePendingRename(ctx, topic);
  const handles = await handlesOf(ctx);
  const named = (webIds: string[]) =>
    spoken(webIds.map((w) => handles.get(w) ?? printable(w)).sort());
  const retry = `kp share add ${topic} --group ${group}`;
  const added = await shareAddGroup(ctx.fetch, {
    kp: ctx.kp,
    owner: ctx.owner,
    topic,
    group,
    ...(ask.checkProfile === undefined
      ? {}
      : { checkProfile: ask.checkProfile }),
    recheck: (items, readers, known) =>
      askSecondLook(ctx, items, named(readers), known, ask.recheck),
    ...(ask.decide === undefined
      ? {}
      : {
          decide: (items: ReviewItem[], readers: string[]) =>
            (ask.decide as NonNullable<GroupQuestions["decide"]>)(
              items,
              named(readers),
            ),
        }),
  });
  if (added.status === "decision-needed")
    throw new CommandError(
      "decision-needed",
      `${added.items.length.toString()} items need your decision: ${added.items.join(", ")}. Run kp item release <id> or kp item keep-private <id> for each, then ${retry} again.`,
      2,
      {
        items: added.items,
        ...(added.stayReleased === undefined
          ? {}
          : { stayReleased: added.stayReleased }),
      },
    );
  if (added.status === "stopped") {
    if (added.reason.startsWith("group-unknown"))
      throw new CommandError(
        "group-unknown",
        `No group ${group}. Create it with kp group add.`,
      );
    if (added.reason.startsWith("group-invalid"))
      throw new CommandError(
        "group-invalid",
        `The group ${group} is not valid; topics it reads show "shared, readers not known" and it gets nothing new until it is put right.`,
      );
    if (added.reason.startsWith("removal-not-finished"))
      throw new CommandError(
        "removal-not-finished",
        `A removal of ${group} from ${topic} is not finished; run kp share remove ${topic} --group ${group} first.`,
      );
    throw stopError(added, retry);
  }
  ctx.report(
    added.already
      ? `${group} already reads ${topic}.`
      : `Shared ${topic} with ${group}.${added.releasedItems === undefined ? "" : ` Its members read the ${added.releasedItems.toString()} released items of ${topic}.`}`,
  );
  return {
    result: {
      status: "shared",
      topic,
      group,
      already: added.already,
      firstReader: added.firstReader,
      released: added.released,
      keptPrivate: added.keptPrivate,
      movedAway: added.movedAway,
      ...(added.stayReleased === undefined
        ? {}
        : { stayReleased: added.stayReleased }),
    },
    exit: 0,
  };
}

/**
 * `kp share remove <topic> --group <group>`: any run first, then steps 1
 * to 6, which no question stops; for an invalid group too.
 */
export async function shareRemoveGroupCommand(
  ctx: OwnerCommandContext,
  topic: string,
  group: string,
): Promise<CommandResult> {
  checkGroupIdentifier(group);
  await sharedTopic(ctx, topic, true);
  await anyRun(ctx, { exceptGrants: [{ topic, group }], removal: true });
  // `group-unknown`: no group document, no grant and no block.
  const doc = await readGroup(ctx.fetch, ctx.kp, group);
  if (doc.status === "none") {
    const record = await readSharingRecord(ctx.fetch, ctx.kp);
    const granted =
      record.status !== "ok" ||
      record.groupGrants.some((g) => g.group === group);
    const acl = await aclOf(ctx.fetch, { kp: ctx.kp, owner: ctx.owner, topic });
    const blocked =
      "status" in acl || blockOf(acl, ctx.kp, group) !== undefined;
    if (!granted && !blocked)
      throw new CommandError(
        "group-unknown",
        `No group ${group}. Create it with kp group add.`,
      );
  }
  // While a rename is pending, either name's container may hold the
  // block: the group leaves both, where they exist.
  const pending = await pendingRenameOf(ctx.fetch, ctx.kp, topic);
  if (pending !== null && "status" in pending) throw stopError(pending);
  if (pending !== null) {
    const other = pending.from === topic ? pending.to : pending.from;
    const also = await shareRemoveGroup(ctx.fetch, {
      kp: ctx.kp,
      owner: ctx.owner,
      topic: other,
      group,
    });
    if (also.status === "stopped" && !also.reason.startsWith("not-found"))
      throw stopError(also);
  }
  const removed = await shareRemoveGroup(ctx.fetch, {
    kp: ctx.kp,
    owner: ctx.owner,
    topic,
    group,
  });
  if (removed.status === "stopped") throw stopError(removed);
  ctx.report(
    removed.hadGrant === false
      ? `${group} had no grant for ${topic}; the ACL was put right.`
      : removed.hadGrant === null
        ? `Took ${topic} away from ${group}; the sharing record cannot be read, so its grant is not known.`
        : `Took ${topic} away from ${group}.`,
  );
  return {
    result: { status: "removed", topic, group, hadGrant: removed.hadGrant },
    exit: 0,
  };
}

/** `kp share cancel <topic>`: ends a review that was not finished. */
export async function shareCancelCommand(
  ctx: OwnerCommandContext,
  topic: string,
): Promise<CommandResult> {
  await sharedTopic(ctx, topic, true);
  await placeReady(ctx.fetch, ctx.kp);
  await anyRun(ctx, { removal: true });
  const done = await shareCancel(ctx.fetch, {
    kp: ctx.kp,
    owner: ctx.owner,
    topic,
  });
  if (done.status === "stopped") throw stopError(done);
  if (done.status === "review-has-reader")
    throw new CommandError(
      "review-has-reader",
      `${topic} has a reader; use kp share remove.`,
    );
  if (done.status === "no-review")
    throw new CommandError(
      "no-review",
      `${topic} has no review that is not finished.`,
    );
  ctx.report(
    `Ended the review of ${topic}; it is off the list of shared topics.`,
  );
  return {
    result: { status: "cancelled", topic, removed: done.removed },
    exit: 0,
  };
}

/**
 * `kp sync` (specification 1.5): the owner tool's comparison alone,
 * asking about member additions not in effect where it can.
 */
export async function syncCommand(
  ctx: OwnerCommandContext,
  ask: Pick<GroupQuestions, "ask" | "checkProfile"> = {},
): Promise<CommandResult> {
  await placeReady(ctx.fetch, ctx.kp);
  const { agentsNotInEffect } = await anyRun(ctx, {
    ...(ask.ask === undefined ? {} : { ask: ask.ask }),
    ...(ask.checkProfile === undefined
      ? {}
      : { checkProfile: ask.checkProfile }),
    review: reviewQuestions(ctx, ask),
  });
  ctx.report(
    "Compared groups, blocks, grant directories, the list of shared topics, the source list and the contacts' profiles.",
  );
  // A change of a default agent the owner answered that is not in
  // effect everywhere yet exits 3 (specification 1.5, Global rules).
  return agentsNotInEffect.length > 0
    ? {
        result: { status: "synced", notInEffect: agentsNotInEffect },
        exit: 3,
      }
    : { result: { status: "synced" }, exit: 0 };
}

// --------------------------------------------- a changed default agent

/**
 * The confirmation of a contact's new default agent (`kp contact add
 * --confirm-default-agent`) or the removal of the old one
 * (`--remove-old-agent`): the address book, then the grants, ACLs,
 * group documents and blocks (specification 1.5, "A changed default
 * agent"). A change not in effect everywhere exits 3.
 */
export async function changeDefaultAgent(
  ctx: OwnerCommandContext,
  handle: string,
  agent: string | null,
): Promise<CommandResult> {
  const done = await replaceDefaultAgent(ctx.fetch, {
    kp: ctx.kp,
    owner: ctx.owner,
    handle,
    agent,
  });
  if ("status" in done) throw stopError(done);
  const topics = [...new Set(done.stops.map((s) => s.topic))].sort();
  for (const s of done.stops)
    ctx.report(`${s.topic}: ${printable(s.stop.reason)}.`);
  ctx.report(
    topics.length > 0
      ? // Any run completes a removal; only the confirmation again
        // completes a replacement (specification 1.5).
        agent === null
        ? `${handle}'s old agent is not removed in ${spoken(topics)}; the next run completes it.`
        : `${handle}'s new default agent is not in effect in ${spoken(topics)}; run kp contact add with --confirm-default-agent.`
      : agent === null
        ? `Removed ${handle}'s old default agent; ${handle} has none until one is confirmed.`
        : `${handle}'s new default agent replaces the old one.`,
  );
  return {
    result: {
      status:
        agent === null ? "default-agent-removed" : "default-agent-replaced",
      handle,
      ...(topics.length > 0 ? { notInEffect: topics } : {}),
    },
    exit: topics.length > 0 ? 3 : 0,
  };
}

/** Whether a contact is a member of a valid group, for `kp contact remove`. */
export async function groupsOfPerson(
  fetchFn: typeof fetch,
  kp: string,
  person: string,
): Promise<string[] | ShareStop> {
  const listed = await listGroups(fetchFn, kp);
  if (listed.status !== "ok") return stopped("groups", listed);
  return listed.groups
    .filter(
      (g) =>
        g.status === "valid" &&
        (g.group.members.includes(person) ||
          tiedTo(g.group, person).length > 0),
    )
    .map((g) => g.id)
    .sort();
}
