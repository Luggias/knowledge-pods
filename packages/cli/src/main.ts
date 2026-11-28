#!/usr/bin/env node
// The entry of `kp`: the real files, keychain, terminal and network for
// the program of program.ts.
import { homedir } from "node:os";
import {
  readCredentialsFile,
  signIn,
  systemKeychain,
  writeCredentialsFile,
} from "@knowledge-pods/signin";
import { run } from "./program.js";
import {
  fromTerminal,
  lineReader,
  readFileOrNull,
  writeFileAtomic,
} from "./terminal.js";

let piped: ((question: string) => Promise<string>) | null = null;

function ask(question: string, hidden: boolean): Promise<string> {
  if (process.stdin.isTTY)
    return fromTerminal(process.stdin, process.stderr, question, hidden);
  piped ??= lineReader(process.stdin);
  return piped(question);
}

process.exitCode = await run(process.argv.slice(2), {
  env: process.env,
  platform: process.platform,
  home: homedir(),
  readFile: readFileOrNull,
  writeFile: writeFileAtomic,
  keychain: systemKeychain(),
  ask,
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
});
// Standard input may stay open in a script; once the command is done no
// answer is needed, and an open stream would keep the process alive.
process.stdin.destroy();
