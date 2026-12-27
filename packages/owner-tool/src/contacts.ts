// The address book (task 4.1; ADR-0007; specification 1.2, "The address
// book"): the people the owner shares with, by handle, each with their
// WebID and the default agent the owner confirmed. A contact's profile
// and agent document are public and read without sign-in; the agent
// counts only when both sides name each other (specification 1.3,
// "Checking that an agent belongs to a person"). Adding a contact grants
// nothing: no ACL, no list (specification 1.5, `kp contact add`).
import {
  isTopicIdentifier,
  read,
  webId,
  write,
  type Refusal,
} from "@knowledge-pods/core";
import { DataFactory, Parser, Writer, type Quad } from "n3";
import { printable } from "./account.js";

const ns = {
  foaf: "http://xmlns.com/foaf/0.1/",
  pim: "http://www.w3.org/ns/pim/space#",
  kp: "https://knowledge-pods.example/vocab#",
  prov: "http://www.w3.org/ns/prov#",
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  vcard: "http://www.w3.org/2006/vcard/ns#",
};
const turtleType = "text/turtle";
const namedNode = (iri: string) => DataFactory.namedNode(iri);
// Three tries of a conditional write, as for the sharing record
// (specification 1.5, "Conditional writes").
const tries = 3;

/** One contact of the address book. */
export interface AddressBookEntry {
  /** The contact's handle: the characters of a topic identifier. */
  handle: string;
  /** The name the profile gave when the contact was entered, if any. */
  name: string | null;
  /** The person's WebID (ADR-0007). */
  person: string;
  /** The default agent the owner confirmed; null when none is. */
  defaultAgent: string | null;
}

export type ContactProfile =
  | {
      status: "ok";
      person: string;
      name: string | null;
      /** `vcard:organization-name`, shown under the person's name in the app. */
      organization: string | null;
      /** `vcard:role`, the person's role there (for example "Founder"). */
      role: string | null;
      defaultAgent: string;
      /**
       * The Pod root to propose for the source list: the profile's one
       * `pim:storage`, when its address follows the rule for a default
       * agent's and ends with a slash; null otherwise (specification 1.5).
       */
      storage: string | null;
    }
  /** The profile could not be read as Turtle, or redirected elsewhere. */
  | { status: "contact-profile-unreadable" }
  /** The profile names no default agent (specification 1.3). */
  | { status: "no-default-agent" }
  /**
   * The profile names more than one default agent, or one whose address
   * is not accepted (no WebID, plain http on another machine, or a
   * character a shell would read).
   */
  | { status: "default-agent-unclear" }
  /**
   * The agent's document does not name the person, or cannot be read.
   * `answered`: its server answered, with a document that names someone
   * else or with 404 or 410; false when it did not answer, too slowly,
   * with another status or with something other than Turtle.
   */
  | { status: "agent-not-theirs"; agent: string; answered: boolean };

export type AddressBookRead =
  | { status: "ok"; contacts: AddressBookEntry[]; etag: string | null }
  /** No address book: no contact was ever entered. */
  | { status: "none" }
  /** An address book not in the form of specification 1.2. */
  | { status: "invalid" }
  | Refusal;

export type AddContactResult =
  | { status: "added" }
  /** The person is in the address book already, with this agent. */
  | { status: "exists"; handle: string }
  /**
   * The person is in the address book with another default agent: a
   * replacement or removal (specification 1.5, "A changed default
   * agent"), which this run does not make.
   */
  | {
      status: "default-agent-changed";
      handle: string;
      confirmed: string | null;
    }
  /** Another person has this handle. */
  | { status: "handle-taken"; handle: string }
  | { status: "stopped"; reason: string };

const bookUrl = (kp: string) => `${kp}owner/contacts.ttl`;
const documentOf = (iri: string) => {
  const url = new URL(iri);
  url.hash = "";
  return url.href;
};

function parse(turtle: string, base: string): Quad[] | null {
  try {
    return new Parser({ baseIRI: base }).parse(turtle);
  } catch {
    return null;
  }
}

