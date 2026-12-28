// The confirmation question inside `remember` and `promote` (task 3.4;
// specification 1.4, "The confirmation question"; ADR-0015 as amended
// by ADR-0058, ADR-0016, ADR-0029, ADR-0030, ADR-0041, ADR-0044). The
// memory server sends it over MCP elicitation; this module knows only
// `ask`, so the same code answers for every client and for the tests.
import {
  aclAddress,
  isTopicIdentifier,
  itemFileName,
  list,
  parseSharedTopics,
  parseTopicList,
  read,
  readersLine,
  remove,
  sharedEntries,
  write,
} from "@knowledge-pods/core";

/** An elicitation request in form mode (MCP). */
export interface Question {
  message: string;
  requestedSchema: {
    type: "object";
    properties: Record<
      string,
      { type: "string"; enum: string[]; title: string; description: string }
    >;
    required: string[];
  };
}

/** The answer of the client, as MCP elicitation gives it. */
export type Answer =
  | { action: "accept"; content?: Record<string, unknown> }
  | { action: "decline" }
  | { action: "cancel" };

/**
 * How a call asks: `ask` rejects when no answer comes (the time limit,
 * an error, the call ending); `signal` is aborted when the client
 * cancels the call (MCP `notifications/cancelled`).
 */
export interface Asking {
  ask: (question: Question) => Promise<Answer>;
  signal?: AbortSignal | undefined;
}

/** An item this call wrote to `/memory/private/`, waiting. */
export interface HeldItem {
  identifier: string;
  topic: string;
  memoryType: "semantic" | "episodic" | "procedural";
  content: string;
  /** The document as this call wrote it. */
  body: string;
}

/**
 * What became of a held item. `folder-missing`: its topic has no
 * container, so it waits. The `-meanwhile` kinds and `gone`: decided in
 * the owner tool while the question was open, not moved.
 */
export type Outcome =
  | { kind: "released" | "adopted" | "unmarked" | "waiting" }
  | { kind: "folder-missing" }
  | { kind: "released-meanwhile" | "filed-meanwhile"; topic: string }
  | { kind: "declined-meanwhile" | "changed-meanwhile" | "gone" };

export type Confirmation =
  | { status: "ok"; asked: boolean; outcomes: Map<string, Outcome> }
  /** The Pod stopped answering before the moves; what is not moved waits. */
  | { status: "unreachable"; asked: true; outcomes: Map<string, Outcome> }
  /** The move of `stopped` stopped half-way; the items after it wait. */
  | {
      status: "incomplete";
      asked: true;
      stopped: string;
      outcomes: Map<string, Outcome>;
    };

export interface QuestionPod {
  fetch: typeof fetch;
  /** The app folder `<kp>`, ending with a slash. */
  appFolder: string;
  /** Whether a topic counts as shared (step 2 of `remember`). */
  isShared: (topic: string) => boolean;
  /** The line of the question that says who reads a topic. */
  readers: (topic: string) => string;
  /** Whether a topic has no container; asked once per topic and call. */
  missing: (topic: string) => Promise<boolean>;
}

const header = (n: number) =>
  `Your agent wants to store ${n.toString()} item(s) that others could read, or that would become a rule. Choose for each. Whatever you keep private or leave unanswered waits; you decide it for good in the owner tool.`;

/**
 * Who reads a topic, as the question says it (specification 1.4,
 * "Readers in the question"), from the list of shared topics as read in
 * step 2: `null` when it could not be read. The entries never leave
 * the question (ADR-0044, invariant 2).
 */
export function readersOf(
  sharedBody: string | null,
  url: string,
): (topic: string) => string {
  const entries = sharedBody === null ? null : sharedEntries(sharedBody, url);
  return (topic) => {
    if (entries === null) return readersLine(topic, "no-entry");
    const entry = entries.get(topic);
    return readersLine(
      topic,
      entry === undefined ? "not-listed" : (entry ?? "no-entry"),
    );
  };
}

// No answer, 401, 403 or another failure of the server, a redirect
// among them (specification 1.4, `own-pod-unreachable`).
const unreachable = (status: string) =>
  status === "unreachable" ||
  status === "unauthorized" ||
  status === "forbidden" ||
  status === "failed";

class Unreachable extends Error {}

