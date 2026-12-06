// The rules of ADR-0014, on the values stored with an item: the memory
// server holds back an item that meets one when its topic has readers,
// and the owner tool lists such items in the review before a topic's
// first reader. One function for both. An uncertain classification is
// stored with the item in `uncertainty` (ADR-0059), so rule 3 reads it
// here like the others.
import type { PrivacyResult } from "./settings.js";

/** The values of an item the rules look at (specification 1.1). */
export interface RuleValues {
  sensitivity: "low" | "medium" | "high";
  confidence: number;
  aboutOtherPerson: boolean;
  /**
   * Why `remember` did not trust the classification (specification 1.1,
   * ADR-0059). Any value counts, also one check 5 would refuse.
   */
  uncertainty?: unknown;
  /** Whom the item is about (specification 1.1), if it says. */
  subject?: string | undefined;
}

// Two addresses of one WebID, compared as the URL parser writes them.
const sameWebId = (a: string, b: string): boolean =>
  URL.canParse(a) && URL.canParse(b) && new URL(a).href === new URL(b).href;

/**
 * A rule of ADR-0014 an item meets (#150): its topic always asks (also
 * every topic without a usable `privacy.md`, ADR-0024), its sensitivity
 * is not low, its confidence is below the threshold, its classification
 * was uncertain (ADR-0059), or it is about another person.
 */
export const ruleNames = [
  "always-ask",
  "sensitivity",
  "confidence",
  "uncertain-classification",
  "about-other-person",
] as const;
export type Rule = (typeof ruleNames)[number];

/**
 * The rules of ADR-0014 an item in `topic` meets, in the order of
 * `Rule`; empty when it needs no confirmation before others can read
 * it. About another person: `aboutOtherPerson`, or a `subject` other
 * than `owner` (specification 1.1, invariant 11; #203). Without the
 * owner's WebID every `subject` counts as someone else.
 */
export function rulesMet(
  item: RuleValues,
  topic: string,
  privacy: PrivacyResult,
  owner?: string,
): Rule[] {
  const met: Rule[] = [];
  if (privacy.status !== "ok" || privacy.alwaysAsk.includes(topic))
    met.push("always-ask");
  if (item.sensitivity !== "low") met.push("sensitivity");
  // Without a usable privacy.md the threshold is unknown; the topic
  // asks anyway.
  if (privacy.status === "ok" && item.confidence < privacy.confidenceThreshold)
    met.push("confidence");
  if (item.uncertainty !== undefined) met.push("uncertain-classification");
  if (
    item.aboutOtherPerson ||
    (item.subject !== undefined &&
      (owner === undefined || !sameWebId(item.subject, owner)))
  )
    met.push("about-other-person");
  return met;
}

/**
 * Whether an item in `topic` needs the owner's confirmation before
 * others can read it (ADR-0014): it meets one of `rulesMet`. Without a
 * usable `privacy.md`, every item does (ADR-0024).
 */
export function meetsRule(
  item: RuleValues,
  topic: string,
  privacy: PrivacyResult,
  owner?: string,
): boolean {
  return rulesMet(item, topic, privacy, owner).length > 0;
}
