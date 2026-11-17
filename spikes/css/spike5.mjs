// Spike 5 (#9, ADR-0003 Option 2, ADR-0009): checks the decisions Lukas asked about on 2026-11-13.
//  A. Conditional writes: does CSS honour If-Match / If-None-Match on PUT and PATCH to an .acl
//     document and to a group document (two devices of the owner changing access at once)?
//  B. One authorization block per group with rdfs:seeAlso to the group document, plus a block
//     for individual grants: does CSS accept the extra triple, and does a WebID that stands in
//     two blocks lose access only when it is in none?
//
// Run: node spike5.mjs          local CSS on port 3000 (seed.json)
//      node spike5.mjs hosted   hosted CSS (hosted.json)
// Everything created below the spike root is deleted again at the end.
import { readFileSync } from 'node:fs';

const HOSTED = process.argv[2] === 'hosted';
const cfg = HOSTED ? JSON.parse(readFileSync(new URL('./hosted.json', import.meta.url))) : null;
const seed = HOSTED ? null : JSON.parse(readFileSync(new URL('./seed.json', import.meta.url)));
const BASE = HOSTED ? cfg.base : 'http://localhost:3000';
const RUN = Date.now().toString(36);
const webId = (n) => `${BASE}/${n}/profile/card#me`;

async function tokenFor(id, secret) {
  const basic = Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`).toString('base64');
  const tok = await (await fetch(`${BASE}/.oidc/token`, {
    method: 'POST',
    headers: { authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials&scope=webid',
  })).json();
  if (!tok.access_token) throw new Error(`no access token: ${tok.error || 'unknown error'}`);
  return { authorization: `${tok.token_type} ${tok.access_token}` };
}

async function localCredentials(name) {
  const acc = seed.find((a) => a.pods[0].name === name);
  const idx = await (await fetch(`${BASE}/.account/`)).json();
  const { authorization } = await (await fetch(idx.controls.password.login, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: acc.email, password: acc.password }),
  })).json();
  const token = { authorization: `CSS-Account-Token ${authorization}` };
  const idx2 = await (await fetch(`${BASE}/.account/`, { headers: token })).json();
  return (await fetch(idx2.controls.account.clientCredentials, {
    method: 'POST', headers: { ...token, 'content-type': 'application/json' },
    body: JSON.stringify({ name: `spike5-${RUN}`, webId: webId(name) }),
  })).json();
}

const H = {};
for (const n of ['owner', 'reader', 'member']) {
  const cc = HOSTED ? cfg.tokens[n] : await localCredentials(n);
  H[n] = await tokenFor(cc.id, cc.secret);
}

const created = [];
const req = (who, url, opt = {}) =>
  fetch(url, { ...opt, headers: { ...(who ? H[who] : {}), ...(opt.headers || {}) } });
const put = async (who, url, body, extra = {}, type = 'text/turtle') => {
  const r = await req(who, url, { method: 'PUT', headers: { 'content-type': type, ...extra }, body });
  if (r.ok && !url.endsWith('.acl') && !created.includes(url)) created.push(url);
  return r;
};
const etag = async (url) => (await req('owner', url, { headers: { accept: 'text/turtle' } })).headers.get('etag');
const status = async (who, url) => (await req(who, url, { headers: { accept: 'text/turtle' } })).status;
const body = async (url) => (await req('owner', url, { headers: { accept: 'text/turtle' } })).text();

const results = [];
function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}: got ${JSON.stringify(got)}${ok ? '' : `, expected ${JSON.stringify(want)}`}`);
}

const P = `@prefix acl: <http://www.w3.org/ns/auth/acl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .`;
const ownerBlock = `<#owner> a acl:Authorization ;
  acl:agent <${webId('owner')}> ;
  acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read, acl:Write, acl:Control .`;
const block = (id, members, seeAlso) => (members.length ? `<#${id}> a acl:Authorization ;
  acl:agent ${members.map((m) => `<${webId(m)}>`).join(', ')} ;${seeAlso ? `\n  rdfs:seeAlso <${seeAlso}> ;` : ''}
  acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read .` : '');
const acl = (...blocks) => [P, ownerBlock, ...blocks].join('\n');

const root = `${BASE}/owner/spike5-${RUN}/`;
const topic = `${root}health/`;
const topicAcl = `${topic}.acl`;
const groups = `${root}groups/`;
const family = `${groups}family.ttl`;
const familyDoc = (members) => `@prefix vcard: <http://www.w3.org/2006/vcard/ns#> .
<#group> a vcard:Group ;${members.length ? `\n  vcard:hasMember ${members.map((m) => `<${webId(m)}>`).join(', ')} ;` : ''}
  vcard:fn "family" .`;

