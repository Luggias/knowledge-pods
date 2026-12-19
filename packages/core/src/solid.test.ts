// Solid access on a given fetch: read, conditional write, list
// (task 2.1; ADR-0009 for conditional writes, ADR-0027 for the fetch).
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { brokenServer } from "../../../test/broken-server.js";
import { freePort } from "../../../test/free-port.js";
import { localServer } from "../../../test/local-server.js";
import { signedIn } from "../../../test/signed-in.js";
import {
  aclAddress,
  list,
  noRedirect,
  read,
  remove,
  solidLimits,
  write,
} from "./solid.js";

const base = inject("solidServerUrl");
const { owner, reader } = inject("solidAccounts");
// The type of the sign-in module, through the test helper: core itself
// does not depend on it (ADR-0027).
type Session = Awaited<ReturnType<typeof signedIn>>;
let ownerSession: Session;
let readerSession: Session;
let ownerFetch: typeof fetch;
let readerFetch: typeof fetch;

beforeAll(async () => {
  ownerSession = await signedIn(owner);
  readerSession = await signedIn(reader);
  ownerFetch = ownerSession.fetch;
  readerFetch = readerSession.fetch;
});

afterAll(async () => {
  await ownerSession.close();
  await readerSession.close();
});

test("a redirect is not followed, so a foreign server cannot send the agent to the own Pod", async () => {
  const target = `${unique()}note.txt`;
  await write(ownerFetch, target, "private", { contentType: "text/plain" });
  const foreign = await localServer((_, response) => {
    response.writeHead(307, { location: target });
    response.end();
  });
  try {
    // Both with the signed-in fetch, which refuses redirects itself, and
    // with a plain fetch, so that core's own rule is tested too (a
    // browser caller has no signin around its fetch).
    for (const fetchFn of [ownerFetch, globalThis.fetch]) {
      expect(await read(fetchFn, `${foreign.url}a.txt`)).toEqual({
        status: "failed",
        httpStatus: 307,
      });
      expect(
        await write(fetchFn, `${foreign.url}a.txt`, "overwritten", {
          contentType: "text/plain",
        }),
      ).toEqual({ status: "failed", httpStatus: 307 });
      expect(await list(fetchFn, foreign.url)).toEqual({
        status: "failed",
        httpStatus: 307,
      });
      expect(await remove(fetchFn, `${foreign.url}a.txt`)).toEqual({
        status: "failed",
        httpStatus: 307,
      });
      expect(await aclAddress(fetchFn, `${foreign.url}a.txt`)).toEqual({
        status: "failed",
        httpStatus: 307,
      });
    }
  } finally {
    await foreign.close();
  }
  const after = await read(ownerFetch, target);
  expect(after.status === "ok" && after.body).toBe("private");
});

test("noRedirect sends every request with redirect manual, whatever the caller asks, and keeps the rest of the request (ADR-0061)", async () => {
  const seen: string[] = [];
  const foreign = await localServer((request, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => (body += chunk.toString()));
    request.on("end", () => {
      seen.push(
        `${request.method ?? ""} ${String(request.headers["x-kp"])} ${body}`,
      );
      response.writeHead(307, { location: `${base}owner/` });
      response.end();
    });
  });
  try {
    const safe = noRedirect(globalThis.fetch);
    const asked = await safe(`${foreign.url}a`, {
      method: "PUT",
      headers: { "x-kp": "kept" },
      body: "x",
      redirect: "follow",
    });
    const fromRequest = await safe(
      new Request(`${foreign.url}b`, { redirect: "follow" }),
    );
    expect([asked.status, fromRequest.status]).toEqual([307, 307]);
    expect(seen).toEqual(["PUT kept x", "GET undefined "]);
  } finally {
    await foreign.close();
  }
});

