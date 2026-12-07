// Where the stand keeps what is not in the repository (ADR-0064): the
// Solid server's data outside the repository, and the passwords, the
// certificate and the record of the stand's own client credentials in
// a git-ignored folder of it, readable by this user only.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { modelChecker, modelClassifier } from "@knowledge-pods/memory";
import { prepared, type Stand } from "./stand.ts";

/** The Solid server's data folder, outside the repository. */
export const dataFolder = join(
  process.env.KP_STAND_HOME ?? join(homedir(), ".kp-stand"),
  "css",
);

/**
 * The git-ignored folder of the stand's secrets: `.data/stand` of the
 * repository's main checkout (`.data/` is ignored), so that every
 * worktree of it finds the same passwords and certificate.
 */
export const secrets = join(
  dirname(
    execFileSync(
      "git",
      ["rev-parse", "--path-format=absolute", "--git-common-dir"],
      { cwd: import.meta.dirname, encoding: "utf8" },
    ).trim(),
  ),
  ".data",
  "stand",
);
export const tls = {
  authority: join(secrets, "ca.crt"),
  key: join(secrets, "server.key"),
  certificate: join(secrets, "server.crt"),
};
const serverFile = join(secrets, "server.json");
const passwordsFile = join(secrets, "passwords.json");
const ownFile = join(secrets, "own-credentials.json");

function secretsFolder(): void {
  mkdirSync(secrets, { recursive: true, mode: 0o700 });
  chmodSync(secrets, 0o700);
}

function readJson<T>(path: string): T | null {
  return existsSync(path)
    ? (JSON.parse(readFileSync(path, "utf8")) as T)
    : null;
}

function writeSecret(path: string, value: unknown): void {
  secretsFolder();
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  chmodSync(path, 0o600);
}

/** The name and port the stand's server is reached under. */
export interface ServerAddress {
  host: string;
  port: number;
}

export const readServer = () => readJson<ServerAddress>(serverFile);
export const writeServer = (address: ServerAddress) => {
  writeSecret(serverFile, address);
};
export const serverUrl = (address: ServerAddress) =>
  `https://${address.host}:${address.port.toString()}/`;

/**
 * The account passwords of the stand, made at random the first time and
 * kept in the git-ignored file; never printed.
 */
export function passwords(): Record<string, string> {
  const kept = readJson<Record<string, string>>(passwordsFile) ?? {};
  let made = false;
  for (const person of prepared.people)
    if (kept[person.pod] === undefined) {
      kept[person.pod] = randomBytes(18).toString("base64url");
      made = true;
    }
  if (made) writeSecret(passwordsFile, kept);
  return kept;
}

export const readOwn = () => readJson<Record<string, string[]>>(ownFile);
export const writeOwn = (own: Record<string, string[]>) => {
  writeSecret(ownFile, own);
};

/** The stand as the scripts use it: its server, passwords and model. */
export function theStand(): Stand {
  const address = readServer();
  if (address === null)
    throw new Error(
      "The stand's server has not run yet. Start it with npm run stand:server.",
    );
  // This process trusts the stand's own authority beside the usual
  // ones; nothing is installed on the machine for it.
  setDefaultCACertificates([
    ...getCACertificates("default"),
    readFileSync(tls.authority, "utf8"),
  ]);
  const own = readOwn();
  return {
    server: serverUrl(address),
    passwords: passwords(),
    // The documented setup (ADR-0056), called without any session, as
    // the memory server calls it: the model never sees a Solid token.
    classifier: modelClassifier({
      ...prepared.classification,
      fetch: globalThis.fetch,
    }),
    checker: modelChecker({
      ...prepared.classification,
      fetch: globalThis.fetch,
    }),
    ...(own === null ? {} : { own }),
    report: (text) => {
      console.log(text);
    },
  };
}
