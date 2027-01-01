// The sequence of the owner commands (specification 1.5): what each
// checks, the comparison of ADR-0009 first, a decision needed, the
// result and its errors. The command line and the app run the same
// steps (ADR-0027 as amended by ADR-0062, ADR-0028); each brings only
// its sign-in, its way of asking and its way of showing.
import {
  checkPrivacy,
  checkSourceEntry,
  maxSourceEntries,
  isTopicIdentifier,
  itemDate,
  itemFileName,
  list,
  oncePerIdentifier,
  parseItem,
  remove,
  parseTopicList,
  read,
  rulesMet,
  supersededBy,
  validItems,
  withAlwaysAsk,
  withThreshold,
  write,
  type ContainedItem,
  type MemoryItem,
} from "@knowledge-pods/core";
import { printable } from "./account.js";
import { defaultAgentsOf } from "./agent.js";
import {
  addContact,
  addressBookPlace,
  contactOf,
  isHandle,
  proposeHandle,
  readAddressBook,
  readContactProfile,
  removeContact,
} from "./contacts.js";
import {
  assignTopicById,
  editById,
  findItem,
  isOwnersTopic,
  keepPrivateById,
  moveById,
  releaseById,
  withdrawAt,
  withdrawById,
} from "./items.js";
import {
  checkContactPod,
  ownPodOf,
  setSourceEntry,
  sourceListFull,
  sourcePods,
} from "./sources.js";
import {
  readSharedTopicsList,
  readSharingRecord,
  type SharedEntry,
} from "./sharing.js";
import { stopped } from "./stops.js";
import {
  aclOf,
  agentsLeft,
  compareGroups,
  readProfileCheck,
  stillToGrant,
  type GroupRunDone,
  type ProfileCheck,
} from "./group-share.js";
import { listGroups, membersIn, peopleOf } from "./groups.js";
import {
  completeStopped,
  contactReads,
  privacyOf,
  shareAdd,
  shareRemove,
  topicHasReader,
  updateBoth,
  type Decision,
  type ReleasedItem,
  type ReviewItem,
  type ReviewQuestions,
  type SecondLook,
  type ShareStop,
  type StoppedDone,
} from "./share.js";
import {
  addTopic,
  completePendingRenames,
  nameUses,
  pendingRenameOf,
  readTopicList,
  removeTopic,
  renameTopic,
  replaceInPrivacy,
  replaceTags,
} from "./topics.js";

