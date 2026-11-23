// The sign-in module (ADR-0008, ADR-0034): reads an agent's credentials
// file, checks its protection (ADR-0023), signs in with client
// credentials and hands out an authenticated fetch (specification 1.3).
// Node only; neither a library nor an entry package.
import { readFileSync, statSync } from "node:fs";
import { Session } from "@inrupt/solid-client-authn-node";

/** Why signing in failed; never carries a secret. */
export type SignInErrorCode =
  | "credentials-file-unprotected"
  | "credentials-file-invalid"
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

/** A connection signed in as one WebID. */
export interface SignedIn {
  webId: string;
  fetch: typeof fetch;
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
  if ((statSync(path).mode & 0o077) !== 0) {
    throw new SignInError(
      "credentials-file-unprotected",
      `${path} can be read by other users of this machine. Make it readable by you only: chmod 600 ${path}`,
    );
  }
  let content: unknown;
  try {
    content = JSON.parse(readFileSync(path, "utf8"));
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

/**
 * Signs in with the credentials file of one agent and returns a fetch
 * signed in as its WebID, after checking that the token names the WebID
 * of the file.
 */
export async function signIn(path: string): Promise<SignedIn> {
  const credentials = readCredentials(path);
  const refused = new SignInError(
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
  } catch {
    throw refused;
  }
  const webId = session.info.webId;
  if (!session.info.isLoggedIn || webId === undefined) throw refused;
  if (webId !== credentials.webId) {
    await session.logout();
    throw new SignInError(
      "webid-mismatch",
      `The credentials in ${path} sign in as ${webId}, not as ${credentials.webId}.`,
    );
  }
  const signedInFetch: typeof fetch = session.fetch.bind(session);
  return { webId, fetch: signedInFetch };
}
