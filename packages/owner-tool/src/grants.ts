// Grant directories (task 4.3): specification 1.2, "Grant directories",
// built on ADR-0004. One document per agent entered as a reader, at
// <kp>grants/<sha256 of the agent WebID>.ttl in the owner's Pod, naming
// the containers granted to that agent. Its own ACL lets the owner do
// everything and that agent and the person it belongs to read it. It
// decides nothing: the Solid server checks the topic's ACL on every
// request, so a container listed by mistake is refused anyway.
import {
  aclAddress,
  read,
  remove,
  write,
  type Refusal,
} from "@knowledge-pods/core";
import { DataFactory, Parser, Writer, type Quad } from "n3";
import { appFolder, notInIri, webId } from "./iri.js";

const namedNode = (iri: string) => DataFactory.namedNode(iri);
const quad = (
  subject: ReturnType<typeof namedNode>,
  predicate: ReturnType<typeof namedNode>,
  object: ReturnType<typeof namedNode>,
) => DataFactory.quad(subject, predicate, object);
const aclNs = "http://www.w3.org/ns/auth/acl#";
const kpNs = "https://knowledge-pods.example/vocab#";
const rdfType = namedNode("http://www.w3.org/1999/02/22-rdf-syntax-ns#type");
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

// A topic container of this app folder: one segment directly in
// <kp>memory/, never memory/ itself or private/ (ADR-0035, ADR-0045).
function grantedContainer(kp: string, url: string): string {
  const prefix = `${kp}memory/`;
  const topic = url.startsWith(prefix) ? url.slice(prefix.length) : "";
  if (
    notInIri.test(url) ||
    !/^[a-z][a-z0-9-]{0,39}\/$/.test(topic) ||
    topic === "private/"
  )
    throw new TypeError("a grant directory names topic containers only");
  return url;
}

export type GrantDirectoryRead =
  | { status: "ok"; containers: string[]; etag: string | null }
  /** The agent has no grant directory: it reads nothing in this Pod. */
  | { status: "none" }
  | Refusal;

/** Reads the containers a grant directory names, and its version. */
export async function readGrantDirectory(
  fetchFn: typeof fetch,
  kp: string,
  agent: string,
): Promise<GrantDirectoryRead> {
  const url = await grantDirectoryUrl(kp, agent);
  const result = await read(fetchFn, url, { accept: turtleType });
  if (result.status === "not-found") return { status: "none" };
  if (result.status !== "ok") return result;
  const containers = containersOf(result.body, url);
  // A body that is no Turtle is the refusal `failed`, as in `list` of
  // core: read as an empty directory, it would look like no grant.
  if (containers === null) return { status: "failed", httpStatus: 200 };
  return { status: "ok", containers, etag: result.etag };
}

function containersOf(turtle: string, url: string): string[] | null {
  try {
    return new Parser({ baseIRI: url })
      .parse(turtle)
      .filter(
        (q) =>
          q.subject.value === url &&
          q.predicate.value === `${kpNs}grantedContainer`,
      )
      .map((q) => q.object.value);
  } catch {
    return null;
  }
}

export interface WriteGrantDirectoryOptions {
  kp: string;
  /** The owner's WebID: read, write and control. */
  owner: string;
  /** The agent entered as a reader, and the person it belongs to. */
  agent: string;
  person: string;
  /** The topic containers granted to the agent; none deletes it. */
  containers: string[];
  /**
   * The version the write replaces: `"none"` when the agent has no
   * directory yet, otherwise the ETag read with `readGrantDirectory`.
   */
  basedOn: "none" | { etag: string };
}

export type GrantDirectoryWrite =
  /** Written, with its ACL, and read back unchanged. */
  | { status: "written" }
  /** No container left: the directory is gone (or never was). */
  | { status: "deleted" }
  /** The directory changed since the version the write was based on. */
  | { status: "changed-elsewhere" }
  /**
   * Maybe written: the answer did not arrive or was a server error, or
   * what was read back differs or could not be read. Read again before
   * the next write.
   */
  | { status: "not-confirmed" }
  | Refusal;

