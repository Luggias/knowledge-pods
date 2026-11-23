// A fetch signed in as a test account, through the sign-in module, for
// the tests of the libraries: they receive a fetch and never sign in
// themselves (ADR-0027).
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { signIn, type SignedIn } from "@knowledge-pods/signin";
import type { TestAccount } from "./solid-server.js";

export async function signedIn(account: TestAccount): Promise<SignedIn> {
  const folder = mkdtempSync(join(tmpdir(), "kp-test-"));
  const path = join(folder, "agent.json");
  writeFileSync(
    path,
    JSON.stringify({
      webId: account.webId,
      issuer: account.issuer,
      id: account.id,
      secret: account.secret,
      resource: account.resource,
    }),
    { mode: 0o600 },
  );
  try {
    return await signIn(path);
  } finally {
    // signIn keeps what it needs to sign in again; the file can go.
    rmSync(folder, { recursive: true });
  }
}
