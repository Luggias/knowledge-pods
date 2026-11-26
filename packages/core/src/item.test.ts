// The checks of a memory item (specification 1.1, "Validation and
// errors"), with the examples of its table.
import { describe, expect, it } from "vitest";
import { checkItem, itemContext } from "./item.js";

const address =
  "https://pod.example/amelia/knowledge-pods/memory/health/8c1f4e2a-6b7d-4c39-9a51-0d2e7f3b6a14.jsonld";

// The first example of specification 1.1.
const example = {
  "@context": itemContext,
  "@id": "",
  "@type": "MemoryItem",
  identifier: "urn:uuid:8c1f4e2a-6b7d-4c39-9a51-0d2e7f3b6a14",
  memoryType: "semantic",
  topic: "health",
  content: "Amelia is allergic to nuts.",
  subject: "https://pod.example/amelia/profile/card#me",
  tags: ["allergy", "food"],
  sensitivity: "high",
  confidence: 0.92,
  onwardSharing: "forbidden",
  aboutOtherPerson: false,
  releasedAt: "2026-11-05T10:15:00Z",
  "prov:wasAttributedTo":
    "https://pod.example/amelia/knowledge-pods/agents/default#id",
  "prov:generatedAtTime": "2026-11-05T10:12:00Z",
};

const without = (key: string) =>
  Object.fromEntries(Object.entries(example).filter(([k]) => k !== key));

describe("checkItem", () => {
  it("accepts the first example of specification 1.1", () => {
    expect(checkItem(example, { address })).toEqual({
      status: "valid",
      item: example,
    });
  });

  it.each([
    ["no JSON object", ["an", "array"], "item-not-json"],
    [
      "another @vocab",
      {
        ...example,
        "@context": { ...itemContext, "@vocab": "https://other.example/#" },
      },
      "item-context",
    ],
    ["another @type", { ...example, "@type": "Note" }, "item-type"],
    ["@id set to an address", { ...example, "@id": address }, "item-value:@id"],
    ["topic removed", without("topic"), "item-missing:topic"],
    [
      "aboutOtherPerson removed",
      without("aboutOtherPerson"),
      "item-missing:aboutOtherPerson",
    ],
    [
      "a subject that is no IRI",
      { ...example, subject: "project-x" },
      "item-value:subject",
    ],
    [
      "aboutOtherPerson as text",
      { ...example, aboutOtherPerson: "no" },
      "item-value:aboutOtherPerson",
    ],
    [
      "a sensitivity outside the list",
      { ...example, sensitivity: "very high" },
      "item-value:sensitivity",
    ],
    [
      "a confidence above 1",
      { ...example, confidence: 1.2 },
      "item-value:confidence",
    ],
    ["empty content", { ...example, content: "" }, "item-value:content"],
    ["a tag twice", { ...example, tags: ["food", "food"] }, "item-value:tags"],
    [
      "occurredAt on a semantic item",
      { ...example, occurredAt: "2026-11-05T10:00:00Z" },
      "item-occurred-at",
    ],
    [
      "both confirmation and releasedAt",
      { ...example, confirmation: "waiting" },
      "item-state",
    ],
    [
      "supersedes naming the item itself",
      { ...example, supersedes: example.identifier },
      "item-supersedes",
    ],
  ])("refuses %s", (_, value, error) => {
    expect(checkItem(value, { address })).toEqual({ status: "invalid", error });
  });

  it("refuses an identifier that differs from the file name", () => {
    const other = address.replace("8c1f4e2a", "9d2f5e3b");
    expect(checkItem(example, { address: other })).toEqual({
      status: "invalid",
      error: "item-identifier",
    });
  });

  it("refuses an unknown key before writing, and ignores it when reading", () => {
    const misspelled = { ...example, sensitivty: "high" };
    expect(checkItem(misspelled, { address, creating: true })).toEqual({
      status: "invalid",
      error: "item-unknown-key:sensitivty",
    });
    expect(checkItem(misspelled, { address }).status).toBe("valid");
  });

  it("accepts an item without a topic only while it waits", () => {
    const waiting = { ...without("topic"), confirmation: "waiting" };
    delete (waiting as Record<string, unknown>).releasedAt;
    expect(checkItem(waiting, { address }).status).toBe("valid");
    const declined = { ...waiting, confirmation: "declined" };
    expect(checkItem(declined, { address })).toEqual({
      status: "invalid",
      error: "item-missing:topic",
    });
  });
});
