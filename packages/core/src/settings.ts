// The documents in `settings/` that the memory server reads: the topic
// list and the list of shared topics (specification 1.2) and the front
// matter of `privacy.md` (ADR-0024).
import { Parser, type Quad } from "n3";
import {
  isMap,
  isNode,
  isScalar,
  isSeq,
  LineCounter,
  parseDocument,
} from "yaml";
import { isTopicIdentifier } from "./item.js";
import { caselessName, isGroupName, type ReadersEntry } from "./names.js";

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

const xsdString = "http://www.w3.org/2001/XMLSchema#string";

/**
 * The entries of a valid list of shared topics, by topic: the reading
 * groups and the number of individual people, or null for a topic whose
 * entry is missing or not in the form of specification 1.2 (exactly one
 * `kp:individualReaders`, a non-negative `xsd:integer`, and group names
 * as strings in their stored form, no two the same), which reads as
 * "readers not known" for that topic only. Null for a list that
 * `parseSharedTopics` calls invalid.
 */
export function sharedEntries(
  turtle: string,
  url: string,
): Map<string, ReadersEntry | null> | null {
  const valid = parseSharedTopics(turtle, url);
  if (valid.status !== "ok") return null;
  const all = quads(turtle, url) ?? [];
  const entries = new Map<string, ReadersEntry | null>();
  for (const topic of valid.topics) {
    const own = all.filter((q) => q.subject.value === `${url}#${topic}`);
    const counts = own.filter(
      (q) => q.predicate.value === `${kp}individualReaders`,
    );
    const names = own.filter(
      (q) => q.predicate.value === `${kp}readingGroupName`,
    );
    const [count] = counts;
    const groups = names.map((q) => q.object.value);
    const inForm =
      counts.length === 1 &&
      count?.object.termType === "Literal" &&
      count.object.datatype.value === xsdInteger &&
      /^(0|[1-9][0-9]*)$/.test(count.object.value) &&
      names.every(
        (q) =>
          q.object.termType === "Literal" &&
          q.object.datatype.value === xsdString &&
          isGroupName(q.object.value),
      ) &&
      new Set(groups.map(caselessName)).size === groups.length;
    entries.set(
      topic,
      inForm ? { groups, individual: Number(count.object.value) } : null,
    );
  }
  return entries;
}

const frontMatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

export type PrivacyCheck =
  | { status: "ok"; confidenceThreshold: number; alwaysAsk: string[] }
  /**
   * What is wrong, and the line of the file it is on; null when the
   * fault is something missing.
   */
  | { status: "invalid"; line: number | null; problem: string };

/**
 * Checks `privacy.md` by the rules of ADR-0024 and names what is wrong
 * and where (the owner tool refuses to save an invalid file and names
 * the line): exactly `confidence_threshold`, a number strictly between 0
 * and 1, and `always_ask`, a list of identifiers of topics in `topics`.
 * The sections below the front matter are free text and not checked.
 */
export function checkPrivacy(
  markdown: string,
  topics: readonly string[],
): PrivacyCheck {
  const invalid = (line: number | null, problem: string) =>
    ({ status: "invalid", line, problem }) as const;
  const match = frontMatter.exec(markdown);
  if (match === null)
    return invalid(1, "privacy.md has no front matter between two --- lines");
  const lines = new LineCounter();
  const doc = parseDocument(match[1] ?? "", { lineCounter: lines });
  // The front matter starts on the file's second line.
  const lineOf = (offset: number | undefined) =>
    offset === undefined ? null : lines.linePos(offset).line + 1;
  const [error] = doc.errors;
  if (error !== undefined)
    return invalid(
      lineOf(error.pos[0]),
      "the front matter cannot be read as YAML",
    );
  const front = doc.contents;
  if (!isMap(front))
    return invalid(2, "the front matter is not a list of key: value lines");
  let threshold: { value: unknown; line: number | null } | null = null;
  let ask: { node: unknown; line: number | null } | null = null;
  for (const pair of front.items) {
    const key = isScalar(pair.key) ? String(pair.key.value) : String(pair.key);
    const line = lineOf(isNode(pair.key) ? pair.key.range?.[0] : undefined);
    if (key === "confidence_threshold")
      threshold = {
        value: isScalar(pair.value) ? pair.value.value : pair.value,
        line,
      };
    else if (key === "always_ask") ask = { node: pair.value, line };
    else
      return invalid(
        line,
        `${key} is not one of the two keys, confidence_threshold and always_ask`,
      );
  }
  if (threshold === null)
    return invalid(null, "confidence_threshold is missing");
  const t = threshold.value;
  if (typeof t !== "number" || !(t > 0 && t < 1))
    return invalid(
      threshold.line,
      "confidence_threshold is not a number strictly between 0 and 1 (0.7, not 0,7)",
    );
  if (ask === null) return invalid(null, "always_ask is missing");
  if (!isSeq(ask.node))
    return invalid(ask.line, "always_ask is not a list (an empty one is [])");
  const alwaysAsk: string[] = [];
  for (const item of ask.node.items) {
    const value = isScalar(item) ? item.value : item;
    const line = lineOf(isNode(item) ? item.range?.[0] : undefined);
    if (typeof value !== "string" || !topics.includes(value))
      return invalid(
        line,
        `always_ask names ${String(value)}, which is not in the topic list`,
      );
    alwaysAsk.push(value);
  }
  return { status: "ok", confidenceThreshold: t, alwaysAsk };
}

