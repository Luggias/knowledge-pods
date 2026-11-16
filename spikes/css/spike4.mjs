// Spike 4 (issue #40): do agents have to run on a server, or is "local" enough?
// Tests the inbox of ADR-0018 on CSS: a sender leaves a message while no process of the
// receiver runs; the receiver's contact agent finds it later. Also checks that the contact
// agent is an identity of its own with fewer rights than a memory agent.
//
// Run: node spike4.mjs          local CSS on port 3000, full set of checks
//      node spike4.mjs hosted   hosted CSS (hosted.json), inbox checks only
// Everything created below the spike root is deleted again at the end.
import { readFileSync } from 'node:fs';

const HOSTED = process.argv[2] === 'hosted';
const cfg = HOSTED ? JSON.parse(readFileSync(new URL('./hosted.json', import.meta.url))) : null;
const seed = HOSTED ? null : JSON.parse(readFileSync(new URL('./seed.json', import.meta.url)));
const BASE = HOSTED ? cfg.base : 'http://localhost:3000';
const RUN = Date.now().toString(36);
const webId = (n) => `${BASE}/${n}/profile/card#me`;
const ms = (t) => Math.round(performance.now() - t);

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

// Local only: sign in to the account (what the owner tool does), make sure the agent's Pod
// (and with it its WebID) exists, and create client credentials for that WebID.
async function localCredentials(account, pod) {
  const acc = seed.find((a) => a.pods[0].name === account);
  const idx = await (await fetch(`${BASE}/.account/`)).json();
  const { authorization } = await (await fetch(idx.controls.password.login, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: acc.email, password: acc.password }),
  })).json();
  const token = { authorization: `CSS-Account-Token ${authorization}` };
  const auth = { ...token, 'content-type': 'application/json' };
  const idx2 = await (await fetch(`${BASE}/.account/`, { headers: token })).json();
  if (pod !== account) {
    await fetch(idx2.controls.account.pod, { method: 'POST', headers: auth, body: JSON.stringify({ name: pod }) });
  }
  const cc = await (await fetch(idx2.controls.account.clientCredentials, {
    method: 'POST', headers: auth, body: JSON.stringify({ name: `spike4-${RUN}`, webId: webId(pod) }),
  })).json();
  if (!cc.id) throw new Error(`no client credentials for ${pod}: ${JSON.stringify(cc)}`);
  return cc;
}

// Who plays which part. Locally the contact agents are identities of their own
// (a second WebID in the same account). On the hosted server only the three test
// WebIDs exist, so the person's WebID stands in for their contact agent.
const NAMES = HOSTED
  ? { owner: 'owner', sender: 'reader', other: 'member' }
  : { owner: 'owner', ownerContact: 'owner-contact', sender: 'reader-contact', other: 'member' };
const ACCOUNT = { owner: 'owner', ownerContact: 'owner', sender: 'reader', other: 'member' };
const creds = {};
for (const [part, name] of Object.entries(NAMES)) {
  creds[part] = HOSTED ? cfg.tokens[name] : await localCredentials(ACCOUNT[part], name);
}
const H = {};
const signIn = async (part) => { H[part] = await tokenFor(creds[part].id, creds[part].secret); };
const signOut = (part) => { delete H[part]; };

const created = [];
const req = (part, url, opt = {}) =>
  fetch(url, { ...opt, headers: { ...(part ? H[part] : {}), ...(opt.headers || {}) } });
const put = async (part, url, type, body) => {
  const r = await req(part, url, { method: 'PUT', headers: { 'content-type': type }, body });
  if (part === 'owner' && r.ok && !url.endsWith('.acl')) created.push(url);
  return r;
};
const mkdir = (url) => put('owner', url, 'text/turtle', '');
const get = async (part, url) => (await req(part, url, { headers: { accept: 'text/turtle' } })).status;
const post = (part, url, slug, body) => req(part, url, {
  method: 'POST', headers: { 'content-type': 'application/ld+json', slug }, body,
});

const results = [];
function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}: got ${JSON.stringify(got)}${ok ? '' : `, expected ${JSON.stringify(want)}`}`);
}
const note = (label, value) => console.log(`NOTE  ${label}: ${JSON.stringify(value)}`);

// An ACL as the owner tool would write it. rules: [{ who: [parts], modes: [..], inherit: bool }]
const acl = (rules) => `@prefix acl: <http://www.w3.org/ns/auth/acl#> .
<#owner> a acl:Authorization ;
  acl:agent <${webId(NAMES.owner)}> ;
  acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read, acl:Write, acl:Control .