test("list keeps only members directly inside the container", async () => {
  const foreign = await localServer((request, response) => {
    const self = `http://127.0.0.1:${(request.socket.localPort ?? 0).toString()}/c/`;
    response.writeHead(200, { "content-type": "text/turtle" });
    response.end(
      `<${self}> <http://www.w3.org/ns/ldp#contains> <${self}a.txt>, <${self}sub/>, <${self}sub/deep.txt>, <${base}owner/private/x>, <http://127.0.0.1:1/x>, "literal", <${self}../>, <${self}%2e%2e>, <${self}.%2E/>, <${self}./>, <${self.replace("http://", "http://user:pw@")}x.txt>, <${self}%2F..%2Fowner>, <${self}a%5Cb> .`,
    );
  });
  try {
    const result = await list(globalThis.fetch, `${foreign.url}c/`);
    expect(result).toMatchObject({
      status: "ok",
      members: [`${foreign.url}c/a.txt`, `${foreign.url}c/sub/`],
    });
    // What is not counted is named, so that a check can stop on it.
    const dropped = result.status === "ok" ? result.dropped : [];
    expect(dropped).toHaveLength(11);
    expect(dropped).toContain("literal");
    expect(dropped).toContain(`${foreign.url}c/a%5Cb`);
  } finally {
    await foreign.close();
  }
});

test("list reports a container that is no Turtle as failed, not as an exception", async () => {
  const foreign = await localServer((_, response) => {
    response.writeHead(200, { "content-type": "text/turtle" });
    response.end("this is <<< not Turtle");
  });
  try {
    expect(await list(globalThis.fetch, `${foreign.url}c/`)).toEqual({
      status: "failed",
      httpStatus: 200,
    });
  } finally {
    await foreign.close();
  }
});

const unique = () => `${base}owner/core-test-${crypto.randomUUID()}/`;

test("read returns body, content type and ETag of a resource", async () => {
  const url = `${unique()}note.txt`;
  await ownerFetch(url, {
    method: "PUT",
    headers: { "content-type": "text/plain" },
    body: "hello",
  });
  const result = await read(ownerFetch, url);
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect(result.body).toBe("hello");
  expect(result.contentType).toMatch(/^text\/plain/);
  expect(result.etag).toBeTruthy();
});

test("read tells a missing resource from a forbidden one", async () => {
  const url = `${unique()}note.txt`;
  expect((await read(ownerFetch, url)).status).toBe("not-found");
  await ownerFetch(url, {
    method: "PUT",
    headers: { "content-type": "text/plain" },
    body: "private",
  });
  expect((await read(readerFetch, url)).status).toBe("forbidden");
});

test("write with the current ETag succeeds", async () => {
  const url = `${unique()}note.txt`;
  const created = await write(ownerFetch, url, "one", {
    contentType: "text/plain",
  });
  expect(created.status).toBe("written");
  const current = await read(ownerFetch, url);
  if (current.status !== "ok") throw new Error("not written");
  const updated = await write(ownerFetch, url, "two", {
    contentType: "text/plain",
    ifMatch: current.etag ?? undefined,
  });
  expect(updated.status).toBe("written");
  const after = await read(ownerFetch, url);
  expect(after.status === "ok" && after.body).toBe("two");
});

test("write with an outdated ETag reports a change elsewhere and writes nothing", async () => {
  const url = `${unique()}note.txt`;
  await write(ownerFetch, url, "one", { contentType: "text/plain" });
  const first = await read(ownerFetch, url);
  if (first.status !== "ok") throw new Error("not written");
  await write(ownerFetch, url, "two", { contentType: "text/plain" });
  const stale = await write(ownerFetch, url, "three", {
    contentType: "text/plain",
    ifMatch: first.etag ?? undefined,
  });
  expect(stale.status).toBe("changed-elsewhere");
  const after = await read(ownerFetch, url);
  expect(after.status === "ok" && after.body).toBe("two");
});

test("write returns no ETag on CSS 7.3.0, so a caller reads before writing again", async () => {
  const written = await write(ownerFetch, `${unique()}note.txt`, "one", {
    contentType: "text/plain",
  });
  expect(written).toEqual({ status: "written", etag: null });
});

