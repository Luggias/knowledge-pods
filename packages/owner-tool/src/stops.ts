// Helpers the sharing and item code of the owner tool share; internal
// to the package, not exported from its index.

/** A step that could not be done; nothing after it was written. */
export interface ShareStop {
  status: "stopped";
  /** What the run was about to do. */
  at: string;
  /** The answer that stopped it. */
  reason: string;
  /**
   * Items the owner answered keep private on the second look whose move
   * did not finish (specification 1.5, "A review that stopped"); `kp item
   * keep-private <id>` finishes each.
   */
  notKeptPrivate?: string[];
  /**
   * The answers are in the sharing record (ADR-0077): the next
   * `kp share add` or `kp share remove` of the topic moves them.
   */
  recorded?: true;
  /** Items the second look named that keep their release. */
  stayReleased?: string[];
  /** For `decision-needed`: the items that need the owner's decision. */
  items?: string[];
}

export const stopped = (
  at: string,
  answer: { status: string; httpStatus?: number },
): ShareStop => ({
  status: "stopped",
  at,
  reason:
    answer.httpStatus === undefined
      ? answer.status
      : `${answer.status} ${answer.httpStatus.toString()}`,
});

// A JSON value with its keys in order, so that two documents compare
// alike whatever order they were written in.
function sorted(value: unknown): unknown {
  return Array.isArray(value)
    ? value.map(sorted)
    : value !== null && typeof value === "object"
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([x], [y]) => x.localeCompare(y))
            .map(([k, v]) => [k, sorted(v)]),
        )
      : value;
}

/**
 * Two JSON documents alike, whatever the order of their keys; `ignore`
 * names top-level keys left out of the comparison.
 */
export function sameJson(a: string, b: string, ignore: string[] = []): boolean {
  try {
    const without = (text: string) => {
      const value = JSON.parse(text) as unknown;
      if (value === null || typeof value !== "object" || Array.isArray(value))
        return value;
      return Object.fromEntries(
        Object.entries(value).filter(([k]) => !ignore.includes(k)),
      );
    };
    return (
      JSON.stringify(sorted(without(a))) === JSON.stringify(sorted(without(b)))
    );
  } catch {
    return false;
  }
}
