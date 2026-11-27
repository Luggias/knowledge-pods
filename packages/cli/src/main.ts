#!/usr/bin/env node
// The entry of `kp`: the real files, keychain, terminal and network for
// the program of program.ts.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { createInterface } from "node:readline";
import { systemKeychain } from "@knowledge-pods/signin";
import { run } from "./program.js";

function readFile(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if ((error as { code?: unknown }).code === "ENOENT") return null;
    throw error;
  }
}

function writeFile(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, content, { mode: 0o600 });
}

// Lines of standard input when it is no terminal, read once and handed
// out in order: the way to give a password or a secret in a script,
// never as an argument (ADR-0031).
let piped: Promise<string[]> | null = null;
function pipedLines(): Promise<string[]> {
  piped ??= new Promise((resolve) => {
    const lines: string[] = [];
    const reader = createInterface({ input: process.stdin });
    reader.on("line", (line) => lines.push(line));
    reader.on("close", () => resolve(lines));
  });
  return piped;
}

// One line from the terminal; a hidden one is not echoed.
function fromTerminal(question: string, hidden: boolean): Promise<string> {
  process.stderr.write(question);
  if (!hidden)
    return new Promise((resolve) => {
      const reader = createInterface({ input: process.stdin });
      reader.once("line", (line) => {
        reader.close();
        resolve(line);
      });
    });
  return new Promise((resolve) => {
    const input = process.stdin;
    let answer = "";
    input.setRawMode(true);
    input.resume();
    input.setEncoding("utf8");
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") {
          input.setRawMode(false);
          input.pause();
          input.off("data", onData);
          process.stderr.write("\n");
          resolve(answer);
          return;
        }
        if (char === "\u0003") {
          input.setRawMode(false);
          process.stderr.write("\n");
          process.exit(130);
        }
        if (char === "\u007f" || char === "\b") answer = answer.slice(0, -1);
        else answer += char;
      }
    };
    input.on("data", onData);
  });
}

async function ask(question: string, hidden: boolean): Promise<string> {
  if (process.stdin.isTTY) return fromTerminal(question, hidden);
  const line = (await pipedLines()).shift();
  if (line === undefined)
    throw new Error(`No answer on standard input for: ${question.trim()}`);
  return line;
}

process.exitCode = await run(process.argv.slice(2), {
  env: process.env,
  platform: process.platform,
  home: homedir(),
  readFile,
  writeFile,
  keychain: systemKeychain(),
  ask,
  out: (text) => process.stdout.write(`${text}\n`),
  err: (text) => process.stderr.write(`${text}\n`),
  fetch,
  randomUUID: () => crypto.randomUUID(),
});
