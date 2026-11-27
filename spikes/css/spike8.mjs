// Spike 8 (#70, specification 1.3): the registration token of CSS is stored per WebID, not
// per account. Can a second account link an agent WebID of the first while the token is in
// the agent document, and then sign in as that agent? And does the token step happen at all
// when the account created the Pod (file-based config, as in `npm run solid`)?
//
// Run: npx community-solid-server -p 3200 -b http://localhost:3200/ [-c @css:config/file.json -f <dir>]
//      node spike8.mjs
//      node spike8.mjs hosted [file]
//                               hosted CSS: whether linking an agent WebID in the owner's own
//                               Pod needs a token; needs "accounts.owner" (email, password) in
//                               hosted.json. With "accounts.reader" as well: whether a second
//                               account is refused that WebID, linked or not, a WebID in the
//                               owner's Pod without a document, and client credentials for it.
//                               Removes links, credentials and the document again. [file] is
//                               another config than hosted.json, for a dry run on a local server.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

if (process.argv[2] === 'hosted') {
  const cfg = JSON.parse(readFileSync(process.argv[3] || new URL('./hosted.json', import.meta.url), 'utf8'));
  const B = cfg.base.replace(/\/$/, '');
  const acc = cfg.accounts?.owner;
  if (!acc?.email || !acc?.password) throw new Error('hosted.json needs accounts.owner.email and .password');
  const jj = (r) => r.json();
  const signIn = async ({ email, password }) => {
    const i0 = await jj(await fetch(`${B}/.account/`));
    const login = await jj(await fetch(i0.controls.password.login, { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) }));
    if (!login.authorization) throw new Error('account login failed');
    const h = { authorization: `CSS-Account-Token ${login.authorization}` };
    return { h, c: (await jj(await fetch(`${B}/.account/`, { headers: h }))).controls };
  };
  const { h: tokenH, c } = await signIn(acc);
  const pods = Object.keys((await jj(await fetch(c.account.pod, { headers: tokenH }))).pods || {});
  console.log(`info pods of the owner account: ${pods.length}`);
  const pod = pods.find((p) => p.replace(/\/$/, '').endsWith('/owner')) || pods[0];
  const person = `${pod}profile/card#me`;
  // Sign in as the person with the client credentials of hosted.json (test account "owner").
  const { id, secret } = cfg.tokens.owner;
  const basic = Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`).toString('base64');
  const t = await jj(await fetch(`${B}/.oidc/token`, { method: 'POST',
    headers: { authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials&scope=webid' }));
  const me = { authorization: `${t.token_type} ${t.access_token}` };
  // A second account (test account "reader") must not get the owner's agent WebID. It signs in
  // before anything is created, so that a failed login leaves nothing on the server.
  const second = cfg.accounts?.reader?.email ? await signIn(cfg.accounts.reader) : null;
  const dir = `${pod}spike8-${Date.now().toString(36)}/`;
  const docUrl = `${dir}agent`;
  const agentId = `${docUrl}#id`;
  const put = (url, body) => fetch(url, { method: 'PUT', headers: { ...me, 'content-type': 'text/turtle' }, body });
  const linkAs = (a, webId) => fetch(a.c.account.webId, { method: 'POST',
    headers: { ...a.h, 'content-type': 'application/json' }, body: JSON.stringify({ webId }) });
  let ok = 0, all = 0;
  const check = (label, got, want) => {
    all++; if (got === want) ok++;
    console.log(`${got === want ? 'ok  ' : 'FAIL'} ${label}: ${got}${got === want ? '' : ` (expected ${want})`}`);
  };
  const tryAsSecond = async (label, webId) => {
    const l = await linkAs(second, webId);
    const lb = await l.json().catch(() => ({}));
    let cr = {};
    try {
      check(`second account cannot link ${label}`, l.ok, false);
      console.log(`info   answer: ${l.status}${l.ok ? '' : /oidcIssuerRegistrationToken/.test(lb.message || '') ? ' (asks for a token)' : ` ${lb.message || ''}`}`);
      cr = await fetch(second.c.account.clientCredentials, { method: 'POST',
        headers: { ...second.h, 'content-type': 'application/json' }, body: JSON.stringify({ name: `spike8-${Date.now()}`, webId }) })
        .then((x) => x.json()).catch(() => ({}));
      let signedIn = false;
      if (cr.id && cr.secret) {
        const b = Buffer.from(`${encodeURIComponent(cr.id)}:${encodeURIComponent(cr.secret)}`).toString('base64');
        const tk = await fetch(`${B}/.oidc/token`, { method: 'POST',
          headers: { authorization: `Basic ${b}`, 'content-type': 'application/x-www-form-urlencoded' },
          body: 'grant_type=client_credentials&scope=webid' }).then((x) => x.json()).catch(() => ({}));
        signedIn = Boolean(tk.access_token);
      }
      check(`second account gets no token for ${label}`, signedIn, false);
    } finally {
      // Leave nothing behind, also when the server allowed it or a step failed.
      if (cr.resource) console.log(`info   delete its credentials: ${(await fetch(cr.resource, { method: 'DELETE', headers: second.h })).status}`);
      if (l.ok && lb.resource) console.log(`info   unlink from the second account: ${(await fetch(lb.resource, { method: 'DELETE', headers: second.h })).status}`);
    }
  };
  let ownerLink = null;
  try {
    console.log(`info create folder: ${(await put(dir, '')).status}`);
    console.log(`info write agent document: ${(await put(docUrl, `<${agentId}> a <http://www.w3.org/ns/prov#SoftwareAgent> ;
  <http://www.w3.org/ns/prov#actedOnBehalfOf> <${person}> ;
  <http://www.w3.org/ns/solid/terms#oidcIssuer> <${B}/> .`)).status}`);
    // As in the app folder (specification 1.3): the agent document is public to read, so the
    // server can fetch it when another account asks for the WebID.
    console.log(`info make the folder public to read: ${(await put(`${dir}.acl`, `@prefix acl: <http://www.w3.org/ns/auth/acl#> . @prefix foaf: <http://xmlns.com/foaf/0.1/> .
<#o> a acl:Authorization ; acl:agent <${person}> ; acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read, acl:Write, acl:Control .
<#p> a acl:Authorization ; acl:agentClass foaf:Agent ; acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read .`)).status}`);
    console.log(`info agent document without sign-in: ${(await fetch(docUrl)).status}`);
    if (second) {
      await tryAsSecond('the agent WebID, not linked yet', agentId);
      await tryAsSecond('a WebID in the owner\'s Pod without a document', `${dir}missing#id`);
    } else console.log('info no accounts.reader in the config: second account not tested');
    const r = await linkAs({ h: tokenH, c }, agentId);
    const body = await r.json().catch(() => ({}));
    if (r.ok) ownerLink = body.resource || null;
    const needsToken = !r.ok && /oidcIssuerRegistrationToken/.test(body.message || '');
    console.log(`RESULT link agent WebID in own Pod: ${r.status} ${r.ok ? '(no token needed)' : needsToken ? '(token needed)' : body.message}`);
    if (second) {
      // The third check needs the owner's link; without it, it fails instead of being left out.
      if (r.ok) await tryAsSecond('the agent WebID, linked to the owner', agentId);
      else check('the owner links the agent WebID, so the third check can run', r.ok, true);
      console.log(`${ok} of ${all} checks`);
    }
  } finally {
    // Removed whatever step failed: the owner's link, the document, the folder with its ACL.
    if (ownerLink) console.log(`info unlink again: ${(await fetch(ownerLink, { method: 'DELETE', headers: tokenH })).status}`);
    console.log(`info delete document: ${(await fetch(docUrl, { method: 'DELETE', headers: me })).status}`);
    console.log(`info delete folder: ${(await fetch(dir, { method: 'DELETE', headers: me })).status}`);
  }
  process.exit(ok === all ? 0 : 1);
}

const BASE = 'http://localhost:3200';
const RUN = Date.now().toString(36);
const j = (r) => r.json();
let ok = 0, all = 0;
const check = (label, got, want) => {
  all++; if (got === want) ok++;
  console.log(`${got === want ? 'ok  ' : 'FAIL'} ${label}: ${got}${got === want ? '' : ` (expected ${want})`}`);
};

async function account(pod) {
  const i0 = await j(await fetch(`${BASE}/.account/`));
  const { authorization } = await j(await fetch(i0.controls.account.create, { method: 'POST' }));
  const h = { authorization: `CSS-Account-Token ${authorization}` };
  const hj = { ...h, 'content-type': 'application/json' };
  const c = (await j(await fetch(`${BASE}/.account/`, { headers: h }))).controls;
  await fetch(c.password.create, { method: 'POST', headers: hj,
    body: JSON.stringify({ email: `${pod}@example.org`, password: randomUUID() }) });
  if (pod) await fetch(c.account.pod, { method: 'POST', headers: hj, body: JSON.stringify({ name: pod }) });
  return { c, hj };
}
const link = (a, webId) =>
  fetch(a.c.account.webId, { method: 'POST', headers: a.hj, body: JSON.stringify({ webId }) });
const cc = async (a, webId) => j(await fetch(a.c.account.clientCredentials, { method: 'POST', headers: a.hj,
  body: JSON.stringify({ name: randomUUID(), webId }) }));
async function token({ id, secret }) {
  const basic = Buffer.from(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`).toString('base64');
  const t = await j(await fetch(`${BASE}/.oidc/token`, { method: 'POST',
    headers: { authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials&scope=webid' }));
  return t.access_token ? { authorization: `${t.token_type} ${t.access_token}` } : null;
}

const POD = `victim-${RUN}`;
const person = `${BASE}/${POD}/profile/card#me`;
const agentId = `${BASE}/${POD}/agents/default#id`;
const victim = await account(POD);
const attacker = await account(`attacker-${RUN}`);
const me = await token(await cc(victim, person));
const put = (url, body) => fetch(url, { method: 'PUT', headers: { ...me, 'content-type': 'text/turtle' }, body });
await put(`${BASE}/${POD}/agents/`, '');
await put(`${BASE}/${POD}/agents/.acl`, `@prefix acl: <http://www.w3.org/ns/auth/acl#> . @prefix foaf: <http://xmlns.com/foaf/0.1/> .
<#o> a acl:Authorization ; acl:agent <${person}> ; acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read, acl:Write, acl:Control .
<#p> a acl:Authorization ; acl:agentClass foaf:Agent ; acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read .`);
const doc = (extra = '') => `<${agentId}> a <http://www.w3.org/ns/prov#SoftwareAgent> ;
  <http://www.w3.org/ns/prov#actedOnBehalfOf> <${person}> ;
  <http://www.w3.org/ns/solid/terms#oidcIssuer> <${BASE}/> ${extra}.`;
await put(agentId.split('#')[0], doc());
await put(`${BASE}/${POD}/memory/`, '');
await put(`${BASE}/${POD}/memory/.acl`, `@prefix acl: <http://www.w3.org/ns/auth/acl#> .
<#o> a acl:Authorization ; acl:agent <${person}> ; acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read, acl:Write, acl:Control .
<#a> a acl:Authorization ; acl:agent <${agentId}> ; acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read, acl:Write .`);

// (a) Does the owner's own account need the token at all?
const first = await link(victim, agentId);
const msg = first.ok ? '' : (await j(first)).message;
console.log(`info owner account, first link: ${first.status}${first.ok ? ' (no proof needed)' : ''}`);
const tok = msg.match(/oidcIssuerRegistrationToken> "([^"]+)"/)?.[1];

if (first.ok) {
  // pod.json: the owner's account linked without a token. Another account must not.
  const other = await link(attacker, agentId);
  const otherMsg = other.ok ? '' : ((await j(other)).message || '');
  check('other account cannot link the agent WebID', other.ok, false);
  check('other account is asked for a token it cannot place', /oidcIssuerRegistrationToken/.test(otherMsg), true);
  const t = await token(await cc(attacker, agentId));
  check('other account gets no token for the agent WebID', t, null);
}

if (tok) {
  // (b) The attacker asks for the same WebID: same token?
  const aMsg = (await j(await link(attacker, agentId))).message || '';
  check('attacker is told the same token', aMsg.includes(tok), true);
  // The owner writes the token; the attacker links first.
  await put(agentId.split('#')[0], doc(`; <http://www.w3.org/ns/solid/terms#oidcIssuerRegistrationToken> "${tok}" `));
  const stolen = await link(attacker, agentId);
  console.log(`info attacker links while the token is in the document: ${stolen.status}`);
  const owner = await link(victim, agentId);
  console.log(`info owner links afterwards: ${owner.status}`);
  await put(agentId.split('#')[0], doc());
  if (stolen.ok) {
    const t = await token(await cc(attacker, agentId));
    const r = t ? await fetch(`${BASE}/${POD}/memory/x.txt`, { method: 'PUT', headers: { ...t, 'content-type': 'text/plain' }, body: 'x' }) : null;
    console.log(`info attacker writes into the victim's /memory/ as the agent: ${r ? r.status : 'no token'}`);
  }
}
console.log(`${ok} of ${all} checks`);
