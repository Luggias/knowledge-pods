// The four rules of ADR-0014: an item needs the owner's confirmation
// before others can read it if its topic asks for it in privacy.md, its
// sensitivity is medium or high, its confidence is below the threshold,
// or it is about a person other than the owner. One function for the
// memory server (remember) and the owner tool (the review before the
// first reader), on the values stored with the item.
import { expect, test } from "vitest";
import { meetsRule, rulesMet } from "./rules.js";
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

// A `subject` other than the owner makes an item about another person
// (specification 1.1, invariant 11; Lukas, review of #194, #203), also
// where `aboutOtherPerson` says otherwise.
const owner = "https://pod.example/richard/profile/card#me";

test("an item whose subject is someone else meets a rule, whatever aboutOtherPerson says", () => {
  expect(
    meetsRule(
      { ...plain, subject: "https://pod.example/jonas/profile/card#me" },
      "work",
      privacy,
      owner,
    ),
  ).toBe(true);
});

test("an item whose subject is the owner meets no rule for that", () => {
  expect(meetsRule({ ...plain, subject: owner }, "work", privacy, owner)).toBe(
    false,
  );
  // The same WebID written otherwise is still the owner.
  expect(
    meetsRule(
      { ...plain, subject: "HTTPS://POD.EXAMPLE/richard/profile/card#me" },
      "work",
      privacy,
      owner,
    ),
  ).toBe(false);
});

test("without the owner's WebID every subject counts as someone else", () => {
  expect(meetsRule({ ...plain, subject: owner }, "work", privacy)).toBe(true);
});

test("rulesMet names no rule for an item that meets none", () => {
  expect(rulesMet(plain, "work", privacy)).toEqual([]);
});

test("rulesMet names every rule an item meets, in a fixed order", () => {
  const item = {
    sensitivity: "high" as const,
    confidence: 0.1,
    aboutOtherPerson: true,
    uncertainty: ["close-call"],
  };
  expect(rulesMet(item, "health", privacy)).toEqual([
    "always-ask",
    "sensitivity",
    "confidence",
    "uncertain-classification",
    "about-other-person",
  ]);
});

test("rulesMet names always-ask for every topic without a usable privacy.md, and no threshold", () => {
  expect(
    rulesMet({ ...plain, confidence: 0 }, "work", { status: "invalid" }),
  ).toEqual(["always-ask"]);
});

test("rulesMet counts a subject other than the owner as about another person", () => {
  const owner = "https://pod.example/amelia/profile/card#me";
  expect(
    rulesMet(
      { ...plain, subject: "https://pod.example/jonas/profile/card#me" },
      "work",
      privacy,
      owner,
    ),
  ).toEqual(["about-other-person"]);
  expect(
    rulesMet({ ...plain, subject: owner }, "work", privacy, owner),
  ).toEqual([]);
});

// Rule 3 of ADR-0014 also reads an uncertain classification stored with
// the item (ADR-0059): the key counts, whatever list it holds.
test.each([
  ["a reason", ["close-call"]],
  ["an empty list", []],
  ["a reason not known", ["a-reason-of-a-later-version"]],
  ["a value that is no list", "close-call"],
])("an item with uncertainty meets rule 3 with %s", (_, uncertainty) => {
  expect(rulesMet({ ...plain, uncertainty }, "work", privacy)).toEqual([
    "uncertain-classification",
  ]);
});

test("an item without uncertainty meets no rule for it", () => {
  expect(
    rulesMet({ ...plain, uncertainty: undefined }, "work", privacy),
  ).toEqual([]);
});