test("write with ifMatch creates a missing resource on CSS 7.3.0", async () => {
  const url = `${unique()}note.txt`;
  const result = await write(ownerFetch, url, "new", {
    contentType: "text/plain",
    ifMatch: '"abc"',
  });
  expect(result.status).toBe("written");
  const after = await read(ownerFetch, url);
  expect(after.status === "ok" && after.body).toBe("new");
});

test("write with ifNoneMatch creates a resource but never replaces one", async () => {
  const url = `${unique()}note.txt`;
  const options = { contentType: "text/plain", ifNoneMatch: "*" } as const;
  expect((await write(ownerFetch, url, "first", options)).status).toBe(
    "written",
  );
  expect((await write(ownerFetch, url, "second", options)).status).toBe(
    "changed-elsewhere",
  );
  const after = await read(ownerFetch, url);
  expect(after.status === "ok" && after.body).toBe("first");
});

test("remove with the current ETag deletes the resource", async () => {
  const url = `${unique()}note.txt`;
  await write(ownerFetch, url, "one", { contentType: "text/plain" });
  const current = await read(ownerFetch, url);
  if (current.status !== "ok" || current.etag === null)
    throw new Error("no version");
  expect(await remove(ownerFetch, url, { ifMatch: current.etag })).toEqual({
    status: "deleted",
  });
  expect((await read(ownerFetch, url)).status).toBe("not-found");
});

test("remove with an outdated ETag reports a change elsewhere and deletes nothing", async () => {
  const url = `${unique()}note.txt`;
  await write(ownerFetch, url, "one", { contentType: "text/plain" });
  const first = await read(ownerFetch, url);
  if (first.status !== "ok" || first.etag === null)
    throw new Error("no version");
  await write(ownerFetch, url, "two", { contentType: "text/plain" });
  expect(await remove(ownerFetch, url, { ifMatch: first.etag })).toEqual({
    status: "changed-elsewhere",
  });
  const after = await read(ownerFetch, url);
  expect(after.status === "ok" && after.body).toBe("two");
});

test("remove of a missing resource and of a forbidden one are refusals", async () => {
  const url = `${unique()}note.txt`;
  expect(await remove(ownerFetch, url)).toEqual({ status: "not-found" });
  await write(ownerFetch, url, "one", { contentType: "text/plain" });
  expect(await remove(readerFetch, url)).toEqual({ status: "forbidden" });
  expect((await read(ownerFetch, url)).status).toBe("ok");
});

test("remove answered 202 has not deleted yet, so it is no deletion", async () => {
  const accepted: typeof fetch = () =>
    Promise.resolve(new Response(null, { status: 202 }));
  expect(await remove(accepted, `${unique()}note.txt`)).toEqual({
    status: "failed",
    httpStatus: 202,
  });
});

test("an address that is no http(s) address is thrown, whatever the fetch", async () => {
  const options = { contentType: "text/plain" };
  for (const fetchFn of [globalThis.fetch, ownerFetch]) {
    await expect(read(fetchFn, "nonsense")).rejects.toThrow(TypeError);
    await expect(
      write(fetchFn, "ftp://example.org/a", "a", options),
    ).rejects.toThrow(TypeError);
    await expect(list(fetchFn, "nonsense/")).rejects.toThrow(TypeError);
    await expect(remove(fetchFn, "nonsense")).rejects.toThrow(TypeError);
  }
});

test("a server that does not answer is a result, not an exception", async () => {
  const nowhere = `http://127.0.0.1:${await freePort()}/owner/`;
  expect(await read(globalThis.fetch, `${nowhere}a.txt`)).toEqual({
    status: "unreachable",
  });
  expect(
    await write(globalThis.fetch, `${nowhere}a.txt`, "a", {
      contentType: "text/plain",
    }),
  ).toEqual({ status: "unreachable" });
  expect(await list(globalThis.fetch, nowhere)).toEqual({
    status: "unreachable",
  });
});

