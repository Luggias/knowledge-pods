// A memory item and its checks: specification 1.1, "Terms" and
// "Validation and errors" (ADR-0011; ADR-0037 for `@id`, ADR-0045 for an
// item without a topic, ADR-0046 for `subject` and `aboutOtherPerson`,
// ADR-0047 for unknown keys). Our code reads an item as plain JSON with
// a fixed context (ADR-0026); it does not interpret the context.
import { z } from "zod";

/** The context every item embeds (specification 1.1). */
export const itemContext = {
  "@vocab": "https://knowledge-pods.example/vocab#",
  prov: "http://www.w3.org/ns/prov#",
  xsd: "http://www.w3.org/2001/XMLSchema#",
  identifier: { "@type": "@id" },
  subject: { "@type": "@id" },
  supersedes: { "@type": "@id" },
  "prov:wasAttributedTo": { "@type": "@id" },
  "prov:wasDerivedFrom": { "@type": "@id" },
  "prov:generatedAtTime": { "@type": "xsd:dateTime" },
  occurredAt: { "@type": "xsd:dateTime" },
  releasedAt: { "@type": "xsd:dateTime" },
  invalidatedAt: { "@type": "xsd:dateTime" },
} as const;

/**
 * A memory item as it lies in a Pod. Keys the specification does not
 * name may be present on an item that was read; they are kept
 * (ADR-0047).
 */
export interface MemoryItem {
  "@context": typeof itemContext;
  "@id": "";
  "@type": "MemoryItem";
  identifier: string;
  memoryType: "semantic" | "episodic" | "procedural";
  /** Absent only on an item that waits without a topic (ADR-0045). */
  topic?: string;
  content: string;
  subject?: string;
  tags: string[];
  occurredAt?: string;
  sensitivity: "low" | "medium" | "high";
  confidence: number;
  onwardSharing: "allowed" | "ask" | "forbidden";
  aboutOtherPerson: boolean;
  /** Why `remember` did not trust the classification (ADR-0059). */
  uncertainty?: string[];
  confirmation?: "waiting" | "declined";
  releasedAt?: string;
  /** One identifier, or a list of several (ADR-0084); read it with `supersededBy`. */
  supersedes?: string | string[];
  invalidatedAt?: string;
  "prov:wasAttributedTo": string;
  "prov:generatedAtTime": string;
  "prov:wasDerivedFrom"?: string;
  [key: string]: unknown;
}

/** The identifiers of the items `item` replaces, none, one or several (ADR-0084). */
export function supersededBy(item: Pick<MemoryItem, "supersedes">): string[] {
  const { supersedes } = item;
  if (supersedes === undefined) return [];
  return typeof supersedes === "string" ? [supersedes] : supersedes;
}

/**
 * The error of the first check that failed, as specification 1.1 names
 * it: a code, for some with the key after a colon. It never holds a
 * value of the item.
 */
export type ItemError =
  | "item-not-json"
  | "item-context"
  | "item-type"
  | `item-missing:${string}`
  | `item-value:${string}`
  | "item-occurred-at"
  | "item-state"
  | "item-identifier"
  | "item-supersedes"
  | `item-unknown-key:${string}`;

export type ItemCheck =
  { ok: true; item: MemoryItem } | { ok: false; error: ItemError };

export interface CheckItemOptions {
  /**
   * The address the item was read from or is about to be written to.
   * Check 8 needs it and does not run without it.
   */
  address?: string;
  /**
   * True for an item our code creates and is about to write: only then
   * is a key the specification does not name refused (check 10). An
   * item that was read, also one that is moved, keeps such keys.
   */
  created?: boolean;
}

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const identifier = z.string().regex(new RegExp(`^urn:uuid:${uuid}$`));

// `YYYY-MM-DDThh:mm:ssZ`, with or without fractions of a second, and a
// time that exists: the date is compared with what it is read as, since
// a parser may take 30 February for 2 March.
const dateTime = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(value))
    return false;
  const time = new Date(value);
  return (
    !Number.isNaN(time.getTime()) &&
    time.toISOString().slice(0, 19) === value.slice(0, 19)
  );
});

// An absolute IRI: a scheme, a colon, and no character an IRI may not
// hold.
const iri = z.string().regex(/^[a-zA-Z][a-zA-Z0-9+.-]*:[^\s<>"{}|^`\\]+$/);

// A WebID: an absolute `https:` or `http:` IRI (specification 1.3).
const webId = iri.refine((value) => {
  try {
    const { protocol, hostname } = new URL(value);
    return (protocol === "https:" || protocol === "http:") && hostname !== "";
  } catch {
    return false;
  }
});

/**
 * Whether `value` is the name of a topic (specification 1.2, "Names");
 * `private` is the container for items that wait and no topic.
 */
export function isTopicIdentifier(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-z][a-z0-9-]{0,39}$/.test(value) &&
    value !== "private"
  );
}