${rules.filter((r) => r.who.every((p) => NAMES[p])).map((r, i) => `<#r${i}> a acl:Authorization ;
  acl:agent ${r.who.map((p) => `<${webId(NAMES[p])}>`).join(', ')} ;
  acl:accessTo <./> ;${r.inherit ? ' acl:default <./> ;' : ''}
  acl:mode ${r.modes.map((m) => `acl:${m}`).join(', ')} .`).join('\n')}`;
const message = (id, text) => JSON.stringify({
  '@context': { '@vocab': 'https://knowledge-pods.example/vocab#' },
  '@type': 'RoleRequest', identifier: id, proposedRole: 'health', purpose: text,
});

const root = `${BASE}/${NAMES.owner}/spike4-${RUN}/`;
const inbox = `${root}inbox/`;
const fromSender = `${inbox}${NAMES.sender}/`;
const fromOther = `${inbox}${NAMES.other}/`;
const loose = `${root}inbox-inheriting/`;
const memory = `${root}memory/`;
const item = `${memory}health/item-1`;
const privacy = `${root}privacy.md`;
const proposals = `${root}proposals/`;
const outbox = `${root}outbox/`;
let exit = 1;

await signIn('owner');
try {
  // ---------------------------------------------------------------------------------------
  console.log(`\n1. Setup by the owner tool (signed in as the owner), run ${RUN} on ${BASE}`);
  for (const c of [root, inbox, fromSender, fromOther, loose, memory, `${memory}health/`, proposals, outbox]) await mkdir(c);
  await put('owner', `${root}.acl`, 'text/turtle', acl([]));
  await put('owner', `${inbox}.acl`, 'text/turtle', acl([{ who: ['ownerContact'], modes: ['Read'], inherit: true }]));
  // Sender: Append on the container itself only (no acl:default), so nothing below it is theirs.
  await put('owner', `${fromSender}.acl`, 'text/turtle', acl([
    { who: ['ownerContact'], modes: ['Read'], inherit: true }, { who: ['sender'], modes: ['Append'], inherit: false }]));
  await put('owner', `${fromOther}.acl`, 'text/turtle', acl([
    { who: ['ownerContact'], modes: ['Read'], inherit: true }, { who: ['other'], modes: ['Append'], inherit: false }]));
  // Comparison: the same with acl:default, to see what a sender could do to messages that lie there.
  await put('owner', `${loose}.acl`, 'text/turtle', acl([{ who: ['sender'], modes: ['Append'], inherit: true }]));
  await put('owner', `${memory}.acl`, 'text/turtle', acl([]));
  await put('owner', `${proposals}.acl`, 'text/turtle', acl([{ who: ['ownerContact'], modes: ['Append'], inherit: false }]));
  await put('owner', `${outbox}.acl`, 'text/turtle', acl([{ who: ['ownerContact'], modes: ['Read'], inherit: true }]));
  await put('owner', item, 'application/ld+json', message('item', 'a memory item, not a message'));
  await put('owner', privacy, 'text/markdown', '# privacy\nfamily may read health\n');
  if (NAMES.ownerContact) {
    await put('owner', `${privacy}.acl`, 'text/turtle', `@prefix acl: <http://www.w3.org/ns/auth/acl#> .
