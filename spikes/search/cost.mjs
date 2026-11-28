// The cost of the worst queries recall accepts, and whether a word with
// one letter changed is still found, per tolerance of ./variants.mjs
// (#137). Items: 5,000 of 80 words each from the system's word list
// (/usr/share/dict/words, macOS), so that prefixes and fuzzy matches
// meet a large vocabulary. Run: node --max-old-space-size=8000 cost.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { variants } from './variants.mjs';
const require = createRequire(new URL('./package.json', import.meta.url));
const MiniSearch = require('minisearch');

const dict = readFileSync('/usr/share/dict/words', 'utf8').split('\n').filter((w) => /^[a-z]+$/.test(w));
let seed = 7;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
const pick = () => dict[Math.floor(rnd() * dict.length)];
const items = Array.from({ length: 5000 }, (_, i) => ({ id: `i${i}`, content: Array.from({ length: 80 }, pick).join(' ') }));
const fold = (v) => v.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

// The worst queries under the bound of 64 distinct terms and 1000 characters.
const letters = 'abcdefghijklmnopqrstuvwxyz0123456789';
const queries = {
  '64 short': Array.from({ length: 64 }, (_, i) => letters[i % 36] + (i >= 36 ? letters[i % 26] : '')).join(' '),
  '47 x 20 letters': Array.from({ length: 47 }, () => { let w = ''; while (w.length < 20) w += pick(); return w.slice(0, 20); }).join(' '),
  '64 words of 8': Array.from({ length: 64 }, () => dict.filter((w) => w.length === 8)[Math.floor(rnd() * 1000)]).join(' '),
};
// A word of an item with one letter changed: is the item in the first ten?
const typos = Array.from({ length: 40 }, (_, k) => {
  const item = items[k * 97];
  const w = item.content.split(' ').filter((x) => x.length >= 6)[0];
  const at = 2 + (k % (w.length - 3));
  return { id: item.id, query: w.slice(0, at) + (w[at] === 'e' ? 'a' : 'e') + w.slice(at + 1) };
});

for (const [name, options] of Object.entries(variants)) {
  const index = new MiniSearch({ fields: ['content'], processTerm: fold, searchOptions: { ...options, processTerm: fold } });
  index.addAll(items);
  const times = Object.entries(queries).map(([label, q]) => {
    const t = performance.now();
    index.search(q);
    return `${label}: ${Math.round(performance.now() - t)} ms`;
  });
  const found = typos.filter(({ id, query }) => index.search(query).slice(0, 10).some((h) => h.id === id)).length;
  console.log(`${name}: ${times.join(' | ')} | typo found: ${found}/40`);
}
