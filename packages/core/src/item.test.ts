// The checks of a memory item (specification 1.1, "Validation and
// errors"; ADR-0011, ADR-0037, ADR-0045, ADR-0046, ADR-0047).
import { expect, test } from "vitest";
import {
  checkItem,
  isTopicIdentifier,
  itemContext,
  itemFileName,
  parseItem,
} from "./item.js";

const uuid = "8c1f4e2a-6b7d-4c39-9a51-0d2e7f3b6a14";
const address = `https://pod.example/amelia/knowledge-pods/memory/health/${uuid}.jsonld`;

// The first example of specification 1.1: semantic, released.
const semantic = (): Record<string, unknown> => ({
  "@context": structuredClone(itemContext),
  "@id": "",
  "@type": "MemoryItem",
  identifier: `urn:uuid:${uuid}`,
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
});

const without = (item: Record<string, unknown>, key: string) => {
  const copy = { ...item };
  delete copy[key];
  return copy;
};
const error = (value: unknown, options?: Parameters<typeof checkItem>[1]) => {
  const result = checkItem(value, options);
  return result.ok ? null : result.error;
};

test("the examples of specification 1.1 pass", () => {
  expect(checkItem(semantic(), { address })).toEqual({
    ok: true,
    item: semantic(),
  });
  const episodic = {
    ...without(without(semantic(), "releasedAt"), "subject"),
    memoryType: "episodic",
    occurredAt: "2026-11-03T14:00:00.250Z",
  };
  expect(error(episodic)).toBeNull();
  // An item without a topic waits in memory/private/ (ADR-0045).
  const waiting = {
    ...without(without(semantic(), "releasedAt"), "topic"),
    confirmation: "waiting",
  };
  expect(error(waiting)).toBeNull();
});

test("check 1: the resource is a JSON object", () => {
  for (const value of [null, [], "text", 3, undefined])
    expect(error(value)).toBe("item-not-json");
  expect(parseItem("{ not json", address)).toEqual({
    ok: false,
    error: "item-not-json",
  });
  expect(parseItem(JSON.stringify(semantic()), address).ok).toBe(true);
});

test("check 2: the context is the fixed one, whatever the order of its keys", () => {
  expect(error(without(semantic(), "@context"))).toBe("item-context");
  expect(
    error({ ...semantic(), "@context": { ...itemContext, extra: "x" } }),
  ).toBe("item-context");
  expect(
    error({
      ...semantic(),
      "@context": { ...itemContext, subject: { "@type": "xsd:string" } },
    }),
  ).toBe("item-context");
  expect(error({ ...semantic(), "@context": "https://example.org/ctx" })).toBe(
    "item-context",
  );
  // An inherited name is no key of the context.
  const inherited = JSON.parse(
    JSON.stringify(itemContext).replace(
      '"invalidatedAt":{"@type":"xsd:dateTime"}',
      '"__proto__":{"@type":"xsd:dateTime"}',
    ),
  ) as unknown;
  expect(error({ ...semantic(), "@context": inherited })).toBe("item-context");
  const reordered = Object.fromEntries(Object.entries(itemContext).reverse());
  expect(error({ ...semantic(), "@context": reordered })).toBeNull();
});

test("check 3: the type is MemoryItem", () => {
  expect(error({ ...semantic(), "@type": "Note" })).toBe("item-type");
  expect(error(without(semantic(), "@type"))).toBe("item-type");
});

test("check 4: every required key is present, named in the error", () => {
  for (const key of [
    "@id",
    "identifier",
    "memoryType",
    "topic",
    "content",
    "tags",
    "sensitivity",
    "confidence",
    "onwardSharing",
    "aboutOtherPerson",
    "prov:wasAttributedTo",
    "prov:generatedAtTime",
  ])
    expect(error(without(semantic(), key))).toBe(`item-missing:${key}`);
});

test("check 4: topic may be absent only on a waiting item", () => {
  const noTopic = without(without(semantic(), "releasedAt"), "topic");
  expect(error({ ...noTopic, confirmation: "declined" })).toBe(
    "item-missing:topic",
  );
  expect(error(noTopic)).toBe("item-missing:topic");
});

