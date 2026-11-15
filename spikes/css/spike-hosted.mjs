// Spike against the hosted Community Solid Server of the Interactions group.
// Repeats the checks of spike.mjs and spike3.mjs and compares with the local results (CSS 7.1.9).
// Run: node spike-hosted.mjs   (needs hosted.json with one client credentials token per test account)
// Everything the script creates is deleted again at the end.
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const cfg = JSON.parse(readFileSync(new URL('./hosted.json', import.meta.url)));
const BASE = cfg.base;
const RUN = Date.now().toString(36); // fresh names per run, avoids the server's group cache
const webId = (n) => `${BASE}/${n}/profile/card#me`;

async function login(name) {
  const cc = cfg.tokens[name];
  if (!cc?.id || !cc?.secret) throw new Error(`hosted.json has no token for ${name}`);
  const basic = Buffer.from(`${encodeURIComponent(cc.id)}:${encodeURIComponent(cc.secret)}`).toString('base64');
  const tok = await (await fetch(`${BASE}/.oidc/token`, {
    method: 'POST',
    headers: { authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials&scope=webid',
  })).json();
  if (!tok.access_token) throw new Error(`no access token for ${name}: ${tok.error || 'unknown error'}`);
  return { authorization: `${tok.token_type} ${tok.access_token}` };
}

const H = {};
for (const n of ['owner', 'reader', 'member']) H[n] = await login(n);

const created = []; // for cleanup, in creation order
const req = (who, url, opt = {}) =>
  fetch(url, { ...opt, headers: { ...(who ? H[who] : {}), ...(opt.headers || {}) } });
const put = async (who, url, type, body) => {
  const r = await req(who, url, { method: 'PUT', headers: { 'content-type': type }, body });
  if (who === 'owner' && r.ok && !url.endsWith('.acl')) created.push(url);
  return r;
};
const status = async (who, url) => (await req(who, url, { headers: { accept: 'text/turtle' } })).status;
const mkdir = (who, url) => put(who, url, 'text/turtle', '');
const who3 = async (url) => [await status('reader', url), await status('member', url), await status(null, url)];

const results = [];
function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  results.push(ok);
  console.log(`${ok ? 'SAME' : 'DIFF'}  ${label}: got ${JSON.stringify(got)}${ok ? '' : `, local result was ${JSON.stringify(want)}`}`);
}

const P = '@prefix acl: <http://www.w3.org/ns/auth/acl#> .\n@prefix foaf: <http://xmlns.com/foaf/0.1/> .';
const ownerAuth = `
<#owner> a acl:Authorization ;
  acl:agent <${webId('owner')}> ;
  acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read, acl:Write, acl:Control .`;
const acl = (members) => `${P}${ownerAuth}
${members.length ? `<#readers> a acl:Authorization ;
  acl:agent ${members.map((m) => `<${webId(m)}>`).join(', ')} ;
  acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read .` : ''}`;
const item = (url, i) => JSON.stringify({
  '@context': { '@vocab': 'https://knowledge-pods.example/vocab#' },
  '@id': url, '@type': 'MemoryItem', topic: 'health',
  content: `Test fact number ${i} about nothing in particular.`,
  sensitivity: 'low', confidence: 0.9,
});

