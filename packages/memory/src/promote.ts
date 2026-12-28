// `promote` (task 3.5; specification 1.4, "promote"; ADR-0013,
// ADR-0014, ADR-0016, ADR-0029, ADR-0030, ADR-0045): files an item of
// the caller's own Pod under another topic, under the checks of
// `remember`. It classifies nothing: the rules read the values the item
// already holds. Where it asks, the item first waits in `private`, as
// `remember` holds back, and the confirmation question of task 3.4 asks
// about it if the client can be asked (ADR-0015 as amended by ADR-0058).
import {
  aclAddress,
  isTopicIdentifier,
  itemDate,
  itemFileName,
  list,
  meetsRule as meetsAnyRule,
  namesAfterMove,
  ownerOfAgent,
  parseItem,
  parsePrivacy,
  parseSharedTopics,
  parseTopicList,
  read,
  remove,
  supersedesOf,
  write,
  checkItem,
  type ContainedItem,
  type MemoryItem,
} from "@knowledge-pods/core";
import { z } from "zod";
import { check as compare, candidates, type Checker } from "./check.js";
import { confirm, readersOf, type Asking } from "./question.js";
import { ownItems, Unreachable, type FactAnswer } from "./remember.js";
import { findSecret } from "./secrets.js";

export interface PromoteContext {
  /** A fetch signed in as the agent (ADR-0027). */
  fetch: typeof fetch;
  /** The app folder `<kp>` of the owner's Pod, ending with a slash. */
  appFolder: string;
  /** The model of the check before a write, as for `remember` (#242). */
  checker: Checker;
  /** One line for standard error when the check's model answers out of form. */
  log?: (line: string) => void;
  /**
   * The classification of the start values differs from the preferences
   * document: every topic counts as in `always_ask` (specification 1.4,
   * "User settings"; ADR-0039), and no model is called, as for `remember`.
   */
  classifierMismatch: boolean;
  /**
   * The agent's WebID, from its token. The owner is the person its
   * document names (`ownerOfAgent`), never a start value, which a
   * project's MCP configuration may set; so an item whose `subject` is
   * the owner is not taken as about someone else. Without it, or with
   * no owner in the document, every `subject` counts as someone else
   * (#203).
   */
  agent?: string | undefined;
  /** How to ask the person, when the client declared elicitation. */
  asking?: Asking | undefined;
}

export interface PromoteOutput {
  identifier: string;
  topic: string;
  state: "stored" | "released" | "waiting" | "declined";
  asked: boolean;
  /**
   * What the check before a write did: filed under the target, filed as
   * the replacement of `existing`, or nothing written (`unchanged`),
   * where `topic` and `state` say where the item still lies.
   */
  outcome: "moved" | "replaced" | "unchanged";
  /**
   * The item of the target the check named: the one that holds the fact
   * already (`unchanged`), the one replaced (`replaced`), or a similar
   * one that stays in effect next to the item (`moved`). `state`: one
   * that waits for the owner has no effect yet. `newer`: it was written
   * after the item.
   */
  existing: {
    identifier: string;
    content: string;
    state: "stored" | "released" | "waiting";
    newer: boolean;
  } | null;
  warnings: string[];
  /**
   * What the question made of the item, for its sentence of the text
   * rendering (specification 1.4); null when nothing. Not part of the
   * tool's structured result.
   */
  answer: FactAnswer | null;
}

export type PromoteResult =
  | { status: "ok"; output: PromoteOutput }
  | { status: "error"; code: string; message: string };

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const itemIdentifier = new RegExp(`^urn:uuid:${uuid}$`);
const roleAgent = new RegExp(`^${uuid}#id$`);

/** The input of `promote` (specification 1.4). */
export const promoteInputSchema = z.strictObject({
  item: z.string().regex(itemIdentifier),
  target: z.string().refine(isTopicIdentifier),
});

const bounds: Record<string, string> = {
  item: "an item's identifier, urn:uuid: and a lowercase UUID",
  target: "a topic identifier",
};

