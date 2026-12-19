// Reading what the Pod of someone else shares with an agent (task 4.4,
// ADR-0004): the containers its grant directory for the agent lists,
// within one deadline and one byte budget per Pod, a few requests at a
// time. In core, so that the reader's `recall` and the owner's view of
// what others share (the app's Shared with me) read within the same
// bounds. A gate says what a refusal means for the Pod being read.
import { readGrantDirectory } from "./grants.js";
import { parseItem, type MemoryItem } from "./item.js";
import { list, noRedirect, read, type Refusal } from "./solid.js";
import { validItems, type ContainedItem } from "./valid.js";

/** Why the Pod of someone else could not be read (specification 1.4). */
export type OtherStatus = number | "no answer" | "invalid answer";

/** What a refusal means: null for "not there", or it throws. */
export type Gate = <T extends { status: string }>(
  result: T | Refusal,
) => Exclude<T, Refusal> | null;

// The Pod of someone else cannot be read: no answer, a status that is
// no refusal of the resource, or an answer the session cannot use
// (specification 1.4, `unreachable`).
class OtherUnreachable extends Error {
  constructor(readonly status: OtherStatus) {
    super();
  }
}

// What is read from the Pod of someone else at most. Its server decides
// what it answers, so nothing it sends may make the call long or large,
// nor what is searched afterwards: a grant directory names topics (the
// own Pod has ten by default). `remember` takes at most 8000 characters
// of content (specification 1.4), but nothing checks an item when it is
// read, so a longer one of someone else is left out here.
const otherBounds = {
  containers: 100,
  itemsPerContainer: 1000,
  bytesPerAnswer: 1_000_000,
  /** Over all answers of one Pod in one call. */
  bytesPerPod: 10_000_000,
  /** As much as `remember` takes (specification 1.4). */
  contentChars: 8000,
  tags: 10,
  tagChars: 40,
  /** `author` and `date` reach the result outside the budget. */
  authorChars: 2048,
  dateChars: 40,
} as const;

// An answer whose body ends with an error once it is longer than
// `max`, or once `budget`, which all answers of one Pod share, is used
// up. A status no Response can hold is no usable answer; it must not
// throw, since what someone else's server sends costs that Pod only.
function capped(
  response: Response,
  max: number,
  budget: { left: number },
): Response {
  if (response.status < 200 || response.status > 599)
    throw new OtherUnreachable("invalid answer");
  if (response.body === null) return response;
  let seen = 0;
  const body = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        seen += chunk.byteLength;
        budget.left -= chunk.byteLength;
        if (seen > max || budget.left < 0)
          controller.error(new OtherUnreachable("invalid answer"));
        else controller.enqueue(chunk);
      },
    }),
  );
  return new Response(body, {
    status: response.status,
    headers: response.headers,
  });
}

// In the Pod of someone else 403 and 404 mean "not shared with this
// session", also for a container its grant directory still lists
// (ADR-0004: the Solid server decides, the directory decides nothing).
function shared<T extends { status: string }>(
  result: T | Refusal,
): Exclude<T, Refusal> | null {
  if (result.status === "not-found" || result.status === "forbidden")
    return null;
  if (result.status === "unreachable") throw new OtherUnreachable("no answer");
  if (result.status === "unauthorized") throw new OtherUnreachable(401);
  if (result.status === "failed") {
    // A 2xx answer that failed is a body that is no Turtle.
    const { httpStatus } = result as { httpStatus: number };
    throw new OtherUnreachable(
      httpStatus < 300 ? "invalid answer" : httpStatus,
    );
  }
  return result as Exclude<T, Refusal>;
}

