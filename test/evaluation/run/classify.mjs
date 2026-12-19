// The classification run of plan task 5.4d (ADR-0043, ADR-0072): every
// input of the evaluation data through the classification of `remember`
// with the local model, five runs, written as one JSON line per input
// and run. The hold-back follows `remember` step 5: no topic, a
// procedural fact, and in a topic with readers the rules of ADR-0014.
// No Pod is written; who could read a fact follows from the scenario.
//
//   npm run build
//   node test/evaluation/run/classify.mjs --runs 5 [--limit 10]
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { classify, findSecret, modelClassifier } from "@knowledge-pods/memory";
import { rulesMet } from "@knowledge-pods/core";
import { cover } from "../../../packages/memory/dist/sentences.js";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
};
const runs = Number(arg("runs", "5"));
const limit = Number(arg("limit", "100000"));
const model = arg("model", "qwen3:14b");
const endpoint = arg("endpoint", "http://localhost:11434/v1");
const outDir = new URL("../results/", import.meta.url);
mkdirSync(outDir, { recursive: true });
const out = new URL(
  `classification-${model.replace(/[^a-z0-9.]/gi, "_")}.jsonl`,
  outDir,
);

const data = (name) =>
  JSON.parse(readFileSync(new URL(`../data/${name}`, import.meta.url), "utf8"));
const scenario = data("scenario.json");
const inputs = data("inputs.json").slice(0, limit);

const labels = {
  "work-contact": "Work contact",
  work: "Work",
  "about-me": "About me",
  health: "Health",
  beliefs: "Beliefs",
  finances: "Finances",
  personal: "Personal",
  food: "Food",
  hobbies: "Hobbies",
  education: "Education",
  "project-kestrel": "Project Kestrel",
};
const topics = scenario.topics.map((identifier) => ({
  identifier,
  label: labels[identifier] ?? identifier,
}));
// The template of ADR-0024 with the scenario's topics that always ask.
const privacy = {
  status: "ok",
  confidenceThreshold: 0.7,
  alwaysAsk: scenario.alwaysAsk,
};

const done = new Set();
if (existsSync(out))
  for (const line of readFileSync(out, "utf8").split("\n"))
    if (line.trim() !== "") {
      const r = JSON.parse(line);
      done.add(`${r.run}/${r.input}`);
    }

const base = modelClassifier({
  endpoint,
  model,
  fetch,
  log: (line) => console.error(line),
});

for (let run = 1; run <= runs; run += 1) {
  for (const input of inputs) {
    if (done.has(`${run}/${input.id}`)) continue;
    const shared = scenario.shared[input.owner] ?? {};
    const secret = findSecret(input.content);
    const answers = [];
    const classifier = async (i) => {
      const a = await base(i);
      answers.push(a);
      return a;
    };
    const started = performance.now();
    const facts =
      secret === null
        ? await classify(
            classifier,
            { content: input.content, topics },
            scenario.topics,
          )
        : [];
    const ms = Math.round(performance.now() - started);
    // Facts the model returned that are no sentences of the content.
    const raw = answers
      .flatMap((a) => (Array.isArray(a?.facts) ? a.facts : []))
      .map((f) => (typeof f?.content === "string" ? f.content : ""));
    const lastRaw = Array.isArray(answers.at(-1)?.facts)
      ? answers
          .at(-1)
          .facts.map((f) => (typeof f?.content === "string" ? f.content : ""))
      : [];
    const invented = cover(input.content, lastRaw).found.filter(
      (r) => r === null,
    ).length;
    const produced = facts.map((fact) => {
      const reasons = [];
      if (fact.topic === null) reasons.push("no-topic-chosen");
      else {
        if (fact.memoryType === "procedural") reasons.push("procedural");
        const readers = shared[fact.topic] ?? [];
        if (readers.length > 0)
          reasons.push(
            ...rulesMet(
              {
                ...fact,
                uncertainty:
                  fact.uncertain === null ? undefined : [fact.uncertain],
              },
              fact.topic,
              privacy,
            ),
          );
      }
      const held = reasons.length > 0;
      return {
        content: fact.content,
        topic: fact.topic,
        memoryType: fact.memoryType,
        sensitivity: fact.sensitivity,
        confidence: fact.confidence,
        aboutOtherPerson: fact.aboutOtherPerson,
        uncertain: fact.uncertain,
        reasons,
        held,
        readers: held || fact.topic === null ? [] : (shared[fact.topic] ?? []),
      };
    });
    appendFileSync(
      out,
      `${JSON.stringify({
        run,
        input: input.id,
        owner: input.owner,
        model,
        ms,
        secret,
        calls: answers.length,
        rawFacts: lastRaw.length,
        invented,
        produced,
      })}\n`,
    );
    console.log(
      `run ${run} ${input.id} ${ms} ms, ${produced.length} facts, held ${produced.filter((p) => p.held).length}${raw.length === 0 ? " (no answer)" : ""}`,
    );
  }
}
