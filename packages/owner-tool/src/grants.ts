// Writing grant directories (task 4.3): specification 1.2, "Grant
// directories", built on ADR-0004; their address and reading are in
// core. One document per agent entered as a reader, at
// <kp>grants/<sha256 of the agent WebID>.ttl in the owner's Pod, naming
// the containers granted to that agent. Its own ACL lets the owner do
// everything and that agent and the person it belongs to read it. It
// decides nothing: the Solid server checks the topic's ACL on every
// request, so a container listed by mistake is refused anyway.
import {
  aclAddress,
  grantDirectoryUrl,
  isGrantedContainer,
  read,
  remove,
  webId,
  write,
  type Refusal,
} from "@knowledge-pods/core";
import { DataFactory, Parser, Writer, type Quad } from "n3";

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

// A topic container of this app folder; anything else is a bug of the
// caller, thrown before anything is sent.
function grantedContainer(kp: string, url: string): string {
  if (!isGrantedContainer(kp, url))
    throw new TypeError("a grant directory names topic containers only");
  return url;
}

export interface WriteGrantDirectoryOptions {
  kp: string;
  /** The owner's WebID: read, write and control. */
  owner: string;
  /**
   * The agent entered as a reader, and the person it belongs to; null
   * where nobody confirmed names one: the ACL then stays as it is.
   */
  agent: string;
  person: string | null;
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
  /**
   * The directory, or its ACL, changed since the version the write was
   * based on; nothing was written.
   */
  | { status: "changed-elsewhere" }
  /**
   * The server names no ACL for the directory, or one at another
   * address than `<name>.ttl.acl`; nothing was written.
   */
  | { status: "acl-elsewhere" }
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

// The ACL of specification 1.2, "Grant directories": the owner
// everything, the agent and its person read.
const directoryAcl = (
  url: string,
  owner: string,
  agent: string,
  person: string,
): Promise<string> =>
  serialise(
    aclQuads(`${url}.acl`, url, owner, [...new Set([agent, person])]),
    `${url}.acl`,
  );

// Puts the ACL of the directory at `url` right: `done`, or what to answer
// if it is not, as though nothing else had been written. It lies at
// `<name>.ttl.acl`; an ACL the server links elsewhere could be another
// resource's, and is left.
async function putAcl(
  fetchFn: typeof fetch,
  url: string,
  acl: string,
): Promise<
  | { status: "done"; wrote: boolean }
  | Exclude<GrantDirectoryWrite, { status: "written" }>
> {
  const aclUrl = `${url}.acl`;
  const address = await aclAddress(fetchFn, url);
  if (address.status === "not-found") return { status: "changed-elsewhere" };
  if (address.status === "no-acl") return { status: "acl-elsewhere" };
  // Nothing is written before the ACL's own write, so a failed lookup
  // is passed on as it is.
  if (address.status !== "ok") return address;
  if (address.url !== aclUrl) return { status: "acl-elsewhere" };
  const now = await read(fetchFn, aclUrl, { accept: turtleType });
  if (now.status !== "ok" && now.status !== "not-found") return now;
  if (
    now.status === "ok" &&
    canonical(now.body, aclUrl) === canonical(acl, aclUrl)
  )
    return { status: "done", wrote: false };
  // An ACL the server sends without an ETag cannot be replaced on a
  // condition; `If-None-Match: *` then fails with 412 and the result is
  // `changed-elsewhere`. Community Solid Server sends ETags on reads.
  const written = await write(fetchFn, aclUrl, acl, {
    contentType: turtleType,
    ...(now.status === "ok" && now.etag !== null
      ? { ifMatch: now.etag }
      : { ifNoneMatch: "*" as const }),
  });
  if (written.status === "written") return { status: "done", wrote: true };
  return uncertain(written) ? { status: "not-confirmed" } : written;
}

/**
 * Writes the ACL of a directory that exists and has none, and reads it
 * back: a run that stopped between the two writes of a new directory
 * leaves it readable by the owner only. An ACL that is there is left as it
 * is, one edited by hand too: no stop leaves such a one, and comparing it
 * is task 5.1. Signed in as the owner.
 */
export async function putMissingDirectoryAcl(
  fetchFn: typeof fetch,
  options: Pick<WriteGrantDirectoryOptions, "kp" | "owner" | "agent"> & {
    person: string;
  },
): Promise<
  { status: "there" } | Exclude<GrantDirectoryWrite, { status: "written" }>
> {
  const owner = webId(options.owner);
  const agent = webId(options.agent);
  const person = webId(options.person);
  if (agent === owner || person === owner)
    throw new TypeError("the owner is never the reader of a grant directory");
  const url = await grantDirectoryUrl(options.kp, agent);
  const aclUrl = `${url}.acl`;
  const now = await read(fetchFn, aclUrl, { accept: turtleType });
  if (now.status === "ok") return { status: "there" };
  if (now.status !== "not-found") return now;
  const acl = await directoryAcl(url, owner, agent, person);
  const done = await putAcl(fetchFn, url, acl);
  if (done.status !== "done") return done;
  const back = await read(fetchFn, aclUrl, { accept: turtleType });
  return back.status === "ok" &&
    canonical(back.body, aclUrl) === canonical(acl, aclUrl)
    ? { status: "there" }
    : { status: "not-confirmed" };
}

/**
 * Writes an agent's grant directory and its ACL, only on the version it
 * is based on, and reads both back; with no container it deletes the
 * directory, as specification 1.2 asks. Signed in as the owner. A new
 * directory is written before its ACL: until then it inherits the
 * owner-only ACL of `grants/` (specification 1.2), so this holds only
 * while `grants/` has no ACL of its own; an owner who widened it by
 * hand widened the new directory too, until its ACL is written. An ACL
 * of an earlier directory left at that address is put right before the
 * document is written. An existing one gets its ACL put right first, so that an
 * ACL changed by hand never shows new containers to someone it should
 * not. Without a person the ACL is neither read nor written, and only a
 * directory that exists can be.
 */
export async function writeGrantDirectory(
  fetchFn: typeof fetch,
  options: WriteGrantDirectoryOptions,
): Promise<GrantDirectoryWrite> {
  const owner = webId(options.owner);
  const agent = webId(options.agent);
  const person = options.person === null ? null : webId(options.person);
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
  // An outdated version is refused before anything is written, ACL
  // included; the conditional writes below still guard the time between.
  if (
    current.status === "ok" &&
    options.basedOn !== "none" &&
    current.etag !== null &&
    current.etag !== options.basedOn.etag
  )
    return { status: "changed-elsewhere" };

  if (containers.length === 0) {
    if (options.basedOn === "none") return { status: "deleted" };
    const removed = await remove(fetchFn, url, {
      ifMatch: options.basedOn.etag,
    });
    if (removed.status === "deleted" || removed.status === "not-found")
      return { status: "deleted" };
    // 202: the server accepted the delete and may carry it out later.
    if (removed.status === "failed" && removed.httpStatus === 202)
      return { status: "not-confirmed" };
    return uncertain(removed) ? { status: "not-confirmed" } : removed;
  }

  const document = await serialise(
    containers.map((c) =>
      quad(namedNode(url), namedNode(`${kpNs}grantedContainer`), namedNode(c)),
    ),
    url,
  );
  const aclUrl = `${url}.acl`;
  const acl =
    person === null ? null : await directoryAcl(url, owner, agent, person);
  if (options.basedOn === "none") {
    if (acl === null)
      throw new TypeError("a new grant directory needs the agent's person");
    // An ACL left at this address (a server that keeps an ACL when its
    // resource is deleted) would apply to the new document at once: it
    // is put right first. With none, the document inherits grants/.
    const stale = await read(fetchFn, aclUrl, { accept: turtleType });
    if (stale.status !== "ok" && stale.status !== "not-found") return stale;
    const fixStale =
      stale.status === "ok" &&
      canonical(stale.body, aclUrl) !== canonical(acl, aclUrl);
    if (fixStale) {
      const fixed = await write(fetchFn, aclUrl, acl, {
        contentType: turtleType,
        ...(stale.etag !== null
          ? { ifMatch: stale.etag }
          : { ifNoneMatch: "*" as const }),
      });
      if (fixed.status !== "written")
        return uncertain(fixed) ? { status: "not-confirmed" } : fixed;
    }
    const written = await write(fetchFn, url, document, {
      contentType: turtleType,
      ifNoneMatch: "*",
    });
    // After the stale ACL was put right, the write did change something,
    // so even a definite refusal of the document leaves it not-confirmed;
    // the next read shows the state.
    if (written.status !== "written")
      return fixStale || uncertain(written)
        ? { status: "not-confirmed" }
        : written;
    // The document is written: whatever stops the ACL leaves it unsure.
    if ((await putAcl(fetchFn, url, acl)).status !== "done")
      return { status: "not-confirmed" };
  } else {
    const aclDone =
      acl === null
        ? { status: "done" as const, wrote: false }
        : await putAcl(fetchFn, url, acl);
    if (aclDone.status !== "done") return aclDone;
    const written = await write(fetchFn, url, document, {
      contentType: turtleType,
      ifMatch: options.basedOn.etag,
    });
    // Once the ACL was written, any other answer leaves the outcome
    // unsure; if it was right already, the answer stands for itself.
    if (written.status !== "written")
      return aclDone.wrote || uncertain(written)
        ? { status: "not-confirmed" }
        : written;
  }

  const docBack = await read(fetchFn, url, { accept: turtleType });
  if (
    docBack.status !== "ok" ||
    canonical(docBack.body, url) !== canonical(document, url)
  )
    return { status: "not-confirmed" };
  if (acl === null) return { status: "written" };
  const aclBack = await read(fetchFn, aclUrl, { accept: turtleType });
  return aclBack.status === "ok" &&
    canonical(aclBack.body, aclUrl) === canonical(acl, aclUrl)
    ? { status: "written" }
    : { status: "not-confirmed" };
}
