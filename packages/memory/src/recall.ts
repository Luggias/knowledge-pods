// `recall` over the own Pod (task 2.2): specification 1.4, "recall",
// built on ADR-0012 (what it returns), ADR-0016 (valid items only),
// ADR-0017 (fetch per request, nothing kept), ADR-0029 (rules and
// proposed rules), ADR-0041 (an item at two addresses during a rename)
// and ADR-0045 (an item without a topic); and across Pods (task 4.4):
// the containers the grant directories of the session's agent list in
// the Pods of others (ADR-0004), their items apart from the own ones.
import {
  appFolder,
  defaultSettings,
  isTopicIdentifier,
  list,
  webId,
  type MemoryItem,
  type RecallSettings,
  type Refusal,
  checkSourceEntry,
  type OwnPod,
  validItems,
  itemDate,
  oncePerIdentifier,
  readContainers,
  readSharedPod,
  type OtherStatus,
} from "@knowledge-pods/core";
import { z } from "zod";
import { maxQueryTerms, queryTerms, search } from "./search.js";

/**
 * The defaults of the settings that bound `recall`; core holds them and
 * their ranges, with the preferences document (specification 1.4).
 */
export const defaultRecallSettings: Readonly<RecallSettings> = defaultSettings;

export interface RecallInput {
  query: string;
  topics?: string[];
  limit?: number;
}

export interface RecallContext {
  /** Signed in as the owner's agent; the library never signs in. */
  fetch: typeof fetch;
  /** The address of `<kp>memory/` in the own Pod. */
  memory: string;
  settings: RecallSettings;
  /**
   * Renames that are pending, old topic to new one, from the topic
   * list (`kp:renamedTo`, specification 1.2). An item that lies under
   * both names is returned once, under the new one.
   */
  pendingRenames?: ReadonlyMap<string, string>;
  /**
   * Warnings the memory server found when it started, such as
   * `settings-defaults`; they are part of every result.
   */
  warnings?: readonly string[];
  /**
   * The WebID of the agent `fetch` is signed in as: the grant directory
   * it reads in the Pod of someone else is named after it (ADR-0004).
   * Needed when `others` names a Pod and holds at most 20 entries.
   */
  agent?: string;
  /**
   * The Pods of others the session asks, each with its owner's WebID
   * and its root, ending with a slash: the source list of ADR-0055.
   * None when left out. One entry the rules of specification 1.2 ("The
   * source list") refuse makes all of them unusable (#204), and so do
   * more than 20 entries: no Pod of it is read and the result warns
   * `sources-unusable`.
   */
  others?: readonly OtherPod[];
  /**
   * The owner's WebID, as the agent's own document names it, and the
   * own Pod's root, as the `pod` start value writes it: what an entry of
   * `others` must not name. Needed when `others` names a Pod and holds
   * at most 20 entries.
   */
  own?: OwnPod;
  /**
   * How long reading the Pod of someone else may take as a whole before
   * the Pod counts as not answering; 10 seconds when left out.
   */
  othersTimeoutMs?: number;
}

/** The Pod of someone else: its owner's WebID and its root. */
export interface OtherPod {
  owner: string;
  pod: string;
  /** The handle the source list gives the person, if any (ADR-0073). */
  handle?: string;
}

/** An item as `recall` returns it. */
export interface RecalledItem {
  identifier: string;
  content: string;
  /** Null for an own item that waits without a topic (ADR-0045). */
  topic: string | null;
  memoryType: "semantic" | "episodic" | "procedural";
  author: string;
  /** `occurredAt` of an episodic item, else `prov:generatedAtTime`. */
  date: string;
  /**
   * As in `remember`: in its topic container (`stored`), confirmed for
   * its readers (`released`), held back until the owner confirms it
   * (`waiting`), or kept private by the owner (`declined`).
   */
  state: "stored" | "released" | "waiting" | "declined";
}

/** Why the Pod of someone else could not be read. */
export type { OtherStatus };

