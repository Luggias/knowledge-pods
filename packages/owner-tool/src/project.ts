// The owners and individual members of a Project Pod (specification
// "Project Pod and shared groups", "Owners and members", and steps 1 to
// 4 of "The run of a Project Pod"; ADR-0005, ADR-0006, ADR-0009,
// ADR-0079). Signed in as an owner: every command reads the root ACL
// first and stops unless the person is in its `#owners`, runs the
// comparison of the run, and then writes the ACLs one by one, each on
// the version read and read back. The ACLs are the only record of who
// is a member at which level.
import {
  isTopicIdentifier,
  list,
  podRootProblem,
  read,
  webId,
} from "@knowledge-pods/core";
import { Parser, type Quad } from "n3";
import { printable } from "./account.js";
import { CommandError, type CommandResult } from "./commands.js";
import { mayAskFor } from "./contacts.js";
import {
  peopleOf,
  readGroupAt,
  tiedTo,
  withoutMember,
  writeGroupAt,
  type GroupRead,
} from "./groups.js";
import {
  aclTerms,
  agentsIn,
  blockQuads,
  blockSubject,
  controllers,
  hasBlock,
  readAcl,
  withAgents,
  withoutAgents,
  writeAcl,
  type BlockSpec,
} from "./project-acl.js";

export type ProjectLevel = "owner" | "contributor" | "reader";

/** What a Project Pod command runs with. */
export interface ProjectContext {
  /** A fetch signed in as the person. */
  fetch: typeof fetch;
  /** A fetch without sign-in, for profiles and agent documents. */
  publicFetch: typeof fetch;
  /** The person's own WebID, as signed in. */
  person: string;
  /** The root of the Project Pod, checked with `projectRoot`. */
  project: string;
  /** A report to the person; standard error on the command line. */
  report: (text: string) => void;
  /** The root of the person's own Pod, where a group is not shared. */
  ownPod?: string;
}

/**
 * How a command asks the owner, where someone can be asked; without it
 * a question exits 2 and names the commands that answer it.
 */
export interface ProjectQuestions {
  /**
   * An addition to a group of this Project Pod that stopped (run, step
   * 4): complete it (true) or take the person out of the group (false).
   */
  ask?: (
    group: string,
    person: string,
    containers: string[],
  ) => Promise<boolean>;
}

/** A person as the owner confirmed them: own WebID and default agent. */
export interface ConfirmedPerson {
  person: string;
  agent: string;
}

/** The root of a Project Pod, or `project-address-invalid`. */
export function projectRoot(value: string): string {
  const problem = podRootProblem(value);
  if (problem !== null)
    throw new CommandError(
      "project-address-invalid",
      `That is not the root of a Project Pod: ${problem}. A root is an https address (http only on this machine) ending with a slash.`,
      2,
    );
  return value;
}

/** The app folder of a Project Pod. */
export const projectKp = (root: string) => `${root}knowledge-pods/`;

/** An ACL as read, with the version a write is based on. */
export interface ReadAcl {
  resource: string;
  url: string;
  quads: Quad[];
  etag: string;
}

/** A shared group of this Project Pod, as its document was read. */
export interface ProjectGroup {
  id: string;
  /** The group document's address. */
  doc: string;
  /** The IRI blocks name by `rdfs:seeAlso`: `<doc>#group`. */
  iri: string;
  read: GroupRead;
  acl: ReadAcl | null;
}

/** What a command found in the Project Pod before it changes anything. */
export interface ProjectState {
  root: string;
  kp: string;
  rootAcl: ReadAcl;
  /** `#owners` of the root ACL: who is an owner (ADR-0079). */
  owners: string[];
  /** The ACLs of `<kp>`, `<kp>memory/` and `<kp>groups/` that exist. */
  folders: ReadAcl[];
  /** The ACLs of the memory containers that have one. */
  containers: ReadAcl[];
  /** The shared groups of this Project Pod. */
  groups: ProjectGroup[];
  /**
   * Resources whose ACL is missing or cannot be read: a change cannot be
   * in effect there (run, step 5; ADR-0079, Limits).
   */
  unwritable: string[];
  /** What the run found and leaves as it is, for the report. */
  reported: string[];
}

const acl = (local: string) => `${aclTerms.acl}${local}`;
const seeAlso = `${aclTerms.rdfs}seeAlso`;
const actedOnBehalfOf = "http://www.w3.org/ns/prov#actedOnBehalfOf";
const kpNs = "https://knowledge-pods.example/vocab#";
const turtleType = "text/turtle";

// A value in a command the owner may paste into a shell.
export const shellWord = (value: string) =>
  `'${value.replaceAll("'", `'\\''`)}'`;

const notOwner = (why: string) =>
  new CommandError(
    "project-not-owner",
    `You are not an owner of this Project Pod (${why}); only its owners read and change its members.`,
  );

function checkedWebId(value: string): string {
  try {
    return webId(value);
  } catch {
    throw new CommandError(
      "usage",
      "That is not a WebID kp reads: an https address (http only on this machine), without a character no IRI may hold.",
      2,
    );
  }
}

const isWebId = (value: string): boolean => {
  try {
    return webId(value) === value;
  } catch {
    return false;
  }
};

async function ownAcl(
  ctx: ProjectContext,
  resource: string,
  state: Pick<ProjectState, "unwritable" | "reported">,
): Promise<ReadAcl | null> {
  const got = await readAcl(ctx.fetch, resource);
  if (got.status === "ok")
    return { resource, url: got.url, quads: got.quads, etag: got.etag };
  state.unwritable.push(resource);
  state.reported.push(
    got.status === "none"
      ? `${resource} has no ACL of its own; nothing is written into one (ADR-0079, Limits).`
      : `The ACL of ${resource} cannot be read (${got.status}).`,
  );
  return null;
}

async function members(ctx: ProjectContext, folder: string): Promise<string[]> {
  const listed = await list(ctx.fetch, folder);
  if (listed.status === "not-found") return [];
  if (listed.status !== "ok" || listed.dropped.length > 0)
    throw new CommandError(
      listed.status === "unreachable" ? "server-unreachable" : "failed",
      `${folder} cannot be listed (${listed.status}${listed.status === "ok" ? ": it names addresses outside it" : ""}); nothing was changed.`,
    );
  return listed.members;
}

/**
 * Reads the root ACL, checks that the person is an owner, and reads
 * every ACL a command may write and every shared group document.
 */
export async function readProject(ctx: ProjectContext): Promise<ProjectState> {
  const root = ctx.project;
  const kp = projectKp(root);
  const rootRead = await readAcl(ctx.fetch, root);
  if (rootRead.status === "unreachable")
    throw new CommandError(
      "server-unreachable",
      `${root} cannot be reached; nothing was changed.`,
    );
  if (rootRead.status !== "ok")
    throw notOwner(`its root ACL cannot be read: ${rootRead.status}`);
  const owners = agentsIn(rootRead.quads, blockSubject(rootRead.url, "owners"));
  if (!owners.includes(ctx.person))
    throw notOwner("your WebID is not in #owners of its root ACL");
  const found = { unwritable: [] as string[], reported: [] as string[] };
  const folders: ReadAcl[] = [];
  for (const folder of [kp, `${kp}memory/`, `${kp}groups/`]) {
    const got = await ownAcl(ctx, folder, found);
    if (got !== null) folders.push(got);
  }
  const containers: ReadAcl[] = [];
  for (const member of await members(ctx, `${kp}memory/`)) {
    if (!member.endsWith("/")) continue;
    const got = await ownAcl(ctx, member, found);
    if (got !== null) containers.push(got);
  }
  const groups: ProjectGroup[] = [];
  for (const member of await members(ctx, `${kp}groups/`)) {
    const file = member.slice(`${kp}groups/`.length);
    if (!file.endsWith(".ttl")) continue;
    const id = file.slice(0, -".ttl".length);
    if (!isTopicIdentifier(id)) continue;
    groups.push({
      id,
      doc: member,
      iri: `${member}#group`,
      read: await readGroupAt(ctx.fetch, member, id),
      acl: await ownAcl(ctx, member, found),
    });
  }
  return {
    root,
    kp,
    rootAcl: {
      resource: root,
      url: rootRead.url,
      quads: rootRead.quads,
      etag: rootRead.etag,
    },
    owners,
    folders,
    containers,
    groups,
    ...found,
  };
}