function isWebId(value: string): boolean {
  try {
    webId(value);
    return true;
  } catch {
    return false;
  }
}

// A public document is read for at most this long, and this much of it:
// a profile or an agent document is small, and a server that answers
// slowly or without end holds nothing up.
const documentTimeout = 5_000;
const documentBytes = 64 * 1024;

// A public document as Turtle, read without sign-in and without
// following a redirect; null when it cannot be.
async function publicTurtle(
  fetchFn: typeof fetch,
  iri: string,
): Promise<Quad[] | null> {
  const read = await publicRead(fetchFn, iri);
  return read === "gone" ? null : read;
}

// As `publicTurtle`, with "gone" for a server that answers 404 or 410.
async function publicRead(
  fetchFn: typeof fetch,
  iri: string,
): Promise<Quad[] | "gone" | null> {
  const url = documentOf(iri);
  try {
    const response = await fetchFn(url, {
      headers: { accept: turtleType },
      redirect: "manual",
      signal: AbortSignal.timeout(documentTimeout),
    });
    if (response.status === 404 || response.status === 410) {
      await response.body?.cancel();
      return "gone";
    }
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || response.body === null || !type.includes(turtleType)) {
      await response.body?.cancel();
      return null;
    }
    const reader = response.body.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > documentBytes) {
        await reader.cancel();
        return null;
      }
      parts.push(value);
    }
    const body = new Uint8Array(size);
    let at = 0;
    for (const part of parts) {
      body.set(part, at);
      at += part.byteLength;
    }
    return parse(new TextDecoder().decode(body), url);
  } catch {
    return null;
  }
}

// An agent's address the owner tool accepts from a profile: https, or
// http on this machine (as the start values, specification 1.5), and
// only characters no shell reads, since the address is printed in a
// command the owner may run.
const onThisMachine = (url: URL) =>
  ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);