let exit = 1;
try {
  await put('owner', root, '');
  await put('owner', `${root}.acl`, acl());
  await put('owner', topic, '');
  await put('owner', `${topic}item1.jsonld`, JSON.stringify({ '@id': '', text: 'a health fact' }), {}, 'application/ld+json');
  await put('owner', groups, '');
  await put('owner', family, familyDoc(['reader']));
  await put('owner', topicAcl, acl(block('family', ['reader'], `${family}#group`)));

  console.log(`## A. conditional writes on the .acl of a topic (${HOSTED ? 'hosted' : 'local'} CSS)`);
  const e0 = await etag(topicAcl);
  check('GET on the .acl returns an ETag', Boolean(e0), true);
  check('reader reads the topic before any change', await status('reader', topic), 200);

  // Device 1 and device 2 both read version e0. Device 1 removes the reader first.
  const d1 = await put('owner', topicAcl, acl(), { 'if-match': e0 });
  check('device 1: PUT with If-Match = current ETag succeeds', d1.ok, true);
  const e1 = await etag(topicAcl);
  check('ETag changes after the write', e1 !== e0, true);
  check('removal by device 1 is in effect', await status('reader', topic), 403);

  // Device 2 still holds e0 and wants to add the reader back plus the member.
  const d2 = await put('owner', topicAcl, acl(block('family', ['reader', 'member'], `${family}#group`)), { 'if-match': e0 });
  check('device 2: PUT with the old ETag is refused', d2.status, 412);
  check('after the refusal the .acl is unchanged (same ETag)', await etag(topicAcl), e1);
  check('after the refusal neither reader nor member reads', [await status('reader', topic), await status('member', topic)], [403, 403]);

  // Device 2 reads again and retries with the new ETag (what the owner tool does).
  const d2b = await put('owner', topicAcl, acl(block('family', ['member'], `${family}#group`)), { 'if-match': e1 });
  check('device 2: retry with the fresh ETag succeeds', d2b.ok, true);
  check('member reads after the retry', await status('member', topic), 200);

  // RFC 9110 says 412 here. CSS 7.1.9 and 7.3.0 create the .acl instead (finding, see #9):
  // If-Match does not protect against a concurrent delete of an .acl.
  check('FINDING: PUT with If-Match on a missing .acl creates it (RFC 9110: 412)',
    (await put('owner', `${groups}.acl`, acl(), { 'if-match': e1 })).status, 201);
  check('If-None-Match: * on an existing .acl is refused (create only)',
    (await put('owner', topicAcl, acl(), { 'if-none-match': '*' })).status, 412);

  const stalePatch = await req('owner', topicAcl, {
    method: 'PATCH',
    headers: { 'content-type': 'text/n3', 'if-match': e0 },
    body: `@prefix solid: <http://www.w3.org/ns/solid/terms#>. @prefix acl: <http://www.w3.org/ns/auth/acl#>.
_:p a solid:InsertDeletePatch; solid:inserts { <#family> acl:agent <${webId('reader')}> . }.`,
  });
  check('PATCH on the .acl with an old ETag is refused', stalePatch.status, 412);
  check('reader still cannot read after the refused PATCH', await status('reader', topic), 403);

  console.log('\n## A. conditional writes on the group document');
  const g0 = await etag(family);
  check('device 1 changes the group document with If-Match', (await put('owner', family, familyDoc(['member']), { 'if-match': g0 })).ok, true);
  check('device 2 with the old ETag is refused', (await put('owner', family, familyDoc(['reader', 'member']), { 'if-match': g0 })).status, 412);
  check('group document holds the change of device 1', (await body(family)).includes(webId('reader')), false);

  console.log('\n## B. one block per group with rdfs:seeAlso, plus a block for individual grants');
  const familyBlock = (m) => block('family', m, `${family}#group`);
  const friendsBlock = (m) => block('friends', m, `${groups}friends.ttl#group`);
  const individual = (m) => block('individual', m);
  await put('owner', topicAcl, acl(familyBlock(['reader']), friendsBlock(['reader', 'member']), individual(['member'])));
  check('CSS keeps rdfs:seeAlso in the stored .acl', (await body(topicAcl)).includes(`${family}#group`), true);
  check('reader (family, friends) and member (friends, individual) read', [await status('reader', topic), await status('member', topic)], [200, 200]);
  check('item inside the topic is inherited', await status('reader', `${topic}item1.jsonld`), 200);

  await put('owner', topicAcl, acl(familyBlock(['reader']), friendsBlock(['member']), individual(['member'])));
  check('reader removed from friends only, still in family: still reads', await status('reader', topic), 200);
  await put('owner', topicAcl, acl(familyBlock([]), friendsBlock(['member']), individual(['member'])));
  check('reader removed from family too, in no block: refused', await status('reader', topic), 403);
  await put('owner', topicAcl, acl(familyBlock([]), friendsBlock([]), individual(['member'])));
  check('member removed from friends, individual grant stays: still reads', await status('member', topic), 200);
  await put('owner', topicAcl, acl(familyBlock([]), friendsBlock([]), individual([])));
  check('member in no block: refused', await status('member', topic), 403);
  check('reader cannot read the .acl (block names and seeAlso stay private)', await status('reader', topicAcl), 403);

  exit = results.every(Boolean) ? 0 : 1;
} finally {
  let left = 0;
  for (const url of [...created].reverse()) {
    if (url.endsWith('/')) await req('owner', `${url}.acl`, { method: 'DELETE' });
    const d = await req('owner', url, { method: 'DELETE' });
    if (!d.ok && d.status !== 404) left += 1;
  }
  console.log(`\ncleanup: ${created.length - left} of ${created.length} resources deleted, spike root now ${await status('owner', root)}`);
  console.log(`${results.filter(Boolean).length} of ${results.length} checks passed`);
}
process.exit(exit);