test("a connection that breaks while the body arrives is a result too", async () => {
  const server = await brokenServer();
  try {
    expect(await read(globalThis.fetch, `${server.url}a.txt`)).toEqual({
      status: "unreachable",
    });
    expect(await list(globalThis.fetch, server.url)).toEqual({
      status: "unreachable",
    });
  } finally {
    await server.close();
  }
});

test("an error of the given fetch that is no network error is thrown", async () => {
  const broken: typeof fetch = () =>
    Promise.reject(new TypeError("signedIn.fetch is not a function"));
  await expect(read(broken, `${base}owner/`)).rejects.toThrow(
    "is not a function",
  );
});

test("list finds the members when the address is written differently", async () => {
  const container = unique();
  await write(ownerFetch, `${container}a.txt`, "a", {
    contentType: "text/plain",
  });
  const upperCaseHost = container.replace("//localhost", "//LOCALHOST");
  const result = await list(ownerFetch, upperCaseHost);
  expect(result).toEqual({
    status: "ok",
    members: [`${container}a.txt`],
    dropped: [],
  });
});

test("list ignores a fragment in the address", async () => {
  const container = unique();
  await write(ownerFetch, `${container}a.txt`, "a", {
    contentType: "text/plain",
  });
  expect(await list(ownerFetch, `${container}#this`)).toEqual({
    status: "ok",
    members: [`${container}a.txt`],
    dropped: [],
  });
});

test("bodies that are not read are cancelled, so no connection stays busy", async () => {
  const responses: Response[] = [];
  const recording: typeof fetch = async (input, init) => {
    const response = await ownerFetch(input, init);
    responses.push(response);
    return response;
  };
  const url = `${unique()}note.txt`;
  await read(recording, url);
  await write(recording, url, "a", { contentType: "text/plain" });
  await write(recording, url, "b", {
    contentType: "text/plain",
    ifNoneMatch: "*",
  });
  await list(recording, `${unique()}missing/`);
  expect(responses.map((response) => response.status)).toEqual([
    404, 201, 412, 404,
  ]);
  expect(responses.every((response) => response.bodyUsed)).toBe(true);
});

test("list on a document says it is no container", async () => {
  const url = `${unique()}note.ttl`;
  await write(ownerFetch, url, "<#a> <#b> <#c>.", {
    contentType: "text/turtle",
  });
  expect(await list(ownerFetch, url)).toEqual({ status: "not-container" });
  expect(await list(ownerFetch, owner.webId)).toEqual({
    status: "not-container",
  });
});

test("list on an empty container returns no members", async () => {
  const container = unique();
  await write(ownerFetch, `${container}a.txt`, "a", {
    contentType: "text/plain",
  });
  const inner = `${container}empty/`;
  await ownerFetch(inner, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
  });
  expect(await list(ownerFetch, inner)).toEqual({
    status: "ok",
    members: [],
    dropped: [],
  });
});

test("list returns the addresses a container holds", async () => {
  const container = unique();
  await write(ownerFetch, `${container}a.txt`, "a", {
    contentType: "text/plain",
  });
  await write(ownerFetch, `${container}b.txt`, "b", {
    contentType: "text/plain",
  });
  const result = await list(ownerFetch, container);
  expect(result.status).toBe("ok");
  if (result.status !== "ok") return;
  expect([...result.members].sort()).toEqual([
    `${container}a.txt`,
    `${container}b.txt`,
  ]);
});

// The address of an ACL is the one the server names in its Link header
// (rel="acl"), not one the caller guesses (task 4.2, Lukas 2026-11-25).
test("aclAddress names the ACL the server links to a container", async () => {
  const container = unique();
  await write(ownerFetch, `${container}a.txt`, "a", {
    contentType: "text/plain",
  });
  expect(await aclAddress(ownerFetch, container)).toEqual({
    status: "ok",
    url: `${container}.acl`,
  });
});