function acceptableAgent(iri: string, profile: string): boolean {
  return /^[A-Za-z0-9._~:/?#@%+=,-]+$/.test(iri) && mayAskFor(iri, profile);
}

/**
 * Whether the owner tool may ask for a WebID that a public document
 * names: https, or on this machine only from a document on this machine,
 * so that a document elsewhere cannot make it ask a local service.
 */
export function mayAskFor(iri: string, namedBy: string): boolean {
  if (!isWebId(iri)) return false;
  const url = new URL(iri);
  if (onThisMachine(url)) return onThisMachine(new URL(namedBy));
  return url.protocol === "https:";
}

// A name to show and keep: on one line, without control or direction
// characters, and not longer than a name.
// A lone half of a surrogate pair becomes U+FFFD, as UTF-8 would make
// it on the way to the server.
const wellFormed = (text: string) =>
  text.replace(
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
    "\uFFFD",
  );

function cleanName(name: string): string | null {
  // Cut by characters, never inside one, so that what is written is
  // what is read back.
  const clean = [...printable(wellFormed(name).replace(/\s+/g, " ")).trim()]
    .slice(0, 200)
    .join("");
  return clean === "" ? null : clean;
}

/**
 * Reads a contact's public profile: the name to show and the one default
 * agent it names, checked both ways (specification 1.3). Signed in as
 * nobody: `fetchFn` is a fetch without sign-in.
 */
export async function readContactProfile(
  fetchFn: typeof fetch,
  person: string,
): Promise<ContactProfile> {
  const id = webId(person);
  const profile = await publicTurtle(fetchFn, id);
  if (profile === null) return { status: "contact-profile-unreadable" };
  const of = (predicate: string) =>
    profile.filter(
      (q) => q.subject.value === id && q.predicate.value === predicate,
    );
  // The same agent stated twice is one statement (RDF).
  const agents = [
    ...new Map(
      of(`${ns.kp}defaultAgent`).map((q) => [
        `${q.object.termType}:${q.object.value}`,
        q.object,
      ]),
    ).values(),
  ];
  if (agents.length === 0) return { status: "no-default-agent" };
  const [agent] = agents;
  if (
    agents.length > 1 ||
    agent === undefined ||
    agent.termType !== "NamedNode" ||
    !acceptableAgent(agent.value, id)
  )
    return { status: "default-agent-unclear" };
  const literal = (predicate: string) => {
    const [first] = of(predicate).filter(
      (q) => q.object.termType === "Literal",
    );
    return first === undefined ? null : cleanName(first.object.value);
  };
  const names = [...of(`${ns.foaf}name`), ...of(`${ns.vcard}fn`)]
    .filter((q) => q.object.termType === "Literal")
    .map((q) => q.object.value);
  // The other side: the agent's document names the person.
  const document = await publicRead(fetchFn, agent.value);
  const actsFor =
    Array.isArray(document) &&
    document.some(
      (q) =>
        q.subject.value === agent.value &&
        q.predicate.value === `${ns.prov}actedOnBehalfOf` &&
        q.object.termType === "NamedNode" &&
        q.object.value === id,
    );
  if (!actsFor)
    return {
      status: "agent-not-theirs",
      agent: agent.value,
      answered: document !== null,
    };
  const storages = [
    ...new Map(
      of(`${ns.pim}storage`).map((q) => [
        `${q.object.termType}:${q.object.value}`,
        q.object,
      ]),
    ).values(),
  ];
  const [storage] = storages;
  return {
    status: "ok",
    person: id,
    name: names[0] === undefined ? null : cleanName(names[0]),
    organization: literal(`${ns.vcard}organization-name`),
    role: literal(`${ns.vcard}role`),
    defaultAgent: agent.value,
    storage:
      storages.length === 1 &&
      storage?.termType === "NamedNode" &&
      storage.value.endsWith("/") &&
      acceptableAgent(storage.value, id)
        ? storage.value
        : null,
  };
}

/** A handle has the characters of a topic identifier (specification 1.2). */
export function isHandle(value: string): boolean {
  return isTopicIdentifier(value);
}

// Words that name the reader, the writer or a role: `recall` prints
// the handle as the name of the person ("You wrote: ..."), and the
// profile's name is the contact's own choice (ADR-0073). Such a name
// gives no proposal; the owner types the handle.
const notAName = new Set([
  "i",
  "me",
  "my",
  "you",
  "your",
  "user",
  "assistant",
  "system",
  "ich",
  "du",
  "sie",
  "wir",
  "we",
  "nutzer",
  "benutzer",
  "anwender",
  "human",
  "owner",
  "agent",
]);

/**
 * A handle for a new contact from the first word of their name, in the
 * characters of a topic identifier, and numbered when taken; null when
 * the name gives none, or a word that names the reader or a role. **Assumption** (to confirm): specification 1.5
 * leaves the handle to `--handle`.
 */
export function proposeHandle(
  name: string | null,
  taken: string[],
): string | null {
  // The letters and digits the name begins with.
  const word = /^[\p{L}\p{N}]+/u.exec((name ?? "").trim())?.[0] ?? "";
  const handle = word
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "")
    .slice(0, 40);
  if (!isTopicIdentifier(handle) || notAName.has(handle)) return null;
  if (!taken.includes(handle)) return handle;
  for (let n = 2; n < 1000; n += 1) {
    const suffix = `-${n.toString()}`;
    const numbered = `${handle.slice(0, 40 - suffix.length)}${suffix}`;
    if (isTopicIdentifier(numbered) && !taken.includes(numbered))
      return numbered;
  }
  return null;
}

