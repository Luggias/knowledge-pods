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
   * Needed when `others` names a Pod.
   */
  agent?: string;
  /**
   * The Pods of others the session asks, each with its owner's WebID
   * and its root, ending with a slash: the source list of ADR-0055.
   * None when left out. One entry the rules of specification 1.2 ("The
   * source list") refuse makes all of them unusable (#204).
   */
  others?: readonly OtherPod[];
  /**
   * The owner's WebID, as the agent's own document names it, and the
   * own Pod's root, as the `pod` start value writes it: what an entry of
   * `others` must not name. Needed when `others` names a Pod.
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
  others: { owner: string; pod: string; items: OtherItem[] }[];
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
    topics: z.array(topicIdentifier).min(1).max(20).optional(),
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
  topics: "1 to 20 topic identifiers",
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

// Newest first; the identifier settles a tie, so that the order is the
// same on every call.
const newestFirst = (a: MemoryItem, b: MemoryItem) =>
  Date.parse(itemDate(b)) - Date.parse(itemDate(a)) ||
  a.identifier.localeCompare(b.identifier);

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
 * items of others, selected the same way among themselves. Nothing is
 * kept between calls.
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
  const { query, topics, limit } = parsed.data;
  // The Pods of others, as app folders, checked by the rules of the
  // source list (specification 1.2, #204): one entry that names the
  // owner, lies in or around the own Pod or another entry's, or breaks
  // the address rules makes them all unusable, so that no own item ever
  // comes back as someone else's. A missing agent or owner is a bug of
  // the caller, thrown before anything is sent.
  const otherPods = new Map<string, OtherPod>();
  let sourcesUnusable = false;
  const checked: OtherPod[] = [];
  for (const other of context.others ?? []) {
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
  const theirs: Found[] = [];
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
    if (Array.isArray(answer)) theirs.push(...answer);
    else unreachable.push({ ...other, status: answer.status });
  });

  // Narrowed to the named topics: a topic container by its name, in
  // every Pod; an own item in `private`, which is no topic, by its own
  // `topic`.
  const named = ({ item, container }: Found) =>
    wanted === null ||
    (container === "private"
      ? item.topic !== undefined && wanted.has(item.topic)
      : wanted.has(container));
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
  const shared_ = theirs.filter(named);
  const byDate = (a: Found, b: Found) => newestFirst(a.item, b.item);
  rules.sort(byDate);
  others.sort(byDate);
  shared_.sort(byDate);

  // Few items: all of them, newest first. Otherwise the search selects
  // at most `limit`, by relevance; equal relevance keeps the order by
  // date the items are given in. By position, not by identifier: two
  // Pods may hold an item under the same identifier.
  const select = (entries: Found[]) =>
    entries.length <= settings.returnAllUpTo
      ? entries
      : search(
          entries.map(({ item }, index) => ({
            identifier: String(index),
            content: item.content,
            tags: item.tags,
          })),
          query,
          limit ?? settings.defaultLimit,
        ).map((index) => entries[Number(index)]);
  const selected = [...select(others), ...select(shared_)];

  // The budget of characters, rules first: a rule cut from the result
  // would silently not be followed. Then the other own items, then the
  // items of others.
  const output: RecallOutput = {
    own: { facts: [], episodes: [], rules: [], proposedRules: [] },
    others: [],
    omitted: 0,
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
  add(selected, (item) =>
    item.memoryType === "procedural"
      ? output.own.proposedRules
      : item.memoryType === "episodic"
        ? output.own.episodes
        : output.own.facts,
  );
  // One entry per Pod, in the order the Pods were given.
  for (const other of otherPods.values()) {
    const items = groups.get(other);
    if (items !== undefined) output.others.push({ ...other, items });
  }
  return { status: "ok", output, invalidItems };
}
