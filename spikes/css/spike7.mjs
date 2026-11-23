// Spike 7 (#70, ADR-0008, specification 1.3): can an agent's WebID document live inside the
// person's own Pod, at /agents/<name>, and sign in with client credentials of its own?
// Also: is a WebID without solid:oidcIssuer refused, does the agent get no acl:Control,
// and does deleting client credentials end access at once?
//
// Run: start a CSS 7.3.0 in memory on port 3200
//        npx community-solid-server -p 3200 -b http://localhost:3200/
//      then: node spike7.mjs
// The account, its email and password are made up per run; nothing is kept.
import { randomUUID } from 'node:crypto';

const BASE = 'http://localhost:3200';
const RUN = Date.now().toString(36);
const POD = `person-${RUN}`;
const personWebId = `${BASE}/${POD}/profile/card#me`;
const APP = `${BASE}/${POD}/knowledge-pods/`; // ADR-0035
const agentDoc = (name) => `${APP}agents/${name}`;

let ok = 0, all = 0;
const check = (label, got, want) => {
  all++; const pass = Array.isArray(want) ? want.includes(got) : got === want;
  if (pass) ok++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${label}: ${got}${pass ? '' : ` (expected ${want})`}`);
};

// Account API of CSS 7: create an account with a password and a Pod.
const json = (r) => r.json();
const idx0 = await json(await fetch(`${BASE}/.account/`));
const { authorization } = await json(await fetch(idx0.controls.account.create, { method: 'POST' }));
const acct = { authorization: `CSS-Account-Token ${authorization}` };
const acctJson = { ...acct, 'content-type': 'application/json' };
const idx = await json(await fetch(`${BASE}/.account/`, { headers: acct }));
const c = idx.controls;
await fetch(c.password.create, { method: 'POST', headers: acctJson,
  body: JSON.stringify({ email: `spike7-${RUN}@example.org`, password: randomUUID() }) });
check('create Pod', (await fetch(c.account.pod, { method: 'POST', headers: acctJson,
  body: JSON.stringify({ name: POD }) })).status, 200);

const credentials = async (webId) => {
  const r = await fetch(c.account.clientCredentials, { method: 'POST', headers: acctJson,
    body: JSON.stringify({ name: `spike7-${randomUUID()}`, webId }) });
  return { status: r.status, body: await r.json() };
};
const token = async ({ id, secret }) => {
  const basic = Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`).toString('base64');
  const t = await json(await fetch(`${BASE}/.oidc/token`, { method: 'POST',
    headers: { authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials&scope=webid' }));
  if (t.expires_in && !token.logged) { console.log(`info access token lifetime: ${t.expires_in} s`); token.logged = true; }
  return t.access_token ? { authorization: `${t.token_type} ${t.access_token}`, raw: t.access_token } : null;
};
const webIdClaim = (raw) => JSON.parse(Buffer.from(raw.split('.')[1], 'base64url').toString()).webid;
const put = (h, url, type, body) =>
  fetch(url, { method: 'PUT', headers: { ...h, 'content-type': type }, body });

// The person signs in with client credentials for their own WebID (ADR-0031).
const personCc = await credentials(personWebId);
const person = await token(personCc.body);
check('person signs in', webIdClaim(person.raw), personWebId);

// The app folder (ADR-0035): owner only, inherited by everything without an ACL of its own.
const ttl = 'text/turtle';
check('create app folder', (await put(person, APP, ttl, '')).status, [201, 205]);
check('ACL of app folder: owner only', (await put(person, `${APP}.acl`, ttl, `
@prefix acl: <http://www.w3.org/ns/auth/acl#> .
<#owner> a acl:Authorization ; acl:agent <${personWebId}> ; acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read, acl:Write, acl:Control .`)).status, [201, 205]);

// The owner writes agents/ readable by everyone (the Solid server must read a WebID document).
check('create /agents/', (await put(person, `${APP}agents/`, ttl, '')).status, [201, 205]);
// Public read for the documents (acl:default) but not for the container itself (no acl:accessTo),
// so that nobody can list the role agents (ADR-0007; review of PR #82).
check('ACL of /agents/: owner full, public read of documents only', (await put(person, `${APP}agents/.acl`, ttl, `
@prefix acl: <http://www.w3.org/ns/auth/acl#> .
@prefix foaf: <http://xmlns.com/foaf/0.1/> .
<#owner> a acl:Authorization ; acl:agent <${personWebId}> ; acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read, acl:Write, acl:Control .
<#public> a acl:Authorization ; acl:agentClass foaf:Agent ; acl:default <./> ;
  acl:mode acl:Read .`)).status, [201, 205]);

const agentTtl = (webId, withIssuer) => `
@prefix prov: <http://www.w3.org/ns/prov#> .
@prefix solid: <http://www.w3.org/ns/solid/terms#> .
<${webId}> a prov:SoftwareAgent ;
  prov:actedOnBehalfOf <${personWebId}> ${withIssuer ? `;\n  solid:oidcIssuer <${BASE}/>` : ''} .`;

// Default agent and one role agent with a random name.
const defaultId = `${agentDoc('default')}#id`;
const roleId = `${agentDoc(randomUUID())}#id`;
const noIssuerId = `${agentDoc(randomUUID())}#id`;
for (const [id, issuer] of [[defaultId, true], [roleId, true], [noIssuerId, false]]) {
  await put(person, id.split('#')[0], ttl, agentTtl(id, issuer));
}
check('agent document readable without sign-in', (await fetch(defaultId.split('#')[0])).status, 200);
check('role agent document readable without sign-in', (await fetch(roleId.split('#')[0])).status, 200);
check('agents/ cannot be listed without sign-in', (await fetch(`${APP}agents/`)).status, 401);
check('the owner lists agents/', (await fetch(`${APP}agents/`, { headers: person })).status, 200);

// Link the agent WebIDs to the account, then create client credentials for them.
// CSS asks for an ownership proof: a registration token as a triple in the WebID document.
// The owner tool can do this itself: try, write the token, try again, remove the token.
const tryLink = (webId) =>
  fetch(c.account.webId, { method: 'POST', headers: acctJson, body: JSON.stringify({ webId }) });
const link = async (webId, withIssuer) => {
  const first = await tryLink(webId);
  if (first.ok) return { status: first.status, proof: false };
  const msg = (await first.json()).message || '';
  const tok = msg.match(/oidcIssuerRegistrationToken> "([^"]+)"/)?.[1];
  if (!tok) return { status: first.status, proof: false, msg };
  const doc = webId.split('#')[0];
  const withToken = agentTtl(webId, withIssuer).replace(/ \.\s*$/,
    ` ;\n  <http://www.w3.org/ns/solid/terms#oidcIssuerRegistrationToken> "${tok}" .`);
  await put(person, doc, ttl, withToken);
  const second = await tryLink(webId);
  await put(person, doc, ttl, agentTtl(webId, withIssuer)); // token removed again
  if (!second.ok) return { status: second.status, proof: true, msg: (await second.text()).slice(0, 200) };
  return { status: second.status, proof: true };
};
const l1 = await link(defaultId, true);
check('link default agent WebID (with registration token)', l1.status, 200);
console.log(`info ownership proof needed: ${l1.proof}`);
check('link role agent WebID (with registration token)', (await link(roleId, true)).status, 200);
const l3 = await link(noIssuerId, false);
console.log(`info link without solid:oidcIssuer: ${l3.status} ${l3.msg || ''}`);

const defaultCc = await credentials(defaultId);
check('client credentials for default agent', defaultCc.status, 200);
const roleCc = await credentials(roleId);
check('client credentials for role agent', roleCc.status, 200);
const noIssuerCc = await credentials(noIssuerId);
console.log(`info client credentials for WebID without solid:oidcIssuer: ${noIssuerCc.status}`);
if (noIssuerCc.status === 200) {
  const t = await token(noIssuerCc.body);
  console.log(`info it signs in: ${Boolean(t)}`);
  // 403 = token accepted, WebID simply not in the ACL; 401 = token refused.
  const s = t ? (await fetch(`${APP}memory/`, { headers: t })).status : 'none';
  console.log(`info its token on a resource it has no grant for: ${s}`);
}

const agent = await token(defaultCc.body);
check('default agent signs in as its own WebID', agent && webIdClaim(agent.raw), defaultId);
const role = await token(roleCc.body);
check('role agent signs in as its own WebID', role && webIdClaim(role.raw), roleId);

// Rights in /memory/ as in ADR-0005: agents Read and Write, no Control.
await put(person, `${APP}memory/`, ttl, '');
await put(person, `${APP}memory/.acl`, ttl, `
@prefix acl: <http://www.w3.org/ns/auth/acl#> .
<#owner> a acl:Authorization ; acl:agent <${personWebId}> ; acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read, acl:Write, acl:Control .
<#agents> a acl:Authorization ; acl:agent <${defaultId}>, <${roleId}> ; acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read, acl:Write .`);
const item = `${APP}memory/${randomUUID()}.jsonld`;
check('agent writes an item', (await put(agent, item, 'application/ld+json', '{"content":"x"}')).status, 201);
check('agent reads the item', (await fetch(item, { headers: agent })).status, 200);
check('agent cannot read the ACL', (await fetch(`${APP}memory/.acl`, { headers: agent })).status, 403);
check('agent cannot write the ACL', (await put(agent, `${APP}memory/.acl`, ttl, '')).status, 403);
check('unsigned request refused', (await fetch(item)).status, 401);

// Deleting client credentials: new sign-in refused; what about a token already issued?
check('delete role agent credentials', (await fetch(roleCc.body.resource, { method: 'DELETE', headers: acct })).status, 200);
check('new sign-in of deleted credentials refused', await token(roleCc.body), null);
const after = (await fetch(item, { headers: role })).status;
console.log(`info token issued before deletion still reads: ${after} (200 = valid until it expires)`);

// Clean up what can be removed; the in-memory server forgets the rest on stop.
await fetch(item, { method: 'DELETE', headers: person });
console.log(`${ok} of ${all} checks`);
process.exit(ok === all ? 0 : 1);
