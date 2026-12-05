// The thin adapter of ADR-0051: the demo's chat has no model behind it.
// Sending a message calls the libraries directly, and what the page
// shows is read from their results and from the Pods, so that every
// step on screen is a real event of the core flow (ADR-0038). Each
// function takes the fetch of the role that acts: Richard's agent
// remembers, Richard shares, the reader's agent recalls.
import {
  list,
  parseItem,
  parseTopicList,
  read,
  type MemoryItem,
} from "@knowledge-pods/core";
import {
  maxQueryTerms,
  queryTerms,
  readPreferences,
  recall,
  remember,
  type OtherItem,
  type OtherStatus,
  type RememberedFact,
} from "@knowledge-pods/memory";
import {
  findItem,
  readAddressBook,
  readSharingRecord,
  shareAdd,
  type AddressBookEntry,
  type Decision,
  type ReviewItem,
  type ShareAddResult,
} from "@knowledge-pods/owner-tool";
import { classification } from "./classification.ts";

export const solidServer = "http://localhost:3000/";
export const podOf = (name: string) => `${solidServer}${name}/`;
export const appFolderOf = (name: string) => `${podOf(name)}knowledge-pods/`;
export const personOf = (name: string) => `${podOf(name)}profile/card#me`;
export const agentOf = (name: string) =>
  `${appFolderOf(name)}agents/default#id`;

/** The owner of the story and the topic the reader asks about. */
export const owner = "richard";
export const askedTopic = "product";

export type MemoryState = "stored" | "released" | "waiting" | "declined";

/** A memory as the Pod card shows it. */
export interface PodMemory {
  identifier: string;
  content: string;
  /** Null for a memory held back without a topic (ADR-0045). */
  topic: string | null;
  aboutOtherPerson: boolean;
  sensitivity: MemoryItem["sensitivity"];
  state: MemoryState;
  /** `prov:generatedAtTime`: the Pod shows memories oldest first. */
  created: string;
}

export interface PodTopic {
  identifier: string;
  label: string;
  memories: PodMemory[];
  /** The WebIDs of the people the topic is granted to. */
  readers: string[];
}

export interface PodView {
  topics: PodTopic[];
  /** Memories held back without a topic, in `private/`. */
  heldBack: PodMemory[];
}

const stateOf = (item: MemoryItem): MemoryState =>
  item.confirmation ?? (item.releasedAt === undefined ? "stored" : "released");

async function itemsIn(
  fetchFn: typeof fetch,
  container: string,
): Promise<MemoryItem[]> {
  const listed = await list(fetchFn, container);
  if (listed.status === "not-found") return [];
  if (listed.status !== "ok")
    throw new Error(`Listing ${container}: ${listed.status}`);
  const items: MemoryItem[] = [];
  for (const url of listed.members.filter((m) => !m.endsWith("/"))) {
    const got = await read(fetchFn, url, { accept: "application/ld+json" });
    // A memory the card cannot show is said, not hidden (Principle 3).
    if (got.status !== "ok") throw new Error(`Reading ${url}: ${got.status}`);
    const parsed = parseItem(got.body, url);
    if (!parsed.ok) throw new Error(`${url} is no valid memory`);
    // A replaced item stays in the Pod but is no longer current
    // (ADR-0016).
    if (parsed.item.invalidatedAt === undefined) items.push(parsed.item);
  }
  return items.sort((a, b) =>
    a["prov:generatedAtTime"].localeCompare(b["prov:generatedAtTime"]),
  );
}

const toMemory = (item: MemoryItem): PodMemory => ({
  identifier: item.identifier,
  content: item.content,
  topic: item.topic ?? null,
  aboutOtherPerson: item.aboutOtherPerson,
  sensitivity: item.sensitivity,
  state: stateOf(item),
  created: item["prov:generatedAtTime"],
});

/**
 * The owner's Pod as the Pod card shows it, read as the owner: one row
 * per topic of the topic list with its memories, those kept private
 * among them (the display groups by `topic`, not by container), and the
 * people the topic is granted to.
 */
export async function readPod(fetchFn: typeof fetch): Promise<PodView> {
  const kp = appFolderOf(owner);
  const listUrl = `${kp}settings/topics.ttl`;
  const listed = await read(fetchFn, listUrl, { accept: "text/turtle" });
  if (listed.status !== "ok")
    throw new Error(`Reading the topic list: ${listed.status}`);
  const parsed = parseTopicList(listed.body, listUrl);
  if (parsed.status !== "ok") throw new Error("The topic list is invalid");

  const record = await readSharingRecord(fetchFn, kp);
  // A record that cannot be read is not "nobody reads": the card would
  // then hide access that exists (Principle 3).
  if (record.status !== "ok" && record.status !== "none")
    throw new Error(`Reading the sharing record: ${record.status}`);
  const grants = record.status === "ok" ? record.grants : [];
  const privateItems = await itemsIn(fetchFn, `${kp}memory/private/`);

  const topics: PodTopic[] = [];
  for (const topic of parsed.topics) {
    const own = await itemsIn(fetchFn, `${kp}memory/${topic.identifier}/`);
    const kept = privateItems.filter((i) => i.topic === topic.identifier);
    topics.push({
      identifier: topic.identifier,
      label: topic.label,
      // Oldest first, wherever each lies, so that a memory kept private
      // keeps its place and its tone.
      memories: [...own, ...kept]
        .map(toMemory)
        .sort((a, b) => a.created.localeCompare(b.created)),
      readers: grants
        .filter((g) => g.topic === topic.identifier && g.state === "granted")
        .map((g) => g.person),
    });
  }
  return {
    topics,
    // Without a topic, or with one the list no longer names: in no row
    // of a topic, so held back.
    heldBack: privateItems
      .filter(
        (i) =>
          i.topic === undefined ||
          !parsed.topics.some((t) => t.identifier === i.topic),
      )
      .map(toMemory),
  };
}