const root = `${BASE}/owner/spike-${RUN}/`;
try {
  check('owner creates the spike container', (await mkdir('owner', root)).status, 201);
  await put('owner', `${root}.acl`, 'text/turtle', acl([]));
  console.log(`run ${RUN}, root ${root}\n`);

  console.log('## A acl:agentGroup: who must be able to read the group document (spike.mjs test 1)');
  const groupAcls = {
    'owner only': null,
    'members may read': `${P}
<#o> a acl:Authorization ; acl:agent <${webId('owner')}> ; acl:accessTo <./GROUP> ; acl:mode acl:Read, acl:Write, acl:Control .
<#m> a acl:Authorization ; acl:agent <${webId('reader')}> ; acl:accessTo <./GROUP> ; acl:mode acl:Read .`,
    'public may read': `${P}
<#o> a acl:Authorization ; acl:agent <${webId('owner')}> ; acl:accessTo <./GROUP> ; acl:mode acl:Read, acl:Write, acl:Control .
<#p> a acl:Authorization ; acl:agentClass foaf:Agent ; acl:accessTo <./GROUP> ; acl:mode acl:Read .`,
  };
  const localGroup = { 'owner only': [403, 403, 401], 'members may read': [403, 403, 401], 'public may read': [200, 403, 401] };
  await mkdir('owner', `${root}groups/`);
  let k = 0;
  let publicCase;
  for (const [label, gAcl] of Object.entries(groupAcls)) {
    k += 1;
    const g = `g${k}.ttl`;
    const gUrl = `${root}groups/${g}`;
    const c = `${root}topic${k}/`;
    await put('owner', gUrl, 'text/turtle',
      `@prefix vcard: <http://www.w3.org/2006/vcard/ns#> .\n<#g> a vcard:Group ; vcard:hasMember <${webId('reader')}> .`);
    if (gAcl) await put('owner', `${gUrl}.acl`, 'text/turtle', gAcl.replaceAll('./GROUP', `./${g}`));
    await mkdir('owner', c);
    await put('owner', `${c}.acl`, 'text/turtle', `${P}${ownerAuth}
<#readers> a acl:Authorization ; acl:agentGroup <${gUrl}#g> ;
  acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read .`);
    check(`group document "${label}": topic container [group member, non-member, anonymous]`, await who3(c), localGroup[label]);
    if (label === 'public may read') publicCase = { gUrl, c };
  }
  {
    const { gUrl, c } = publicCase;
    await put('owner', gUrl, 'text/turtle',
      `@prefix vcard: <http://www.w3.org/2006/vcard/ns#> .\n<#g> a vcard:Group ; vcard:hasMember <${webId('member')}> .`);
    check('revocation through the group document, right after the change [removed, added]',
      [await status('reader', c), await status('member', c)], [403, 200]);
  }

  console.log('\n## B inheritance and listing (spike.mjs tests 2 and 3)');
  const mem = `${root}memory/`;
  await mkdir('owner', mem);
  await mkdir('owner', `${mem}private/`);
  check('memory/private/ without own ACL [owner, reader, anonymous]',
    [await status('owner', `${mem}private/`), await status('reader', `${mem}private/`), await status(null, `${mem}private/`)], [200, 403, 401]);
  await mkdir('owner', `${mem}food/`);
  await put('owner', `${mem}food/.acl`, 'text/turtle', `${P}
<#readers> a acl:Authorization ; acl:agent <${webId('reader')}> ;
  acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read .`);
  check('topic ACL that does not name the owner [owner, reader]',
    [await status('owner', `${mem}food/`), await status('reader', `${mem}food/`)], [403, 200]);
  check('reader reads the topic ACL itself', await status('reader', `${mem}food/.acl`), 403);
  await mkdir('owner', `${mem}proj/`);
  await put('owner', `${mem}proj/.acl`, 'text/turtle', acl(['reader']));
  const pItem = `${mem}proj/${randomUUID()}.jsonld`;
  await put('owner', pItem, 'application/ld+json', item(pItem, 1));
  check('item inside a granted topic [reader, member]', [await status('reader', pItem), await status('member', pItem)], [200, 403]);
  check('reader write attempt', (await put('reader', `${mem}proj/${randomUUID()}.jsonld`, 'application/ld+json', item('x', 2))).status, 403);
  check('parent containers for the reader [memory/, spike root]', [await status('reader', mem), await status('reader', root)], [403, 403]);
  const listing = await (await req('reader', `${mem}proj/`, { headers: { accept: 'text/turtle' } })).text();
  check("reader's listing contains the item name", listing.includes(pItem.split('/').pop()), true);

  console.log('\n## C members as acl:agent lines, no group document (spike3.mjs)');
  const topics = ['health', 'food'];
  const s3 = `${root}s3/`;
  await mkdir('owner', s3);
  const applyGroup = async (members) => {
    for (const t of topics) await put('owner', `${s3}${t}/.acl`, 'text/turtle', acl(members));
  };
  for (const t of topics) {
    await mkdir('owner', `${s3}${t}/`);
    await put('owner', `${s3}${t}/item1.jsonld`, 'application/ld+json', JSON.stringify({ '@id': '', text: `a ${t} fact` }));
  }
  await applyGroup(['reader']);
  check('health container [reader, outsider, anonymous]', await who3(`${s3}health/`), [200, 403, 401]);
  check('item inside health (rule is inherited)', await who3(`${s3}health/item1.jsonld`), [200, 403, 401]);
  check('food container', await who3(`${s3}food/`), [200, 403, 401]);
  check('health/.acl, the only place where members are listed', await who3(`${s3}health/.acl`), [403, 403, 401]);
  check('owner reads health/.acl', await status('owner', `${s3}health/.acl`), 200);
  const r = await req('reader', `${s3}health/`, { headers: { accept: 'text/turtle' } });
  const seen = (await r.text()) + [...r.headers].map(([a, b]) => `${a}: ${b}`).join('\n');
  check('response to reader mentions other members', seen.includes(webId('member')), false);
  check('reader cannot write', (await put('reader', `${s3}health/x.jsonld`, 'application/ld+json', '{}')).status, 403);
  await applyGroup(['reader', 'member']);
  check('after adding the outsider: health container', await who3(`${s3}health/`), [200, 200, 401]);
  await applyGroup(['member']);
  check('after removing reader: health container (revoked at once)', await who3(`${s3}health/`), [403, 200, 401]);
  check('after removing reader: item inside health', await who3(`${s3}health/item1.jsonld`), [403, 200, 401]);

  console.log('\n## D latency over the network: listing plus one request per item');
  console.log('   local (localhost): 100 items about 0.25 to 0.5 s');
  const names = (ttl) => [...ttl.matchAll(/<([^<>]+\.jsonld)>/g)].map((m) => m[1]);
  async function pool(urls, size, fn) {
    let i = 0;
    await Promise.all(Array.from({ length: size }, async () => { while (i < urls.length) await fn(urls[i++]); }));
  }
  for (const n of [10, 100]) {
    const c = `${mem}lat${n}/`;
    await mkdir('owner', c);
    await put('owner', `${c}.acl`, 'text/turtle', acl(['reader']));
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
    console.log(`   ${n} items (${found.length} listed): write ${writeMs} ms, list ${listMs} ms, fetch one by one ${seqMs} ms, fetch 10 in parallel ${parMs} ms`);
  }
} finally {
  // Cleanup: delete everything this run created, children before parents.
  // Restore owner control first, because one test ACL locks the owner out of memory/food/.
  await req('owner', `${root}.acl`, { method: 'PUT', headers: { 'content-type': 'text/turtle' }, body: acl([]) });
  let left = 0;
  for (const url of [...created].reverse()) {
    if (url.endsWith('/')) await req('owner', `${url}.acl`, { method: 'DELETE' });
    const d = await req('owner', url, { method: 'DELETE' });
    if (!d.ok && d.status !== 404) left += 1;
  }
  console.log(`\ncleanup: ${created.length - left} of ${created.length} resources deleted, spike root now ${await status('owner', root)}`);
}

console.log(`\n${results.filter(Boolean).length} of ${results.length} checks give the same result as the local server`);
process.exit(results.every(Boolean) ? 0 : 1);
