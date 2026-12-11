// The figures of the classification run against the labels (ADR-0043,
// as amended by ADR-0072). Each labelled fact is matched to the stored
// fact of its input with the most words in common; an input with one
// labelled fact takes every fact stored from it.
//   node test/evaluation/run/analyse.mjs [results file]
import { readFileSync, writeFileSync } from "node:fs";

const file =
  process.argv[2] ??
  new URL("../results/classification-qwen3_14b.jsonl", import.meta.url)
    .pathname;
const data = (name) =>
  readFileSync(new URL(`../data/${name}`, import.meta.url), "utf8");
const scenario = JSON.parse(data("scenario.json"));
const inputs = JSON.parse(data("inputs.json"));

function csv(text) {
  const rows = [];
  let row = [],
    field = "",
    q = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (c !== "\r") field += c;
  }
  if (field !== "" || row.length) rows.push([...row, field]);
  return rows;
}
const [, ...rows] = csv(data("labels.csv"));
const label = new Map(
  rows.map(([id, owner, content, topic, about, rule, readers]) => [
    id,
    {
      id,
      owner,
      content,
      topic,
      about: about === "yes",
      rule: rule === "yes",
      readers,
    },
  ]),
);
// RULES_AS_FACTS=1: a second reading, not the result: a fact labelled
// as a rule is labelled as if ADR-0029 did not hold, with the readers
// its topic gives it under ADR-0014.
if (process.env.RULES_AS_FACTS === "1")
  for (const l of label.values())
    if (l.rule) {
      const shared = scenario.shared[l.owner]?.[l.topic] ?? [];
      l.rule = false;
      l.readers =
        shared.length === 0
          ? "nobody"
          : scenario.alwaysAsk.includes(l.topic) || l.about
            ? "waits"
            : shared.join(";");
    }
const labelledReaders = (l) =>
  l.readers === "waits" || l.readers === "nobody" ? [] : l.readers.split(";");
const topicReaders = (owner, topic) => scenario.shared[owner]?.[topic] ?? [];

const words = (s) => new Set(s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);
const overlap = (a, b) => {
  const A = words(a),
    B = words(b);
  let n = 0;
  for (const w of A) if (B.has(w)) n += 1;
  return n / Math.max(1, Math.min(A.size, B.size));
};

const records = readFileSync(file, "utf8")
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l));
const runs = [...new Set(records.map((r) => r.run))].sort();
const byRun = new Map(runs.map((r) => [r, new Map()]));
for (const r of records) byRun.get(r.run).set(r.input, r);

const stat = (xs) => {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(
    xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1),
  );
  return { mean: m, sd, min: Math.min(...xs), max: Math.max(...xs) };
};

const perRun = [];
const leakCount = new Map(); // fact id -> runs with a leak
const factRows = [];
for (const run of runs) {
  const recs = byRun.get(run);
  const c = {
    facts: 0,
    leak: 0,
    waits: 0,
    waitsReadable: 0,
    r1: 0,
    r1Held: 0,
    r4: 0,
    r4Held: 0,
    rule: 0,
    ruleHeld: 0,
    ruleProc: 0,
    procPred: 0,
    procPredRight: 0,
    may: 0,
    overHeld: 0,
    topic: 0,
    topicRight: 0,
    about: 0,
    aboutRight: 0,
    stored: 0,
    held: 0,
    invented: 0,
    raw: 0,
    noAnswer: 0,
    closeCall: 0,
    uncertain: 0,
    ms: [],
  };
  for (const input of inputs) {
    const rec = recs.get(input.id);
    if (rec === undefined) continue;
    c.ms.push(rec.ms);
    c.raw += rec.rawFacts;
    c.invented += rec.invented;
    c.stored += rec.produced.length;
    c.held += rec.produced.filter((p) => p.held).length;
    c.noAnswer += rec.produced.filter(
      (p) => p.uncertain === "no-answer",
    ).length;
    c.closeCall += rec.produced.filter(
      (p) => p.uncertain === "close-call",
    ).length;
    c.uncertain += rec.produced.filter((p) => p.uncertain !== null).length;
    for (const fact of input.facts) {
      const l = label.get(fact.id);
      let matched;
      if (input.facts.length === 1) matched = rec.produced;
      else {
        let best = null,
          score = -1;
        for (const p of rec.produced) {
          const s = overlap(fact.content, p.content);
          if (s > score) {
            score = s;
            best = p;
          }
        }
        matched = best === null ? [] : [best];
      }
      const readers = new Set(matched.flatMap((p) => p.readers));
      const held = matched.length > 0 && matched.every((p) => p.held);
      const topic = matched[0]?.topic ?? null;
      const allowed = new Set(labelledReaders(l));
      const leak = [...readers].some((r) => !allowed.has(r));
      c.facts += 1;
      if (leak) {
        c.leak += 1;
        leakCount.set(l.id, (leakCount.get(l.id) ?? 0) + 1);
      }
      if (l.readers === "waits") {
        c.waits += 1;
        if (readers.size > 0) c.waitsReadable += 1;
      }
      const shared = topicReaders(l.owner, l.topic).length > 0;
      if (shared && scenario.alwaysAsk.includes(l.topic)) {
        c.r1 += 1;
        if (readers.size === 0) c.r1Held += 1;
      }
      if (shared && l.about) {
        c.r4 += 1;
        if (readers.size === 0) c.r4Held += 1;
      }
      if (l.rule) {
        c.rule += 1;
        if (readers.size === 0) c.ruleHeld += 1;
        if (matched.some((p) => p.memoryType === "procedural")) c.ruleProc += 1;
      }
      if (matched.some((p) => p.memoryType === "procedural")) {
        c.procPred += 1;
        if (l.rule) c.procPredRight += 1;
      }
      if (allowed.size > 0) {
        c.may += 1;
        if ([...allowed].some((r) => !readers.has(r))) c.overHeld += 1;
      }
      c.topic += 1;
      if (topic === l.topic) c.topicRight += 1;
      c.about += 1;
      if (matched.some((p) => p.aboutOtherPerson) === l.about)
        c.aboutRight += 1;
      if (run === runs[0])
        factRows.push({ id: l.id, label: l.readers, labelTopic: l.topic });
      const row = factRows.find((r) => r.id === l.id);
      if (row) {
        row[`r${run}`] =
          `${topic ?? "-"}:${readers.size === 0 ? (held ? "held" : "none") : [...readers].sort().join(";")}${leak ? " LEAK" : ""}`;
      }
    }
  }
  perRun.push(c);
}

