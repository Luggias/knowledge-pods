#!/usr/bin/env node
// The memory server as a harness starts it, over MCP stdio (ADR-0022).
// Messages go to standard error: standard output carries the protocol.
import { readFileSync } from "node:fs";
import {
  accountHome,
  readStartValues,
  signIn,
  SignInError,
  StartValuesError,
} from "@knowledge-pods/signin";
import { serveOverStdio } from "./lifecycle.js";
import { startMemoryServer } from "./start.js";

function readFile(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

try {
  const values = readStartValues({
    env: process.env,
    platform: process.platform,
    home: accountHome(),
    readFile,
  });
  const { server, close, idle } = await startMemoryServer({
    values,
    signIn,
    log: (line) =>
      process.stderr.write(`knowledge-pods memory server: ${line}\n`),
    // A secret, so a variable only (specification 1.5); empty counts as
    // not set.
    classification: { key: process.env.KP_CLASSIFICATION_KEY },
  });
  const { done } = await serveOverStdio({
    server,
    close,
    idle,
    drainMs: 5000,
    stdin: process.stdin,
    stdout: process.stdout,
    signals: process,
  });
  await done;
  process.exit(0);
} catch (error) {
  // Only our own messages, and the system's error code with no value:
  // nothing that names a secret or the content of an item.
  const known =
    error instanceof StartValuesError || error instanceof SignInError;
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  const message = known
    ? error.message
    : typeof code === "string"
      ? `could not start (${code}).`
      : "could not start.";
  // Exit once the message is written (a pipe on macOS writes later), or
  // after a second if nobody reads standard error: a timer left by a
  // failed start must not keep the process alive.
  process.stderr.write(`knowledge-pods memory server: ${message}\n`, () =>
    process.exit(1),
  );
  setTimeout(() => process.exit(1), 1000);
}