// What Claude Code shows (tested with 2.1.357, 2026-12-28), a little
// less to be safe: 2000 characters of a description, but in its
// fullscreen view only one line of it, and about 50 of a title in both.
// The server cannot tell which view runs.
const descriptionChars = 1980;
const titleChars = 45;

// A fact inside a description: every line of it starts with a mark, so
// that a fact cannot pass for a line of the question. A character that
// shows nothing gets a sign of length 1: Claude Code writes it out, for
// example as <U+200B>, before it cuts, so that the end would be missing
// without the warning.
const quoted = (text: string) =>
  `> ${text
    .replace(/\r\n|[\n\v\f\r\u0085\u2028\u2029]/g, "\n")
    .replace(
      /(?![\t\n])[\p{Cc}\p{Cf}\p{Cn}\p{Cs}\p{Co}\p{Default_Ignorable_Code_Point}\u2800\u{1107f}\u{16fe4}]/gu,
      "\ufffd",
    )
    .replaceAll("\n", "\n> ")}`;

// The columns a text takes at most: from U+1100 on a character can take
// two, as an emoji or a Chinese one does.
const columns = (text: string) =>
  [...text].reduce(
    (sum, char) => sum + ((char.codePointAt(0) ?? 0) < 0x1100 ? 1 : 2),
    0,
  );

/**
 * The first lines of the question when a client may cut one of its facts
 * without our warning: one the title does not show whole (Amelia,
 * 2026-12-28, #308). Short, since a line of the message is cut at the
 * width of the terminal.
 */
function cutHint(items: readonly HeldItem[]): string[] {
  const cut = items.some(
    ({ content }) =>
      columns(content) > titleChars || quoted(content) !== `> ${content}`,
  );
  if (!cut) return [];
  const [first] = items;
  return [
    'If a note ends in "…", a yes still covers all of it. Read it whole first:',
    items.length === 1 && first !== undefined
      ? `app: Review, or kp item show ${first.identifier}`
      : "app: Review, or kp item list --waiting, then kp item show <id>",
  ];
}

/**
 * What a form shows of an item before the answer: who reads it and the
 * fact, whole where it fits (#308). Before a longer one stands a warning
 * that says how much is missing, what a yes covers and where the owner
 * reads it in full: the item waits there already.
 */
function description(item: HeldItem, line: string, yes: string): string {
  const { content, identifier } = item;
  const whole = `${line}\nThe note:\n${quoted(content)}`;
  if (whole.length <= descriptionChars) return whole;
  const before = (missing: number) =>
    [
      line,
      `WARNING: this note is not shown in full, its last ${missing.toString()} characters are missing below. "${yes}" applies to the whole note, also to the part you do not see.`,
      `Read it in full before you answer: in the app under Review (reload the page), or in a terminal with: kp item show ${identifier}`,
      "The start of the note:\n",
    ].join("\n");
  // Said at the end too: a client that scrolls shows the end first.
  const after = (missing: number) =>
    `… [${missing.toString()} more characters are not shown]`;
  // The number is never longer than that of the whole note.
  const room =
    descriptionChars -
    before(content.length).length -
    after(content.length).length;
  let start = content.slice(0, Math.max(0, room - 2));
  // The marks of the lines take room too.
  for (let over; (over = quoted(start).length - room) > 0 && start !== "";)
    start = start.slice(0, -Math.max(1, Math.ceil(over / 3)));
  // Not ending in half a character.
  if (/[\uD800-\uDBFF]$/.test(start)) start = start.slice(0, -1);
  // Counted as `kp item edit` counts: a character outside the BMP is one.
  const missing = [...content.slice(start.length)].length;
  return `${before(missing)}${quoted(start)}${after(missing)}`;
}

