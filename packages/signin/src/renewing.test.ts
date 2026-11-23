// Signing in again when the server no longer accepts the token
// (review of PR #131, point 1). A connection without a token stands in
// for one whose token has expired: the server answers both with 401.
// The clock is the test's, so that a connection's age can be set.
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

const expired = (): Connection => ({
  fetch: globalThis.fetch,
  close: async () => {},
});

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

// A clock the test moves; the first connection is created at 0.
function clock() {
  let now = 0;
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

test("signs in again once on 401 and repeats the request", async () => {
  const time = clock();
  let signIns = 0;
  const connection = renewing(
    expired(),
    async () => {
      signIns += 1;
      return signedInConnection();
    },
    { now: time.now },
  );
  time.advance(600_000);
  expect((await connection.fetch(privateNote)).status).toBe(200);
  expect((await connection.fetch(privateNote)).status).toBe(200);
  expect(signIns).toBe(1);
  await connection.close();
});

test("signs in once for requests that get 401 at the same time", async () => {
  const time = clock();
  let signIns = 0;
  const connection = renewing(
    expired(),
    async () => {
      signIns += 1;
      return signedInConnection();
    },
    { now: time.now },
  );
  time.advance(600_000);
  const statuses = await Promise.all(
    [1, 2, 3].map(async () => (await connection.fetch(privateNote)).status),
  );
  expect(statuses).toEqual([200, 200, 200]);
  expect(signIns).toBe(1);
  await connection.close();
});

test("a 401 that a fresh token gets too signs in at most once a minute", async () => {
  const time = clock();
  let signIns = 0;
  const connection = renewing(
    expired(),
    () => {
      signIns += 1;
      return Promise.resolve(expired());
    },
    { now: time.now },
  );
  time.advance(600_000);
  for (let i = 0; i < 5; i++)
    expect((await connection.fetch(privateNote)).status).toBe(401);
  expect(signIns).toBe(1);
  time.advance(60_000);
  expect((await connection.fetch(privateNote)).status).toBe(401);
  expect(signIns).toBe(2);
});

test("returns the 401 and keeps the reason when signing in again fails", async () => {
  const time = clock();
  const reason = new Error("server down");
  const connection = renewing(expired(), () => Promise.reject(reason), {
    now: time.now,
  });
  expect(connection.renewalError).toBeUndefined();
  time.advance(600_000);
  expect((await connection.fetch(privateNote)).status).toBe(401);
  expect(connection.renewalError).toBe(reason);
});

test("a failed sign-in is not tried again within a minute", async () => {
  const time = clock();
  let signIns = 0;
  const connection = renewing(
    expired(),
    () => {
      signIns += 1;
      return Promise.reject(new Error("credentials deleted"));
    },
    { now: time.now },
  );
  time.advance(600_000);
  for (let i = 0; i < 5; i++)
    expect((await connection.fetch(privateNote)).status).toBe(401);
  expect(signIns).toBe(1);
  time.advance(60_000);
  await connection.fetch(privateNote);
  expect(signIns).toBe(2);
});

test("a successful renewal clears the reason of an earlier failure", async () => {
  const time = clock();
  let attempt = 0;
  const connection = renewing(
    expired(),
    () => {
      attempt += 1;
      return attempt === 1
        ? Promise.reject(new Error("server down"))
        : signedInConnection();
    },
    { now: time.now },
  );
  time.advance(600_000);
  await connection.fetch(privateNote);
  expect(connection.renewalError).toBeDefined();
  time.advance(60_000);
  expect((await connection.fetch(privateNote)).status).toBe(200);
  expect(connection.renewalError).toBeUndefined();
  await connection.close();
});

test("a failing close of the old session does not lose the new one", async () => {
  const time = clock();
  const connection = renewing(
    {
      fetch: globalThis.fetch,
      close: () => Promise.reject(new Error("logout failed")),
    },
    signedInConnection,
    { now: time.now },
  );
  time.advance(600_000);
  expect((await connection.fetch(privateNote)).status).toBe(200);
  await connection.close();
});
