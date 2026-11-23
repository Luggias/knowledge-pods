// Signing in again when the server no longer accepts the token
// (review of PR #131, point 1). A connection without a token stands in
// for one whose token has expired: the server answers both with 401.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { signIn } from "./index.js";
import { renewing, type Connection } from "./renewing.js";

const base = inject("solidServerUrl");
const { owner } = inject("solidAccounts");
const folder = mkdtempSync(join(tmpdir(), "kp-renewing-"));
afterAll(() => rmSync(folder, { recursive: true }));

// A resource only the owner may read: without a token it gives 401.
const privateNote = `${base}owner/renewing-${crypto.randomUUID()}.txt`;
beforeAll(async () => {
  const connection = await signedInConnection();
  await connection.fetch(privateNote, {
    method: "PUT",
    headers: { "content-type": "text/plain" },
    body: "private",
  });
  await connection.close();
  expect((await fetch(privateNote)).status).toBe(401);
});

const expired: Connection = { fetch: globalThis.fetch, close: async () => {} };

async function signedInConnection(): Promise<Connection> {
  const path = join(folder, `${crypto.randomUUID()}.json`);
  writeFileSync(
    path,
    JSON.stringify({
      webId: owner.webId,
      issuer: owner.issuer,
      id: owner.id,
      secret: owner.secret,
      resource: owner.resource,
    }),
    { mode: 0o600 },
  );
  return signIn(path);
}

test("signs in again once on 401 and repeats the request", async () => {
  let signIns = 0;
  const connection = renewing(expired, async () => {
    signIns += 1;
    return signedInConnection();
  });
  expect((await connection.fetch(privateNote)).status).toBe(200);
  expect((await connection.fetch(privateNote)).status).toBe(200);
  expect(signIns).toBe(1);
  await connection.close();
});

test("signs in once for requests that get 401 at the same time", async () => {
  let signIns = 0;
  const connection = renewing(expired, async () => {
    signIns += 1;
    return signedInConnection();
  });
  const statuses = await Promise.all(
    [1, 2, 3].map(async () => (await connection.fetch(privateNote)).status),
  );
  expect(statuses).toEqual([200, 200, 200]);
  expect(signIns).toBe(1);
  await connection.close();
});

test("returns the 401 when signing in again fails", async () => {
  const connection = renewing(expired, () =>
    Promise.reject(new Error("server down")),
  );
  expect((await connection.fetch(privateNote)).status).toBe(401);
});
