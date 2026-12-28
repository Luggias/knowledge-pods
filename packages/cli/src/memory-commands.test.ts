// The memory commands of the command line (specification 1.5, "Memory";
// task 3.4): kp remember, kp recall and kp promote start the memory
// server as the agent, call its tools and print their result, and ask
// its confirmation question on the terminal (standard error) instead
// of through a form. The memory server is a test double over MCP in
// memory; the real one is tested in memory-server.
import { expect, test } from "vitest";
import {
  memoryCallsServer,
  type MemoryCalls,
} from "../../../test/fake-memory-server.js";
import { run, type Deps } from "./program.js";

interface Run {
  code: number;
  out: string[];
  err: string[];
  asked: string[];
  agents: string[];
}

// Runs kp with `argv` against `memory`; `answers` are what the person
// types, in order, and an answer of null ends standard input (Ctrl-D).
async function kp(
  argv: string[],
  memory: MemoryCalls,
  options: {
    answers?: (string | null)[];
    interactive?: boolean;
    /** Whether the terminal itself takes answers after a piped text. */
    terminal?: boolean;
    /** The input ends with the answer of this number (1 for the first). */
    endsWith?: number;
    input?: string;
    /** An answer that never comes, as a person who walked away. */
    hang?: true;
  } = {},
): Promise<Run> {
  const out: string[] = [];
  const err: string[] = [];
  const asked: string[] = [];
  const agents: string[] = [];
  const answers = [...(options.answers ?? [])];
  const deps: Deps = {
    env: {},
    platform: "linux",
    home: "/home/julia",
    readFile: () => null,
    writeFile: () => {},
    keychain: {
      get: () => Promise.resolve(null),
      set: () => Promise.resolve(),
      delete: () => Promise.resolve(false),
    },
    interactive: options.interactive !== false,
    ask: (question) => {
      asked.push(question);
      if (options.hang === true) return new Promise(() => {});
      const answer = answers.shift();
      if (answer === undefined) throw new Error(`unexpected: ${question}`);
      if (answer === null)
        return Promise.reject(new Error(`No answer for: ${question}`));
      return Promise.resolve(answer);
    },
    out: (text) => out.push(text),
    err: (text) => err.push(text),
    fetch,
    randomUUID: () => crypto.randomUUID(),
    readCredentials: () => null,
    writeCredentials: () => {},
    signInAgent: () => Promise.reject(new Error("not signed in here")),
    readInput: () => Promise.resolve(options.input ?? ""),
    answersFromTerminal: () => options.terminal === true,
    inputEnded: () =>
      options.endsWith !== undefined && asked.length >= options.endsWith,
    memoryTransport: (agent) => {
      agents.push(agent);
      return memory.transport();
    },
  };
  const code = await run(argv, deps);
  return { code, out, err, asked, agents };
}

test("kp remember asks the memory server's question on standard error, one item after the other, and passes the answers", async () => {
  const memory = memoryCallsServer();
  // A choice by number, one by its words, after one that is no choice.
  const r = await kp(["remember", "-"], memory, {
    input: "Deploys run at 02:00. Always name the sources.",
    answers: ["1", "maybe", "adopt as rule"],
  });

  expect(r.code).toBe(0);
  expect(memory.calls).toEqual([
    {
      name: "remember",
      args: { content: "Deploys run at 02:00. Always name the sources." },
    },
  ]);
  expect(memory.answers).toEqual([
    {
      action: "accept",
      content: { item1: "release", item2: "adopt as rule" },
    },
  ]);
  // The question, with its readers, on standard error only.
  const shown = [...r.err, ...r.asked].join("\n");
  expect(shown).toContain("Your agent wants to store 2 item(s)");
  expect(shown).toContain("item1: work: shared, readers not known");
  // The whole fact in one line, however long it is (#308).
  expect(shown).toContain(
    `item1: Deploys run at 02:00. ${"Then we wait. ".repeat(200)}The end of the note.`,
  );
  expect(shown).toContain("1) release");
  expect(shown).toContain("2) keep private");
  expect(r.out.join("\n")).not.toContain("readers");
  expect(r.out).toEqual([
    'Stored: "Deploys run at 02:00. Always name the sources."',
  ]);
  // Read from standard input: no warning about the shell history.
  expect(r.err.join("\n")).not.toContain("shell history");
});

test("kp remember with --json prints the structured result and nothing else on standard output, the question on standard error", async () => {
  const memory = memoryCallsServer();
  const r = await kp(["remember", "-", "--json"], memory, {
    input: "Deploys run at 02:00.",
    answers: ["", "2"],
  });

  expect(r.code).toBe(0);
  expect(r.out.map((line) => JSON.parse(line) as unknown)).toEqual([
    { facts: [], asked: true },
  ]);
  // Enter leaves an item out, so it waits; "keep private" is passed.
  expect(memory.answers).toEqual([
    { action: "accept", content: { item2: "keep private" } },
  ]);
});

test("kp remember with the text as an argument warns that it may be in the shell history", async () => {
  const memory = memoryCallsServer();
  const r = await kp(["remember", "Deploys run at 02:00."], memory, {
    answers: ["", ""],
  });

  expect(r.code).toBe(0);
  expect(memory.calls[0]?.args).toEqual({ content: "Deploys run at 02:00." });
  expect(r.err.join("\n")).toContain("may be in the shell history");
});

