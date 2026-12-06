// `remember` (task 3.1; specification 1.4, "remember"; ADR-0013,
// ADR-0014, ADR-0029, ADR-0032, ADR-0045). The check before a write
// (step 4, ADR-0016) needs the comparison of task 5.3, so every fact is
// added; the question of step 6 is task 3.4, so nothing is asked.
import {
  aclAddress,
  checkItem,
  itemContext,
  itemFileName,
  ruleNames,
  rulesMet,
  parsePrivacy,
  parseSharedTopics,
  parseTopicList,
  read,
  write,
  type MemoryItem,
} from "@knowledge-pods/core";
import {
  cautiousFact,
  classify,
  type ClassifiedFact,
  type Classifier,
  type Uncertainty,
} from "./classification.js";
import { findSecret } from "./secrets.js";

export interface RememberContext {
  /** A fetch signed in as the agent (ADR-0027). */
  fetch: typeof fetch;
  /** The app folder `<kp>` of the owner's Pod, ending with a slash. */
  appFolder: string;
  /** The WebID of the agent that writes (`prov:wasAttributedTo`). */
  agent: string;
  classifier: Classifier;
  /**
   * The classification of the start values differs from the preferences
   * document, or the document names none: no model is called, the whole
   * content is held back as one item, and the result carries
   * `classifier-mismatch` (specification 1.4, "User settings"; ADR-0039).
   */
  classifierMismatch: boolean;
}

/**
 * Why a fact was held back (specification 1.4, `reasons`; #150): a rule
 * of ADR-0014, or one of this write only.
 */
export const heldReasons = [
  "no-topic-chosen",
  "procedural",
  ...ruleNames,
  "topic-folder-missing",
] as const;
export type HeldReason = (typeof heldReasons)[number];

export interface RememberedFact {
  identifier: string;
  content: string;
  memoryType: "semantic" | "episodic" | "procedural";
  topic: string | null;
  outcome: "added" | "replaced" | "unchanged";
  state: "stored" | "released" | "waiting" | "declined";
  replaces: string | null;
  proposedTopic: string | null;
  /** Why the fact was held back; empty when it was not. */
  reasons: HeldReason[];
  /**
   * Why the classification was not trusted, as stored in `uncertainty`,
   * for the text rendering of the tool (specification 1.4); null when it
   * was. Not part of the tool's structured result.
   */
  uncertain: Uncertainty | null;
}

export type RememberResult =
  | {
      status: "ok";
      facts: RememberedFact[];
      asked: boolean;
      warnings: string[];
    }
  | { status: "error"; code: string; message: string };

const error = (code: string, message: string): RememberResult => ({
  status: "error",
  code,
  message,
});

// No answer, 401, 403 or another failure of the server, a redirect
// among them (specification 1.4, `own-pod-unreachable`).
const unreachable = (status: string) =>
  status === "unreachable" ||
  status === "unauthorized" ||
  status === "forbidden" ||
  status === "failed";

const ownPodUnreachable = () =>
  error(
    "own-pod-unreachable",
    "The own Pod did not answer or refused access. Nothing was stored.",
  );

const article = (kind: string) => (/^[AEIOU]/i.test(kind) ? "an" : "a");

const secretFound = (kind: string) =>
  error(
    "secret-found",
    `The content holds ${article(kind)} ${kind}. Nothing was stored; call remember again without it.`,
  );

// A match in what the classification returned: the content passed step
// 1, so the person may not find the secret in it as written.
const secretReturned = (kind: string) =>
  error(
    "secret-found",
    `The classification returned ${article(kind)} ${kind}, perhaps joined from parts of the content. Nothing was stored; call remember again without it.`,
  );

