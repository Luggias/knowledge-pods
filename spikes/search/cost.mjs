// The cost of the worst queries recall accepts, and whether a word with
// one letter changed is still found, per tolerance of ./variants.mjs
// (#137). Items: 5,000 of 80 words each, drawn from the system's word
// list (/usr/share/dict/words, macOS), so that prefixes and fuzzy
// matches meet a large vocabulary. Each query runs once to warm up,
// then five times; the median is shown, with the heap in use when the
// search returns, against the heap after a collection before it: a
// lower bound of its peak, since garbage collected during the search
// is not counted.
// Run: node --expose-gc --max-old-space-size=8000 cost.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { variants } from './variants.mjs';
const require = createRequire(new URL('./package.json', import.meta.url));
const MiniSearch = require('minisearch');

// A linear congruential generator in exact 32-bit arithmetic: a plain
// multiplication would pass 2^53 and lose the low bits, and repeat.
let seed = 7;
const rnd = () => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return seed / 2 ** 32;
};
const dict = readFileSync('/usr/share/dict/words', 'utf8').split('\n').filter((w) => /^[a-z]+$/.test(w));
const pick = (list = dict) => list[Math.floor(rnd() * list.length)];
const items = Array.from({ length: 5000 }, (_, i) => ({ id: `i${i}`, content: Array.from({ length: 80 }, () => pick()).join(' ') }));
const words = new Set(items.flatMap((item) => item.content.split(' ')));
const fold = (v) => v.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

// The prefixes of `length` letters most indexed words start with.
const commonPrefixes = (length, count = 64) => {
  const counts = new Map();
  for (const w of words) if (w.length > length) counts.set(w.slice(0, length), (counts.get(w.slice(0, length)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, count).map(([p]) => p);
};
const ofLength = (n) => dict.filter((w) => w.length === n);
const letters = 'abcdefghijklmnopqrstuvwxyz0123456789';
// The worst queries under the bound of 64 distinct terms and 1000 characters.
const queries = {
  '64 of 1-2 letters': Array.from({ length: 64 }, (_, i) => letters[i % 36] + (i >= 36 ? letters[i % 26] : '')).join(' '),
  '64 prefixes of 3': commonPrefixes(3).join(' '),
  '64 prefixes of 4': commonPrefixes(4).join(' '),
  '64 prefixes of 5': commonPrefixes(5).join(' '),
  '64 prefixes of 6': commonPrefixes(6).join(' '),
  ...Object.fromEntries([5, 6, 7, 8].map((n) => [`64 words of ${n}`, Array.from({ length: 64 }, () => pick(ofLength(n))).join(' ')])),
  '47 of 20 letters': Array.from({ length: 47 }, () => { let w = ''; while (w.length < 20) w += pick(); return w.slice(0, 20); }).join(' '),
  // The check before a write searches with an item's content: up to
  // 8000 characters, which no bound on terms covers (task 5.3).
  'content of 8000: prefixes of 3': commonPrefixes(3, 2000).join(' ').slice(0, 8000),
};
// A word of an item with one letter changed: is the item in the first ten?
const typos = Array.from({ length: 40 }, (_, k) => {
  const item = items[k * 97];
  const w = item.content.split(' ').filter((x) => x.length >= 6)[0];
  const at = 2 + (k % (w.length - 3));
  return { id: item.id, query: w.slice(0, at) + (w[at] === 'e' ? 'a' : 'e') + w.slice(at + 1) };
});

console.log(`${words.size} distinct words in the items`);
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
for (const [name, options] of Object.entries(variants)) {
  const index = new MiniSearch({ fields: ['content'], processTerm: fold, searchOptions: { ...options, processTerm: fold } });
  index.addAll(items);
  const rows = Object.entries(queries).map(([label, q]) => {
    index.search(q);
    const times = [];
    const heaps = [];
    for (let run = 0; run < 5; run++) {
      globalThis.gc?.();
      const before = process.memoryUsage().heapUsed;
      const t = performance.now();
      const hits = index.search(q);
      times.push(performance.now() - t);
      heaps.push(process.memoryUsage().heapUsed - before);
      if (hits.length < 0) console.log('never');
    }
    return `${label}: ${Math.round(median(times))} ms, ${Math.max(0, Math.round(median(heaps) / 2 ** 20))} MB`;
  });
  const found = typos.filter(({ id, query }) => index.search(query).slice(0, 10).some((h) => h.id === id)).length;
  console.log(`${name} | typo found ${found}/40\n  ${rows.join('\n  ')}`);
}
