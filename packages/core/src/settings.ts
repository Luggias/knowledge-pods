// The documents in `settings/` that the memory server reads: the topic
// list and the list of shared topics (specification 1.2) and the front
// matter of `privacy.md` (ADR-0024).
import { Parser, type Quad } from "n3";
import { parse as parseYaml } from "yaml";

export interface ListedTopic {
  identifier: string;
  /** `rdfs:label`, or the identifier when the topic has none. */
  label: string;
  /** A rename is pending (`kp:renamedTo`, ADR-0041). */
  renamed: boolean;
}

export type TopicListResult =
  { status: "ok"; topics: ListedTopic[] } | { status: "invalid" };

export type SharedTopicsResult =
  { status: "ok"; topics: string[] } | { status: "invalid" };

export type PrivacyResult =
  | { status: "ok"; confidenceThreshold: number; alwaysAsk: string[] }
  | { status: "invalid" };

const kp = "https://knowledge-pods.example/vocab#";
const rdfType = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const rdfsLabel = "http://www.w3.org/2000/01/rdf-schema#label";

/** A topic identifier (specification 1.2, "Names"). */
export function isTopicIdentifier(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-z][a-z0-9-]{0,39}$/.test(value) &&
    value !== "private"
  );
}

function quads(turtle: string, url: string): Quad[] | null {
  try {
    return new Parser({ baseIRI: url }).parse(turtle);
  } catch {
    return null;
  }
}

/** Reads `settings/topics.ttl`. An entry with an invalid name is left out. */
export function parseTopicList(turtle: string, url: string): TopicListResult {
  const all = quads(turtle, url);
  if (all === null) return { status: "invalid" };
  const objects = (subject: string, predicate: string) =>
    all
      .filter(
        (q) => q.subject.value === subject && q.predicate.value === predicate,
      )
      .map((q) => q.object.value);
  const topics: ListedTopic[] = [];
  for (const q of all) {
    if (q.predicate.value !== rdfType || q.object.value !== `${kp}Topic`)
      continue;
    const [identifier] = objects(q.subject.value, `${kp}topicIdentifier`);
    if (!isTopicIdentifier(identifier)) continue;
    const [label] = objects(q.subject.value, rdfsLabel);
    topics.push({
      identifier,
      label: label ?? identifier,
      renamed: objects(q.subject.value, `${kp}renamedTo`).length > 0,
    });
  }
  return { status: "ok", topics };
}

/** Reads `settings/shared-topics.ttl`: the topics `<>` names. */
export function parseSharedTopics(
  turtle: string,
  url: string,
): SharedTopicsResult {
  const all = quads(turtle, url);
  if (all === null) return { status: "invalid" };
  // A list that can be read but not understood must not leave a topic
  // unshared, so anything not in the form of specification 1.2 makes the
  // whole list invalid (ADR-0014: every topic then counts as shared):
  // `<> kp:sharedTopic "<identifier>"`, and on `<#<identifier>>` of a
  // named topic only `kp:readingGroupName` and `kp:individualReaders`.
  const topics: string[] = [];
  const described = new Set<string>();
  for (const q of all) {
    const predicate = q.predicate.value;
    const literal = q.object.termType === "Literal";
    if (predicate === `${kp}sharedTopic`) {
      const named =
        q.subject.value === url && literal && isTopicIdentifier(q.object.value);
      if (!named) return { status: "invalid" };
      topics.push(q.object.value);
      continue;
    }
    const reader =
      predicate === `${kp}readingGroupName` ||
      predicate === `${kp}individualReaders`;
    const topic = q.subject.value.startsWith(`${url}#`)
      ? q.subject.value.slice(url.length + 1)
      : null;
    if (!reader || !literal || !isTopicIdentifier(topic))
      return { status: "invalid" };
    described.add(topic);
  }
  if ([...described].some((topic) => !topics.includes(topic)))
    return { status: "invalid" };
  return { status: "ok", topics };
}

/**
 * Reads the front matter of `privacy.md` (ADR-0024): exactly
 * `confidence_threshold`, a number strictly between 0 and 1, and
 * `always_ask`, identifiers of topics in `topics`. The sections below it
 * are free text and not read here.
 */
export function parsePrivacy(
  markdown: string,
  topics: readonly string[],
): PrivacyResult {
  const invalid = { status: "invalid" } as const;
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(markdown);
  if (match === null) return invalid;
  let front: unknown;
  try {
    front = parseYaml(match[1] ?? "");
  } catch {
    return invalid;
  }
  if (typeof front !== "object" || front === null || Array.isArray(front))
    return invalid;
  const values = front as Record<string, unknown>;
  const keys = Object.keys(values).sort();
  if (keys.join() !== "always_ask,confidence_threshold") return invalid;
  const threshold = values.confidence_threshold;
  const alwaysAsk = values.always_ask;
  if (typeof threshold !== "number" || !(threshold > 0 && threshold < 1))
    return invalid;
  if (
    !Array.isArray(alwaysAsk) ||
    !alwaysAsk.every((t) => typeof t === "string" && topics.includes(t))
  )
    return invalid;
  return {
    status: "ok",
    confidenceThreshold: threshold,
    alwaysAsk: alwaysAsk as string[],
  };
}