// Run, step 1: an owner of the root ACL missing from another ACL, or a
// WebID in another ACL's owner block that the root ACL does not name.
function ownerMismatches(state: ProjectState): string[] {
  const owners = new Set(state.owners);
  const found: string[] = [];
  const check = (a: ReadAcl, fragment: string) => {
    const named = agentsIn(a.quads, blockSubject(a.url, fragment));
    for (const w of named)
      if (!owners.has(w))
        found.push(
          `${printable(w)} is in #${fragment} of ${a.url} but not an owner of the Project Pod: a removal not in effect.`,
        );
    for (const w of owners)
      if (!named.includes(w))
        found.push(
          `The owner ${printable(w)} is missing from #${fragment} of ${a.url}: an addition not in effect.`,
        );
  };
  for (const a of [...state.folders, ...state.containers]) check(a, "owners");
  for (const g of state.groups) if (g.acl !== null) check(g.acl, "pod-owners");
  return found;
}

const quadKey = (q: Quad) =>
  `${q.subject.termType}:${q.subject.value} ${q.predicate.value} ${q.object.termType}:${q.object.value}`;
const sameQuads = (a: Quad[], b: Quad[]) => {
  const x = a.map(quadKey).sort();
  const y = b.map(quadKey).sort();
  return x.length === y.length && x.every((k, i) => k === y[i]);
};

type Rewrite =
  | { status: "written" | "unchanged" }
  | { status: "not-in-effect"; reason: string };

/**
 * Rewrites an ACL with `change`, on the version read; when it changed
 * since, it is read again and the change applied to what is there now.
 * `change` may throw to refuse, on the version it sees.
 */
export async function rewriteAcl(
  fetchFn: typeof fetch,
  start: ReadAcl,
  change: (quads: Quad[], url: string) => Quad[],
  writer?: string,
): Promise<Rewrite> {
  let current = start;
  for (let attempt = 0; attempt < 3; attempt++) {
    const next = change(current.quads, current.url);
    if (sameQuads(next, current.quads)) return { status: "unchanged" };
    // An owner who removes themselves cannot read back what they wrote.
    const losesControl =
      writer !== undefined &&
      controllers(current.quads).includes(writer) &&
      !controllers(next).includes(writer);
    const written = await writeAcl(
      fetchFn,
      current.url,
      next,
      { etag: current.etag },
      { losesControl },
    );
    if (written.status === "written") return { status: "written" };
    if (written.status !== "changed-elsewhere")
      return { status: "not-in-effect", reason: written.status };
    const again = await readAcl(fetchFn, current.resource);
    if (again.status !== "ok")
      return { status: "not-in-effect", reason: again.status };
    current = {
      resource: current.resource,
      url: again.url,
      quads: again.quads,
      etag: again.etag,
    };
  }
  return { status: "not-in-effect", reason: "changed-elsewhere" };
}

// The blocks of a memory container (specification "A memory
// container"): their modes, and whether the items inherit them.
const containerBlocks: Record<string, { modes: string[]; inherited: boolean }> =
  {
    owners: { modes: ["Read", "Control"], inherited: true },
    "contributors-read": { modes: ["Read"], inherited: true },
    "contributors-append": { modes: ["Append"], inherited: false },
    readers: { modes: ["Read"], inherited: true },
  };

/** The ACL with `agents` in the block, which is made if it is missing. */
export function intoBlock(quads: Quad[], url: string, spec: BlockSpec): Quad[] {
  const subject = blockSubject(url, spec.fragment);
  return hasBlock(quads, subject)
    ? withAgents(quads, subject, spec.agents)
    : [...quads, ...blockQuads(url, spec)];
}

/** The ACL with `agents` out of the block; an empty `#readers` goes. */
export function outOfBlock(
  quads: Quad[],
  url: string,
  fragment: string,
  agents: readonly string[],
): Quad[] {
  const subject = blockSubject(url, fragment);
  const left = withoutAgents(quads, subject, agents);
  return fragment === "readers" && agentsIn(left, subject).length === 0
    ? left.filter((q) => q.subject.value !== subject)
    : left;
}

const intoContainer = (
  quads: Quad[],
  a: ReadAcl,
  url: string,
  fragment: string,
  agents: string[],
) =>
  intoBlock(quads, url, {
    fragment,
    agents,
    resource: a.resource,
    ...(containerBlocks[fragment] ?? { modes: ["Read"], inherited: true }),
  });

/** The level of a person in one container, from their own WebID. */
export function levelIn(a: ReadAcl, person: string): ProjectLevel | null {
  const has = (fragment: string) =>
    agentsIn(a.quads, blockSubject(a.url, fragment)).includes(person);
  if (has("owners")) return "owner";
  if (has("contributors-append")) return "contributor";
  if (has("readers")) return "reader";
  return null;
}

/** Those of `ids` that a member block of this container names. */
const inContainer = (quads: Quad[], url: string, ids: string[]) =>
  ids.filter((w) =>
    memberFragments.some((f) =>
      agentsIn(quads, blockSubject(url, f)).includes(w),
    ),
  );

