// What others share with the person (specification of the app, "Shared
// with me"; ADR-0055, ADR-0063): in each Pod of the source list, the
// items in the containers the grant directory of the person's default
// agent names, read signed in as the person, who is granted next to the
// agent (ADR-0006). Shown to the person only; nothing here reaches a
// model (ADR-0062).
import {
  readSharedPod,
  type MemoryItem,
  type OtherStatus,
  type OwnPod,
} from "@knowledge-pods/core";
import { sourcePods } from "./sources.js";

// The deadline for one Pod, as `recall` has it by default
// (specification 1.4); the other bounds are core's.
const timeoutMs = 10_000;

export type SharedPod =
  | {
      owner: string;
      pod: string;
      status: "ok";
      /** Valid items only (ADR-0016), with the topic they lie in. */
      items: { topic: string; item: MemoryItem }[];
    }
  /** The Pod did not answer, or answered what is not read. */
  | { owner: string; pod: string; status: "unreachable"; reason: OtherStatus };

export type SharedWithMe =
  | { status: "ok"; pods: SharedPod[] }
  /** The source list breaks a rule of specification 1.2. */
  | { status: "unusable" }
  | { status: "unreadable"; reason: string };

async function readPod(
  fetchFn: typeof fetch,
  owner: string,
  pod: string,
  agent: string,
): Promise<SharedPod> {
  const found = await readSharedPod(
    fetchFn,
    `${pod}knowledge-pods/`,
    agent,
    timeoutMs,
  );
  if (!Array.isArray(found))
    return { owner, pod, status: "unreachable", reason: found.status };
  return {
    owner,
    pod,
    status: "ok",
    items: found.map((e) => ({ topic: e.container, item: e.item })),
  };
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
