// Which items are valid (ADR-0016): in core, so that `recall` and the
// owner's views (the app's Pod and Shared with me) apply one rule.
import type { MemoryItem } from "./item.js";

/** An item and the name of its container: a topic, or `private`. */
export interface ContainedItem {
  item: MemoryItem;
  container: string;
}

/**
 * Valid items only (ADR-0016): not withdrawn, and not named in
 * `supersedes` by an item that replaces. A withdrawn new version
 * replaces nothing, so the version before it is valid again; neither
 * does one that waits or was declined: "a new version passes the normal
 * check while the old one holds", and a declined one leaves the old one
 * in place. Otherwise a `remember` could take a confirmed rule out of
 * effect without the owner (ADR-0029). For the same reason only a
 * procedural item replaces a procedural one (ADR-0052), whoever wrote
 * the link.
 */
export function validItems<T extends ContainedItem>(found: readonly T[]): T[] {
  const live = found.filter((entry) => entry.item.invalidatedAt === undefined);
  const procedural = new Set(
    live
      .filter((entry) => entry.item.memoryType === "procedural")
      .map((entry) => entry.item.identifier),
  );
  // Nothing in `private` replaces: what lies there waits or was
  // declined, also when its `confirmation` is missing against
  // invariant 5 of specification 1.1.
  const replaced = new Set(
    live.flatMap((entry) =>
      entry.item.supersedes === undefined ||
      entry.item.confirmation !== undefined ||
      entry.container === "private" ||
      (procedural.has(entry.item.supersedes) &&
        entry.item.memoryType !== "procedural")
        ? []
        : [entry.item.supersedes],
    ),
  );
  return live.filter((entry) => !replaced.has(entry.item.identifier));
}