export interface Remembered {
  fact: RememberedFact;
  /** Read from the stored item: `remember` does not return it. */
  aboutOtherPerson: boolean;
}

export type RememberAnswer =
  | { status: "ok"; remembered: Remembered[] }
  | { status: "error"; message: string };

/**
 * Step 1 and 2 of the story: the message is stored through `remember`,
 * as Richard's agent; whether a fact is about another person is read
 * from the stored item by its identifier right after.
 */
export async function rememberMessage(
  fetchFn: typeof fetch,
  message: string,
): Promise<RememberAnswer> {
  const kp = appFolderOf(owner);
  const result = await remember(
    {
      fetch: fetchFn,
      appFolder: kp,
      agent: agentOf(owner),
      classifier: classification.classifier,
      classifierMismatch: classification.classifierMismatch,
    },
    message,
  );
  if (result.status !== "ok")
    return { status: "error", message: result.message };
  const remembered: Remembered[] = [];
  for (const fact of result.facts) {
    const found = await findItem(fetchFn, kp, fact.identifier);
    remembered.push({
      fact,
      aboutOtherPerson: found.status === "ok" && found.item.aboutOtherPerson,
    });
  }
  return { status: "ok", remembered };
}

/** The agent's reply in the chat, filled from the result of `remember`. */
export function replyTo(
  remembered: Remembered[],
  labels: ReadonlyMap<string, string>,
): string {
  const [first] = remembered;
  if (first === undefined) return "Nothing to remember.";
  const { fact } = first;
  if (fact.topic === null)
    return "Held back: no topic could be chosen. You give it a topic in the owner tool.";
  const label = labels.get(fact.topic) ?? fact.topic;
  const reply =
    fact.state === "declined"
      ? `Kept private in ${label}.`
      : fact.state === "waiting"
        ? `Held back in ${label} until you confirm it.`
        : `Saved under ${label}.`;
  // The model may split one message into several facts (task 5.2); the
  // reply names the first and counts the rest.
  const more = remembered.length - 1;
  return more === 0
    ? reply
    : `${reply} ${more} more ${more === 1 ? "memory" : "memories"} stored.`;
}

/** The owner's contacts, as the share popover offers them. */
export async function readContacts(
  fetchFn: typeof fetch,
): Promise<AddressBookEntry[]> {
  const book = await readAddressBook(fetchFn, appFolderOf(owner));
  if (book.status === "none") return [];
  if (book.status !== "ok")
    throw new Error(`Reading the contacts: ${book.status}`);
  return book.contacts;
}

/**
 * Steps 4 to 6: shares the topic with a contact, as Richard. For the
 * topic's first reader, `decide` gets what the review before the first
 * reader returns and answers with the owner's decisions (ADR-0014).
 */
export async function shareTopic(
  fetchFn: typeof fetch,
  topic: string,
  contact: AddressBookEntry,
  decide: (items: ReviewItem[]) => Promise<Record<string, Decision>>,
): Promise<ShareAddResult> {
  if (contact.defaultAgent === null)
    throw new Error(`${contact.handle} has no default agent confirmed`);
  return shareAdd(fetchFn, {
    kp: appFolderOf(owner),
    owner: personOf(owner),
    topic,
    contact: { person: contact.person, agents: [contact.defaultAgent] },
    decide,
  });
}

/**
 * The reader's message as the query of `recall`: cut to its first
 * distinct terms and to the length the input allows, since a longer
 * query is `invalid-input` (specification 1.4).
 */
export function asQuery(message: string): string {
  let query = "";
  for (const term of queryTerms(message).slice(0, maxQueryTerms)) {
    const longer = query === "" ? term : `${query} ${term}`;
    if (longer.length > 1000) break;
    query = longer;
  }
  return query;
}

export type RecallAnswer =
  /** `refused`: why Richard's Pod gave nothing, said on the card. */
  | { status: "ok"; items: OtherItem[]; refused: string | null }
  | { status: "error"; message: string };

/**
 * Step 7: the reader's agent asks the topic in Richard's Pod, which is
 * passed by hand (ADR-0004), with the message as the query.
 */
export async function recallFor(
  fetchFn: typeof fetch,
  reader: string,
  message: string,
): Promise<RecallAnswer> {
  const query = asQuery(message);
  if (query === "")
    return {
      status: "error",
      message: "The question has no word to look for.",
    };
  const kp = appFolderOf(reader);
  const preferences = await readPreferences(fetchFn, kp);
  const result = await recall(
    { query, topics: [askedTopic] },
    {
      fetch: fetchFn,
      memory: `${kp}memory/`,
      settings: preferences.settings,
      agent: agentOf(reader),
      others: [{ owner: personOf(owner), pod: podOf(owner) }],
    },
  );
  if (result.status !== "ok")
    return { status: "error", message: result.message };
  const others = result.output.others.flatMap((o) => o.items);
  return {
    status: "ok",
    items: others,
    refused: refusal(result.output.unreachable[0]?.status),
  };
}

// A 401 or 403 is a refusal: the reader may not read there (yet).
function refusal(status: OtherStatus | undefined): string | null {
  if (status === undefined) return null;
  if (status === 401 || status === 403)
    return `Richard's Pod refused the request (${status}).`;
  if (status === "no answer") return "Richard's Pod did not answer.";
  return `Richard's Pod could not be read (${status}).`;
}
