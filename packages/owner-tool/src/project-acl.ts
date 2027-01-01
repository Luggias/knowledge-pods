// The ACLs of a Project Pod (specification "Project Pod and shared
// groups", "ACLs of a Project Pod"; ADR-0079): read with the version a
// write is based on, changed block by block with every other statement
// kept, written only on that version (ADR-0009) and read back. A block
// is found by its fixed fragment (`#owners`, `#contributors-read`,
// `#contributors-append`, `#readers`, `#pod-owners`) or, for a group,
// by its `rdfs:seeAlso`.
import {
  aclAddress,
  notInIri,
  read,
  webId,
  write,
  type Refusal,
} from "@knowledge-pods/core";
import { DataFactory, Parser, Writer, type Quad } from "n3";
import { canonical } from "./topic-acl.js";

export const aclTerms = {
  acl: "http://www.w3.org/ns/auth/acl#",
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  rdfs: "http://www.w3.org/2000/01/rdf-schema#",
};
const turtleType = "text/turtle";
const namedNode = (iri: string) => DataFactory.namedNode(iri);

export type AclRead =
  /** The ACL and the version (ETag) the next write is based on. */
  | { status: "ok"; url: string; quads: Quad[]; etag: string }
  /** The resource has no ACL of its own; `url` is where it would lie. */
  | { status: "none"; url: string }
  /** The server names no ACL at the resource itself. */
  | { status: "no-acl" }
  /** The ACL is no Turtle, or came without an ETag to base a write on. */
  | { status: "not-turtle" }
  | Refusal;

export type AclWrite =
  /** Written and read back as written. */
  | { status: "written" }
  /** The ACL changed (or appeared, or went) since it was read. */
  | { status: "changed-elsewhere" }
  /**
   * Written, but not confirmed: the ACL read back differs or could not
   * be read. It may be in effect; the next run compares it again.
   */
  | { status: "not-confirmed" }
  | Refusal;

