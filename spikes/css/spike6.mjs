// Spike 6 (#9, ADR-0009, ADR-0007): decisions 2 and 4 from Lukas's comment of 2026-11-13.
// Both are logic of the owner tool, which does not exist yet. This script contains a minimal
// owner tool (compare, sync, check of entered agents) and tests it against CSS:
//  D2. The group document is the desired state. A change writes the group document, then every
//      ACL with a block for the group, reads them back, shows what is not in effect yet, and the
//      next run completes it. Hand edits of group blocks are overwritten, individual grants kept.
//  D4. On every run the owner tool compares the agents entered as readers with the profile and
//      the role view of the person they belong to, and reports agents that are gone or replaced.
// Property names under KP are placeholders; the ADRs leave them to the specification.
//
// Run: node spike6.mjs          local CSS on port 3000 (seed.json)
//      node spike6.mjs hosted   hosted CSS (hosted.json)
// Everything created is deleted again at the end, also the triple added to the reader's profile.
import { readFileSync } from 'node:fs';
import { Parser, Store } from 'n3';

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
    body: JSON.stringify({ name: `spike6-${RUN}`, webId: webId(name) }),
  })).json();
}
const H = {};
for (const n of ['owner', 'reader', 'member']) {
  const cc = HOSTED ? cfg.tokens[n] : await localCredentials(n);
  H[n] = await tokenFor(cc.id, cc.secret);
}

const created = { owner: [], reader: [] };
const req = (who, url, opt = {}) =>
  fetch(url, { ...opt, headers: { ...(who ? H[who] : {}), ...(opt.headers || {}) } });
const put = async (who, url, body, extra = {}) => {
  const r = await req(who, url, { method: 'PUT', headers: { 'content-type': 'text/turtle', ...extra }, body });
  if (r.ok && !url.endsWith('.acl') && !created[who].includes(url)) created[who].push(url);
  return r;
};
const status = async (who, url) => (await req(who, url, { headers: { accept: 'text/turtle' } })).status;
const patch = (who, url, kind, triple) => req(who, url, {
  method: 'PATCH', headers: { 'content-type': 'text/n3' },
  body: `@prefix solid: <http://www.w3.org/ns/solid/terms#>. _:p a solid:InsertDeletePatch; solid:${kind} { ${triple} }.`,
});

const results = [];
function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}: got ${JSON.stringify(got)}${ok ? '' : `, expected ${JSON.stringify(want)}`}`);
}

// ---------- vocabulary ----------
const ACL = 'http://www.w3.org/ns/auth/acl#';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const SEE_ALSO = 'http://www.w3.org/2000/01/rdf-schema#seeAlso';
const VCARD = 'http://www.w3.org/2006/vcard/ns#';
const KP = 'https://knowledge-pods.example/vocab#';
const P = `@prefix acl: <${ACL}> .\n@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\n@prefix vcard: <${VCARD}> .\n@prefix kp: <${KP}> .\n@prefix foaf: <http://xmlns.com/foaf/0.1/> .`;

async function read(who, url) {
  const r = await req(who, url, { headers: { accept: 'text/turtle' } });
  if (!r.ok) return { status: r.status, store: new Store(), etag: null };
  const store = new Store(new Parser({ baseIRI: url }).parse(await r.text()));
  return { status: r.status, store, etag: r.headers.get('etag') };
}
const objects = (store, s, p) => store.getObjects(s, p, null).map((o) => o.value);

// ---------- minimal owner tool ----------
// Group document: <#group> a vcard:Group; vcard:hasMember <person>, <agent>; <agent> kp:agentOf <person>.
const groupDoc = (members) => `${P}
<#group> a vcard:Group${members.length ? ` ;\n  vcard:hasMember ${members.flatMap((m) => [m.person, m.agent]).map((w) => `<${w}>`).join(', ')}` : ''} .
${members.map((m) => `<${m.agent}> kp:agentOf <${m.person}> .`).join('\n')}`;
async function readGroup(g) {
  const { store, etag } = await read('owner', g.split('#')[0]);
  const members = objects(store, g, `${VCARD}hasMember`).sort();
  const agentOf = Object.fromEntries(store.getQuads(null, `${KP}agentOf`, null).map((q) => [q.subject.value, q.object.value]));
  return { members, agentOf, etag };
}

// ACL as data: owner block (fixed), one block per group (keyed by group URL), one individual block.
// A group block is written even when the group is empty, so the topic stays assigned to the group.
const block = (id, agents, seeAlso) => `<#${id}> a acl:Authorization ;${agents.length ? `\n  acl:agent ${agents.map((a) => `<${a}>`).join(', ')} ;` : ''}${seeAlso ? `\n  rdfs:seeAlso <${seeAlso}> ;` : ''}
  acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read .`;