/** Every WebID in the owner block or a member block of this container. */
const inAnyBlock = (quads: Quad[], url: string) =>
  new Set(
    ["owners", ...memberFragments].flatMap((f) =>
      agentsIn(quads, blockSubject(url, f)),
    ),
  );

/**
 * Follows a change that gives a person and their agents a level through
 * the containers. An ACL that changed since it was read is changed again
 * on its new version: who another owner took out meanwhile must not come
 * back by that. Who was seen to be gone in one container gets nothing in
 * any later one, and with the person nobody does; taking away goes on.
 */
function givingLevel(
  ctx: ProjectContext,
  state: ProjectState,
  person: string,
  ids: string[],
  gone = false,
) {
  const out = new Set<string>(gone ? [person] : []);
  const unsure: string[] = [];
  // Those that name the person first, then those that name an agent: a
  // removal shows only where someone was named.
  const order = (a: ReadAcl) => {
    const named = inAnyBlock(a.quads, a.url);
    return named.has(person) ? 0 : ids.some((w) => named.has(w)) ? 1 : 2;
  };
  const containers = [...state.containers].sort((a, b) => order(a) - order(b));
  const seen = (a: ReadAcl, quads: Quad[], url: string) => {
    const before = inAnyBlock(a.quads, a.url);
    const now = inAnyBlock(quads, url);
    for (const w of ids)
      if (before.has(w) && !now.has(w)) {
        out.add(w);
        // Where the person was not named, their agent stands for them.
        if (!before.has(person)) out.add(person);
      }
  };
  return {
    containers,
    /**
     * Before a container that did not name the person: whether one that
     * did still does. That one may have needed no change, or was written
     * before the removal, so its write showed nothing.
     */
    look: async (a: ReadAcl) => {
      const [first] = containers;
      if (first === undefined || first === a) return;
      if (order(a) === 0 || order(first) === 2 || out.has(person)) return;
      const got = await readAcl(ctx.fetch, first.resource);
      if (got.status === "ok") seen(first, got.quads, got.url);
      else {
        out.add(person);
        unsure.push(
          `${first.resource} could not be read again (${got.status}), so it is not known whether ${printable(person)} is still a member: they were given no level in ${a.resource}`,
        );
      }
    },
    /** Who of `give` may be given the level on this version. */
    still: (a: ReadAcl, quads: Quad[], url: string, give: string[]) => {
      seen(a, quads, url);
      return out.has(person) ? [] : give.filter((w) => !out.has(w));
    },
    notGiven: () =>
      unsure.length > 0
        ? unsure
        : [...out].map(
            (w) =>
              `${printable(w)} was taken out by another owner while this ran and was given no level after that; run this again only if they are to come back`,
          ),
  };
}

/** What the public document of an IRI states about it. */
interface PublicDoc {
  readable: boolean;
  /** Whom it acts for (`prov:actedOnBehalfOf`): an agent document. */
  actsFor: string[];
  /** The default agents it names (`kp:defaultAgent`): a profile. */
  defaultAgents: string[];
}

