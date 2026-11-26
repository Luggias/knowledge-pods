// `recall` over the own Pod (task 2.2): specification 1.4, "recall",
// built on ADR-0012 (what it returns), ADR-0016 (valid items only),
// ADR-0017 (fetch per request, nothing kept), ADR-0029 (rules and
// proposed rules), ADR-0041 (an item at two addresses during a rename)
// and ADR-0045 (an item without a topic). Reading the Pods of others
// follows with task 4.4; `others` and `unreachable` stay empty here.
import {
  list,
  parseItem,
  read,
  type MemoryItem,
  type Refusal,
} from "@knowledge-pods/core";
import { z } from "zod";
import { search } from "./search.js";

/** The user settings that bound `recall` (specification 1.4). */
export interface RecallSettings {
  returnAllUpTo: number;
  defaultLimit: number;
  maxLimit: number;
  maxResultChars: number;
}

export const defaultRecallSettings: RecallSettings = {
  returnAllUpTo: 30,
  defaultLimit: 10,
  maxLimit: 50,
  maxResultChars: 8000,
};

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
}

export interface RecallOutput {
  own: {
    facts: RecalledItem[];
    episodes: RecalledItem[];
    rules: RecalledItem[];
    proposedRules: RecalledItem[];
  };
  others: never[];
  omitted: number;
  unreachable: never[];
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

const topicIdentifier = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,39}$/)
  .refine((value) => value !== "private");

/** The input of `recall`, bounded by the settings. */
export const recallInputSchema = (settings: RecallSettings) =>
  z.object({
    query: z.string().min(1).max(1000),
    topics: z.array(topicIdentifier).min(1).max(20).optional(),
    limit: z.number().int().min(1).max(settings.maxLimit).optional(),
  });

const bounds = (settings: RecallSettings): Record<string, string> => ({
  query: "a string of 1 to 1000 characters",
  topics: "1 to 20 topic identifiers",
  limit: `an integer from 1 to ${settings.maxLimit}`,
});