const aclText = (a) => [P,
  `<#owner> a acl:Authorization ; acl:agent <${webId('owner')}> ; acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read, acl:Write, acl:Control .`,
  ...Object.entries(a.groups).map(([g, agents]) => block(`group-${g.split('/').pop().replace('.ttl#group', '')}`, agents, g)),
  ...(a.individual.length ? [block('individual', a.individual)] : []),
].join('\n');
async function readAcl(topic) {
  const url = `${topic}.acl`;
  const { store, etag } = await read('owner', url);
  const a = { groups: {}, individual: [] };
  for (const s of store.getSubjects(RDF_TYPE, `${ACL}Authorization`, null)) {
    const modes = objects(store, s, `${ACL}mode`);
    if (modes.includes(`${ACL}Control`)) continue; // owner block
    const agents = objects(store, s, `${ACL}agent`).sort();
    const [g] = objects(store, s, SEE_ALSO);
    if (g) a.groups[g] = agents; else a.individual.push(...agents);
  }
  a.individual.sort();
  return { acl: a, etag };
}

// Compare every group block with its group document. Returns { group: [topics not in line] }.
async function compare(groups, topics) {
  const want = {};
  for (const g of groups) want[g] = (await readGroup(g)).members;
  const diff = {};
  for (const t of topics) {
    const { acl } = await readAcl(t);
    for (const [g, agents] of Object.entries(acl.groups)) {
      if (want[g] && JSON.stringify(agents) !== JSON.stringify(want[g])) (diff[g] ||= []).push(t);
    }
  }
  return diff;
}
// Bring every group block in line. opts.stopAfter simulates a stop after n ACL writes,
// opts.beforeWrite simulates another device writing in between.
async function sync(groups, topics, opts = {}) {
  const want = {};
  for (const g of groups) want[g] = (await readGroup(g)).members;
  let writes = 0; let conflicts = 0;
  for (const t of topics) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { acl, etag } = await readAcl(t);
      const next = { groups: { ...acl.groups }, individual: acl.individual };
      for (const g of Object.keys(next.groups)) if (want[g]) next.groups[g] = want[g];
      if (JSON.stringify(next) === JSON.stringify(acl)) break;
      if (opts.stopAfter !== undefined && writes >= opts.stopAfter) return { stopped: true, writes, conflicts };
      if (opts.beforeWrite) await opts.beforeWrite(t);
      const r = await put('owner', `${t}.acl`, aclText(next), { 'if-match': etag });
      if (r.status === 412) { conflicts += 1; continue; }
      writes += 1; break;
    }
  }
  const left = await compare(groups, topics); // read back
  return { stopped: false, writes, conflicts, done: Object.keys(left).length === 0, left };
}
async function changeGroup(g, members, topics, opts) {
  const { etag } = await readGroup(g);
  const r = await put('owner', g.replace('#group', ''), groupDoc(members), etag ? { 'if-match': etag } : { 'if-none-match': '*' });
  if (!r.ok) throw new Error(`group document write refused: ${r.status}`);
  return sync([g], topics, opts);
}
const report = (diff, n) => Object.entries(diff).map(([g, ts]) => `${g.split('/').pop()}: not in effect in ${ts.length} of ${n} topics`);

// D4: check entered agents against profile (default agent) and role view (role agents).
async function checkAgents(groups, roleViewOf) {
  const out = [];
  for (const g of groups) {
    const { agentOf } = await readGroup(g);
    for (const [agent, person] of Object.entries(agentOf)) {
      const profile = await read('owner', person.split('#')[0]);
      const listed = new Set(objects(profile.store, person, `${KP}defaultAgent`));
      const rv = roleViewOf[person] ? await read('owner', roleViewOf[person]) : null;
      if (rv && rv.status !== 200) out.push(`role view of ${person.split('/')[3]} not readable (${rv.status})`);
      if (rv) for (const a of objects(rv.store, person, `${KP}roleAgent`)) listed.add(a);
      if (listed.has(agent)) continue;
      const s = await status('owner', agent.split('#')[0]);
      out.push(`${agent.split('/').slice(-2).join('/')} of ${person.split('/')[3]}: ${s === 404 ? 'no longer exists' : 'not listed any more (replaced?)'}`);
    }
  }
  return [...new Set(out)].sort();
}