const serialise = (quads: Quad[], base: string): Promise<string> => {
  const writer = new Writer({
    prefixes: { kp: kpNs, acl: aclNs },
    baseIRI: base,
  });
  writer.addQuads(quads);
  return new Promise((resolve, reject) => {
    writer.end((error, result: string) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
};

// The quads of a Turtle document as sorted lines, to compare what was
// written with what the server returns; null for a body that is no Turtle.
function canonical(turtle: string, base: string): string | null {
  try {
    const lines = new Parser({ baseIRI: base })
      .parse(turtle)
      .map(
        (q) =>
          `${q.subject.value} ${q.predicate.value} ${q.object.termType}:${q.object.value}`,
      );
    return [...new Set(lines)].sort().join("\n");
  } catch {
    return null;
  }
}

function aclQuads(
  aclUrl: string,
  url: string,
  owner: string,
  readers: string[],
): Quad[] {
  const block = (name: string, agents: string[], modes: string[]) => {
    const subject = namedNode(`${aclUrl}#${name}`);
    return [
      quad(subject, rdfType, namedNode(`${aclNs}Authorization`)),
      ...agents.map((a) =>
        quad(subject, namedNode(`${aclNs}agent`), namedNode(a)),
      ),
      quad(subject, namedNode(`${aclNs}accessTo`), namedNode(url)),
      ...modes.map((m) =>
        quad(subject, namedNode(`${aclNs}mode`), namedNode(`${aclNs}${m}`)),
      ),
    ];
  };
  return [
    ...block("owner", [owner], ["Read", "Write", "Control"]),
    ...block("reader", readers, ["Read"]),
  ];
}

// An answer that leaves open whether the server carried out the write:
// none arrived, or a server error. Refusals the server gives before it
// acts (401, 403, 404, 412) stay what they are.
const uncertain = (result: { status: string; httpStatus?: number }) =>
  result.status === "unreachable" ||
  (result.status === "failed" && (result.httpStatus ?? 0) >= 500);

/**
 * Writes an agent's grant directory and its ACL, only on the version it
 * is based on, and reads both back; with no container it deletes the
 * directory, as specification 1.2 asks. Signed in as the owner. A new
 * directory is written before its ACL: until then it inherits the
 * owner-only ACL of `grants/`. An existing one gets its ACL put right
 * first, so that an ACL changed by hand never shows new containers to
 * someone it should not. Either way it is never readable by more than
 * it should be because of this write.
 */
export async function writeGrantDirectory(
  fetchFn: typeof fetch,
  options: WriteGrantDirectoryOptions,
): Promise<GrantDirectoryWrite> {
  const owner = webId(options.owner);
  const agent = webId(options.agent);
  const person = webId(options.person);
  if (agent === owner || person === owner)
    throw new TypeError("the owner is never the reader of a grant directory");
  const containers = [
    ...new Set(options.containers.map((c) => grantedContainer(options.kp, c))),
  ].sort();
  const url = await grantDirectoryUrl(options.kp, agent);

  // Community Solid Server 7.3.0 creates a missing resource whatever
  // If-Match says, so a directory deleted since it was read would come
  // back; and a delete with no version would remove one written since.
  // Whether it exists is checked first.
  const current = await read(fetchFn, url, { accept: turtleType });
  if (current.status !== "ok" && current.status !== "not-found") return current;
  if ((current.status === "ok") !== (options.basedOn !== "none"))
    return { status: "changed-elsewhere" };

  if (containers.length === 0) {
    if (options.basedOn === "none") return { status: "deleted" };
    const removed = await remove(fetchFn, url, {
      ifMatch: options.basedOn.etag,
    });
    if (removed.status === "deleted" || removed.status === "not-found")
      return { status: "deleted" };
    return uncertain(removed) ? { status: "not-confirmed" } : removed;
  }

  const document = await serialise(
    containers.map((c) =>
      quad(namedNode(url), namedNode(`${kpNs}grantedContainer`), namedNode(c)),
    ),
    url,
  );
  // The ACL of specification 1.2 lies at `<name>.ttl.acl`; an ACL the
  // server links elsewhere could be another resource's, and is left.
  const aclUrl = `${url}.acl`;
  const acl = await serialise(
    aclQuads(aclUrl, url, owner, [...new Set([agent, person])]),
    aclUrl,
  );
  const putAcl = async (): Promise<boolean> => {
    const address = await aclAddress(fetchFn, url);
    if (address.status !== "ok" || address.url !== aclUrl) return false;
    const now = await read(fetchFn, aclUrl, { accept: turtleType });
    if (
      now.status === "ok" &&
      canonical(now.body, aclUrl) === canonical(acl, aclUrl)
    )
      return true;
    const written = await write(fetchFn, aclUrl, acl, {
      contentType: turtleType,
      ...(now.status === "ok" && now.etag !== null
        ? { ifMatch: now.etag }
        : { ifNoneMatch: "*" as const }),
    });
    return written.status === "written";
  };

  if (options.basedOn !== "none" && !(await putAcl()))
    return { status: "not-confirmed" };
  const written = await write(fetchFn, url, document, {
    contentType: turtleType,
    ...(options.basedOn === "none"
      ? { ifNoneMatch: "*" as const }
      : { ifMatch: options.basedOn.etag }),
  });
  if (written.status !== "written")
    return uncertain(written) ? { status: "not-confirmed" } : written;
  if (options.basedOn === "none" && !(await putAcl()))
    return { status: "not-confirmed" };

  const docBack = await read(fetchFn, url, { accept: turtleType });
  const aclBack = await read(fetchFn, aclUrl, { accept: turtleType });
  return docBack.status === "ok" &&
    aclBack.status === "ok" &&
    canonical(docBack.body, url) === canonical(document, url) &&
    canonical(aclBack.body, aclUrl) === canonical(acl, aclUrl)
    ? { status: "written" }
    : { status: "not-confirmed" };
}
