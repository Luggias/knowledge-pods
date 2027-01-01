// The account steps of Community Solid Server 7.3.0 that the owner tool
// takes signed in to the person's account (specification 1.3, "Creating
// an agent", steps 4 to 6; specification 1.5, `kp owner login` and
// `logout --revoke`): the issuer from the profile, signing in with email
// and password, and listing, creating and deleting client credentials.
// A library: it receives a fetch and the password, and keeps neither.
// The password and the account token go only to the issuer's own
// origin, and no answer is followed elsewhere (ADR-0048).
import { noRedirect, read } from "@knowledge-pods/core";
import { Parser } from "n3";

/** A signed-in account: its token and the addresses it names. */
export interface Account {
  issuer: string;
  token: string;
  clientCredentials: string;
  logout: string | null;
  /** Where the account's WebIDs are listed and linked (step 5). */
  webIdLinks: string | null;
  /** Where the account's Pods are listed and created (`kp project create`). */
  pods?: string | null;
  /** Where a password login is added to the account (`kp project create`). */
  passwordLogins?: string | null;
}

/** Client credentials as the server created them (specification 1.3). */
export interface CreatedCredentials {
  webId: string;
  issuer: string;
  id: string;
  secret: string;
  resource: string;
}

export type AccountFailure =
  | { status: "wrong-login" }
  /** The server named an address on another origin than the issuer. */
  | { status: "foreign-address" }
  | { status: "unreachable" }
  | { status: "failed"; httpStatus: number };

const json = { "content-type": "application/json" };
const solidIssuer = "http://www.w3.org/ns/solid/terms#oidcIssuer";

// The secret and the password go to the issuer, so it must not be
// reached in clear text, except on this machine (tests, `pnpm run solid`).
function issuerUrl(issuer: string): URL {
  const parsed = URL.canParse(issuer) ? new URL(issuer) : null;
  const local =
    parsed !== null &&
    ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  if (
    parsed === null ||
    !(parsed.protocol === "https:" || (parsed.protocol === "http:" && local)) ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.search !== "" ||
    parsed.hash !== ""
  )
    throw new TypeError(
      "the issuer must be an https address (http only on this machine)",
    );
  return parsed;
}

/**
 * The origin of an issuer the password and the secret may be sent to,
 * for showing it to the person: no path, which could hold characters
 * that turn the text around, and the host as the URL parser writes it.
 * Throws a TypeError for any other issuer, before anything is sent.
 */
export function issuerOrigin(issuer: string): string {
  return issuerUrl(issuer).origin;
}

/** The name of this machine's owner credentials (specification 1.5). */
export function ownerCredentialsName(machine: string): string {
  return `knowledge-pods owner ${machine}`;
}

/**
 * Whether a set of client credentials is this machine's owner set. The
 * server turns the name into the start of the id, spaces into hyphens,
 * followed by `_` and a UUID of its own (measured on CSS 7.3.0).
 */
export function isOfMachine(id: string, machine: string): boolean {
  return id.startsWith(`knowledge-pods-owner-${machine}_`);
}

/**
 * The name of an agent's client credentials on one machine
 * (specification 1.3, step 6): the last segment of the agent's address
 * (`default` or its UUID, never the role's local name) and the machine,
 * so that a run on one machine never deletes another machine's set.
 */
export function agentCredentialsName(segment: string, machine: string): string {
  return `knowledge-pods ${segment} ${machine}`;
}

/** Whether a set is an agent's set of this machine (as `isOfMachine`). */
export function isAgentSetOfMachine(
  id: string,
  segment: string,
  machine: string,
): boolean {
  return id.startsWith(`knowledge-pods-${segment}-${machine}_`);
}

/** The issuer the person's profile names (`solid:oidcIssuer`). */
export async function readIssuer(
  fetchFn: typeof fetch,
  webId: string,
): Promise<
  | { status: "ok"; issuer: string }
  | { status: "no-issuer" }
  /** The profile answered with an error or a redirect. */
  | { status: "profile-unreadable"; httpStatus: number }
  | { status: "unreachable" }
