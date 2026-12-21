// The source list (ADR-0055; specification 1.2, "The source list"): the
// Pods of others that the owner's agents read from, in
// <kp>settings/sources.ttl. In core, so that the owner tool, which
// writes it, the memory server, which reads it on every `recall`, and
// `recall` itself check an entry by one rule (#204). An entry it cannot
// trust makes the whole list unusable: a Pod of someone else that is
// really the owner's own would bring the owner's items back as theirs.
import { Parser, type Quad } from "n3";
import { appFolder, notInIri } from "./iri.js";
import { isTopicIdentifier } from "./item.js";
import { read, type Refusal } from "./solid.js";

const kpNs = "https://knowledge-pods.example/vocab#";
const xsdString = "http://www.w3.org/2001/XMLSchema#string";
const turtleType = "text/turtle";

/**
 * One Pod of someone else: its owner's WebID, its root and, if the owner
 * tool entered it, the handle the owner gave that person, by which the
 * agents name them in what `recall` returns (ADR-0073).
 */
export interface SourceEntry {
  owner: string;
  pod: string;
  handle?: string;
}

/**
 * The most entries a source list holds; one more makes it unusable, so
 * that what one `recall` reads stays bounded (specification 1.2; Lukas,
 * 2026-12-06, #97).
 */
export const maxSourceEntries = 20;

/** The owner's WebID and Pod, as the start values write them. */
export interface OwnPod {
  webId: string;
  pod: string;
}

/** The address of the source list in the app folder `kp`. */
export function sourceListUrl(kp: string): string {
  return `${appFolder(kp)}settings/sources.ttl`;
}

// A server on this machine, in its three spellings, which count as one
// host when addresses are compared (specification 1.2).
const thisMachine = ["localhost", "127.0.0.1", "[::1]"];
const ipv4 = /^\d+\.\d+\.\d+\.\d+$/;

// Why an address is refused as a Pod root or as an entry's WebID, or
// null. The message never repeats the value.
function refusedAddress(value: string, kind: "pod" | "owner"): string | null {
  if (notInIri.test(value)) return "a character no IRI may hold";
  if (!URL.canParse(value)) return "no address";
  const url = new URL(value);
  // The normal form: scheme and host in lower case, no default port,
  // nothing the parser would rewrite (dot segments, backslashes).
  if (url.href !== value) return "not in the normal form";
  const local = thisMachine.includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local))
    return "not https (http only on this machine)";
  if (url.username !== "" || url.password !== "")
    return "a user name or a password";
  if (value.includes("?")) return "a query";
  if (kind === "pod" && value.includes("#")) return "a fragment";
  if (url.hostname.endsWith(".")) return "a host ending with a dot";
  if (!local && (url.hostname.startsWith("[") || ipv4.test(url.hostname)))
    return "an IP address of another machine";
  const path = url.pathname;
  if (path.includes("%")) return "a percent escape";
  if (path.includes("//")) return "an empty segment";
  if (/[;:+@]/.test(path)) return "a character the Solid server encodes";
  if (path.split("/").some((s) => s === "." || s === ".."))
    return "a dot segment";
  if (kind === "pod" && !path.endsWith("/")) return "no final slash";
  return null;
}

/**
 * Why a value is refused as the root of a Pod (specification 1.2, "The
 * source list"), or null; the reason never repeats the value. The root
 * of a Project Pod follows the same rule (`project-address-invalid`).
 */
export function podRootProblem(value: string): string | null {
  return refusedAddress(value, "pod");
}

// An address as it is compared: the three spellings of this machine as
// one, a Pod root with its final slash.
interface Compared {
  origin: string;
  path: string;
  hash: string;
}

function compared(value: string, root: boolean): Compared {
  const url = new URL(value);
  const host = thisMachine.includes(url.hostname) ? "localhost" : url.hostname;
  const path =
    root && !url.pathname.endsWith("/") ? `${url.pathname}/` : url.pathname;
  return {
    origin: `${url.protocol}//${host}:${url.port}`,
    path,
    hash: url.hash,
  };
}

// Whether `inner` lies inside the Pod `root` (or is it).
const inside = (inner: Compared, root: Compared) =>
  inner.origin === root.origin && inner.path.startsWith(root.path);

/**
 * Why an entry is refused, or null: the address rules, an entry that
 * names the owner, a Pod inside or around the owner's own Pod, a second
 * entry for one WebID, a Pod inside or around another entry's.
 */
export function checkSourceEntry(
  entry: SourceEntry,
  own: OwnPod,
  others: readonly SourceEntry[] = [],
): string | null {
  const pod = refusedAddress(entry.pod, "pod");
  if (pod !== null) return `Pod root: ${pod}`;
  // A handle has the characters of a topic (specification 1.2), so it
  // cannot read as a sentence or a quote where `recall` prints it.
  if (entry.handle !== undefined && !isTopicIdentifier(entry.handle))
    return "the handle is no handle";
  const owner = refusedAddress(entry.owner, "owner");
  if (owner !== null) return `WebID: ${owner}`;
  if (!URL.canParse(own.webId) || !URL.canParse(own.pod))
    return "the own WebID or Pod is no address";
  const ownPod = compared(own.pod, true);
  const ownWebId = compared(own.webId, false);
  const root = compared(entry.pod, true);
  const person = compared(entry.owner, false);
  if (
    (person.origin === ownWebId.origin &&
      person.path === ownWebId.path &&
      person.hash === ownWebId.hash) ||
    inside(person, ownPod)
  )
    return "the entry names the owner";
  if (inside(root, ownPod) || inside(ownPod, root))
    return "the Pod lies inside or around the owner's own Pod";
  for (const other of others) {
    const otherPerson = compared(other.owner, false);
    const otherRoot = compared(other.pod, true);
    if (
      otherPerson.origin === person.origin &&
      otherPerson.path === person.path &&
      otherPerson.hash === person.hash
    )
      return "a second entry for the same WebID";
    // `recall` names the person by the handle (ADR-0073).
    if (entry.handle !== undefined && entry.handle === other.handle)
      return "a second entry with the same handle";
    if (inside(root, otherRoot) || inside(otherRoot, root))
      return "the Pod lies inside or around another entry's Pod";
  }
  return null;
}

