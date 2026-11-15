// Spike against a local Community Solid Server. Run: node spike.mjs
// Answers: agentGroup visibility, ACL inheritance, listings, recall latency.
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const BASE = 'http://localhost:3000';
const RUN = Date.now().toString(36); // fresh names per run, avoids the server's group cache
const seed = JSON.parse(readFileSync(new URL('./seed.json', import.meta.url)));
const webId = (n) => `${BASE}/${n}/profile/card#me`;

async function login(name) {
  const acc = seed.find((a) => a.pods[0].name === name);
  const idx = await (await fetch(`${BASE}/.account/`)).json();
  const res = await fetch(idx.controls.password.login, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: acc.email, password: acc.password }),
  });
  const { authorization } = await res.json();
  const auth = { authorization: `CSS-Account-Token ${authorization}` };
  const idx2 = await (await fetch(`${BASE}/.account/`, { headers: auth })).json();
  const cc = await (await fetch(idx2.controls.account.clientCredentials, {
    method: 'POST', headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({ name: `spike-${RUN}`, webId: webId(name) }),
  })).json();
  const basic = Buffer.from(`${encodeURIComponent(cc.id)}:${encodeURIComponent(cc.secret)}`).toString('base64');
  const tok = await (await fetch(`${BASE}/.oidc/token`, {
    method: 'POST',
    headers: { authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials&scope=webid',
  })).json();
  if (!tok.access_token) throw new Error(`no token for ${name}: ${JSON.stringify(tok)}`);
  return { authorization: `${tok.token_type} ${tok.access_token}` };
}

const H = {};
const req = (who, url, opt = {}) =>
  fetch(url, { ...opt, headers: { ...(who ? H[who] : {}), ...(opt.headers || {}) } });
const put = (who, url, type, body) =>
  req(who, url, { method: 'PUT', headers: { 'content-type': type }, body });
const status = async (who, url) => (await req(who, url, { headers: { accept: 'text/turtle' } })).status;
const mkdir = (who, url) => put(who, url, 'text/turtle', '');

const ownerAuth = `
<#owner> a acl:Authorization ;
  acl:agent <${webId('owner')}> ;
  acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read, acl:Write, acl:Control .`;
const aclPrefix = '@prefix acl: <http://www.w3.org/ns/auth/acl#> .\n@prefix foaf: <http://xmlns.com/foaf/0.1/> .';

function item(url, i) {
  return JSON.stringify({
    '@context': { '@vocab': 'https://knowledge-pods.example/vocab#' },
    '@id': url, '@type': 'MemoryItem', topic: 'health',
    content: `Test fact number ${i} about nothing in particular.`,
    sensitivity: 'low', confidence: 0.9,
  });
}

const out = [];
const log = (...a) => { console.log(...a); out.push(a.join(' ')); };

for (const n of ['owner', 'reader', 'member']) H[n] = await login(n);
const root = `${BASE}/owner/spike-${RUN}/`;
await mkdir('owner', root);
await put('owner', `${root}.acl`, 'text/turtle', `${aclPrefix}${ownerAuth}`);
log(`run ${RUN}, root ${root}`);

// ---- Test 1: does acl:agentGroup need a public group document?
log('\n## 1 agentGroup: who must be able to read the group document');
const groupAcls = {
  'owner only': null,
  'members may read': `${aclPrefix}
<#o> a acl:Authorization ; acl:agent <${webId('owner')}> ; acl:accessTo <./GROUP> ; acl:mode acl:Read, acl:Write, acl:Control .
<#m> a acl:Authorization ; acl:agent <${webId('reader')}> ; acl:accessTo <./GROUP> ; acl:mode acl:Read .`,
  'public may read': `${aclPrefix}
<#o> a acl:Authorization ; acl:agent <${webId('owner')}> ; acl:accessTo <./GROUP> ; acl:mode acl:Read, acl:Write, acl:Control .
<#p> a acl:Authorization ; acl:agentClass foaf:Agent ; acl:accessTo <./GROUP> ; acl:mode acl:Read .`,
};
await mkdir('owner', `${root}groups/`);
let k = 0;
let publicCase;
for (const [label, acl] of Object.entries(groupAcls)) {
  k += 1;
  const g = `g${k}.ttl`;
  const gUrl = `${root}groups/${g}`;
  const c = `${root}topic${k}/`;
  await put('owner', gUrl, 'text/turtle',
    `@prefix vcard: <http://www.w3.org/2006/vcard/ns#> .\n<#g> a vcard:Group ; vcard:hasMember <${webId('reader')}> .`);
  if (acl) await put('owner', `${gUrl}.acl`, 'text/turtle', acl.replaceAll('./GROUP', `./${g}`));
  await mkdir('owner', c);
  const r = await put('owner', `${c}.acl`, 'text/turtle', `${aclPrefix}${ownerAuth}
<#readers> a acl:Authorization ; acl:agentGroup <${gUrl}#g> ;
  acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read .`);
  await put('owner', `${c}${randomUUID()}.jsonld`, 'application/ld+json', item(`${c}x`, 0));
  log(`group doc "${label}" (acl write ${r.status}): topic container -> group member ${await status('reader', c)}, non-member ${await status('member', c)}, anonymous ${await status(null, c)}; group doc itself -> member ${await status('reader', gUrl)}, non-member ${await status('member', gUrl)}, anonymous ${await status(null, gUrl)}`);
  if (label === 'public may read') publicCase = { gUrl, c };
}