/** Stores what `content` says in the caller's own Pod. */
export async function remember(
  context: RememberContext,
  content: string,
): Promise<RememberResult> {
  const { fetch: fetchFn, appFolder: kp } = context;
  if (
    typeof content !== "string" ||
    content.length < 1 ||
    content.length > 8000 ||
    !/\S/.test(content)
  )
    return error(
      "invalid-input",
      "content: 1 to 8000 characters, at least one of them not a space.",
    );

  // Step 1: secrets, before anything leaves the call (ADR-0032).
  const secret = findSecret(content);
  if (secret !== null) return secretFound(secret);

  // Step 2: the settings.
  const settings = `${kp}settings/`;
  const warnings: string[] = [];
  const topicsRead = await read(fetchFn, `${settings}topics.ttl`, {
    accept: "text/turtle",
  });
  if (topicsRead.status !== "ok" && unreachable(topicsRead.status))
    return ownPodUnreachable();
  const topicList =
    topicsRead.status === "ok"
      ? parseTopicList(topicsRead.body, `${settings}topics.ttl`)
      : ({ status: "invalid" } as const);
  const listed = topicList.status === "ok" ? topicList.topics : [];
  const identifiers = listed.map((topic) => topic.identifier);

  const sharedRead = await read(fetchFn, `${settings}shared-topics.ttl`, {
    accept: "text/turtle",
  });
  const sharedList =
    sharedRead.status === "ok"
      ? parseSharedTopics(sharedRead.body, `${settings}shared-topics.ttl`)
      : ({ status: "invalid" } as const);
  // A list that cannot be read: every topic counts as shared (ADR-0014).
  const isShared = (topic: string) =>
    sharedList.status !== "ok" || sharedList.topics.includes(topic);

  // Without the topic list everything is held back anyway, and its
  // `always_ask` could not be checked against the list.
  const privacyRead =
    topicList.status === "ok"
      ? await read(fetchFn, `${settings}privacy.md`)
      : null;
  const privacy =
    privacyRead?.status === "ok"
      ? parsePrivacy(privacyRead.body, identifiers)
      : ({ status: "invalid" } as const);

  // Step 3: split and classify, then the secret check once more. While
  // the classification of the start values and the Pod differ, no model
  // is called (option A, specification 1.4, "User settings").
  let facts: ClassifiedFact[];
  const answers: unknown[] = [];
  if (topicList.status !== "ok") {
    warnings.push("topic-list-unreadable");
    facts = [cautiousFact(content, "topic-list-unreadable")];
  } else if (context.classifierMismatch) {
    facts = [cautiousFact(content, "classifier-mismatch")];
  } else {
    const offered = listed
      .filter((topic) => !topic.renamed)
      .map(({ identifier, label }) => ({ identifier, label }));
    // What the model said is kept for the secret check below: a fact it
    // wrote is never stored (step 4 of the check), but a key it joined
    // shows that the content holds one.
    const classifier: Classifier = async (input) => {
      const output = await context.classifier(input);
      answers.push(output);
      return output;
    };
    facts = await classify(
      classifier,
      { content, topics: offered },
      identifiers,
    );
  }
  if (privacyRead !== null && privacy.status !== "ok")
    warnings.push("privacy-unusable");
  // Every text the classification returns is checked: the content and
  // the tags of every fact as the model wrote them and as they are
  // stored, each tag and the tags together, and a proposed topic, which
  // reaches the result. The tags together only for what is not a
  // number: numbers of the content joined can pass a check by chance,
  // and a tag kept holds only words of its fact, which step 1 checked.
  const joinedOf = (tags: readonly string[]) => [tags.join(" "), tags.join("")];
  const said = answers.flatMap((answer) => {
    const list: unknown = (answer as { facts?: unknown } | null)?.facts;
    if (!Array.isArray(list)) return [];
    return list.flatMap((fact: unknown) => {
      const { content: text, tags } = (fact ?? {}) as {
        content?: unknown;
        tags?: unknown;
      };
      const words = Array.isArray(tags)
        ? tags.filter((tag): tag is string => typeof tag === "string")
        : [];
      return [
        { texts: [typeof text === "string" ? text : "", ...words], words },
      ];
    });
  });
  const returned = [
    ...said,
    ...facts.map((fact) => ({
      texts: [fact.content, ...fact.tags, fact.proposedTopic ?? ""],
      words: fact.tags,
    })),
  ];
  for (const { texts, words } of returned) {
    for (const text of texts) {
      const kind = findSecret(text);
      if (kind !== null) return secretReturned(kind);
    }
    for (const text of joinedOf(words)) {
      const kind = findSecret(text, { numbers: false });
      if (kind !== null) return secretReturned(kind);
    }
  }

  // Step 4 needs the comparison of task 5.3; until then the same fact
  // twice in one split is written once, the first (Amelia's review of
  // PR #153).
  facts = facts.filter(
    (fact, index) =>
      facts.findIndex((f) => f.content === fact.content) === index,
  );

  // Step 5: choose the container (ADR-0014, ADR-0029) and write.
  if (context.classifierMismatch) warnings.push("classifier-mismatch");
  // Why a fact is held back: without a topic nothing else is asked; a
  // procedural item always; in a shared topic the rules of ADR-0014
  // (core) on the values stored, `uncertainty` among them (ADR-0059).
  const reasonsOf = (
    fact: ClassifiedFact,
    uncertainty: string[] | undefined,
  ): HeldReason[] => {
    const { topic } = fact;
    if (topic === null) return ["no-topic-chosen"];
    const reasons: HeldReason[] = [];
    if (fact.memoryType === "procedural") reasons.push("procedural");
    if (isShared(topic))
      reasons.push(...rulesMet({ ...fact, uncertainty }, topic, privacy));
    return reasons;
  };

  // A topic on the list whose container is missing: writing into it
  // would let the server make the container without an ACL of its own,
  // so the item is held back instead (Amelia's review of PR #169). Any
  // other answer is left to the write itself.
  const folderMissing = new Map<string, boolean>();
  const missing = async (topic: string) => {
    let known = folderMissing.get(topic);
    if (known === undefined) {
      const answer = await aclAddress(fetchFn, `${kp}memory/${topic}/`);
      known = answer.status === "not-found";
      folderMissing.set(topic, known);
      if (known && !warnings.includes("topic-folder-missing"))
        warnings.push("topic-folder-missing");
    }
    return known;
  };

  const now = new Date().toISOString();
  const written: RememberedFact[] = [];
  for (const fact of facts) {
    const { topic } = fact;
    // Only `remember` sets it, with the reason of the check (ADR-0059).
    const uncertainty = fact.uncertain === null ? undefined : [fact.uncertain];
    const reasons = reasonsOf(fact, uncertainty);
    // The container is asked about only when nothing else holds the
    // fact back.
    if (reasons.length === 0 && topic !== null && (await missing(topic)))
      reasons.push("topic-folder-missing");
    const held = reasons.length > 0;
    const identifier = `urn:uuid:${crypto.randomUUID()}`;
    const item: MemoryItem = {
      "@context": itemContext,
      "@id": "",
      "@type": "MemoryItem",
      identifier,
      memoryType: fact.memoryType,
      ...(topic === null ? {} : { topic }),
      content: fact.content,
      tags: fact.tags,
      ...(fact.memoryType === "episodic"
        ? { occurredAt: fact.occurredAt ?? now }
        : {}),
      sensitivity: fact.sensitivity,
      confidence: fact.confidence,
      onwardSharing: fact.onwardSharing,
      aboutOtherPerson: fact.aboutOtherPerson,
      ...(uncertainty === undefined ? {} : { uncertainty }),
      ...(held ? { confirmation: "waiting" as const } : {}),
      "prov:wasAttributedTo": context.agent,
      "prov:generatedAtTime": now,
    };
    const container = held ? "private" : topic;
    const address = `${kp}memory/${container}/${itemFileName(identifier)}`;
    const check = checkItem(item, { address, created: true });
    if (!check.ok)
      throw new Error(`remember built an invalid item: ${check.error}`);

    const result = await write(fetchFn, address, JSON.stringify(item), {
      contentType: "application/ld+json",
      ifNoneMatch: "*",
    });
    if (result.status !== "written") {
      if (written.length === 0 && unreachable(result.status))
        return ownPodUnreachable();
      const names = written.map((f) => f.identifier).join(", ");
      return error(
        "write-incomplete",
        written.length === 0
          ? "No item was stored."
          : `Stored before the write stopped: ${names}.`,
      );
    }
    written.push({
      identifier,
      content: fact.content,
      memoryType: fact.memoryType,
      topic,
      outcome: "added",
      state: held ? "waiting" : "stored",
      replaces: null,
      proposedTopic: fact.proposedTopic,
      reasons,
      uncertain: fact.uncertain,
    });
  }
  return { status: "ok", facts: written, asked: false, warnings };
}
