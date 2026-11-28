// Reading a grant directory (task 4.3): specification 1.2, "Grant
// directories", built on ADR-0004. One document per agent entered as a
// reader, at <kp>grants/<sha256 of the agent WebID>.ttl in the owner's
// Pod, naming the topic containers granted to that agent. In core, so
// that the owner tool, which writes it, and the reader's recall (task
// 4.4) derive the same address. It decides nothing: the Solid server
// checks the topic's ACL on every request.
import { Parser } from "n3";
import { appFolder, notInIri, webId } from "./iri.js";
import { isTopicIdentifier } from "./item.js";
import { read, type Refusal } from "./solid.js";

const kpNs = "https://knowledge-pods.example/vocab#";
const turtleType = "text/turtle";

/**
 * The address of the grant directory of `agent` in the app folder `kp`.
 * The WebID must already be in the form the URL parser writes, which is
 * the normal form of specification 1.2 (scheme and host in lower case,
 * no default port): one agent must never have two names.
 */
export async function grantDirectoryUrl(
  kp: string,
  agent: string,
): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(webId(agent)),
  );
  const hash = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return `${appFolder(kp)}grants/${hash}.ttl`;
}

/**
 * Whether `url` is a topic container of the app folder `kp`: one
 * segment directly in <kp>memory/, never memory/ itself or private/
 * (ADR-0035, ADR-0045). A grant directory names nothing else.
 */
export function isGrantedContainer(kp: string, url: string): boolean {
  const prefix = `${appFolder(kp)}memory/`;
  const topic = url.startsWith(prefix) ? url.slice(prefix.length) : "";
  return (
    !notInIri.test(url) &&
    topic.endsWith("/") &&
    isTopicIdentifier(topic.slice(0, -1))
  );
}

export type GrantDirectoryRead =
  /**
   * `containers` are the topic containers of this app folder it names;
   * `ignored` counts the other addresses it names, which a hand edit put
   * there and which the owner tool reports (task 5.1). `etag` is null
   * when the server sends none; such a directory cannot be rewritten on
   * a condition.
   */
  | {
      status: "ok";
      containers: string[];
      ignored: number;
      etag: string | null;
    }
  /** The agent has no grant directory: it reads nothing in this Pod. */
  | { status: "none" }
  | Refusal;

/**
 * Reads the topic containers a grant directory names, and its version.
 * Only topic containers of this app folder are kept: a hand edit could
 * name any address, and a reader would send its signed-in fetch there.
 * With `asReader`, signed in as the agent itself: an agent without
 * grants gets 403 (specification 1.2), which then also means none. The
 * owner may read every directory, so for the owner 403 stays a refusal.
 */
export async function readGrantDirectory(
  fetchFn: typeof fetch,
  kp: string,
  agent: string,
  options: { asReader?: boolean } = {},
): Promise<GrantDirectoryRead> {
  const url = await grantDirectoryUrl(kp, agent);
  const result = await read(fetchFn, url, { accept: turtleType });
  if (
    result.status === "not-found" ||
    (result.status === "forbidden" && options.asReader === true)
  )
    return { status: "none" };
  if (result.status !== "ok") return result;
  const containers = containersOf(result.body, url);
  // A body that is no Turtle is the refusal `failed`, as in `list`: read
  // as an empty directory, it would look like no grant.
  if (containers === null) return { status: "failed", httpStatus: 200 };
  const named = [...new Set(containers)];
  const granted = named.filter((c) => isGrantedContainer(kp, c));
  return {
    status: "ok",
    containers: granted,
    ignored: named.length - granted.length,
    etag: result.etag,
  };
}

function containersOf(turtle: string, url: string): string[] | null {
  try {
    return new Parser({ baseIRI: url })
      .parse(turtle)
      .filter(
        (q) =>
          q.subject.value === url &&
          q.predicate.value === `${kpNs}grantedContainer` &&
          q.object.termType === "NamedNode",
      )
      .map((q) => q.object.value);
  } catch {
    return null;
  }
}
