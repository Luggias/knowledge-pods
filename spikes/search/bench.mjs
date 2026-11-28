// Search library benchmark for recall (ADR-0017): index built per request, then one query.
// Run: npm install --ignore-scripts && node bench.mjs . [library]
// Settings as tuned for the ADR: MiniSearch fuzzy 0.3 (FUZ), Orama tolerance 2 (TOL), Fuse.js extended (FUSE_EXT=1).
// VARIANT picks a MiniSearch tolerance from ./variants.mjs instead of FUZ (#137).
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
const require = createRequire(new URL('./package.json', import.meta.url));
const MiniSearch = require('minisearch');
const { variants } = await import('./variants.mjs');
if (process.env.VARIANT && !Object.hasOwn(variants, process.env.VARIANT))
  throw new Error(`unknown VARIANT; the variants are ${Object.keys(variants).join(', ')}`);
const FlexSearch = require('flexsearch');
const { create, insertMultiple, search: oramaSearch } = require('@orama/orama');
const Fuse = require('fuse.js');
const lunr = require('lunr');
const initSqlJs = require('sql.js');

// ---- corpus -------------------------------------------------------------
const targets = [
  ['t1', 'Commits follow Conventional Commits; the body explains why, not what.', ['convention', 'git']],
  ['t2', 'Amelia is allergic to nuts.', ['allergy', 'food']],
  ['t3', 'The test server runs Community Solid Server 7.3.0.', ['infra', 'solid']],
  ['t4', 'Pull requests are merged as merge commits, never squashed.', ['convention', 'git']],
  ['t5', 'Die Abgabe des Berichts ist am 14. Dezember.', ['deadline', 'report']],
  ['t6', 'Lukas eats vegetarian.', ['food']],
  ['t7', 'The prototype is written in TypeScript on Node.js.', ['stack']],
  ['t8', 'Every pull request is reviewed by the other student before it is merged.', ['review', 'process']],
  ['t9', 'ACLs are written only by the owner tool, never by an agent.', ['access', 'security']],
  ['t10', 'Wir essen mittags meistens in der Mensa.', ['food', 'routine']],
];
const queries = [
  ['commit message convention', 't1', 'paraphrase'],
  ['nut allergy', 't2', 'word form'],
  ['which Solid server do we test on', 't3', 'question'],
  ['merge strategy for pull requests', 't4', 'word form'],
  ['Abgabetermin Bericht', 't5', 'German compound'],
  ['conventinal commits', 't1', 'typo'],
  ['deadline', 't5', 'tag only'],
  ['vegetarian food', 't6', 'plain'],
  ['programming language of the prototype', 't7', 'paraphrase'],
  ['who reviews pull requests', 't8', 'question'],
  ['ACL', 't9', 'short term'],
  ['Mittagessen', 't10', 'German compound'],
];
const words = ['commit', 'server', 'pull', 'request', 'review', 'food', 'merge', 'test', 'meeting', 'Solid',
  'Pod', 'topic', 'agent', 'owner', 'item', 'deadline', 'report', 'Bericht', 'Treffen', 'Server', 'Abgabe',
  'convention', 'branch', 'issue', 'spec', 'ADR', 'decision', 'lunch', 'Mensa', 'coffee', 'TypeScript', 'Python'];
const tagPool = ['git', 'food', 'infra', 'process', 'meeting', 'report', 'stack', 'access', 'routine', 'review'];
let seed = 42;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
function corpus(n) {
  const items = targets.map(([id, content, tags]) => ({ id, content, tags }));
  for (let i = items.length; i < n; i++) {
    const len = 6 + Math.floor(rnd() * 10);
    const content = Array.from({ length: len }, () => pick(words)).join(' ') + '.';
    items.push({ id: `d${i}`, content, tags: [pick(tagPool), pick(tagPool)] });
  }
  return items;
}

