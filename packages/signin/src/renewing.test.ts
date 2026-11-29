// Signing in again when the server no longer accepts the token
// (review of PR #131, point 1). A connection without a token stands in
// for one whose token has expired: the server answers both with 401.
// The clock is the test's, so that a connection's age can be set.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { localServer } from "../../../test/local-server.js";
import { signIn } from "./index.js";
import { ownServers, renewing, type Connection } from "./renewing.js";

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

// A connection that believes itself signed in but whose token the
// server no longer accepts: it sends no token, so it gets 401.
const rejected = (): Connection => ({
  fetch: globalThis.fetch,
  active: () => true,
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
    rejected(),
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
    rejected(),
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
    rejected(),
    () => {
      signIns += 1;
      return Promise.resolve(rejected());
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
  const connection = renewing(rejected(), () => Promise.reject(reason), {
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
    rejected(),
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
    rejected(),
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
      active: () => true,
      close: () => Promise.reject(new Error("logout failed")),
    },
    signedInConnection,
    { now: time.now },
  );
  time.advance(600_000);
  expect((await connection.fetch(privateNote)).status).toBe(200);
  await connection.close();
});

// A connection whose session has expired by its own clock, and that
// counts the requests it would have sent without a token.
function expired() {
  const sent = { count: 0 };
  const connection: Connection = {
    fetch: (input, init) => {
      sent.count += 1;
      return globalThis.fetch(input, init);
    },
    active: () => false,
    close: async () => {},
  };
  return { connection, sent };
}

test("signs in before sending when the session has expired", async () => {
  const time = clock();
  const old = expired();
  let signIns = 0;
  const connection = renewing(
    old.connection,
    async () => {
      signIns += 1;
      return signedInConnection();
    },
    { now: time.now },
  );
  time.advance(600_000);
  expect((await connection.fetch(privateNote)).status).toBe(200);
  expect(signIns).toBe(1);
  expect(old.sent.count).toBe(0);
  await connection.close();
});

test("sends nothing without a token when signing in is not possible", async () => {
  const time = clock();
  const old = expired();
  const connection = renewing(
    old.connection,
    () => Promise.reject(new Error("server down")),
    { now: time.now },
  );
  time.advance(600_000);
  expect((await connection.fetch(privateNote)).status).toBe(401);
  expect((await connection.fetch(privateNote)).status).toBe(401);
  expect(old.sent.count).toBe(0);
});

test("an expired session within the minimum age leaves a reason", async () => {
  const time = clock();
  const old = expired();
  const connection = renewing(old.connection, signedInConnection, {
    now: time.now,
  });
  time.advance(10_000);
  expect((await connection.fetch(privateNote)).status).toBe(401);
  expect(old.sent.count).toBe(0);
  expect(String(connection.renewalError)).toContain("60 seconds");
});

test("after close nothing is sent and nothing signs in again, also when the minimum age has passed", async () => {
  const time = clock();
  let signIns = 0;
  let sent = 0;
  const connection = renewing(
    {
      fetch: (input, init) => {
        sent += 1;
        return globalThis.fetch(input, init);
      },
      active: () => true,
      close: () => Promise.resolve(),
    },
    async () => {
      signIns += 1;
      return signedInConnection();
    },
    { now: time.now },
  );
  await connection.close();
  time.advance(600_000);
  expect((await connection.fetch(privateNote)).status).toBe(401);
  expect(signIns).toBe(0);
  expect(sent).toBe(0);
});

// A connection whose answers and state the test controls.
function controlled() {
  const state = {
    active: true,
    sent: 0,
    answers: [] as (() => Promise<Response>)[],
  };
  const connection: Connection = {
    fetch: () => {
      state.sent += 1;
      const next = state.answers.shift();
      return next ? next() : Promise.resolve(new Response("ok"));
    },
    active: () => state.active,
    close: () => Promise.resolve(),
  };
  return { connection, state };
}

test("a repeated request checks again that the connection is active", async () => {
  const time = clock();
  const x = controlled();
  const y = controlled();
  let releaseA: (response: Response) => void = () => {};
  x.state.answers.push(
    () => new Promise((resolve) => (releaseA = resolve)),
    () => Promise.resolve(new Response(null, { status: 401 })),
  );
  const connection = renewing(
    x.connection,
    () => Promise.resolve(y.connection),
    {
      now: time.now,
    },
  );
  time.advance(600_000);
  const a = connection.fetch("https://example.org/a");
  const b = await connection.fetch("https://example.org/b");
  expect(b.status).toBe(200);
  expect(y.state.sent).toBe(1);
  y.state.active = false;
  releaseA(new Response(null, { status: 401 }));
  expect((await a).status).toBe(401);
  expect(y.state.sent).toBe(1);
});

test("a repeated request is not sent when close came in between", async () => {
  const time = clock();
  const x = controlled();
  const y = controlled();
  let openGate: () => void = () => {};
  const gate = new Promise<void>((resolve) => (openGate = resolve));
  x.state.answers.push(() =>
    Promise.resolve(
      new Response(new ReadableStream({ cancel: () => gate }), { status: 401 }),
    ),
  );
  const connection = renewing(
    x.connection,
    () => Promise.resolve(y.connection),
    {
      now: time.now,
    },
  );
  time.advance(600_000);
  const request = connection.fetch("https://example.org/a");
  await new Promise((resolve) => setTimeout(resolve, 20));
  await connection.close();
  openGate();
  expect((await request).status).toBe(401);
  expect(y.state.sent).toBe(0);
});

test("close during a pending sign-in waits for it and closes the new session", async () => {
  const time = clock();
  let finish: (connection: Connection) => void = () => {};
  let newClosed = false;
  // Resolves once the sign-in has started, which happens only after the
  // server answered 401: waiting for it, not for a fixed time, keeps the
  // test right on a loaded machine.
  let started: () => void = () => {};
  const signInStarted = new Promise<void>((resolve) => {
    started = resolve;
  });
  const connection = renewing(
    rejected(),
    () =>
      new Promise<Connection>((resolve) => {
        finish = resolve;
        started();
      }),
    { now: time.now },
  );
  time.advance(600_000);
  const request = connection.fetch(privateNote);
  await signInStarted;
  const closing = connection.close();
  finish({
    fetch: globalThis.fetch,
    active: () => true,
    close: () => {
      newClosed = true;
      return Promise.resolve();
    },
  });
  await closing;
  expect(newClosed).toBe(true);
  expect((await request).status).toBe(401);
});

test("a 401 from a server the connection does not renew for is returned as it is, and uses up no attempt", async () => {
  // The server of someone else decides what it answers: its 401 must
  // not make the user's agent sign in at its own issuer, nor take the
  // one attempt of that minute from a real 401 of the own Pod.
  const foreign = await localServer((_, response) => {
    response.statusCode = 401;
    response.end();
  });
  const time = clock();
  let signIns = 0;
  const connection = renewing(
    rejected(),
    async () => {
      signIns += 1;
      return signedInConnection();
    },
    { now: time.now, renewsFor: (url) => url.startsWith(base) },
  );
  time.advance(600_000);
  try {
    for (const input of [
      `${foreign.url}memory/`,
      new URL(`${foreign.url}memory/`),
      new Request(`${foreign.url}memory/`),
    ])
      expect((await connection.fetch(input)).status).toBe(401);
    expect(signIns).toBe(0);
    expect(connection.renewalError).toBeUndefined();
    // The attempt is still there for the own server.
    expect((await connection.fetch(privateNote)).status).toBe(200);
    expect(signIns).toBe(1);
  } finally {
    await connection.close();
    await foreign.close();
  }
});

test("the own servers are the origins of the issuer and of the WebID, and nothing that only looks like them", () => {
  const own = ownServers(
    "https://id.example/",
    "https://pod.example:8443/lukas/knowledge-pods/agents/default#id",
  );
  for (const url of [
    "https://id.example/.oidc/token",
    "https://pod.example:8443/lukas/knowledge-pods/memory/",
    "HTTPS://ID.EXAMPLE:443/x",
  ])
    expect(own(url), url).toBe(true);
  for (const url of [
    "https://pod.example/lukas/",
    "http://id.example/",
    "https://id.example.evil.test/",
    "https://id.example@evil.test/",
    "https://evil.test/https://id.example/",
    "//id.example/",
    "/memory/",
    "",
  ])
    expect(own(url), url).toBe(false);
  // An IPv6 address and a trailing dot are origins of their own.
  const v6 = ownServers("http://[::1]:3000/", "http://[::1]:3000/a/card#me");
  expect(v6("http://[0:0:0:0:0:0:0:1]:3000/a/")).toBe(true);
  expect(v6("http://127.0.0.1:3000/a/")).toBe(false);
  expect(own("https://id.example./x")).toBe(false);
  // An address that names no server is on none, also when the
  // credentials hold one like it.
  expect(ownServers("data:text/plain,x", "blob:x")("data:text/plain,y")).toBe(
    false,
  );
});