// The address book in the form of specification 1.2, strictly: every
// contact a vcard:Individual whose fragment is its handle, and the
// default agents on the persons' WebIDs; anything else makes it invalid.
function parseBook(turtle: string, url: string): AddressBookEntry[] | null {
  const quads = parse(turtle, url);
  if (quads === null) return null;
  const bySubject = new Map<string, Quad[]>();
  for (const q of quads)
    bySubject.set(q.subject.value, [
      ...(bySubject.get(q.subject.value) ?? []),
      q,
    ]);
  const contacts: AddressBookEntry[] = [];
  const agentOf = new Map<string, string>();
  for (const [subject, own] of bySubject) {
    const of = (predicate: string) =>
      own.filter((q) => q.predicate.value === predicate);
    if (subject.startsWith(`${url}#`)) {
      const handle = subject.slice(url.length + 1);
      const [type] = of(`${ns.rdf}type`);
      const [nickname] = of(`${ns.vcard}nickname`);
      const [person] = of(`${ns.vcard}url`);
      const fn = of(`${ns.vcard}fn`);
      if (
        own.length !== 3 + fn.length ||
        of(`${ns.rdf}type`).length !== 1 ||
        type?.object.value !== `${ns.vcard}Individual` ||
        of(`${ns.vcard}nickname`).length !== 1 ||
        nickname?.object.termType !== "Literal" ||
        nickname.object.language !== "" ||
        nickname.object.datatype.value !==
          "http://www.w3.org/2001/XMLSchema#string" ||
        nickname.object.value !== handle ||
        !isTopicIdentifier(handle) ||
        of(`${ns.vcard}url`).length !== 1 ||
        person?.object.termType !== "NamedNode" ||
        !isWebId(person.object.value) ||
        fn.length > 1 ||
        fn.some((q) => q.object.termType !== "Literal")
      )
        return null;
      contacts.push({
        handle,
        name: fn[0]?.object.value ?? null,
        person: person.object.value,
        defaultAgent: null,
      });
    } else {
      const agents = of(`${ns.kp}defaultAgent`);
      const [agent] = agents;
      if (
        own.length !== 1 ||
        agent === undefined ||
        agent.object.termType !== "NamedNode" ||
        !isWebId(agent.object.value)
      )
        return null;
      agentOf.set(subject, agent.object.value);
    }
  }
  const persons = contacts.map((c) => c.person);
  if (new Set(persons).size !== persons.length) return null;
  // A default agent hangs on the WebID of a contact, never on another.
  if ([...agentOf.keys()].some((p) => !persons.includes(p))) return null;
  return contacts
    .map((c) => ({ ...c, defaultAgent: agentOf.get(c.person) ?? null }))
    .sort((a, b) => a.handle.localeCompare(b.handle));
}

/**
 * Whether the address book has its place: `<kp>owner/`, which `kp init`
 * creates only after the app folder's owner-only ACL (specification
 * 1.2). Elsewhere the server would create it under whatever ACL the
 * Pod's root has.
 */
export async function addressBookPlace(
  fetchFn: typeof fetch,
  kp: string,
): Promise<{ status: "ok" } | { status: "pod-not-set-up" } | Refusal> {
  const owner = await read(fetchFn, `${kp}owner/`, { accept: turtleType });
  if (owner.status === "not-found") return { status: "pod-not-set-up" };
  return owner.status === "ok" ? { status: "ok" } : owner;
}

/** Reads the address book, owner only, with the version to write on. */
export async function readAddressBook(
  fetchFn: typeof fetch,
  kp: string,
): Promise<AddressBookRead> {
  const url = bookUrl(kp);
  const got = await read(fetchFn, url, { accept: turtleType });
  if (got.status === "not-found") return { status: "none" };
  if (got.status !== "ok") return got;
  const contacts = parseBook(got.body, url);
  return contacts === null
    ? { status: "invalid" }
    : { status: "ok", contacts, etag: got.etag };
}

/** The contact with `handle`, for the commands that name one. */
export async function contactOf(
  fetchFn: typeof fetch,
  kp: string,
  handle: string,
): Promise<
  | { status: "ok"; contact: AddressBookEntry }
  | { status: "not-found" }
  | AddressBookRead
> {
  const book = await readAddressBook(fetchFn, kp);
  if (book.status === "none") return { status: "not-found" };
  if (book.status !== "ok") return book;
  const contact = book.contacts.find((c) => c.handle === handle);
  return contact === undefined
    ? { status: "not-found" }
    : { status: "ok", contact };
}