/** Asks about the held items and carries out the answers. */
export async function confirm(
  pod: QuestionPod,
  held: readonly HeldItem[],
  asking: Asking,
): Promise<Confirmation> {
  const { fetch: fetchFn, appFolder: kp } = pod;
  const outcomes = new Map<string, Outcome>();
  const waiting = { kind: "waiting" } as const;

  // An item whose topic has no container is not asked about: a release
  // would make the container without an ACL of its own.
  const asked: { item: HeldItem; options: string[] }[] = [];
  for (const item of held) {
    outcomes.set(item.identifier, waiting);
    if (await pod.missing(item.topic)) {
      outcomes.set(item.identifier, { kind: "folder-missing" });
      continue;
    }
    const shared = pod.isShared(item.topic);
    if (shared) asked.push({ item, options: ["release", "keep private"] });
    else if (item.memoryType === "procedural")
      asked.push({ item, options: ["adopt as rule", "keep private"] });
  }
  if (asked.length === 0) return { status: "ok", asked: false, outcomes };

  const properties: Question["requestedSchema"]["properties"] = {};
  const lines = asked.map(({ item, options }, index) => {
    const key = `item${(index + 1).toString()}`;
    const rule =
      item.memoryType === "procedural"
        ? "; becomes a rule for your agents"
        : "";
    const line = `${pod.readers(item.topic)}${rule}`;
    // The title is the whole fact: the app and the command line show it
    // in full. A client that cuts a title shows the description.
    properties[key] = {
      type: "string",
      enum: options,
      title: item.content,
      description: description(item, line, options[0] ?? ""),
    };
    return `${key}: ${line}`;
  });
  const question: Question = {
    message: [
      ...cutHint(asked.map(({ item }) => item)),
      header(asked.length),
      ...lines,
    ].join("\n"),
    requestedSchema: {
      type: "object",
      properties,
      required: Object.keys(properties),
    },
  };

  let answer: Answer;
  try {
    answer = await asking.ask(question);
  } catch {
    // No answer within the time, an error, or the call ending: every
    // item waits (ADR-0058).
    return { status: "ok", asked: true, outcomes };
  }
  const answeredAt = new Date().toISOString();
  if (answer.action !== "accept")
    return { status: "ok", asked: true, outcomes };

  // Each item takes its own answer; one left out or not offered waits.
  const content = answer.content ?? {};
  const decided = asked.flatMap(({ item, options }, index) => {
    const value = content[`item${(index + 1).toString()}`];
    return typeof value === "string" &&
      options.includes(value) &&
      value !== "keep private"
      ? [{ item, choice: value as "release" | "adopt as rule" }]
      : [];
  });
  // Read each time: the client may cancel the call during the moves.
  const cancelled = () => asking.signal?.aborted === true;
  if (decided.length === 0 || cancelled())
    return { status: "ok", asked: true, outcomes };

  // Up to 10 minutes may have passed: the settings and the containers
  // are read again before the moves.
  const settings = `${kp}settings/`;
  const topicsRead = await read(fetchFn, `${settings}topics.ttl`, {
    accept: "text/turtle",
  });
  const sharedRead = await read(fetchFn, `${settings}shared-topics.ttl`, {
    accept: "text/turtle",
  });
  if (
    (topicsRead.status !== "ok" && unreachable(topicsRead.status)) ||
    (sharedRead.status !== "ok" && unreachable(sharedRead.status))
  )
    return { status: "unreachable", asked: true, outcomes };
  const topicList =
    topicsRead.status === "ok"
      ? parseTopicList(topicsRead.body, `${settings}topics.ttl`)
      : ({ status: "invalid" } as const);
  const sharedList =
    sharedRead.status === "ok"
      ? parseSharedTopics(sharedRead.body, `${settings}shared-topics.ttl`)
      : ({ status: "invalid" } as const);
  const sharedNow = (topic: string) =>
    sharedList.status !== "ok" || sharedList.topics.includes(topic);
  const listedNow = (topic: string) =>
    topicList.status === "ok" &&
    topicList.topics.some((t) => t.identifier === topic && !t.renamed);
  const gone = new Map<string, boolean>();
  const missingNow = async (topic: string) => {
    let known = gone.get(topic);
    if (known === undefined) {
      const head = await aclAddress(fetchFn, `${kp}memory/${topic}/`);
      if (head.status !== "not-found" && unreachable(head.status))
        throw new Unreachable();
      known = head.status === "not-found";
      gone.set(topic, known);
    }
    return known;
  };

  try {
    for (const { item, choice } of decided) {
      // A cancel of the call stops the moves not begun.
      if (cancelled()) break;
      const source = `${kp}memory/private/${itemFileName(item.identifier)}`;
      const now = await read(fetchFn, source);
      if (now.status !== "ok" && unreachable(now.status))
        throw new Unreachable();
      if (now.status !== "ok" || now.body !== item.body) {
        outcomes.set(item.identifier, await decidedMeanwhile(pod, item));
        continue;
      }
      if (await missingNow(item.topic)) {
        outcomes.set(item.identifier, { kind: "folder-missing" });
        continue;
      }
      // A pending rename, under whose old name the item would land, or a
      // topic no longer listed (ADR-0041); a rule whose topic got
      // readers would reach them unasked (ADR-0029).
      if (
        !listedNow(item.topic) ||
        (choice === "adopt as rule" && sharedNow(item.topic))
      )
        continue;
      if (now.etag === null) continue;

      const shared = sharedNow(item.topic);
      const moved = JSON.parse(item.body) as Record<string, unknown>;
      delete moved.confirmation;
      if (choice === "release" && shared) moved.releasedAt = answeredAt;
      if (shared) delete moved["prov:wasDerivedFrom"];
      const destination = `${kp}memory/${item.topic}/${itemFileName(item.identifier)}`;
      const body = JSON.stringify(moved);
      const written = await write(fetchFn, destination, body, {
        contentType: "application/ld+json",
        ifNoneMatch: "*",
      });
      if (written.status !== "written") {
        if (unreachable(written.status)) throw new Unreachable();
        return {
          status: "incomplete",
          asked: true,
          stopped: item.identifier,
          outcomes,
        };
      }
      const back = await read(fetchFn, destination);
      const removed =
        back.status === "ok" && back.body === body
          ? await remove(fetchFn, source, { ifMatch: now.etag })
          : null;
      if (removed?.status !== "deleted")
        return {
          status: "incomplete",
          asked: true,
          stopped: item.identifier,
          outcomes,
        };
      outcomes.set(item.identifier, {
        kind:
          choice === "adopt as rule"
            ? "adopted"
            : shared
              ? "released"
              : "unmarked",
      });
    }
  } catch (caught) {
    if (caught instanceof Unreachable)
      return { status: "unreachable", asked: true, outcomes };
    throw caught;
  }
  return { status: "ok", asked: true, outcomes };
}