// ---- adapters: each returns ids in rank order ---------------------------
const fold = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const tok = (s) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const SQL = await initSqlJs();
const adapters = {
  'own BM25': async (items, q, k) => {
    const docs = items.map((it) => [...tok(it.content), ...it.tags.flatMap((t) => [t, t])]);
    const df = new Map(); docs.forEach((d) => new Set(d).forEach((t) => df.set(t, (df.get(t) || 0) + 1)));
    const avg = docs.reduce((a, d) => a + d.length, 0) / docs.length, N = docs.length;
    const qt = tok(q);
    const scored = docs.map((d, i) => {
      let s = 0;
      for (const t of qt) {
        const f = d.filter((x) => x === t).length; if (!f) continue;
        const idf = Math.log(1 + (N - df.get(t) + 0.5) / (df.get(t) + 0.5));
        s += idf * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * d.length / avg));
      }
      return [items[i].id, s];
    }).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]);
    return scored.slice(0, k).map(([id]) => id);
  },
  MiniSearch: async (items, q, k) => {
    const ms = new MiniSearch({ fields: ['content', 'tags'], extractField: (d, f) => (f === 'tags' ? d.tags.join(' ') : d[f]),
      processTerm: (t) => fold(t), searchOptions: { boost: { tags: 2 }, ...(process.env.VARIANT ? variants[process.env.VARIANT] : { prefix: true, fuzzy: Number(process.env.FUZ || 0.3) }) } });
    ms.addAll(items);
    return ms.search(q).slice(0, k).map((r) => r.id);
  },
  FlexSearch: async (items, q, k) => {
    const ix = new FlexSearch.Document({ document: { id: 'id', index: ['content', 'tags'] }, tokenize: 'forward', encoder: 'LatinBalance' });
    for (const it of items) ix.add({ id: it.id, content: it.content, tags: it.tags.join(' ') });
    const res = ix.search(q, { limit: k, suggest: true });
    const seen = []; for (const f of res) for (const id of f.result) if (!seen.includes(id)) seen.push(id);
    return seen.slice(0, k);
  },
  Orama: async (items, q, k) => {
    const db = create({ schema: { id: 'string', content: 'string', tags: 'string[]' } });
    await insertMultiple(db, items);
    const r = await oramaSearch(db, { term: q, properties: ['content', 'tags'], boost: { tags: 2 }, tolerance: Number(process.env.TOL || 2), limit: k });
    return r.hits.map((h) => h.document.id);
  },
  'Fuse.js': async (items, q, k) => {
    const ext = process.env.FUSE_EXT !== '0';
    const f = new Fuse(items, { keys: [{ name: 'content', weight: 1 }, { name: 'tags', weight: 2 }], ignoreLocation: true, threshold: 0.4, useExtendedSearch: ext });
    const query = ext ? { $or: tok(q).flatMap((t) => [{ content: t }, { tags: t }]) } : q;
    return f.search(query).slice(0, k).map((r) => r.item.id);
  },
  Lunr: async (items, q, k) => {
    const ix = lunr(function () { this.ref('id'); this.field('content'); this.field('tags', { boost: 2 }); items.forEach((d) => this.add({ ...d, tags: d.tags.join(' ') })); });
    let r = []; try { r = ix.search(tok(q).map((t) => `${t}~1`).join(' ')); } catch { r = []; }
    return r.slice(0, k).map((x) => x.ref);
  },
  'sql.js FTS4': async (items, q, k) => {
    const db = new SQL.Database();
    db.run("CREATE VIRTUAL TABLE t USING fts4(id, content, tags, tokenize=porter)");
    const st = db.prepare('INSERT INTO t VALUES (?,?,?)');
    for (const it of items) st.run([it.id, fold(it.content), it.tags.join(' ')]); st.free();
    const m = tok(q).map((t) => `${t}*`).join(' OR ');
    // FTS4 has no bm25(); rank by the number of matching phrases (matchinfo 'x' is not exposed simply), so order by hits via offsets length
    const res = db.exec("SELECT id, length(offsets(t)) AS o FROM t WHERE t MATCH ? ORDER BY o DESC LIMIT ?", [m, k]);
    db.close();
    return res.length ? res[0].values.map((v) => v[0]) : [];
  },
};

// ---- run ----------------------------------------------------------------
const out = {};
for (const n of [300, 3000]) {
  const items = corpus(n);
  for (const [name, fn] of Object.entries(adapters).filter(([n]) => !process.argv[3] || n === process.argv[3])) {
    let h1 = 0, h5 = 0, mrr = 0; const misses = []; const times = [];
    for (const [q, target, kind] of queries) {
      const t0 = performance.now();
      let ids = [];
      try { ids = await fn(items, q, 10); } catch (e) { ids = []; misses.push(`${kind}:ERR ${e.message.slice(0, 40)}`); }
      times.push(performance.now() - t0);
      const r = ids.indexOf(target);
      if (r === 0) h1++; if (r >= 0 && r < 5) h5++; if (r >= 0) mrr += 1 / (r + 1);
      if (r < 0 || r >= 5) misses.push(kind);
    }
    times.sort((a, b) => a - b);
    (out[name] ||= {})[n] = { h1, h5, mrr: +(mrr / queries.length).toFixed(2), median_ms: +times[Math.floor(times.length / 2)].toFixed(1), max_ms: +times.at(-1).toFixed(1), misses };
  }
}
console.log(JSON.stringify(out, null, 1));
