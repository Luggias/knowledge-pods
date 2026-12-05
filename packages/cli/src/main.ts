#!/usr/bin/env node
// The entry of `kp`: the real files, keychain, terminal and network for
// the program of program.ts.
import {
  accountHome,
  readCredentialsFile,
  signIn,
  systemKeychain,
  writeCredentialsFile,
} from "@knowledge-pods/signin";
import { spawn } from "node:child_process";
import { run } from "./program.js";
import {
  fromTerminal,
  lineReader,
  readFileOrNull,
  writeFileAtomic,
} from "./terminal.js";

// The default browser opens the address; if none does, the address
// printed is enough.
function openUrl(url: string): void {
  const [command, args] =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
        ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
        : ["xdg-open", [url]];
  const child = spawn(command, args, { detached: true, stdio: "ignore" });
  child.on("error", () => {});
  child.unref();
}

let piped: ((question: string) => Promise<string>) | null = null;

function ask(question: string, hidden: boolean): Promise<string> {
  if (process.stdin.isTTY)
    return fromTerminal(process.stdin, process.stderr, question, hidden);
  piped ??= lineReader(process.stdin);
  return piped(question);
}

// The home folder of the user account, as the memory server reads it
// (specification 1.5), so that both use the same configuration.
let home = "";
try {
  home = accountHome();
} catch (error) {
  process.stderr.write(`${(error as Error).message}\n`);
  process.exit(1);
}

process.exitCode = await run(process.argv.slice(2), {
  env: process.env,
  platform: process.platform,
  home,
  readFile: readFileOrNull,
  writeFile: writeFileAtomic,
  keychain: systemKeychain(),
  ask,
  interactive: process.stdin.isTTY === true,
  out: (text) => process.stdout.write(`${text}\n`),
  err: (text) => process.stderr.write(`${text}\n`),
  fetch,
  randomUUID: () => crypto.randomUUID(),
  readCredentials: (path) => {
    try {
      return readCredentialsFile(path);
    } catch {
      return null;
    }
  },
  writeCredentials: writeCredentialsFile,
  signInAgent: signIn,
  openUrl,
  untilStopped: () =>
    new Promise((resolve) => {
      process.once("SIGINT", () => resolve());
      process.once("SIGTERM", () => resolve());
    }),
});
// Standard input may stay open in a script; once the command is done no
// answer is needed, and an open stream would keep the process alive.
process.stdin.destroy();
