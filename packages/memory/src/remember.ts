// `remember` (task 3.1; specification 1.4, "remember"; ADR-0013,
// ADR-0014, ADR-0029, ADR-0032, ADR-0045), with the check before a write
// of task 5.3 (step 4, ADR-0016) and the confirmation question of task
// 3.4 (step 6, ADR-0015 as amended by ADR-0058).
import {
  aclAddress,
  checkItem,
  isTopicIdentifier,
  itemContext,
  itemFileName,
  list,
  oncePerIdentifier,
  readContainers,
  ruleNames,
  rulesMet,
  parsePrivacy,
  parseSharedTopics,
  parseTopicList,
  read,
  validItems,
  write,
  type ContainedItem,
  type MemoryItem,
  type Refusal,
} from "@knowledge-pods/core";
import { check as compare, candidates, type Checker } from "./check.js";
import {
  cautiousFact,
  classify,
  type ClassifiedFact,
  type Classifier,
  type Uncertainty,
} from "./classification.js";
import {
  confirm,
  readersOf,
  type Asking,
  type HeldItem,
  type Outcome,
} from "./question.js";
import { findSecret } from "./secrets.js";

export interface RememberContext {
  /** A fetch signed in as the agent (ADR-0027). */
  fetch: typeof fetch;
  /** The app folder `<kp>` of the owner's Pod, ending with a slash. */
  appFolder: string;
  /** The WebID of the agent that writes (`prov:wasAttributedTo`). */
  agent: string;
  classifier: Classifier;
  /** The model of the check before a write (task 5.3). */
  checker: Checker;
  /** One line for standard error when the check's model answers out of form. */
  log?: (line: string) => void;
  /**
   * The classification of the start values differs from the preferences
   * document, or the document names none: no model is called, the whole
   * content is held back as one item, and the result carries
   * `classifier-mismatch` (specification 1.4, "User settings"; ADR-0039).
   */
  classifierMismatch: boolean;
  /**
   * How to ask the person, when the client declared elicitation (step 6,
   * "The confirmation question"); without it nothing is asked.
   */
  asking?: Asking | undefined;
}

/** What the answers to the question, or the owner tool meanwhile, made of a fact. */
export type FactAnswer =
  | "released"
  | "adopted"
  | "released-meanwhile"
  | "filed-meanwhile"
  | "declined-meanwhile"
  | "changed-meanwhile"
  | "gone";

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
  /**
   * What the question made of the fact, for its line of the text
   * rendering (specification 1.4); null when nothing. Not part of the
   * tool's structured result.
   */
  answer: FactAnswer | null;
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

export class Unreachable extends Error {}

// A refusal in the own Pod that is not "does not exist" means the Pod
// cannot be read, as in `recall`.
function reachable<T extends { status: string }>(
  result: T | Refusal,
): Exclude<T, Refusal> | null {
  if (result.status === "not-found") return null;
  if (unreachable(result.status)) throw new Unreachable();
  return result as Exclude<T, Refusal>;
}

