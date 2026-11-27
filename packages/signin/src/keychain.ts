// The person's client credentials in the operating system's keychain
// (ADR-0031): macOS Keychain, Windows Credential Manager or the Secret
// Service on Linux, through `@napi-rs/keyring`, one entry per WebID.
// Never in a file: without a keychain nothing is stored. The secret
// never appears in a message.
import { AsyncEntry } from "@napi-rs/keyring";
import {
  checkCredentials,
  SignInError,
  signInWith,
  type Credentials,
  type SignedIn,
} from "./index.js";

/** The keychain as the owner commands use it; replaced in tests. */
export interface Keychain {
  get(account: string): Promise<string | null>;
  set(account: string, secret: string): Promise<void>;
  /** Resolves whether there was an entry to delete. */
  delete(account: string): Promise<boolean>;
}

/** There is no keychain on this machine, or it refused the request. */
export class KeychainError extends Error {
  readonly code = "no-keychain";
  override name = "KeychainError";
}

// The service of every entry; the account is the person's WebID.
const service = "knowledge-pods";

const unavailable = () =>
  new KeychainError(
    "No keychain on this machine; your credentials cannot be stored here.",
  );

/** The operating system's keychain. */
export function systemKeychain(): Keychain {
  // Every failure of the keychain is reported alike: its own message may
  // name the entry, and none of them can be repaired from here.
  const guarded = async <T>(call: () => Promise<T>): Promise<T> => {
    try {
      return await call();
    } catch {
      throw unavailable();
    }
  };
  return {
    get: (account) =>
      guarded(() => new AsyncEntry(service, account).getPassword()),
    set: (account, secret) =>
      guarded(() => new AsyncEntry(service, account).setPassword(secret)),
    delete: (account) =>
      guarded(() => new AsyncEntry(service, account).deleteCredential()),
  };
}

const source = (webId: string) => `the keychain entry for ${webId}`;

/** Stores the person's credentials under their WebID. */
export async function storeOwner(
  keychain: Keychain,
  credentials: Credentials,
): Promise<void> {
  const checked = checkCredentials(
    credentials,
    "the new credentials",
    "credentials-invalid",
    { resourceOptional: true },
  );
  await keychain.set(checked.webId, JSON.stringify(checked));
}

/** The person's credentials, or null when there is no entry. */
export async function readOwner(
  keychain: Keychain,
  webId: string,
): Promise<Credentials | null> {
  const value = await keychain.get(webId);
  if (value === null) return null;
  let content: unknown;
  try {
    content = JSON.parse(value);
  } catch {
    throw new SignInError(
      "credentials-invalid",
      `${source(webId)} is not valid JSON. Run kp owner login again.`,
    );
  }
  const credentials = checkCredentials(
    content,
    source(webId),
    "credentials-invalid",
    { resourceOptional: true },
  );
  if (credentials.webId !== webId)
    throw new SignInError(
      "credentials-invalid",
      `${source(webId)} names another WebID. Run kp owner login again.`,
    );
  return credentials;
}

/** Deletes the entry; resolves whether there was one. */
export async function deleteOwner(
  keychain: Keychain,
  webId: string,
): Promise<boolean> {
  return keychain.delete(webId);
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
  return signInWith(credentials, source(webId));
}
