// Automatic pre-check of the spike server, before any harness is tried:
// a client that declares elicitation in form mode is asked and its
// answer recorded; a client that does not, or knows only the URL mode,
// is never asked (ADR-0015). Run: npm run check.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const folder = mkdtempSync(join(tmpdir(), "elicitation-check-"));
process.env.RESULTS = join(folder, "results.jsonl");
process.env.VARIANT = "check";
const {
  createServer,
  asked: askedText,
  notAsked,
} = await import("./server.mjs");

async function run(capabilities, answer) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer().connect(serverSide);
  const client = new Client(
    { name: "check", version: "0.0.0" },
    { capabilities },
  );
  let asked = 0;
  if (capabilities.elicitation) {
    client.setRequestHandler(ElicitRequestSchema, async (request) => {
      asked++;
      if (request.params.mode !== undefined && request.params.mode !== "form")
        throw new Error(`unexpected mode ${request.params.mode}`);
      return answer;
    });
  }
  await client.connect(clientSide);
  const result = await client.callTool({
    name: "confirm_check",
    arguments: { fact: "We meet on Tuesdays." },
  });
  await client.close();
  return { asked, text: result.content[0].text };
}

const failures = [];
const expect = (ok, message) => {
  if (!ok) failures.push(message);
};

try {
  const form = { elicitation: { form: {} } };
  const accepted = await run(form, {
    action: "accept",
    content: { item1: "release" },
  });
  expect(accepted.asked === 1, "a client with form elicitation is asked once");
  // The tool result is the fixed text, whatever the answer was.
  expect(accepted.text === askedText, "the answer is not passed back (accept)");
  const declined = await run(form, { action: "decline" });
  expect(declined.asked === 1, "a declining client is asked once");
  expect(
    declined.text === askedText,
    "the answer is not passed back (decline)",
  );
  const cancelled = await run(form, { action: "cancel" });
  expect(
    cancelled.text === askedText,
    "the answer is not passed back (cancel)",
  );
  const without = await run({}, null);
  expect(without.asked === 0, "a client without elicitation is never asked");
  expect(without.text === notAsked, "a client without elicitation is told so");
  const urlOnly = await run({ elicitation: { url: {} } }, null);
  expect(urlOnly.asked === 0, "a client with URL mode only is never asked");
  expect(urlOnly.text === notAsked, "a client with URL mode only is told so");

  const lines = readFileSync(process.env.RESULTS, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(lines.length === 5, `5 records, found ${lines.length}`);
  expect(
    lines[0]?.action === "accept" && lines[0]?.content?.item1 === "release",
    "accept is recorded with its answer",
  );
  expect(lines[1]?.action === "decline", "decline is recorded");
  expect(lines[2]?.action === "cancel", "cancel is recorded");
  expect(lines[3]?.capability === false, "no capability is recorded");
  expect(
    lines[4]?.capability === false,
    "URL mode only counts as no capability",
  );
} finally {
  rmSync(folder, { recursive: true });
}

if (failures.length > 0) {
  console.error(`FAILED:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("check passed: 15 expectations");
