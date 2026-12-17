// The Pods of others a session reads from, for every `recall` (ADR-0055;
// specification 1.4, "recall"): the source list of the own Pod, checked
// against the owner the agent's own document names, never a start value
// that a project's MCP configuration could set (#203).
import {
  ownerOfAgent,
  readSourceList,
  type OwnPod,
  type SourceEntry,
} from "@knowledge-pods/core";

export interface Sources {
  /** The Pods of others to read; none when the list is missing or unusable. */
  others: SourceEntry[];
  /** What no entry may name: the owner and the own Pod. */
  own: OwnPod;
  /** The list exists but cannot be used: `sources-unusable`. */
  unusable: boolean;
}

/**
 * Reads the source list of the app folder `kp` as `agent`. An owner the
 * agent's document does not name makes a list with entries unusable,
 * so that no entry is trusted that could name the owner.
 */
export async function sourcesOf(
  fetchFn: typeof fetch,
  kp: string,
  agent: string,
): Promise<Sources> {
  const pod = kp.slice(0, -"knowledge-pods/".length);
  const owner = await ownerOfAgent(fetchFn, agent);
  const own = { webId: owner ?? agent, pod };
  const list = await readSourceList(fetchFn, kp, own);
  if (list.status === "none") return { others: [], own, unusable: false };
  if (list.status !== "ok") return { others: [], own, unusable: true };
  if (owner === undefined)
    return { others: [], own, unusable: list.entries.length > 0 };
  return { others: list.entries, own, unusable: false };
}
