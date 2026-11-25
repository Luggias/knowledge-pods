// Automatic pre-check of the spike server, before any harness is tried:
// a client that declares elicitation is asked and its answer recorded;
// a client that does not is never asked (ADR-0015). Run: npm run check.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const folder = mkdtempSync(join(tmpdir(), "elicitation-check-"));
process.env.RESULTS = join(folder, "results.jsonl");
process.env.VARIANT = "check";
const { createServer } = await import("./server.mjs");

async function run(capabilities, answer) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer().connect(serverSide);
  const client = new Client({ name: "check", version: "0.0.0" }, { capabilities });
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
  const result = await client.callTool({ name: "confirm_check", arguments: { fact: "We meet on Tuesdays." } });
  await client.close();
  return { asked, text: result.content[0].text };
}

const failures = [];
const expect = (ok, message) => { if (!ok) failures.push(message); };

const withForm = await run({ elicitation: { form: {} } }, { action: "accept", content: { item1: "release" } });
expect(withForm.asked === 1, "a client with elicitation is asked once");
expect(!withForm.text.includes("release"), "the answer is not passed back to the model");
const declined = await run({ elicitation: { form: {} } }, { action: "decline" });
expect(declined.asked === 1, "a declining client is asked once");
const without = await run({}, null);
expect(without.asked === 0, "a client without elicitation is never asked");

const lines = readFileSync(process.env.RESULTS, "utf8").trim().split("\n").map((l) => JSON.parse(l));
expect(lines[0].action === "accept" && lines[0].content?.item1 === "release", "accept is recorded with its answer");
expect(lines[1].action === "decline", "decline is recorded");
expect(lines[2].capability === false, "no capability is recorded");
rmSync(folder, { recursive: true });

if (failures.length > 0) {
  console.error(`FAILED:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("check passed: 7 expectations");
