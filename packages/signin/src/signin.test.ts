// The sign-in module against a fresh Solid server (specification 1.3,
// "Signing in as an agent"; ADR-0023 for the credentials file).
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, expect, inject, test, vi } from "vitest";
import { localServer } from "../../../test/local-server.js";
import { signIn, SignInError, signInWith } from "./index.js";

const base = inject("solidServerUrl");
const { owner, reader } = inject("solidAccounts");

const folders: string[] = [];
afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true });
});

// Writes a credentials file with the five fields of specification 1.3.
function credentialsFile(content: object, mode = 0o600): string {
  const folder = mkdtempSync(join(tmpdir(), "kp-signin-"));
  folders.push(folder);
  const path = join(folder, "agent.json");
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

// A resource only the owner may read: without a token it gives 401.
const privateNote = `${base}owner/signin-${crypto.randomUUID()}.txt`;

test("signs in with a protected credentials file and reads the own Pod", async () => {
  const session = await signIn(ownerFile());
  expect(session.webId).toBe(owner.webId);
  const written = await session.fetch(privateNote, {
    method: "PUT",
    headers: { "content-type": "text/plain" },
    body: "private",
  });
  expect(written.ok).toBe(true);
  expect((await fetch(privateNote)).status).toBe(401);
  expect((await session.fetch(privateNote)).status).toBe(200);
  await session.close();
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

test("reports a missing credentials file with the next step", async () => {
  const folder = mkdtempSync(join(tmpdir(), "kp-signin-"));
  folders.push(folder);
  const path = join(folder, "agent.json");
  const error = await errorOf(signIn(path));
  expect(error.code).toBe("credentials-file-missing");
  expect(error.message).toContain(path);
  expect(error.message).toContain("kp agent add");
});

test("tells a server that does not answer from refused credentials", async () => {
  const path = credentialsFile({
    webId: owner.webId,
    issuer: "http://127.0.0.1:1/",
    id: owner.id,
    secret: owner.secret,
    resource: owner.resource,
  });
  const error = await errorOf(signIn(path));
  expect(error.code).toBe("server-unreachable");
  expect(error.message).toContain("http://127.0.0.1:1/");
  expect(error.message).not.toContain(owner.secret);
});

test("names an issuer without the control characters it holds", async () => {
  const path = credentialsFile({
    webId: owner.webId,
    issuer: "http://127.0.0.1:1/\u001b[31m",
    id: owner.id,
    secret: owner.secret,
    resource: owner.resource,
  });
  const error = await errorOf(signIn(path));
  expect(error.code).toBe("server-unreachable");
  expect(error.message).not.toContain("\u001b");
  // It names where the issuer came from.
  expect(error.message).toContain(`the issuer in ${path} may be wrong`);
});

// Root reads every file, so the permissions cannot make it fail.
const asRoot = process.getuid?.() === 0;

test.skipIf(asRoot)(
  "reports a credentials file it cannot read, without calling it missing",
  async () => {
    const path = ownerFile();
    chmodSync(path, 0o200);
    const unreadable = await errorOf(signIn(path));
    expect(unreadable.code).toBe("credentials-file-unreadable");
    expect(unreadable.message).toContain(path);
    chmodSync(path, 0o600);
    const closedFolder = dirname(path);
    chmodSync(closedFolder, 0o000);
    try {
      const hidden = await errorOf(signIn(path));
      expect(hidden.code).toBe("credentials-file-unreadable");
    } finally {
      chmodSync(closedFolder, 0o700);
    }
  },
);

test("a server that answers but is no identity provider is not called down", async () => {
  const path = credentialsFile({
    webId: owner.webId,
    issuer: `${base}owner/`,
    id: owner.id,
    secret: owner.secret,
    resource: owner.resource,
  });
  const error = await errorOf(signIn(path));
  expect(error.code).toBe("signin-failed");
  expect(error.message).toContain(`${base}owner/`);
  expect(error.message).not.toContain(owner.secret);
});

test("a path that is no regular file is refused", async () => {
  const folder = mkdtempSync(join(tmpdir(), "kp-signin-"));
  folders.push(folder);
  chmodSync(folder, 0o700);
  const error = await errorOf(signIn(folder));
  expect(error.code).toBe("credentials-file-unreadable");
  expect(error.message).toContain(folder);
});

test("an issuer without https is refused, except on this machine", async () => {
  const path = credentialsFile({
    webId: owner.webId,
    issuer: "http://solid.example.org/",
    id: owner.id,
    secret: owner.secret,
    resource: owner.resource,
  });
  const error = await errorOf(signIn(path));
  expect(error.code).toBe("credentials-file-invalid");
  expect(error.message).toContain("https");
  expect(error.message).not.toContain(owner.secret);
});

test("close ends the session: no token is sent and nothing signs in again", async () => {
  const session = await signIn(ownerFile());
  expect((await session.fetch(privateNote)).status).toBe(200);
  expect(session.renewalError).toBeUndefined();
  await session.close();
  expect((await session.fetch(privateNote)).status).toBe(401);
  // The Pod root is public: an anonymous request would get 200, so a
  // 401 shows that nothing was sent.
  expect((await fetch(`${base}owner/`)).status).toBe(200);
  expect((await session.fetch(`${base}owner/`)).status).toBe(401);
});

test("a real session past its expiry sends nothing anonymously", async () => {
  const session = await signIn(ownerFile());
  expect((await session.fetch(`${base}owner/`)).status).toBe(200);
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(Date.now() + 601_000);
    // Inrupt's session is past its expiration date; the minimum age of
    // 60 seconds (measured on another clock) refuses a new sign-in, so
    // the request must not leave at all, not even to a public address.
    expect((await session.fetch(`${base}owner/`)).status).toBe(401);
  } finally {
    vi.useRealTimers();
    await session.close();
  }
});

test("a 401 of the own server still asks for a new sign-in", async () => {
  // CSS answers a signed-in session with 401 on a path it encodes
  // differently. The session is young, so the renewal is refused and
  // leaves its reason: had the own server's 401 not asked for one,
  // there would be none. Guards against a rule that turns off renewal.
  const session = await signIn(ownerFile());
  try {
    expect((await session.fetch(`${base}owner/`)).status).toBe(200);
    expect(session.renewalError).toBeUndefined();
    expect((await session.fetch(`${base}owner/a;b`)).status).toBe(401);
    expect(String(session.renewalError)).toContain("less than 60 seconds");
  } finally {
    await session.close();
  }
});

test("the signed-in fetch follows no redirect", async () => {
  const session = await signIn(ownerFile());
  const foreign = await localServer((request, response) => {
    if (request.url === "/target") {
      response.end("followed");
      return;
    }
    response.writeHead(307, { location: "/target" });
    response.end();
  });
  try {
    expect((await session.fetch(`${foreign.url}start`)).status).toBe(307);
  } finally {
    await foreign.close();
    await session.close();
  }
});

test("a FIFO at the path is refused without hanging", async () => {
  const folder = mkdtempSync(join(tmpdir(), "kp-signin-"));
  folders.push(folder);
  const path = join(folder, "agent.json");
  execFileSync("mkfifo", ["-m", "600", path]);
  const error = await errorOf(signIn(path));
  expect(error.code).toBe("credentials-file-unreadable");
});

test.each([
  ["an empty id", { id: "" }],
  ["an issuer that is no https address", { issuer: "http://pod.example/" }],
])(
  "signInWith refuses credentials with %s before anything is sent",
  async (_, wrong) => {
    const error = await errorOf(
      signInWith(
        {
          webId: owner.webId,
          issuer: owner.issuer,
          id: owner.id,
          secret: owner.secret,
          resource: owner.resource,
          ...wrong,
        },
        "the test",
      ),
    );
    expect(error.code).toBe("credentials-invalid");
  },
);

test("a 401 from another server than the issuer's or the WebID's does not sign in again", async () => {
  const foreign = await localServer((_, response) => {
    response.statusCode = 401;
    response.end();
  });
  const session = await signIn(ownerFile());
  try {
    expect((await session.fetch(`${foreign.url}memory/`)).status).toBe(401);
    // A renewal that was tried, or refused because the session is
    // young, leaves its reason; none means that none was tried.
    expect(session.renewalError).toBeUndefined();
  } finally {
    await session.close();
    await foreign.close();
  }
});
