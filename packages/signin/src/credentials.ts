// The credentials of one WebID and their check (specification 1.3),
// shared by the file of an agent and the keychain entry of the person.
import { clean } from "./failure.js";

/** Why signing in failed; never carries a secret. */
export type SignInErrorCode =
  | "credentials-file-missing"
  | "credentials-file-unreadable"
  | "credentials-file-unprotected"
  | "credentials-file-invalid"
  | "server-unreachable"
  | "signin-failed"
  | "webid-mismatch"
  | "credentials-invalid"
  | "not-signed-in";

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

const fields = ["webId", "issuer", "id", "secret", "resource"] as const;

/**
 * The five fields of specification 1.3, each a non-empty string, with an
 * issuer the secret may be sent to; `source` names where they came from
 * in the message, which never holds the secret.
 */
export function checkCredentials(
  content: unknown,
  source: string,
  code: SignInErrorCode,
  /** Owner credentials entered by hand have no known `resource`. */
  options: { resourceOptional?: boolean } = {},
): Credentials {
  // A copy, so that the caller's object is never changed.
  const record = {
    ...(typeof content === "object" && content !== null ? content : {}),
  } as Record<string, unknown>;
  if (options.resourceOptional === true && record.resource === undefined)
    record.resource = "";
  const missing = fields.filter(
    (field) =>
      typeof record[field] !== "string" ||
      (record[field] === "" &&
        !(field === "resource" && options.resourceOptional === true)),
  );
  if (missing.length > 0) {
    throw new SignInError(code, `${source} lacks ${missing.join(", ")}.`);
  }
  const credentials = Object.fromEntries(
    fields.map((field) => [field, record[field]]),
  ) as unknown as Credentials;
  if (!safeIssuer(credentials.issuer))
    throw new SignInError(
      code,
      `${source} names the issuer ${clean(credentials.issuer)}; the secret is sent there, so it must be an https address (http only on this machine).`,
    );
  return credentials;
}

// The secret goes to the issuer's token endpoint, so it must not travel
// in clear text, except to a server on this machine (tests, `pnpm run
// solid`).
function safeIssuer(issuer: string): boolean {
  let url: URL;
  try {
    url = new URL(issuer);
  } catch {
    return false;
  }
  if (url.protocol === "https:") return true;
  return (
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  );
}
