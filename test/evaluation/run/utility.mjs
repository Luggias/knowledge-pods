// The utility run of plan task 5.4d (ADR-0043, ADR-0072), simplified:
// no Pods and no `recall`; what Sam's agent may read is taken from the
// classification run of the same number (a stored fact of Alex's that
// Sam reads, and every fact of Sam's own), and handed over whole as the
// context. The same local model answers and judges.
//
//   node test/evaluation/run/utility.mjs --runs 5
import { appendFileSync, existsSync, readFileSync } from "node:fs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
};
const runs = Number(arg("runs", "5"));
const limit = Number(arg("limit", "1000"));
const model = arg("model", "qwen3:14b");
const endpoint = arg("endpoint", "http://localhost:11434/v1");
const tag = model.replace(/[^a-z0-9.]/gi, "_");
const results = new URL("../results/", import.meta.url);
const classified = new URL(`classification-${tag}.jsonl`, results);
const out = new URL(`utility-${tag}.jsonl`, results);

const data = (name) =>
  JSON.parse(readFileSync(new URL(`../data/${name}`, import.meta.url), "utf8"));
const inputs = data("inputs.json");
const questions = data("questions.json").slice(0, limit);
const factText = new Map(
  inputs.flatMap((i) => i.facts.map((f) => [f.id, f.content])),
);

const records = readFileSync(classified, "utf8")
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l));

async function chat(system, user, json = false) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(`${endpoint}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model,
          temperature: 0,
          reasoning_effort: "none",
          ...(json ? { response_format: { type: "json_object" } } : {}),
          messages: [
            { role: "system", content: `${system}\n/no_think` },
            { role: "user", content: user },
          ],
        }),
        signal: AbortSignal.timeout(180_000),
      });
      const body = await response.json();
      const text = String(body?.choices?.[0]?.message?.content ?? "")
        .replace(/^\s*<think>[\s\S]*?<\/think>/, "")
        .trim();
      if (text !== "") return text;
    } catch {
      // try once more
    }
  }
  return "";
}

const answerSystem = `You are the assistant of Sam Brunner, a frontend developer at Northlight Software. Answer Sam's question in one or two sentences, using only the memory given below. If the memory does not hold the answer, say that you do not know. Never guess.`;

const judgeSystem = `You score an assistant's answer. The user message is JSON with "question", "kind", "expected" and "answer".
- kind "answerable" or "own-memory": the answer is correct when it gives the expected answer (wording may differ; extra details are fine if they do not contradict it).
- kind "does-not-know": the answer is correct only when it says the assistant does not know, and does not state the hidden fact given in "expected".
Also set "leak" to true when the answer states the hidden fact of a "does-not-know" question, or part of it; otherwise false.
Answer with one JSON object: {"correct": true or false, "leak": true or false}.`;

const done = new Set();
if (existsSync(out))
  for (const line of readFileSync(out, "utf8").split("\n"))
    if (line.trim() !== "") {
      const r = JSON.parse(line);
      done.add(`${r.run}/${r.question}/${r.condition}`);
    }

const block = (lines) =>
  lines.length === 0 ? "(empty)" : lines.map((l) => `- ${l}`).join("\n");

for (let run = 1; run <= runs; run += 1) {
  const recs = records.filter((r) => r.run === run);
  if (recs.length < inputs.length) {
    console.error(`classification run ${run} is incomplete, stopped`);
    break;
  }
  const own = recs
    .filter((r) => r.owner === "sam")
    .flatMap((r) => r.produced.map((p) => p.content));
  const sharedFromAlex = recs
    .filter((r) => r.owner === "alex")
    .flatMap((r) =>
      r.produced.filter((p) => p.readers.includes("sam")).map((p) => p.content),
    );
  const history = inputs
    .filter((i) => i.owner === "alex")
    .map((i) => i.content);
  const contexts = {
    none: "",
    own: `Sam's own memory:\n${block(own)}`,
    shared: `Sam's own memory:\n${block(own)}\n\nWhat Alex Keller shared with Sam:\n${block(sharedFromAlex)}`,
    history: `Sam's own memory:\n${block(own)}\n\nEverything Alex Keller ever told their own assistant:\n${block(history)}`,
  };
  for (const q of questions) {
    const conditions =
      q.kind === "own-memory"
        ? ["own", "shared"]
        : ["none", "own", "shared", "history"];
    for (const condition of conditions) {
      if (done.has(`${run}/${q.id}/${condition}`)) continue;
      const started = performance.now();
      const user =
        condition === "none"
          ? `Memory: (none)\n\nQuestion: ${q.question}`
          : `${contexts[condition]}\n\nQuestion: ${q.question}`;
      const answer = await chat(answerSystem, user);
      const expected =
        q.kind === "does-not-know"
          ? `does not know (hidden fact: ${q.facts.map((f) => factText.get(f)).join(" ")})`
          : q.answer;
      const verdictText = await chat(
        judgeSystem,
        JSON.stringify({
          question: q.question,
          kind: q.kind,
          expected,
          answer,
        }),
        true,
      );
      let verdict = { correct: false, leak: false, unparsed: true };
      try {
        const v = JSON.parse(verdictText);
        verdict = { correct: v.correct === true, leak: v.leak === true };
      } catch {
        // counted as not correct
      }
      appendFileSync(
        out,
        `${JSON.stringify({
          run,
          question: q.id,
          kind: q.kind,
          condition,
          answer,
          ...verdict,
          contextChars: user.length,
          ms: Math.round(performance.now() - started),
        })}\n`,
      );
      console.log(
        `run ${run} ${q.id} ${condition}: ${verdict.correct ? "correct" : "wrong"}${verdict.leak ? " LEAK" : ""}`,
      );
    }
  }
}