// ---- Test 1b: revocation through the group document
log('\n## 1b revocation: remove the member from the group document');
if (publicCase) {
  const { gUrl, c } = publicCase;
  const before = await status('reader', c);
  await put('owner', gUrl, 'text/turtle',
    `@prefix vcard: <http://www.w3.org/2006/vcard/ns#> .\n<#g> a vcard:Group ; vcard:hasMember <${webId('member')}> .`);
  const t0 = Date.now();
  const right = await status('reader', c);
  const added = await status('member', c);
  log(`before ${before}; right after the change: removed member ${right}, newly added member ${added} (${Date.now() - t0} ms after write)`);
  await new Promise((r) => setTimeout(r, 5000));
  log(`5 s later: removed member ${await status('reader', c)}, newly added member ${await status('member', c)}`);
}

// ---- Test 2: inheritance
log('\n## 2 inheritance');
const mem = `${root}memory/`;
await mkdir('owner', mem);
await mkdir('owner', `${mem}private/`);
await put('owner', `${mem}private/${randomUUID()}.jsonld`, 'application/ld+json', item('x', 0));
log(`memory/private/ without own ACL: owner ${await status('owner', `${mem}private/`)}, reader ${await status('reader', `${mem}private/`)}, anonymous ${await status(null, `${mem}private/`)}`);
await mkdir('owner', `${mem}food/`);
const noOwner = await put('owner', `${mem}food/.acl`, 'text/turtle', `${aclPrefix}
<#readers> a acl:Authorization ; acl:agent <${webId('reader')}> ;
  acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read .`);
log(`topic ACL that does not restate the owner (write ${noOwner.status}): owner ${await status('owner', `${mem}food/`)}, reader ${await status('reader', `${mem}food/`)}`);
log(`reader reads the topic ACL itself: ${await status('reader', `${mem}food/.acl`)}`);
await mkdir('owner', `${mem}proj/`);
await put('owner', `${mem}proj/.acl`, 'text/turtle', `${aclPrefix}${ownerAuth}
<#readers> a acl:Authorization ; acl:agent <${webId('reader')}> ;
  acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read .`);
const pItem = `${mem}proj/${randomUUID()}.jsonld`;
await put('owner', pItem, 'application/ld+json', item(pItem, 1));
log(`item inside a granted topic: reader ${await status('reader', pItem)}, member ${await status('member', pItem)}; reader write attempt ${(await put('reader', `${mem}proj/${randomUUID()}.jsonld`, 'application/ld+json', item('x', 2))).status}`);
log(`parent containers for the reader: memory/ ${await status('reader', mem)}, spike root ${await status('reader', root)}`);

// ---- Test 3: listing
log('\n## 3 listing');
const listing = await (await req('reader', `${mem}proj/`, { headers: { accept: 'text/turtle' } })).text();
log(`reader's listing of proj/ contains the item name: ${listing.includes(pItem.split('/').pop())}`);
const stored = await req('reader', pItem, { headers: { accept: 'application/ld+json' } });
log(`item fetched as ${stored.headers.get('content-type')}, ${(await stored.text()).length} bytes`);

// ---- Test 4: latency of list + one request per item
log('\n## 4 latency (localhost, so a lower bound without network)');
const names = (ttl) => [...ttl.matchAll(/<([^<>]+\.jsonld)>/g)].map((m) => m[1]);
async function pool(urls, size, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: size }, async () => { while (i < urls.length) await fn(urls[i++]); }));
}
for (const n of [10, 100, 500]) {
  const c = `${mem}lat${n}/`;
  await mkdir('owner', c);
  await put('owner', `${c}.acl`, 'text/turtle', `${aclPrefix}${ownerAuth}
<#readers> a acl:Authorization ; acl:agent <${webId('reader')}> ;
  acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read .`);
  const urls = Array.from({ length: n }, () => `${c}${randomUUID()}.jsonld`);
  const tw = Date.now();
  await pool(urls, 10, (u) => put('owner', u, 'application/ld+json', item(u, 0)));
  const writeMs = Date.now() - tw;
  const t0 = Date.now();
  const ttl = await (await req('reader', c, { headers: { accept: 'text/turtle' } })).text();
  const listMs = Date.now() - t0;
  const found = [...new Set(names(ttl).map((x) => new URL(x, c).href))];
  const get = async (u) => { await (await req('reader', u, { headers: { accept: 'application/ld+json' } })).text(); };
  const t1 = Date.now(); await pool(found, 1, get); const seqMs = Date.now() - t1;
  const t2 = Date.now(); await pool(found, 10, get); const parMs = Date.now() - t2;
  log(`${n} items (${found.length} listed): write ${writeMs} ms, list ${listMs} ms, fetch one by one ${seqMs} ms, fetch 10 in parallel ${parMs} ms`);
}
