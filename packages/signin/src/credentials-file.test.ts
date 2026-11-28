// Writing an agent's credentials file (specification 1.3, "Creating an
// agent", step 7; ADR-0023): readable by the user only, written whole or
// not at all, and checked by reading it back as the sign-in module does.
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, inject, test } from "vitest";
import { signIn, SignInError, writeCredentialsFile } from "./index.js";

const { owner } = inject("solidAccounts");
const credentials = {
  webId: owner.webId,
  issuer: owner.issuer,
  id: owner.id,
  secret: owner.secret,
  resource: owner.resource,
};

const folders: string[] = [];
afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true });
});
const folder = () => {
  const made = mkdtempSync(join(tmpdir(), "kp-file-"));
  folders.push(made);
  return made;
};

test("writes the five fields readable by the user only, in a folder only the user opens, and the file signs in", async () => {
  const base = folder();
  const path = join(base, "knowledge-pods", "agents", "default.json");

  writeCredentialsFile(path, credentials);

  expect(JSON.parse(readFileSync(path, "utf8"))).toEqual(credentials);
  expect(statSync(path).mode & 0o777).toBe(0o600);
  expect(statSync(join(base, "knowledge-pods", "agents")).mode & 0o777).toBe(
    0o700,
  );
  expect(readdirSync(join(base, "knowledge-pods", "agents"))).toEqual([
    "default.json",
  ]);
  const session = await signIn(path);
  expect(session.webId).toBe(owner.webId);
  await session.close();
});

test("replaces a file that was readable by others with one readable by the user only", () => {
  const path = join(folder(), "default.json");
  writeFileSync(path, "{}");
  chmodSync(path, 0o644);

  writeCredentialsFile(path, credentials);

  expect(statSync(path).mode & 0o777).toBe(0o600);
});

test("refuses credentials with a field missing, and writes nothing", () => {
  const path = join(folder(), "default.json");

  expect(() =>
    writeCredentialsFile(path, { ...credentials, secret: "" }),
  ).toThrow(SignInError);
  expect(() => statSync(path)).toThrow();
});

test("refuses a folder others may write to, where the file could be swapped", () => {
  const base = folder();
  const open = join(base, "agents");
  mkdirSync(open);
  chmodSync(open, 0o777);

  const error: unknown = (() => {
    try {
      writeCredentialsFile(join(open, "default.json"), credentials);
    } catch (caught) {
      return caught;
    }
    return null;
  })();
  expect(error).toBeInstanceOf(SignInError);
  expect((error as SignInError).code).toBe("credentials-file-unprotected");
  expect(readdirSync(open)).toEqual([]);
});