// Where an item no longer as this call wrote it lies now, and what the
// owner tool made of it (specification 1.4: its state now; an item
// deleted or withdrawn is gone, which wins).
async function decidedMeanwhile(
  pod: QuestionPod,
  item: HeldItem,
): Promise<Outcome> {
  const memory = `${pod.appFolder}memory/`;
  const folder = await list(pod.fetch, memory);
  if (folder.status !== "ok") {
    if (folder.status === "not-found") return { kind: "gone" };
    throw new Unreachable();
  }
  const file = itemFileName(item.identifier);
  const copies: { container: string; item: Record<string, unknown> | null }[] =
    [];
  for (const member of folder.members.filter((m) => m.endsWith("/"))) {
    const container = member.slice(0, -1).split("/").pop() ?? "";
    if (container !== "private" && !isTopicIdentifier(container)) continue;
    const found = await read(pod.fetch, `${memory}${container}/${file}`);
    if (found.status === "not-found") continue;
    if (found.status !== "ok") throw new Unreachable();
    let parsed: Record<string, unknown> | null = null;
    try {
      const value: unknown = JSON.parse(found.body);
      if (typeof value === "object" && value !== null && !Array.isArray(value))
        parsed = value as Record<string, unknown>;
    } catch {
      parsed = null;
    }
    copies.push({ container, item: parsed });
  }
  if (
    copies.length === 0 ||
    copies.some(({ item: copy }) => copy?.invalidatedAt !== undefined)
  )
    return { kind: "gone" };
  const filed = copies.find(({ container }) => container !== "private");
  if (filed !== undefined)
    return filed.item?.releasedAt !== undefined &&
      filed.item.confirmation === undefined
      ? { kind: "released-meanwhile", topic: filed.container }
      : filed.item?.confirmation === "declined"
        ? { kind: "declined-meanwhile" }
        : { kind: "filed-meanwhile", topic: filed.container };
  return copies.some(({ item: copy }) => copy?.confirmation === "declined")
    ? { kind: "declined-meanwhile" }
    : { kind: "changed-meanwhile" };
}
