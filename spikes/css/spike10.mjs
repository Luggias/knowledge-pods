// Spike 10 (#141, ADR-0048): does the Solid server answer a 3xx in a case our code meets?
// Every request is sent with redirect: 'manual', as the sign-in module's connection does, so a
// 3xx shows as itself. Covered: GET and HEAD, signed in and anonymous, on a container and a
// document with and without the trailing slash, and on a Pod root without it; PUT, PATCH,
// DELETE and POST (an inbox) on the address with the wrong trailing slash; the account
// interface without its trailing slash and the token endpoint with one; http instead of https.
//
// Run: node spike10.mjs hosted [file]   hosted CSS; signed in with tokens.owner of hosted.json
//                                        ([file] is another config); without that token only
//                                        the anonymous cases run
//      node spike10.mjs <base>           another CSS, anonymous only; needs a Pod named owner
// Signed in, it creates a container under the owner's Pod and deletes it again at the end.
import { existsSync, readFileSync } from "node:fs";

const mode = process.argv[2];
if (!mode)
  throw new Error(
    "usage: node spike10.mjs hosted [file] | node spike10.mjs <base>",
  );
let cfg = { base: mode, tokens: {} };
if (mode === "hosted") {
  const file = process.argv[3] || new URL("./hosted.json", import.meta.url);
  cfg = existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8"))
    : JSON.parse(
        readFileSync(new URL("./hosted.example.json", import.meta.url), "utf8"),
      );
}
const B = cfg.base.replace(/\/$/, "");
const RUN = Date.now().toString(36);

async function login() {
  const cc = cfg.tokens?.owner;
  if (!cc?.id || !cc?.secret || cc.id.startsWith("<")) return null;
  const basic = Buffer.from(
    `${encodeURIComponent(cc.id)}:${encodeURIComponent(cc.secret)}`,
  ).toString("base64");
  const tok = await (
    await fetch(`${B}/.oidc/token`, {
      method: "POST",
      redirect: "manual",
      headers: {
        authorization: `Basic ${basic}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials&scope=webid",
    })
  ).json();
  if (!tok.access_token)
    throw new Error(`no access token: ${tok.error || "unknown error"}`);
  return { authorization: `${tok.token_type} ${tok.access_token}` };
}

const auth = mode === "hosted" ? await login() : null;
const rows = [];
async function probe(
  label,
  url,
  { method = "GET", signed = false, headers = {}, body } = {},
) {
  let status;
  let location = "";
  try {
    const r = await fetch(url, {
      method,
      redirect: "manual",
      headers: { ...(signed ? auth : {}), ...headers },
      body,
    });
    status = r.status;
    location = r.headers.get("location") || "";
    await r.body?.cancel();
  } catch (e) {
    status = `error ${e.cause?.code || e.message}`;
  }
  const redirect = typeof status === "number" && status >= 300 && status < 400;
  rows.push({ label, redirect });
  console.log(
    `${redirect ? "3XX " : "ok  "} ${status}${location ? ` -> ${location}` : ""}  ${method} ${signed ? "signed in" : "anonymous"}  ${label}`,
  );
  return status;
}

console.log(
  `spike 10 against ${B}, run ${RUN}, ${auth ? "signed in and anonymous" : "anonymous only"}\n`,
);

console.log("## Server and account interface");
await probe("server root", `${B}/`);
await probe("server root without slash", B);
await probe("account interface", `${B}/.account/`);
await probe("account interface without slash", `${B}/.account`);
await probe("openid configuration", `${B}/.well-known/openid-configuration`);
await probe("token endpoint with slash", `${B}/.oidc/token/`, {
  method: "POST",
});
if (B.startsWith("https://"))
  await probe("http instead of https", `http://${B.slice("https://".length)}/`);

const pod = `${B}/owner/`;
console.log("\n## Pod root");
for (const signed of auth ? [false, true] : [false]) {
  for (const method of ["GET", "HEAD"]) {
    await probe("Pod root", pod, { method, signed });
    await probe("Pod root without slash", pod.slice(0, -1), { method, signed });
    await probe("profile document", `${pod}profile/card`, { method, signed });
    await probe("profile document with slash", `${pod}profile/card/`, {
      method,
      signed,
    });
    await probe("profile container without slash", `${pod}profile`, {
      method,
      signed,
    });
  }
}

if (auth) {
  const root = `${pod}spike10-${RUN}/`;
  const doc = `${root}item.json`;
  const inbox = `${root}inbox/`;
  const json = { "content-type": "application/ld+json" };
  const turtle = { "content-type": "text/turtle" };
  try {
    console.log(`\n## Container and document of this run (${root})`);
    await probe("create container", root, {
      method: "PUT",
      signed: true,
      headers: turtle,
      body: "",
    });
    await probe("create document", doc, {
      method: "PUT",
      signed: true,
      headers: json,
      body: '{"@id":""}',
    });
    await probe("create inbox", inbox, {
      method: "PUT",
      signed: true,
      headers: turtle,
      body: "",
    });
    for (const signed of [false, true]) {
      for (const method of ["GET", "HEAD"]) {
        await probe("container", root, { method, signed });
        await probe("container without slash", root.slice(0, -1), {
          method,
          signed,
        });
        await probe("document", doc, { method, signed });
        await probe("document with slash", `${doc}/`, { method, signed });
      }
    }
    console.log("\n## Writes on the address with the wrong trailing slash");
    await probe("PUT document with slash", `${doc}/`, {
      method: "PUT",
      signed: true,
      headers: json,
      body: '{"@id":""}',
    });
    await probe("PATCH document with slash", `${doc}/`, {
      method: "PATCH",
      signed: true,
      headers: { "content-type": "text/n3" },
      body: "@prefix solid: <http://www.w3.org/ns/solid/terms#>. _:p a solid:InsertDeletePatch; solid:inserts { <#a> <#b> <#c> }.",
    });
    await probe("POST to inbox without slash", inbox.slice(0, -1), {
      method: "POST",
      signed: true,
      headers: turtle,
      body: "<#a> <#b> <#c>.",
    });
    await probe("DELETE container without slash", root.slice(0, -1), {
      method: "DELETE",
      signed: true,
    });
    await probe("DELETE document with slash", `${doc}/`, {
      method: "DELETE",
      signed: true,
    });
  } finally {
    console.log("\n## Cleanup");
    const list = await fetch(inbox, {
      headers: { ...auth, accept: "text/turtle" },
      redirect: "manual",
    });
    const text = await list.text();
    for (const m of text.matchAll(/<([^>]+)>/g)) {
      const u = new URL(m[1], inbox).href;
      if (u.startsWith(inbox) && u !== inbox) {
        const r = await fetch(u, {
          method: "DELETE",
          headers: auth,
          redirect: "manual",
        });
        console.log(`${r.status} DELETE ${u}`);
      }
    }
    for (const u of [doc, inbox, root]) {
      const r = await fetch(u, {
        method: "DELETE",
        headers: auth,
        redirect: "manual",
      });
      console.log(`${r.status} DELETE ${u}`);
    }
  }
}

const n = rows.filter((r) => r.redirect).length;
console.log(
  `\n${rows.length} requests, ${n} answered with a 3xx${
    n
      ? ": " +
        rows
          .filter((r) => r.redirect)
          .map((r) => r.label)
          .join("; ")
      : ""
  }`,
);