test("check 5: every value has its type and value, named in the error", () => {
  const wrong: [string, unknown][] = [
    ["@id", "https://pod.example/x"],
    ["identifier", "urn:uuid:8C1F4E2A-6B7D-4C39-9A51-0D2E7F3B6A14"],
    ["identifier", uuid],
    ["memoryType", "working"],
    ["topic", "Health"],
    ["topic", "private"],
    ["topic", ""],
    ["content", ""],
    ["content", 4],
    ["subject", "Amelia"],
    ["subject", "mailto:amelia@example.org"],
    ["tags", "allergy"],
    ["tags", ["food", "food"]],
    ["tags", [1]],
    ["sensitivity", "secret"],
    ["confidence", 1.2],
    ["confidence", -0.1],
    ["confidence", "0.9"],
    ["confidence", Number.NaN],
    ["onwardSharing", "yes"],
    ["aboutOtherPerson", "false"],
    ["uncertainty", "close-call"],
    ["uncertainty", [1]],
    ["releasedAt", "2026-11-05 10:15"],
    ["releasedAt", "2026-13-05T10:15:00Z"],
    ["releasedAt", "2026-02-30T10:15:00Z"],
    ["releasedAt", "2026-11-05T10:15:00+01:00"],
    ["supersedes", "the old one"],
    ["supersedes", []],
    ["supersedes", ["the old one"]],
    [
      "supersedes",
      [
        "urn:uuid:b27a90d5-3e16-4f8c-8d42-5a9c1e7f0b63",
        "urn:uuid:b27a90d5-3e16-4f8c-8d42-5a9c1e7f0b63",
      ],
    ],
    ["invalidatedAt", 20261105],
    ["prov:wasAttributedTo", "default agent"],
    ["prov:generatedAtTime", "yesterday"],
    ["prov:wasDerivedFrom", "a conversation"],
  ];
  for (const [key, value] of wrong)
    expect(error({ ...semantic(), [key]: value }), `${key}`).toBe(
      `item-value:${key}`,
    );
  expect(
    error({ ...without(semantic(), "releasedAt"), confirmation: "maybe" }),
  ).toBe("item-value:confirmation");
});

test("check 5 accepts the values the tables allow", () => {
  const right: [string, unknown][] = [
    ["confidence", 0],
    ["confidence", 1],
    ["tags", []],
    ["subject", "http://localhost:3000/amelia/profile/card#me"],
    ["supersedes", "urn:uuid:b27a90d5-3e16-4f8c-8d42-5a9c1e7f0b63"],
    // Several items (ADR-0084).
    ["supersedes", ["urn:uuid:b27a90d5-3e16-4f8c-8d42-5a9c1e7f0b63"]],
    [
      "supersedes",
      [
        "urn:uuid:b27a90d5-3e16-4f8c-8d42-5a9c1e7f0b63",
        "urn:uuid:0b5c2f71-9a3e-4d68-8f14-7c2e9d0a6b35",
      ],
    ],
    ["invalidatedAt", "2026-11-06T08:00:00.5Z"],
    ["prov:wasDerivedFrom", "urn:uuid:b27a90d5-3e16-4f8c-8d42-5a9c1e7f0b63"],
    ["prov:wasDerivedFrom", "https://pod.example/amelia/notes/meeting.md"],
    // Check 5 asks only for an array of strings (ADR-0059): an empty
    // list or a reason not listed still marks the item as uncertain.
    ["uncertainty", ["close-call"]],
    ["uncertainty", []],
    ["uncertainty", ["a-reason-of-a-later-version"]],
  ];
  for (const [key, value] of right)
    expect(error({ ...semantic(), [key]: value }), `${key}`).toBeNull();
});

test("check 6: occurredAt on every episodic item and on no other", () => {
  expect(error({ ...semantic(), occurredAt: "2026-11-03T14:00:00Z" })).toBe(
    "item-occurred-at",
  );
  expect(error({ ...semantic(), memoryType: "episodic" })).toBe(
    "item-occurred-at",
  );
  expect(
    error({
      ...semantic(),
      memoryType: "procedural",
      occurredAt: "2026-11-03T14:00:00Z",
    }),
  ).toBe("item-occurred-at");
});

test("check 7: not both a confirmation and a release", () => {
  expect(error({ ...semantic(), confirmation: "waiting" })).toBe("item-state");
  expect(error({ ...semantic(), confirmation: "declined" })).toBe("item-state");
});