test("an answer typed and ended with Ctrl-D, without Enter, ends the question at once: every item waits", async () => {
  const memory = memoryCallsServer();
  // Ctrl-D after "1" hands the "1" on as a line and ends the input.
  const r = await kp(["remember", "x"], memory, {
    answers: ["1"],
    endsWith: 1,
  });

  expect(r.code).toBe(0);
  expect(r.asked).toHaveLength(1);
  expect(memory.answers).toEqual([{ action: "cancel" }]);
});

test("an end of standard input after an item was answered leaves that item waiting too", async () => {
  const memory = memoryCallsServer();
  const r = await kp(["remember", "x"], memory, { answers: ["1", null] });

  expect(r.code).toBe(0);
  expect(memory.answers).toEqual([{ action: "cancel" }]);
});

test("an end of standard input during the question leaves the items waiting, and the command ends with 0", async () => {
  const memory = memoryCallsServer();
  const r = await kp(["remember", "x"], memory, { answers: [null] });

  expect(r.code).toBe(0);
  expect(memory.answers).toEqual([{ action: "cancel" }]);
});

test("without a terminal kp remember asks nothing: the memory server sees no elicitation, the items wait, and it ends with 0", async () => {
  const memory = memoryCallsServer();
  const r = await kp(["remember", "-"], memory, {
    interactive: false,
    input: "Deploys run at 02:00.",
  });

  expect(r.code).toBe(0);
  expect(r.asked).toEqual([]);
  expect(memory.elicitation).toEqual([false]);
  expect(memory.answers).toEqual([]);
});

test("a text piped in as - is asked about on the terminal itself", async () => {
  const memory = memoryCallsServer();
  const r = await kp(["remember", "-"], memory, {
    interactive: false,
    terminal: true,
    input: "Deploys run at 02:00.",
    answers: ["1", ""],
  });

  expect(r.code).toBe(0);
  expect(memory.elicitation).toEqual([true]);
  expect(memory.answers).toEqual([
    { action: "accept", content: { item1: "release" } },
  ]);
});

test("a promote with standard input piped and no text read asks nothing", async () => {
  const memory = memoryCallsServer();
  const r = await kp(["promote", "x", "work"], memory, {
    interactive: false,
    terminal: true,
  });

  expect(r.code).toBe(0);
  expect(memory.elicitation).toEqual([false]);
});

test("a question the memory server gives up on is said to wait for the owner tool, and the command ends", async () => {
  const memory = memoryCallsServer(50);
  const r = await kp(["remember", "x"], memory, { hang: true });

  expect(r.code).toBe(0);
  expect(memory.answers).toEqual([{ action: "gave-up" }]);
  expect(r.err.join("\n")).toContain(
    "The memory server gave the question up; what was not answered waits for the owner tool (kp item release, kp item keep-private).",
  );
});

test("a tool error ends with 1 and its code: as a sentence on standard error, as the error object with --json", async () => {
  const text = await kp(["remember", "fail"], memoryCallsServer());
  expect(text.code).toBe(1);
  expect(text.out).toEqual([]);
  expect(text.err.join("\n")).toContain("The text holds a password.");
  // The text was an argument: the error says it may be in the history.
  expect(text.err.join("\n")).toContain("may be in the shell history");

  const json = await kp(["remember", "fail", "--json"], memoryCallsServer());
  expect(json.code).toBe(1);
  expect(json.out.map((line) => JSON.parse(line) as unknown)).toEqual([
    {
      // The error table of specification 1.5: a secret given as an
      // argument may be in the shell history, and the message says so.
      error: {
        code: "secret-found",
        message:
          "The text holds a password. The text was an argument, so it may be in the shell history.",
      },
    },
  ]);
});

test("kp recall passes the query, the topics and the limit, and kp promote the item and the target, as the agent named", async () => {
  const memory = memoryCallsServer();
  const recall = await kp(
    [
      "recall",
      "deploy",
      "--topic",
      "work",
      "--topic",
      "product",
      "--limit",
      "5",
      "--agent",
      "assistant",
    ],
    memory,
  );
  expect(recall.code).toBe(0);
  expect(recall.out).toEqual(["recall done"]);
  expect(recall.agents).toEqual(["assistant"]);

  const promote = await kp(
    [
      "promote",
      "urn:uuid:0b6e5f3c-1d2a-4c8e-9f00-123456789abc",
      "work",
      "--json",
    ],
    memory,
  );
  expect(promote.code).toBe(0);
  expect(promote.out.map((line) => JSON.parse(line) as unknown)).toEqual([
    { called: "promote" },
  ]);
  expect(promote.agents).toEqual(["default"]);

  expect(memory.calls).toEqual([
    {
      name: "recall",
      args: { query: "deploy", topics: ["work", "product"], limit: 5 },
    },
    {
      name: "promote",
      args: {
        item: "urn:uuid:0b6e5f3c-1d2a-4c8e-9f00-123456789abc",
        target: "work",
      },
    },
  ]);
});

test("kp recall refuses a limit that is no whole number before it starts the memory server", async () => {
  const memory = memoryCallsServer();
  const r = await kp(["recall", "deploy", "--limit", "many"], memory);

  expect(r.code).toBe(2);
  expect(r.agents).toEqual([]);
});