export type SourceListParse =
  | { status: "ok"; entries: SourceEntry[] }
  /** `reason` says what is wrong, never with a value from the list. */
  | { status: "unusable"; reason: string };

/**
 * Reads a source list: only `<> kp:source [ kp:sourceOwner <…> ;
 * kp:sourcePod <…> ; kp:sourceHandle "…" ]` statements, the handle optional,
 * each entry checked against the owner
 * and the entries before it. One entry it cannot trust, one
 * statement of another kind, or more than `maxSourceEntries` entries
 * make the whole list unusable.
 */
export function parseSourceList(
  turtle: string,
  url: string,
  own: OwnPod,
): SourceListParse {
  let quads: Quad[];
  try {
    quads = new Parser({ baseIRI: url }).parse(turtle);
  } catch {
    return { status: "unusable", reason: "no Turtle" };
  }
  const nodes: string[] = [];
  const fields = new Map<
    string,
    { owner: string[]; pod: string[]; handle: string[] }
  >();
  for (const q of quads) {
    if (q.graph.termType !== "DefaultGraph")
      return { status: "unusable", reason: "a statement of another kind" };
    if (q.predicate.value === `${kpNs}source`) {
      if (q.subject.value !== url || q.object.termType !== "BlankNode")
        return { status: "unusable", reason: "a statement of another kind" };
      if (!fields.has(q.object.value)) {
        nodes.push(q.object.value);
        fields.set(q.object.value, { owner: [], pod: [], handle: [] });
      }
    }
  }
  if (nodes.length > maxSourceEntries)
    return {
      status: "unusable",
      reason: `more than ${maxSourceEntries.toString()} entries`,
    };
  for (const q of quads) {
    if (q.predicate.value === `${kpNs}source`) continue;
    const field =
      q.predicate.value === `${kpNs}sourceOwner`
        ? "owner"
        : q.predicate.value === `${kpNs}sourcePod`
          ? "pod"
          : q.predicate.value === `${kpNs}sourceHandle`
            ? "handle"
            : null;
    const entry =
      q.subject.termType === "BlankNode" ? fields.get(q.subject.value) : null;
    // The handle a plain string, the other two addresses.
    const fits =
      field === "handle"
        ? q.object.termType === "Literal" &&
          q.object.language === "" &&
          q.object.datatype.value === xsdString
        : q.object.termType === "NamedNode";
    if (field === null || entry == null || !fits)
      return { status: "unusable", reason: "a statement of another kind" };
    entry[field].push(q.object.value);
  }
  const entries: SourceEntry[] = [];
  for (const node of nodes) {
    const { owner, pod, handle } = fields.get(node)!;
    if (owner.length !== 1 || pod.length !== 1 || handle.length > 1)
      return {
        status: "unusable",
        reason:
          "an entry without exactly one WebID and one Pod, or two handles",
      };
    const entry: SourceEntry = {
      owner: owner[0],
      pod: pod[0],
      ...(handle.length === 1 ? { handle: handle[0] } : {}),
    };
    const refused = checkSourceEntry(entry, own, entries);
    if (refused !== null) return { status: "unusable", reason: refused };
    entries.push(entry);
  }
  return { status: "ok", entries };
}

/** A source list as the owner tool writes it. */
export function sourceListTurtle(entries: readonly SourceEntry[]): string {
  const prefix = `@prefix kp: <${kpNs}> .\n`;
  if (entries.length === 0) return prefix;
  const list = entries
    .map(
      (e) =>
        `  [ kp:sourceOwner <${e.owner}> ;\n    kp:sourcePod <${e.pod}>${
          e.handle === undefined
            ? ""
            : ` ;\n    kp:sourceHandle ${JSON.stringify(e.handle)}`
        } ]`,
    )
    .join(" ,\n");
  return `${prefix}\n<> kp:source\n${list} .\n`;
}

export type SourceListRead =
  | { status: "ok"; entries: SourceEntry[]; etag: string | null }
  /** No source list: the owner reads from no Pod of someone else. */
  | { status: "none" }
  | { status: "unusable"; reason: string }
  | Exclude<Refusal, { status: "not-found" }>;

/** Reads and checks the source list of the app folder `kp`. */
export async function readSourceList(
  fetchFn: typeof fetch,
  kp: string,
  own: OwnPod,
): Promise<SourceListRead> {
  const url = sourceListUrl(kp);
  const result = await read(fetchFn, url, { accept: turtleType });
  if (result.status === "not-found") return { status: "none" };
  if (result.status !== "ok") return result;
  const parsed = parseSourceList(result.body, url, own);
  return parsed.status === "ok"
    ? { status: "ok", entries: parsed.entries, etag: result.etag }
    : parsed;
}
