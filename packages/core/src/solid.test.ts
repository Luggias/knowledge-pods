// Solid access on a given fetch: read, conditional write, list
// (task 2.1; ADR-0009 for conditional writes, ADR-0027 for the fetch).
import { beforeAll, expect, inject, test } from "vitest";
import { signedIn } from "../../../test/signed-in.js";
import { list, read, write } from "./solid.js";

const base = inject("solidServerUrl");
const { owner, reader } = inject("solidAccounts");
let ownerFetch: typeof fetch;
let readerFetch: typeof fetch;

beforeAll(async () => {
  ownerFetch = (await signedIn(owner)).fetch;
  readerFetch = (await signedIn(reader)).fetch;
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

test("write with the current ETag succeeds and returns the new one", async () => {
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
