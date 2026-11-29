// `promote` (task 3.5; specification 1.4, "promote"; ADR-0013,
// ADR-0014, ADR-0016, ADR-0029, ADR-0030, ADR-0045): files an item of
// the caller's own Pod under another topic, under the checks of
// `remember`. It classifies nothing: the rules read the values the item
// already holds. The question of ADR-0015 is task 3.4, so nothing is
// asked: where `promote` would ask, the item waits in `private`, as
// `remember` holds back.
import {
  aclAddress,
  isTopicIdentifier,
  itemFileName,
  list,
  parseItem,
  parsePrivacy,
  parseSharedTopics,
  parseTopicList,
  read,
  remove,
  write,
  checkItem,
} from "@knowledge-pods/core";
import { z } from "zod";
import { findSecret } from "./secrets.js";

export interface PromoteContext {
  /** A fetch signed in as the agent (ADR-0027). */
  fetch: typeof fetch;
  /** The app folder `<kp>` of the owner's Pod, ending with a slash. */
  appFolder: string;
  /**
   * The classification of the start values differs from the preferences
   * document: every topic counts as in `always_ask` (specification 1.4,
   * "User settings"; ADR-0039), as for `remember`.
   */
  classifierMismatch: boolean;
}

export interface PromoteOutput {
  identifier: string;
  topic: string;
  state: "stored" | "released" | "waiting" | "declined";
  asked: boolean;
  warnings: string[];
}

