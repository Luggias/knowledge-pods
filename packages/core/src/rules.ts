// The four rules of ADR-0014, on the values stored with an item: the
// memory server holds back an item that meets one when its topic has
// readers, and the owner tool lists such items in the review before a
// topic's first reader. One function for both, on these four rules.
// What remember holds back besides (an uncertain or mismatched
// classification, specification 1.4) is not stored with the item, so
// the review cannot list it; whether it should be is open (#195).
import type { PrivacyResult } from "./settings.js";

/** The values of an item the rules look at (specification 1.1). */
export interface RuleValues {
  sensitivity: "low" | "medium" | "high";
  confidence: number;
  aboutOtherPerson: boolean;
}

/**
 * Whether an item in `topic` needs the owner's confirmation before
 * others can read it (ADR-0014): its topic is in `always_ask`, its
 * sensitivity is medium or high, its confidence is below the threshold,
 * or it is about another person. Without a usable `privacy.md`, every
 * item does (ADR-0024).
 */
export function meetsRule(
  item: RuleValues,
  topic: string,
  privacy: PrivacyResult,
): boolean {
  return (
    privacy.status !== "ok" ||
    privacy.alwaysAsk.includes(topic) ||
    item.sensitivity !== "low" ||
    item.confidence < privacy.confidenceThreshold ||
    item.aboutOtherPerson
  );
}
