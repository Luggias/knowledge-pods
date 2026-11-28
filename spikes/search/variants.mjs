// The MiniSearch tolerances compared for #137: what a term may match by
// prefix and how many letters it may differ in (fuzzy, at most maxFuzzy).
export const variants = {
  // ADR-0036 as accepted.
  now: { prefix: true, fuzzy: 0.3 },
  max2: { prefix: true, fuzzy: 0.3, maxFuzzy: 2 },
  from5at02: { prefix: (t) => t.length >= 3, fuzzy: (t) => (t.length >= 5 ? 0.2 : false), maxFuzzy: 2 },
  from5: { prefix: (t) => t.length >= 3, fuzzy: (t) => (t.length >= 5 ? 0.3 : false), maxFuzzy: 2 },
  noFuzzy: { prefix: (t) => t.length >= 3, fuzzy: false },
};