// Read without sign-in, at most 5 seconds and 64 KiB (specification 1.3).
async function docOf(
  ctx: ProjectContext,
  cache: Map<string, PublicDoc>,
  iri: string,
): Promise<PublicDoc> {
  const known = cache.get(iri);
  if (known !== undefined) return known;
  const doc = iri.replace(/#.*$/, "");
  let found: PublicDoc = { readable: false, actsFor: [], defaultAgents: [] };
  try {
    const got = await read(ctx.publicFetch, doc, {
      accept: turtleType,
      timeoutMs: 5_000,
      maxBytes: 64 * 1024,
    });
    if (got.status === "ok" && got.contentType.includes(turtleType)) {
      const quads = new Parser({ baseIRI: doc }).parse(got.body);
      const objects = (predicate: string) => [
        ...new Set(
          quads
            .filter(
              (q) =>
                q.subject.value === iri &&
                q.predicate.value === predicate &&
                q.object.termType === "NamedNode",
            )
            .map((q) => q.object.value),
        ),
      ];
      found = {
        readable: true,
        actsFor: objects(actedOnBehalfOf),
        defaultAgents: objects(`${kpNs}defaultAgent`),
      };
    }
  } catch {
    // Not Turtle, or an address nothing can be fetched from: an ACL can
    // name anything, and none of it may stop a command half-way.
  }
  cache.set(iri, found);
  return found;
}

const memberFragments = ["contributors-read", "contributors-append", "readers"];

/** Every WebID in the member blocks of the containers. */
function memberWebIds(state: ProjectState): Set<string> {
  const named = new Set<string>();
  for (const a of state.containers)
    for (const f of memberFragments)
      for (const w of agentsIn(a.quads, blockSubject(a.url, f))) named.add(w);
  return named;
}

/**
 * A person's agents in the member blocks, checked both ways as for a
 * contact (specification 1.3): `tied` are named by the person's profile
 * as default agent and name the person back in their agent document;
 * `loose` name the person in their agent document only, which the
 * member could have written alone, so they leave with the person but are
 * never moved to a level or kept; `unclear` have a document that cannot
 * be read, or are named by the profile only, so it is not known whose
 * they are and they stay where they are; `unchecked` name the person,
 * whose profile cannot be read: they leave with the person and are
 * lowered with them, but are never raised. A WebID is never taken out
 * because the person's profile names it: a profile could name anyone,
 * another member's own WebID among them.
 */
async function agentsOf(
  ctx: ProjectContext,
  state: ProjectState,
  person: string,
  cache: Map<string, PublicDoc>,
): Promise<{
  tied: string[];
  loose: string[];
  unclear: string[];
  unchecked: string[];
}> {
  const profile = await docOf(ctx, cache, person);
  const unchecked: string[] = [];
  const tied: string[] = [];
  const loose: string[] = [];
  const unclear: string[] = [];
  for (const w of memberWebIds(state)) {
    if (w === person || state.owners.includes(w)) continue;
    const doc = await docOf(ctx, cache, w);
    const claims = doc.actsFor.length === 1 && doc.actsFor[0] === person;
    const named = profile.defaultAgents.includes(w);
    // Not written as a WebID it grants nobody anything (the server
    // compares exactly) and can be written into no block: only out.
    if (!isWebId(w) && doc.actsFor.includes(person)) loose.push(w);
    else if (claims && named) tied.push(w);
    else if (doc.actsFor.includes(person))
      (profile.readable ? loose : unchecked).push(w);
    else if (!doc.readable || named) unclear.push(w);
  }
  return { tied, loose, unclear, unchecked };
}

const uncheckedOf = (
  state: ProjectState,
  person: string,
  unchecked: string[],
  level: string,
) =>
  unchecked.map(
    (w) =>
      `${printable(w)} names ${printable(person)} in its agent document, but their profile cannot be read; it was ${level === "reader" ? "made a reader with them" : "left in place"}. Run kp project member level ${shellWord(person)} --level ${level} --project ${shellWord(state.root)} once it can`,
  );

/**
 * Whether a WebID the root ACL does not name as an owner still is in the
 * owner block of another ACL: an owner's removal not in effect. Only
 * `kp project owner remove` takes that `acl:Control` away.
 */
const leftoverOwner = (state: ProjectState, person: string): boolean =>
  !state.owners.includes(person) &&
  ([...state.folders, ...state.containers].some((a) =>
    agentsIn(a.quads, blockSubject(a.url, "owners")).includes(person),
  ) ||
    state.groups.some(
      (g) =>
        g.acl !== null &&
        agentsIn(g.acl.quads, blockSubject(g.acl.url, "pod-owners")).includes(
          person,
        ),
    ));

// Unknown as far as could be read: what could not be is named, so that
// a removal run again is not taken for complete.
export const unknownMember = (
  state: ProjectState,
  text: string,
  unclear: string[] = [],
) =>
  new CommandError(
    "project-member-unknown",
    [
      text,
      ...(state.unwritable.length === 0
        ? []
        : [
            `These have no ACL that can be read, so they may still give access: ${state.unwritable.join(", ")}.`,
          ]),
      ...unclear.map((line) => `Also, ${line}.`),
    ].join(" "),
  );

const finishRemoval = (
  state: ProjectState,
  person: string,
  code: "project-member-exists" | "project-member-owner",
) =>
  new CommandError(
    code,
    `${printable(person)} was an owner of this Project Pod, and the removal is not in effect everywhere yet. Complete it with kp project owner remove ${shellWord(person)} --project ${shellWord(state.root)} (with --keep-as to keep a level).`,
  );

const looseOf = (person: string, loose: string[]) =>
  loose.map(
    (w) =>
      `${printable(w)} names ${printable(person)} in its agent document, but their profile does not name it back, or it is not written as a WebID: it was taken out and given no level`,
  );

// The blocks of a group in one container: by `rdfs:seeAlso`, never by
// the fragment (specification "A memory container").
export function groupBlocks(
  a: ReadAcl,
  iri: string,
): { subject: string; append: boolean }[] {
  return a.quads
    .filter((q) => q.predicate.value === seeAlso && q.object.value === iri)
    .map((q) => q.subject.value)
    .map((subject) => ({
      subject,
      append: a.quads.some(
        (q) =>
          q.subject.value === subject &&
          q.predicate.value === acl("mode") &&
          q.object.value === acl("Append"),
      ),
    }));
}

/** Every IRI the containers' group blocks name by `rdfs:seeAlso`. */
function namedGroups(state: ProjectState): Set<string> {
  const named = new Set<string>();
  for (const a of state.containers)
    for (const q of a.quads)
      if (q.predicate.value === seeAlso) named.add(q.object.value);
  return named;
}

/** The addition of a person to a group of this Project Pod. */
interface Addition {
  group: ProjectGroup;
  person: string;
  ids: string[];
  containers: string[];
}

/** An addition to a group that stopped and was left as it is. */
export interface OpenAddition {
  group: string;
  person: string;
  containers: string[];
}

/** What steps 2 to 4 of the run did, for the command that follows. */
interface GroupSteps {
  wrote: boolean;
  notInEffect: string[];
  open: OpenAddition[];
  /**
   * Who was answered no, as `<group IRI> <WebID>`: the group document
   * still lists them when its write failed.
   */
  declined: Set<string>;
}

/** What the run before a command leaves out or does not ask. */
export interface PrepareOptions {
  /** The member the command adds or takes out, or its whole group. */
  except?: { group: string; person?: string };
  /**
   * A command that only takes away: an addition that stopped is reported
   * and left open, so that no question holds up a removal.
   */
  removal?: boolean | ((state: ProjectState) => boolean);
}

/**
 * Run, steps 2 to 4, for the groups of this Project Pod: a WebID a
 * group document no longer lists leaves every block of the group
 * without a question; an addition that stopped is asked again. A group
 * block naming any other document is reported and left as it is: a
 * group of an organisation Pod is a member only from task P.12 on, and
 * anything else is a change made by hand. True when it wrote anything.
 * Before a command that only takes away nothing is asked: the additions
 * are reported and returned as open.
 */
async function groupSteps(
  ctx: ProjectContext,
  state: ProjectState,
  questions: ProjectQuestions,
  { except, removal }: PrepareOptions,
): Promise<GroupSteps> {
  const notInEffect: string[] = [];
  // Reported at once, so that it is said also when the command then ends
  // with an error.
  const missing = (line: string) => {
    notInEffect.push(line);
    ctx.report(`Not in effect: ${line}`);
  };
  const local = new Map(state.groups.map((g) => [g.iri, g]));
  for (const iri of namedGroups(state)) {
    const g = local.get(iri);
    if (g === undefined)
      state.reported.push(
        `A block names ${printable(iri)}, which is no group of this Project Pod; it is left as it is (a group of an organisation Pod comes with task P.12, anything else is a change made by hand).`,
      );
    else if (g.read.status !== "ok")
      state.reported.push(
        `The group document ${g.doc} ${g.read.status === "none" ? "is gone" : g.read.status === "invalid" ? "is not in the form of a group" : `cannot be read (${g.read.status})`}; its blocks are left as they are.`,
      );
  }
  let wrote = false;
  // Step 3: removals, without asking.
  for (const a of state.containers) {
    const result = await rewriteAcl(ctx.fetch, a, (quads) => {
      let next = quads;
      for (const g of state.groups) {
        if (g.read.status !== "ok") continue;
        const listed = new Set(g.read.group.members);
        for (const b of groupBlocks({ ...a, quads }, g.iri)) {
          const leaving = agentsIn(next, b.subject).filter(
            (w) => !listed.has(w),
          );
          next = withoutAgents(next, b.subject, leaving);
        }
      }
      return next;
    });
    if (result.status === "written") wrote = true;
    if (result.status === "not-in-effect")
      missing(`${a.url}: a removal from a group (${result.reason})`);
  }
  // Step 4: additions that stopped, asked again (ADR-0042).
  const additions: Addition[] = [];
  for (const g of state.groups) {
    if (g.read.status !== "ok") continue;
    const doc = g.read.group;
    for (const person of peopleOf(doc)) {
      if (
        except !== undefined &&
        except.group === g.id &&
        (except.person === undefined || except.person === person)
      )
        continue;
      const ids = tiedTo(doc, person);
      const containers = state.containers
        .filter((a) =>
          groupBlocks(a, g.iri).some((b) => {
            const named = agentsIn(a.quads, b.subject);
            return ids.some((w) => !named.includes(w));
          }),
        )
        .map((a) => a.resource);
      if (containers.length > 0)
        additions.push({ group: g, person, ids, containers });
    }
  }
  const only =
    typeof removal === "function" ? removal(state) : removal === true;
  const open: OpenAddition[] = [];
  const declined = new Set<string>();
  for (const add of additions) {
    const line = `The addition of ${printable(add.person)} to ${add.group.id} is not in effect in ${add.containers.join(", ")}. Complete it, or take them out of the group:\n  kp project group member add ${add.group.id} ${shellWord(add.person)} --project ${shellWord(state.root)} --every-role --confirm-default-agent ${shellWord(add.ids.find((w) => w !== add.person) ?? "<agent>")}\n  kp project group member remove ${add.group.id} ${shellWord(add.person)} --project ${shellWord(state.root)}`;
    const named = {
      group: add.group.id,
      person: add.person,
      containers: add.containers,
    };
    if (only) {
      state.reported.push(line);
      open.push(named);
      continue;
    }
    if (questions.ask === undefined)
      throw new CommandError("decision-needed", line, 2, named);
    const yes = await questions.ask(add.group.id, add.person, add.containers);
    const done = yes
      ? await writeGroupMember(ctx, state, add.group, add.ids)
      : await takeOutOfGroup(ctx, state, add.group, add.person);
    if (!yes) for (const w of add.ids) declined.add(`${add.group.iri} ${w}`);
    done.forEach(missing);
    wrote = true;
  }
  return { wrote, notInEffect, open, declined };
}

/**
 * Writes a group member's WebIDs into every block of the group, in
 * every container: the read block before the append block, each
 * container in one write. Returns what is not in effect.
 */
export async function writeGroupMember(
  ctx: ProjectContext,
  state: ProjectState,
  group: ProjectGroup,
  ids: string[],
): Promise<string[]> {
  const notInEffect: string[] = [];
  for (const a of state.containers) {
    const result = await rewriteAcl(ctx.fetch, a, (quads, url) => {
      let next = quads;
      const blocks = groupBlocks({ ...a, url, quads }, group.iri).sort(
        (x, y) => Number(x.append) - Number(y.append),
      );
      for (const b of blocks) next = withAgents(next, b.subject, ids);
      return next;
    });
    if (result.status === "not-in-effect")
      notInEffect.push(`${a.resource} (${result.reason})`);
  }
  return notInEffect.map((w) => `the group ${group.id} in ${w}`);
}

/**
 * Takes a person out of a group of this Project Pod: out of every block
 * of the group first, then out of the group document, so that a stop
 * leaves too few readers, never too many.
 */
export async function takeOutOfGroup(
  ctx: ProjectContext,
  state: ProjectState,
  group: ProjectGroup,
  person: string,
): Promise<string[]> {
  if (group.read.status !== "ok")
    return [`the group ${group.id}: ${group.read.status}`];
  const ids = tiedTo(group.read.group, person);
  const notInEffect: string[] = [];
  for (const a of state.containers) {
    const result = await rewriteAcl(ctx.fetch, a, (quads, url) => {
      let next = quads;
      for (const b of groupBlocks({ ...a, url, quads }, group.iri))
        next = withoutAgents(next, b.subject, ids);
      return next;
    });
    if (result.status === "not-in-effect")
      notInEffect.push(
        `the group ${group.id} in ${a.resource} (${result.reason})`,
      );
  }
  // The document only once no block that could be read names them.
  if (notInEffect.length > 0) return notInEffect;
  // Read again: an earlier write of this run may have changed it.
  const fresh = await readGroupAt(ctx.fetch, group.doc, group.id);
  group.read = fresh;
  if (fresh.status !== "ok") {
    notInEffect.push(`the group document ${group.doc} (${fresh.status})`);
    return notInEffect;
  }
  if (fresh.group.members.some((m) => ids.includes(m))) {
    const written = await writeGroupAt(
      ctx.fetch,
      group.doc,
      withoutMember(fresh.group, person),
      fresh.etag === null ? "none" : { etag: fresh.etag },
    );
    if (written.status !== "written")
      notInEffect.push(`the group document ${group.doc} (${written.status})`);
    else group.read = await readGroupAt(ctx.fetch, group.doc, group.id);
  }
  return notInEffect;
}

/**
 * Steps 1 to 4 of the run, before a command changes anything: reads
 * the Project Pod, carries removals out of groups over, asks about
 * additions that stopped, and reports what it leaves as it is.
 */
export async function prepareProject(
  ctx: ProjectContext,
  questions: ProjectQuestions = {},
  options: PrepareOptions = {},
): Promise<{ state: ProjectState } & Omit<GroupSteps, "wrote">> {
  let state = await readProject(ctx);
  const steps = await groupSteps(ctx, state, questions, options);
  const reported = state.reported;
  if (steps.wrote) state = await readProject(ctx);
  state.reported = [
    ...new Set([...reported, ...state.reported, ...ownerMismatches(state)]),
  ];
  for (const line of state.reported) ctx.report(line);
  return {
    state,
    notInEffect: steps.notInEffect,
    open: steps.open,
    declined: steps.declined,
  };
}

/**
 * The result of a command that only takes away, with the additions it
 * left open: exit 3, though the command's own change is in effect.
 */
export function withOpen(
  done: CommandResult,
  open: OpenAddition[],
): CommandResult {
  return {
    result: { ...done.result, openAdditions: open },
    exit: open.length > 0 ? 3 : done.exit,
  };
}

function finished(
  status: string,
  fields: Record<string, unknown>,
  notInEffect: string[],
  reported: string[],
): CommandResult {
  return {
    result: { status, ...fields, notInEffect, reported },
    exit: notInEffect.length > 0 ? 3 : 0,
  };
}

const notInEffectOf = (state: ProjectState) =>
  state.unwritable.map((r) => `${r} (no ACL that can be written)`);

/** `--role` is refused, and one of `--every-role` and `--role` is given. */
export function checkProjectRole(options: {
  everyRole: boolean;
  role?: string;
}): void {
  if (options.role !== undefined)
    throw new CommandError(
      "role-agents-later",
      "Membership for a role agent comes after the prototype; use --every-role.",
    );
  if (!options.everyRole)
    throw new CommandError(
      "usage",
      "Give --every-role: the person's WebID and confirmed default agent (role agents come after the prototype).",
      2,
    );
}

function checkMemberLevel(level: string): "contributor" | "reader" {
  if (level === "contributor" || level === "reader") return level;
  throw new CommandError(
    "project-level-invalid",
    level === "owner"
      ? "An owner is made with kp project owner add; a member's level is contributor or reader."
      : "A level is owner, contributor or reader.",
    2,
  );
}

/** `kp project show`: owners, individual members, groups. */
export async function projectShow(
  ctx: ProjectContext,
  questions: ProjectQuestions = {},
): Promise<CommandResult> {
  const { state, notInEffect } = await prepareProject(ctx, questions);
  const late = (line: string) => {
    state.reported.push(line);
    ctx.report(line);
  };
  const cache = new Map<string, PublicDoc>();
  const people = new Map<
    string,
    { levels: Set<ProjectLevel>; agents: string[] }
  >();
  const agents: [string, string][] = [];
  for (const w of memberWebIds(state)) {
    if (state.owners.includes(w)) {
      people.set(w, { levels: new Set(), agents: [] });
      continue;
    }
    const doc = await docOf(ctx, cache, w);
    const [actsFor] = doc.actsFor;
    // A WebID whose person is not known is listed as an individual
    // member, so that the owner sees every WebID that holds a level.
    if (!doc.readable) {
      late(
        `The document of ${printable(w)} cannot be read, so it is not known whose agent it is.`,
      );
      people.set(w, { levels: new Set(), agents: [] });
    } else if (actsFor === undefined)
      people.set(w, { levels: new Set(), agents: [] });
    else if (
      doc.actsFor.length === 1 &&
      mayAskFor(actsFor, w) &&
      (await docOf(ctx, cache, actsFor)).defaultAgents.includes(w)
    )
      agents.push([w, actsFor]);
    else {
      late(
        `${printable(w)} says it acts for ${doc.actsFor.map(printable).join(", ")}, but no profile names it back as default agent: whose it is, is not known.`,
      );
      people.set(w, { levels: new Set(), agents: [] });
    }
  }
  for (const [agent, person] of agents) {
    const p = people.get(person);
    if (p !== undefined) p.agents.push(agent);
    else {
      // The agent of someone who holds no level: listed on its own.
      late(
        `${printable(agent)} is the agent of ${printable(person)}, who holds no level of their own.`,
      );
      people.set(agent, { levels: new Set(), agents: [] });
    }
  }
  // A change of level that did not reach an agent shows here only: the
  // level listed is the person's own.
  for (const [agent, person] of agents)
    for (const a of state.containers) {
      const level = levelIn(a, agent);
      const own = levelIn(a, person);
      if (
        people.has(person) &&
        level !== null &&
        level !== own &&
        !state.owners.includes(person)
      )
        late(
          `${printable(agent)} is a ${level} in ${a.resource}, but ${printable(person)}, whose agent it is, is ${own === null ? "no member" : `a ${own}`} there: a change not in effect. Set both with kp project member level ${shellWord(person)} --level <level> --project ${shellWord(state.root)}.`,
        );
    }
  const order: ProjectLevel[] = ["owner", "contributor", "reader"];
  const individual = [...people.entries()]
    .filter(([person]) => !state.owners.includes(person))
    .map(([person, p]) => {
      for (const a of state.containers) {
        const level = levelIn(a, person);
        if (level !== null) p.levels.add(level);
      }
      const levels = order.filter((l) => p.levels.has(l));
      if (levels.length > 1)
        late(
          `${printable(person)} is ${levels.join(" in one container and ")} in another: a change not in effect.`,
        );
      return { person, level: levels[0] ?? null, agents: p.agents.sort() };
    })
    .sort((x, y) => x.person.localeCompare(y.person));
  const groups = state.groups.map((g) => {
    const blocks = state.containers.flatMap((a) => groupBlocks(a, g.iri));
    return {
      id: g.id,
      group: g.iri,
      name: g.read.status === "ok" ? g.read.group.name : null,
      level:
        blocks.length === 0
          ? null
          : blocks.some((b) => b.append)
            ? "contributor"
            : "reader",
      members: g.read.status === "ok" ? peopleOf(g.read.group) : [],
      ...(g.read.status === "ok" ? {} : { problem: g.read.status }),
    };
  });
  return finished(
    "shown",
    {
      project: state.root,
      owners: state.owners,
      // The agents of owners, which hold contributor rights, are shown.
      ownerAgents: state.owners.map((person) => ({
        person,
        agents: (people.get(person)?.agents ?? []).sort(),
      })),
      members: individual,
      groups,
      containers: state.containers.map((a) => a.resource),
    },
    [...notInEffect, ...notInEffectOf(state)],
    state.reported,
  );
}

/**
 * `kp project owner add`: the person's own WebID into `#owners` of the
 * root ACL first, then of the folders' and every container's ACL and
 * into `#pod-owners` of every group document; their WebIDs into the
 * contributor blocks of every container, and out of `#readers`.
 */
export async function projectOwnerAdd(
  ctx: ProjectContext,
  who: ConfirmedPerson,
  options: { everyRole: boolean; role?: string },
  questions: ProjectQuestions = {},
): Promise<CommandResult> {
  checkProjectRole(options);
  const person = checkedWebId(who.person);
  const agent = checkedWebId(who.agent);
  const { state, notInEffect } = await prepareProject(ctx, questions);
  const ids = [person, agent];
  const root = await rewriteAcl(ctx.fetch, state.rootAcl, (quads, url) =>
    intoBlock(quads, url, {
      fragment: "owners",
      agents: [person],
      modes: ["Read", "Control"],
      resource: state.root,
      inherited: true,
    }),
  );
  if (root.status === "not-in-effect")
    return finished(
      "not-in-effect",
      { person },
      [
        ...notInEffect,
        `${state.rootAcl.url} (${root.reason}); nothing else was changed`,
      ],
      state.reported,
    );
  const missing = [...notInEffect, ...notInEffectOf(state)];
  const note = (resource: string, r: Rewrite) => {
    if (r.status === "not-in-effect") missing.push(`${resource} (${r.reason})`);
  };
  for (const f of state.folders)
    note(
      f.resource,
      await rewriteAcl(ctx.fetch, f, (quads, url) =>
        intoBlock(quads, url, {
          fragment: "owners",
          agents: [person],
          modes: f.resource.endsWith("/groups/")
            ? ["Read", "Write", "Control"]
            : ["Read", "Control"],
          resource: f.resource,
          inherited: true,
        }),
      ),
    );
  for (const a of state.containers)
    note(
      a.resource,
      await rewriteAcl(ctx.fetch, a, (quads, url) => {
        let next = intoContainer(quads, a, url, "owners", [person]);
        next = intoContainer(next, a, url, "contributors-read", ids);
        next = intoContainer(next, a, url, "contributors-append", ids);
        return outOfBlock(next, url, "readers", ids);
      }),
    );
  for (const g of state.groups)
    if (g.acl !== null) {
      const groupAcl = g.acl;
      note(
        g.doc,
        await rewriteAcl(ctx.fetch, groupAcl, (quads, url) =>
          intoBlock(quads, url, {
            fragment: "pod-owners",
            agents: [person],
            modes: ["Read", "Write", "Control"],
            resource: groupAcl.resource,
            inherited: false,
          }),
        ),
      );
    }
  return finished(
    "added",
    { person, agent, level: "owner" },
    missing,
    state.reported,
  );
}

/**
 * `kp project owner remove`: the last owner rule (specification
 * "Removing an owner, and the last owner"). The root ACL is written
 * first, on the version in which it counted more than one owner; on a
 * conflict it is read and counted again. Only after it was written are
 * the other ACLs rewritten.
 */
export async function projectOwnerRemove(
  ctx: ProjectContext,
  person: string,
  options: { keepAs?: string },
): Promise<CommandResult> {
  const target = checkedWebId(person);
  const keepAs =
    options.keepAs === undefined ? undefined : checkMemberLevel(options.keepAs);
  const { state, notInEffect, open } = await prepareProject(
    ctx,
    {},
    { removal: true },
  );
  if (!state.owners.includes(target) && !leftoverOwner(state, target))
    throw unknownMember(
      state,
      `${printable(target)} is not an owner of this Project Pod.`,
    );
  const lastOwner = () =>
    new CommandError(
      "project-last-owner",
      "That is the last owner of the Project Pod; add another owner first (ADR-0079).",
    );
  if (state.owners.length === 1 && state.owners[0] === target)
    throw lastOwner();
  // Another owner took them out of the root ACL while this ran.
  let gone = false;
  const root = await rewriteAcl(
    ctx.fetch,
    state.rootAcl,
    (quads, url) => {
      const subject = blockSubject(url, "owners");
      const owners = agentsIn(quads, subject);
      gone = state.owners.includes(target) && !owners.includes(target);
      if (!owners.includes(target)) return quads;
      if (owners.length <= 1) throw lastOwner();
      return withoutAgents(quads, subject, [target]);
    },
    ctx.person,
  );
  if (root.status === "not-in-effect") {
    if (root.reason === "forbidden" || root.reason === "unauthorized")
      throw notOwner(
        "another owner took you out while this ran; nothing else was changed",
      );
    return withOpen(
      finished(
        "not-in-effect",
        { person: target },
        [
          ...notInEffect,
          `${state.rootAcl.url} (${root.reason}); nothing else was changed`,
        ],
        state.reported,
      ),
      open,
    );
  }
  const missing = [...notInEffect, ...notInEffectOf(state)];
  const note = (resource: string, r: Rewrite) => {
    if (r.status === "not-in-effect") missing.push(`${resource} (${r.reason})`);
  };
  const { tied, loose, unclear, unchecked } = await agentsOf(
    ctx,
    state,
    target,
    new Map(),
  );
  missing.push(...unclearOf(unclear));
  if (keepAs !== undefined)
    missing.push(
      ...looseOf(target, loose),
      ...uncheckedOf(state, target, unchecked, keepAs),
    );
  else for (const line of looseOf(target, loose)) ctx.report(line);
  const kept = [target, ...tied];
  const leaving = [
    ...kept,
    ...loose,
    ...(keepAs === "contributor" ? [] : unchecked),
  ];
  if (keepAs !== undefined && tied.length > 0)
    ctx.report(
      `Kept as ${keepAs} with ${printable(target)}, as their agents: ${tied.map(printable).join(", ")}.`,
    );
  for (const f of state.folders)
    note(
      f.resource,
      await rewriteAcl(
        ctx.fetch,
        f,
        (quads, url) =>
          withoutAgents(quads, blockSubject(url, "owners"), [target]),
        ctx.person,
      ),
    );
  const giving = givingLevel(ctx, state, target, [...kept, ...unchecked], gone);
  for (const a of giving.containers) {
    if (keepAs !== undefined) await giving.look(a);
    note(
      a.resource,
      await rewriteAcl(
        ctx.fetch,
        a,
        (quads, url) => {
          let next = withoutAgents(quads, blockSubject(url, "owners"), [
            target,
          ]);
          for (const f of memberFragments)
            next = outOfBlock(next, url, f, leaving);
          if (keepAs === undefined) return next;
          const give = giving.still(a, quads, url, [
            ...kept,
            // Lowered without the profile, or a member could keep an
            // agent's rights by taking their own profile offline; but
            // into no container the agent was not in.
            ...(keepAs === "reader" ? inContainer(quads, url, unchecked) : []),
          ]);
          if (give.length === 0) return next;
          if (keepAs === "contributor") {
            next = intoContainer(next, a, url, "contributors-read", give);
            return intoContainer(next, a, url, "contributors-append", give);
          }
          return intoContainer(next, a, url, "readers", give);
        },
        ctx.person,
      ),
    );
  }
  if (keepAs !== undefined) missing.push(...giving.notGiven());
  for (const g of state.groups)
    if (g.acl !== null)
      note(
        g.doc,
        await rewriteAcl(
          ctx.fetch,
          g.acl,
          (quads, url) =>
            withoutAgents(quads, blockSubject(url, "pod-owners"), [target]),
          ctx.person,
        ),
      );
  return withOpen(
    finished(
      "removed",
      { person: target, keptAs: keepAs ?? null },
      missing,
      state.reported,
    ),
    open,
  );
}

/** Said by a command that adds to every container when there is none. */
export const noContainerYet = (who: "member" | "group") =>
  `The Project Pod has no memory container yet: nothing was written, and a container made later does not know this ${who} (#289, point 2).`;

/** The level a person holds individually in the containers, checked. */
function individualLevels(
  state: ProjectState,
  person: string,
): Set<ProjectLevel> {
  const levels = new Set<ProjectLevel>();
  for (const a of state.containers) {
    const level = levelIn(a, person);
    if (level !== null) levels.add(level);
  }
  return levels;
}

/**
 * `kp project member add`: an individual member at a level into every
 * memory container. A person who is an owner, or a member at another
 * level, is refused; a member at the same level is completed where the
 * addition stopped.
 */
export async function projectMemberAdd(
  ctx: ProjectContext,
  who: ConfirmedPerson,
  given: { level: string; everyRole: boolean; role?: string },
  questions: ProjectQuestions = {},
): Promise<CommandResult> {
  const level = checkMemberLevel(given.level);
  checkProjectRole(given);
  const person = checkedWebId(who.person);
  const agent = checkedWebId(who.agent);
  const { state, notInEffect } = await prepareProject(ctx, questions);
  if (state.owners.includes(person))
    throw new CommandError(
      "project-member-exists",
      `${printable(person)} is an owner of this Project Pod; take the owner level away with kp project owner remove --keep-as ${level}.`,
    );
  if (leftoverOwner(state, person))
    throw finishRemoval(state, person, "project-member-exists");
  const ids = [person, agent];
  // The agent too: one left at another level would keep it beside this.
  for (const w of ids) {
    if (state.owners.includes(w)) continue;
    const other = [...individualLevels(state, w)].find((l) => l !== level);
    if (other !== undefined)
      throw new CommandError(
        "project-member-exists",
        `${printable(w)} is ${other === "owner" ? "in #owners of a container" : `a ${other}`} already; change the level with kp project member level ${shellWord(person)} --level ${level} --project ${shellWord(state.root)}.`,
      );
  }
  const missing = [...notInEffect, ...notInEffectOf(state)];
  for (const a of state.containers) {
    const r = await rewriteAcl(ctx.fetch, a, (quads, url) =>
      level === "contributor"
        ? intoContainer(
            intoContainer(quads, a, url, "contributors-read", ids),
            a,
            url,
            "contributors-append",
            ids,
          )
        : intoContainer(quads, a, url, "readers", ids),
    );
    if (r.status === "not-in-effect")
      missing.push(`${a.resource} (${r.reason})`);
  }
  if (state.containers.length === 0) ctx.report(noContainerYet("member"));
  return finished(
    "added",
    { person, agent, level, containers: state.containers.length },
    missing,
    state.reported,
  );
}

async function individualMember(
  ctx: ProjectContext,
  state: ProjectState,
  person: string,
  removing: boolean,
): Promise<{
  moved: string[];
  /** Out with the person when the level changes. */
  gone: string[];
  unclear: string[];
  loose: string[];
  /** Out with the person only when they are removed. */
  unchecked: string[];
}> {
  if (state.owners.includes(person))
    throw new CommandError(
      "project-member-owner",
      `${printable(person)} is an owner of this Project Pod; use kp project owner remove (with --keep-as to keep a level).`,
    );
  if (leftoverOwner(state, person))
    throw finishRemoval(state, person, "project-member-owner");
  const { tied, loose, unclear, unchecked } = await agentsOf(
    ctx,
    state,
    person,
    new Map(),
  );
  // Any member block counts, `#contributors-read` alone included, so
  // that every WebID `show` lists can be moved or taken out.
  // A removal run again also takes out what the first run had to leave.
  const found = removing ? [...tied, ...loose, ...unchecked] : tied;
  if (!memberWebIds(state).has(person) && found.length === 0)
    throw unknownMember(
      state,
      `${printable(person)} is no individual member of this Project Pod.`,
      unclearOf(unclear),
    );
  const moved = [person, ...tied];
  // Every WebID moved besides the person is named (#289, point 17).
  if (tied.length > 0)
    ctx.report(
      `Moved with ${printable(person)}, as their agents: ${tied.map(printable).join(", ")}.`,
    );
  return {
    moved,
    gone: [...moved, ...loose],
    unclear: unclearOf(unclear),
    loose: looseOf(person, loose),
    unchecked,
  };
}

const unclearOf = (unclear: string[]) =>
  unclear.map(
    (w) =>
      `it is not known whether ${printable(w)} is their agent (its document cannot be read, or only their profile names it); it was left in place`,
  );

/** `kp project member level`: moves the member's WebIDs, one write per container. */
export async function projectMemberLevel(
  ctx: ProjectContext,
  person: string,
  given: { level: string },
  questions: ProjectQuestions = {},
): Promise<CommandResult> {
  const level = checkMemberLevel(given.level);
  const target = checkedWebId(person);
  // Lowering only takes away, so it is not held up by a question.
  const { state, notInEffect, open } = await prepareProject(ctx, questions, {
    removal: (now) =>
      level === "reader" && individualLevels(now, target).has("contributor"),
  });
  const member = await individualMember(ctx, state, target, false);
  const missing = [
    ...notInEffect,
    ...notInEffectOf(state),
    ...member.unclear,
    ...member.loose,
    ...uncheckedOf(state, target, member.unchecked, level),
  ];
  // As in projectOwnerRemove: lowered without the profile, never raised.
  const lowered = level === "reader" ? member.unchecked : [];
  const giving = givingLevel(ctx, state, target, [
    ...member.moved,
    ...member.unchecked,
  ]);
  for (const a of giving.containers) {
    await giving.look(a);
    const r = await rewriteAcl(ctx.fetch, a, (quads, url) => {
      const give = giving.still(a, quads, url, [
        ...member.moved,
        ...inContainer(quads, url, lowered),
      ]);
      // Out of every member block, then into those of the level: an
      // agent tied one way only stays out (fail closed).
      let next = quads;
      for (const f of memberFragments)
        next = outOfBlock(next, url, f, [...member.gone, ...lowered]);
      if (give.length === 0) return next;
      if (level === "reader")
        return intoContainer(next, a, url, "readers", give);
      next = intoContainer(next, a, url, "contributors-read", give);
      return intoContainer(next, a, url, "contributors-append", give);
    });
    if (r.status === "not-in-effect")
      missing.push(`${a.resource} (${r.reason})`);
  }
  missing.push(...giving.notGiven());
  return withOpen(
    finished("changed", { person: target, level }, missing, state.reported),
    open,
  );
}

/** `kp project member remove`: out of every member block of every container. */
export async function projectMemberRemove(
  ctx: ProjectContext,
  person: string,
): Promise<CommandResult> {
  const target = checkedWebId(person);
  const { state, notInEffect, open } = await prepareProject(
    ctx,
    {},
    { removal: true },
  );
  const member = await individualMember(ctx, state, target, true);
  const missing = [...notInEffect, ...notInEffectOf(state), ...member.unclear];
  for (const line of member.loose) ctx.report(line);
  const gone = [...member.gone, ...member.unchecked];
  for (const a of state.containers) {
    const r = await rewriteAcl(ctx.fetch, a, (quads, url) => {
      let next = quads;
      for (const f of memberFragments) next = outOfBlock(next, url, f, gone);
      return next;
    });
    if (r.status === "not-in-effect")
      missing.push(`${a.resource} (${r.reason})`);
  }
  return withOpen(
    finished("removed", { person: target }, missing, state.reported),
    open,
  );
}
