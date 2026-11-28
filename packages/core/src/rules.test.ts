// The four rules of ADR-0014: an item needs the owner's confirmation
// before others can read it if its topic asks for it in privacy.md, its
// sensitivity is medium or high, its confidence is below the threshold,
// or it is about a person other than the owner. One function for the
// memory server (remember) and the owner tool (the review before the
// first reader), on the values stored with the item.
import { expect, test } from "vitest";
import { meetsRule } from "./rules.js";
import type { PrivacyResult } from "./settings.js";

const privacy: PrivacyResult = {
  status: "ok",
  confidenceThreshold: 0.7,
  alwaysAsk: ["health"],
};
const plain = {
  sensitivity: "low" as const,
  confidence: 0.9,
  aboutOtherPerson: false,
};

test("an item that meets none of the rules may be read without asking", () => {
  expect(meetsRule(plain, "work", privacy)).toBe(false);
});

test.each([
  ["its topic asks in privacy.md", plain, "health"],
  [
    "its sensitivity is medium",
    { ...plain, sensitivity: "medium" as const },
    "work",
  ],
  [
    "its sensitivity is high",
    { ...plain, sensitivity: "high" as const },
    "work",
  ],
  [
    "its confidence is below the threshold",
    { ...plain, confidence: 0.69 },
    "work",
  ],
  ["it is about another person", { ...plain, aboutOtherPerson: true }, "work"],
])("an item meets a rule when %s", (_, item, topic) => {
  expect(meetsRule(item, topic, privacy)).toBe(true);
});

test("a confidence at the threshold meets no rule", () => {
  expect(meetsRule({ ...plain, confidence: 0.7 }, "work", privacy)).toBe(false);
});

test("without a usable privacy.md every item meets a rule", () => {
  expect(meetsRule(plain, "work", { status: "invalid" })).toBe(true);
});