test("aclAddress of a resource the caller may not read is a refusal", async () => {
  const container = unique();
  await write(ownerFetch, `${container}a.txt`, "a", {
    contentType: "text/plain",
  });
  expect(await aclAddress(readerFetch, container)).toEqual({
    status: "forbidden",
  });
});

test("aclAddress reads the acl link among several, and none when there is none", async () => {
  const server = await localServer((request, response) => {
    if (request.url === "/with/") {
      response.writeHead(200, {
        link: '<http://www.w3.org/ns/ldp#Container>; rel="type", <.acl>; rel="acl"',
      });
    } else {
      response.writeHead(200, { link: '<http://example.test/x>; rel="type"' });
    }
    response.end();
  });
  try {
    expect(await aclAddress(fetch, `${server.url}with/`)).toEqual({
      status: "ok",
      url: `${server.url}with/.acl`,
    });
    expect(await aclAddress(fetch, `${server.url}without/`)).toEqual({
      status: "no-acl",
    });
  } finally {
    await server.close();
  }
});

test("aclAddress never names an ACL on another origin, where the signed-in fetch would write", async () => {
  const server = await localServer((_, response) => {
    response.writeHead(200, {
      link: `<${base}owner/x/.acl>; rel="acl"`,
    });
    response.end();
  });
  try {
    expect(await aclAddress(fetch, `${server.url}topic/`)).toEqual({
      status: "no-acl",
    });
  } finally {
    await server.close();
  }
});

test("aclAddress reads quoted parameters with commas, and skips a link about another resource", async () => {
  const server = await localServer((request, response) => {
    if (request.url === "/quoted/") {
      response.writeHead(200, { link: '<.acl>; title="a, b"; rel="acl"' });
    } else {
      response.writeHead(200, {
        link: '<../other/.acl>; anchor="../other/"; rel="acl"',
      });
    }
    response.end();
  });
  try {
    expect(await aclAddress(fetch, `${server.url}quoted/`)).toEqual({
      status: "ok",
      url: `${server.url}quoted/.acl`,
    });
    expect(await aclAddress(fetch, `${server.url}anchored/`)).toEqual({
      status: "no-acl",
    });
  } finally {
    await server.close();
  }
});

test("aclAddress takes the first rel of a link, as RFC 8288 says", async () => {
  const server = await localServer((_, response) => {
    response.writeHead(200, { link: '<.acl>; rel="type"; rel="acl"' });
    response.end();
  });
  try {
    expect(await aclAddress(fetch, `${server.url}x/`)).toEqual({
      status: "no-acl",
    });
  } finally {
    await server.close();
  }
});

test("read sends the accept header it is given", async () => {
  let accept = "";
  const server = await localServer((request, response) => {
    accept = request.headers.accept ?? "";
    response.writeHead(200, { "content-type": "text/turtle" });
    response.end("");
  });
  try {
    await read(fetch, `${server.url}r`, { accept: "text/turtle" });
    expect(accept).toBe("text/turtle");
  } finally {
    await server.close();
  }
});

test("aclAddress keeps a link whose anchor names the resource itself", async () => {
  const server = await localServer((_, response) => {
    response.writeHead(200, { link: '<.acl>; anchor="./"; rel="acl"' });
    response.end();
  });
  try {
    expect(await aclAddress(fetch, `${server.url}x/`)).toEqual({
      status: "ok",
      url: `${server.url}x/.acl`,
    });
  } finally {
    await server.close();
  }
});

// #137: a server that answers too slowly or too much must not make the
// caller hang or run out of memory. The limits are small here, so that
// the tests stay fast; the defaults are in `solidLimits`.
const small = { timeoutMs: 300, maxBytes: 1024 };