/** An item of someone else as `recall` returns it (ADR-0012). */
export interface OtherItem {
  identifier: string;
  content: string;
  /** The name of its container, always a topic identifier. */
  topic: string;
  memoryType: "semantic" | "episodic" | "procedural";
  author: string;
  date: string;
  onwardSharing: "allowed" | "ask" | "forbidden";
}

export interface RecallOutput {
  own: {
    facts: RecalledItem[];
    episodes: RecalledItem[];
    rules: RecalledItem[];
    proposedRules: RecalledItem[];
  };
  /** One entry per Pod, in the order the Pods were given. */
  others: {
    owner: string;
    pod: string;
    handle?: string;
    items: OtherItem[];
  }[];
  omitted: number;
  /**
   * Pods of others that could not be read, with the HTTP status, "no
   * answer", or "invalid answer" for one the session cannot use (no
   * Turtle, or beyond the bounds of what is read), so that a missing
   * answer is not read as nothing shared.
   */
  unreachable: { owner: string; pod: string; status: OtherStatus }[];
  warnings: string[];
}

export type RecallResult =
  /**
   * `invalidItems`: how many items failed a check of specification 1.1
   * and were left out, for the text the memory server renders.
   */
  | { status: "ok"; output: RecallOutput; invalidItems: number }
  | {
      status: "error";
      code: "invalid-input" | "own-pod-unreachable";
      message: string;
    };

const topicIdentifier = z.string().refine(isTopicIdentifier);

/** The input of `recall`, bounded by the settings. */
export const recallInputSchema = (settings: RecallSettings) =>
  z.strictObject({
    // `abort`: a query too long is refused before its terms are
    // counted, which would split all of it. The description carries
    // the bound on terms into the JSON Schema the model sees.
    query: z
      .string()
      .min(1)
      .max(1000, { abort: true })
      .refine((query) => queryTerms(query).length <= maxQueryTerms)
      .describe(
        `What to look for: at most ${maxQueryTerms} distinct terms; a repeated term counts once.`,
      ),
    topics: z
      .array(topicIdentifier)
      .max(20)
      .optional()
      .describe(
        "Topic identifiers of the user's topic list, such as work or food; never the name of a person. Leave it out to search every topic, in the user's own Pod and in what others shared.",
      ),
    limit: z.number().int().min(1).max(settings.maxLimit).optional(),
  });

// The ranges of "User settings" (specification 1.4). The memory server
// reads the preferences document and falls back to the defaults; a
// settings object outside the ranges is a bug of the caller.
const recallSettingsSchema = z
  .object({
    returnAllUpTo: z.number().int().min(1).max(1000),
    defaultLimit: z.number().int().min(1),
    maxLimit: z.number().int().min(1).max(200),
    maxResultChars: z.number().int().min(1000).max(100000),
  })
  .refine((settings) => settings.defaultLimit <= settings.maxLimit);

const bounds = (settings: RecallSettings): Record<string, string> => ({
  query: `a string of 1 to 1000 characters, with at most ${maxQueryTerms} distinct terms`,
  topics: "at most 20 topic identifiers",
  limit: `an integer from 1 to ${settings.maxLimit}`,
});

// An item with where it lies.
interface Found {
  item: MemoryItem;
  /** The name of its container: a topic, or `private`. */
  container: string;
  /** The Pod of someone else it was read from; none for an own item. */
  from?: OtherPod;
}

// The items of others that fit `budget` characters of content, in the
// order given (#220; Amelia's review of #223). Each of the `pods` Pods
// given first gets an equal part, so that no contact's items change
// another's part; of its items, in their turns, each that fits what is
// left of it is added. What the Pods did not use then goes to the items
// that did not fit their part, in the same order. An item is never cut.
// So one contact's items, many or long, cannot push out another's.
function fairShare(entries: Found[], budget: number, pods: number): Found[] {
  const part = Math.floor(budget / Math.max(pods, 1));
  const room = new Map<OtherPod | undefined, number>();
  for (const { from } of entries) room.set(from, part);
  const taken = new Set<Found>();
  let left = budget;
  for (const entry of entries) {
    const size = entry.item.content.length;
    if (size <= room.get(entry.from)!) {
      room.set(entry.from, room.get(entry.from)! - size);
      left -= size;
      taken.add(entry);
    }
  }
  for (const entry of entries) {
    const size = entry.item.content.length;
    if (!taken.has(entry) && size <= left) {
      left -= size;
      taken.add(entry);
    }
  }
  return entries.filter((entry) => taken.has(entry));
}