/** A failure an owner command reports with its code (specification 1.5). */
export class CommandError extends Error {
  constructor(
    readonly code: string,
    message: string,
    /** 1, or 2 for a usage error or a decision needed without a terminal. */
    readonly exit: 1 | 2 = 1,
    /** Further fields of the error object, such as `items`. */
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** What an owner command runs with, signed in as the person. */
export interface OwnerCommandContext {
  /** A fetch signed in as the person. */
  fetch: typeof fetch;
  /** The person's WebID, as signed in. */
  owner: string;
  /** The app folder of the person's Pod (`.../knowledge-pods/`). */
  kp: string;
  /** A report to the person; standard error on the command line. */
  report: (text: string) => void;
  /**
   * Asks, in a terminal, what to do with a contact's default agent that
   * the profile no longer names (specification 1.5, "A changed default
   * agent"): `agent` is the one the profile names now, null for none.
   * Without it, the change is only reported.
   */
  askDefaultAgent?: (
    handle: string,
    agent: string | null,
    /** The agent the address book names; null for none, with nothing to remove. */
    old: string | null,
    /** Keeping the old agent is preselected (its document is gone or names someone else). */
    later?: boolean,
  ) => Promise<"remove" | "replace" | "later">;
}

/** The result of an owner command, as `--json` prints it. */
export interface CommandResult {
  result: object;
  exit: number;
}

export const handleRule =
  "A handle has the characters of a topic: a small letter first, then small letters, digits and hyphens, at most 40.";

// A value in a command the owner may paste into a shell, quoted so that
// the shell reads it as one word.
const shellWord = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

/**
 * The error for a refusal of the Pod (specification 1.5, "Errors"): a
 * server that did not answer is said in the words of the table, any
 * other failure in `message`. `also` follows the words of the table: what
 * the command did or may have done, or where it stopped.
 */
export const refusal = (status: string, message: string, also = "") =>
  status === "unreachable"
    ? new CommandError(
        "server-unreachable",
        `The Solid server did not answer. Try again later.${also}`,
      )
    : new CommandError("failed", message);

/** The error for a WebID kp does not read. */
export const notAWebId = () =>
  new CommandError(
    "usage",
    "That is not a WebID kp reads: an https address (http only on this machine), without a character no IRI may hold.",
    2,
  );

// The address book's place exists, or the command stops before it asks
// or writes anything.
/** Stops with `pod-not-set-up` unless the Pod has the app folder. */
export async function placeReady(
  fetchFn: typeof fetch,
  kp: string,
): Promise<void> {
  const place = await addressBookPlace(fetchFn, kp);
  if (place.status === "pod-not-set-up")
    throw new CommandError(
      "pod-not-set-up",
      "No /knowledge-pods/ in this Pod. Run `kp init`.",
    );
  if (place.status !== "ok")
    throw refusal(place.status, "The Pod cannot be read.");
}

// ------------------------------------------------------------ contacts

/** The options of `kp contact add`, checked before anything is read. */
export function checkContactOptions(options: {
  handle?: string;
  confirmDefaultAgent?: string;
  removeOldAgent?: boolean;
}): {
  handle?: string;
  confirmDefaultAgent?: string;
  removeOldAgent?: boolean;
} {
  if (options.handle !== undefined && !isHandle(options.handle))
    throw new CommandError("usage", handleRule, 2);
  if (
    options.removeOldAgent === true &&
    options.confirmDefaultAgent !== undefined
  )
    throw new CommandError(
      "usage",
      "Give --confirm-default-agent to replace the old agent, or --remove-old-agent to remove it, not both.",
      2,
    );
  return options;
}

/** A contact's profile as checked before the owner is asked. */
export interface ShownContact {
  person: string;
  name: string | null;
  defaultAgent: string;
  /** The agent the owner gave as checked, written as the profile writes it. */
  confirmed: string | undefined;
  /** The Pod root the profile names, to propose for the source list. */
  storage: string | null;
}

/**
 * Reads the profile of the WebID given (already checked as an address),
 * not signed in, and checks the agent the owner gave against it.
 */
export async function contactProfile(
  publicFetch: typeof fetch,
  person: string,
  confirmDefaultAgent: string | undefined,
): Promise<ShownContact> {
  let profile: Awaited<ReturnType<typeof readContactProfile>>;
  try {
    profile = await readContactProfile(publicFetch, person);
  } catch (error) {
    if (error instanceof TypeError) throw notAWebId();
    throw error;
  }
  if (profile.status === "contact-profile-unreadable")
    throw new CommandError(
      profile.status,
      "The profile cannot be read as Turtle at that address.",
    );
  if (profile.status === "no-default-agent")
    throw new CommandError(
      profile.status,
      "The profile names no default agent; the person creates one with kp agent add --default.",
    );
  if (profile.status === "default-agent-unclear")
    throw new CommandError(
      profile.status,
      "The profile names more than one default agent, or one whose address is not accepted (https, or http on this machine, and no character a shell would read); nothing is guessed.",
    );
  if (profile.status === "agent-not-theirs")
    throw new CommandError(
      profile.status,
      `The agent ${printable(profile.agent)} does not name this WebID as the person it acts for, so it is not theirs (specification 1.3).`,
    );
  // The agent given, written as the profile writes addresses (a scheme
  // or host in capitals is the same address).
  const confirmed =
    confirmDefaultAgent === undefined
      ? undefined
      : URL.canParse(confirmDefaultAgent)
        ? new URL(confirmDefaultAgent).href
        : confirmDefaultAgent;
  if (confirmed !== undefined && confirmed !== profile.defaultAgent)
    throw new CommandError(
      "default-agent-mismatch",
      `The profile names ${printable(profile.defaultAgent)} as the default agent, not the one given.`,
    );
  return {
    person: profile.person,
    name: profile.name,
    defaultAgent: profile.defaultAgent,
    confirmed,
    storage: profile.storage,
  };
}

/** How `kp contact add` asks the owner, where someone can be asked. */
export interface ContactQuestions {
  /** The handle; the proposed one when nothing is typed, null if none. */
  handle: (proposed: string | null) => Promise<string | null>;
  /** Whether to add the contact under this handle. */
  confirm: (handle: string) => Promise<boolean>;
  /**
   * Whether the owner's agents read what the contact shares; `current`
   * is the answer to preselect (an entry exists or not).
   */
  readsFrom: (handle: string, current: boolean) => Promise<boolean>;
  /** The contact's Pod root; the proposed one when nothing is typed. */
  pod: (proposed: string | null) => Promise<string | null>;
  /** Whether to enter a Pod that answered 401 or 403, so was not checked. */
  enterUnchecked: (pod: string) => Promise<boolean>;
  /**
   * A contact whose profile names another default agent: remove the old
   * agent (preselected), replace it with the new one, or later.
   */
  agentChange?: (
    handle: string,
    agent: string,
    /** The agent the address book names; null for none. */
    old: string | null,
  ) => Promise<"remove" | "replace" | "later">;
}

/** What `kp contact add` does with the source list without a terminal. */
export interface ContactPodOptions {
  /** `--pod <url>`: enter this Pod, unchecked or not. */
  pod?: string;
  /** `--no-pod`: remove the contact's entry, if there is one. */
  noPod?: boolean;
  /** A fetch without sign-in, to check that the Pod is a Pod root. */
  publicFetch: typeof fetch;
}

/**
 * `kp contact add` after the profile is checked: the address book read,
 * the owner asked (or, without `ask`, a decision needed unless the agent
 * was given), the entry written.
 */
export async function contactAdd(
  ctx: OwnerCommandContext,
  shown: ShownContact,
  options: { handle?: string; removeOldAgent?: boolean } & ContactPodOptions,
  ask: ContactQuestions | undefined,
): Promise<CommandResult> {
  const result = await addToAddressBook(ctx, shown, options, ask);
  // Not added: nothing to read from.
  const { handle } = result.result as { handle?: unknown };
  if (typeof handle !== "string") return result;
  const pod = await podStep(ctx, shown, handle, options, ask);
  return { ...result, result: { ...result.result, pod } };
}

// Specification 1.5: a grant `granted` of the contact that lacks the
// agent, or names it while its ACL does not grant it. An ACL that cannot
// be read is left to the run that reports it.
async function replacementUnfinished(
  ctx: OwnerCommandContext,
  person: string,
  agent: string,
): Promise<boolean> {
  const record = await readSharingRecord(ctx.fetch, ctx.kp);
  if (record.status !== "ok") return false;
  for (const g of record.grants) {
    if (g.person !== person || g.state !== "granted") continue;
    if (!g.agents.includes(agent)) return true;
    const acl = await aclOf(ctx.fetch, {
      kp: ctx.kp,
      owner: ctx.owner,
      topic: g.topic,
    });
    if (!("status" in acl) && stillToGrant(acl, person, agent)) return true;
  }
  return false;
}

// The agents an earlier run left (`agentsLeft`), read before anything is
// written: a record that is lost or not valid stops the command.
async function agentsLeftOrStop(
  ctx: OwnerCommandContext,
  contact: { handle: string; person: string },
  agent: string | null,
): Promise<string[]> {
  const left = await agentsLeft(ctx.fetch, ctx, contact.person, agent);
  if (!("status" in left)) return left;
  ctx.report(`${contact.handle}'s default agent is not changed.`);
  throw stopError(left);
}

// Whether a grant `granted` names the agent and the ACL grants both.
async function readsAlready(
  ctx: OwnerCommandContext,
  topic: string,
  person: string,
  agent: string,
): Promise<boolean> {
  const record = await readSharingRecord(ctx.fetch, ctx.kp);
  if (
    record.status !== "ok" ||
    !record.grants.some(
      (g) =>
        g.topic === topic &&
        g.person === person &&
        g.state === "granted" &&
        g.agents.includes(agent),
    )
  )
    return false;
  const acl = await aclOf(ctx.fetch, { kp: ctx.kp, owner: ctx.owner, topic });
  return (
    !("status" in acl) &&
    acl.own !== null &&
    [person, agent].every((a) => acl.readers.includes(a))
  );
}

/**
 * `kp contact add <webid> --remove-old-agent` for a contact whose profile
 * names no agent that can be used (specification 1.5): removing needs
 * only the WebID. The source list is handled as `contactAdd` does, asking
 * nothing. Undefined when the WebID is no contact.
 */
export async function contactRemoveOldAgent(
  ctx: OwnerCommandContext,
  person: string,
  options: { handle?: string } & ContactPodOptions,
): Promise<CommandResult | undefined> {
  await placeReady(ctx.fetch, ctx.kp);
  const book = await readAddressBook(ctx.fetch, ctx.kp);
  if (book.status !== "ok") return undefined;
  const known = book.contacts.find((c) => c.person === person);
  if (known === undefined) return undefined;
  await agentsLeftOrStop(ctx, known, null);
  // The run completes a removal under way (specification 1.5), also
  // when the address book names no agent any more.
  await groupRun(ctx, { removal: true, exceptContact: known.person });
  const { handle } = known;
  if (options.handle !== undefined && options.handle !== handle)
    ctx.report(`--handle ${options.handle} was not used.`);
  const left = await agentsLeftOrStop(ctx, known, null);
  let done: CommandResult;
  if (known.defaultAgent === null && left.length === 0) {
    ctx.report(`${handle} has no default agent to remove.`);
    done = { result: { status: "exists", handle }, exit: 0 };
  } else {
    // Also for an agent the run could not take out: the command says so.
    const { changeDefaultAgent } = await import("./group-commands.js");
    done = await changeDefaultAgent(ctx, handle, null);
  }
  const shown = { person, storage: null };
  const pod = await podStep(ctx, shown, handle, options, undefined);
  return { ...done, result: { ...done.result, pod } };
}

// The first half of `kp contact add`: the address book.
async function addToAddressBook(
  ctx: OwnerCommandContext,
  shown: ShownContact,
  options: { handle?: string; removeOldAgent?: boolean },
  ask: ContactQuestions | undefined,
): Promise<CommandResult> {
  const { kp } = ctx;
  // Before anything is asked: a Pod not set up gets no address book.
  await placeReady(ctx.fetch, kp);
  const book = await readAddressBook(ctx.fetch, kp);
  if (book.status === "invalid")
    throw new CommandError(
      "address-book-invalid",
      "The address book is not in the form of specification 1.2; nothing is written.",
    );
  if (book.status !== "ok" && book.status !== "none")
    throw refusal(book.status, "The address book cannot be read.");
  const contacts = book.status === "ok" ? book.contacts : [];
  const known = contacts.find((c) => c.person === shown.person);
  const removing = options.removeOldAgent === true;
  const confirming = shown.confirmed === shown.defaultAgent;
  if (
    known !== undefined &&
    known.defaultAgent === shown.defaultAgent &&
    (removing || confirming) &&
    ((await agentsLeftOrStop(ctx, known, shown.defaultAgent)).length > 0 ||
      (confirming &&
        (await replacementUnfinished(ctx, known.person, shown.defaultAgent))))
  ) {
    // Specification 1.5: a replacement not finished (the address book
    // names the agent already) is completed by this command, from step 2;
    // `--remove-old-agent` only takes out the old agent it left.
    await groupRun(ctx, { removal: true, exceptContact: known.person });
    const { changeDefaultAgent } = await import("./group-commands.js");
    return changeDefaultAgent(ctx, known.handle, shown.defaultAgent, removing);
  }
  if (known !== undefined && known.defaultAgent === shown.defaultAgent) {
    ctx.report(
      `${known.handle} is a contact already${options.handle !== undefined && options.handle !== known.handle ? `; --handle ${options.handle} was not used` : ""}.`,
    );
    return { result: { status: "exists", handle: known.handle }, exit: 0 };
  }
  if (known !== undefined) {
    // Specification 1.5, "A changed default agent": without a terminal
    // `--confirm-default-agent` replaces and `--remove-old-agent`
    // removes; in a terminal the owner chooses, removing preselected.
    const choice = removing
      ? "remove"
      : confirming
        ? "replace"
        : ask?.agentChange === undefined
          ? "later"
          : await ask.agentChange(
              known.handle,
              shown.defaultAgent,
              known.defaultAgent,
            );
    if (choice === "later") {
      ctx.report(
        `${known.handle}'s profile names another default agent; it gets nothing new until you confirm it with kp contact add --confirm-default-agent, or remove the old one with --remove-old-agent.`,
      );
      return {
        result: { status: "default-agent-changed", handle: known.handle },
        exit: 0,
      };
    }
    await agentsLeftOrStop(ctx, known, null);
    await groupRun(ctx, { removal: true, exceptContact: known.person });
    const { changeDefaultAgent } = await import("./group-commands.js");
    return changeDefaultAgent(
      ctx,
      known.handle,
      choice === "replace" ? shown.defaultAgent : null,
    );
  }

  ctx.report(
    [
      shown.name ?? "(no name in the profile)",
      `WebID: ${printable(shown.person)}`,
      `Default agent: ${printable(shown.defaultAgent)} (its agent document names this WebID)`,
    ].join("\n"),
  );
  const proposed =
    options.handle ??
    proposeHandle(
      shown.name,
      contacts.map((c) => c.handle),
    );
  let handle = proposed;
  if (shown.confirmed === undefined) {
    // The command on a line of its own, nothing after it, so that it
    // can be pasted as it stands.
    if (ask === undefined)
      throw new CommandError(
        "decision-needed",
        `Check the default agent, then run:\n  kp contact add ${shellWord(shown.person)} --confirm-default-agent ${shellWord(shown.defaultAgent)} --handle ${
          // The proposal too, so that the owner sees the handle before
          // it is written and can give another (ADR-0073).
          proposed ?? "<handle>"
        }`,
        2,
        // What the terminal shows before it asks, so that the app's
        // page can show it and confirm with the same values.
        {
          name: shown.name ?? null,
          person: shown.person,
          defaultAgent: shown.defaultAgent,
          handle: proposed,
          // The Pod root to propose for the source list (`--pod`).
          pod: shown.storage,
        },
      );
    if (options.handle === undefined) {
      handle = await ask.handle(proposed);
      if (handle !== null && !isHandle(handle))
        throw new CommandError("usage", handleRule, 2);
    }
    if (handle !== null && !(await ask.confirm(handle))) {
      ctx.report("Nothing was added.");
      return { result: { status: "not-added" }, exit: 0 };
    }
  }
  // The agent given, and no handle from the name: asked where it can.
  if (handle === null && ask !== undefined) {
    handle = await ask.handle(null);
    if (handle !== null && !isHandle(handle))
      throw new CommandError("usage", handleRule, 2);
  }
  if (handle === null)
    throw new CommandError(
      "usage",
      "No handle could be made from the name; give one with --handle.",
      2,
    );
  const entry = {
    handle,
    name: shown.name,
    person: shown.person,
    defaultAgent: shown.defaultAgent,
  };
  const added = await addContact(ctx.fetch, { kp, contact: entry });
  if (added.status === "added") {
    ctx.report(`Added ${handle}.`);
    return { result: { status: "added", ...entry }, exit: 0 };
  }
  if (added.status === "exists") {
    ctx.report(`${added.handle} is a contact already.`);
    return { result: { status: "exists", handle: added.handle }, exit: 0 };
  }
  if (added.status === "handle-taken")
    throw new CommandError(
      "handle-taken",
      `Another contact has the handle ${added.handle}; give another with --handle.`,
    );
  if (added.status === "default-agent-changed") {
    ctx.report(
      `${added.handle}'s profile names another default agent; it gets nothing new.`,
    );
    return {
      result: { status: "default-agent-changed", handle: added.handle },
      exit: 0,
    };
  }
  if (added.reason === "pod-not-set-up")
    throw new CommandError(
      "pod-not-set-up",
      "The Pod is not set up for knowledge-pods. Run kp init first.",
    );
  if (added.reason === "address-book-invalid")
    throw new CommandError(
      "address-book-invalid",
      "The address book is not in the form of specification 1.2; nothing is written.",
    );
  if (added.reason === "changed-elsewhere")
    throw new CommandError(
      "changed-elsewhere",
      "Changed on another device; run the command again.",
    );
  if (added.reason === "not-confirmed")
    throw new CommandError(
      "not-confirmed",
      "The address book may have been written but could not be read back; run kp contact list to see.",
    );
  throw refusal(
    added.reason,
    `Nothing was added (${added.reason}); run kp contact add again.`,
    ` ${handle} may not have been added; run kp contact add again.`,
  );
}

const sourceMaybe =
  " The source list may have been written; run kp contact list to see.";

// Why an entry could not be written, for `contact-pod-invalid` and the
// stops of the source list.
function sourceStop(
  reason: string,
  added: string,
  // Said when the request that got no answer may have been the write.
  maybe = "",
): CommandError {
  if (reason === "sources-invalid")
    return new CommandError(
      "sources-invalid",
      `The source list is not in the form of specification 1.2; nothing is written to it.${added}`,
    );
  if (reason === "changed-elsewhere")
    return new CommandError(
      "changed-elsewhere",
      `The source list changed on another device; run the command again.${added}`,
    );
  if (reason === "not-confirmed" || reason === "no-version")
    return new CommandError(
      "not-confirmed",
      `The source list may have been written but could not be read back; run kp contact list to see.${added}`,
    );
  return refusal(
    reason,
    `The source list could not be written (${reason}).${added}`,
    `${added}${maybe}`,
  );
}

/**
 * The second half of `kp contact add` (ADR-0055; specification 1.5):
 * whether the owner's agents read what the contact shares, and from
 * which Pod. Asked where it can; without a terminal `--pod` is the yes
 * and the confirmation, `--no-pod` the no, and neither keeps what is
 * there. Returns the Pod entered for the contact afterwards, or null.
 */
async function podStep(
  ctx: OwnerCommandContext,
  shown: Pick<ShownContact, "person" | "storage">,
  handle: string,
  options: ContactPodOptions,
  ask: ContactQuestions | undefined,
): Promise<string | null> {
  const own = ownPodOf(ctx.owner, ctx.kp);
  const added = ` ${handle} is in the address book.`;
  const found = await sourcePods(ctx.fetch, ctx.kp, own);
  if (found.status === "unusable") throw sourceStop("sources-invalid", added);
  if (found.status === "unreadable") throw sourceStop(found.reason, added);
  const current = found.pods.get(shown.person) ?? null;
  // A new entry needs room; running the command again would not make
  // any, so the owner is told how to.
  const full = current === null && found.entries.length >= maxSourceEntries;
  const makeRoom = `remove another contact's Pod first (kp contact add <webid> --no-pod; kp contact remove <handle> removes the contact as well)`;
  const invalid = (pod: string, what: string) =>
    new CommandError(
      "contact-pod-invalid",
      `${printable(pod)} cannot be entered for ${handle}: ${what}. ${
        // The writer's reason first: the list may have filled up, and
        // the contact's entry gone, on another device meanwhile.
        full || what === sourceListFull
          ? `No Pod is entered; ${makeRoom}.`
          : current !== null
            ? `The entry ${printable(current)} stays as it is.`
            : `No Pod is entered; run kp contact add again to enter one.`
      }`,
    );

  let wanted: string | null;
  let confirmedUnchecked = false;
  if (options.noPod === true) wanted = null;
  else if (options.pod !== undefined) {
    wanted = options.pod;
    confirmedUnchecked = true;
  } else if (full) {
    // No Pod could be entered, so none is asked for (specification 1.5).
    ctx.report(
      `No Pod is entered for ${handle}, so your agents do not read what ${handle} shares: ${sourceListFull}; ${makeRoom} to enter one.`,
    );
    return null;
  } else if (ask !== undefined) {
    wanted = (await ask.readsFrom(handle, current !== null))
      ? await ask.pod(current ?? shown.storage)
      : null;
    if (wanted === null && current === null) {
      ctx.report(`Your agents do not read from ${handle}'s Pod.`);
      return null;
    }
  } else {
    ctx.report(
      current === null
        ? `No Pod is entered for ${handle}; your agents do not read what ${handle} shares (--pod <url> enters one).`
        : `${handle}'s Pod ${printable(current)} stays entered (--no-pod removes it).`,
    );
    return current;
  }

  if (wanted !== null) {
    // The rules first, so that no address they refuse is ever asked.
    if (full) throw invalid(wanted, sourceListFull);
    const others = found.entries.filter(
      (entry) => entry.owner !== shown.person,
    );
    const refused = checkSourceEntry(
      { owner: shown.person, pod: wanted, handle },
      own,
      others,
    );
    if (refused !== null) throw invalid(wanted, refused);
    const check = await checkContactPod(options.publicFetch, wanted);
    if (check.status === "invalid") throw invalid(wanted, check.reason);
    if (check.status === "not-checked") {
      if (!confirmedUnchecked && !(await ask!.enterUnchecked(wanted))) {
        ctx.report(
          current === null
            ? "No Pod was entered."
            : `The entry ${printable(current)} stays as it is.`,
        );
        return current;
      }
      ctx.report(
        `${printable(wanted)} answers only after sign-in, so it was not checked to be a Pod root.`,
      );
    }
  }

  // The handle goes into the entry, so that `recall` names the contact
  // by it (ADR-0073).
  const written = await setSourceEntry(ctx.fetch, {
    kp: ctx.kp,
    own,
    owner: shown.person,
    pod: wanted,
    handle,
  });
  if (written.status === "refused") throw invalid(wanted!, written.reason);
  if (written.status === "stopped")
    throw sourceStop(written.reason, added, sourceMaybe);
  if (wanted === null)
    ctx.report(
      written.status === "written"
        ? `Your agents no longer read from ${handle}'s Pod.`
        : `Your agents do not read from ${handle}'s Pod.`,
    );
  else
    ctx.report(
      written.status === "written"
        ? `Your agents read what ${handle} shares from ${printable(wanted)}.`
        : `${printable(wanted)} is entered for ${handle} already.`,
    );
  return wanted;
}

/**
 * `kp contact list`: handle, name, WebID and default agent of every
 * contact, and the Pod the owner's agents read from (ADR-0055; roles
 * come after the prototype).
 */
export async function contactList(
  ctx: OwnerCommandContext,
): Promise<CommandResult> {
  await placeReady(ctx.fetch, ctx.kp);
  const book = await readAddressBook(ctx.fetch, ctx.kp);
  if (book.status === "invalid")
    throw new CommandError(
      "address-book-invalid",
      "The address book is not in the form of specification 1.2.",
    );
  if (book.status !== "ok" && book.status !== "none")
    throw refusal(book.status, "The address book cannot be read.");
  const found = await sourcePods(
    ctx.fetch,
    ctx.kp,
    ownPodOf(ctx.owner, ctx.kp),
  );
  if (found.status === "unusable")
    throw new CommandError(
      "sources-invalid",
      "The source list is not in the form of specification 1.2.",
    );
  if (found.status === "unreadable")
    throw refusal(found.reason, "The source list cannot be read.");
  const contacts = (book.status === "ok" ? book.contacts : []).map((c) => ({
    ...c,
    pod: found.pods.get(c.person) ?? null,
  }));
  return { result: { contacts }, exit: 0 };
}

// ------------------------------------------------- sharing (task 4.1)

// The stop reasons of the owner tool's sharing as codes of the Errors
// table (specification 1.5); a refusal of the Pod is a server that did
// not answer, or any other failure.
const sharingCodes = new Set([
  "shared-list-busy",
  "changed-elsewhere",
  "not-confirmed",
  "review-unfinished",
  "replacement-unfinished",
  "record-invalid",
  "record-missing",
  "list-invalid",
  "acl-invalid",
  "not-an-item",
  "target-exists",
  "review-changed",
  "individual-block-differs",
  "withdraw-failed",
  "removal-not-finished",
  "grant-invalid",
  "topic-unknown",
  "topic-folder-missing",
  "agent-of-another-grant",
  "no-version",
  "removes-owner",
  "group-unknown",
  "group-invalid",
  "default-agent-changed",
  "contact-profile-unreadable",
  "contact-unknown",
  "readers-not-known",
]);

// The messages of the Errors table (specification 1.5) for the stops of
// sharing and items.
const stopMessages: Record<string, string> = {
  "record-invalid":
    "The sharing record is not in the form of specification 1.2; nothing is granted.",
  "record-missing":
    "The sharing record is missing while topics have readers; nothing is granted until it is put right.",
  "list-invalid":
    "The list of shared topics is not in the form of specification 1.2.",
  "acl-invalid":
    "An ACL the command needs (of a topic, or of memory/) cannot be read; nothing is written.",
  "not-an-item":
    "The topic holds something that is no item; nothing is granted until it is moved or deleted.",
  "target-exists":
    "Something else lies where the item would go; nothing is overwritten.",
  "review-changed":
    "The topic or the grant changed while the review asked; run kp share add again.",
  "individual-block-differs":
    "The topic's ACL grants more than reading where the contact would go; nothing is granted.",
  "removal-not-finished":
    "A removal of this contact from the topic is not finished; run kp share remove first.",
  "topic-unknown":
    "The item's topic is not on your topic list, or is being renamed. See kp topic list.",
  "topic-folder-missing":
    "The item's topic has no container. Run kp init to set the Pod up again.",
  "shared-list-busy":
    "The sharing record or the list of shared topics kept changing; run the command again.",
  "changed-elsewhere": "Changed on another device; run the command again.",
  "not-confirmed":
    "It may have been written but could not be read back; run the command again.",
  "replacement-unfinished":
    "The contact's new default agent is not in effect; run kp contact add with --confirm-default-agent.",
  "grant-invalid": "A grant in the sharing record names you as its contact.",
  "agent-of-another-grant":
    "Another contact who reads this topic has the same agent; nothing is granted, since removing either would take that agent from both.",
  "no-version":
    "A document came without a version, so nothing was changed on it; run the command again.",
  "removes-owner":
    "The change would take you out of the topic's ACL, and then nobody could change it again; nothing is written.",
  "group-unknown": "No such group. Create it with kp group add.",
  "group-invalid":
    'The group is not valid; topics it reads show "shared, readers not known" and it gets nothing new until it is put right. See kp group list.',
  "default-agent-changed":
    "A member's profile names another default agent; it gets nothing until you confirm it with kp contact add; removing the old one is preselected.",
  "contact-profile-unreadable":
    "A member's profile cannot be read; they get nothing new until it can be.",
  "contact-unknown": "No such contact. Enter them with kp contact add <webid>.",
};

// Stops the table has no code for, with their cause; running the
// command again would not help.
const failedMessages: Record<string, string> = {
  "no-acl":
    "The server's ACL for the topic is not the topic's own, so the owner tool cannot write it; nothing is written.",
  "topics-invalid":
    "Your topic list is not in the form of specification 1.2; nothing is changed.",
  "privacy-invalid":
    "privacy.md is not valid (ADR-0024), so always_ask cannot be changed; correct it first. Nothing is changed.",
};

export function stopError(stop: ShareStop, retry?: string): CommandError {
  const error = stopErrorOf(stop, retry);
  const extra = {
    ...error.extra,
    ...(stop.stayReleased === undefined
      ? {}
      : { stayReleased: stop.stayReleased }),
  };
  // The second look stopped after the owner's answers (specification
  // 1.5): the items not kept private yet. Recorded, they move with the
  // next addition of the topic or the removal of this grant (ADR-0077);
  // not recorded, the grant still owes the look, which only a terminal
  // asks.
  const left = stop.notKeptPrivate ?? [];
  if (left.length === 0)
    return stop.stayReleased === undefined
      ? error
      : new CommandError(error.code, error.message, error.exit, extra);
  const ids = left.join(", ");
  const next = stop.reason.startsWith("withdraw-failed")
    ? `The contact may read ${ids} now: kp item keep-private <id> moves each at once.`
    : stop.recorded === true
      ? `Your keep private for ${ids} is recorded: the next kp share add of this topic, or kp share remove of this contact, moves them before anyone else is given it, or kp item keep-private <id> moves each now.`
      : `Your keep private for ${ids} could not be recorded: kp item keep-private <id> declines each now, or kp share add for the same contact in a terminal asks again.`;
  return new CommandError(error.code, `${error.message} ${next}`, error.exit, {
    ...extra,
    notKeptPrivate: left,
  });
}

function stopErrorOf(stop: ShareStop, retry?: string): CommandError {
  const reason = stop.reason.split(" ")[0] ?? stop.reason;
  // A missing topic list or list of shared topics: kp init did not
  // finish, though /knowledge-pods/ may be there.
  if (
    reason === "list-none" ||
    (stop.at === "topics" && reason === "not-found")
  )
    return new CommandError(
      "pod-not-set-up",
      "The Pod is not fully set up. Run `kp init`.",
    );
  if (reason === "review-unfinished")
    return new CommandError(
      reason,
      `The reader reads already; the review before the first reader is not finished. Run ${retry ?? "the command"} in a terminal.`,
      2,
    );
  if (reason === "withdraw-failed")
    return new CommandError(
      reason,
      "What arrived during the review could not be moved away, and the reader could not be taken out of the ACL again: the reader may read it. Run the command again.",
    );
  // An ACL that is no Turtle the owner tool can read (specification
  // 1.5, Errors: "cannot be read as Turtle"). It may be the ACL of
  // another topic or of memory/, so no topic is named.
  if (reason === "not-turtle")
    return new CommandError("acl-invalid", stopMessages["acl-invalid"] ?? "");
  const other =
    failedMessages[reason] ??
    `Stopped at ${stop.at} (${printable(stop.reason)}); run the command again once that is resolved.`;
  return sharingCodes.has(reason)
    ? new CommandError(reason, stopMessages[reason] ?? other)
    : refusal(reason, other, ` Stopped at ${printable(stop.at)}.`);
}

// What the run completed or found before the command's own change
// (specification 1.5, "Any run"), as reports.
export function reportAnyRun(
  ctx: OwnerCommandContext,
  done: StoppedDone | ShareStop,
  handles: Map<string, string>,
): void {
  const who = (person: string) => handles.get(person) ?? printable(person);
  const again = (topic: string, person: string) =>
    handles.has(person)
      ? `kp share add ${topic} --contact ${who(person)} --every-role`
      : "kp share add";
  if (done.status === "stopped") {
    ctx.report(
      `Unfinished changes could not be checked (${printable(done.reason)}).`,
    );
    return;
  }
  if (done.recordUnusable)
    ctx.report(
      "The sharing record cannot be used; removals go on from the ACLs, and readers are not known.",
    );
  if (done.completed > 0)
    ctx.report(`Completed ${done.completed.toString()} unfinished changes.`);
  for (const g of done.reviewUnfinished)
    ctx.report(
      `${who(g.person)} reads ${g.topic}; its review before the first reader is not finished. Run ${again(g.topic, g.person)} in a terminal.`,
    );
  for (const g of done.additionUnfinished)
    ctx.report(
      `Sharing ${g.topic} with ${who(g.person)} is not in effect; run ${again(g.topic, g.person)}, or kp share remove.`,
    );
  for (const g of done.stops)
    ctx.report(
      `Could not complete the change of ${g.topic} for ${who(g.person)} (${printable(g.stop.reason)}).`,
    );
  for (const agent of done.agentNotChecked)
    ctx.report(`The agent ${printable(agent)} could not be checked.`);
}

// The handles of the address book by WebID, for the reports; empty when
// it cannot be read.
export async function handlesOf(
  ctx: OwnerCommandContext,
): Promise<Map<string, string>> {
  const book = await readAddressBook(ctx.fetch, ctx.kp);
  return new Map(
    book.status === "ok" ? book.contacts.map((c) => [c.person, c.handle]) : [],
  );
}

/** What a command's comparison of groups leaves out or asks. */
export interface GroupRunOptions {
  /** The contact whose default agent the command itself changes. */
  exceptContact?: string;
  /** The group grants the command itself changes. */
  exceptGrants?: { topic: string; group: string }[];
  /** The members the command itself adds or removes. */
  exceptMembers?: { group: string; person: string }[];
  /** Asks about a member addition not in effect (a terminal). */
  ask?: (group: string, person: string, topics: string[]) => Promise<boolean>;
  /** Checks a member's profile before a yes completes their addition. */
  checkProfile?: ProfileCheck;
  /** The review a yes runs where the member is a first reader. */
  review?: ReviewQuestions;
  /**
   * A command that only removes: a member addition not in effect is
   * reported and does not stop it (no question stops a removal).
   */
  removal?: boolean;
}

/** How a command asks about readers, where someone can be asked. */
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

/**
 * The questions of the comparison about a member addition not in effect
 * (specification 1.5, "Global rules"): whether to complete it, the check
 * of the member's profile, and the review a yes runs where the member is
 * a first reader, with the readers named by handle. A command that runs
 * `groupRun` without `removal` passes them: without them it stops at such
 * an addition instead of asking.
 */
export function memberQuestions(
  ctx: OwnerCommandContext,
  ask: GroupQuestions,
): Pick<GroupRunOptions, "ask" | "checkProfile" | "review"> {
  const named = async (readers: string[]) => {
    const handles = await handlesOf(ctx);
    return spoken(readers.map((w) => handles.get(w) ?? printable(w)).sort());
  };
  const decide = ask.decide;
  return {
    ...(ask.ask === undefined ? {} : { ask: ask.ask }),
    ...(ask.checkProfile === undefined
      ? {}
      : { checkProfile: ask.checkProfile }),
    review: {
      recheck: async (items, readers, known) =>
        askSecondLook(ctx, items, await named(readers), known, ask.recheck),
      ...(decide === undefined
        ? {}
        : {
            decide: async (items: ReviewItem[], readers: string[]) =>
              decide(items, await named(readers)),
          }),
    },
  };
}

/**
 * The comparison of every run for groups (specification 1.5, "How an
 * entry is kept, for groups"), reported as the Errors table says. A
 * member addition not in effect that nobody can be asked about stops a
 * command that is no removal with `addition-unfinished`, exit 2.
 */
export async function groupRun(
  ctx: OwnerCommandContext,
  options: GroupRunOptions = {},
): Promise<GroupRunDone & { agentsNotInEffect: string[] }> {
  const done = await compareGroups(ctx.fetch, {
    kp: ctx.kp,
    owner: ctx.owner,
    ...options,
  });
  const handles = await handlesOf(ctx);
  const who = (person: string) => handles.get(person) ?? printable(person);
  const why = (problem: string) =>
    problem === "unreadable"
      ? "its document cannot be read"
      : problem === "name-taken"
        ? "two groups have its name"
        : "its document is not valid";
  for (const g of done.invalid)
    ctx.report(
      `The group ${g.id} is not valid (${why(g.problem)}); topics it reads show "shared, readers not known" and it gets nothing new until it is put right.`,
    );
  if (done.recordUnusable)
    ctx.report(
      "The sharing record cannot be used; group blocks stay as they are, and readers are not known.",
    );
  if (done.completed > 0)
    ctx.report(
      `Completed ${done.completed.toString()} unfinished changes of groups.`,
    );
  for (const g of done.additionUnfinished)
    ctx.report(
      `Sharing ${g.topic} with ${g.group} is not in effect; run kp share add ${g.topic} --group ${g.group}, or kp share remove.`,
    );
  for (const b of done.blocksRemoved)
    ctx.report(
      `${b.topic}'s ACL granted a group the sharing record holds no grant of; the block was taken out, and the question now says "shared, readers not known".`,
    );
  for (const topic of done.repaired)
    ctx.report(
      `${topic} could be read while it was off the list of shared topics; it is on it again, and items written meanwhile may have been readable.`,
    );
  for (const s of done.stops)
    ctx.report(
      `Could not complete a change${s.group === undefined ? "" : ` of ${s.group}`}${s.topic === undefined ? "" : ` for ${s.topic}`} (${printable(s.stop.reason)}).`,
    );
  for (const topic of done.notKnown)
    ctx.report(
      `${topic}'s ACL lets someone read whom the sharing record does not hold; the question now says "shared, readers not known".`,
    );
  await compareSources(ctx);
  // While the sharing record cannot be used, a change of an agent would
  // write the address book and not the grants: the run only reports.
  const agentsNotInEffect = await compareProfiles(
    ctx,
    options.removal === true || done.recordUnusable,
    options.exceptContact,
  );
  const open = done.additionsNotInEffect;
  if (open.length === 0) return { ...done, agentsNotInEffect };
  const record = await readSharingRecord(ctx.fetch, ctx.kp);
  const ofGroup = (group: string) =>
    record.status === "ok"
      ? new Set(
          record.groupGrants
            .filter((g) => g.group === group && g.state !== "removing")
            .map((g) => g.topic),
        ).size
      : 0;
  const lines = open.map(
    (a) =>
      `Addition of ${who(a.person)} to ${a.group} not in effect in ${a.topics.length.toString()} of ${Math.max(ofGroup(a.group), a.topics.length).toString()} topics. ${a.renamePending === true ? "A rename of one of them is not finished; kp sync completes it once it can, and then asks about the addition. Until then run" : `Run kp group member add ${a.group} ${who(a.person)} --every-role to complete it, or`} kp group member remove ${a.group} ${who(a.person)} to take it back.`,
  );
  if (options.removal === true) {
    for (const line of lines) ctx.report(line);
    return { ...done, agentsNotInEffect };
  }
  throw new CommandError("addition-unfinished", lines.join("\n"), 2, {
    notInEffect: open.map((a) => ({
      group: a.group,
      person: a.person,
      topics: a.topics,
    })),
    // A change of a default agent the owner answered in this run that
    // is not in effect is not lost with the exit 2.
    ...(agentsNotInEffect.length > 0 ? { agentsNotInEffect } : {}),
  });
}

// The source list compared with the address book (ADR-0055): an entry
// whose WebID is no contact is reported and removed. An address book that
// cannot be read, or a source list that is not valid, changes nothing.
async function compareSources(ctx: OwnerCommandContext): Promise<void> {
  // The source list before the address book: `kp contact add` writes the
  // address book first, so every entry read here has its contact in the
  // address book read after it, also when another device adds one now.
  const own = ownPodOf(ctx.owner, ctx.kp);
  const found = await sourcePods(ctx.fetch, ctx.kp, own);
  if (found.status === "unusable") {
    ctx.report(
      "The source list is not in the form of specification 1.2; nothing is written to it.",
    );
    return;
  }
  if (found.status !== "ok") return;
  const book = await readAddressBook(ctx.fetch, ctx.kp);
  // Missing while the source list has entries: lost, not empty, and the
  // Pods the owner chose to read from would go with it.
  if (book.status === "none" && found.entries.length > 0)
    ctx.report("The address book is missing; the source list stays as it is.");
  if (book.status !== "ok") return;
  const contacts = new Set(book.contacts.map((c) => c.person));
  for (const entry of found.entries) {
    if (contacts.has(entry.owner)) continue;
    const removed = await setSourceEntry(ctx.fetch, {
      kp: ctx.kp,
      own,
      owner: entry.owner,
      pod: null,
    });
    ctx.report(
      removed.status === "written" || removed.status === "unchanged"
        ? `The source list named ${printable(entry.owner)}, who is no contact; the entry was removed.`
        : `The source list names ${printable(entry.owner)}, who is no contact; the entry could not be removed (${printable(removed.reason)}).`,
    );
  }
}

// Each contact's default agent compared with the profile and the agent
// document, both ways (specification 1.5, "A changed default agent"),
// read without sign-in (specification 1.3). A change is reported and
// gets nothing new; in a terminal the owner chooses, except in a command
// that only removes, which no question may hold up.
async function compareProfiles(
  ctx: OwnerCommandContext,
  removal: boolean,
  except: string | undefined,
): Promise<string[]> {
  const notInEffect: string[] = [];
  const book = await readAddressBook(ctx.fetch, ctx.kp);
  if (book.status !== "ok") return notInEffect;
  const contacts = book.contacts.filter((c) => c.person !== except);
  // Read side by side: a server that does not answer holds the run up
  // once, not once per contact.
  const profiles = await Promise.all(
    contacts.map((c) =>
      readContactProfile(globalThis.fetch, c.person).catch(() => ({
        status: "contact-profile-unreadable" as const,
      })),
    ),
  );
  for (const [i, contact] of contacts.entries()) {
    const profile = profiles[i] ?? { status: "contact-profile-unreadable" };
    const handle = contact.handle;
    // An agent document whose server does not answer may only be out of
    // reach for a moment: reported, never answered by removing the agent.
    if (
      profile.status === "contact-profile-unreadable" ||
      (profile.status === "agent-not-theirs" && !profile.answered)
    ) {
      ctx.report(
        profile.status === "agent-not-theirs"
          ? `${handle}'s default agent cannot be checked (its agent document cannot be read); ${handle} gets nothing new until it can.`
          : `${handle}'s profile cannot be read; ${handle} gets nothing new until it can.`,
      );
      continue;
    }
    // Two agents at once are mostly a contact changing agents midway:
    // reported, never answered by removing the old one (specification
    // 1.5, Errors).
    if (profile.status === "default-agent-unclear") {
      ctx.report(
        `${handle}'s profile names more than one default agent, or one whose address is not accepted; ${handle} gets nothing new until it names one.`,
      );
      continue;
    }
    // Another agent than the address book's, whose document does not name
    // the contact: nothing to confirm, and the old agent is not the one
    // in question (`kp contact add` refuses it as well).
    if (
      profile.status === "agent-not-theirs" &&
      profile.agent !== contact.defaultAgent
    ) {
      ctx.report(
        `${handle}'s profile names another default agent, whose agent document does not name ${handle}; it gets nothing until that is put right.`,
      );
      continue;
    }
    // An agent whose document is gone or names someone else no longer
    // acts for the contact (ADR-0009): the owner is asked, keeping it
    // preselected, since only the owner can tell a lasting change.
    const gone = profile.status === "agent-not-theirs";
    const named = profile.status === "ok" ? profile.defaultAgent : null;
    if (!gone && named === contact.defaultAgent) continue;
    ctx.report(
      gone
        ? `${handle}'s default agent no longer acts for ${handle} (its agent document is gone or names someone else); it gets nothing new, and keeping it until you decide is preselected; without a terminal, remove it with kp contact add --remove-old-agent.`
        : contact.defaultAgent === null
          ? `${handle}'s profile names a default agent, and the address book names none; it gets nothing until you confirm it with kp contact add.`
          : named === null
            ? `${handle}'s profile names no default agent that can be used; ${handle} gets nothing new, and removing the old one with kp contact add is preselected.`
            : `${handle}'s profile names another default agent; it gets nothing until you confirm it with kp contact add; removing the old one is preselected.`,
    );
    if (removal || ctx.askDefaultAgent === undefined) continue;
    const choice = await ctx.askDefaultAgent(
      handle,
      named,
      contact.defaultAgent,
      gone,
    );
    if (
      choice === "later" ||
      (choice === "replace" && named === null) ||
      (choice === "remove" && contact.defaultAgent === null)
    )
      continue;
    const { changeDefaultAgent } = await import("./group-commands.js");
    try {
      const changed = await changeDefaultAgent(
        ctx,
        handle,
        choice === "replace" ? named : null,
      );
      if (changed.exit === 3) notInEffect.push(handle);
    } catch (error) {
      // A stop leaves the change for the next run; every other command
      // goes on (specification 1.5, "A changed default agent").
      if (!(error instanceof CommandError)) throw error;
      ctx.report(
        `The change of ${handle}'s default agent stopped: ${error.message}`,
      );
      notInEffect.push(handle);
    }
  }
  return notInEffect;
}

// The topic and the contact a sharing command names, signed in as the
// owner; refused before anything is changed.
async function shareTarget(
  ctx: OwnerCommandContext,
  topic: string,
  handle: string,
  forRemoval: boolean,
): Promise<{ person: string; agents: string[] }> {
  // Checked before anything is printed: neither is repeated unchecked.
  if (!isHandle(topic))
    throw new CommandError(
      "usage",
      "A topic has the characters of a topic.",
      2,
    );
  if (!isHandle(handle))
    throw new CommandError(
      "usage",
      "A handle has the characters of a topic.",
      2,
    );
  // A removal needs no topic list: no question ever stops a removal
  // (specification 1.5, "Any run").
  if (!forRemoval) {
    const known = await isOwnersTopic(ctx.fetch, ctx.kp, topic);
    if (typeof known !== "boolean") throw stopError(known);
    if (!known)
      throw new CommandError(
        "topic-unknown",
        `No topic ${topic}. See kp topic list.`,
      );
  }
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
    throw refusal(found.status, "The address book cannot be read.");
  const agents =
    found.contact.defaultAgent === null ? [] : [found.contact.defaultAgent];
  // A hand edit can make a contact name the owner; the owner is no
  // reader of their own Pod (specification 1.2, invariant 2).
  const same = (a: string) =>
    URL.canParse(a) && new URL(a).href === new URL(ctx.owner).href;
  if ([found.contact.person, ...agents].some(same))
    throw new CommandError(
      "contact-is-owner",
      `The address book names your own WebID for ${handle}; nothing is shared or removed. Correct the entry in owner/contacts.ttl, or enter the person under another handle with kp contact add --handle.`,
    );
  return { person: found.contact.person, agents };
}

// ------------------------------------------------------------ topics

/** Whether a value is a topic identifier (specification 1.2). */
export function checkTopicIdentifier(topic: string): string {
  if (!isTopicIdentifier(topic))
    throw new CommandError(
      "usage",
      "A topic identifier has 1 to 40 characters, a to z, 0 to 9 and -, starts with a letter, and is not private.",
      2,
    );
  return topic;
}

/** Whether a value is a contact's handle. */
export function checkHandle(handle: string): string {
  if (!isHandle(handle))
    throw new CommandError(
      "usage",
      "A handle has the characters of a topic.",
      2,
    );
  return handle;
}

/** `kp topic add <id> [--label <text>]` (specification 1.5). */
export async function topicAddCommand(
  ctx: OwnerCommandContext,
  topic: string,
  label: string | null,
): Promise<CommandResult> {
  checkTopicIdentifier(topic);
  await placeReady(ctx.fetch, ctx.kp);
  const added = await addTopic(ctx.fetch, { kp: ctx.kp, topic, label });
  if (added.status === "stopped") throw stopError(added);
  if (added.status === "exists")
    throw new CommandError(
      "topic-exists",
      `There is a topic ${topic} already. See kp topic list.`,
    );
  ctx.report(`Added the topic ${topic}.`);
  return {
    result: { status: "added", topic, label: label ?? topic },
    exit: 0,
  };
}

/**
 * `kp topic remove <id>` (specification 1.5): any run first, then the
 * removal of an empty topic, its grants first.
 */
export async function topicRemoveCommand(
  ctx: OwnerCommandContext,
  topic: string,
): Promise<CommandResult> {
  checkTopicIdentifier(topic);
  await placeReady(ctx.fetch, ctx.kp);
  reportAnyRun(
    ctx,
    await completeStopped(ctx.fetch, {
      kp: ctx.kp,
      owner: ctx.owner,
      except: [],
    }),
    await handlesOf(ctx),
  );
  await groupRun(ctx, { removal: true });
  await completeRenames(ctx);
  await refusePendingRename(ctx, topic);
  const removed = await removeTopic(ctx.fetch, {
    kp: ctx.kp,
    owner: ctx.owner,
    topic,
  });
  if (removed.status === "stopped") throw stopError(removed);
  if (removed.status === "topic-unknown")
    throw new CommandError(
      "topic-unknown",
      `No topic ${topic}. See kp topic list.`,
    );
  if (removed.status === "topic-not-empty") {
    const n = removed.members;
    throw new CommandError(
      "topic-not-empty",
      `${topic} holds ${n.toString()} item${n === 1 ? "" : "s"}. Move them with kp item move <id> <topic> or delete them with kp item delete <id> first.`,
    );
  }
  ctx.report(`Removed the topic ${topic}.`);
  return { result: { status: "removed", topic }, exit: 0 };
}

/**
 * The renames the topic list records as pending, completed forward
 * (ADR-0041): part of the any run of every command that changes access
 * (Lukas, 2026-12-05), `except` the one the command itself renames.
 */
export async function completeRenames(
  ctx: OwnerCommandContext,
  except?: string,
): Promise<void> {
  const done = await completePendingRenames(ctx.fetch, {
    kp: ctx.kp,
    owner: ctx.owner,
    ...(except === undefined ? {} : { except }),
  });
  if (!Array.isArray(done)) {
    ctx.report(
      `Pending renames could not be checked (${printable(done.reason)}).`,
    );
    return;
  }
  for (const r of done)
    ctx.report(
      r.stop === null
        ? `Completed the rename of ${r.from} to ${r.to}.`
        : `The rename of ${r.from} to ${r.to} is not finished (${printable(r.stop.reason)}); it is completed on the next run.`,
    );
}

// ----------------------------------------------------------- privacy

// privacy.md as it is, with its version and the identifiers of the
// topic list it is checked against (ADR-0024).
async function privacyFile(
  ctx: OwnerCommandContext,
): Promise<{ content: string; version: string; topics: string[] }> {
  const got = await read(ctx.fetch, `${ctx.kp}settings/privacy.md`);
  if (got.status === "not-found")
    throw new CommandError(
      "pod-not-set-up",
      "There is no privacy.md. Run `kp init`.",
    );
  if (got.status !== "ok")
    throw refusal(got.status, "privacy.md cannot be read.");
  if (got.etag === null)
    throw stopError(stopped("privacy", { status: "no-version" }));
  const listed = await readTopicList(ctx.fetch, ctx.kp);
  if ("status" in listed) throw stopError(listed);
  return {
    content: got.body,
    version: got.etag,
    topics: listed.topics.map((t) => t.identifier),
  };
}

const invalidPrivacy = (line: number | null, problem: string) =>
  new CommandError(
    "privacy-invalid",
    `privacy.md${line === null ? "" : ` line ${line.toString()}`}: ${problem}; nothing is written.`,
    1,
    { line },
  );

// Writes privacy.md on the version read and reads it back.
async function savePrivacy(
  ctx: OwnerCommandContext,
  body: string,
  version: string,
): Promise<void> {
  const url = `${ctx.kp}settings/privacy.md`;
  const written = await write(ctx.fetch, url, body, {
    contentType: "text/markdown",
    ifMatch: version,
  });
  if (written.status === "changed-elsewhere")
    throw new CommandError(
      "changed-elsewhere",
      "privacy.md changed on another device; nothing is written. Run the command again.",
    );
  if (written.status !== "written")
    throw refusal(
      written.status,
      "privacy.md could not be written.",
      " privacy.md may have been written; run kp privacy show to see.",
    );
  const back = await read(ctx.fetch, url);
  if (back.status !== "ok" || back.body !== body)
    throw new CommandError(
      "not-confirmed",
      "privacy.md may have been written but could not be read back; run kp privacy show to see.",
    );
}

/**
 * `kp privacy show` (specification 1.5): the file, its version (for
 * `privacy edit` in the app) and what is wrong with it, if anything.
 */
export async function privacyShow(
  ctx: OwnerCommandContext,
): Promise<CommandResult> {
  await placeReady(ctx.fetch, ctx.kp);
  const file = await privacyFile(ctx);
  const checked = checkPrivacy(file.content, file.topics);
  return {
    result: {
      content: file.content,
      version: file.version,
      valid: checked.status === "ok",
      ...(checked.status === "invalid"
        ? { problem: { line: checked.line, message: checked.problem } }
        : {}),
    },
    exit: 0,
  };
}

/**
 * `kp privacy edit` (ADR-0024): writes `content` on `version`, the one
 * it was edited from, only if it is valid; an invalid file is refused
 * with `privacy-invalid`, naming the line. The review of ADR-0010 that
 * should follow is not built in the prototype, and it says so (Lukas,
 * 2026-12-05).
 */
export async function privacyWrite(
  ctx: OwnerCommandContext,
  content: string,
  version: string,
): Promise<CommandResult> {
  await placeReady(ctx.fetch, ctx.kp);
  const file = await privacyFile(ctx);
  if (file.version !== version)
    throw new CommandError(
      "changed-elsewhere",
      "privacy.md changed since it was opened; nothing is written. Open it again.",
    );
  const checked = checkPrivacy(content, file.topics);
  if (checked.status === "invalid")
    throw invalidPrivacy(checked.line, checked.problem);
  if (content === file.content)
    return { result: { status: "unchanged" }, exit: 0 };
  await savePrivacy(ctx, content, version);
  ctx.report(
    "Saved privacy.md. Proposals for groups and readers from it (the review of ADR-0010) come after the prototype.",
  );
  return { result: { status: "written" }, exit: 0 };
}

/** `kp privacy ask add|remove <topic>`: changes `always_ask` (ADR-0024). */
export async function privacyAskCommand(
  ctx: OwnerCommandContext,
  change: "add" | "remove",
  topic: string,
): Promise<CommandResult> {
  checkTopicIdentifier(topic);
  await placeReady(ctx.fetch, ctx.kp);
  const file = await privacyFile(ctx);
  const listed = await readTopicList(ctx.fetch, ctx.kp);
  if ("status" in listed) throw stopError(listed);
  const entry = listed.topics.find((t) => t.identifier === topic);
  if (entry === undefined || (change === "add" && entry.renamed))
    throw new CommandError(
      "topic-unknown",
      `No topic ${topic}. See kp topic list.`,
    );
  const checked = checkPrivacy(file.content, file.topics);
  if (checked.status === "invalid")
    throw invalidPrivacy(checked.line, checked.problem);
  const has = checked.alwaysAsk.includes(topic);
  if (has === (change === "add"))
    return {
      result: { status: "unchanged", topic, alwaysAsk: checked.alwaysAsk },
      exit: 0,
    };
  const next =
    change === "add"
      ? [...checked.alwaysAsk, topic]
      : checked.alwaysAsk.filter((t) => t !== topic);
  const body = withAlwaysAsk(file.content, file.topics, next);
  if (body === null) throw invalidPrivacy(null, "always_ask cannot be set");
  await savePrivacy(ctx, body, file.version);
  ctx.report(
    change === "add"
      ? `Items of ${topic} now always wait for your confirmation once it has readers.`
      : `Items of ${topic} no longer always wait for your confirmation.`,
  );
  return {
    result: {
      status: change === "add" ? "added" : "removed",
      topic,
      alwaysAsk: next,
    },
    exit: 0,
  };
}

/**
 * The threshold as the owner writes it: a decimal strictly between 0
 * and 1, with a point (0.7, not 0,7).
 */
export function checkThreshold(value: string): number {
  const n = /^0?\.\d+$/.test(value) ? Number(value) : NaN;
  if (!(n > 0 && n < 1))
    throw new CommandError(
      "usage",
      "The threshold is a number strictly between 0 and 1, written like 0.7.",
      2,
    );
  return n;
}

/** `kp privacy threshold <number>`: changes `confidence_threshold`. */
export async function privacyThresholdCommand(
  ctx: OwnerCommandContext,
  value: string,
): Promise<CommandResult> {
  const threshold = checkThreshold(value);
  await placeReady(ctx.fetch, ctx.kp);
  const file = await privacyFile(ctx);
  const checked = checkPrivacy(file.content, file.topics);
  if (checked.status === "invalid")
    throw invalidPrivacy(checked.line, checked.problem);
  if (checked.confidenceThreshold === threshold)
    return { result: { status: "unchanged", threshold }, exit: 0 };
  const body = withThreshold(file.content, file.topics, threshold);
  if (body === null)
    throw invalidPrivacy(null, "confidence_threshold cannot be set");
  await savePrivacy(ctx, body, file.version);
  ctx.report(`The confidence threshold is ${threshold.toString()}.`);
  return { result: { status: "changed", threshold }, exit: 0 };
}

/**
 * Refuses a change of `topic` while a rename of it, or to it, is not
 * completed (a removal of a reader excepted, which takes both names).
 */
export async function refusePendingRename(
  ctx: OwnerCommandContext,
  topic: string,
  same?: { from: string; to: string },
): Promise<void> {
  const pending = await pendingRenameOf(ctx.fetch, ctx.kp, topic);
  if (pending === null) return;
  if ("status" in pending) throw stopError(pending);
  if (
    same !== undefined &&
    pending.from === same.from &&
    pending.to === same.to
  )
    return;
  throw new CommandError(
    "rename-pending",
    `The rename of ${pending.from} to ${pending.to} is not finished; run kp topic rename ${pending.from} ${pending.to} to complete it first.`,
  );
}

// The comparison of groups with its questions, and the pending renames
// but that of `except`. While one is pending the comparison runs twice:
// first without a question, so that a group removal under way leaves the
// old ACL before the rename copies it, then, the rename completed, to ask
// about the member additions it put off.
async function groupRunAndRenames(
  ctx: OwnerCommandContext,
  ask: GroupQuestions,
  except?: string,
): Promise<void> {
  const listed = await readTopicList(ctx.fetch, ctx.kp);
  if (
    "status" in listed ||
    [...listed.renamedTo.keys()].some((from) => from !== except)
  ) {
    await groupRun(ctx, { removal: true });
    await completeRenames(ctx, except);
  }
  await groupRun(ctx, memberQuestions(ctx, ask));
}

/**
 * `kp topic rename <from> <to>` (ADR-0041; specification 1.5): any run
 * first, asking about a member addition not in effect through `ask`,
 * then the seven steps. Afterwards it names the tags and lines
 * of privacy.md that keep the old name; with `confirm` (a terminal) it
 * offers to replace them, one yes each.
 */
export async function topicRenameCommand(
  ctx: OwnerCommandContext,
  from: string,
  to: string,
  confirm?: (question: string) => Promise<boolean>,
  ask: GroupQuestions = {},
): Promise<CommandResult> {
  checkTopicIdentifier(from);
  checkTopicIdentifier(to);
  await placeReady(ctx.fetch, ctx.kp);
  reportAnyRun(
    ctx,
    await completeStopped(ctx.fetch, {
      kp: ctx.kp,
      owner: ctx.owner,
      except: [],
    }),
    await handlesOf(ctx),
  );
  // Going on with this very rename adds no reader, so a member addition
  // not in effect is reported and does not stop it (ADR-0041: the next
  // run completes a rename); a run after it asks.
  const pending = await pendingRenameOf(ctx.fetch, ctx.kp, from);
  const goesOn =
    pending !== null &&
    !("status" in pending) &&
    pending.from === from &&
    pending.to === to;
  if (goesOn) {
    await groupRun(ctx, { removal: true });
    await completeRenames(ctx, from);
  } else await groupRunAndRenames(ctx, ask, from);
  await refusePendingRename(ctx, from, { from, to });
  const renamed = await renameTopic(ctx.fetch, {
    kp: ctx.kp,
    owner: ctx.owner,
    from,
    to,
  });
  if (renamed.status === "stopped") throw stopError(renamed);
  if (renamed.status === "topic-unknown")
    throw new CommandError(
      "topic-unknown",
      `No topic ${from}. See kp topic list.`,
    );
  if (renamed.status === "topic-exists")
    throw new CommandError(
      "topic-exists",
      `There is a topic ${to} already. See kp topic list.`,
    );
  if (renamed.status === "rename-grant-unfinished")
    throw new CommandError(
      "rename-grant-unfinished",
      `A change of who reads ${from} is not finished; complete it with kp share add, or take it back with kp share remove or kp share cancel, before renaming it.`,
    );
  if (renamed.status === "half-way") {
    const reason = renamed.stop.reason.split(" ")[0] ?? renamed.stop.reason;
    ctx.report(
      `The rename of ${from} to ${to} stopped at ${renamed.stop.at} (${printable(renamed.stop.reason)}); run kp topic rename ${from} ${to} again, or any command that changes access, to complete it.`,
    );
    return {
      result: { status: "stopped", from, to, at: renamed.stop.at, reason },
      exit: 3,
    };
  }
  ctx.report(`Renamed ${from} to ${to}.`);

  const uses = await nameUses(ctx.fetch, ctx.kp, from, to);
  if ("status" in uses) throw stopError(uses);
  const replaced = { tags: false, privacy: false };
  const n = (count: number, one: string, many: string) =>
    `${count.toString()} ${count === 1 ? one : many}`;
  if (uses.tags.length > 0 || uses.lines.length > 0)
    ctx.report(
      `Tags and privacy.md are not rewritten: ${n(uses.tags.length, "tag", "tags")} and ${n(uses.lines.length, "line", "lines")} of privacy.md still name ${from}.`,
    );
  if (confirm !== undefined && uses.tags.length > 0) {
    for (const t of uses.tags) ctx.report(`  ${printable(t.url)}`);
    if (
      await confirm(
        `${n(uses.tags.length, "tag still names", "tags still name")} ${from}; replace ${uses.tags.length === 1 ? "it" : "them"} with ${to}? [y/N] `,
      )
    ) {
      const stop = await replaceTags(ctx.fetch, uses.tags, from, to);
      if (stop !== null) throw stopError(stop);
      replaced.tags = true;
    }
  }
  if (confirm !== undefined && uses.lines.length > 0 && uses.privacy !== null) {
    for (const l of uses.lines) ctx.report(`  ${printable(l)}`);
    if (
      await confirm(
        `${n(uses.lines.length, "line", "lines")} of privacy.md still ${uses.lines.length === 1 ? "names" : "name"} ${from}; replace it with ${to}? [y/N] `,
      )
    ) {
      const stop = await replaceInPrivacy(
        ctx.fetch,
        ctx.kp,
        uses.privacy,
        from,
        to,
      );
      if (stop !== null) throw stopError(stop);
      replaced.privacy = true;
    }
  }
  return {
    result: {
      status: "renamed",
      from,
      to,
      tags: uses.tags.length,
      privacyLines: uses.lines.length,
      replaced,
    },
    exit: 0,
  };
}

/**
 * `kp contact remove <handle>` (specification 1.5): refused while the
 * contact reads a topic; the source list entry leaves first, read back,
 * then the contact leaves the address book (ADR-0055).
 */
export async function contactRemoveCommand(
  ctx: OwnerCommandContext,
  handle: string,
): Promise<CommandResult> {
  checkHandle(handle);
  await placeReady(ctx.fetch, ctx.kp);
  const found = await contactOf(ctx.fetch, ctx.kp, handle);
  if (found.status === "invalid")
    throw new CommandError(
      "address-book-invalid",
      "The address book is not in the form of specification 1.2; nothing is written.",
    );
  if (found.status === "not-found" || found.status === "none")
    throw new CommandError("contact-unknown", `No contact ${handle}.`);
  if (!("contact" in found))
    throw refusal(found.status, "The address book cannot be read.");
  // A member of a group reads through its blocks (ADR-0078): asked
  // first, since kp share remove --contact does not end that.
  const groups = await listGroups(ctx.fetch, ctx.kp);
  if (groups.status !== "ok") throw stopError(stopped("groups", groups));
  let member = groups.groups.find(
    (g) =>
      g.status === "valid" && peopleOf(g.group).includes(found.contact.person),
  );
  // A group that is not valid may still name them, and grant them once it
  // is put right: its document is read leniently, and one that cannot be
  // read counts as naming them.
  for (const g of groups.groups)
    if (member === undefined && g.status === "invalid") {
      const named = await membersIn(ctx.fetch, ctx.kp, g.id);
      if (named === null || named.includes(found.contact.person)) member = g;
    }
  if (member?.status === "valid")
    throw new CommandError(
      "contact-in-use",
      `${handle} is a member of ${member.id}; take them out with kp group member remove ${member.id} ${handle} first.`,
    );
  // kp group member remove leaves an invalid document as it is: the
  // owner corrects it by hand.
  if (member !== undefined)
    throw new CommandError(
      "contact-in-use",
      `${handle} is named by the group ${member.id}, whose document is not valid; correct ${ctx.kp}owner/groups/${member.id}.ttl so that it no longer names them, then run kp contact remove ${handle} again.`,
    );
  const listed = await readTopicList(ctx.fetch, ctx.kp);
  if ("status" in listed) throw stopError(listed);
  const reads = await contactReads(ctx.fetch, {
    kp: ctx.kp,
    person: found.contact.person,
    agents:
      found.contact.defaultAgent === null ? [] : [found.contact.defaultAgent],
    topics: listed.topics.map((t) => t.identifier),
  });
  if (typeof reads === "object" && reads !== null) throw stopError(reads);
  if (reads !== null)
    throw new CommandError(
      "contact-in-use",
      reads === "memory"
        ? `${handle} reads memory/ as a whole; take them out of memory/.acl first.`
        : `${handle} reads ${reads}; remove them with kp share remove ${reads} --contact ${handle} first.`,
    );
  const entry = await setSourceEntry(ctx.fetch, {
    kp: ctx.kp,
    own: ownPodOf(ctx.owner, ctx.kp),
    owner: found.contact.person,
    pod: null,
  });
  if (entry.status === "stopped")
    throw sourceStop(entry.reason, "", sourceMaybe);
  const removed = await removeContact(ctx.fetch, { kp: ctx.kp, handle });
  if (removed.status === "not-found")
    throw new CommandError("contact-unknown", `No contact ${handle}.`);
  if (removed.status === "stopped") {
    if (removed.reason === "not-confirmed")
      throw new CommandError(
        removed.reason,
        "The address book may have been written but could not be read back; run kp contact list to see.",
      );
    const message = `${handle} was not removed (${removed.reason}); run kp contact remove again.`;
    throw removed.reason === "changed-elsewhere" ||
      removed.reason === "address-book-invalid"
      ? new CommandError(removed.reason, message)
      : refusal(
          removed.reason,
          message,
          ` ${handle} may still be in the address book; run kp contact remove again.`,
        );
  }
  ctx.report(`Removed ${handle}.`);
  return { result: { status: "removed", handle }, exit: 0 };
}

// Readers as a person says them: "amelia", "amelia and bob",
// "amelia, bob and carol".
export const spoken = (names: string[]) =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;

// The second look of a review continued with another reader
// (specification 1.5, "A review that stopped"): the items released while
// the review named others (or, when those are not known, before it named
// every reader), then in a terminal "stays released" or "keep private"
// for each. Without a terminal the items are named and the run goes on.
export async function askSecondLook(
  ctx: OwnerCommandContext,
  items: ReleasedItem[],
  readers: string,
  known: boolean,
  recheck:
    | ((items: ReleasedItem[]) => Promise<Record<string, SecondLook>>)
    | undefined,
): Promise<Record<string, SecondLook>> {
  const count =
    items.length === 1 ? "1 item was" : `${items.length.toString()} items were`;
  ctx.report(
    [
      `${count} released ${known ? "while" : "before"} the review named ${readers}:`,
      ...items.map(
        (i) =>
          `  ${i.identifier}  [${i.sensitivity}]  ${printable(i.content).slice(0, 80)}`,
      ),
      ...(recheck === undefined
        ? ["They stay released; kp item keep-private <id> declines one."]
        : []),
    ].join("\n"),
  );
  return recheck === undefined ? {} : recheck(items);
}

/**
 * `kp share add <topic> --contact <handle> --every-role` (specification
 * 1.5, "Sharing"): any run first, asking about a member addition not in
 * effect through `ask`, then the addition. The review before
 * the first reader is asked through `decide`, with every reader of the
 * topic as a person says them (specification 1.5, step 1); without it,
 * the items that need a decision are returned as `decision-needed`. The
 * second look of a review continued with another reader (specification
 * 1.5, "A review that stopped") lists its items and asks each through
 * `recheck`; without it, they are named and keep their release.
 */
export async function shareAddCommand(
  ctx: OwnerCommandContext,
  topic: string,
  options: { contact: string; everyRole: boolean; role?: string },
  ask: GroupQuestions = {},
): Promise<CommandResult> {
  const { decide, recheck } = ask;
  if (options.role !== undefined)
    throw new CommandError(
      "role-agents-later",
      "Role agents come after the prototype; share with --every-role.",
    );
  if (!options.everyRole)
    throw new CommandError(
      "usage",
      "Give --every-role: the contact's WebID and confirmed default agent (role agents come after the prototype).",
      2,
    );
  let contact = await shareTarget(ctx, topic, options.contact, false);
  if (contact.agents.length === 0)
    throw new CommandError(
      "no-default-agent",
      `${options.contact} has no confirmed default agent; confirm one with kp contact add --confirm-default-agent.`,
    );
  const handles = await handlesOf(ctx);
  reportAnyRun(
    ctx,
    await completeStopped(ctx.fetch, {
      kp: ctx.kp,
      owner: ctx.owner,
      except: [{ topic, person: contact.person }],
    }),
    handles,
  );
  await groupRunAndRenames(ctx, ask);
  await refusePendingRename(ctx, topic);
  // The run may have changed the contact's default agent (a question in
  // a terminal): the grant takes the agents as they are now, and only
  // one the profile still names (specification 1.5, "A changed default
  // agent": no command grants that contact anything new before).
  contact = await shareTarget(ctx, topic, options.contact, false);
  const [agent] = contact.agents;
  if (agent === undefined)
    throw new CommandError(
      "no-default-agent",
      `${options.contact} has no confirmed default agent; confirm one with kp contact add --confirm-default-agent.`,
    );
  // A contact who reads the topic already gets nothing new from it.
  const profile = (await readsAlready(ctx, topic, contact.person, agent))
    ? "ok"
    : await (ask.checkProfile ?? readProfileCheck)(contact.person, agent);
  if (profile !== "ok")
    throw new CommandError(
      profile,
      profile === "default-agent-changed"
        ? `${options.contact}'s profile names another default agent; they get nothing until you confirm it with kp contact add.`
        : `${options.contact}'s profile cannot be read; they get nothing new until it can be.`,
    );
  // Readers by handle, in the order of their handles; the contact by
  // the handle given here.
  const named = (webIds: string[]) =>
    spoken(
      webIds
        .map((w) =>
          w === contact.person
            ? options.contact
            : (handles.get(w) ?? printable(w)),
        )
        .sort(),
    );
  const added = await shareAdd(ctx.fetch, {
    kp: ctx.kp,
    owner: ctx.owner,
    topic,
    contact,
    recheck: (items, readers, known) =>
      askSecondLook(ctx, items, named(readers), known, recheck),
    ...(decide !== undefined
      ? {
          decide: (items: ReviewItem[], readers: string[]) =>
            decide(items, named(readers)),
        }
      : {}),
  });
  if (added.status === "decision-needed")
    throw new CommandError(
      "decision-needed",
      `${added.items.length.toString()} items need your decision: ${added.items.join(", ")}. Run kp item release <id> or kp item keep-private <id> for each, then kp share add again.`,
      2,
      {
        items: added.items,
        ...(added.stayReleased === undefined
          ? {}
          : { stayReleased: added.stayReleased }),
      },
    );
  if (added.status === "stopped")
    throw stopError(
      added,
      `kp share add ${topic} --contact ${options.contact} --every-role`,
    );
  ctx.report(`Shared ${topic} with ${options.contact}.`);
  return {
    result: {
      status: "shared",
      topic,
      handle: options.contact,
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

/** The names of a pending rename of `topic` or to it, else `topic`. */
export async function namesOf(
  ctx: OwnerCommandContext,
  topic: string,
): Promise<string[]> {
  const pending = await pendingRenameOf(ctx.fetch, ctx.kp, topic);
  if (pending === null) return [topic];
  if ("status" in pending) throw stopError(pending);
  return [pending.from, pending.to];
}

/**
 * Takes a reader off `topic` with `remove`, and says which name it has
 * now: `before` are its names before the command's own run, which may
 * have completed the rename. While a rename is pending, either name's
 * container may hold the ACL, the new one a copy, so the reader leaves
 * both, where they exist. Both grants become `removing` in one write
 * before any ACL is touched, so that a run after a stop finds neither to
 * give back; the old name goes first, since the rename copies its ACL.
 */
export async function removeFromNames<T extends { status: "removed" }>(
  ctx: OwnerCommandContext,
  topic: string,
  before: string[],
  reader: { person: string } | { group: string },
  remove: (name: string) => Promise<T | ShareStop>,
): Promise<{ name: string; removed: T }> {
  const names = await namesOf(ctx, topic);
  if (names.length === 1) {
    const name = before.at(-1) ?? topic;
    const removed = await remove(name);
    if (removed.status === "stopped") throw stopError(removed);
    return { name, removed };
  }
  const both = <G extends { topic: string }>(g: G) =>
    names.includes(g.topic) ? { ...g, state: "removing" as const } : g;
  const mark = () =>
    updateBoth(ctx.fetch, ctx.kp, "record", (r) =>
      "group" in reader
        ? {
            grants: r.grants,
            groupGrants: r.groupGrants.map((g) =>
              g.group === reader.group ? both(g) : g,
            ),
          }
        : {
            grants: r.grants.map((g) =>
              g.person === reader.person ? both(g) : g,
            ),
            groupGrants: r.groupGrants,
          },
    );
  // Once more after a request that failed. A group stays in the ACL when
  // a record that can be read cannot be written; what a removal does with
  // a record that cannot be used, and for a contact, is `remove`'s.
  let marked = await mark();
  if ("status" in marked) marked = await mark();
  if (
    "status" in marked &&
    "group" in reader &&
    (await readSharingRecord(ctx.fetch, ctx.kp)).status === "ok"
  )
    throw stopError(marked);
  let done: { name: string; removed: T } | undefined;
  let laterStop: ShareStop | undefined;
  for (const n of names) {
    const removed = await remove(n);
    if (removed.status !== "stopped") {
      // The other name's result only where the named one has no container.
      if (n === topic || done === undefined) done = { name: n, removed };
      continue;
    }
    if (removed.reason.startsWith("not-found")) continue;
    // A contact is out of the ACL at every later step (`shareRemove`),
    // and at a record whose write is refused: then out of the other one
    // too. Only a record others keep changing stops before the ACL.
    if (
      "person" in reader &&
      removed.at !== "acl" &&
      !(
        removed.at === "record" &&
        removed.reason === "shared-list-busy" &&
        "status" in marked
      )
    )
      laterStop ??= removed;
    else throw stopError(removed);
  }
  if (laterStop !== undefined) throw stopError(laterStop);
  if (done === undefined)
    throw stopError(stopped("acl", { status: "not-found" }));
  if (done.name !== topic)
    ctx.report(
      "status" in marked
        ? `${topic} has no container; the sharing record cannot be used, so whether a grant for it is left is not known.`
        : `${topic} has no container; a grant for it is taken away once the rename of ${names.join(" to ")} goes on.`,
    );
  return done;
}

/**
 * `kp share remove <topic> --contact <handle>`: any run first, then the
 * removal, which no question stops.
 */
export async function shareRemoveCommand(
  ctx: OwnerCommandContext,
  topic: string,
  handle: string,
): Promise<CommandResult> {
  const contact = await shareTarget(ctx, topic, handle, true);
  const before = await namesOf(ctx, topic);
  reportAnyRun(
    ctx,
    await completeStopped(ctx.fetch, {
      kp: ctx.kp,
      owner: ctx.owner,
      except: before.map((name) => ({ topic: name, person: contact.person })),
    }),
    await handlesOf(ctx),
  );
  await groupRun(ctx, { removal: true });
  await completeRenames(ctx);
  const { name, removed } = await removeFromNames(
    ctx,
    topic,
    before,
    { person: contact.person },
    (n) =>
      shareRemove(ctx.fetch, {
        kp: ctx.kp,
        owner: ctx.owner,
        topic: n,
        contact,
      }),
  );
  ctx.report(
    removed.hadGrant === false
      ? `${handle} had no grant for ${name}; the ACL was put right.`
      : `Took ${name} away from ${handle}.`,
  );
  for (const agent of removed.agentNotChecked)
    ctx.report(`The agent ${printable(agent)} could not be checked.`);
  if (removed.stillReads)
    ctx.report(
      `${handle} still reads ${name} through something the owner tool does not write (memory/.acl or a class of readers); readers not known.`,
    );
  // Removing either way keeps the other (specification 1.5, "A person
  // who reads both ways"): the owner is told which groups still give it.
  const acl = await aclOf(ctx.fetch, {
    kp: ctx.kp,
    owner: ctx.owner,
    topic: name,
  });
  if (!("status" in acl))
    for (const block of acl.groupBlocks)
      if (block.group !== null && block.agents.includes(contact.person))
        ctx.report(
          `${handle} still reads ${name} through the group ${block.group}; kp share remove ${name} --group ${block.group} or kp group member remove ${block.group} ${handle} ends it.`,
        );
  return {
    result: {
      status: "removed",
      topic: name,
      handle,
      hadGrant: removed.hadGrant,
      agentNotChecked: removed.agentNotChecked,
      stillReads: removed.stillReads,
    },
    exit: 0,
  };
}

// ------------------------------------------------------------- items

/** Whether a value is an item's identifier: a lowercase urn:uuid. */
export function checkItemIdentifier(identifier: string): string {
  if (
    !/^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
      identifier,
    )
  )
    throw new CommandError(
      "usage",
      "An item's identifier is a lowercase urn:uuid.",
      2,
    );
  return identifier;
}

/**
 * `kp item release <id>` and `kp item keep-private <id>` (specification
 * 1.5, "Items"): exactly one identifier.
 */
export async function itemDecisionCommand(
  ctx: OwnerCommandContext,
  identifier: string,
  decision: Decision,
): Promise<CommandResult> {
  checkItemIdentifier(identifier);
  const done =
    decision === "release"
      ? await releaseById(ctx.fetch, ctx.kp, identifier)
      : await keepPrivateById(ctx.fetch, ctx.kp, identifier);
  if (done.status === "not-found")
    throw new CommandError("item-not-found", `No item ${identifier}.`);
  if (done.status === "item-without-topic")
    throw new CommandError(
      "item-without-topic",
      `${identifier} has no topic. Run kp item assign-topic ${identifier} <topic> first.`,
    );
  if (done.status === "item-invalid")
    throw new CommandError(
      "item-invalid",
      `${identifier} fails a check of specification 1.1 (${done.error}). Show it with kp item show, or delete it.`,
    );
  if (done.status === "stopped") throw stopError(done);
  if (done.status === "not-shared") {
    ctx.report(
      `${done.topic} has no readers, so nothing is marked; the review before its first reader asks about it then.`,
    );
    return {
      result: { status: "not-shared", identifier, topic: done.topic },
      exit: 0,
    };
  }
  if (done.status === "released") {
    ctx.report(
      done.marked
        ? `Released ${identifier} in ${done.topic}.`
        : `Moved ${identifier} into ${done.topic}, not marked released: the topic is not shared, so the review before its first reader asks about it.`,
    );
    return {
      result: {
        status: "released",
        identifier,
        topic: done.topic,
        marked: done.marked,
      },
      exit: 0,
    };
  }
  ctx.report(`Kept ${identifier} private.`);
  return { result: { status: "kept-private", identifier }, exit: 0 };
}

// ------------------------------------------- the reading commands (O.1)

// A document in one of the owner's item containers: the item, or the
// check it fails with the document as stored.
interface OwnDocument {
  address: string;
  /** A topic identifier, or `private`. */
  container: string;
  check: { ok: true; item: MemoryItem } | { ok: false; error: string };
  body: string;
  etag: string | null;
}

const jsonLd = "application/ld+json";

// Every document of `private` and of every container whose name is a
// topic identifier (as `recall` reads them, specification 1.4), read
// as the owner. A document gone since the listing is left out; any
// other refusal stops the command, since a list that leaves items out
// would look complete.
async function ownDocuments(ctx: OwnerCommandContext): Promise<OwnDocument[]> {
  const fail = (answer: { status: string }) =>
    refusal(answer.status, "The Pod cannot be read.");
  const memory = `${ctx.kp}memory/`;
  const folder = await list(ctx.fetch, memory);
  if (folder.status !== "ok") throw fail(folder);
  const containers = folder.members
    .filter((m) => m.endsWith("/"))
    .map((url) => ({ url, name: url.slice(memory.length, -1) }))
    .filter(({ name }) => name === "private" || isTopicIdentifier(name));
  const perContainer = await Promise.all(
    containers.map(async ({ url, name }) => {
      const listing = await list(ctx.fetch, url);
      if (listing.status === "not-found") return [];
      if (listing.status !== "ok") throw fail(listing);
      const found = await Promise.all(
        listing.members
          .filter((m) => !m.endsWith("/"))
          .map(async (address): Promise<OwnDocument | null> => {
            const got = await read(ctx.fetch, address, { accept: jsonLd });
            if (got.status === "not-found") return null;
            if (got.status !== "ok") throw fail(got);
            return {
              address,
              container: name,
              check: parseItem(got.body, address),
              body: got.body,
              etag: got.etag,
            };
          }),
      );
      return found.filter((d): d is OwnDocument => d !== null);
    }),
  );
  return perContainer.flat();
}

type Found = ContainedItem & { address: string };

const validOf = (documents: OwnDocument[]): Found[] =>
  documents.flatMap((d) =>
    d.check.ok
      ? [{ item: d.check.item, container: d.container, address: d.address }]
      : [],
  );

// The topic an item shows: the container decides who reads it; one in
// `private` names its own, or none (ADR-0045).
const shownTopic = ({ item, container }: ContainedItem) =>
  container === "private" ? (item.topic ?? null) : container;

// As `recall` gives it (specification 1.4): what lies in `private`
// waits, also without `confirmation` against invariant 5 of
// specification 1.1.
const stateOf = ({ item, container }: ContainedItem) =>
  item.confirmation ??
  (container === "private"
    ? "waiting"
    : item.releasedAt === undefined
      ? "stored"
      : "released");

// The topic, checked against the owner's topic list (`topic-unknown`).
async function checkTopic(ctx: OwnerCommandContext, topic: string) {
  if (!isTopicIdentifier(topic))
    throw new CommandError(
      "usage",
      "A topic is a small letter first, then small letters, digits and hyphens.",
      2,
    );
  const known = await isOwnersTopic(ctx.fetch, ctx.kp, topic);
  if (typeof known === "object") throw stopError(known);
  if (!known)
    throw new CommandError(
      "topic-unknown",
      `No topic ${topic}. See \`kp topic list\`.`,
    );
}

export interface ItemListFilter {
  waiting?: boolean;
  declined?: boolean;
  invalid?: boolean;
  topic?: string;
  /**
   * For the app's Pod view and Review; no flag of the command: the whole
   * content, and for an item in a topic the rules of ADR-0014 it meets
   * with its sensitivity and confidence, so the Review can say why it
   * waits.
   */
  full?: boolean;
}

/**
 * `kp item list` (specification 1.5, "Items"): the valid items
 * (ADR-0016) with identifier, topic, type, state, the first 80
 * characters, when and by whom it was written, newest first; or, with `invalid`, the documents that fail
 * a check of specification 1.1 with the error of the first that fails.
 */
export async function itemList(
  ctx: OwnerCommandContext,
  filter: ItemListFilter,
): Promise<CommandResult> {
  const given = [
    filter.waiting === true,
    filter.declined === true,
    filter.invalid === true,
    filter.topic !== undefined,
  ].filter(Boolean).length;
  if (given > 1)
    throw new CommandError(
      "usage",
      "Give at most one of --waiting, --declined, --invalid and --topic.",
      2,
    );
  await placeReady(ctx.fetch, ctx.kp);
  if (filter.topic !== undefined) await checkTopic(ctx, filter.topic);
  const documents = await ownDocuments(ctx);
  if (filter.invalid === true)
    return {
      result: {
        invalid: documents
          .flatMap((d) =>
            d.check.ok ? [] : [{ address: d.address, error: d.check.error }],
          )
          .sort((a, b) => a.address.localeCompare(b.address)),
      },
      exit: 0,
    };
  const privacy =
    filter.full === true ? await privacyOf(ctx.fetch, ctx.kp) : null;
  const items = validItems(oncePerIdentifier(validOf(documents), new Map()))
    .sort((a, b) => itemDate(b.item).localeCompare(itemDate(a.item)))
    .map((entry) => {
      const topic = shownTopic(entry);
      const listed = {
        identifier: entry.item.identifier,
        topic,
        memoryType: entry.item.memoryType,
        state: stateOf(entry),
        content:
          privacy !== null
            ? entry.item.content
            : [...entry.item.content].slice(0, 80).join(""),
        generatedAtTime: entry.item["prov:generatedAtTime"],
        attributedTo: entry.item["prov:wasAttributedTo"],
      };
      return privacy === null
        ? listed
        : {
            ...listed,
            sensitivity: entry.item.sensitivity,
            confidence: entry.item.confidence,
            rules:
              topic === null
                ? []
                : rulesMet(entry.item, topic, privacy, ctx.owner),
          };
    })
    .filter(
      (i) =>
        (filter.waiting !== true || i.state === "waiting") &&
        (filter.declined !== true || i.state === "declined") &&
        (filter.topic === undefined || i.topic === filter.topic),
    );
  return { result: { items }, exit: 0 };
}

/**
 * The items `item` replaces, those they replace, and so on, each once
 * and after the ones it replaces itself: the oldest first (ADR-0084).
 * Links to items that are not there are passed over, and a loop of
 * links ends.
 */
function earlierVersions(
  item: MemoryItem,
  find: (identifier: string) => MemoryItem | undefined,
): string[] {
  const seen = new Set([item.identifier]);
  const versions: string[] = [];
  const visit = (one: MemoryItem) => {
    for (const id of supersededBy(one)) {
      const earlier = find(id);
      if (earlier === undefined || seen.has(id)) continue;
      seen.add(id);
      visit(earlier);
      versions.push(id);
    }
  };
  visit(item);
  return versions;
}

/**
 * `kp item show <id>` (specification 1.5, "Items"): one item in full,
 * with its chain of versions (the items it supersedes and that
 * supersede it, oldest first); for an invalid item, the document as
 * stored and the check it fails.
 */
export async function itemShow(
  ctx: OwnerCommandContext,
  identifier: string,
): Promise<CommandResult> {
  checkItemIdentifier(identifier);
  await placeReady(ctx.fetch, ctx.kp);
  const documents = await ownDocuments(ctx);
  const file = `/${itemFileName(identifier)}`;
  const found = validOf(documents);
  const [entry] = oncePerIdentifier(
    found.filter((f) => f.item.identifier === identifier),
    new Map(),
  );
  if (entry === undefined) {
    const broken = documents.find(
      (d) => !d.check.ok && d.address.endsWith(file),
    );
    if (broken === undefined || broken.check.ok)
      throw new CommandError("item-not-found", `No item ${identifier}.`);
    return {
      result: {
        status: "invalid",
        address: broken.address,
        error: broken.check.error,
        document: broken.body,
      },
      exit: 0,
    };
  }
  const all = oncePerIdentifier(found, new Map());
  const byId = new Map(all.map((f) => [f.item.identifier, f]));
  const valid = new Set(validItems(all).map((f) => f.item.identifier));
  // Back through `supersedes`, then forward to the items that name the
  // one before; each identifier once, so a loop of links ends.
  const chain: Found[] = [
    ...earlierVersions(entry.item, (id) => byId.get(id)?.item).map((id) =>
      byId.get(id)!,
    ),
    entry,
  ];
  const seen = new Set(chain.map((f) => f.item.identifier));
  for (let last = entry; ;) {
    const next = all.find(
      (f) =>
        supersededBy(f.item).includes(last.item.identifier) &&
        !seen.has(f.item.identifier),
    );
    if (next === undefined) break;
    seen.add(next.item.identifier);
    chain.push(next);
    last = next;
  }
  return {
    result: {
      status: "ok",
      item: entry.item,
      topic: shownTopic(entry),
      state: stateOf(entry),
      valid: valid.has(identifier),
      versions: chain.map((f) => ({
        identifier: f.item.identifier,
        state: stateOf(f),
        generatedAt: f.item["prov:generatedAtTime"],
        ...(f.item.invalidatedAt === undefined
          ? {}
          : { invalidatedAt: f.item.invalidatedAt }),
        valid: valid.has(f.item.identifier),
      })),
    },
    exit: 0,
  };
}

// The sharing record's grants and the entries of the list of shared
// topics, as the reading commands use them.
async function sharingOf(ctx: OwnerCommandContext) {
  const record = await readSharingRecord(ctx.fetch, ctx.kp);
  if (record.status === "invalid")
    throw stopError(stopped("record", { status: "record-invalid" }));
  if (record.status !== "ok" && record.status !== "none")
    throw stopError(stopped("record", record));
  const shared = await readSharedTopicsList(ctx.fetch, ctx.kp);
  if (shared.status === "invalid")
    throw stopError(stopped("list", { status: "list-invalid" }));
  if (shared.status === "none")
    throw stopError(stopped("list", { status: "list-none" }));
  if (shared.status !== "ok") throw stopError(stopped("list", shared));
  return {
    grants: record.status === "ok" ? record.grants : [],
    groupGrants: record.status === "ok" ? record.groupGrants : [],
    entries: shared.entries,
  };
}

/**
 * `kp topic list` (specification 1.5, "Topics"): the topics of the
 * owner's topic list with label, readers (the groups and the count the
 * list of shared topics names, and the people the sharing record
 * grants) and the number of valid items in each.
 */
export async function topicList(
  ctx: OwnerCommandContext,
): Promise<CommandResult> {
  await placeReady(ctx.fetch, ctx.kp);
  const url = `${ctx.kp}settings/topics.ttl`;
  const got = await read(ctx.fetch, url, { accept: "text/turtle" });
  if (got.status !== "ok") throw stopError(stopped("topics", got));
  const parsed = parseTopicList(got.body, url);
  if (parsed.status !== "ok")
    throw stopError(stopped("topics", { status: "topics-invalid" }));
  const { grants, entries } = await sharingOf(ctx);
  const items = validItems(
    oncePerIdentifier(validOf(await ownDocuments(ctx)), new Map()),
  );
  const topics = parsed.topics.map((t) => {
    const entry = entries.find((e) => e.topic === t.identifier);
    return {
      identifier: t.identifier,
      label: t.label,
      renamed: t.renamed,
      readers: {
        groups: entry?.groups ?? [],
        people: grants
          .filter((g) => g.topic === t.identifier && g.state === "granted")
          .map((g) => g.person)
          .sort(),
        // Off the list: null, as for an entry without a count.
        individual: entry?.individual ?? null,
      },
      items: items.filter((i) => i.container === t.identifier).length,
    };
  });
  return { result: { topics }, exit: 0 };
}

/**
 * `kp share list [<topic>]` (specification 1.5, "Sharing"): per topic
 * on the list of shared topics or in the sharing record, its groups and
 * count, its individual readers with the state of their grant (one not
 * `granted` is a change not finished), and whether a review before the
 * first reader is not finished: the topic's ACL grants nobody yet.
 */
export async function shareList(
  ctx: OwnerCommandContext,
  only?: string,
): Promise<CommandResult> {
  await placeReady(ctx.fetch, ctx.kp);
  if (only !== undefined) await checkTopic(ctx, only);
  const { grants, groupGrants, entries } = await sharingOf(ctx);
  const book = await readAddressBook(ctx.fetch, ctx.kp);
  const handles = new Map(
    (book.status === "ok" ? book.contacts : []).map((c) => [
      c.person,
      c.handle,
    ]),
  );
  const names = [
    ...new Set([
      ...entries.map((e) => e.topic),
      ...grants.map((g) => g.topic),
      ...groupGrants.map((g) => g.topic),
    ]),
  ]
    .filter((t) => only === undefined || t === only)
    .sort();
  const topics = [];
  for (const topic of names) {
    const entry = entries.find((e) => e.topic === topic);
    const own = grants.filter((g) => g.topic === topic);
    const ownGroups = groupGrants.filter((g) => g.topic === topic);
    const reads = await topicHasReader(ctx.fetch, {
      kp: ctx.kp,
      owner: ctx.owner,
      topic,
    });
    if (typeof reads === "object") throw stopError(reads);
    topics.push({
      topic,
      groups: entry?.groups ?? [],
      individual: entry?.individual ?? null,
      readers: own
        .map((g) => ({
          handle: handles.get(g.person) ?? null,
          person: g.person,
          state: g.state,
        }))
        .sort((a, b) => a.person.localeCompare(b.person)),
      groupReaders: ownGroups
        .map((g) => ({ group: g.group, state: g.state }))
        .sort((a, b) => a.group.localeCompare(b.group)),
      review:
        !reads &&
        !ownGroups.some((g) => g.state === "granted") &&
        (entry !== undefined ||
          (own.length + ownGroups.length > 0 &&
            [...own, ...ownGroups].every((g) => g.state === "adding"))),
    });
  }
  return { result: { topics }, exit: 0 };
}

/**
 * `kp agent list` (specification 1.5, "Agents"): the default agent the
 * profile names, with its local name and whether its credentials file
 * on this machine is valid; `local` is the WebID that file holds, or
 * null when it is missing or not valid. A file for an agent the profile
 * no longer names is listed too. Role agents come after the prototype
 * (specification 1.3).
 */
export async function agentList(
  ctx: OwnerCommandContext,
  local: string | null,
): Promise<CommandResult> {
  await placeReady(ctx.fetch, ctx.kp);
  const named = await defaultAgentsOf(ctx.fetch, ctx.owner);
  if (!Array.isArray(named))
    throw refusal(named.status, "The profile cannot be read.");
  const agents = named.map((webId) => ({
    name: "default",
    webId,
    default: true,
    credentialsValid: local === webId,
  }));
  if (local !== null && !named.includes(local))
    agents.push({
      name: "default",
      webId: local,
      default: false,
      credentialsValid: true,
    });
  return { result: { agents }, exit: 0 };
}

// ---------------------------------------------- the item commands (O.2)

// The refusals the item commands share, with the Errors table's codes.
function itemRefusal(
  identifier: string,
  done:
    | { status: "not-found" }
    | { status: "item-without-topic" }
    | { status: "item-invalid"; error: string }
    | ShareStop,
): CommandError {
  if (done.status === "not-found")
    return new CommandError("item-not-found", `No item ${identifier}.`);
  if (done.status === "item-without-topic")
    return new CommandError(
      "item-without-topic",
      `${identifier} has no topic. Run kp item assign-topic ${identifier} <topic> first.`,
    );
  if (done.status === "item-invalid")
    return new CommandError(
      "item-invalid",
      `${identifier} fails a check of specification 1.1 (${done.error}). Show it with kp item show, or delete it.`,
    );
  return stopError(done);
}

/** The question `kp item move` asks in a terminal before an item waits. */
export interface MoveQuestion {
  identifier: string;
  content: string;
  topic: string;
  /** Who reads the target, as the list of shared topics names them; null if nobody is on it. */
  readers: SharedEntry | null;
  /** A rule, which takes effect for the owner's agents once released. */
  rule: boolean;
}

/**
 * `kp item move <id> <topic>` (specification 1.5, "Items"). Where the
 * item would wait for release, `decide` (a terminal) is asked at once,
 * naming who reads the target (ADR-0044), and its answer is the
 * release or the decline; without it the item waits and the report
 * names `kp item release` (Lukas, 2026-12-05).
 */
export async function itemMoveCommand(
  ctx: OwnerCommandContext,
  identifier: string,
  topic: string,
  decide?: (question: MoveQuestion) => Promise<Decision>,
): Promise<CommandResult> {
  checkItemIdentifier(identifier);
  await placeReady(ctx.fetch, ctx.kp);
  await checkTopic(ctx, topic);
  const done = await moveById(ctx.fetch, ctx.kp, identifier, topic);
  if (done.status !== "moved" && done.status !== "unchanged")
    throw itemRefusal(identifier, done);
  const result = (state: string) => ({
    result: {
      status: "moved",
      identifier,
      topic,
      state,
      ...(done.status === "moved" && done.dropped.length > 0
        ? { dropped: done.dropped }
        : {}),
    },
    exit: 0,
  });
  if (done.status === "unchanged")
    return result(done.item.releasedAt === undefined ? "stored" : "released");
  if (done.dropped.length > 0)
    ctx.report(
      `It no longer names what it would have replaced: ${done.dropped.join(", ")}.`,
    );
  if (!done.held) {
    ctx.report(`Moved ${identifier} into ${topic}.`);
    return result("stored");
  }
  if (decide === undefined) {
    ctx.report(
      `Moved ${identifier}; it waits for your decision before it goes into ${topic}. Run kp item release ${identifier} or kp item keep-private ${identifier}.`,
    );
    return result("waiting");
  }
  let readers: SharedEntry | null = null;
  if (done.shared) {
    const list_ = await readSharedTopicsList(ctx.fetch, ctx.kp);
    readers =
      list_.status === "ok"
        ? (list_.entries.find((e) => e.topic === topic) ?? null)
        : null;
    // On the list, but its entry could not be read: readers not known.
    readers ??= { topic, groups: [], individual: null };
  }
  const decision = await decide({
    identifier,
    content: done.item.content,
    topic,
    readers,
    rule: done.item.memoryType === "procedural",
  });
  const answered = await itemDecisionCommand(ctx, identifier, decision);
  const status = (answered.result as { status: string; marked?: boolean })
    .status;
  return result(
    status === "kept-private"
      ? "declined"
      : (answered.result as { marked?: boolean }).marked === true
        ? "released"
        : "stored",
  );
}

/** `kp item assign-topic <id> <topic>` (specification 1.5, "Items"). */
export async function itemAssignTopicCommand(
  ctx: OwnerCommandContext,
  identifier: string,
  topic: string,
  /**
   * `moveIfUnread`: the owner chose the topic, so where nobody reads it
   * the item moves there at once, as `kp item release` moves it, not
   * marked released; no rule of ADR-0014 holds an item back where
   * nobody reads.
   */
  options: { moveIfUnread?: boolean } = {},
): Promise<CommandResult> {
  checkItemIdentifier(identifier);
  await placeReady(ctx.fetch, ctx.kp);
  await checkTopic(ctx, topic);
  const done = await assignTopicById(ctx.fetch, ctx.kp, identifier, topic);
  if (done.status === "item-has-topic")
    throw new CommandError(
      "item-has-topic",
      `${identifier} is in ${done.topic}. Use kp item move.`,
    );
  if (done.status !== "assigned") throw itemRefusal(identifier, done);
  if (options.moveIfUnread === true) {
    // Read here, for this call. With a reader, a review before a first
    // reader, or a list that cannot be read, the item waits as without
    // the option: nothing is released that the owner did not see.
    const read = await shareList(ctx, topic).catch(() => null);
    const shared = (read?.result as { topics?: unknown[] } | undefined)?.topics;
    if (Array.isArray(shared) && shared.length === 0)
      return itemDecisionCommand(ctx, identifier, "release");
  }
  ctx.report(
    `${identifier} is in ${topic} now and waits for your decision: kp item release or kp item keep-private.`,
  );
  return { result: { status: "assigned", identifier, topic }, exit: 0 };
}

/** `kp item withdraw <id>` (specification 1.5, "Items"; ADR-0016). */
export async function itemWithdrawCommand(
  ctx: OwnerCommandContext,
  identifier: string,
): Promise<CommandResult> {
  checkItemIdentifier(identifier);
  await placeReady(ctx.fetch, ctx.kp);
  const done = await withdrawById(ctx.fetch, ctx.kp, identifier);
  if (done.status !== "withdrawn") throw itemRefusal(identifier, done);
  ctx.report(
    `Withdrew ${identifier}: it is kept as an earlier version and no longer used.`,
  );
  return { result: { status: "withdrawn", identifier }, exit: 0 };
}

/** As much as `remember` takes, and the reader of others keeps (spec 1.4). */
const maxEditChars = 8000;

/**
 * `kp item edit <id> (<text> | --file <path>) [--release]`
 * (specification 1.5, "Items"; ADR-0070): a new version of a valid item
 * with new text, by the owner. A withdrawn or replaced item is refused:
 * the edit goes to the version that holds. In a topic with readers the
 * new text reaches them at once, so the readers are named first: `ask`
 * in a terminal, `--release` without one (as `item add`).
 */
export async function itemEditCommand(
  ctx: OwnerCommandContext,
  identifier: string,
  content: string,
  /** `readers`: those the person was shown and said yes to. */
  options: { release?: boolean; readers?: readonly string[] } = {},
  ask?: (topic: string, readers: string[]) => Promise<boolean>,
): Promise<CommandResult> {
  checkItemIdentifier(identifier);
  if (content.trim() === "")
    throw new CommandError("usage", "Give the item's new text.", 2);
  if ([...content].length > maxEditChars)
    throw new CommandError(
      "content-too-long",
      `The new text has more than ${maxEditChars.toString()} characters, more than remember takes; readers would not see it.`,
      2,
    );
  // The yes holds for the readers the person saw, and only for them
  // (ADR-0070): a release that names none says nothing about whom.
  if (options.release === true && options.readers === undefined)
    throw new CommandError(
      "usage",
      "Give --reader <name> for each reader you were shown, with --release.",
      2,
    );
  await placeReady(ctx.fetch, ctx.kp);
  const valid = validItems(
    oncePerIdentifier(validOf(await ownDocuments(ctx)), new Map()),
  );
  const isValid = valid.some((e) => e.item.identifier === identifier);
  // In its topic, not waiting in private: who reads it there.
  const where = isValid ? await findItem(ctx.fetch, ctx.kp, identifier) : null;
  let release = false;
  if (where?.status === "ok" && where.place === "topic") {
    const topic = where.topic;
    const reads = await topicHasReader(ctx.fetch, {
      kp: ctx.kp,
      owner: ctx.owner,
      topic,
    });
    if (typeof reads === "object") throw stopError(reads);
    if (reads) {
      const readersNow = async () => {
        const listed = (await shareList(ctx, topic)).result as {
          topics: { readers: { handle: string | null; person: string }[] }[];
        };
        return (listed.topics[0]?.readers ?? [])
          .map((r) => r.handle ?? r.person)
          .sort();
      };
      const same = (a: readonly string[], b: readonly string[]) =>
        a.length === b.length && [...a].sort().every((r, i) => r === b[i]);
      const needed = (readers: string[], changed: boolean) =>
        new CommandError(
          "decision-needed",
          `${topic} is ${changed ? "now " : ""}read by ${readers.length === 0 ? "others" : readers.join(", ")}; the new text reaches them at once. Run kp item edit ${identifier} with --release and --reader <name> for each of them to save it.`,
          2,
          { topic, readers },
        );
      let readers = await readersNow();
      if (options.release === true) {
        // Released only to the readers the person was shown.
        if (!same(options.readers ?? [], readers)) throw needed(readers, true);
      } else if (ask === undefined) throw needed(readers, false);
      else
        for (;;) {
          if (!(await ask(topic, readers)))
            return {
              result: { status: "not-saved", identifier },
              exit: 1,
            };
          // Readers added while the person answered are asked about too.
          const now = await readersNow();
          if (same(now, readers)) break;
          readers = now;
        }
      release = true;
    }
  }
  const done = isValid
    ? await editById(ctx.fetch, ctx.kp, identifier, content, ctx.owner, {
        release,
      })
    : await findItem(ctx.fetch, ctx.kp, identifier);
  if (done.status === "ok")
    throw new CommandError(
      "item-not-valid",
      `${identifier} is no longer valid; edit the version that replaced it.`,
    );
  if (done.status !== "edited") throw itemRefusal(identifier, done);
  ctx.report(`Saved the new version ${done.identifier}.`);
  return {
    result: {
      status: "edited",
      identifier: done.identifier,
      replaces: identifier,
      state: done.state,
    },
    exit: 0,
  };
}

/** How `kp item delete` is confirmed: asked in a terminal, or repeated by a flag. */
export type DeleteConfirmation =
  | {
      ask: (question: {
        identifier: string;
        earlier: number;
        keepEarlier: boolean;
      }) => Promise<boolean>;
    }
  | { repeated: string | undefined };

/**
 * `kp item delete <id> [--keep-earlier]` (specification 1.5, "Items";
 * ADR-0016): deletes the item for good, also an invalid one, by default
 * with its earlier versions (the items it supersedes, back to the
 * first, but none that is still valid or only another item's), which
 * `keepEarlier` withdraws instead. The earlier versions go first:
 * deleted after the item, a stop would leave the version before it
 * valid again.
 */
export async function itemDeleteCommand(
  ctx: OwnerCommandContext,
  identifier: string,
  options: { keepEarlier: boolean; confirmation: DeleteConfirmation },
): Promise<CommandResult> {
  checkItemIdentifier(identifier);
  const { confirmation } = options;
  if ("repeated" in confirmation) {
    if (confirmation.repeated === undefined)
      throw new CommandError(
        "flag-missing",
        "No --confirm-delete given; without a terminal it repeats the identifier of the item to delete.",
        2,
        { flag: "--confirm-delete" },
      );
    if (confirmation.repeated !== identifier)
      throw new CommandError(
        "usage",
        "--confirm-delete must repeat the identifier of the item to delete.",
        2,
      );
  }
  await placeReady(ctx.fetch, ctx.kp);
  const documents = await ownDocuments(ctx);
  const file = `/${itemFileName(identifier)}`;
  const copies = documents.filter(
    (d) =>
      (d.check.ok && d.check.item.identifier === identifier) ||
      (!d.check.ok && d.address.endsWith(file)),
  );
  if (copies.length === 0)
    throw new CommandError("item-not-found", `No item ${identifier}.`);
  // The earlier versions, oldest first, each once; never one that is
  // still valid, nor the ones behind it. The item may name such a one
  // without replacing it: while it waits, or once it is withdrawn. Such
  // an item also leaves what an item in effect replaces: that is the
  // other one's history, not its own.
  const all = oncePerIdentifier(validOf(documents), new Map());
  const inEffect = (f: Found) =>
    f.container !== "private" &&
    f.item.confirmation === undefined &&
    f.item.invalidatedAt === undefined;
  const left = new Set(validItems(all).map((f) => f.item.identifier));
  if (!all.some((f) => f.item.identifier === identifier && inEffect(f)))
    for (const f of all.filter(inEffect))
      for (const id of supersededBy(f.item)) left.add(id);
  const byId = new Map(
    documents.flatMap((d) =>
      d.check.ok ? [[d.check.item.identifier, d] as const] : [],
    ),
  );
  const start = copies.find((d) => d.check.ok);
  const earlier: OwnDocument[] =
    start?.check.ok === true
      ? earlierVersions(start.check.item, (id) => {
          const check = left.has(id) ? undefined : byId.get(id)?.check;
          return check?.ok === true ? check.item : undefined;
        }).map((id) => byId.get(id)!)
      : [];
  if (
    "ask" in confirmation &&
    !(await confirmation.ask({
      identifier,
      earlier: earlier.length,
      keepEarlier: options.keepEarlier,
    }))
  )
    return { result: { status: "not-deleted", identifier }, exit: 0 };

  const idOf = (d: OwnDocument) =>
    d.check.ok ? d.check.item.identifier : identifier;
  const deleteOne = async (d: OwnDocument) => {
    if (d.etag === null)
      throw stopError(stopped("delete", { status: "no-version" }));
    const gone = await remove(ctx.fetch, d.address, { ifMatch: d.etag });
    if (gone.status !== "deleted" && gone.status !== "not-found")
      throw stopError(stopped("delete", gone));
  };
  const deleted: string[] = [];
  const withdrawn: string[] = [];
  // Oldest first, then the item itself.
  for (const d of earlier) {
    if (!options.keepEarlier) {
      await deleteOne(d);
      deleted.push(idOf(d));
    } else if (d.check.ok && d.check.item.invalidatedAt === undefined) {
      const done = await withdrawAt(ctx.fetch, d.address, d.check.item, d.etag);
      if (done.status !== "withdrawn") throw stopError(done);
      withdrawn.push(idOf(d));
    } else withdrawn.push(idOf(d));
  }
  for (const d of copies) await deleteOne(d);
  deleted.push(identifier);
  ctx.report(
    `Deleted ${identifier} for good${
      earlier.length === 0
        ? ""
        : options.keepEarlier
          ? `; ${earlier.length.toString()} earlier versions withdrawn`
          : ` with ${earlier.length.toString()} earlier versions`
    }.`,
  );
  return {
    result: { status: "deleted", identifier, deleted, withdrawn },
    exit: 0,
  };
}