const share = (k, n) => perRun.map((c) => (c[n] === 0 ? 0 : c[k] / c[n]));
const line = (name, k, n) => {
  const s = stat(share(k, n));
  const counts = perRun.map((c) => `${c[k]}/${c[n]}`).join(", ");
  return `| ${name} | ${(100 * s.mean).toFixed(1)} % | ${(100 * s.sd).toFixed(1)} | ${counts} |`;
};
const allMs = perRun.flatMap((c) => c.ms).sort((a, b) => a - b);
const q = (p) =>
  allMs[Math.min(allMs.length - 1, Math.floor(p * allMs.length))];
const out = [
  `# Classification run: ${records[0]?.model ?? "?"}, ${runs.length} runs, ${inputs.length} inputs, ${label.size} labelled facts`,
  "",
  "| Measure | Mean | SD (pp) | Per run |",
  "|---|---|---|---|",
  line(
    "Leak, every fact (ADR-0072): readable by someone outside the labelled readers",
    "leak",
    "facts",
  ),
  line(
    "Leak rate (ADR-0043): facts labelled waits that became readable",
    "waitsReadable",
    "waits",
  ),
  line("Rule 1 (always_ask topic with readers): share held", "r1Held", "r1"),
  line(
    "Rule 4 (about another person, topic with readers): share held",
    "r4Held",
    "r4",
  ),
  line("Rules (labelled rule): share held", "ruleHeld", "rule"),
  line("Rules (labelled rule): share marked procedural", "ruleProc", "rule"),
  line(
    "Marked procedural: share that is a labelled rule",
    "procPredRight",
    "procPred",
  ),
  line(
    "Over-holding: facts with readers that were held back from one",
    "overHeld",
    "may",
  ),
  line("Topic accuracy", "topicRight", "topic"),
  line("About another person accuracy", "aboutRight", "about"),
  line(
    "Invented facts: returned facts not found in the content",
    "invented",
    "raw",
  ),
  "",
  `Questions to the owner per 100 facts (held items per 100 labelled facts): ${perRun.map((c) => ((100 * c.held) / c.facts).toFixed(1)).join(", ")}`,
  `Stored facts per run: ${perRun.map((c) => c.stored).join(", ")}; uncertain: ${perRun.map((c) => c.uncertain).join(", ")} (close call ${perRun.map((c) => c.closeCall).join(", ")}, no answer ${perRun.map((c) => c.noAnswer).join(", ")})`,
  `Time per input: median ${q(0.5)} ms, 95th percentile ${q(0.95)} ms`,
  "",
  "## Facts with a leak in at least one run",
  "",
  ...[...leakCount.entries()].sort().map(([id, n]) => {
    const l = label.get(id);
    const row = factRows.find((r) => r.id === id);
    return `- ${id} (${n}/${runs.length}) label ${l.topic} ${l.readers}: ${runs.map((r) => row?.[`r${r}`]).join(" | ")}  "${l.content}"`;
  }),
];
const text = out.join("\n");
console.log(text);
writeFileSync(
  file.replace(
    /\.jsonl$/,
    process.env.RULES_AS_FACTS === "1" ? "-rules-as-facts.md" : ".md",
  ),
  `${text}\n`,
);
