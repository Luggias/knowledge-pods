// The real input and files of kp: answers read from the terminal, a
// hidden one without echo, or line by line from standard input when it
// is no terminal (the way to give a password or a secret in a script,
// never as an argument, ADR-0031); and the configuration file, written
// so that a crash never leaves half of it.
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";

/** A file's content, or null when there is none. */
export function readFileOrNull(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if ((error as { code?: unknown }).code === "ENOENT") return null;
    throw error;
  }
}

/**
 * Writes a file readable by the user only, through a file of its own
 * that then takes its name, so that the old content stays whole until
 * the new one is complete.
 */
export function writeFileAtomic(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, content, { mode: 0o600 });
    renameSync(temporary, path);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

/**
 * Answers from a stream, one line each, in order and as they come; at
 * the end of the stream a question without an answer is an error that
 * names it.
 */
export function lineReader(
  input: Readable,
): (question: string) => Promise<string> {
  const lines: string[] = [];
  const waiting: {
    question: string;
    resolve: (line: string) => void;
    reject: (error: Error) => void;
  }[] = [];
  let ended = false;
  const missing = (question: string) =>
    new Error(`No answer on standard input for: ${question.trim()}`);
  const reader = createInterface({ input });
  reader.on("line", (line) => {
    const next = waiting.shift();
    if (next === undefined) lines.push(line);
    else next.resolve(line);
  });
  reader.on("close", () => {
    ended = true;
    for (const next of waiting.splice(0)) next.reject(missing(next.question));
  });
  return (question) => {
    const line = lines.shift();
    if (line !== undefined) return Promise.resolve(line);
    if (ended) return Promise.reject(missing(question));
    return new Promise((resolve, reject) => {
      waiting.push({ question, resolve, reject });
    });
  };
}

/**
 * One answer from the terminal, shown as it is typed, or hidden. Enter
 * ends it; Ctrl-C ends the program; Ctrl-D on an empty answer gives
 * none; arrow keys and other control keys are not part of it.
 */
export function fromTerminal(
  input: NodeJS.ReadStream,
  output: NodeJS.WriteStream,
  question: string,
  hidden: boolean,
): Promise<string> {
  output.write(question);
  if (!hidden)
    return new Promise((resolve, reject) => {
      const reader = createInterface({ input });
      let answered = false;
      reader.once("line", (line) => {
        answered = true;
        reader.close();
        resolve(line);
      });
      reader.once("close", () => {
        if (!answered) reject(new Error(`No answer for: ${question.trim()}`));
      });
    });
  return new Promise((resolve, reject) => {
    let answer = "";
    // Inside the escape sequence of a key: "esc" right after Esc, "csi"
    // after Esc [ until its final byte, "ss3" after Esc O for one byte.
    let escape: "none" | "esc" | "csi" | "ss3" = "none";
    const done = () => {
      input.off("data", onData);
      input.setRawMode(false);
      input.pause();
      output.write("\n");
    };
    const onData = (chunk: Buffer | string) => {
      for (const char of chunk.toString()) {
        const code = char.codePointAt(0) ?? 0;
        if (escape === "esc") {
          // Esc [ and Esc O start a key's sequence; any other character
          // after Esc is a key with Alt, and dropped with it.
          escape = char === "[" ? "csi" : char === "O" ? "ss3" : "none";
          continue;
        }
        if (escape === "csi") {
          if (code >= 0x40 && code <= 0x7e) escape = "none";
          continue;
        }
        if (escape === "ss3") {
          escape = "none";
          continue;
        }
        if (char === "\r" || char === "\n") {
          done();
          resolve(answer);
          return;
        }
        if (code === 3) {
          done();
          process.exit(130);
        }
        if (code === 4) {
          if (answer === "") {
            done();
            reject(new Error(`No answer for: ${question.trim()}`));
            return;
          }
          continue;
        }
        if (code === 27) {
          escape = "esc";
          continue;
        }
        if (code === 127 || code === 8) {
          answer = Array.from(answer).slice(0, -1).join("");
          continue;
        }
        if (code < 32) continue;
        answer += char;
      }
      // Esc at the end of what arrived is a key of its own: the next
      // chunk is no sequence.
      if (escape === "esc") escape = "none";
    };
    input.setRawMode(true);
    input.resume();
    input.on("data", onData);
  });
}