class Unreachable extends Error {}

// A refusal in the own Pod that is not "does not exist" means the Pod
// cannot be read: no answer, 401, 403 or an error of the server.
function reachable<T extends { status: string }>(
  result: T | Refusal,
): Exclude<T, Refusal> | null {
  if (result.status === "not-found") return null;
  if (
    result.status === "unreachable" ||
    result.status === "unauthorized" ||
    result.status === "forbidden" ||
    result.status === "failed"
  )
    throw new Unreachable();
  return result as Exclude<T, Refusal>;
}

// How many Pods of others one call reads, and what their items together
// may take, before anything is searched: the index costs many times the
// bytes it is built over, and several Pods within the bounds core reads
// them in could still take the memory server down (#220).
const callBounds = {
  /**
   * Entries of the source list; one more makes it unusable, so that the
   * memory a call needs stays bounded (Lukas, 2026-12-06, #97).
   */
  pods: 20,
  /** Content and tags over all Pods of others in one call. */
  charsPerCall: 1_000_000,
  /** Items over all Pods of others in one call. */
  itemsPerCall: 2000,
} as const;

// Newest first; the identifier settles a tie, so that the order is the
// same on every call.
const newestFirst = (a: MemoryItem, b: MemoryItem) =>
  Date.parse(itemDate(b)) - Date.parse(itemDate(a)) ||
  a.identifier.localeCompare(b.identifier);

// The entries of several lists in turn: the first of each list, then
// the second of each, and so on, each with the index of its list.
function inTurn<T>(lists: readonly T[][]): { entry: T; pod: number }[] {
  const turns: { entry: T; pod: number }[] = [];
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let turn = 0; turn < longest; turn++)
    lists.forEach((list, pod) => {
      if (turn < list.length) turns.push({ entry: list[turn], pod });
    });
  return turns;
}

// The valid items the Pod of someone else shares with the session, or
// why it could not be read; whatever goes wrong there costs that Pod
// only, never the call (core's readSharedPod).
async function readOther(
  fetchFn: typeof fetch,
  other: OtherPod,
  kp: string,
  agent: string,
  timeoutMs: number,
): Promise<Found[] | { status: OtherStatus }> {
  const found = await readSharedPod(fetchFn, kp, agent, timeoutMs);
  return Array.isArray(found)
    ? found.map((entry) => ({ ...entry, from: other }))
    : found;
}

/**
 * Returns what the own Pod holds for `input.query`, and what the Pods
 * of others share with the session: the own rules, then all other own
 * valid items if they are few, else those the search selects, then the
 * items of others, within one cap per call and selected the same way
 * among themselves, each Pod in turn. Nothing is kept between calls.
 */