// ---------- setup ----------
const root = `${BASE}/owner/spike6-${RUN}/`;
const topics = ['t1', 't2', 't3', 't4', 't5'].map((t) => `${root}memory/${t}/`);
const family = `${root}groups/family.ttl#group`;
const friends = `${root}groups/friends.ttl#group`;
const rroot = `${BASE}/reader/spike6-${RUN}/`;
const agentUrl = (name) => `${rroot}agents/${name}#id`;
const roleView = `${rroot}role-views/owner.ttl`;
const reader = { person: webId('reader'), agent: agentUrl('default') };
const member = { person: webId('member'), agent: `${BASE}/member/spike6-${RUN}-default#id` };
const profileTriple = (a) => `<${webId('reader')}> <${KP}defaultAgent> <${a}> .`;
let profileAgent = null;
const statuses = async (who) => Promise.all(topics.map((t) => status(who, t)));

let exit = 1;
try {
  await put('owner', root, '');
  await put('owner', `${root}memory/`, '');
  await put('owner', `${root}groups/`, '');
  for (const t of topics) {
    await put('owner', t, '');
    await put('owner', `${t}.acl`, aclText({ groups: { [family]: [] }, individual: [] }));
  }
  await put('owner', `${topics[0]}.acl`, aclText({ groups: { [family]: [], [friends]: [] }, individual: [] }));
  await put('owner', `${topics[1]}.acl`, aclText({ groups: { [family]: [] }, individual: [webId('member')] }));
  await put('owner', friends.replace('#group', ''), groupDoc([member]));
  await sync([friends], topics);

  // the reader's side: agent documents (public), profile names the default agent, role view for owner only
  await put('reader', rroot, '');
  await put('reader', `${rroot}agents/`, '');
  await put('reader', `${rroot}agents/.acl`, `${P}
<#r> a acl:Authorization ; acl:agent <${webId('reader')}> ; acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read, acl:Write, acl:Control .
<#p> a acl:Authorization ; acl:agentClass foaf:Agent ; acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read .`);
  for (const a of ['default', 'default2', 'work', 'family']) await put('reader', agentUrl(a).split('#')[0], `<#id> a <${KP}Agent> .`);
  await put('reader', `${rroot}role-views/`, '');
  await put('reader', `${rroot}role-views/.acl`, `${P}
<#r> a acl:Authorization ; acl:agent <${webId('reader')}> ; acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read, acl:Write, acl:Control .
<#o> a acl:Authorization ; acl:agent <${webId('owner')}> ; acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read .`);
  const writeRoleView = (agents) => put('reader', roleView, `<${webId('reader')}> ${agents.map((a) => `<${KP}roleAgent> <${agentUrl(a)}>`).join(' ; ')} .`);
  await writeRoleView(['work']);
  check('reader adds the default agent to the profile', (await patch('reader', webId('reader').split('#')[0], 'inserts', profileTriple(agentUrl('default')))).ok, true);
  profileAgent = agentUrl('default');

  console.log(`## D2. group document as desired state (${HOSTED ? 'hosted' : 'local'} CSS, 5 topics)`);
  const g1 = await changeGroup(family, [reader], topics);
  check('add reader to family: done after read-back, 5 writes', [g1.done, g1.writes], [true, 5]);
  check('reader reads all 5 topics', await statuses('reader'), [200, 200, 200, 200, 200]);
  check('member reads t1 (friends) and t2 (individual) only', await statuses('member'), [200, 200, 403, 403, 403]);

  const g2 = await changeGroup(family, [], topics, { stopAfter: 3 });
  check('removal stops after group document and 3 of 5 ACLs', [g2.stopped, g2.writes], [true, 3]);
  check('RISK: reader still reads the 2 topics not yet written', await statuses('reader'), [403, 403, 403, 200, 200]);
  const d = await compare([family], topics);
  check('next run sees the difference', report(d, 5), ['family.ttl#group: not in effect in 2 of 5 topics']);
  const g3 = await sync([family], topics);
  check('next run completes it without a new order: done, 2 writes', [g3.done, g3.writes], [true, 2]);
  check('reader reads no topic any more', await statuses('reader'), [403, 403, 403, 403, 403]);
  check('friends block and individual grant untouched: member still reads t1, t2', await statuses('member'), [200, 200, 403, 403, 403]);
  check('empty group block with seeAlso is accepted and grants nothing', Object.keys((await readAcl(topics[3])).acl.groups), [family]);

  await changeGroup(family, [reader], topics);
  const t3 = await readAcl(topics[2]);
  await put('owner', `${topics[2]}.acl`, aclText({ groups: { [family]: [...t3.acl.groups[family], member.person].sort() }, individual: [] }), { 'if-match': t3.etag });
  check('hand edit: member added to the family block of t3 reads t3', await status('member', topics[2]), 200);
  check('compare reports the hand edit', report(await compare([family], topics), 5), ['family.ttl#group: not in effect in 1 of 5 topics']);
  await sync([family], topics);
  check('next run overwrites the hand edit', await status('member', topics[2]), 403);

  let interfered = false;
  const g4 = await changeGroup(family, [], topics, {
    beforeWrite: async (t) => {
      if (t !== topics[3] || interfered) return;
      interfered = true;
      const { acl, etag } = await readAcl(t); // second device adds an individual grant to t4 in between
      await put('owner', `${t}.acl`, aclText({ ...acl, individual: [webId('member')] }), { 'if-match': etag });
    },
  });
  check('second device writes in between: owner tool gets 412, reads again, finishes', [g4.done, g4.conflicts >= 1], [true, true]);
  check('both changes hold: reader out everywhere, member individual on t4', [await statuses('reader'), await status('member', topics[3])], [[403, 403, 403, 403, 403], 200]);

  await changeGroup(family, [reader], topics);
  const t5 = await readAcl(topics[4]);
  await put('owner', `${topics[4]}.acl`, aclText({ groups: {}, individual: [] }), { 'if-match': t5.etag });
  check('GAP: family block of t5 deleted by hand, compare sees nothing', report(await compare([family], topics), 5), []);
  check('GAP: reader lost t5 without notice (fails closed)', await status('reader', topics[4]), 403);

  let t = performance.now();
  await compare([family], topics);
  console.log(`   one compare run over 5 topics: ${ms(t)} ms`);

  console.log('\n## D4. entered agents against profile and role view');
  await changeGroup(family, [reader, { person: reader.person, agent: agentUrl('work') }], topics);
  check('owner reads the reader\'s profile and role view; member and anonymous cannot read the role view',
    [await status('owner', webId('reader').split('#')[0]), await status('owner', roleView), await status('member', roleView), await status(null, roleView)], [200, 200, 403, 401]);
  check('everything entered is listed: no report', await checkAgents([family], { [reader.person]: roleView }), []);

  await writeRoleView(['work', 'family']);
  check('reader adds a role agent: no report', await checkAgents([family], { [reader.person]: roleView }), []);

  await patch('reader', webId('reader').split('#')[0], 'deletes', profileTriple(agentUrl('default')));
  await patch('reader', webId('reader').split('#')[0], 'inserts', profileTriple(agentUrl('default2')));
  profileAgent = agentUrl('default2');
  check('reader replaces the default agent: reported', await checkAgents([family], { [reader.person]: roleView }),
    ['agents/default#id of reader: not listed any more (replaced?)']);
  check('until the owner confirms, the old agent stays in the ACL', (await readAcl(topics[0])).acl.groups[family].includes(agentUrl('default')), true);
  await changeGroup(family, [{ ...reader, agent: agentUrl('default2') }, { person: reader.person, agent: agentUrl('work') }], topics);
  const a1 = (await readAcl(topics[0])).acl.groups[family];
  check('owner confirms: new agent in, old agent out', [a1.includes(agentUrl('default2')), a1.includes(agentUrl('default'))], [true, false]);

  await writeRoleView(['family']);
  await req('reader', agentUrl('work').split('#')[0], { method: 'DELETE' });
  check('reader deletes the work agent: reported as gone', await checkAgents([family], { [reader.person]: roleView }),
    ['agents/work#id of reader: no longer exists']);

  await put('reader', `${rroot}role-views/.acl`, `${P}
<#r> a acl:Authorization ; acl:agent <${webId('reader')}> ; acl:accessTo <./> ; acl:default <./> ; acl:mode acl:Read, acl:Write, acl:Control .`);
  check('OPEN: reader withdraws the role view; ADR says nothing, spike reports it',
    await checkAgents([family], { [reader.person]: roleView }),
    ['agents/work#id of reader: no longer exists', 'role view of reader not readable (403)']);

  t = performance.now();
  await checkAgents([family], { [reader.person]: roleView });
  console.log(`   one agent check (1 person, 2 agents): ${ms(t)} ms`);

  exit = results.every(Boolean) ? 0 : 1;
} finally {
  if (profileAgent) await patch('reader', webId('reader').split('#')[0], 'deletes', profileTriple(profileAgent));
  let left = 0; let total = 0;
  for (const who of ['owner', 'reader']) {
    for (const url of [...created[who]].reverse()) {
      total += 1;
      if (url.endsWith('/')) await req(who, `${url}.acl`, { method: 'DELETE' });
      const d = await req(who, url, { method: 'DELETE' });
      if (!d.ok && d.status !== 404) left += 1;
    }
  }
  const prof = await (await req(null, webId('reader').split('#')[0], { headers: { accept: 'text/turtle' } })).text();
  console.log(`\ncleanup: ${total - left} of ${total} resources deleted, roots now ${await status('owner', root)} / ${await status('reader', rroot)}, profile clean: ${!prof.includes(KP)}`);
  console.log(`${results.filter(Boolean).length} of ${results.length} checks passed`);
}
process.exit(exit);
