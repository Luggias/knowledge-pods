// A memory item and its checks (specification 1.1, ADR-0011): checks
// 1 to 10 of "Validation and errors", in that order; the first that
// fails gives the error.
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

/** A memory item as our code writes it (specification 1.1). */
export interface MemoryItem {
  "@context": typeof itemContext;
  "@id": "";
  "@type": "MemoryItem";
  identifier: string;
  memoryType: "semantic" | "episodic" | "procedural";
  topic?: string;
  content: string;
  subject?: string;
  tags: string[];
  occurredAt?: string;
  sensitivity: "low" | "medium" | "high";
  confidence: number;
  onwardSharing: "allowed" | "ask" | "forbidden";
  aboutOtherPerson: boolean;
  confirmation?: "waiting" | "declined";
  releasedAt?: string;
  supersedes?: string;
  invalidatedAt?: string;
  "prov:wasAttributedTo": string;
  "prov:generatedAtTime": string;
  "prov:wasDerivedFrom"?: string;
}

export type ItemCheck =
  | { status: "valid"; item: Record<string, unknown> }
  | { status: "invalid"; error: string };

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const urnUuid = z.string().regex(new RegExp(`^urn:uuid:${uuid}$`));
const dateTime = z.iso.datetime();
const webIri = z
  .string()
  .refine((value) => /^https?:\/\/[^\s]+$/.test(value) && URL.canParse(value));
const iri = z
  .string()
  .refine((value) => URL.canParse(value) && !/\s/.test(value));

// The value of every key the tables name (check 5).
const values: Record<string, z.ZodType> = {
  "@id": z.literal(""),
  identifier: urnUuid,
  memoryType: z.enum(["semantic", "episodic", "procedural"]),
  topic: z.string().min(1),
  content: z.string().min(1),
  subject: webIri,
  tags: z
    .array(z.string())
    .refine((tags) => new Set(tags).size === tags.length),
  occurredAt: dateTime,
  sensitivity: z.enum(["low", "medium", "high"]),
  confidence: z.number().min(0).max(1),
  onwardSharing: z.enum(["allowed", "ask", "forbidden"]),
  aboutOtherPerson: z.boolean(),
  confirmation: z.enum(["waiting", "declined"]),
  releasedAt: dateTime,
  supersedes: urnUuid,
  invalidatedAt: dateTime,
  "prov:wasAttributedTo": webIri,
  "prov:generatedAtTime": dateTime,
  "prov:wasDerivedFrom": iri,
};

const required = [
  "@context",
  "@id",
  "@type",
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
];
const named = new Set(["@context", "@type", ...Object.keys(values)]);

function equal(a: unknown, b: unknown): boolean {
  if (typeof a !== "object" || typeof b !== "object" || !a || !b)
    return a === b;
  if (Array.isArray(a) || Array.isArray(b)) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  return (
    keysA.length === keysB.length &&
    keysA.every(
      (key) =>
        Object.hasOwn(b, key) &&
        equal(
          (a as Record<string, unknown>)[key],
          (b as Record<string, unknown>)[key],
        ),
    )
  );
}

/**
 * Checks a value as a memory item. `address` is where the item is read
 * from or is about to be written to (check 8); `creating` is true for an
 * item our code is about to create (check 10).
 */
export function checkItem(
  value: unknown,
  options: { address?: string; creating?: boolean } = {},
): ItemCheck {
  const invalid = (error: string): ItemCheck => ({ status: "invalid", error });
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return invalid("item-not-json");
  const item = value as Record<string, unknown>;
  if (!equal(item["@context"], itemContext)) return invalid("item-context");
  if (item["@type"] !== "MemoryItem") return invalid("item-type");
  for (const key of required) {
    if (Object.hasOwn(item, key)) continue;
    if (key === "topic" && item.confirmation === "waiting") continue;
    return invalid(`item-missing:${key}`);
  }
  for (const [key, schema] of Object.entries(values)) {
    if (Object.hasOwn(item, key) && !schema.safeParse(item[key]).success)
      return invalid(`item-value:${key}`);
  }
  if (Object.hasOwn(item, "occurredAt") !== (item.memoryType === "episodic"))
    return invalid("item-occurred-at");
  if (Object.hasOwn(item, "confirmation") && Object.hasOwn(item, "releasedAt"))
    return invalid("item-state");
  if (options.address !== undefined) {
    const name = new URL(options.address).pathname.split("/").at(-1);
    const id = String(item.identifier).slice("urn:uuid:".length);
    if (name !== `${id}.jsonld`) return invalid("item-identifier");
  }
  if (item.supersedes !== undefined && item.supersedes === item.identifier)
    return invalid("item-supersedes");
  if (options.creating === true) {
    const unknown = Object.keys(item).find((key) => !named.has(key));
    if (unknown !== undefined) return invalid(`item-unknown-key:${unknown}`);
  }
  return { status: "valid", item };
}

/** The file name of an item: the UUID of its identifier and `.jsonld`. */
export function itemFileName(identifier: string): string {
  return `${identifier.slice("urn:uuid:".length)}.jsonld`;
}