test("check 8: the file name is the UUID of the identifier and .jsonld", () => {
  const container = "https://pod.example/amelia/knowledge-pods/memory/health/";
  for (const wrong of [
    `${container}b27a90d5-3e16-4f8c-8d42-5a9c1e7f0b63.jsonld`,
    `${container}${uuid}.json`,
    `${container}${uuid.toUpperCase()}.jsonld`,
    `${container}${uuid}.jsonld/`,
    container,
  ])
    expect(error(semantic(), { address: wrong }), wrong).toBe(
      "item-identifier",
    );
  // Without an address the check does not run: it needs one.
  expect(error(semantic())).toBeNull();
  // A query or fragment is not part of the file name.
  expect(error(semantic(), { address: `${address}#it` })).toBeNull();
});

test("check 9: an item does not replace itself", () => {
  expect(error({ ...semantic(), supersedes: `urn:uuid:${uuid}` })).toBe(
    "item-supersedes",
  );
  expect(
    error({
      ...semantic(),
      supersedes: [
        "urn:uuid:b27a90d5-3e16-4f8c-8d42-5a9c1e7f0b63",
        `urn:uuid:${uuid}`,
      ],
    }),
  ).toBe("item-supersedes");
});

test("check 10: an unknown key is refused only on an item our code creates", () => {
  const future = { ...semantic(), mood: "calm" };
  expect(error(future, { created: true })).toBe("item-unknown-key:mood");
  // Read, or read and moved: ignored and kept (ADR-0047).
  const read = checkItem(future, { address });
  expect(read.ok && read.item).toEqual(future);
  // A misspelled optional key is an unknown key too (ADR-0047, Limits).
  expect(
    error({ ...semantic(), invalidatdAt: "2026-11-06T08:00:00Z" }),
  ).toBeNull();
});

test("the checks run in order, and the first that fails gives the error", () => {
  // Context before type, type before a missing key, missing before a value.
  const item = without(
    { ...semantic(), "@type": "Note", confidence: 7 },
    "content",
  );
  expect(error(without(item, "@context"))).toBe("item-context");
  expect(error(item)).toBe("item-type");
  expect(error({ ...item, "@type": "MemoryItem" })).toBe(
    "item-missing:content",
  );
  expect(error({ ...item, "@type": "MemoryItem", content: "x" })).toBe(
    "item-value:confidence",
  );
  // A wrong value before the state, the state before the file name.
  expect(
    error(
      { ...semantic(), confirmation: "waiting" },
      { address: `${address}x` },
    ),
  ).toBe("item-state");
});

test("an error never holds a value of the item", () => {
  const secret = "a value that must not be printed";
  for (const key of ["content", "topic", "subject", "identifier"]) {
    const message = error({ ...semantic(), [key]: { secret } });
    expect(message).toBe(`item-value:${key}`);
    expect(message).not.toContain(secret);
  }
});

test("the file name of an item is its UUID with .jsonld, as check 8 expects", () => {
  expect(itemFileName(`urn:uuid:${uuid}`)).toBe(`${uuid}.jsonld`);
  expect(address.endsWith(`/${itemFileName(`urn:uuid:${uuid}`)}`)).toBe(true);
});

test("a topic identifier follows the name rule and is never private", () => {
  for (const name of ["work", "project-x", "a", `a${"b".repeat(39)}`])
    expect(isTopicIdentifier(name), name).toBe(true);
  for (const name of [
    "private",
    "",
    "Work",
    "1work",
    "-work",
    "work_notes",
    "work/notes",
    `a${"b".repeat(40)}`,
    7,
    null,
  ])
    expect(isTopicIdentifier(name), String(name)).toBe(false);
});

test.each([
  ["a path that leaves the folder", "urn:uuid:../../preferences"],
  ["no urn:uuid prefix", "0b7f3c2e-5a41-4d8e-9c16-2e8f7a4b9d03"],
  ["a UUID in capitals", "urn:uuid:0B7F3C2E-5A41-4D8E-9C16-2E8F7A4B9D03"],
  ["more after the UUID", "urn:uuid:0b7f3c2e-5a41-4d8e-9c16-2e8f7a4b9d03/x"],
])("itemFileName refuses %s", (_, identifier) => {
  // Callers build an address from it, and remember and promote will be
  // given identifiers by the model (review of PR #155).
  expect(() => itemFileName(identifier)).toThrow(TypeError);
});
