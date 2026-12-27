// What an item still replaces after a move (ADR-0016, ADR-0084): in
// core, so that `promote` and `kp item move` apply one rule.
import { itemFileName, supersededBy, type MemoryItem } from "./item.js";
import { read, type ReadResult } from "./solid.js";

export type NamesAfterMove =
  /** What the moved item names, and what it no longer does. */
  | { status: "ok"; kept: string[]; dropped: string[] }
  | Exclude<ReadResult, { status: "ok" }>;

/**
 * What an item names in `supersedes` once it is moved to `target`. One
 * in `private` replaces nothing yet. What it would replace in the topic
 * it leaves stays in effect: filed elsewhere, the item would take that
 * out of effect without the owner's confirmation. A link to an item
 * that lies anywhere else stays, or an older version would come back.
 */
export async function namesAfterMove(
  fetchFn: typeof fetch,
  memory: string,
  { item, container }: { item: MemoryItem; container: string },
  target: string,
): Promise<NamesAfterMove> {
  const kept: string[] = [];
  const dropped: string[] = [];
  const left =
    container === "private" && item.topic !== target ? item.topic : undefined;
  for (const id of supersededBy(item)) {
    const there =
      left === undefined
        ? null
        : await read(fetchFn, `${memory}${left}/${itemFileName(id)}`);
    if (there === null || there.status === "not-found") kept.push(id);
    else if (there.status === "ok") dropped.push(id);
    else return there;
  }
  return { status: "ok", kept, dropped };
}

/**
 * The value of `supersedes` for the items named: one identifier alone as
 * a string, which every version of the software reads (ADR-0084).
 */
export const supersedesOf = (
  named: readonly string[],
): string | string[] | undefined => (named.length > 1 ? [...named] : named[0]);