const error = (code: string, message: string): PromoteResult => ({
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
    "The own Pod did not answer or refused access. Nothing was moved.",
  );

// Every copy of the item: the containers that hold its file, `private`
// and the topic containers. Two copies are left by a rename or a move
// that stopped half way. ADR-0016 resolves them on the next run of the
// owner tool or the memory server, which the memory server does not do
// yet, and only the owner tool resolves those of a pending rename
// (ADR-0041); so `promote` touches neither.
async function find(
  fetchFn: typeof fetch,
  memory: string,
  identifier: string,
): Promise<{ container: string; body: string; etag: string | null }[]> {
  const folder = await list(fetchFn, memory);
  if (folder.status === "not-found") return [];
  if (folder.status !== "ok") throw new Unreachable();
  const containers = folder.members
    .filter((member) => member.endsWith("/"))
    // The last segment, as `recall` takes it.
    .map((member) => member.slice(0, -1).split("/").pop() ?? "")
    .filter((name) => name === "private" || isTopicIdentifier(name));
  const file = itemFileName(identifier);
  const copies: { container: string; body: string; etag: string | null }[] = [];
  for (const container of containers) {
    const found = await read(fetchFn, `${memory}${container}/${file}`);
    if (found.status === "ok")
      copies.push({ container, body: found.body, etag: found.etag });
    else if (found.status !== "not-found") throw new Unreachable();
  }
  return copies;
}

// Every text of an item that could carry a secret, at any depth, unknown
// keys and IRIs among them, as it is (not JSON-encoded, which would hide
// a value on the next line): each string, each whole number, each key
// name, each key with its value (`"password": "..."` tells only together
// that the value is one), and the tags together, as `remember` checks
// what it writes (ADR-0032). Two strings are left out, since they are
// random and about one in 1600 holds digits that pass as a card number,
// so `promote` would refuse the item every time: one that is an item
// identifier and nothing else (#274), and in `prov:wasAttributedTo` the
// WebID of a role agent of this Pod (#300). For the tags together
// `numbers` is false: joined, they can pass as a card number by chance.
// For a key with its value too: next to its key an identifier would no
// longer stand alone. Each part is checked for numbers by itself. Of a
// key and its value only the ends that meet are joined, so that a long
// key does not count once per entry of its list.
function textsOf(
  item: MemoryItem,
  kp: string,
): { text: string; numbers: boolean }[] {
  const texts = [item.tags.join(" "), item.tags.join("")].map((text) => ({
    text,
    numbers: false,
  }));
  const add = (text: string) => {
    if (!itemIdentifier.test(text)) texts.push({ text, numbers: true });
  };
  const walk = (key: string, value: unknown): void => {
    if (typeof value === "string" || Number.isInteger(value)) {
      const text = String(value);
      texts.push({
        text: `${key.slice(-40)}: ${text.slice(0, 40)}`,
        numbers: false,
      });
      add(text);
    } else if (Array.isArray(value))
      value.forEach((entry) => {
        walk(key, entry);
      });
    else if (typeof value === "object" && value !== null)
      walkEntries(Object.entries(value));
  };
  const walkEntries = (entries: [string, unknown][]) => {
    for (const [key, value] of entries) {
      add(key);
      walk(key, value);
    }
  };
  walkEntries(
    Object.entries(item).filter(
      ([key, value]) =>
        key !== "@context" &&
        !(key === "prov:wasAttributedTo" && isRoleAgent(value, kp)),
    ),
  );
  return texts;
}

/** Whether `value` is the WebID of a role agent of this Pod (specification 1.3). */
const isRoleAgent = (value: unknown, kp: string) =>
  typeof value === "string" &&
  value.startsWith(`${kp}agents/`) &&
  roleAgent.test(value.slice(`${kp}agents/`.length));

/** Whether both items are events and happened on different days. */
const onOtherDays = (one: MemoryItem, other: MemoryItem) =>
  one.memoryType === "episodic" &&
  other.memoryType === "episodic" &&
  itemDate(one).slice(0, 10) !== itemDate(other).slice(0, 10);

/** Files the item `input.item` of the own Pod under `input.target`. */
export async function promote(
  context: PromoteContext,
  input: unknown,
): Promise<PromoteResult> {
  const parsed = promoteInputSchema.safeParse(input);
  if (!parsed.success) {
    const { issues } = parsed.error;
    if (issues.some((issue) => issue.code === "unrecognized_keys"))
      return error(
        "invalid-input",
        "unknown parameter; the parameters are item, target",
      );
    // The message names the parameter and its bound, never the value.
    const parameter = String(issues[0]?.path[0] ?? "item");
    return error(
      "invalid-input",
      `${parameter} must be ${bounds[parameter] ?? "as the input schema says"}`,
    );
  }
  const { item: identifier, target } = parsed.data;
  const { fetch: fetchFn, appFolder: kp } = context;
  const memory = `${kp}memory/`;
  const settings = `${kp}settings/`;
  const warnings: string[] = [];

  // The item, and the refusals in the order of specification 1.4.
  let copies: Awaited<ReturnType<typeof find>>;
  try {
    copies = await find(fetchFn, memory, identifier);
  } catch (caught) {
    if (caught instanceof Unreachable) return ownPodUnreachable();
    throw caught;
  }
  const [found] = copies;
  if (found === undefined)
    return error(
      "item-not-found",
      "No item with that identifier lies in the own Pod.",
    );
  if (copies.length > 1)
    return error(
      "write-incomplete",
      `The item lies in ${copies.map((c) => c.container).join(" and ")}, left by a rename or a move that stopped; the owner tool resolves it, so nothing was moved: ${identifier}.`,
    );
  const source = `${memory}${found.container}/${itemFileName(identifier)}`;
  // Every write below is conditional on the version read; without one
  // nothing is moved (Community Solid Server sends an ETag).
  const etag = found.etag;
  const checked = parseItem(found.body, source);
  if (!checked.ok)
    return error(
      "item-invalid",
      `The item fails the check ${checked.error}; the owner tool lists it.`,
    );
  const item = checked.item;
  if (item.confirmation === "declined")
    return error(
      "item-declined",
      "The owner kept this item private; only the owner can release it.",
    );
  // An item the owner put into `private` without a decision stays
  // there: moved into a topic without readers, a later review before
  // the first reader would see only items that meet a rule, so a "keep
  // it private" would be lost (ADR-0013: an estimate must not overrule
  // the owner). A waiting item carries `confirmation` and moves.
  if (found.container === "private" && item.confirmation === undefined)
    return error(
      "item-parked",
      "The owner put this item in private; only the owner moves it, with kp item move.",
    );
  if (item.topic === undefined)
    return error(
      "item-without-topic",
      "The item has no topic; the owner gives it one with kp item assign-topic.",
    );
  // A confirmed rule stays where the owner put it: holding it back would
  // take it out of effect without the owner (ADR-0029, ADR-0052).
  if (
    item.memoryType === "procedural" &&
    found.container !== "private" &&
    item.confirmation === undefined
  )
    return error(
      "item-is-rule",
      "The item is a confirmed rule; only the owner moves it, with kp item move.",
    );
  // The checks of `remember`: the item is checked for secrets again,
  // since an item entered by hand never was (ADR-0032).
  for (const { text, numbers } of textsOf(item, kp)) {
    const secret = findSecret(text, { numbers });
    if (secret !== null)
      return error(
        "secret-found",
        `The item holds ${/^[AEIOU]/i.test(secret) ? "an" : "a"} ${secret}. Nothing was moved.`,
      );
  }

  // The topic list: the target must be on it, and neither the target nor
  // the item's topic may be under the old name of a pending rename, which
  // is the rename's to move (ADR-0041).
  const readTopics = async (): Promise<PromoteResult | string[]> => {
    const topicsRead = await read(fetchFn, `${settings}topics.ttl`, {
      accept: "text/turtle",
    });
    if (topicsRead.status !== "ok" && unreachable(topicsRead.status))
      return ownPodUnreachable();
    const topicList =
      topicsRead.status === "ok"
        ? parseTopicList(topicsRead.body, `${settings}topics.ttl`)
        : ({ status: "invalid" } as const);
    // Without a list no target can be checked.
    const listed = topicList.status === "ok" ? topicList.topics : [];
    if (!listed.some((topic) => topic.identifier === target && !topic.renamed))
      return error(
        "topic-unknown",
        topicList.status === "ok"
          ? "The target is not a topic of the owner's list."
          : "The topic list could not be read, so no target can be checked.",
      );
    if (
      listed.some(
        (topic) => topic.identifier === found.container && topic.renamed,
      )
    )
      return error(
        "write-incomplete",
        `The item lies in ${found.container}, which is being renamed; the owner tool moves it, so nothing was moved: ${identifier}.`,
      );
    return listed.map((topic) => topic.identifier);
  };
  let topics = await readTopics();
  if (!Array.isArray(topics)) return topics;
  if (context.classifierMismatch) warnings.push("classifier-mismatch");
  // Already there: nothing to move, and the state stays as it is.
  if (found.container === target)
    return {
      status: "ok",
      output: {
        identifier,
        topic: target,
        state: item.releasedAt !== undefined ? "released" : "stored",
        asked: false,
        outcome: "unchanged",
        existing: null,
        warnings,
        answer: null,
      },
    };

  // The check before a write, as in `remember` (#242): does an item of
  // the target hold this fact already, or does this one make it out of
  // date? The item itself is left out: one that waits with the target as
  // its topic would be found as its own duplicate. An item that is not
  // in effect (replaced or withdrawn) is filed without the check, since
  // it must not take an item of the target out of effect. The model can
  // take minutes to answer, so the topic list is read again after it, and
  // the settings that decide who reads the item only then. What the
  // owner did meanwhile counts too: an item they deleted, declined,
  // withdrew or edited is not moved, and one of the target they deleted,
  // moved or edited is neither the same nor replaced.
  // The valid own items; null when one cannot be read, which stops
  // nothing, as in `remember`.
  const ownNow = async (): Promise<ContainedItem[] | null> => {
    try {
      return await ownItems(fetchFn, kp);
    } catch (caught) {
      if (!(caught instanceof Unreachable)) throw caught;
      warnings.push("check-skipped");
      return null;
    }
  };
  // In effect as before: an edit leaves the old item as it is and writes
  // a new one that replaces it.
  const isIn = (own: readonly ContainedItem[], entry: ContainedItem) =>
    own.some(
      (one) =>
        one.item.identifier === entry.item.identifier &&
        one.container === entry.container &&
        JSON.stringify(one.item) === JSON.stringify(entry.item),
    );
  let outdated: ContainedItem | null = null;
  let existing: PromoteOutput["existing"] = null;
  if (!context.classifierMismatch) {
    const own = await ownNow();
    const self = own?.find((entry) => entry.item.identifier === identifier);
    if (own !== null && self !== undefined) {
      let asked = false;
      const result = await compare(
        (input) => {
          asked = true;
          return context.checker(input);
        },
        item,
        candidates(
          // The model sees no dates: the same words about another day
          // are another event, so those are not compared at all.
          own.filter(
            (entry) =>
              entry.item.identifier !== identifier &&
              !onOtherDays(item, entry.item),
          ),
          target,
        ),
        context.log,
      );
      let after: ContainedItem[] | null = own;
      if (asked) {
        topics = await readTopics();
        if (!Array.isArray(topics)) return topics;
        after = await ownNow();
        if (after !== null && !isIn(after, self))
          return error(
            "write-incomplete",
            "The item changed meanwhile; nothing was moved.",
          );
      }
      if (result.outcome === "added") {
        if (result.skipped !== null && !warnings.includes("check-skipped"))
          warnings.push("check-skipped");
      } else if (after !== null && isIn(after, result.item)) {
        const other = result.item;
        const written = (of: MemoryItem) =>
          Date.parse(of["prov:generatedAtTime"]);
        existing = {
          identifier: other.item.identifier,
          content: other.item.content,
          state:
            other.container === "private"
              ? "waiting"
              : other.item.releasedAt !== undefined
                ? "released"
                : "stored",
          newer: written(other.item) > written(item),
        };
        if (result.outcome === "unchanged")
          return {
            status: "ok",
            output: {
              identifier,
              topic:
                found.container === "private" ? item.topic : found.container,
              state:
                found.container === "private"
                  ? "waiting"
                  : item.releasedAt !== undefined
                    ? "released"
                    : "stored",
              asked: false,
              outcome: "unchanged",
              existing,
              warnings,
              answer: null,
            },
          };
        // Unlike a fact of `remember`, the item is not new, so it
        // replaces only an item written before it. Otherwise both stay,
        // and the result names the other one.
        if (written(other.item) < written(item)) outdated = other;
      }
    }
  }

  const sharedRead = await read(fetchFn, `${settings}shared-topics.ttl`, {
    accept: "text/turtle",
  });
  const sharedList =
    sharedRead.status === "ok"
      ? parseSharedTopics(sharedRead.body, `${settings}shared-topics.ttl`)
      : ({ status: "invalid" } as const);
  // A list that cannot be read: every topic counts as shared (ADR-0014).
  const shared =
    sharedList.status !== "ok" || sharedList.topics.includes(target);
  const privacyRead = await read(fetchFn, `${settings}privacy.md`);
  const privacy =
    privacyRead.status === "ok"
      ? parsePrivacy(privacyRead.body, topics)
      : ({ status: "invalid" } as const);
  if (privacy.status !== "ok") warnings.push("privacy-unusable");

  // The rules of ADR-0014 on the values the item holds (core, as for
  // `remember` and the review), and a classification that differs from
  // the Pod's, as for `remember`.
  // The owner, only where the rules decide something (a shared target
  // and an item with a subject), and only from an agent of this Pod: an
  // agent elsewhere could name anyone (#203).
  const agent = context.agent;
  const owner =
    shared &&
    item.subject !== undefined &&
    agent !== undefined &&
    URL.canParse(agent) &&
    new URL(agent).href === agent &&
    agent.startsWith(`${kp}agents/`)
      ? await ownerOfAgent(fetchFn, agent)
      : undefined;
  const meetsRule =
    context.classifierMismatch || meetsAnyRule(item, target, privacy, owner);
  // A topic on the list without its container: the server would make
  // it without an ACL of its own (as in `remember`).
  const folder = await aclAddress(fetchFn, `${memory}${target}/`);
  const folderMissing = folder.status === "not-found";
  if (folderMissing) warnings.push("topic-folder-missing");
  const held =
    item.memoryType === "procedural" ||
    (shared && (found.container === "private" || meetsRule)) ||
    folderMissing;

  // Two waiting items both wait (ADR-0074).
  const replaces =
    outdated === null || (held && outdated.container === "private")
      ? null
      : outdated.item.identifier;
  const names = await namesAfterMove(
    fetchFn,
    memory,
    { item, container: found.container },
    target,
  );
  if (names.status !== "ok") return ownPodUnreachable();
  if (names.dropped.length > 0) warnings.push("replacement-dropped");
  const named = [
    ...new Set([...names.kept, ...(replaces === null ? [] : [replaces])]),
  ];

  // The moved item: the target as its topic, without the release and
  // the confirmation of before (a release covers one topic, ADR-0014),
  // waiting if held, and without its provenance link once it lies where
  // others read it (ADR-0030); a held item keeps it until the owner
  // decides. `supersedes` names what the item replaces now (ADR-0084).
  // Every other key stays (ADR-0047).
  const moved: Record<string, unknown> = { ...item, topic: target };
  delete moved.releasedAt;
  delete moved.confirmation;
  if (held) moved.confirmation = "waiting";
  delete moved.supersedes;
  if (named.length > 0) moved.supersedes = supersedesOf(named);
  if (shared && !held) delete moved["prov:wasDerivedFrom"];
  const container = held ? "private" : target;
  const destination = `${memory}${container}/${itemFileName(identifier)}`;
  const check = checkItem(moved, { address: destination });
  if (!check.ok)
    throw new Error(`promote built an invalid item: ${check.error}`);

  const state: PromoteOutput["state"] = held ? "waiting" : "stored";
  const output: PromoteOutput = {
    identifier,
    topic: target,
    state,
    asked: false,
    // Also when it names the other one already, from before it waited.
    outcome:
      existing !== null && named.includes(existing.identifier)
        ? "replaced"
        : "moved",
    existing,
    warnings,
    answer: null,
  };
  // A held item is asked about if the client can be asked; one whose
  // target has no container is not (specification 1.4).
  const done = async (): Promise<PromoteResult> => {
    if (!held || context.asking === undefined || folderMissing)
      return { status: "ok", output };
    const confirmation = await confirm(
      {
        fetch: fetchFn,
        appFolder: kp,
        isShared: () => shared,
        readers: readersOf(
          sharedRead.status === "ok" ? sharedRead.body : null,
          `${settings}shared-topics.ttl`,
        ),
        missing: () => Promise.resolve(false),
      },
      [
        {
          identifier,
          topic: target,
          memoryType: item.memoryType,
          content: item.content,
          body,
        },
      ],
      context.asking,
    );
    if (confirmation.status === "unreachable")
      return error(
        "own-pod-unreachable",
        "The own Pod did not answer or refused access after the question; the item waits for the owner tool.",
      );
    if (confirmation.status === "incomplete")
      return error(
        "write-incomplete",
        `${identifier} stopped half-way and may lie in two places.`,
      );
    const outcome = confirmation.outcomes.get(identifier);
    const after: Partial<PromoteOutput> =
      outcome === undefined
        ? {}
        : outcome.kind === "released"
          ? { state: "released", answer: "released" }
          : outcome.kind === "adopted"
            ? { state: "stored", answer: "adopted" }
            : outcome.kind === "unmarked"
              ? { state: "stored" }
              : outcome.kind === "released-meanwhile" ||
                  outcome.kind === "filed-meanwhile"
                ? {
                    state:
                      outcome.kind === "released-meanwhile"
                        ? "released"
                        : "stored",
                    topic: outcome.topic,
                    answer: outcome.kind,
                  }
                : outcome.kind === "declined-meanwhile"
                  ? { state: "declined", answer: outcome.kind }
                  : outcome.kind === "changed-meanwhile" ||
                      outcome.kind === "gone"
                    ? { answer: outcome.kind }
                    : {};
    if (
      outcome?.kind === "folder-missing" &&
      !warnings.includes("topic-folder-missing")
    )
      warnings.push("topic-folder-missing");
    // Gone (deleted, withdrawn, edited) it replaces nothing; moved
    // elsewhere in the owner tool while the question was open, whether it
    // still replaces the other one is not known here.
    const elsewhere =
      outcome?.kind === "gone" ||
      outcome?.kind === "changed-meanwhile" ||
      ((outcome?.kind === "filed-meanwhile" ||
        outcome?.kind === "released-meanwhile") &&
        outcome.topic !== target);
    return {
      status: "ok",
      output: {
        ...output,
        ...after,
        ...(elsewhere ? { outcome: "moved", existing: null } : {}),
        asked: confirmation.asked,
      },
    };
  };
  const body = JSON.stringify(moved);
  if (etag === null)
    return error(
      "write-incomplete",
      "The server sent the item without a version, so it cannot be moved safely; nothing was moved.",
    );

  // Read again right before the write, also before a rewrite in place:
  // the Solid server makes a missing resource anew whatever the version
  // asked for (core, solid.ts), so a deleted item would come back.
  const now = await read(fetchFn, source);
  if (now.status !== "ok" && unreachable(now.status))
    return ownPodUnreachable();
  if (now.status !== "ok" || now.etag !== etag)
    return error(
      "write-incomplete",
      "The item changed meanwhile; nothing was moved.",
    );

  // Within `private` the item is rewritten in place, on the version read.
  if (destination === source) {
    const rewritten = await write(fetchFn, destination, body, {
      contentType: "application/ld+json",
      ifMatch: etag,
    });
    if (rewritten.status === "written") return done();
    if (unreachable(rewritten.status)) return ownPodUnreachable();
    return error(
      "write-incomplete",
      "The item changed meanwhile; nothing was moved.",
    );
  }

  // A move writes first, reads the copy back, and deletes after
  // (ADR-0016): two copies at worst, never none.
  const written = await write(fetchFn, destination, body, {
    contentType: "application/ld+json",
    ifNoneMatch: "*",
  });
  if (written.status !== "written") {
    if (unreachable(written.status)) return ownPodUnreachable();
    return error(
      "write-incomplete",
      "A copy of the item already lies at the target; nothing was moved.",
    );
  }
  const back = await read(fetchFn, destination);
  if (back.status !== "ok" || back.body !== body)
    return error(
      "write-incomplete",
      `The item was written to ${container} but could not be read back there, so its copy in ${found.container} stays: ${identifier}.`,
    );
  // The old copy goes only on the version read. Gone or changed since
  // (someone else moved or decided it meanwhile), both copies stay for
  // the owner tool, and the call says so.
  const removed = await remove(fetchFn, source, { ifMatch: etag });
  if (removed.status === "deleted") return done();
  return error(
    "write-incomplete",
    `The item was written to ${container} but its old copy in ${found.container} could not be deleted: ${identifier}.`,
  );
}
