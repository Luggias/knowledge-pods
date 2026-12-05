// What others share with the person (specification of the app, "Shared
// with me"; ADR-0055, ADR-0063): in each Pod of the source list, the
// items in the containers the grant directory of the person's default
// agent names, read signed in as the person, who is granted next to the
// agent (ADR-0006). Shown to the person only; nothing here reaches a
// model (ADR-0062).
import {
  list,
  parseItem,
  read,
  readGrantDirectory,
  validItems,
  type MemoryItem,
  type OwnPod,
} from "@knowledge-pods/core";
import { sourcePods } from "./sources.js";

// A Pod of someone else answers within these bounds, or not at all.
const limits = { timeoutMs: 10_000, maxBytes: 1024 * 1024 };
const maxContainers = 100;
const maxItems = 1000;

export type SharedPod =
  | {
      owner: string;
      pod: string;
      status: "ok";
      /** Valid items only (ADR-0016), with the topic they lie in. */
      items: { topic: string; item: MemoryItem }[];
    }
  /** The Pod did not answer, or answered more than is read. */
  | { owner: string; pod: string; status: "unreachable" };

export type SharedWithMe =
  | { status: "ok"; pods: SharedPod[] }
  /** The source list breaks a rule of specification 1.2. */
  | { status: "unusable" }
  | { status: "unreadable"; reason: string };

class TooMuch extends Error {}

async function readPod(
  fetchFn: typeof fetch,
  owner: string,
  pod: string,
  agent: string,
): Promise<SharedPod> {
  const kp = `${pod}knowledge-pods/`;
  const unreachable = { owner, pod, status: "unreachable" as const };
  const directory = await readGrantDirectory(fetchFn, kp, agent, {
    asReader: true,
  });
  if (directory.status === "none")
    return { owner, pod, status: "ok", items: [] };
  if (directory.status !== "ok") return unreachable;
  if (directory.containers.length > maxContainers) return unreachable;
  let count = 0;
  try {
    const found = await Promise.all(
      directory.containers.map(async (url) => {
        const listing = await list(fetchFn, url, limits);
        // A container no longer shared, or gone: nothing from it.
        if (listing.status !== "ok") return [];
        const members = listing.members.filter((m) => !m.endsWith("/"));
        count += members.length;
        if (count > maxItems) throw new TooMuch();
        const topic = url.slice(0, -1).split("/").pop() ?? "";
        const items = await Promise.all(
          members.map(async (address) => {
            const resource = await read(fetchFn, address, limits);
            if (resource.status !== "ok") return null;
            const check = parseItem(resource.body, address);
            return check.ok ? { item: check.item, container: topic } : null;
          }),
        );
        return items.filter((i) => i !== null);
      }),
    );
    return {
      owner,
      pod,
      status: "ok",
      items: validItems(found.flat()).map((e) => ({
        topic: e.container,
        item: e.item,
      })),
    };
  } catch (error) {
    if (error instanceof TooMuch) return unreachable;
    throw error;
  }
}

/**
 * Reads, signed in as the person (`fetchFn`), what each Pod of the
 * source list shares with the person's default agent `agent`.
 */
export async function sharedWithMe(
  fetchFn: typeof fetch,
  kp: string,
  own: OwnPod,
  agent: string,
): Promise<SharedWithMe> {
  const sources = await sourcePods(fetchFn, kp, own);
  if (sources.status !== "ok") return sources;
  const pods = await Promise.all(
    [...sources.pods].map(([owner, pod]) =>
      readPod(fetchFn, owner, pod, agent),
    ),
  );
  return { status: "ok", pods };
}
