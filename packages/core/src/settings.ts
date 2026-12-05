// The documents in `settings/` that the memory server reads: the topic
// list and the list of shared topics (specification 1.2) and the front
// matter of `privacy.md` (ADR-0024).
import { Parser, type Quad } from "n3";
import { parse as parseYaml, parseDocument } from "yaml";
import { isTopicIdentifier } from "./item.js";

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

/**
 * `privacy.md` with `always_ask` set to `ask`, everything else as it
 * was (ADR-0024: the owner tool changes it when a topic is renamed or
 * removed). Null when the file is not valid against `topics`, before or
 * after: nothing is written over a file that is not.
 */
export function withAlwaysAsk(
  markdown: string,
  topics: readonly string[],
  ask: readonly string[],
): string | null {
  if (parsePrivacy(markdown, topics).status !== "ok") return null;
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(markdown);
  if (match === null) return null;
  const front = parseDocument(match[1] ?? "");
  front.set("always_ask", front.createNode([...ask]));
  const changed = `---\n${front.toString().replace(/\n$/, "")}\n---\n${markdown.slice(match[0].length)}`;
  return parsePrivacy(changed, topics).status === "ok" ? changed : null;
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
