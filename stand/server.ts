// Starts the stand's Solid server (task A.5, ADR-0064): Community Solid
// Server on this machine, over HTTPS under this machine's name in the
// local network, with its data outside the repository. The first start
// makes a certificate authority of the stand's own and the server's
// certificate with it; the authority's key is deleted right after, so
// nothing else can be signed in its name. Runs until it is stopped.
import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  dataFolder,
  readServer,
  secrets,
  serverUrl,
  tls,
  writeServer,
  type ServerAddress,
} from "./files.ts";

// The name the other laptop reaches this machine under: KP_STAND_HOST,
// or the name macOS announces in the local network.
function thisMachine(): string {
  const given = process.env.KP_STAND_HOST;
  if (given !== undefined && given !== "") return given;
  if (process.platform !== "darwin")
    throw new Error(
      "Give this machine's name in the network as KP_STAND_HOST.",
    );
  const name = execFileSync("scutil", ["--get", "LocalHostName"], {
    encoding: "utf8",
  }).trim();
  return `${name}.local`.toLowerCase();
}

function certificate(host: string): void {
  mkdirSync(secrets, { recursive: true, mode: 0o700 });
  const work = mkdtempSync(join(tmpdir(), "kp-stand-"));
  const openssl = (...args: string[]) =>
    execFileSync("openssl", args, { stdio: ["ignore", "ignore", "inherit"] });
  try {
    const authorityKey = join(work, "ca.key");
    const authorityConfig = join(work, "ca.cnf");
    writeFileSync(
      authorityConfig,
      [
        "[req]",
        "distinguished_name = name",
        "x509_extensions = authority",
        "prompt = no",
        "[name]",
        "CN = Knowledge Pods stand",
        "[authority]",
        "basicConstraints = critical, CA:TRUE, pathlen:0",
        "keyUsage = critical, keyCertSign",
        "",
      ].join("\n"),
    );
    openssl(
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      authorityKey,
      "-out",
      tls.authority,
      "-days",
      "14",
      "-config",
      authorityConfig,
    );
    const request = join(work, "server.csr");
    openssl(
      "req",
      "-new",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      tls.key,
      "-out",
      request,
      "-subj",
      `/CN=${host}`,
    );
    const extensions = join(work, "server.ext");
    writeFileSync(
      extensions,
      [
        `subjectAltName = DNS:${host}`,
        "basicConstraints = critical, CA:FALSE",
        "keyUsage = critical, digitalSignature, keyEncipherment",
        "extendedKeyUsage = serverAuth",
        "",
      ].join("\n"),
    );
    openssl(
      "x509",
      "-req",
      "-in",
      request,
      "-CA",
      tls.authority,
      "-CAkey",
      authorityKey,
      "-CAserial",
      join(work, "ca.srl"),
      "-CAcreateserial",
      "-out",
      tls.certificate,
      "-days",
      "14",
      "-extfile",
      extensions,
    );
  } finally {
    // The authority's key goes with the folder.
    rmSync(work, { recursive: true });
  }
}

const port = Number(process.env.KP_STAND_PORT ?? "3000");
let address: ServerAddress | null = readServer();
if (
  address === null ||
  !existsSync(tls.certificate) ||
  !existsSync(tls.key) ||
  !existsSync(tls.authority)
) {
  // The WebIDs hold the name, so it stays once people are set up.
  address = address ?? { host: thisMachine(), port };
  certificate(address.host);
  writeServer(address);
  console.log(`Made the stand's certificate for ${address.host}.`);
}
console.log(
  [
    `The stand's Solid server: ${serverUrl(address)}`,
    `Its data: ${dataFolder}`,
    `The authority both laptops trust: ${tls.authority}`,
  ].join("\n"),
);

const entry = join(
  dirname(
    createRequire(import.meta.url).resolve(
      "@solid/community-server/package.json",
    ),
  ),
  "bin",
  "server.js",
);
const server = spawn(
  process.execPath,
  [
    entry,
    "-c",
    "@css:config/https-file-cli.json",
    // An account links only WebIDs in its own Pods (ADR-0085).
    fileURLToPath(new URL("../test/own-webids-only.json", import.meta.url)),
    "-f",
    dataFolder,
    "-p",
    address.port.toString(),
    "-b",
    serverUrl(address),
    "--httpsKey",
    tls.key,
    "--httpsCert",
    tls.certificate,
  ],
  {
    stdio: "inherit",
    // The server checks a token by reading the WebID and the keys at
    // its own address, so it has to trust its own certificate.
    env: { ...process.env, NODE_EXTRA_CA_CERTS: tls.authority },
  },
);
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => server.kill(signal));
server.on("exit", (code) => {
  process.exitCode = code ?? 0;
});
