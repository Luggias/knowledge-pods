// Entry package: signs in with client credentials through Inrupt and hands the
// authenticated fetch to the library (ADR-0026, ADR-0027). Run against local CSS 7.3.0.
import { readFileSync } from 'node:fs';
import { Session } from '@inrupt/solid-client-authn-node';
import { readStatus, writeResource } from '@spike/core';

const BASE = 'http://localhost:3100';
const seed = JSON.parse(readFileSync(new URL('../../../seed.json', import.meta.url), 'utf8')) as
  { email: string; password: string; pods: { name: string }[] }[];
const acc = seed[0]!;
const pod = acc.pods[0]!.name;

// Create client credentials the way the spikes do (account API of CSS).
const idx = await (await fetch(`${BASE}/.account/`)).json() as any;
const login = await (await fetch(idx.controls.password.login, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: acc.email, password: acc.password }),
})).json() as any;
const token = { authorization: `CSS-Account-Token ${login.authorization}` };
const idx2 = await (await fetch(`${BASE}/.account/`, { headers: token })).json() as any;
const cc = await (await fetch(idx2.controls.account.clientCredentials, {
  method: 'POST', headers: { ...token, 'content-type': 'application/json' },
  body: JSON.stringify({ name: `toolchain-spike-${Date.now()}`, webId: `${BASE}/${pod}/profile/card#me` }),
})).json() as any;

let ok = 0, all = 0;
const check = (label: string, got: unknown, want: unknown) => {
  all++; if (got === want) ok++;
  console.log(`${got === want ? 'ok  ' : 'FAIL'} ${label}: ${String(got)}${got === want ? '' : ` (expected ${String(want)})`}`);
};

const session = new Session();
await session.login({ oidcIssuer: `${BASE}/`, clientId: cc.id, clientSecret: cc.secret });
check('signed in', session.info.isLoggedIn, true);
check('WebID', session.info.webId, `${BASE}/${pod}/profile/card#me`);

const url = `${BASE}/${pod}/toolchain-spike-${Date.now()}.txt`;
check('write with Inrupt fetch through the library', await writeResource(session.fetch, url, 'hello'), 201);
check('read back with Inrupt fetch', await readStatus(session.fetch, url), 200);
check('same resource without sign-in', await readStatus(fetch, url), 401);
check('clean up', (await session.fetch(url, { method: 'DELETE' })).status, 205);
await session.logout();
console.log(`${ok} of ${all} checks`);
process.exit(ok === all ? 0 : 1);