function serialise(contacts: AddressBookEntry[], url: string): Promise<string> {
  const quads: Quad[] = [];
  for (const c of contacts) {
    const subject = namedNode(`${url}#${c.handle}`);
    quads.push(
      DataFactory.quad(
        subject,
        namedNode(`${ns.rdf}type`),
        namedNode(`${ns.vcard}Individual`),
      ),
    );
    if (c.name !== null)
      quads.push(
        DataFactory.quad(
          subject,
          namedNode(`${ns.vcard}fn`),
          DataFactory.literal(c.name),
        ),
      );
    quads.push(
      DataFactory.quad(
        subject,
        namedNode(`${ns.vcard}nickname`),
        DataFactory.literal(c.handle),
      ),
      DataFactory.quad(
        subject,
        namedNode(`${ns.vcard}url`),
        namedNode(c.person),
      ),
    );
    if (c.defaultAgent !== null)
      quads.push(
        DataFactory.quad(
          namedNode(c.person),
          namedNode(`${ns.kp}defaultAgent`),
          namedNode(c.defaultAgent),
        ),
      );
  }
  const writer = new Writer({
    baseIRI: url,
    prefixes: { vcard: ns.vcard, kp: ns.kp },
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
 * Enters a contact (`kp contact add`, after the owner confirmed name and
 * default agent): on the version read, `If-None-Match: *` for a new
 * address book and `If-Match` otherwise, read back. A person already
 * entered is not entered twice; one whose default agent changed is
 * reported and nothing is written.
 */
export async function addContact(
  fetchFn: typeof fetch,
  options: { kp: string; contact: AddressBookEntry },
): Promise<AddContactResult> {
  const { kp, contact } = options;
  if (!isHandle(contact.handle))
    throw new TypeError(`${contact.handle} is no handle`);
  const entry: AddressBookEntry = {
    ...contact,
    person: webId(contact.person),
    defaultAgent:
      contact.defaultAgent === null ? null : webId(contact.defaultAgent),
  };
  const url = bookUrl(kp);
  const place = await addressBookPlace(fetchFn, kp);
  if (place.status !== "ok") return { status: "stopped", reason: place.status };
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const book = await readAddressBook(fetchFn, kp);
    if (book.status === "invalid")
      return { status: "stopped", reason: "address-book-invalid" };
    if (book.status !== "ok" && book.status !== "none")
      return { status: "stopped", reason: book.status };
    const contacts = book.status === "ok" ? book.contacts : [];
    const known = contacts.find((c) => c.person === entry.person);
    if (known !== undefined)
      return known.defaultAgent === entry.defaultAgent
        ? { status: "exists", handle: known.handle }
        : {
            status: "default-agent-changed",
            handle: known.handle,
            confirmed: known.defaultAgent,
          };
    if (contacts.some((c) => c.handle === entry.handle))
      return { status: "handle-taken", handle: entry.handle };
    if (book.status === "ok" && book.etag === null)
      return { status: "stopped", reason: "no-version" };
    const basedOn = book.status === "ok" ? book.etag : null;
    if (basedOn !== null) {
      // CSS 7.3.0 creates a missing resource whatever If-Match says, so an
      // address book deleted since it was read is checked for first.
      const current = await read(fetchFn, url, { accept: turtleType });
      if (current.status === "not-found") continue;
      if (current.status !== "ok")
        return { status: "stopped", reason: current.status };
    }
    const body = await serialise(
      [...contacts, entry].sort((a, b) => a.handle.localeCompare(b.handle)),
      url,
    );
    const written = await write(fetchFn, url, body, {
      contentType: turtleType,
      ...(basedOn === null
        ? { ifNoneMatch: "*" as const }
        : { ifMatch: basedOn }),
    });
    if (written.status === "changed-elsewhere") continue;
    if (written.status !== "written")
      return { status: "stopped", reason: written.status };
    const back = await readAddressBook(fetchFn, kp);
    const there =
      back.status === "ok" &&
      back.contacts.some(
        (c) =>
          c.handle === entry.handle &&
          c.person === entry.person &&
          c.defaultAgent === entry.defaultAgent &&
          c.name === entry.name,
      );
    return there
      ? { status: "added" }
      : { status: "stopped", reason: "not-confirmed" };
  }
  return { status: "stopped", reason: "changed-elsewhere" };
}

export type RemoveContactResult =
  | { status: "removed" }
  | { status: "not-found" }
  | { status: "stopped"; reason: string };

/**
 * Takes the contact with `handle` out of the address book, on the
 * version read, and reads it back (`kp contact remove`, specification
 * 1.5). The caller checks first that the contact reads nothing and
 * removes the source list entry before.
 */
export async function removeContact(
  fetchFn: typeof fetch,
  options: { kp: string; handle: string },
): Promise<RemoveContactResult> {
  const url = bookUrl(options.kp);
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const book = await readAddressBook(fetchFn, options.kp);
    if (book.status === "none") return { status: "not-found" };
    if (book.status === "invalid")
      return { status: "stopped", reason: "address-book-invalid" };
    if (book.status !== "ok") return { status: "stopped", reason: book.status };
    if (!book.contacts.some((c) => c.handle === options.handle))
      return { status: "not-found" };
    if (book.etag === null) return { status: "stopped", reason: "no-version" };
    const current = await read(fetchFn, url, { accept: turtleType });
    if (current.status === "not-found") return { status: "not-found" };
    if (current.status !== "ok")
      return { status: "stopped", reason: current.status };
    const body = await serialise(
      book.contacts.filter((c) => c.handle !== options.handle),
      url,
    );
    const written = await write(fetchFn, url, body, {
      contentType: turtleType,
      ifMatch: book.etag,
    });
    if (written.status === "changed-elsewhere") continue;
    if (written.status !== "written")
      return { status: "stopped", reason: written.status };
    const back = await readAddressBook(fetchFn, options.kp);
    return back.status === "ok" &&
      !back.contacts.some((c) => c.handle === options.handle)
      ? { status: "removed" }
      : { status: "stopped", reason: "not-confirmed" };
  }
  return { status: "stopped", reason: "changed-elsewhere" };
}

/**
 * Names another default agent for the contact with `handle`, or none
 * (specification 1.5, "A changed default agent", step 1), on the version
 * read, and reads it back.
 */
export async function setDefaultAgent(
  fetchFn: typeof fetch,
  options: { kp: string; handle: string; agent: string | null },
): Promise<
  | { status: "written" }
  | { status: "not-found" }
  | { status: "stopped"; reason: string }
> {
  const url = bookUrl(options.kp);
  const agent = options.agent === null ? null : webId(options.agent);
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const book = await readAddressBook(fetchFn, options.kp);
    if (book.status === "none") return { status: "not-found" };
    if (book.status === "invalid")
      return { status: "stopped", reason: "address-book-invalid" };
    if (book.status !== "ok") return { status: "stopped", reason: book.status };
    const contact = book.contacts.find((c) => c.handle === options.handle);
    if (contact === undefined) return { status: "not-found" };
    if (contact.defaultAgent === agent) return { status: "written" };
    if (book.etag === null) return { status: "stopped", reason: "no-version" };
    const current = await read(fetchFn, url, { accept: turtleType });
    if (current.status === "not-found") return { status: "not-found" };
    if (current.status !== "ok")
      return { status: "stopped", reason: current.status };
    const body = await serialise(
      book.contacts.map((c) =>
        c.handle === options.handle ? { ...c, defaultAgent: agent } : c,
      ),
      url,
    );
    const written = await write(fetchFn, url, body, {
      contentType: turtleType,
      ifMatch: book.etag,
    });
    if (written.status === "changed-elsewhere") continue;
    if (written.status !== "written")
      return { status: "stopped", reason: written.status };
    const back = await readAddressBook(fetchFn, options.kp);
    return back.status === "ok" &&
      back.contacts.some(
        (c) => c.handle === options.handle && c.defaultAgent === agent,
      )
      ? { status: "written" }
      : { status: "stopped", reason: "not-confirmed" };
  }
  return { status: "stopped", reason: "changed-elsewhere" };
}
