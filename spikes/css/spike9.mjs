// Spike 9 (ADR-0037, specification 1.1): does a memory item written with "@id": ""
// survive on the server unchanged, and does every reader resolve it to the address
// it was read from? Runs against two stores of CSS 7.3.0: in memory (the tests) and
// the file store (`npm run solid`, development).
// Also shows the failure mode named in ADR-0037: a JSON-LD processor given no base
// address cannot resolve "" (G2 of the review).
//
// Run: node spike9.mjs
// The script starts and stops its own servers on port 3209; nothing is kept.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { JsonLdParser } from 'jsonld-streaming-parser';
import { Parser as TurtleParser } from 'n3';

const PORT = 3209;
const BASE = `http://localhost:${PORT}`;
let ok = 0, all = 0;
const check = (label, got, want) => {
  all++; const pass = got === want;
  if (pass) ok++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${label}: ${got}${pass ? '' : ` (expected ${want})`}`);
};
const info = (label, value) => console.log(`info ${label}: ${value}`);

async function startServer(args) {
  const proc = spawn('npx', ['community-solid-server', '-p', String(PORT), '-b', `${BASE}/`, '-l', 'warn', ...args],
    { stdio: 'ignore' });
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(`${BASE}/.account/`)).ok) return proc; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  proc.kill(); throw new Error('server did not start');
}

// A memory item as in specification 1.1, example 1, with "@id": "".
const item = (uuid) => ({
  '@context': {
    '@vocab': 'https://knowledge-pods.example/vocab#',
    prov: 'http://www.w3.org/ns/prov#',
    xsd: 'http://www.w3.org/2001/XMLSchema#',
    identifier: { '@type': '@id' },
    'prov:generatedAtTime': { '@type': 'xsd:dateTime' },
  },
  '@id': '',
  '@type': 'MemoryItem',
  identifier: `urn:uuid:${uuid}`,
  memoryType: 'semantic',
  topic: 'work',
  content: 'The staging deploy runs every night at 02:00.',
  'prov:generatedAtTime': '2026-11-23T10:00:00Z',
});

const quadsFromJsonLd = (text, baseIRI) => new Promise((resolve, reject) => {
  const quads = [];
  const parser = new JsonLdParser(baseIRI ? { baseIRI } : {});
  parser.on('data', (q) => quads.push(q)).on('error', reject).on('end', () => resolve(quads));
  parser.write(text); parser.end();
});

async function run(label, args) {
  console.log(`\n== ${label}`);
  const server = await startServer(args);
  try {
    const run = Date.now().toString(36);
    const pod = `p-${run}`;
    const json = (r) => r.json();
    const idx0 = await json(await fetch(`${BASE}/.account/`));
    const { authorization } = await json(await fetch(idx0.controls.account.create, { method: 'POST' }));
    const acct = { authorization: `CSS-Account-Token ${authorization}`, 'content-type': 'application/json' };
    const c = (await json(await fetch(`${BASE}/.account/`, { headers: { authorization: acct.authorization } }))).controls;
    await fetch(c.password.create, { method: 'POST', headers: acct,
      body: JSON.stringify({ email: `spike9-${run}@example.org`, password: randomUUID() }) });
    await fetch(c.account.pod, { method: 'POST', headers: acct, body: JSON.stringify({ name: pod }) });
    const webId = `${BASE}/${pod}/profile/card#me`;
    const cc = await json(await fetch(c.account.clientCredentials, { method: 'POST', headers: acct,
      body: JSON.stringify({ name: `spike9-${run}`, webId }) }));
    const basic = Buffer.from(`${encodeURIComponent(cc.id)}:${encodeURIComponent(cc.secret)}`).toString('base64');
    const t = await json(await fetch(`${BASE}/.oidc/token`, { method: 'POST',
      headers: { authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials&scope=webid' }));
    const auth = { authorization: `${t.token_type} ${t.access_token}` };

    const uuid = randomUUID();
    const body = JSON.stringify(item(uuid), null, 2);
    const app = `${BASE}/${pod}/knowledge-pods/memory/`;
    const addresses = [`${app}private/${uuid}.jsonld`, `${app}work/${uuid}.jsonld`];

    for (const address of addresses) {
      const put = await fetch(address, { method: 'PUT', headers: { ...auth, 'content-type': 'application/ld+json' }, body });
      check(`PUT ${address.slice(app.length)}`, put.status, 201);

      const asJsonLd = await fetch(address, { headers: { ...auth, accept: 'application/ld+json' } });
      const text = await asJsonLd.text();
      check('  read back byte for byte', text === body, true);
      check('  "@id" still empty', JSON.parse(text)['@id'], '');

      const quads = await quadsFromJsonLd(text, address);
      const subjects = new Set(quads.map((q) => q.subject.value));
      check('  JSON-LD with base: subject is the address read from', [...subjects].join(' '), address);

      const asTurtle = await (await fetch(address, { headers: { ...auth, accept: 'text/turtle' } })).text();
      const tq = new TurtleParser({ baseIRI: address }).parse(asTurtle);
      check('  server Turtle: subject is the address', [...new Set(tq.map((q) => q.subject.value))].join(' '), address);
      info('  server Turtle names the subject as', asTurtle.includes('<>') ? '<>' : (asTurtle.match(/<[^>]*\.jsonld>/) || ['?'])[0]);
    }

    // G2: a JSON-LD processor that is given no base address.
    try {
      const quads = await quadsFromJsonLd(body, undefined);
      const subjects = [...new Set(quads.map((q) => `${q.subject.termType}:${q.subject.value || '(empty)'}`))];
      info('without base: quads', `${quads.length}, subjects ${subjects.join(' ')}`);
    } catch (e) {
      info('without base: parser error', e.message.split('\n')[0]);
    }
  } finally {
    server.kill();
    await new Promise((r) => setTimeout(r, 1000));
  }
}

await run('CSS 7.3.0 in memory (default configuration)', []);
const dir = mkdtempSync(join(tmpdir(), 'spike9-'));
try {
  await run('CSS 7.3.0 file store (@css:config/file.json)', ['-c', '@css:config/file.json', '-f', dir]);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(`\n${ok} of ${all} checks passed`);
