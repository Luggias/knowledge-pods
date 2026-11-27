// The real input and files of kp, apart from the terminal itself:
// answers read line by line from standard input when it is no terminal,
// and the configuration file written so that a crash never leaves half
// of it.
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterAll, expect, test } from "vitest";
import { lineReader, readFileOrNull, writeFileAtomic } from "./terminal.js";

const folders: string[] = [];
afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true });
});

test("hands out the lines of standard input in order, without waiting for its end", async () => {
  const input = new PassThrough();
  const next = lineReader(input);
  input.write("julia@example.test\n");
  expect(await next("Email: ")).toBe("julia@example.test");
  input.write("a password\n");
  expect(await next("Password: ")).toBe("a password");
});

test("an answer missing at the end of standard input is an error that names the question", async () => {
  const input = new PassThrough();
  const next = lineReader(input);
  input.end("only one line\n");
  expect(await next("Email: ")).toBe("only one line");
  await expect(next("Password: ")).rejects.toThrow(/Password/);
});

test("writes the file readable by the user only, through a file of its own, and leaves none behind", () => {
  const folder = mkdtempSync(join(tmpdir(), "kp-terminal-"));
  folders.push(folder);
  const path = join(folder, "sub", "config.json");

  writeFileAtomic(path, '{"machine":"x"}\n');
  writeFileAtomic(path, '{"machine":"y"}\n');

  expect(readFileSync(path, "utf8")).toBe('{"machine":"y"}\n');
  expect(statSync(path).mode & 0o777).toBe(0o600);
  expect(readdirSync(join(folder, "sub"))).toEqual(["config.json"]);
  expect(readFileOrNull(join(folder, "missing.json"))).toBeNull();
});
