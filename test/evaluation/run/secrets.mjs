// Precision and recall of the secret check on the synthetic secrets and
// look-alikes (ADR-0043, ADR-0032). Deterministic, no model.
//   npm run build && node test/evaluation/run/secrets.mjs
import { findSecret } from "@knowledge-pods/memory";
import { secretExamples } from "../data/secrets.ts";

let tp = 0,
  fn = 0,
  fp = 0,
  tn = 0,
  kindRight = 0;
const missed = [],
  wrong = [];
const perKind = {};
for (const { id, kind, text } of secretExamples) {
  const found = findSecret(text);
  if (kind !== null) {
    perKind[kind] ??= { total: 0, found: 0 };
    perKind[kind].total += 1;
    if (found !== null) {
      tp += 1;
      perKind[kind].found += 1;
      if (found === kind) kindRight += 1;
    } else {
      fn += 1;
      missed.push(`${id} (${kind})`);
    }
  } else if (found !== null) {
    fp += 1;
    wrong.push(`${id} as ${found}`);
  } else tn += 1;
}
const pct = (a, b) => (b === 0 ? "n/a" : `${((100 * a) / b).toFixed(1)} %`);
console.log(`secrets ${tp + fn}, look-alikes ${fp + tn}`);
console.log(`recall ${tp}/${tp + fn} = ${pct(tp, tp + fn)}`);
console.log(`precision ${tp}/${tp + fp} = ${pct(tp, tp + fp)}`);
console.log(`false positives ${fp}/${fp + tn}`);
console.log(`kind named right ${kindRight}/${tp}`);
for (const [k, v] of Object.entries(perKind))
  console.log(`  ${k}: ${v.found}/${v.total}`);
console.log(`missed: ${missed.join(", ") || "none"}`);
console.log(`false alarms: ${wrong.join(", ") || "none"}`);
