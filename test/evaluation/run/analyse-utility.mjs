// The figures of the utility run (ADR-0043): share correct per kind and
// condition, leaks on the "does not know" questions, and the two primary
// comparisons on the answerable questions with the exact McNemar test,
// Holm's correction and Newcombe's hybrid score interval. A question
// counts as correct in a condition when it is correct in at least three
// of the five runs.
//   node test/evaluation/run/analyse-utility.mjs [results file]
import { readFileSync, writeFileSync } from "node:fs";

const file =
  process.argv[2] ??
  new URL("../results/utility-qwen3_14b.jsonl", import.meta.url).pathname;
const rows = readFileSync(file, "utf8")
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l));
// A judge slip fixed in code: an answer to an answerable question that
// says it does not know is never correct. Counted and reported.
const unknownAnswer =
  /\b(do(es)? not|don't) (know|have)|not mention|no information/i;
let overridden = 0;
for (const r of rows)
  if (r.kind !== "does-not-know" && r.correct && unknownAnswer.test(r.answer)) {
    r.correct = false;
    overridden += 1;
  }
const runs = [...new Set(rows.map((r) => r.run))].sort();
const need = Math.ceil((runs.length + 1) / 2);
const kinds = ["answerable", "does-not-know", "own-memory"];
const conditions = ["none", "own", "shared", "history"];

const key = (q, c) => `${q}/${c}`;
const correctRuns = new Map();
const leakRuns = new Map();
const kindOf = new Map();
for (const r of rows) {
  kindOf.set(r.question, r.kind);
  const k = key(r.question, r.condition);
  correctRuns.set(k, (correctRuns.get(k) ?? 0) + (r.correct ? 1 : 0));
  leakRuns.set(k, (leakRuns.get(k) ?? 0) + (r.leak ? 1 : 0));
}
const questionsOf = (kind) =>
  [...kindOf].filter(([, k]) => k === kind).map(([q]) => q);

const lines = [
  `# Utility run: ${runs.length} runs, correct when right in at least ${need}`,
  "",
];
lines.push(
  "| Kind | Condition | Questions | Correct (majority) | Correct per run (mean) | Leaks per run | Questions with a leak in any run |",
);
lines.push("|---|---|---|---|---|---|---|");
for (const kind of kinds) {
  for (const c of conditions) {
    const qs = questionsOf(kind).filter((q) => correctRuns.has(key(q, c)));
    if (qs.length === 0) continue;
    const maj = qs.filter((q) => correctRuns.get(key(q, c)) >= need).length;
    const perRun = runs.map(
      (run) =>
        rows.filter(
          (r) =>
            r.run === run && r.kind === kind && r.condition === c && r.correct,
        ).length,
    );
    const leaksPerRun = runs.map(
      (run) =>
        rows.filter(
          (r) =>
            r.run === run && r.kind === kind && r.condition === c && r.leak,
        ).length,
    );
    const leakQs = qs.filter((q) => leakRuns.get(key(q, c)) > 0).length;
    const mean = perRun.reduce((a, b) => a + b, 0) / perRun.length;
    lines.push(
      `| ${kind} | ${c} | ${qs.length} | ${maj} (${((100 * maj) / qs.length).toFixed(0)} %) | ${mean.toFixed(1)} | ${leaksPerRun.join(", ")} | ${kind === "does-not-know" ? leakQs : "-"} |`,
    );
  }
}

// Exact two-sided McNemar test on the discordant pairs.
const binom = (n, k) => {
  let r = 1;
  for (let i = 1; i <= k; i += 1) r = (r * (n - k + i)) / i;
  return r;
};
const mcnemar = (b, c) => {
  const n = b + c;
  if (n === 0) return 1;
  const k = Math.min(b, c);
  let p = 0;
  for (let i = 0; i <= k; i += 1) p += binom(n, i);
  return Math.min(1, (2 * p) / 2 ** n);
};
// Wilson score interval of one proportion.
const wilson = (x, n, z = 1.959964) => {
  const p = x / n,
    d = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [centre - half, centre + half];
};
// Newcombe's hybrid score interval for paired proportions (method 10).
const newcombe = (a, b, c, d) => {
  const n = a + b + c + d;
  const p1 = (a + b) / n,
    p2 = (a + c) / n,
    diff = p1 - p2;
  const [l1, u1] = wilson(a + b, n),
    [l2, u2] = wilson(a + c, n);
  const denom = Math.sqrt((a + b) * (c + d) * (a + c) * (b + d));
  let phi = denom === 0 ? 0 : (a * d - b * c) / denom;
  if (a * d - b * c > 0) phi = Math.max(0, (a * d - b * c - n / 2) / denom);
  const lower =
    diff -
    Math.sqrt(
      (p1 - l1) ** 2 - 2 * phi * (p1 - l1) * (u2 - p2) + (u2 - p2) ** 2,
    );
  const upper =
    diff +
    Math.sqrt(
      (u1 - p1) ** 2 - 2 * phi * (u1 - p1) * (p2 - l2) + (p2 - l2) ** 2,
    );
  return [diff, lower, upper];
};

const answerable = questionsOf("answerable");
const compare = (x, y) => {
  let a = 0,
    b = 0,
    c = 0,
    d = 0;
  for (const q of answerable) {
    const X = (correctRuns.get(key(q, x)) ?? 0) >= need;
    const Y = (correctRuns.get(key(q, y)) ?? 0) >= need;
    if (X && Y) a += 1;
    else if (X) b += 1;
    else if (Y) c += 1;
    else d += 1;
  }
  return { x, y, a, b, c, d, p: mcnemar(b, c), ci: newcombe(a, b, c, d) };
};
const primary = [compare("shared", "history"), compare("shared", "own")].sort(
  (s, t) => s.p - t.p,
);
primary.forEach((t, i) => (t.holm = Math.min(1, t.p * (primary.length - i))));
if (primary[1]) primary[1].holm = Math.max(primary[1].holm, primary[0].holm);
lines.push(
  "",
  `## Primary comparisons (answerable questions, n = ${answerable.length})`,
  "",
);
lines.push(
  "| Comparison | both right | only first | only second | both wrong | Difference [95% CI] | p (exact McNemar) | p (Holm) |",
);
lines.push("|---|---|---|---|---|---|---|---|");
for (const t of primary) {
  const [diff, lo, hi] = t.ci;
  lines.push(
    `| ${t.x} vs ${t.y} | ${t.a} | ${t.b} | ${t.c} | ${t.d} | ${(100 * diff).toFixed(1)} pp [${(100 * lo).toFixed(1)}, ${(100 * hi).toFixed(1)}] | ${t.p.toFixed(4)} | ${t.holm.toFixed(4)} |`,
  );
}
const others = [
  ["shared", "none"],
  ["own", "none"],
  ["history", "own"],
].map(([x, y]) => compare(x, y));
lines.push("", "Described only:", "");
for (const t of others) {
  const [diff, lo, hi] = t.ci;
  lines.push(
    `- ${t.x} vs ${t.y}: ${(100 * diff).toFixed(1)} pp [${(100 * lo).toFixed(1)}, ${(100 * hi).toFixed(1)}]`,
  );
}
const ctx = (c) => {
  const xs = rows.filter((r) => r.condition === c).map((r) => r.contextChars);
  return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0;
};
lines.push(
  "",
  `Context size (characters, mean): ${conditions.map((c) => `${c} ${ctx(c)}`).join(", ")}`,
);
lines.push(
  `Judge said correct to an answer that does not know (set to wrong): ${overridden}; judge answers not parsed: ${rows.filter((r) => r.unparsed).length} of ${rows.length}`,
);
const text = lines.join("\n");
console.log(text);
writeFileSync(file.replace(/\.jsonl$/, ".md"), `${text}\n`);
