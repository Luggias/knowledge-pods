// The sign-in module against a fresh Solid server (specification 1.3,
// "Signing in as an agent"; ADR-0023 for the credentials file).
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, inject, test } from "vitest";
import { signIn, SignInError } from "./index.js";

const base = inject("solidServerUrl");
const { owner, reader } = inject("solidAccounts");

// Writes a credentials file with the five fields of specification 1.3.
function credentialsFile(content: object, mode = 0o600): string {
  const path = join(mkdtempSync(join(tmpdir(), "kp-signin-")), "agent.json");
  writeFileSync(path, JSON.stringify(content), { mode });
  chmodSync(path, mode);
  return path;
}

const ownerFile = () =>
  credentialsFile({
    webId: owner.webId,
    issuer: owner.issuer,
    id: owner.id,
    secret: owner.secret,
    resource: owner.resource,
  });

async function errorOf(promise: Promise<unknown>): Promise<SignInError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof SignInError) return error;
    throw error;
  }
  throw new Error("expected a SignInError");
}

test("signs in with a protected credentials file and reads the own Pod", async () => {
  const session = await signIn(ownerFile());
  expect(session.webId).toBe(owner.webId);
  const response = await session.fetch(`${base}owner/`);
  expect(response.status).toBe(200);
});

test("refuses a credentials file that others can read", async () => {
  const path = credentialsFile(
    {
      webId: owner.webId,
      issuer: owner.issuer,
      id: owner.id,
      secret: owner.secret,
      resource: owner.resource,
    },
    0o644,
  );
  const error = await errorOf(signIn(path));
  expect(error.code).toBe("credentials-file-unprotected");
  expect(error.message).toContain(path);
  expect(error.message).not.toContain(owner.secret);
});

test("refuses a credentials file that lacks one of the five fields", async () => {
  const path = credentialsFile({
    webId: owner.webId,
    issuer: owner.issuer,
    id: owner.id,
    secret: owner.secret,
  });
  const error = await errorOf(signIn(path));
  expect(error.code).toBe("credentials-file-invalid");
  expect(error.message).not.toContain(owner.secret);
});

test("refuses when the WebID of the token differs from the file", async () => {
  const path = credentialsFile({
    webId: reader.webId,
    issuer: owner.issuer,
    id: owner.id,
    secret: owner.secret,
    resource: owner.resource,
  });
  const error = await errorOf(signIn(path));
  expect(error.code).toBe("webid-mismatch");
  expect(error.message).toContain(owner.webId);
  expect(error.message).toContain(reader.webId);
  expect(error.message).not.toContain(owner.secret);
});

test("reports credentials the server no longer accepts", async () => {
  const path = credentialsFile({
    webId: owner.webId,
    issuer: owner.issuer,
    id: owner.id,
    secret: `${owner.secret}-not-valid`,
    resource: owner.resource,
  });
  const error = await errorOf(signIn(path));
  expect(error.code).toBe("credentials-invalid");
  expect(error.message).not.toContain(owner.secret);
});
