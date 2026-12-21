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
import {
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReadStream } from "node:tty";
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

// The person's editor ($VISUAL, then $EDITOR, else vi) on a file only
// they can read, in a folder only they can open (privacy.md is the
// owner's alone); the file is deleted afterwards. The path reaches the
// shell through a variable, never as part of the command line.
function editText(text: string): Promise<string | null> {
  const editor = process.env.VISUAL ?? process.env.EDITOR ?? "vi";
  const folder = mkdtempSync(join(tmpdir(), "kp-privacy-"));
  const file = join(folder, "privacy.md");
  writeFileSync(file, text, { mode: 0o600 });
  const done = new Promise<string | null>((resolve) => {
    const child = spawn(
      process.platform === "win32"
        ? `${editor} "%KP_FILE%"`
        : `${editor} "$KP_FILE"`,
      {
        shell: true,
        stdio: "inherit",
        env: { ...process.env, KP_FILE: file },
      },
    );
    child.on("error", () => resolve(null));
    child.on("exit", (code) =>
      resolve(code === 0 ? readFileSync(file, "utf8") : null),
    );
  });
  return done.finally(() => rmSync(folder, { recursive: true, force: true }));
}

let piped: ((question: string) => Promise<string>) | null = null;

// A text given as `-` (kp remember) is read from standard input to its
// end; the answers to the memory server's question then come from the
// terminal itself, and without one the memory server asks nothing, so
// the items wait (specification 1.5).
let inputRead = false;
// In an object, so that the end of the program sees what `ask` opened.
const opened: { terminal?: ReadStream } = {};

async function readInput(): Promise<string> {
  inputRead = true;
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin)
    chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks).toString("utf8");
}

// The terminal itself, once standard input was read for a text given as
// `-`; false when there is none to open.
function answersFromTerminal(): boolean {
  try {
    opened.terminal ??= new ReadStream(openSync("/dev/tty", "r"));
    return true;
  } catch {
    return false;
  }
}

// Whether the input of the answers ended: the terminal itself after a
// text given as `-`, otherwise standard input.
function inputEnded(): boolean {
  return (inputRead ? opened.terminal : process.stdin)?.readableEnded === true;
}

function ask(question: string, hidden: boolean): Promise<string> {
  if (inputRead) {
    if (!answersFromTerminal() || opened.terminal === undefined)
      return Promise.reject(new Error(`No terminal for: ${question.trim()}`));
    return fromTerminal(opened.terminal, process.stderr, question, hidden);
  }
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
  readInput,
  answersFromTerminal,
  inputEnded,
  openUrl,
  editText,
  untilStopped: () =>
    new Promise((resolve) => {
      process.once("SIGINT", () => resolve());
      process.once("SIGTERM", () => resolve());
    }),
});
// Standard input may stay open in a script; once the command is done no
// answer is needed, and an open stream would keep the process alive.
process.stdin.destroy();
opened.terminal?.destroy();