/**
 * Reads the front matter of `privacy.md` (ADR-0024) by the rules of
 * `checkPrivacy`.
 */
export function parsePrivacy(
  markdown: string,
  topics: readonly string[],
): PrivacyResult {
  const checked = checkPrivacy(markdown, topics);
  return checked.status === "ok"
    ? {
        status: "ok",
        confidenceThreshold: checked.confidenceThreshold,
        alwaysAsk: checked.alwaysAsk,
      }
    : { status: "invalid" };
}

// `privacy.md` with one value of its front matter set, everything else
// as it was; null when the file is not valid against `topics`, before
// or after: nothing is written over a file that is not.
function withValue(
  markdown: string,
  topics: readonly string[],
  key: "always_ask" | "confidence_threshold",
  value: number | readonly string[],
): string | null {
  if (checkPrivacy(markdown, topics).status !== "ok") return null;
  const match = frontMatter.exec(markdown);
  if (match === null) return null;
  const front = parseDocument(match[1] ?? "");
  const node = front.get(key, true);
  // A number replaces the scalar's value, so a comment on it stays.
  if (typeof value === "number" && isScalar(node)) node.value = value;
  else front.set(key, front.createNode(value));
  const changed = `---\n${front.toString().replace(/\n$/, "")}\n---\n${markdown.slice(match[0].length)}`;
  return checkPrivacy(changed, topics).status === "ok" ? changed : null;
}

/**
 * `privacy.md` with `always_ask` set to `ask`, everything else as it
 * was (ADR-0024: `kp privacy ask`, and the owner tool when a topic is
 * renamed or removed). Null when the file is not valid, before or after.
 */
export function withAlwaysAsk(
  markdown: string,
  topics: readonly string[],
  ask: readonly string[],
): string | null {
  return withValue(markdown, topics, "always_ask", ask);
}

/**
 * `privacy.md` with `confidence_threshold` set (`kp privacy threshold`),
 * everything else as it was. Null when the file or the value is not
 * valid.
 */
export function withThreshold(
  markdown: string,
  topics: readonly string[],
  threshold: number,
): string | null {
  return withValue(markdown, topics, "confidence_threshold", threshold);
}

/** The user settings of specification 1.4 that bound `recall`. */
export interface RecallSettings {
  returnAllUpTo: number;
  defaultLimit: number;
  maxLimit: number;
  maxResultChars: number;
}

/** The defaults of specification 1.4, "User settings". */
export const defaultSettings: Readonly<RecallSettings> = Object.freeze({
  returnAllUpTo: 30,
  defaultLimit: 10,
  maxLimit: 50,
  maxResultChars: 8000,
});

export type PreferencesResult =
  | {
      status: "ok";
      settings: RecallSettings;
      /** As the document names them; a missing one is left out. */
      classification: { endpoint?: string; model?: string };
    }
  | { status: "invalid" };

const xsdInteger = "http://www.w3.org/2001/XMLSchema#integer";
const ranges: Record<keyof RecallSettings, [string, number, number]> = {
  returnAllUpTo: ["recallReturnAllUpTo", 1, 1000],
  defaultLimit: ["recallDefaultLimit", 1, 200],
  maxLimit: ["recallMaxLimit", 1, 200],
  maxResultChars: ["recallMaxResultChars", 1000, 100000],
};

/**
 * Reads `settings/preferences.ttl` (specification 1.2, ADR-0039). A value
 * out of its range, or a document that cannot be parsed, makes the whole
 * document invalid: the caller then uses the defaults for all settings.
 */
export function parsePreferences(
  turtle: string,
  url: string,
): PreferencesResult {
  const invalid = { status: "invalid" } as const;
  const all = quads(turtle, url);
  if (all === null) return invalid;
  const of = (local: string) =>
    all.filter(
      (q) => q.subject.value === url && q.predicate.value === `${kp}${local}`,
    );
  const settings: RecallSettings = { ...defaultSettings };
  for (const [key, [local, low, high]] of Object.entries(ranges) as [
    keyof RecallSettings,
    [string, number, number],
  ][]) {
    const found = of(local);
    if (found.length === 0) continue;
    const [q] = found;
    if (found.length > 1 || q === undefined) return invalid;
    const value = Number(q.object.value);
    const integer =
      q.object.termType === "Literal" &&
      q.object.datatype.value === xsdInteger &&
      Number.isInteger(value);
    if (!integer || value < low || value > high) return invalid;
    settings[key] = value;
  }
  if (settings.defaultLimit > settings.maxLimit) return invalid;

  const classification: { endpoint?: string; model?: string } = {};
  const [endpoint, ...moreEndpoints] = of("classificationEndpoint");
  const [model, ...moreModels] = of("classificationModel");
  if (moreEndpoints.length > 0 || moreModels.length > 0) return invalid;
  if (endpoint !== undefined) {
    if (endpoint.object.termType !== "NamedNode") return invalid;
    classification.endpoint = endpoint.object.value;
  }
  if (model !== undefined) {
    if (model.object.termType !== "Literal") return invalid;
    classification.model = model.object.value;
  }
  return { status: "ok", settings, classification };
}
