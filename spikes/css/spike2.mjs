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

import { createHash } from 'node:crypto';
const out = [];
const log = (...a) => console.log(...a);
for (const n of ['owner', 'reader', 'member']) H[n] = await login(n);
const root = `${BASE}/owner/spike2-${RUN}/`;
await mkdir('owner', root);
await put('owner', `${root}.acl`, 'text/turtle', `${aclPrefix}${ownerAuth}`);
const three = async (url) => `reader ${await status('reader', url)}, member ${await status('member', url)}, anonymous ${await status(null, url)}`;
const readAcl = (who, extra = '') => `${aclPrefix}${ownerAuth}
<#readers> a acl:Authorization ; ${who} ;
  acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read .${extra}`;

log('## L1 Lukas: group document owner only + acl:agentGroup');
await mkdir('owner', `${root}groups/`);
await put('owner', `${root}groups/family.ttl`, 'text/turtle',
  `@prefix vcard: <http://www.w3.org/2006/vcard/ns#> .\n<#g> a vcard:Group ; vcard:hasMember <${webId('reader')}> .`);
await mkdir('owner', `${root}health/`);
await put('owner', `${root}health/.acl`, 'text/turtle', readAcl(`acl:agentGroup <${root}groups/family.ttl#g>`));
log(`topic container: ${await three(`${root}health/`)} (reader is the group member)`);

log('\n## L2 Lukas: grant directory per reader, address from the WebID');
const hash = (w) => createHash('sha256').update(w).digest('hex');
await mkdir('owner', `${root}grants/`);
const gd = `${root}grants/${hash(webId('reader'))}.ttl`;
await put('owner', gd, 'text/turtle', `@prefix kp: <https://knowledge-pods.example/vocab#> .\n<> kp:grantedContainer <${root}health/> .`);
await put('owner', `${gd}.acl`, 'text/turtle', `${aclPrefix}
<#o> a acl:Authorization ; acl:agent <${webId('owner')}> ; acl:accessTo <./${gd.split('/').pop()}> ; acl:mode acl:Read, acl:Write, acl:Control .
<#r> a acl:Authorization ; acl:agent <${webId('reader')}> ; acl:accessTo <./${gd.split('/').pop()}> ; acl:mode acl:Read .`);
log(`existing directory of reader: ${await three(gd)}`);
const none = `${root}grants/${hash(webId('member'))}.ttl`;
log(`directory that does not exist (member's): ${await three(none)}`);
log(`grants/ container listing: ${await three(`${root}grants/`)}`);

log('\n## A fallback: owner tool expands the group into acl:agent lines');
await mkdir('owner', `${root}food/`);
await put('owner', `${root}food/.acl`, 'text/turtle', readAcl(`acl:agent <${webId('reader')}>, <${webId('member')}>`));
log(`both listed: ${await three(`${root}food/`)}`);
await put('owner', `${root}food/.acl`, 'text/turtle', readAcl(`acl:agent <${webId('member')}>`));
log(`reader removed from the ACL: ${await three(`${root}food/`)}`);

log('\n## B public group document under an unguessable name');
const secret = `${root}groups/${randomUUID()}.ttl`;
await put('owner', secret, 'text/turtle',
  `@prefix vcard: <http://www.w3.org/2006/vcard/ns#> .\n<#g> a vcard:Group ; vcard:hasMember <${webId('reader')}> .`);
await put('owner', `${secret}.acl`, 'text/turtle', `${aclPrefix}
<#o> a acl:Authorization ; acl:agent <${webId('owner')}> ; acl:accessTo <./${secret.split('/').pop()}> ; acl:mode acl:Read, acl:Write, acl:Control .
<#p> a acl:Authorization ; acl:agentClass foaf:Agent ; acl:accessTo <./${secret.split('/').pop()}> ; acl:mode acl:Read .`);
await mkdir('owner', `${root}proj/`);
await put('owner', `${root}proj/.acl`, 'text/turtle', readAcl(`acl:agentGroup <${secret}#g>`));
log(`topic container: ${await three(`${root}proj/`)}`);
log(`groups/ listing (would reveal the name): ${await three(`${root}groups/`)}`);
log(`group document if the URL is known: ${await three(secret)}`);
const hdr = await req('reader', `${root}proj/`, { headers: { accept: 'text/turtle' } });
log(`does the server tell the reader the group URL? headers mention it: ${[...hdr.headers].some(([, v]) => v.includes('groups/'))}, body mentions it: ${(await hdr.text()).includes('groups/')}`);
