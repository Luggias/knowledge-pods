// The check before a write (task 5.3; specification 1.4, "The check
// before a write"; ADR-0016, ADR-0029, ADR-0052): does an item hold a
// fact already, or does the fact make one out of date? The model
// decides; what it returns is checked here, and the rules of the ADRs
// are applied in code, whatever it says.
import type { ContainedItem, MemoryItem } from "@knowledge-pods/core";
import { z } from "zod";
import { maxQueryTerms, queryTerms, search } from "./search.js";
import { findSecret } from "./secrets.js";

/** What the model is given: the fact and the items, by their content only. */
export interface CheckInput {
  fact: { content: string };
  items: { number: number; content: string }[];
}

/**
 * Decides add, replace or nothing. Returns the parsed JSON output;
 * `undefined`, `null` or a rejection means no answer. A checker that
 * calls an endpoint bounds the call in time itself.
 */
export type Checker = (input: CheckInput) => Promise<unknown>;

/** How many items one call compares a fact with. */
export const maxCheckedItems = 5;

export type CheckOutcome =
  | { outcome: "added"; skipped: boolean }
  | { outcome: "replaced"; item: ContainedItem }
  | { outcome: "unchanged"; item: ContainedItem };

const answer = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("add"), item: z.unknown() }),
  z.object({
    decision: z.enum(["replace", "nothing"]),
    item: z.number().int().min(1),
  }),
]);

/**
 * Whether `item` may be compared with a fact of `topic`: a valid item
 * in the topic's container that carries no `confirmation` (invariant
 * 5), or one that waits with that topic in `private` (ADR-0074); never
 * a declined one, and never one whose content the secret check flags,
 * which may have been entered by hand and never seen by a model.
 */
export function comparable(entry: ContainedItem, topic: string): boolean {
  if (findSecret(entry.item.content) !== null) return false;
  return entry.container === "private"
    ? entry.item.topic === topic && entry.item.confirmation === "waiting"
    : entry.container === topic && entry.item.confirmation === undefined;
}

// Whether a replace keeps the rules: an episodic fact only adds and an
// episodic item is never replaced (ADR-0029, #116), and a fact never
// replaces a rule (ADR-0052). A waiting item may be replaced; whether
// the new item waits too is known only to `remember` (ADR-0074).
function mayReplace(
  fact: MemoryItem["memoryType"],
  { item }: ContainedItem,
): boolean {
  return (
    fact !== "episodic" &&
    item.memoryType !== "episodic" &&
    !(item.memoryType === "procedural" && fact !== "procedural")
  );
}

/**
 * The check of one fact against `candidates`, the items it may be
 * compared with (`comparable`). No item found by the search: added
 * without a call. No usable answer: added, `skipped`; an answer out of
 * form is logged by its kind only (`log`), never by its content.
 */
export async function check(
  checker: Checker,
  fact: { content: string; memoryType: MemoryItem["memoryType"] },
  candidates: readonly ContainedItem[],
  log?: (line: string) => void,
): Promise<CheckOutcome> {
  // The query is the fact, cut to the bound of a `recall` query (#137).
  const query = queryTerms(fact.content).slice(0, maxQueryTerms).join(" ");
  const byId = new Map(
    candidates.map((entry) => [entry.item.identifier, entry]),
  );
  const found = search(
    candidates.map(({ item }) => ({
      identifier: item.identifier,
      content: item.content,
      tags: item.tags,
    })),
    query,
    maxCheckedItems,
  ).map((identifier) => byId.get(identifier)!);
  if (found.length === 0) return { outcome: "added", skipped: false };

  let output: unknown;
  try {
    output = await checker({
      fact: { content: fact.content },
      items: found.map(({ item }, index) => ({
        number: index + 1,
        content: item.content,
      })),
    });
  } catch {
    output = undefined;
  }
  // No answer at all is logged by the checker that called the model.
  const outOfForm = (): CheckOutcome => {
    if (output !== undefined && output !== null)
      log?.(
        "The model of the check before a write gave an answer out of form.",
      );
    return { outcome: "added", skipped: true };
  };
  const parsed = answer.safeParse(output);
  if (!parsed.success) return outOfForm();
  if (parsed.data.decision === "add")
    return { outcome: "added", skipped: false };
  const item = found[parsed.data.item - 1];
  if (item === undefined) return outOfForm();
  // An item of another type does not hold the fact: a rule said again
  // as a rule is proposed, also where a fact says the same.
  if (parsed.data.decision === "nothing")
    return item.item.memoryType === fact.memoryType
      ? { outcome: "unchanged", item }
      : { outcome: "added", skipped: false };
  return mayReplace(fact.memoryType, item)
    ? { outcome: "replaced", item }
    : { outcome: "added", skipped: false };
}
