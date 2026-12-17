// The owner's side of the source list (ADR-0055; specification 1.2,
// "The source list"; specification 1.5, `kp contact add`): checking the
// Pod a contact's entry names, and entering, changing or removing the
// entry, on a condition and read back. Only the owner tool writes it.
import {
  checkSourceEntry,
  maxSourceEntries,
  parseSourceList,
  read,
  sourceListTurtle,
  sourceListUrl,
  write,
  type OwnPod,
  type SourceEntry,
} from "@knowledge-pods/core";
import { podRootVerdict } from "./pod-check.js";

const turtleType = "text/turtle";
const tries = 3;

/** The own Pod of the app folder `kp`, for the checks of an entry. */
export function ownPodOf(owner: string, kp: string): OwnPod {
  return { webId: owner, pod: kp.slice(0, -"knowledge-pods/".length) };
}

export type ContactPodCheck =
  | { status: "checked" }
  /** The root answers 401 or 403: it cannot be checked without sign-in. */
  | { status: "not-checked" }
  | { status: "invalid"; reason: string };

/**
 * Checks without signing in that `pod` is a Pod root: the `Link` header
 * names the type pim:Storage (specification 1.5, "Sign-in and setup").
 * It catches mistakes on an honest server only.
 */
export async function checkContactPod(
  publicFetch: typeof fetch,
  pod: string,
): Promise<ContactPodCheck> {
  let response: Response;
  try {
    response = await publicFetch(pod, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return { status: "invalid", reason: "it does not answer" };
  }
  if (response.status === 401 || response.status === 403)
    return { status: "not-checked" };
  const verdict = podRootVerdict(
    response.status,
    response.headers.get("link"),
    null,
  );
  if (verdict.status === "ok") return { status: "checked" };
  return {
    status: "invalid",
    reason:
      verdict.status === "pod-not-root"
        ? "it is no Pod root"
        : `it answers ${response.status.toString()}`,
  };
}

/** The Pod entered for each contact's WebID; empty without a list. */
export async function sourcePods(
  fetchFn: typeof fetch,
  kp: string,
  own: OwnPod,
): Promise<
  | { status: "ok"; pods: Map<string, string>; entries: SourceEntry[] }
  | { status: "unusable" }
  | { status: "unreadable"; reason: string }
> {
  const url = sourceListUrl(kp);
  const found = await read(fetchFn, url, { accept: turtleType });
  if (found.status === "not-found")
    return { status: "ok", pods: new Map(), entries: [] };
  if (found.status !== "ok")
    return { status: "unreadable", reason: found.status };
  const parsed = parseSourceList(found.body, url, own);
  if (parsed.status !== "ok") return { status: "unusable" };
  return {
    status: "ok",
    pods: new Map(parsed.entries.map((e) => [e.owner, e.pod])),
    entries: parsed.entries,
  };
}

export type SourceEntryWrite =
  | { status: "written" }
  | { status: "unchanged" }
  /** The entry breaks a rule of specification 1.2; nothing is written. */
  | { status: "refused"; reason: string }
  | { status: "stopped"; reason: string };

/** Why a new entry is refused for a full source list. */
export const sourceListFull = `the source list holds ${maxSourceEntries.toString()} entries already`;

/**
 * Enters, changes (`pod` given) or removes (`pod` null) the entry of
 * the contact `owner`, with the `handle` the owner gave them if one is
 * given, with `If-Match`, or `If-None-Match: *` for a new list, and
 * reads it back. A list that is unusable is not written over.
 */
export async function setSourceEntry(
  fetchFn: typeof fetch,
  options: {
    kp: string;
    own: OwnPod;
    owner: string;
    pod: string | null;
    handle?: string;
  },
): Promise<SourceEntryWrite> {
  const { kp, own, owner, pod, handle } = options;
  const url = sourceListUrl(kp);
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const found = await read(fetchFn, url, { accept: turtleType });
    let entries: SourceEntry[] = [];
    let basedOn: string | null = null;
    if (found.status === "ok") {
      const parsed = parseSourceList(found.body, url, own);
      if (parsed.status !== "ok")
        return { status: "stopped", reason: "sources-invalid" };
      if (found.etag === null)
        return { status: "stopped", reason: "no-version" };
      entries = parsed.entries;
      basedOn = found.etag;
    } else if (found.status !== "not-found")
      return { status: "stopped", reason: found.status };
    const current = entries.find((e) => e.owner === owner);
    if (pod === null && current === undefined) return { status: "unchanged" };
    if (pod !== null && current?.pod === pod && current.handle === handle)
      return { status: "unchanged" };
    const rest = entries.filter((e) => e.owner !== owner);
    let next: SourceEntry[];
    if (pod === null) next = rest;
    else {
      const entry: SourceEntry = {
        owner,
        pod,
        ...(handle === undefined ? {} : { handle }),
      };
      // A new entry may not make the list unusable (specification 1.2);
      // a changed one keeps the count.
      if (current === undefined && entries.length >= maxSourceEntries)
        return { status: "refused", reason: sourceListFull };
      const refused = checkSourceEntry(entry, own, rest);
      if (refused !== null) return { status: "refused", reason: refused };
      // A changed entry keeps its place; a new one comes last.
      next =
        current === undefined
          ? [...entries, entry]
          : entries.map((e) => (e.owner === owner ? entry : e));
    }
    if (basedOn !== null) {
      // CSS 7.3.0 creates a missing resource whatever If-Match says, so a
      // list deleted since it was read is checked for first.
      const again = await read(fetchFn, url, { accept: turtleType });
      if (again.status === "not-found") continue;
      if (again.status !== "ok")
        return { status: "stopped", reason: again.status };
    }
    const written = await write(fetchFn, url, sourceListTurtle(next), {
      contentType: turtleType,
      ...(basedOn === null
        ? { ifNoneMatch: "*" as const }
        : { ifMatch: basedOn }),
    });
    if (written.status === "changed-elsewhere") continue;
    if (written.status !== "written")
      return { status: "stopped", reason: written.status };
    const back = await read(fetchFn, url, { accept: turtleType });
    const parsed =
      back.status === "ok" ? parseSourceList(back.body, url, own) : null;
    const same =
      parsed?.status === "ok" &&
      JSON.stringify(parsed.entries) === JSON.stringify(next);
    return same
      ? { status: "written" }
      : { status: "stopped", reason: "not-confirmed" };
  }
  return { status: "stopped", reason: "changed-elsewhere" };
}