> {
  const document = new URL(webId);
  document.hash = "";
  const result = await read(fetchFn, document.href, { accept: "text/turtle" });
  if (result.status === "unreachable") return { status: "unreachable" };
  if (result.status !== "ok") {
    const httpStatus = {
      "not-found": 404,
      forbidden: 403,
      unauthorized: 401,
      failed: "httpStatus" in result ? result.httpStatus : 0,
    }[result.status];
    return { status: "profile-unreadable", httpStatus };
  }
  // The profile may write the WebID otherwise than the URL parser does.
  const subject = new URL(webId).href;
  let issuers: string[];
  try {
    issuers = new Parser({ baseIRI: document.href })
      .parse(result.body)
      // Only an address counts, written as the URL parser writes it: a
      // literal could carry characters that reach the terminal.
      .filter(
        (q) =>
          URL.canParse(q.subject.value) &&
          new URL(q.subject.value).href === subject &&
          q.predicate.value === solidIssuer &&
          q.object.termType === "NamedNode" &&
          URL.canParse(q.object.value),
      )
      .map((q) => new URL(q.object.value).href);
  } catch {
    return { status: "no-issuer" };
  }
  // A profile that names several issuers leaves the choice to the
  // person; none is guessed. One issuer named twice is one.
  const distinct = [...new Set(issuers)];
  return distinct.length === 1 && distinct[0] !== undefined
    ? { status: "ok", issuer: distinct[0] }
    : { status: "no-issuer" };
}

// A request to the account interface; answers are JSON.
async function call(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit = {},
): Promise<{ status: "ok"; body: unknown } | AccountFailure> {
  let response: Response;
  try {
    response = await noRedirect(fetchFn)(url, init);
  } catch {
    return { status: "unreachable" };
  }
  if (!response.ok) {
    await response.body?.cancel();
    return { status: "failed", httpStatus: response.status };
  }
  try {
    return { status: "ok", body: await response.json() };
  } catch {
    return { status: "failed", httpStatus: response.status };
  }
}

// A string at a path of an answer, or null.
function at(body: unknown, ...path: string[]): string | null {
  let value: unknown = body;
  for (const key of path) {
    if (typeof value !== "object" || value === null) return null;
    value = (value as Record<string, unknown>)[key];
  }
  return typeof value === "string" ? value : null;
}

// An address the server named, only on the issuer's own origin.
function sameOrigin(issuer: URL, address: string | null): string | null {
  if (address === null || !URL.canParse(address)) return null;
  return new URL(address).origin === issuer.origin ? address : null;
}

/**
 * Signs in to the account with email and password (specification 1.3,
 * step 4). Neither is kept; the token lives in the returned account.
 */
export async function accountLogin(
  fetchFn: typeof fetch,
  issuer: string,
  email: string,
  password: string,
): Promise<{ status: "ok"; account: Account } | AccountFailure> {
  const origin = issuerUrl(issuer);
  const indexUrl = new URL(".account/", origin).href;
  const index = await call(fetchFn, indexUrl);
  if (index.status !== "ok") return index;
  const login = sameOrigin(
    origin,
    at(index.body, "controls", "password", "login"),
  );
  if (login === null) return { status: "foreign-address" };
  let response: Response;
  try {
    response = await fetchFn(login, {
      redirect: "manual",
      method: "POST",
      headers: json,
      body: JSON.stringify({ email, password }),
    });
  } catch {
    return { status: "unreachable" };
  }
  if (response.status === 403) {
    await response.body?.cancel();
    return { status: "wrong-login" };
  }
  if (!response.ok) {
    await response.body?.cancel();
    return { status: "failed", httpStatus: response.status };
  }
  let token: string | null;
  try {
    token = at(await response.json(), "authorization");
  } catch {
    token = null;
  }
  if (token === null) return { status: "failed", httpStatus: response.status };
  return signedInAccount(fetchFn, issuer, `CSS-Account-Token ${token}`);
}

// The account's addresses, read from the index signed in with its token.
async function signedInAccount(
  fetchFn: typeof fetch,
  issuer: string,
  authorization: string,
): Promise<{ status: "ok"; account: Account } | AccountFailure> {
  const origin = issuerUrl(issuer);
  const indexUrl = new URL(".account/", origin).href;
  // CSS names the logout address only in the index read signed in, so
  // a token whose index read fails cannot be logged out: it stays valid
  // until it expires (14 days after the sign-in on CSS 7.3.0), a Limit
  // of specification 1.3 (#181).
  const signedIn = await call(fetchFn, indexUrl, {
    headers: { authorization },
  });
  if (signedIn.status !== "ok") return signedIn;
  const logout = sameOrigin(
    origin,
    at(signedIn.body, "controls", "account", "logout"),
  );
  const clientCredentials = sameOrigin(
    origin,
    at(signedIn.body, "controls", "account", "clientCredentials"),
  );
  if (clientCredentials === null) {
    // Not returned, so the caller could not log it out: done here.
    await accountLogout(fetchFn, { token: authorization, logout });
    return { status: "foreign-address" };
  }
  return {
    status: "ok",
    account: {
      issuer,
      token: authorization,
      clientCredentials,
      logout,
      webIdLinks: sameOrigin(
        origin,
        at(signedIn.body, "controls", "account", "webId"),
      ),
      pods: sameOrigin(origin, at(signedIn.body, "controls", "account", "pod")),
      passwordLogins: sameOrigin(
        origin,
        at(signedIn.body, "controls", "password", "create"),
      ),
    },
  };
}

