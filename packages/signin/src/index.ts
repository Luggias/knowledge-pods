// The sign-in module (ADR-0008, ADR-0034): reads an agent's credentials
// file, checks its protection (ADR-0023), signs in with client
// credentials and hands out an authenticated fetch (specification 1.3).
// Node only; neither a library nor an entry package.
import { readFileSync, statSync, type Stats } from "node:fs";
import { Session } from "@inrupt/solid-client-authn-node";
import { failure } from "./failure.js";
import {
  renewing,
  type Connection,
  type RenewingConnection,
} from "./renewing.js";

/** Why signing in failed; never carries a secret. */
export type SignInErrorCode =
  | "credentials-file-missing"
  | "credentials-file-unreadable"
  | "credentials-file-unprotected"
  | "credentials-file-invalid"
  | "server-unreachable"
  | "signin-failed"
  | "webid-mismatch"
  | "credentials-invalid";

export class SignInError extends Error {
  constructor(
    readonly code: SignInErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "SignInError";
  }
}

/** The five fields of a credentials file (specification 1.3). */
export interface Credentials {
  webId: string;
  issuer: string;
  id: string;
  secret: string;
  resource: string;
}

/**
 * A connection signed in as one WebID. `fetch` signs in again when the
 * server no longer accepts the token; `close` ends the session;
 * `renewalError` is the `SignInError` of the last failed renewal, until
 * one succeeds, so that a caller that gets 401 can say why.
 */
export interface SignedIn extends RenewingConnection {
  readonly webId: string;
}

const fields = ["webId", "issuer", "id", "secret", "resource"] as const;

function readCredentials(path: string): Credentials {
  if (process.platform === "win32") {
    // ADR-0023 checks the file's access control list on Windows through
    // PowerShell; until that is built, the file is not read at all.
    throw new SignInError(
      "credentials-file-unprotected",
      `${path}: the protection of credentials files is not checked on Windows yet (ADR-0023), so the file is not read.`,
    );
  }
  let stats: Stats;
  try {
    stats = statSync(path);
  } catch (error) {
    if (errorCode(error) === "ENOENT")
      throw new SignInError(
        "credentials-file-missing",
        `No credentials file at ${path}. Create the agent first: kp agent add --default, or kp agent add <name> for a role agent.`,
      );
    throw unreadable(path, error);
  }
  if ((stats.mode & 0o077) !== 0) {
    throw new SignInError(
      "credentials-file-unprotected",
      `${path} can be read by other users of this machine. Make it readable by you only: chmod 600 ${path}`,
    );
  }
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    throw unreadable(path, error);
  }
  let content: unknown;
  try {
    content = JSON.parse(text);
  } catch {
    throw new SignInError(
      "credentials-file-invalid",
      `${path} is not valid JSON.`,
    );
  }
  const record = (content ?? {}) as Record<string, unknown>;
  const missing = fields.filter(
    (field) => typeof record[field] !== "string" || record[field] === "",
  );
  if (missing.length > 0) {
    throw new SignInError(
      "credentials-file-invalid",
      `${path} lacks ${missing.join(", ")}.`,
    );
  }
  return record as unknown as Credentials;
}

function errorCode(error: unknown): unknown {
  return typeof error === "object" && error !== null
    ? (error as { code?: unknown }).code
    : undefined;
}

function unreadable(path: string, error: unknown): SignInError {
  const code = errorCode(error);
  return new SignInError(
    "credentials-file-unreadable",
    `${path} exists but cannot be read${typeof code === "string" ? ` (${code})` : ""}. Check the permissions of the file and its folders.`,
  );
}

// One sign-in with client credentials, checked against the WebID of
// the file.
async function connect(
  credentials: Credentials,
  path: string,
): Promise<Connection> {
  const refused = () =>
    new SignInError(
      "credentials-invalid",
      `The Solid server at ${credentials.issuer} refused the credentials in ${path}; they are no longer valid. Create new ones for ${credentials.webId}.`,
    );
  const session = new Session();
  try {
    await session.login({
      oidcIssuer: credentials.issuer,
      clientId: credentials.id,
      clientSecret: credentials.secret,
    });
  } catch (error) {
    const how = failure(error);
    if (how === "refused") throw refused();
    if (how === "no-answer")
      throw new SignInError(
        "server-unreachable",
        `The Solid server at ${credentials.issuer} did not answer; it may be down, or the address in ${path} may be wrong. Try again later.`,
      );
    const detail = error instanceof Error ? error.message : String(error);
    throw new SignInError(
      "signin-failed",
      `Signing in at ${credentials.issuer} failed: ${detail.replaceAll(credentials.secret, "[secret]")}. Check that ${path} names the right issuer and that this machine's clock is correct.`,
    );
  }
  const webId = session.info.webId;
  if (!session.info.isLoggedIn || webId === undefined) throw refused();
  if (webId !== credentials.webId) {
    await session.logout();
    throw new SignInError(
      "webid-mismatch",
      `The credentials in ${path} sign in as ${webId}, not as ${credentials.webId}.`,
    );
  }
  const signedInFetch: typeof fetch = session.fetch.bind(session);
  return { fetch: signedInFetch, close: () => session.logout() };
}

/**
 * Signs in with the credentials file of one agent and returns a fetch
 * signed in as its WebID, after checking that the token names the WebID
 * of the file. The file is read once; the credentials stay in memory to
 * sign in again when the token expires.
 */
export async function signIn(path: string): Promise<SignedIn> {
  const credentials = readCredentials(path);
  const first = await connect(credentials, path);
  const connection = renewing(first, () => connect(credentials, path));
  // No spread: it would copy `renewalError` once instead of reading it.
  return {
    webId: credentials.webId,
    fetch: connection.fetch,
    close: () => connection.close(),
    get renewalError() {
      return connection.renewalError;
    },
  };
}
