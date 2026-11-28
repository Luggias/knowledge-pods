// The sign-in module (ADR-0008, ADR-0034): reads an agent's credentials
// file, checks its protection (ADR-0023), signs in with client
// credentials and hands out an authenticated fetch (specification 1.3).
// Node only; neither a library nor an entry package.
import { randomUUID } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { Session } from "@inrupt/solid-client-authn-node";
import {
  checkCredentials,
  SignInError,
  type Credentials,
} from "./credentials.js";
import { readOwner, type Keychain } from "./keychain.js";
import { clean, failure } from "./failure.js";
import {
  renewing,
  type Connection,
  type RenewingConnection,
} from "./renewing.js";

/**
 * A connection signed in as one WebID. `fetch` signs in again when the
 * server no longer accepts the token; `close` ends the session;
 * `renewalError` is the `SignInError` of the last failed renewal, until
 * one succeeds, so that a caller that gets 401 can say why.
 */
export interface SignedIn extends RenewingConnection {
  readonly webId: string;
}

function readCredentials(path: string): Credentials {
  if (process.platform === "win32") {
    // ADR-0023 checks the file's access control list on Windows through
    // PowerShell; until that is built, the file is not read at all.
    throw new SignInError(
      "credentials-file-unprotected",
      `${path}: the protection of credentials files is not checked on Windows yet (ADR-0023), so the file is not read.`,
    );
  }
  // The file is opened once and checked through that handle, so that it
  // cannot be swapped between the check and the read. Non-blocking, so
  // that a FIFO at the path does not hang the open.
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  } catch (error) {
    if (errorCode(error) === "ENOENT")
      throw new SignInError(
        "credentials-file-missing",
        `No credentials file at ${path}. Create the agent first: kp agent add --default, or kp agent add <name> for a role agent.`,
      );
    throw unreadable(path, error);
  }
  let text: string;
  try {
    const stats = fstatSync(fd);
    if (!stats.isFile())
      throw new SignInError(
        "credentials-file-unreadable",
        `${path} is no regular file.`,
      );
    if (stats.uid !== process.getuid?.())
      throw new SignInError(
        "credentials-file-unprotected",
        `${path} belongs to another user of this machine. Create the agent again as yourself.`,
      );
    if ((stats.mode & 0o077) !== 0)
      throw new SignInError(
        "credentials-file-unprotected",
        `${path} can be read by other users of this machine. Make it readable by you only: chmod 600 ${path}`,
      );
    text = readFileSync(fd, "utf8");
  } catch (error) {
    if (error instanceof SignInError) throw error;
    throw unreadable(path, error);
  } finally {
    closeSync(fd);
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
  return checkCredentials(content, path, "credentials-file-invalid");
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
      `The Solid server at ${clean(credentials.issuer)} refused the credentials in ${path}; they are no longer valid. Create new ones for ${clean(credentials.webId)}.`,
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
        `The Solid server at ${clean(credentials.issuer)} did not answer; it may be down, or the issuer in ${path} may be wrong. Try again later.`,
      );
    const detail = error instanceof Error ? error.message : String(error);
    throw new SignInError(
      "signin-failed",
      `Signing in at ${clean(credentials.issuer)} failed: ${clean(detail.replaceAll(credentials.secret, "[secret]"))}. Check that this is the right issuer and that this machine's clock is correct.`,
    );
  }
  // A session that is not used is logged out, which clears Inrupt's
  // timer; a failing logout must not replace the reason.
  const discard = () => session.logout().catch(() => {});
  const webId = session.info.webId;
  if (!session.info.isLoggedIn || webId === undefined) {
    await discard();
    throw refused();
  }
  if (webId !== credentials.webId) {
    await discard();
    throw new SignInError(
      "webid-mismatch",
      `The credentials in ${path} sign in as ${clean(webId)}, not as ${clean(credentials.webId)}.`,
    );
  }
  const signedInFetch: typeof fetch = session.fetch.bind(session);
  return {
    fetch: signedInFetch,
    // Inrupt marks the session expired about five seconds before the
    // token runs out; the date is checked as well, in case its timer
    // has not fired yet.
    active: () =>
      session.info.isLoggedIn &&
      (session.info.expirationDate ?? Infinity) > Date.now(),
    close: () => session.logout(),
  };
}

/**
 * Signs in with the credentials file of one agent and returns a fetch
 * signed in as its WebID, after checking that the token names the WebID
 * of the file. The file is read once; the credentials stay in memory to
 * sign in again when the token expires.
 */
export async function signIn(path: string): Promise<SignedIn> {
  return signInWith(readCredentials(path), path);
}

/**
 * Signs in with credentials already read, for example from the keychain;
 * `source` names them in messages ("the credentials in <source>").
 */
export async function signInWith(
  given: Credentials,
  source: string,
): Promise<SignedIn> {
  // Checked here too, so that no caller sends a secret to an issuer it
  // may not go to, or signs in with a field missing.
  const credentials = checkCredentials(given, source, "credentials-invalid", {
    resourceOptional: true,
  });
  const first = await connect(credentials, source);
  // A 401 signs in again only when it comes from the issuer's server
  // or from the one the WebID lies on, the Pod an agent acts for
  // (ADR-0005). Another server chooses its answers itself.
  // A WebID that is no address names no server; connect has refused it.
  const own = new Set(
    [credentials.issuer, credentials.webId]
      .filter((address) => URL.canParse(address))
      .map((address) => new URL(address).origin),
  );
  const connection = renewing(first, () => connect(credentials, source), {
    renewsFor: (url) => URL.canParse(url) && own.has(new URL(url).origin),
  });
  // No spread: it would copy `renewalError` once instead of reading it.
  return {
    webId: credentials.webId,
    fetch: connection.fetch,
    active: () => connection.active(),
    close: () => connection.close(),
    get renewalError() {
      return connection.renewalError;
    },
  };
}

/**
 * Writes an agent's credentials file (specification 1.3, step 7;
 * ADR-0023): readable by the user only, in folders only the user opens
 * when they are created here, through a file of its own that then takes
 * its name, and checked by reading it back as `signIn` reads it.
 */
export function writeCredentialsFile(
  path: string,
  credentials: Credentials,
): void {
  const checked = checkCredentials(
    credentials,
    "the new credentials",
    "credentials-invalid",
  );
  const folder = dirname(path);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  // In a folder others may write to, the file could be swapped before it
  // is read back (ADR-0023).
  if ((statSync(folder).mode & 0o022) !== 0)
    throw new SignInError(
      "credentials-file-unprotected",
      `${folder} can be written by other users of this machine. Make it yours only: chmod 700 ${folder}`,
    );
  // A name nobody can guess, created new (never through a link that is
  // there already), and on disk before it takes the file's name.
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    const fd = openSync(temporary, "wx", 0o600);
    try {
      writeFileSync(fd, `${JSON.stringify(checked, null, 2)}\n`);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temporary, path);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
  readCredentials(path);
}

/**
 * Reads and checks an agent's credentials file as `signIn` does, without
 * signing in.
 */
export function readCredentialsFile(path: string): Credentials {
  return readCredentials(path);
}

/** Signs the person in with the credentials from the keychain. */
export async function signInAsOwner(
  keychain: Keychain,
  webId: string,
): Promise<SignedIn> {
  const credentials = await readOwner(keychain, webId);
  if (credentials === null)
    throw new SignInError(
      "not-signed-in",
      "Not signed in as the owner. Run `kp owner login`.",
    );
  return signInWith(credentials, `the keychain entry for ${clean(webId)}`);
}

export * from "./config.js";
export * from "./credentials.js";
export * from "./keychain.js";