test("a server that never answers is unreachable after the time limit", async () => {
  const silent = await localServer(() => {
    // Takes the request and never answers.
  });
  try {
    const started = Date.now();
    expect(await read(globalThis.fetch, `${silent.url}a.txt`, small)).toEqual({
      status: "unreachable",
    });
    expect(
      await write(globalThis.fetch, `${silent.url}a.txt`, "x", {
        contentType: "text/plain",
        ...small,
      }),
    ).toEqual({ status: "unreachable" });
    expect(await remove(globalThis.fetch, `${silent.url}a.txt`, small)).toEqual(
      { status: "unreachable" },
    );
    expect(await list(globalThis.fetch, silent.url, small)).toEqual({
      status: "unreachable",
    });
    expect(await aclAddress(globalThis.fetch, silent.url, small)).toEqual({
      status: "unreachable",
    });
    expect(Date.now() - started).toBeLessThan(5 * 1000);
  } finally {
    await silent.close();
  }
});

test("a body that stops arriving is unreachable after the time limit", async () => {
  const slow = await localServer((_, response) => {
    response.writeHead(200, { "content-type": "text/turtle" });
    response.write("<a> <b> <c>");
    // Never ends the body.
  });
  try {
    expect(await read(globalThis.fetch, `${slow.url}a.ttl`, small)).toEqual({
      status: "unreachable",
    });
    expect(await list(globalThis.fetch, slow.url, small)).toEqual({
      status: "unreachable",
    });
  } finally {
    await slow.close();
  }
});

test("a body longer than the size limit is failed, never read in part", async () => {
  const endless = await localServer((_, response) => {
    response.writeHead(200, { "content-type": "text/turtle" });
    const chunk = "# filler\n".repeat(100);
    const send = () => {
      while (response.write(chunk));
      if (!response.destroyed) response.once("drain", send);
    };
    send();
  });
  try {
    expect(await read(globalThis.fetch, `${endless.url}a.ttl`, small)).toEqual({
      status: "failed",
      httpStatus: 200,
    });
    expect(await list(globalThis.fetch, endless.url, small)).toEqual({
      status: "failed",
      httpStatus: 200,
    });
  } finally {
    await endless.close();
  }
});

test("a body that announces more than the size limit is failed before it is read", async () => {
  const large = await localServer((_, response) => {
    response.writeHead(200, {
      "content-type": "text/plain",
      "content-length": String(small.maxBytes + 1),
    });
    // Sends no body: without the check of the announced length, the
    // read would wait and end as unreachable.
    response.flushHeaders();
  });
  try {
    expect(await read(globalThis.fetch, `${large.url}a.txt`, small)).toEqual({
      status: "failed",
      httpStatus: 200,
    });
  } finally {
    await large.close();
  }
});

test("a body of exactly the size limit is read in full", async () => {
  const exact = await localServer((_, response) => {
    response.writeHead(200, { "content-type": "text/plain" });
    response.end("y".repeat(small.maxBytes));
  });
  try {
    const result = await read(globalThis.fetch, `${exact.url}a.txt`, small);
    expect(result.status).toBe("ok");
    expect(result.status === "ok" && result.body.length).toBe(small.maxBytes);
  } finally {
    await exact.close();
  }
});

test("a body is measured in bytes, not in characters", async () => {
  const wide = await localServer((_, response) => {
    response.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    // 600 characters of two bytes each: 1200 bytes.
    response.end("é".repeat(600));
  });
  try {
    expect(await read(globalThis.fetch, `${wide.url}a.txt`, small)).toEqual({
      status: "failed",
      httpStatus: 200,
    });
  } finally {
    await wide.close();
  }
});

test("the default limits are the ones the specification names", () => {
  expect(solidLimits).toEqual({
    timeoutMs: 30_000,
    maxBytes: 10 * 1024 * 1024,
  });
});

test("a fetch that ignores the signal still ends at the time limit", async () => {
  // As the signed-in fetch while it signs in again: it does not look at
  // the signal until the sign-in is done.
  const deaf: typeof fetch = () => new Promise<Response>(() => {});
  const started = Date.now();
  expect(await read(deaf, "http://127.0.0.1:9/a.txt", small)).toEqual({
    status: "unreachable",
  });
  expect(Date.now() - started).toBeLessThan(5 * 1000);
});
