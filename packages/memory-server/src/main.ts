#!/usr/bin/env node
// The memory server as a harness starts it, over MCP stdio (ADR-0022).
// Messages go to standard error: standard output carries the protocol.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { signIn, SignInError } from "@knowledge-pods/signin";
import { readStartValues, StartValuesError } from "./config.js";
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
    home: homedir(),
    readFile,
  });
  const { server, close } = await startMemoryServer({ values, signIn });
  const transport = new StdioServerTransport();
  transport.onclose = () => {
    void close();
  };
  await server.connect(transport);
} catch (error) {
  // Only our own messages, which name no secret and no item content.
  const known =
    error instanceof StartValuesError || error instanceof SignInError;
  process.stderr.write(
    `knowledge-pods memory server: ${known ? error.message : "could not start."}\n`,
  );
  process.exitCode = 1;
}
