// The person's credentials in the operating system's keychain
// (ADR-0031): one entry per WebID, never in a file, the secret never in
// a message. The keychain itself is replaced by a test double, as CI has
// none.
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import {
  deleteOwner,
  KeychainError,
  readOwner,
  signInAsOwner,
  storeOwner,
  type Keychain,
} from "./keychain.js";
import { SignInError, type SignedIn } from "./index.js";

const { member } = inject("solidAccounts");

// A keychain in memory, with a switch for "no keychain on this machine".
function memoryKeychain(available = true): Keychain & {
  entries: Map<string, string>;
} {
  const entries = new Map<string, string>();
  const check = () => {
    if (!available)
      throw new KeychainError(
        "No keychain on this machine; your credentials cannot be stored here.",
      );
  };
  return {
    entries,
    get: (account) => {
      check();
      return Promise.resolve(entries.get(account) ?? null);
    },
    set: (account, secret) => {
      check();
      entries.set(account, secret);
      return Promise.resolve();
    },
    delete: (account) => {
      check();
      return Promise.resolve(entries.delete(account));
    },
  };
}

const credentials = {
  webId: member.webId,
  issuer: member.issuer,
  id: member.id,
  secret: member.secret,
  resource: member.resource,
};

test("stores the five fields under the WebID and reads them back", async () => {
  const keychain = memoryKeychain();

  await storeOwner(keychain, credentials);

  expect([...keychain.entries.keys()]).toEqual([member.webId]);
  expect(await readOwner(keychain, member.webId)).toEqual(credentials);
});

test("credentials entered by hand are stored without the address to delete them", async () => {
  const keychain = memoryKeychain();
  await storeOwner(keychain, { ...credentials, resource: "" });

  expect(await readOwner(keychain, member.webId)).toEqual({
    ...credentials,
    resource: "",
  });
});

test("reads nothing for a WebID without an entry", async () => {
  expect(await readOwner(memoryKeychain(), member.webId)).toBeNull();
});

test("deletes the entry, and says whether there was one", async () => {
  const keychain = memoryKeychain();
  await storeOwner(keychain, credentials);

  expect(await deleteOwner(keychain, member.webId)).toBe(true);
  expect(await deleteOwner(keychain, member.webId)).toBe(false);
  expect(await readOwner(keychain, member.webId)).toBeNull();
});

test("without a keychain nothing is stored, and the error names no secret", async () => {
  const error: unknown = await storeOwner(
    memoryKeychain(false),
    credentials,
  ).catch((caught: unknown) => caught);

  expect(error).toBeInstanceOf(KeychainError);
  expect((error as KeychainError).code).toBe("no-keychain");
  expect((error as Error).message).not.toContain(member.secret);
});

test.each([
  ["an issuer that is no https address", { issuer: "http://pod.example/" }],
  ["an empty secret", { secret: "" }],
])("refuses to store credentials with %s", async (_, wrong) => {
  const keychain = memoryKeychain();
  await expect(
    storeOwner(keychain, { ...credentials, ...wrong }),
  ).rejects.toThrow(SignInError);
  expect(keychain.entries.size).toBe(0);
});

test.each([
  ["no JSON", "not json"],
  [
    "another WebID",
    JSON.stringify({ ...credentials, webId: "https://other.example/#me" }),
  ],
  ["a field missing", JSON.stringify({ ...credentials, secret: undefined })],
])(
  "an entry holding %s counts as invalid, without its content in the message",
  async (_, value) => {
    const keychain = memoryKeychain();
    keychain.entries.set(member.webId, value);

    const error: unknown = await readOwner(keychain, member.webId).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(SignInError);
    expect((error as SignInError).code).toBe("credentials-invalid");
    expect((error as Error).message).not.toContain(member.secret);
  },
);

let session: SignedIn | null = null;
beforeAll(() => {
  session = null;
});
afterAll(async () => {
  await session?.close();
});

test("signs the person in from the keychain", async () => {
  const keychain = memoryKeychain();
  await storeOwner(keychain, credentials);

  session = await signInAsOwner(keychain, member.webId);

  expect(session.webId).toBe(member.webId);
  const response = await session.fetch(`${member.issuer}member/`);
  await response.body?.cancel();
  expect(response.status).toBe(200);
});

test("without an entry, signing in says to log in first", async () => {
  const error: unknown = await signInAsOwner(
    memoryKeychain(),
    member.webId,
  ).catch((caught: unknown) => caught);

  expect(error).toBeInstanceOf(SignInError);
  expect((error as SignInError).code).toBe("not-signed-in");
});