<#owner> a acl:Authorization ; acl:agent <${webId(NAMES.owner)}> ; acl:accessTo <${privacy}> ; acl:mode acl:Read, acl:Write, acl:Control .
<#contact> a acl:Authorization ; acl:agent <${webId(NAMES.ownerContact)}> ; acl:accessTo <${privacy}> ; acl:mode acl:Read .`);
  }
  await put('owner', `${outbox}answer-1`, 'application/ld+json', message('answer-1', 'confirmed by the owner'));
  await put('owner', `${loose}old-message`, 'application/ld+json', message('old', 'lies in the inbox already'));
  check('owner tool created containers, ACLs and files', await get('owner', fromSender), 200);

  // ---------------------------------------------------------------------------------------
  console.log('\n2. Delivery while the receiver is offline (no receiver process, no receiver token in use)');
  signOut('owner');
  await signIn('sender');
  await signIn('other');
  const t1 = performance.now();
  const sent = await post('sender', fromSender, 'request-1', message('request-1', 'share health topic'));
  note('time to deliver one message (ms)', ms(t1));
  const msgUrl = sent.headers.get('location');
  check('sender appends a message to its own container', sent.status, 201);
  check('sender cannot list its container', await get('sender', fromSender), 403);
  check('sender cannot read the message it left', await get('sender', msgUrl), 403);
  check('sender cannot overwrite the message',
    (await req('sender', msgUrl, { method: 'PUT', headers: { 'content-type': 'application/ld+json' }, body: message('x', 'changed') })).status, 403);
  const patch = '@prefix solid: <http://www.w3.org/ns/solid/terms#>. _:p a solid:InsertDeletePatch; solid:inserts { <#x> <https://knowledge-pods.example/vocab#purpose> "added later" . }.';
  check('sender cannot add to the message afterwards',
    (await req('sender', msgUrl, { method: 'PATCH', headers: { 'content-type': 'text/n3' }, body: patch })).status, 403);
  check('sender cannot delete the message', (await req('sender', msgUrl, { method: 'DELETE' })).status, 403);
  check('sender cannot write into another contact\'s container',
    (await post('sender', fromOther, 'fake', message('fake', 'in the name of someone else'))).status, 403);
  check('another contact cannot write into the sender\'s container',
    (await post('other', fromSender, 'fake', message('fake', 'in the name of the sender'))).status, 403);
  check('without sign-in nothing can be left',
    (await post(null, fromSender, 'anon', message('anon', 'anonymous'))).status, 401);
  check('sender reads no memory and no privacy.md', [await get('sender', item), await get('sender', privacy)], [403, 403]);
  note('what a contact sees for a container that is not theirs: existing / missing',
    [await get('sender', fromOther), await get('sender', `${inbox}nobody/`)]);
  note('with acl:default on Append: sender adds to a message that lies there (PATCH status)',
    (await req('sender', `${loose}old-message`, { method: 'PATCH', headers: { 'content-type': 'text/n3' }, body: patch })).status);
  signOut('sender');
  signOut('other');

  // ---------------------------------------------------------------------------------------
  const reader = NAMES.ownerContact ? 'ownerContact' : 'owner';
  console.log(`\n3. Later: the receiver's machine starts, ${NAMES.ownerContact ? 'the contact agent' : 'the owner (stands in for the contact agent)'} signs in`);
  const t2 = performance.now();
  await signIn(reader);
  note('time to sign in with client credentials (ms)', ms(t2));
  const t3 = performance.now();
  const listing = await (await req(reader, fromSender, { headers: { accept: 'text/turtle' } })).text();
  const got = await req(reader, msgUrl, { headers: { accept: 'application/ld+json' } });
  const body = await got.text();
  note('time to check the inbox and fetch the message (ms)', ms(t3));
  check('the message is still there and listed', listing.includes(msgUrl.split('/').pop()), true);
  check('the message is readable and unchanged', [got.status, body.includes('share health topic'), body.includes('added later')], [200, true, false]);

  if (NAMES.ownerContact) {
    console.log('\n4. Rights of the contact agent in the owner\'s own Pod (ADR-0018)');
    check('contact agent reads privacy.md', await get('ownerContact', privacy), 200);
    check('contact agent reads no memory (container, item)', [await get('ownerContact', memory), await get('ownerContact', item)], [403, 403]);
    check('contact agent cannot delete or change an incoming message', [
      (await req('ownerContact', msgUrl, { method: 'DELETE' })).status,
      (await req('ownerContact', msgUrl, { method: 'PUT', headers: { 'content-type': 'application/ld+json' }, body: message('x', 'changed') })).status], [403, 403]);
    const prop = await post('ownerContact', proposals, 'proposal-1', message('proposal-1', 'create role health'));
    const propUrl = prop.headers.get('location');
    check('contact agent appends a proposal', prop.status, 201);
    check('contact agent cannot change or remove its proposal', [
      (await req('ownerContact', propUrl, { method: 'PUT', headers: { 'content-type': 'application/ld+json' }, body: message('x', 'changed') })).status,
      (await req('ownerContact', propUrl, { method: 'DELETE' })).status], [403, 403]);
    check('contact agent reads the outbox', await get('ownerContact', `${outbox}answer-1`), 200);
    check('contact agent cannot write into the outbox',
      (await put('ownerContact', `${outbox}invented`, 'application/ld+json', message('invented', 'never confirmed'))).status, 403);
    check('contact agent can neither read nor change an ACL', [
      await get('ownerContact', `${fromSender}.acl`),
      (await put('ownerContact', `${fromSender}.acl`, 'text/turtle', acl([{ who: ['ownerContact'], modes: ['Read', 'Write', 'Control'], inherit: true }]))).status], [403, 403]);
    await signIn('owner');
    check('owner reads the proposal in the owner tool', await get('owner', propUrl), 200);
    created.push(propUrl);
  }
  created.push(msgUrl);
  exit = results.every(Boolean) ? 0 : 1;
} finally {
  await signIn('owner');
  let left = 0;
  for (const url of [...created].reverse()) {
    if (url.endsWith('/')) await req('owner', `${url}.acl`, { method: 'DELETE' });
    const d = await req('owner', url, { method: 'DELETE' });
    if (!d.ok && d.status !== 404) left += 1;
  }
  console.log(`\ncleanup: ${created.length - left} of ${created.length} resources deleted, spike root now ${await get('owner', root)}`);
  console.log(`${results.filter(Boolean).length} of ${results.length} checks passed`);
}
process.exit(exit);