/**
 * Creates a new account on the server and signs in to it (`kp project
 * create`, step 2): it has no login yet, so `createPasswordLogin` comes
 * next; an account left without one cannot be reached again.
 */
export async function createAccount(
  fetchFn: typeof fetch,
  issuer: string,
): Promise<{ status: "ok"; account: Account } | AccountFailure> {
  const origin = issuerUrl(issuer);
  const index = await call(fetchFn, new URL(".account/", origin).href);
  if (index.status !== "ok") return index;
  const create = sameOrigin(
    origin,
    at(index.body, "controls", "account", "create"),
  );
  if (create === null) return { status: "foreign-address" };
  const created = await call(fetchFn, create, {
    method: "POST",
    headers: json,
    body: "{}",
  });
  if (created.status !== "ok") return created;
  const token = at(created.body, "authorization");
  if (token === null) return { status: "failed", httpStatus: 200 };
  return signedInAccount(fetchFn, issuer, `CSS-Account-Token ${token}`);
}

// A POST to the account interface whose refusal (400) carries a message.
async function post(
  fetchFn: typeof fetch,
  account: Account,
  url: string,
  body: unknown,
): Promise<
  | { status: "ok"; body: unknown }
  | { status: "bad-request"; message: string }
  | AccountFailure
> {
  let response: Response;
  try {
    response = await fetchFn(url, {
      redirect: "manual",
      method: "POST",
      headers: { authorization: account.token, ...json },
      body: JSON.stringify(body),
    });
  } catch {
    return { status: "unreachable" };
  }
  let answer: unknown = null;
  try {
    answer = await response.json();
  } catch {
    // No body to read.
  }
  if (response.ok) return { status: "ok", body: answer };
  if (response.status === 400)
    return { status: "bad-request", message: at(answer, "message") ?? "" };
  return { status: "failed", httpStatus: response.status };
}

/**
 * Adds a password login to the account (`kp project create`, step 2).
 * An email another login holds is refused by the server.
 */
export async function createPasswordLogin(
  fetchFn: typeof fetch,
  account: Account,
  email: string,
  password: string,
): Promise<{ status: "ok" } | { status: "email-taken" } | AccountFailure> {
  if (account.passwordLogins == null) return { status: "foreign-address" };
  const result = await post(fetchFn, account, account.passwordLogins, {
    email,
    password,
  });
  if (result.status === "bad-request")
    return result.message.includes("already")
      ? { status: "email-taken" }
      : { status: "failed", httpStatus: 400 };
  return result.status === "ok" ? { status: "ok" } : result;
}

/** The roots of the account's Pods (`kp project create`). */
export async function listPods(
  fetchFn: typeof fetch,
  account: Account,
): Promise<{ status: "ok"; pods: string[] } | AccountFailure> {
  if (account.pods == null) return { status: "foreign-address" };
  const result = await call(fetchFn, account.pods, {
    headers: { authorization: account.token },
  });
  if (result.status !== "ok") return result;
  const listed: unknown = (result.body as Record<string, unknown> | null)?.pods;
  if (typeof listed !== "object" || listed === null)
    return { status: "failed", httpStatus: 200 };
  return {
    status: "ok",
    pods: Object.keys(listed).filter((pod) => URL.canParse(pod)),
  };
}

/**
 * Creates a Pod of that name in the account (`kp project create`, step
 * 3): the server makes the Pod and its WebID. A name another account
 * holds is refused by the server.
 */
export async function createPod(
  fetchFn: typeof fetch,
  account: Account,
  name: string,
): Promise<
  | { status: "ok"; pod: string; webId: string }
  | { status: "pod-name-taken" }
  | AccountFailure
> {
  if (account.pods == null) return { status: "foreign-address" };
  const result = await post(fetchFn, account, account.pods, { name });
  if (result.status === "bad-request")
    return result.message.includes("already")
      ? { status: "pod-name-taken" }
      : { status: "failed", httpStatus: 400 };
  if (result.status !== "ok") return result;
  const pod = at(result.body, "pod");
  const webId = at(result.body, "webId");
  if (
    pod === null ||
    webId === null ||
    !URL.canParse(pod) ||
    !URL.canParse(webId)
  )
    return { status: "failed", httpStatus: 200 };
  return { status: "ok", pod, webId };
}

