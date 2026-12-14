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
 * `undefined` or a rejection means no answer, any other output,
 * `null` included, is checked and may be out of form (spec 1.4,
 * step 5). A checker that calls an endpoint bounds the call in time
 * itself.
 */
export type Checker = (input: CheckInput) => Promise<unknown>;

/** How many items one call compares a fact with. */
export const maxCheckedItems = 5;

export type CheckOutcome =
  | { outcome: "added"; skipped: null | "out-of-form" | "no-answer" }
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
  const fits =
    entry.container === "private"
      ? entry.item.topic === topic && entry.item.confirmation === "waiting"
      : entry.container === topic && entry.item.confirmation === undefined;
  return fits && findSecret(entry.item.content) === null;
}

/**
 * The items a fact of `topic` is compared with: the comparable ones,
 * without a waiting item that would replace another of them. Replacing
 * the waiting item would leave the valid one in effect next to the new
 * fact, so the model sees the valid one (ADR-0074).
 */
export function candidates(
  own: readonly ContainedItem[],
  topic: string,
): ContainedItem[] {
  const compared = own.filter((entry) => comparable(entry, topic));
  const ids = new Set(compared.map((entry) => entry.item.identifier));
  return compared.filter(
    ({ container, item }) =>
      !(
        container === "private" &&
        item.supersedes !== undefined &&
        ids.has(item.supersedes)
      ),
  );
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
 * compared with (`candidates`). No item found by the search: added
 * without a call. No usable answer: added, `skipped` with why; an
 * answer out of form is logged by its kind only (`log`), never by its
 * content, and no answer at all by the checker that called the model.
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
  const added: CheckOutcome = { outcome: "added", skipped: null };
  if (found.length === 0) return added;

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
  if (output === undefined) return { outcome: "added", skipped: "no-answer" };
  const outOfForm = (): CheckOutcome => {
    log?.("The model of the check before a write gave an answer out of form.");
    return { outcome: "added", skipped: "out-of-form" };
  };
  const parsed = answer.safeParse(output);
  if (!parsed.success) return outOfForm();
  if (parsed.data.decision === "add") return added;
  const item = found[parsed.data.item - 1];
  if (item === undefined) return outOfForm();
  // An item of another type does not hold the fact: a rule said again
  // as a rule is proposed, also where a fact says the same.
  if (parsed.data.decision === "nothing")
    return item.item.memoryType === fact.memoryType
      ? { outcome: "unchanged", item }
      : added;
  return mayReplace(fact.memoryType, item)
    ? { outcome: "replaced", item }
    : added;
}