// Runs `task` on every value, a few at a time. Each request of the own
// Pod is bounded by core's limits (30 seconds, 10 MiB); nothing bounds
// how many items it holds or how long all of them take.
async function each<T, R>(
  values: readonly T[],
  task: (value: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  // After a failure nothing more is started: the call is over.
  let failed = false;
  const worker = async () => {
    while (!failed && next < values.length) {
      const index = next++;
      try {
        results[index] = await task(values[index]);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return results;
}

/** The date an item is ordered by: when it happened, else when it was written. */
export const itemDate = (item: MemoryItem) =>
  item.memoryType === "episodic" && item.occurredAt !== undefined
    ? item.occurredAt
    : item["prov:generatedAtTime"];

// One copy per identifier (ADR-0041): of two, the one under the new
// name of a pending rename, else the one in `private` (the copy
// ADR-0016 keeps), else the first by container name.
export function oncePerIdentifier<T extends ContainedItem>(
  found: readonly T[],
  renames: ReadonlyMap<string, string>,
): T[] {
  const newNames = new Set(renames.values());
  const rank = (entry: T) =>
    newNames.has(entry.container) ? 0 : entry.container === "private" ? 1 : 2;
  const kept = new Map<string, T>();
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

// Every item of the containers, with `gate` deciding what a refusal
// means: for the own Pod that it cannot be read, for the Pod of someone
// else that the resource is not shared.
export async function readContainers(
  fetchFn: typeof fetch,
  containers: readonly { url: string; name: string }[],
  gate: Gate,
  /** Called with the number of items of a container before they are read. */
  bound: (items: number) => void = () => {},
): Promise<(ContainedItem | "invalid" | null)[]> {
  const perContainer = await each(containers, async ({ url, name }) => {
    const listing = gate(await list(fetchFn, url));
    if (listing?.status !== "ok") return [];
    const items = listing.members.filter((member) => !member.endsWith("/"));
    bound(items.length);
    return each(
      items,
      async (address): Promise<ContainedItem | "invalid" | null> => {
        const resource = gate(await read(fetchFn, address));
        // Gone since the listing: nothing to return.
        if (resource === null) return null;
        const check = parseItem(resource.body, address);
        return check.ok ? { item: check.item, container: name } : "invalid";
      },
    );
  });
  return perContainer.flat();
}

// The valid items the Pod of someone else shares with the session: the
// containers its grant directory for the session's agent lists
// (ADR-0004), or why the Pod could not be read. Which item is valid is
// settled within that Pod alone: an item never replaces one of another
// owner (ADR-0016: "Only the owner's own items are replaced"). An item
// that fails a check, that is held back against invariant 5 of
// specification 1.1, or whose content, author or date is longer than
// any real one, is left out; it is its owner's to repair, so it is
// not counted. Whatever that Pod answers, or not in time, costs that
// Pod only, never the call; an error of our own is thrown.
export async function readSharedPod(
  fetchFn: typeof fetch,
  kp: string,
  agent: string,
  timeoutMs: number,
): Promise<ContainedItem[] | { status: OtherStatus }> {
  // One deadline for the whole Pod, and every request still running is
  // given up when the reading ends, however it ends.
  const stop = new AbortController();
  const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(timeoutMs)]);
  // The whole read is raced against it too: a fetch that does not honour
  // the signal everywhere (a renewal of the signed-in fetch ignores it)
  // would otherwise hold the call past the deadline, up to core's limit
  // per request.
  const deadline = new Promise<never>((_, reject) =>
    signal.addEventListener("abort", () => reject(signal.reason as Error), {
      once: true,
    }),
  );
  const budget = { left: otherBounds.bytesPerPod };
  const safe = noRedirect(fetchFn);
  const bounded: typeof fetch = async (input, init) =>
    capped(
      await safe(input, { ...init, signal }),
      otherBounds.bytesPerAnswer,
      budget,
    );
  const readAll = async (): Promise<ContainedItem[]> => {
    const directory = shared(
      await readGrantDirectory(bounded, kp, agent, { asReader: true }),
    );
    // No directory, or one this session may not read: nothing is
    // shared with it in that Pod (specification 1.2).
    if (directory?.status !== "ok") return [];
    if (directory.containers.length > otherBounds.containers)
      throw new OtherUnreachable("invalid answer");
    const containers = directory.containers.map((url) => ({
      url,
      name: url.slice(0, -1).split("/").pop()!,
    }));
    const read_ = await readContainers(bounded, containers, shared, (items) => {
      if (items > otherBounds.itemsPerContainer)
        throw new OtherUnreachable("invalid answer");
    });
    const found = read_.filter(
      (entry): entry is ContainedItem =>
        entry !== null &&
        entry !== "invalid" &&
        entry.item.confirmation === undefined &&
        entry.item.content.length <= otherBounds.contentChars &&
        entry.item.tags.length <= otherBounds.tags &&
        entry.item.tags.every((tag) => tag.length <= otherBounds.tagChars) &&
        entry.item["prov:wasAttributedTo"].length <= otherBounds.authorChars &&
        itemDate(entry.item).length <= otherBounds.dateChars,
    );
    return validItems(oncePerIdentifier(found, new Map()));
  };
  try {
    return await Promise.race([readAll(), deadline]);
  } catch (error) {
    if (error instanceof OtherUnreachable) return { status: error.status };
    // Given up at the deadline: no usable answer. A network failure of
    // that Pod already is a status (core); anything else is a bug of
    // ours and must not pass for a Pod that does not answer.
    if (signal.aborted) return { status: "no answer" };
    throw error;
  } finally {
    stop.abort();
  }
}