/** The WebIDs linked to the account (`kp project create`). */
export async function listWebIds(
  fetchFn: typeof fetch,
  account: Account,
): Promise<{ status: "ok"; webIds: string[] } | AccountFailure> {
  if (account.webIdLinks === null) return { status: "foreign-address" };
  const result = await call(fetchFn, account.webIdLinks, {
    headers: { authorization: account.token },
  });
  if (result.status !== "ok") return result;
  const links: unknown = (result.body as Record<string, unknown> | null)
    ?.webIdLinks;
  if (typeof links !== "object" || links === null)
    return { status: "failed", httpStatus: 200 };
  return {
    status: "ok",
    webIds: Object.keys(links).filter((w) => URL.canParse(w)),
  };
}

/**
 * Links a WebID to the account (specification 1.3, step 5). A WebID the
 * account lists already is done. CSS asks for a registration token when
 * it does not see the WebID's Pod as the account's own (spike 8); the
 * token is never written, so that is reported. Any other refusal names
 * the server's message, without characters that could reach the
 * terminal.
 */
export async function linkWebId(
  fetchFn: typeof fetch,
  account: Account,
  webId: string,
): Promise<
  | { status: "linked" }
  | { status: "registration-token-required" }
  | { status: "link-refused"; message: string }
  | AccountFailure
> {
  if (account.webIdLinks === null) return { status: "foreign-address" };
  const listed = await call(fetchFn, account.webIdLinks, {
    headers: { authorization: account.token },
  });
  if (listed.status !== "ok") return listed;
  const links: unknown = (listed.body as Record<string, unknown> | null)
    ?.webIdLinks;
  if (typeof links === "object" && links !== null && webId in links)
    return { status: "linked" };
  let response: Response;
  try {
    response = await fetchFn(account.webIdLinks, {
      redirect: "manual",
      method: "POST",
      headers: { authorization: account.token, ...json },
      body: JSON.stringify({ webId }),
    });
  } catch {
    return { status: "unreachable" };
  }
  if (response.ok) {
    await response.body?.cancel();
    return { status: "linked" };
  }
  let message = "";
  try {
    message = at(await response.json(), "message") ?? "";
  } catch {
    // No message to report.
  }
  if (response.status !== 400)
    return { status: "failed", httpStatus: response.status };
  if (message.includes("oidcIssuerRegistrationToken"))
    return { status: "registration-token-required" };
  return {
    status: "link-refused",
    message: printable(message).slice(0, 300),
  };
}

/**
 * Text from a server or a document as it may be shown in a terminal:
 * without control characters (C0, DEL, C1) and without marks that turn
 * or break the text.
 */
export function printable(text: string): string {
  return [...text]
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      return !(
        code < 32 ||
        (code >= 0x7f && code <= 0x9f) ||
        code === 0x061c ||
        code === 0x200e ||
        code === 0x200f ||
        (code >= 0x2028 && code <= 0x202e) ||
        (code >= 0x2066 && code <= 0x2069) ||
        // Characters that format and show nothing (zero-width, tags),
        // with which one name can look like another.
        /\p{Cf}/u.test(char)
      );
    })
    .join("");
}

/** A text as `printable`, in one line, its words kept apart. */
export const printableLine = (text: string): string =>
  printable(text.replace(/\s+/g, " "));

/** The account's client credentials: their id and the address of each. */
export async function listClientCredentials(
  fetchFn: typeof fetch,
  account: Account,
): Promise<
  { status: "ok"; sets: { id: string; resource: string }[] } | AccountFailure
> {
  const result = await call(fetchFn, account.clientCredentials, {
    headers: { authorization: account.token },
  });
  if (result.status !== "ok") return result;
  const listed: unknown = (result.body as Record<string, unknown> | null)
    ?.clientCredentials;
  if (typeof listed !== "object" || listed === null)
    return { status: "failed", httpStatus: 200 };
  const origin = new URL(account.issuer);
  const sets: { id: string; resource: string }[] = [];
  for (const [id, resource] of Object.entries(listed)) {
    const address = sameOrigin(
      origin,
      typeof resource === "string" ? resource : null,
    );
    if (address === null) return { status: "foreign-address" };
    sets.push({ id, resource: address });
  }
  return { status: "ok", sets };
}

