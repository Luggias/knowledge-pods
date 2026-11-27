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
import {
  fromTerminal,
  lineReader,
  readFileOrNull,
  writeFileAtomic,
} from "./terminal.js";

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

// A terminal in memory: raw mode is only recorded, what is shown is kept.
function terminal() {
  const input = new PassThrough() as PassThrough & {
    setRawMode: (raw: boolean) => void;
    raw: boolean;
  };
  input.raw = false;
  input.setRawMode = (raw) => {
    input.raw = raw;
  };
  const shown: string[] = [];
  const output = {
    write: (text: string) => {
      shown.push(text);
      return true;
    },
  };
  return {
    input,
    shown,
    ask: (hidden: boolean) =>
      fromTerminal(
        input as unknown as NodeJS.ReadStream,
        output as unknown as NodeJS.WriteStream,
        "Password: ",
        hidden,
      ),
  };
}

test("a hidden answer is not shown, and the terminal leaves raw mode after Enter", async () => {
  const t = terminal();
  const answer = t.ask(true);
  t.input.write("secrex");
  t.input.write("\u007ft\r");

  expect(await answer).toBe("secret");
  expect(t.shown.join("")).toBe("Password: \n");
  expect(t.input.raw).toBe(false);
});

test.each([
  ["a lone Esc before the answer", ["\u001b", "secret\r"]],
  ["an arrow key", ["sec\u001b[Dret\r"]],
  ["F1 of xterm", ["\u001bOPsecret\r"]],
  ["Ctrl-D in the middle", ["sec\u0004ret\r"]],
])("%s is not part of a hidden answer", async (_, chunks) => {
  const t = terminal();
  const answer = t.ask(true);
  for (const chunk of chunks) t.input.write(chunk);

  expect(await answer).toBe("secret");
});

test("Ctrl-D on an empty hidden answer gives none", async () => {
  const t = terminal();
  const answer = t.ask(true);
  t.input.write("\u0004");

  await expect(answer).rejects.toThrow(/Password/);
  expect(t.input.raw).toBe(false);
});
