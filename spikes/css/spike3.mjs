// Spike 3: does "members as acl:agent lines, no group document" work on CSS?
// Run: node spike3.mjs (server must run on port 3000)
// owner = Amelia, reader = family member, member = someone outside the family.
import { readFileSync } from 'node:fs';

const BASE = 'http://localhost:3000';
const RUN = Date.now().toString(36);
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
    body: JSON.stringify({ name: `spike3-${RUN}`, webId: webId(name) }),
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
for (const n of ['owner', 'reader', 'member']) H[n] = await login(n);
const req = (who, url, opt = {}) =>
  fetch(url, { ...opt, headers: { ...(who ? H[who] : {}), ...(opt.headers || {}) } });
const put = (who, url, type, body) =>
  req(who, url, { method: 'PUT', headers: { 'content-type': type }, body });
const status = async (who, url) => (await req(who, url, { headers: { accept: 'text/turtle' } })).status;

const results = [];
function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}: got ${JSON.stringify(got)}${ok ? '' : `, expected ${JSON.stringify(want)}`}`);
}
const who3 = async (url) => [await status('reader', url), await status('member', url), await status(null, url)];

// What the owner tool would generate from "family = [reader]", "family may read health and food".
const acl = (members) => `@prefix acl: <http://www.w3.org/ns/auth/acl#> .
<#owner> a acl:Authorization ;
  acl:agent <${webId('owner')}> ;
  acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read, acl:Write, acl:Control .
${members.length ? `<#readers> a acl:Authorization ;
  acl:agent ${members.map((m) => `<${webId(m)}>`).join(', ')} ;
  acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read .` : ''}`;

const root = `${BASE}/owner/spike3-${RUN}/`;
await put('owner', root, 'text/turtle', '');
await put('owner', `${root}.acl`, 'text/turtle', acl([]));
const topics = ['health', 'food'];
const applyGroup = async (members) => {
  for (const t of topics) await put('owner', `${root}${t}/.acl`, 'text/turtle', acl(members));
};
for (const t of topics) {
  await put('owner', `${root}${t}/`, 'text/turtle', '');
  await put('owner', `${root}${t}/item1.jsonld`, 'application/ld+json', JSON.stringify({ '@id': '', text: `a ${t} fact` }));
}

console.log('## 1 family = [reader]; family may read health and food');
await applyGroup(['reader']);
check('health container [reader, outsider, anonymous]', await who3(`${root}health/`), [200, 403, 401]);
check('item inside health (rule is inherited)', await who3(`${root}health/item1.jsonld`), [200, 403, 401]);
check('food container', await who3(`${root}food/`), [200, 403, 401]);

console.log('\n## 2 can anyone but the owner see who is in the family?');
check('health/.acl (the only place where members are listed)', await who3(`${root}health/.acl`), [403, 403, 401]);
check('owner reads health/.acl', await status('owner', `${root}health/.acl`), 200);
const r = await req('reader', `${root}health/`, { headers: { accept: 'text/turtle' } });
const body = await r.text();
const heads = [...r.headers].map(([k, v]) => `${k}: ${v}`).join('\n');
check('response to reader mentions the outsider or other members', (body + heads).includes(webId('member')), false);
check('response to reader mentions the reader\'s own WebID', (body + heads).includes(webId('reader')), false);
console.log(`      WAC-Allow header seen by reader: ${r.headers.get('wac-allow')}`);
check('reader cannot write', (await put('reader', `${root}health/x.jsonld`, 'application/ld+json', '{}')).status, 403);
check('a private topic without a readers rule', await (async () => {
  await put('owner', `${root}private/`, 'text/turtle', '');
  await put('owner', `${root}private/.acl`, 'text/turtle', acl([]));
  return who3(`${root}private/`);
})(), [403, 403, 401]);

console.log('\n## 3 owner adds the outsider to the family (owner tool rewrites both ACLs)');
await applyGroup(['reader', 'member']);
check('health container', await who3(`${root}health/`), [200, 200, 401]);
check('food container', await who3(`${root}food/`), [200, 200, 401]);

console.log('\n## 4 owner removes reader from the family');
await applyGroup(['member']);
check('health container (revoked at once)', await who3(`${root}health/`), [403, 200, 401]);
check('item inside health', await who3(`${root}health/item1.jsonld`), [403, 200, 401]);
check('food container', await who3(`${root}food/`), [403, 200, 401]);

console.log(`\n${results.filter(Boolean).length} of ${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