const topic = z.string().refine(isTopicIdentifier);

// Every key the tables of specification 1.1 name, in their order, with
// the JSON type and the value it must have. `@context` and `@type` have
// checks of their own.
const values = {
  "@id": z.literal(""),
  identifier,
  memoryType: z.enum(["semantic", "episodic", "procedural"]),
  topic,
  content: z.string().min(1),
  subject: webId,
  tags: z
    .array(z.string())
    .refine((tags) => new Set(tags).size === tags.length),
  occurredAt: dateTime,
  sensitivity: z.enum(["low", "medium", "high"]),
  confidence: z.number().min(0).max(1),
  onwardSharing: z.enum(["allowed", "ask", "forbidden"]),
  aboutOtherPerson: z.boolean(),
  uncertainty: z.array(z.string()),
  confirmation: z.enum(["waiting", "declined"]),
  releasedAt: dateTime,
  supersedes: z.union([
    identifier,
    z
      .array(identifier)
      .min(1)
      .refine((all) => new Set(all).size === all.length),
  ]),
  invalidatedAt: dateTime,
  "prov:wasAttributedTo": webId,
  "prov:generatedAtTime": dateTime,
  "prov:wasDerivedFrom": iri,
} as const;

// `occurredAt` is required on an episodic item only, which is check 6;
// `topic` may be absent on a waiting item (check 4, ADR-0045).
const required = [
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
] as const;

const known = new Set<string>(["@context", "@type", ...Object.keys(values)]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Whether `value` is the fixed context: the same keys with the same
// values, in any order.
function isItemContext(value: unknown): boolean {
  if (!isObject(value)) return false;
  const expected: Record<string, unknown> = itemContext;
  const keys = Object.keys(value);
  if (keys.length !== Object.keys(expected).length) return false;
  return keys.every((key) => {
    // Own keys only: `__proto__` or `toString` is no key of the context.
    if (!Object.hasOwn(expected, key)) return false;
    const wanted = expected[key];
    const found = value[key];
    if (typeof wanted === "string") return found === wanted;
    return (
      isObject(wanted) &&
      isObject(found) &&
      Object.keys(found).length === 1 &&
      found["@type"] === wanted["@type"]
    );
  });
}

/**
 * The file name an item is stored under in its container: its UUID with
 * `.jsonld` (specification 1.1, check 8). Callers build an address from
 * it, so anything but a `urn:uuid:` identifier is refused: a path in it
 * would leave the container (review of PR #155).
 */
export function itemFileName(identifier: string): string {
  if (!new RegExp(`^urn:uuid:${uuid}$`).test(identifier))
    throw new TypeError("an item's identifier must be a lowercase urn:uuid");
  return `${identifier.slice("urn:uuid:".length)}.jsonld`;
}

// The file name of an address: what follows the last slash of its path.
function fileName(address: string): string | null {
  try {
    const { pathname } = new URL(address);
    return pathname.slice(pathname.lastIndexOf("/") + 1);
  } catch {
    return null;
  }
}

/**
 * Checks a value read as JSON against specification 1.1. The checks run
 * in the order of the specification, and the first that fails gives the
 * error. An item that passes is returned as it came, with every key it
 * had.
 */
export function checkItem(
  value: unknown,
  options: CheckItemOptions = {},
): ItemCheck {
  const fail = (error: ItemError): ItemCheck => ({ ok: false, error });
  // 1
  if (!isObject(value)) return fail("item-not-json");
  // 2
  if (!isItemContext(value["@context"])) return fail("item-context");
  // 3
  if (value["@type"] !== "MemoryItem") return fail("item-type");
  // 4
  for (const key of required) {
    if (key in value) continue;
    if (key === "topic" && value.confirmation === "waiting") continue;
    return fail(`item-missing:${key}`);
  }
  // 5
  for (const [key, schema] of Object.entries(values))
    if (key in value && !schema.safeParse(value[key]).success)
      return fail(`item-value:${key}`);
  // 6
  if ("occurredAt" in value !== (value.memoryType === "episodic"))
    return fail("item-occurred-at");
  // 7
  if ("confirmation" in value && "releasedAt" in value)
    return fail("item-state");
  // 8
  if (
    options.address !== undefined &&
    fileName(options.address) !== itemFileName(String(value.identifier))
  )
    return fail("item-identifier");
  // 9
  if (supersededBy(value).includes(value.identifier as string))
    return fail("item-supersedes");
  // 10
  if (options.created === true)
    for (const key of Object.keys(value))
      if (!known.has(key)) return fail(`item-unknown-key:${key}`);
  return { ok: true, item: value as MemoryItem };
}

/**
 * Checks the body of a resource as it was read from `address`: a body
 * that is no JSON fails check 1.
 */
export function parseItem(body: string, address: string): ItemCheck {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return { ok: false, error: "item-not-json" };
  }
  return checkItem(value, { address });
}