/** Creates client credentials for a WebID of the account (step 6). */
export async function createClientCredentials(
  fetchFn: typeof fetch,
  account: Account,
  name: string,
  webId: string,
): Promise<{ status: "ok"; credentials: CreatedCredentials } | AccountFailure> {
  const result = await call(fetchFn, account.clientCredentials, {
    method: "POST",
    headers: { authorization: account.token, ...json },
    body: JSON.stringify({ name, webId }),
  });
  if (result.status !== "ok") return result;
  const id = at(result.body, "id");
  const secret = at(result.body, "secret");
  const resource = sameOrigin(
    new URL(account.issuer),
    at(result.body, "resource"),
  );
  if (id === null || secret === null)
    return { status: "failed", httpStatus: 200 };
  if (resource === null) return { status: "foreign-address" };
  return {
    status: "ok",
    credentials: { webId, issuer: account.issuer, id, secret, resource },
  };
}

/**
 * Deletes client credentials by their address, which must lie in the
 * account's own list of credentials.
 */
export async function deleteClientCredentials(
  fetchFn: typeof fetch,
  account: Account,
  resource: string,
): Promise<{ status: "ok" } | AccountFailure> {
  // Origins and paths are compared apart: a string prefix would let a
  // host or a path that only starts like the account's through.
  const list = URL.canParse(account.clientCredentials)
    ? new URL(account.clientCredentials)
    : null;
  const target = URL.canParse(resource) ? new URL(resource) : null;
  const folder =
    list === null
      ? ""
      : list.pathname.endsWith("/")
        ? list.pathname
        : `${list.pathname}/`;
  if (
    list === null ||
    target === null ||
    target.origin !== list.origin ||
    target.username !== "" ||
    target.password !== "" ||
    target.search !== "" ||
    target.hash !== "" ||
    !target.pathname.startsWith(folder) ||
    target.pathname === folder
  )
    return { status: "foreign-address" };
  let response: Response;
  try {
    response = await fetchFn(resource, {
      redirect: "manual",
      method: "DELETE",
      headers: { authorization: account.token },
    });
  } catch {
    return { status: "unreachable" };
  }
  await response.body?.cancel();
  return response.ok
    ? { status: "ok" }
    : { status: "failed", httpStatus: response.status };
}

/**
 * Deletes every set of client credentials of an agent, on whichever
 * machine it was made (specification 1.3, "Deleting an agent's
 * credentials"; #162).
 * The sets are chosen by the WebID the server names for each, not by
 * their name: the default agents of two Pods of one account share the
 * name. A set that fails does not stop the others, since each one left
 * still signs in; the first failure is returned with what was deleted.
 * Done only when a new look at the account finds none of them: a 404
 * can mean a set deleted meanwhile, but also a session that has ended.
 */
export async function deleteAgentCredentials(
  fetchFn: typeof fetch,
  account: Account,
  agent: string,
): Promise<({ status: "ok" } | AccountFailure) & { deleted: string[] }> {
  const deleted: string[] = [];
  const missing = (result: { status: string; httpStatus?: number }) =>
    result.status === "failed" && result.httpStatus === 404;
  for (let look = 0; look < 3; look++) {
    const listed = await listClientCredentials(fetchFn, account);
    if (listed.status !== "ok") return { ...listed, deleted };
    let failure: AccountFailure | null = null;
    let lookAgain = false;
    for (const { id, resource } of listed.sets) {
      const details = await call(fetchFn, resource, {
        headers: { authorization: account.token },
      });
      if (details.status !== "ok") {
        if (missing(details)) lookAgain = true;
        else failure ??= details;
        continue;
      }
      const webId = at(details.body, "webId");
      // A set whose WebID is not named may be the agent's: not passed over.
      if (webId === null) failure ??= { status: "failed", httpStatus: 200 };
      if (webId !== agent) continue;
      lookAgain = true;
      const result = await deleteClientCredentials(fetchFn, account, resource);
      if (result.status === "ok") deleted.push(id);
      else if (!missing(result)) failure ??= result;
    }
    if (failure !== null) return { ...failure, deleted };
    if (!lookAgain) return { status: "ok", deleted };
  }
  return { status: "failed", httpStatus: 404, deleted };
}

/** Ends the account's session; a failure leaves the token to expire. */
export async function accountLogout(
  fetchFn: typeof fetch,
  account: Pick<Account, "token" | "logout">,
): Promise<void> {
  if (account.logout === null) return;
  try {
    const response = await fetchFn(account.logout, {
      redirect: "manual",
      method: "POST",
      headers: { authorization: account.token },
    });
    await response.body?.cancel();
  } catch {
    // Nothing to report: the token expires on its own.
  }
}