// Only an ACL at the resource itself counts (`<resource>.acl` on CSS,
// found by the Link header, not guessed): one further up would govern
// more than this resource.
function at(resource: string, aclUrl: string): boolean {
  const rest = aclUrl.slice(resource.length);
  return aclUrl.startsWith(resource) && rest !== "" && !/[/?#]/.test(rest);
}

/** Reads the ACL of a resource of a Project Pod, signed in as an owner. */
export async function readAcl(
  fetchFn: typeof fetch,
  resource: string,
  options: { refusedToo?: boolean } = {},
): Promise<AclRead> {
  const address = await aclAddress(fetchFn, resource, options);
  if (address.status !== "ok") return address;
  if (!at(resource, address.url)) return { status: "no-acl" };
  const got = await read(fetchFn, address.url, { accept: turtleType });
  if (got.status === "not-found") return { status: "none", url: address.url };
  if (got.status !== "ok") return got;
  if (!got.contentType.includes(turtleType) || got.etag === null)
    return { status: "not-turtle" };
  try {
    return {
      status: "ok",
      url: address.url,
      quads: new Parser({ baseIRI: address.url }).parse(got.body),
      etag: got.etag,
    };
  } catch {
    return { status: "not-turtle" };
  }
}

/** The Turtle of an ACL, addresses relative to it. */
export function aclTurtle(aclUrl: string, quads: Quad[]): Promise<string> {
  const writer = new Writer({
    prefixes: { acl: aclTerms.acl, rdfs: aclTerms.rdfs },
    baseIRI: aclUrl,
  });
  writer.addQuads(quads);
  return new Promise((resolve, reject) => {
    writer.end((error, result: string) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
}

/**
 * Writes an ACL in full on the version it is based on: `"none"` creates
 * it and refuses to replace one (`If-None-Match: *`), an ETag replaces
 * exactly that version (`If-Match`). Read back.
 */
export async function writeAcl(
  fetchFn: typeof fetch,
  aclUrl: string,
  quads: Quad[],
  basedOn: "none" | { etag: string },
  options: { losesControl?: boolean } = {},
): Promise<AclWrite> {
  const turtle = await aclTurtle(aclUrl, quads);
  if (basedOn !== "none") {
    // Community Solid Server 7.3.0 creates a missing resource whatever
    // If-Match says, so an ACL deleted since it was read would come
    // back with only what this write holds. It is checked first.
    const current = await read(fetchFn, aclUrl, { accept: turtleType });
    if (current.status === "not-found") return { status: "changed-elsewhere" };
    if (current.status !== "ok") return current;
    if (current.etag !== basedOn.etag) return { status: "changed-elsewhere" };
  }
  const written = await write(fetchFn, aclUrl, turtle, {
    contentType: turtleType,
    ...(basedOn === "none"
      ? { ifNoneMatch: "*" as const }
      : { ifMatch: basedOn.etag }),
  });
  // A lost answer or an error of the server may come after the ACL was
  // stored: it may be in effect, so it is not "nothing written".
  if (
    written.status === "unreachable" ||
    (written.status === "failed" && written.httpStatus >= 500)
  )
    return { status: "not-confirmed" };
  if (written.status !== "written") return written;
  const back = await read(fetchFn, aclUrl, { accept: turtleType });
  // A write that took the writer out of every block giving them
  // acl:Control was stored (2xx), and reading an ACL needs acl:Control:
  // the refusal is the change in effect, not a failure.
  if (
    options.losesControl === true &&
    (back.status === "forbidden" || back.status === "unauthorized")
  )
    return { status: "written" };
  if (back.status !== "ok" || !back.contentType.includes(turtleType))
    return { status: "not-confirmed" };
  const found = canonical(back.body, aclUrl);
  return found !== null && found === canonical(turtle, aclUrl)
    ? { status: "written" }
    : { status: "not-confirmed" };
}

/** A block of an ACL as the owner tool writes it. */
export interface BlockSpec {
  /** The fragment, without `#`. */
  fragment: string;
  agents: string[];
  /** Local names of the modes: `Read`, `Append`, `Write`, `Control`. */
  modes: string[];
  /** The resource the block is about (`acl:accessTo`). */
  resource: string;
  /** Whether what the resource holds inherits it (`acl:default`). */
  inherited: boolean;
  /** The group document a group block refers to. */
  seeAlso?: string;
}

/** The statements of a block, in the order of the specification. */
export function blockQuads(aclUrl: string, spec: BlockSpec): Quad[] {
  for (const iri of [spec.resource, spec.seeAlso ?? "", ...spec.agents])
    if (notInIri.test(iri))
      throw new TypeError(`${iri} holds a character no IRI may hold`);
  const subject = namedNode(`${aclUrl}#${spec.fragment}`);
  const acl = (local: string) => namedNode(`${aclTerms.acl}${local}`);
  const q = (p: string, o: string) =>
    DataFactory.quad(subject, namedNode(p), namedNode(o));
  return [
    q(`${aclTerms.rdf}type`, `${aclTerms.acl}Authorization`),
    ...[...new Set(spec.agents.map(webId))].map((a) =>
      DataFactory.quad(subject, acl("agent"), namedNode(a)),
    ),
    ...(spec.seeAlso === undefined
      ? []
      : [q(`${aclTerms.rdfs}seeAlso`, spec.seeAlso)]),
    q(`${aclTerms.acl}accessTo`, spec.resource),
    ...(spec.inherited ? [q(`${aclTerms.acl}default`, spec.resource)] : []),
    ...spec.modes.map((m) => q(`${aclTerms.acl}mode`, `${aclTerms.acl}${m}`)),
  ];
}

/** The subject of a block found by its fragment. */
export const blockSubject = (aclUrl: string, fragment: string) =>
  `${aclUrl}#${fragment}`;

/** The WebIDs a block with `acl:Control` names. */
export function controllers(quads: Quad[]): string[] {
  const control = new Set(
    quads
      .filter(
        (q) =>
          q.predicate.value === `${aclTerms.acl}mode` &&
          q.object.value === `${aclTerms.acl}Control`,
      )
      .map((q) => q.subject.value),
  );
  return [...control].flatMap((s) => agentsIn(quads, s));
}

/** The agents a block names (`acl:agent`), in the order they stand. */
export function agentsIn(quads: Quad[], subject: string): string[] {
  // Distinct: a WebID named twice is one agent, so that counting owners
  // (the last owner rule) is not fooled by a repeated statement.
  return [
    ...new Set(
      quads
        .filter(
          (q) =>
            q.subject.value === subject &&
            q.predicate.value === `${aclTerms.acl}agent` &&
            q.object.termType === "NamedNode",
        )
        .map((q) => q.object.value),
    ),
  ];
}

/** Whether a block of that subject stands in the ACL. */
export const hasBlock = (quads: Quad[], subject: string) =>
  quads.some((q) => q.subject.value === subject);

/** The ACL with the block replaced by `spec` (or added, at the end). */
export function withBlock(
  quads: Quad[],
  aclUrl: string,
  spec: BlockSpec,
): Quad[] {
  const subject = blockSubject(aclUrl, spec.fragment);
  return [
    ...quads.filter((q) => q.subject.value !== subject),
    ...blockQuads(aclUrl, spec),
  ];
}

/** The ACL with these agents taken out of the block, all else kept. */
export function withoutAgents(
  quads: Quad[],
  subject: string,
  agents: readonly string[],
): Quad[] {
  const leaving = new Set(agents);
  return quads.filter(
    (q) =>
      !(
        q.subject.value === subject &&
        q.predicate.value === `${aclTerms.acl}agent` &&
        leaving.has(q.object.value)
      ),
  );
}

/** The ACL with these agents added to an existing block. */
export function withAgents(
  quads: Quad[],
  subject: string,
  agents: readonly string[],
): Quad[] {
  const named = new Set(agentsIn(quads, subject));
  return [
    ...quads,
    ...[...new Set(agents)]
      .filter((a) => !named.has(a))
      .map((a) =>
        DataFactory.quad(
          namedNode(subject),
          namedNode(`${aclTerms.acl}agent`),
          namedNode(webId(a)),
        ),
      ),
  ];
}