// An item with where it lies.
interface Found {
  item: MemoryItem;
  /** The name of its container: a topic, or `private`. */
  container: string;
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

// Runs `task` on every value, a few at a time.
async function each<T, R>(
  values: readonly T[],
  task: (value: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const worker = async () => {
    while (next < values.length) {
      const index = next++;
      results[index] = await task(values[index]);
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return results;
}

const date = (item: MemoryItem) =>
  item.memoryType === "episodic" && item.occurredAt !== undefined
    ? item.occurredAt
    : item["prov:generatedAtTime"];

// Newest first; the identifier settles a tie, so that the order is the
// same on every call.
const newestFirst = (a: MemoryItem, b: MemoryItem) =>
  Date.parse(date(b)) - Date.parse(date(a)) ||
  a.identifier.localeCompare(b.identifier);

// One copy per identifier (ADR-0041): of two, the one under the new
// name of a pending rename, else the one in `private` (the copy
// ADR-0016 keeps), else the first by container name.
function oncePerIdentifier(
  found: Found[],
  renames: ReadonlyMap<string, string>,
): Found[] {
  const newNames = new Set(renames.values());
  const rank = (entry: Found) =>
    newNames.has(entry.container) ? 0 : entry.container === "private" ? 1 : 2;
  const kept = new Map<string, Found>();
  for (const entry of found) {
    const other = kept.get(entry.item.identifier);
    if (
      other === undefined ||
      rank(entry) < rank(other) ||
      (rank(entry) === rank(other) &&
        entry.container.localeCompare(other.container) < 0)
    )
      kept.set(entry.item.identifier, entry);
  }
  return [...kept.values()];
}

// Valid items only (ADR-0016): not withdrawn, and not named in
// `supersedes` by an item that is not withdrawn. A withdrawn new
// version replaces nothing, so the version before it is valid again.
function valid(found: Found[]): Found[] {
  const live = found.filter((entry) => entry.item.invalidatedAt === undefined);
  const replaced = new Set(
    live.flatMap((entry) =>
      entry.item.supersedes === undefined ? [] : [entry.item.supersedes],
    ),
  );
  return live.filter((entry) => !replaced.has(entry.item.identifier));
}

/**
 * Returns what the own Pod holds for `input.query`: the own rules, then
 * all other valid items if they are few, else those the search selects.
 * Nothing is kept between calls.
 */
export async function recall(
  input: RecallInput,
  context: RecallContext,
): Promise<RecallResult> {
  const { settings } = context;
  const parsed = recallInputSchema(settings).safeParse(input);
  if (!parsed.success) {
    // The message names the parameter and its bound, never the value.
    const parameter = String(parsed.error.issues[0]?.path[0] ?? "query");
    const bound = bounds(settings)[parameter] ?? "as the input schema says";
    return {
      status: "error",
      code: "invalid-input",
      message: `${parameter} must be ${bound}`,
    };
  }
  const { query, topics, limit } = parsed.data;
  const wanted = topics === undefined ? null : new Set(topics);

  let found: Found[];
  let invalidItems = 0;
  try {
    // The containers: every topic container and `private`, narrowed to
    // the named topics. `private` is no topic, so its items are
    // narrowed by their own `topic` below.
    const folder = reachable(await list(context.fetch, context.memory));
    const containers =
      folder?.status !== "ok"
        ? []
        : folder.members
            .filter((member) => member.endsWith("/"))
            .map((member) => ({
              url: member,
              name: decodeURIComponent(member.slice(0, -1).split("/").pop()!),
            }))
            .filter(
              ({ name }) =>
                wanted === null || name === "private" || wanted.has(name),
            );
    const perContainer = await each(containers, async ({ url, name }) => {
      const listing = reachable(await list(context.fetch, url));
      if (listing?.status !== "ok") return [];
      const items = listing.members.filter((member) => !member.endsWith("/"));
      return each(items, async (address): Promise<Found | "invalid" | null> => {
        const resource = reachable(await read(context.fetch, address));
        // Gone since the listing: nothing to return.
        if (resource === null) return null;
        const check = parseItem(resource.body, address);
        return check.ok ? { item: check.item, container: name } : "invalid";
      });
    });
    const read_ = perContainer.flat();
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

  const candidates = valid(
    oncePerIdentifier(found, context.pendingRenames ?? new Map()),
  ).filter(
    ({ item, container }) =>
      wanted === null ||
      container !== "private" ||
      (item.topic !== undefined && wanted.has(item.topic)),
  );

  // Procedural items of the own Pod (ADR-0029): confirmed ones lie in a
  // topic container and are rules; waiting ones in `private` are
  // proposed rules; declined ones are never returned.
  const procedural = candidates.filter(
    ({ item }) => item.memoryType === "procedural",
  );
  const rules = procedural
    .filter(({ container }) => container !== "private")
    .map(({ item }) => item)
    .sort(newestFirst);
  const proposedRules = procedural
    .filter(
      ({ item, container }) =>
        container === "private" && item.confirmation === "waiting",
    )
    .map(({ item }) => item)
    .sort(newestFirst);
  const others = candidates
    .filter(({ item }) => item.memoryType !== "procedural")
    .map(({ item }) => item)
    .sort(newestFirst);

  // Few items: all of them, newest first. Otherwise the search selects
  // at most `limit`, by relevance; equal relevance keeps the order by
  // date the items are given in.
  let selected = others;
  if (others.length > settings.returnAllUpTo) {
    const byIdentifier = new Map(others.map((item) => [item.identifier, item]));
    selected = search(
      others.map((item) => ({
        identifier: item.identifier,
        content: item.content,
        tags: item.tags,
      })),
      query,
      limit ?? settings.defaultLimit,
    ).map((identifier) => byIdentifier.get(identifier)!);
  }

  // The budget of characters, rules first: a rule cut from the result
  // would silently not be followed.
  const output: RecallOutput = {
    own: { facts: [], episodes: [], rules: [], proposedRules: [] },
    others: [],
    omitted: 0,
    unreachable: [],
    warnings: [...(context.warnings ?? [])],
  };
  if (invalidItems > 0) output.warnings.push("invalid-items");
  let left = settings.maxResultChars;
  let cut = false;
  const add = (
    items: MemoryItem[],
    into: (item: MemoryItem) => RecalledItem[],
  ) => {
    for (const item of items) {
      if (cut || left === 0) {
        output.omitted++;
        continue;
      }
      let content = item.content;
      if (content.length > left) {
        content = `${content.slice(0, left)}[cut]`;
        cut = true;
        output.warnings.push("result-cut");
      }
      left -= Math.min(item.content.length, left);
      into(item).push({
        identifier: item.identifier,
        content,
        topic: item.topic ?? null,
        memoryType: item.memoryType,
        author: item["prov:wasAttributedTo"],
        date: date(item),
      });
    }
  };
  add(rules, () => output.own.rules);
  add(proposedRules, () => output.own.proposedRules);
  // In the order of the selection, whatever the type.
  add(selected, (item) =>
    item.memoryType === "episodic" ? output.own.episodes : output.own.facts,
  );
  return { status: "ok", output, invalidItems };
}