// The valid own items, one copy per identifier, read from every
// container as `recall` reads them: an item that replaces another may
// lie in another container (ADR-0016). Items that fail a check are left
// out, as `recall` leaves them out. `promote` reads them the same way.
export async function ownItems(
  fetchFn: typeof fetch,
  kp: string,
): Promise<ContainedItem[]> {
  const folder = reachable(await list(fetchFn, `${kp}memory/`));
  const containers =
    folder?.status !== "ok"
      ? []
      : folder.members
          .filter((member) => member.endsWith("/"))
          .map((member) => ({
            url: member,
            name: member.slice(0, -1).split("/").pop()!,
          }))
          .filter(({ name }) => name === "private" || isTopicIdentifier(name));
  const read_ = await readContainers(fetchFn, containers, reachable);
  const found = read_.filter(
    (entry): entry is ContainedItem => entry !== null && entry !== "invalid",
  );
  return validItems(oncePerIdentifier(found, new Map()));
}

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

  // Step 4, first part: the same fact twice in one split is written
  // once, the first, without a call (Amelia's review of PR #153).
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

  // Step 4, the check before a write (specification 1.4): the own items
  // are read once, when the first fact with a topic needs them, and
  // follow the writes of this call. No model is called while the
  // content is held back whole (no topic list, `classifier-mismatch`).
  let own: ContainedItem[] | null = null;
  let ownUnreadable = false;
  // A model that gave no answer at all is not asked again in this call:
  // each fact would wait for its time limit (specification 1.4).
  let unanswered = false;
  // An item held already is named once, however many facts it holds.
  const named = new Set<string>();
  const checkSkipped = () => {
    if (!warnings.includes("check-skipped")) warnings.push("check-skipped");
  };

  const now = new Date().toISOString();
  const written: RememberedFact[] = [];
  // The items this call holds back with a topic, for the question.
  const heldItems: HeldItem[] = [];
  for (const fact of facts) {
    const { topic } = fact;
    let replaces: ContainedItem | null = null;
    if (
      topic !== null &&
      topicList.status === "ok" &&
      !context.classifierMismatch
    ) {
      if (own === null && !ownUnreadable) {
        try {
          own = await ownItems(fetchFn, kp);
        } catch (failure) {
          if (!(failure instanceof Unreachable)) throw failure;
          // One item or container that cannot be read must not stop
          // the call: the facts are added unchecked. A Pod that cannot
          // be reached at all fails at the first write, as before.
          ownUnreadable = true;
        }
      }
      if (own === null || unanswered) checkSkipped();
      else {
        const result = await compare(
          context.checker,
          fact,
          candidates(own, topic),
          context.log,
        );
        if (result.outcome === "unchanged") {
          const { item, container } = result.item;
          if (named.has(item.identifier)) continue;
          named.add(item.identifier);
          written.push({
            identifier: item.identifier,
            content: item.content,
            memoryType: item.memoryType,
            // A waiting item names its topic; any other one is in it.
            topic: container === "private" ? (item.topic ?? topic) : container,
            outcome: "unchanged",
            state: container === "private" ? "waiting" : "stored",
            replaces: null,
            proposedTopic: null,
            reasons: [],
            uncertain: null,
            answer: null,
          });
          continue;
        }
        if (result.outcome === "replaced") replaces = result.item;
        else if (result.skipped !== null) {
          checkSkipped();
          if (result.skipped === "no-answer") unanswered = true;
        }
      }
    }
    // Only `remember` sets it, with the reason of the check (ADR-0059).
    const uncertainty = fact.uncertain === null ? undefined : [fact.uncertain];
    const reasons = reasonsOf(fact, uncertainty);
    // The container is asked about only when nothing else holds the
    // fact back.
    if (reasons.length === 0 && topic !== null && (await missing(topic)))
      reasons.push("topic-folder-missing");
    const held = reasons.length > 0;
    // A waiting item is replaced only by an item that does not wait
    // itself: both waiting, the owner sees both and chooses (ADR-0074).
    if (held && replaces?.container === "private") replaces = null;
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
      ...(replaces === null ? {} : { supersedes: replaces.item.identifier }),
      "prov:wasAttributedTo": context.agent,
      "prov:generatedAtTime": now,
    };
    const container = held ? "private" : topic;
    const address = `${kp}memory/${container}/${itemFileName(identifier)}`;
    const check = checkItem(item, { address, created: true });
    if (!check.ok)
      throw new Error(`remember built an invalid item: ${check.error}`);

    const body = JSON.stringify(item);
    const result = await write(fetchFn, address, body, {
      contentType: "application/ld+json",
      ifNoneMatch: "*",
    });
    if (result.status !== "written") {
      if (
        !written.some((f) => f.outcome !== "unchanged") &&
        unreachable(result.status)
      )
        return ownPodUnreachable();
      const names = written
        .filter((f) => f.outcome !== "unchanged")
        .map((f) => f.identifier);
      return error(
        "write-incomplete",
        names.length === 0
          ? "No item was stored."
          : `Stored before the write stopped: ${names.join(", ")}.`,
      );
    }
    // What the next facts of this call are compared with: an item a
    // waiting one replaces still holds (ADR-0016).
    if (own !== null && container !== null)
      own = validItems([...own, { item, container }]);
    written.push({
      identifier,
      content: fact.content,
      memoryType: fact.memoryType,
      topic,
      outcome: replaces === null ? "added" : "replaced",
      state: held ? "waiting" : "stored",
      replaces: replaces === null ? null : replaces.item.identifier,
      proposedTopic: fact.proposedTopic,
      reasons,
      uncertain: fact.uncertain,
      answer: null,
    });
    if (held && topic !== null)
      heldItems.push({
        identifier,
        topic,
        memoryType: fact.memoryType,
        content: fact.content,
        body,
      });
  }

  // Step 6: the confirmation question, if the client can be asked.
  if (context.asking === undefined || heldItems.length === 0)
    return { status: "ok", facts: written, asked: false, warnings };
  const confirmation = await confirm(
    {
      fetch: fetchFn,
      appFolder: kp,
      isShared,
      readers: readersOf(
        sharedRead.status === "ok" ? sharedRead.body : null,
        `${settings}shared-topics.ttl`,
      ),
      missing,
    },
    heldItems,
    context.asking,
  );
  // An unchanged fact that names an item of this call takes its state
  // too, so that one identifier never stands with two states.
  for (const fact of written) {
    const outcome = confirmation.outcomes.get(fact.identifier);
    if (outcome !== undefined) Object.assign(fact, factAfter(fact, outcome));
  }
  if (
    written.some((fact) => fact.reasons.includes("topic-folder-missing")) &&
    !warnings.includes("topic-folder-missing")
  )
    warnings.push("topic-folder-missing");
  if (confirmation.status === "unreachable")
    return error(
      "own-pod-unreachable",
      "The own Pod did not answer or refused access after the question; what was not moved yet waits for the owner tool.",
    );
  if (confirmation.status === "incomplete") {
    // The other facts and their states, never their content or readers.
    const others = written
      .filter((fact) => fact.identifier !== confirmation.stopped)
      .map((fact) => `${fact.identifier} ${fact.state}`);
    return error(
      "write-incomplete",
      `${confirmation.stopped} stopped half-way and may lie in two places${others.length === 0 ? "" : `; ${others.join("; ")}`}.`,
    );
  }
  return {
    status: "ok",
    facts: written,
    asked: confirmation.asked,
    warnings,
  };
}

// The fields of a fact after the question (specification 1.4, "The
// confirmation question"): a fact answered keeps the reasons it was
// asked for.
function factAfter(
  fact: RememberedFact,
  outcome: Outcome,
): Partial<RememberedFact> {
  switch (outcome.kind) {
    case "released":
      return { state: "released", answer: "released" };
    case "adopted":
      return { state: "stored", answer: "adopted" };
    case "unmarked":
      return { state: "stored" };
    case "folder-missing":
      return fact.reasons.includes("topic-folder-missing")
        ? {}
        : { reasons: [...fact.reasons, "topic-folder-missing"] };
    case "released-meanwhile":
      return {
        state: "released",
        topic: outcome.topic,
        answer: "released-meanwhile",
      };
    case "filed-meanwhile":
      return {
        state: "stored",
        topic: outcome.topic,
        answer: "filed-meanwhile",
      };
    case "declined-meanwhile":
      return { state: "declined", answer: "declined-meanwhile" };
    case "changed-meanwhile":
      return { answer: "changed-meanwhile" };
    case "gone":
      return { answer: "gone" };
    case "waiting":
      return {};
  }
}