export async function recall(
  input: RecallInput,
  context: RecallContext,
): Promise<RecallResult> {
  const { settings } = context;
  if (!recallSettingsSchema.safeParse(settings).success)
    throw new TypeError("the settings of recall are outside their ranges");
  const parsed = recallInputSchema(settings).safeParse(input);
  if (!parsed.success) {
    const { issues } = parsed.error;
    // A key the schema does not name has no path, so it gets a message
    // of its own, which lists the parameters and does not repeat the key.
    if (issues.some((issue) => issue.code === "unrecognized_keys"))
      return {
        status: "error",
        code: "invalid-input",
        message: "unknown parameter; the parameters are query, topics, limit",
      };
    // The message names the parameter and its bound, never the value.
    const parameter = String(issues[0]?.path[0] ?? "query");
    const bound = bounds(settings)[parameter] ?? "as the input schema says";
    return {
      status: "error",
      code: "invalid-input",
      message: `${parameter} must be ${bound}`,
    };
  }
  const { query, limit } = parsed.data;
  // An empty list, as a small model sends it for "no topic", narrows
  // nothing (specification 1.4).
  const topics =
    parsed.data.topics?.length === 0 ? undefined : parsed.data.topics;
  // The Pods of others, as app folders, checked by the rules of the
  // source list (specification 1.2, #204): one entry that names the
  // owner, lies in or around the own Pod or another entry's, or breaks
  // the address rules makes them all unusable, so that no own item ever
  // comes back as someone else's. So does a list with more entries than
  // `callBounds.pods`, whose entries are then not checked (#97). A
  // missing agent or owner is a bug of the caller, thrown before
  // anything is sent, for a list within its bound.
  const sources = context.others ?? [];
  let sourcesUnusable = sources.length > callBounds.pods;
  const otherPods = new Map<string, OtherPod>();
  const checked: OtherPod[] = [];
  for (const other of sourcesUnusable ? [] : sources) {
    if (context.agent === undefined || context.own === undefined)
      throw new TypeError(
        "recall across Pods needs the agent's WebID and the own Pod",
      );
    webId(context.agent);
    if (checkSourceEntry(other, context.own, checked) !== null) {
      sourcesUnusable = true;
      otherPods.clear();
      break;
    }
    checked.push(other);
    otherPods.set(appFolder(`${other.pod}knowledge-pods/`), other);
  }
  const renames = context.pendingRenames ?? new Map<string, string>();
  // During a pending rename the old and the new name are one topic
  // (ADR-0041): the copy that is returned lies under the new name, and
  // an item the rename has not reached yet still lies under the old
  // one, or waits in `private` with the old `topic`.
  const wanted =
    topics === undefined
      ? null
      : new Set(
          topics.flatMap((topic) => [
            topic,
            ...[...renames].flatMap(([from, to]) =>
              from === topic ? [to] : to === topic ? [from] : [],
            ),
          ]),
        );

  let found: Found[];
  let invalidItems = 0;
  try {
    // The containers: `private` and every container whose name, as the
    // server writes it, is a topic identifier (specification 1.2);
    // anything else in the folder is no topic and is not read. All of
    // them are fetched, also with `topics` given: which item is valid
    // follows from links that may lie in another container (ADR-0016),
    // so narrowing comes after.
    const folder = reachable(await list(context.fetch, context.memory));
    const containers =
      folder?.status !== "ok"
        ? []
        : folder.members
            .filter((member) => member.endsWith("/"))
            .map((member) => ({
              url: member,
              name: member.slice(0, -1).split("/").pop()!,
            }))
            .filter(
              ({ name }) =>
                name === "private" || topicIdentifier.safeParse(name).success,
            );
    const read_ = await readContainers(context.fetch, containers, reachable);
    invalidItems = read_.filter((entry) => entry === "invalid").length;
    found = read_.filter(
      (entry): entry is Found => entry !== null && entry !== "invalid",
    );
  } catch (error) {
    if (!(error instanceof Unreachable)) throw error;
    return {
      status: "error",
      code: "own-pod-unreachable",
      message: "The own Pod does not answer or refuses the sign-in.",
    };
  }

  // The Pods of others, each on its own: one that cannot be read is
  // listed as unreachable and takes nothing from the rest.
  const unreachable: RecallOutput["unreachable"] = [];
  const theirs: Found[][] = [];
  const answers = await Promise.all(
    [...otherPods].map(([kp, other]) =>
      readOther(
        context.fetch,
        other,
        kp,
        context.agent!,
        context.othersTimeoutMs ?? 10_000,
      ),
    ),
  );
  [...otherPods.values()].forEach((other, index) => {
    const answer = answers[index];
    if (Array.isArray(answer)) theirs.push(answer);
    else unreachable.push({ ...other, status: answer.status });
  });

  // Narrowed to the named topics: a topic container by its name; an own
  // item in `private`, which is no topic, by its own `topic`. A pending
  // rename joins two own topics, never a topic of someone else: for
  // their items `topics` never widens (specification 1.4).
  const named = ({ item, container }: Found) =>
    wanted === null ||
    (container === "private"
      ? item.topic !== undefined && wanted.has(item.topic)
      : wanted.has(container));
  const asked = topics === undefined ? null : new Set(topics);
  const candidates = validItems(oncePerIdentifier(found, renames)).filter(
    named,
  );

  // Procedural items of the own Pod (ADR-0029): confirmed ones lie in a
  // topic container and are rules; waiting ones in `private` are
  // proposed rules; declined ones are never returned. Only the rules
  // are always candidates. A proposed rule is one of the other valid
  // items: every procedural item is held back first, so they pile up
  // until the owner confirms them, and outside the limits they would
  // fill the result and push out every fact.
  const procedural = candidates.filter(
    ({ item }) => item.memoryType === "procedural",
  );
  // A held-back item that lies in a topic container against invariant 5
  // of specification 1.1 is no rule.
  const rules = procedural.filter(
    ({ item, container }) =>
      container !== "private" && item.confirmation === undefined,
  );
  // The other own valid items, and the items of others, procedural ones
  // among them (ADR-0029: a rule of someone else is data until the user
  // adopts it). The two are selected apart, the own ones first: what
  // the Pod of someone else holds, and the dates and words its owner
  // chose, must not decide which own items come back.
  const others = candidates.filter(
    ({ item, container }) =>
      item.memoryType !== "procedural" ||
      (container === "private" && item.confirmation === "waiting"),
  );
  const byDate = (a: Found, b: Found) => newestFirst(a.item, b.item);
  rules.sort(byDate);
  others.sort(byDate);
  const perPod = theirs.map((items) =>
    items
      .filter(({ container }) => asked === null || asked.has(container))
      .sort(byDate),
  );

  // One cap per call over the items of all Pods of others together,
  // before anything is searched (#220). The Pods take turns, each with
  // its newest item, then its next, whatever dates they claim: equal
  // turns, not equal room. The first item that does not fit, and every
  // one after it of every Pod, is omitted.
  const kept = perPod.map((): Found[] => []);
  let capOmitted = 0;
  let chars = 0;
  let items = 0;
  let full = false;
  for (const { entry, pod } of inTurn(perPod)) {
    const size =
      entry.item.content.length +
      entry.item.tags.reduce((sum, tag) => sum + tag.length, 0);
    full ||=
      items >= callBounds.itemsPerCall ||
      chars + size > callBounds.charsPerCall;
    if (full) capOmitted++;
    else {
      kept[pod].push(entry);
      chars += size;
      items++;
    }
  }

  // Few items: all of them, the own newest first, those of others newest
  // first per Pod, the Pods in turn. Otherwise the search selects
  // at most `limit`, by relevance; equal relevance keeps the order by
  // date the items are given in. By position, not by identifier: two
  // Pods may hold an item under the same identifier.
  const searched = (entries: Found[]) =>
    search(
      entries.map(({ item }, index) => ({
        identifier: String(index),
        content: item.content,
        tags: item.tags,
      })),
      query,
      limit ?? settings.defaultLimit,
    ).map((index) => entries[Number(index)]);
  const select = (entries: Found[]) =>
    entries.length <= settings.returnAllUpTo ? entries : searched(entries);
  // The items of others the same way, among themselves, but each Pod is
  // ranked on its own and the Pods take turns, the best item of each,
  // then the next of each, so that one contact's words or dates cannot
  // push out the others (#220). `limit` holds for all of them together.
  // Each Pod given gets an equal part of `returnAllUpTo`, whether it has
  // items or not: a Pod within its part gives all its items, a larger
  // one is searched, so that the number of one contact's items, none
  // included, never decides whether another contact's are searched away
  // (Lukas, 2026-12-05, review of #223). Only when every Pod is within
  // its part does `limit` not cut; so one Pod above its part makes
  // `limit` cut the others too, a limit recorded in specification 1.4.
  const part = Math.floor(settings.returnAllUpTo / Math.max(otherPods.size, 1));
  const theirsInTurn = inTurn(
    kept.map((pod) => (pod.length <= part ? pod : searched(pod))),
  ).map(({ entry }) => entry);
  const theirsSelected = kept.every((pod) => pod.length <= part)
    ? theirsInTurn
    : theirsInTurn.slice(0, limit ?? settings.defaultLimit);

  // The budget of characters, rules first: a rule cut from the result
  // would silently not be followed. Then the other own items, then the
  // items of others.
  const output: RecallOutput = {
    own: { facts: [], episodes: [], rules: [], proposedRules: [] },
    others: [],
    omitted: capOmitted,
    unreachable,
    warnings: [...(context.warnings ?? [])],
  };
  if (sourcesUnusable && !output.warnings.includes("sources-unusable"))
    output.warnings.push("sources-unusable");
  if (invalidItems > 0) output.warnings.push("invalid-items");
  let left = settings.maxResultChars;
  let cut = false;
  const marker = "[cut]";
  const groups = new Map<OtherPod, OtherItem[]>();
  const add = (
    entries: Found[],
    into: (item: MemoryItem) => RecalledItem[],
  ) => {
    for (const { item, container, from } of entries) {
      let content = item.content;
      if (!cut && content.length > left) {
        // The first item that does not fit whole ends the result. The
        // marker counts, so the cut item stays within the budget; with
        // no room for a character before the marker the item is
        // omitted, not returned as an empty cut.
        cut = true;
        if (left > marker.length) {
          let end = left - marker.length;
          // Not in the middle of a character that takes two units.
          if (/[\uD800-\uDBFF]/.test(content[end - 1])) end--;
          if (end > 0) {
            content = `${content.slice(0, end)}${marker}`;
            output.warnings.push("result-cut");
          } else content = "";
        } else content = "";
      } else if (cut) content = "";
      if (content === "") {
        output.omitted++;
        continue;
      }
      left -= content.length;
      if (from !== undefined) {
        if (!groups.has(from)) groups.set(from, []);
        groups.get(from)!.push({
          identifier: item.identifier,
          content,
          // A grant directory names topic containers only (core), so
          // the name of the container is a topic identifier.
          topic: container,
          memoryType: item.memoryType,
          author: item["prov:wasAttributedTo"],
          date: itemDate(item),
          onwardSharing: item.onwardSharing,
        });
        continue;
      }
      into(item).push({
        identifier: item.identifier,
        content,
        // The container decides who reads an item, so its name is the
        // topic shown; an item in `private` names its own, or none.
        topic: container === "private" ? (item.topic ?? null) : container,
        memoryType: item.memoryType,
        author: item["prov:wasAttributedTo"],
        date: itemDate(item),
        // What lies in `private` waits, also without `confirmation`
        // against invariant 5 of specification 1.1.
        state:
          item.confirmation ??
          (container === "private"
            ? "waiting"
            : item.releasedAt === undefined
              ? "stored"
              : "released"),
      });
    }
  };
  add(rules, () => output.own.rules);
  // In the order of the selection, whatever the type.
  const ownKind = (item: MemoryItem) =>
    item.memoryType === "procedural"
      ? output.own.proposedRules
      : item.memoryType === "episodic"
        ? output.own.episodes
        : output.own.facts;
  add(select(others), ownKind);
  // The items of others share what the own items left, never cut: after
  // a cut own item none of them comes back.
  const fitting = cut ? [] : fairShare(theirsSelected, left, otherPods.size);
  output.omitted += theirsSelected.length - fitting.length;
  add(fitting, ownKind);
  // One entry per Pod, in the order the Pods were given.
  for (const other of otherPods.values()) {
    const items = groups.get(other);
    if (items !== undefined) output.others.push({ ...other, items });
  }
  return { status: "ok", output, invalidItems };
}