export type PromoteResult =
  | { status: "ok"; output: PromoteOutput }
  | { status: "error"; code: string; message: string };

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** The input of `promote` (specification 1.4). */
export const promoteInputSchema = z.strictObject({
  item: z.string().regex(new RegExp(`^urn:uuid:${uuid}$`)),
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

class Unreachable extends Error {}

// Where the item lies: the containers that hold its file, read in the
// order private, then the topic containers by name. Of two copies (a
// rename or a move that stopped half way, ADR-0016) the one in
// `private` counts, as in `recall`.
async function find(
  fetchFn: typeof fetch,
  memory: string,
  identifier: string,
): Promise<{ container: string; body: string; etag: string | null } | null> {
  const folder = await list(fetchFn, memory);
  if (folder.status === "not-found") return null;
  if (folder.status !== "ok") throw new Unreachable();
  const containers = folder.members
    .filter((member) => member.endsWith("/"))
    .map((member) => member.slice(memory.length, -1))
    .filter((name) => name === "private" || isTopicIdentifier(name))
    .sort((a, b) =>
      a === "private" ? -1 : b === "private" ? 1 : a.localeCompare(b),
    );
  const file = itemFileName(identifier);
  for (const container of containers) {
    const found = await read(fetchFn, `${memory}${container}/${file}`);
    if (found.status === "ok")
      return { container, body: found.body, etag: found.etag };
    if (found.status !== "not-found") throw new Unreachable();
  }
  return null;
}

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
  let found: Awaited<ReturnType<typeof find>>;
  try {
    found = await find(fetchFn, memory, identifier);
  } catch (caught) {
    if (caught instanceof Unreachable) return ownPodUnreachable();
    throw caught;
  }
  if (found === null)
    return error(
      "item-not-found",
      "No item with that identifier lies in the own Pod.",
    );
  const source = `${memory}${found.container}/${itemFileName(identifier)}`;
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
  if (item.topic === undefined)
    return error(
      "item-without-topic",
      "The item has no topic; the owner gives it one with kp item assign-topic.",
    );
  // The checks of `remember`: the content is checked for secrets again,
  // since an item entered by hand never was (ADR-0032).
  const secret = findSecret(item.content);
  if (secret !== null)
    return error(
      "secret-found",
      `The item holds ${/^[AEIOU]/i.test(secret) ? "an" : "a"} ${secret}. Nothing was moved.`,
    );

  // The settings, as `remember` reads them.
  const topicsRead = await read(fetchFn, `${settings}topics.ttl`, {
    accept: "text/turtle",
  });
  if (topicsRead.status !== "ok" && unreachable(topicsRead.status))
    return ownPodUnreachable();
  const topicList =
    topicsRead.status === "ok"
      ? parseTopicList(topicsRead.body, `${settings}topics.ttl`)
      : ({ status: "invalid" } as const);
  // Without a list no target can be checked; the old name of a pending
  // rename is no target either (ADR-0041).
  const listed = topicList.status === "ok" ? topicList.topics : [];
  if (!listed.some((topic) => topic.identifier === target && !topic.renamed))
    return error(
      "topic-unknown",
      topicList.status === "ok"
        ? "The target is not a topic of the owner's list."
        : "The topic list could not be read, so no target can be checked.",
    );

  // Already there: nothing to move, and the state stays as it is.
  if (found.container === target)
    return {
      status: "ok",
      output: {
        identifier,
        topic: target,
        state: item.releasedAt !== undefined ? "released" : "stored",
        asked: false,
        warnings,
      },
    };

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
      ? parsePrivacy(
          privacyRead.body,
          listed.map((topic) => topic.identifier),
        )
      : ({ status: "invalid" } as const);
  if (privacy.status !== "ok") warnings.push("privacy-unusable");
  if (context.classifierMismatch) warnings.push("classifier-mismatch");

  // The rules of ADR-0014 on the values the item holds.
  const meetsRule =
    context.classifierMismatch ||
    privacy.status !== "ok" ||
    privacy.alwaysAsk.includes(target) ||
    item.sensitivity !== "low" ||
    item.confidence < privacy.confidenceThreshold ||
    item.aboutOtherPerson;
  // A topic on the list without its container: the server would make
  // it without an ACL of its own (as in `remember`).
  const folder = await aclAddress(fetchFn, `${memory}${target}/`);
  const folderMissing = folder.status === "not-found";
  if (folderMissing) warnings.push("topic-folder-missing");
  const held =
    item.memoryType === "procedural" ||
    (shared && (found.container === "private" || meetsRule)) ||
    folderMissing;

  // The moved item: the target as its topic, without the release and
  // the confirmation of before (a release covers one topic, ADR-0014),
  // waiting if held, and without its provenance link where others read
  // it (ADR-0030). Every other key stays (ADR-0047).
  const moved: Record<string, unknown> = { ...item, topic: target };
  delete moved.releasedAt;
  delete moved.confirmation;
  if (held) moved.confirmation = "waiting";
  if (shared) delete moved["prov:wasDerivedFrom"];
  const container = held ? "private" : target;
  const destination = `${memory}${container}/${itemFileName(identifier)}`;
  const check = checkItem(moved, { address: destination });
  if (!check.ok)
    throw new Error(`promote built an invalid item: ${check.error}`);

  const state: PromoteOutput["state"] = held ? "waiting" : "stored";
  const done = (): PromoteResult => ({
    status: "ok",
    output: { identifier, topic: target, state, asked: false, warnings },
  });
  const body = JSON.stringify(moved);

  // Within `private` the item is rewritten in place, on the version read.
  if (destination === source) {
    const rewritten = await write(fetchFn, destination, body, {
      contentType: "application/ld+json",
      ...(found.etag === null ? {} : { ifMatch: found.etag }),
    });
    if (rewritten.status === "written") return done();
    if (unreachable(rewritten.status)) return ownPodUnreachable();
    return error(
      "write-incomplete",
      "The item changed meanwhile; nothing was moved.",
    );
  }

  // A move writes first and deletes after (ADR-0016): two copies at
  // worst, never none.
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
  const removed = await remove(fetchFn, source, {
    ...(found.etag === null ? {} : { ifMatch: found.etag }),
  });
  if (removed.status === "deleted" || removed.status === "not-found")
    return done();
  return error(
    "write-incomplete",
    `The item was written to ${container} but its old copy in ${found.container} could not be deleted: ${identifier}.`,
  );
}
