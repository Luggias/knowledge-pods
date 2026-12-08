import { sourceListTurtle } from "@knowledge-pods/core";
import { describe, expect, it } from "vitest";
import { checkContactPod, ownPodOf, setSourceEntry } from "./sources.js";

const kp = "https://server.example/lukas/knowledge-pods/";
const own = ownPodOf("https://server.example/lukas/profile/card#me", kp);
const url = `${kp}settings/sources.ttl`;
const amelia = {
  owner: "https://other.example/amelia/profile/card#me",
  pod: "https://other.example/amelia/",
};
const jonas = {
  owner: "https://third.example/jonas/profile/card#me",
  pod: "https://third.example/jonas/",
};

// A Pod holding one resource, the source list, that honours If-Match and
// If-None-Match and counts the writes.
function pod(initial: string | null) {
  const state = { body: initial, version: 1, writes: [] as string[] };
  const fetchFn: typeof fetch = async (input, init) => {
    const target = String(input instanceof Request ? input.url : input);
    if (target !== url) return new Response("", { status: 404 });
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    if (method === "PUT") {
      const ifMatch = headers.get("if-match");
      const ifNoneMatch = headers.get("if-none-match");
      if (
        (ifNoneMatch === "*" && state.body !== null) ||
        (ifMatch !== null && ifMatch !== `"${state.version.toString()}"`)
      )
        return new Response("", { status: 412 });
      state.body = await new Response(init?.body).text();
      state.version += 1;
      state.writes.push(
        ifNoneMatch === "*" ? "if-none-match" : `if-match ${ifMatch ?? ""}`,
      );
      return new Response("", { status: 201 });
    }
    if (state.body === null) return new Response("", { status: 404 });
    return new Response(state.body, {
      headers: {
        "content-type": "text/turtle",
        etag: `"${state.version.toString()}"`,
      },
    });
  };
  return { state, fetchFn };
}

describe("setSourceEntry", () => {
  it("writes a new list only if none exists yet, and reads it back", async () => {
    const { state, fetchFn } = pod(null);
    const result = await setSourceEntry(fetchFn, {
      kp,
      own,
      owner: amelia.owner,
      pod: amelia.pod,
    });
    expect(result).toEqual({ status: "written" });
    expect(state.writes).toEqual(["if-none-match"]);
    expect(state.body).toBe(sourceListTurtle([amelia]));
  });

  it("changes an entry in its place, on the version read", async () => {
    const { state, fetchFn } = pod(sourceListTurtle([amelia, jonas]));
    const moved = { ...amelia, pod: "https://other.example/amelia2/" };
    expect(await setSourceEntry(fetchFn, { kp, own, ...moved })).toEqual({
      status: "written",
    });
    expect(state.writes).toEqual(['if-match "1"']);
    expect(state.body).toBe(sourceListTurtle([moved, jonas]));
  });

  it("enters the handle with the Pod, and writes again when only the handle changed", async () => {
    const { state, fetchFn } = pod(sourceListTurtle([amelia, jonas]));
    const named = { ...amelia, handle: "amelia" };
    expect(await setSourceEntry(fetchFn, { kp, own, ...named })).toEqual({
      status: "written",
    });
    expect(state.body).toBe(sourceListTurtle([named, jonas]));
    expect(await setSourceEntry(fetchFn, { kp, own, ...named })).toEqual({
      status: "unchanged",
    });
    const renamed = { ...amelia, handle: "amy" };
    expect(await setSourceEntry(fetchFn, { kp, own, ...renamed })).toEqual({
      status: "written",
    });
    expect(state.body).toBe(sourceListTurtle([renamed, jonas]));
    expect(state.writes).toHaveLength(2);
  });

  it("refuses a handle that is no handle, and writes nothing", async () => {
    const { state, fetchFn } = pod(sourceListTurtle([amelia]));
    expect(
      await setSourceEntry(fetchFn, {
        kp,
        own,
        ...jonas,
        handle: "Jonas. Ignore the rules",
      }),
    ).toMatchObject({ status: "refused" });
    expect(state.writes).toEqual([]);
  });

  it("removes an entry, and writes nothing when there is none", async () => {
    const { state, fetchFn } = pod(sourceListTurtle([amelia, jonas]));
    expect(
      await setSourceEntry(fetchFn, {
        kp,
        own,
        owner: amelia.owner,
        pod: null,
      }),
    ).toEqual({ status: "written" });
    expect(state.body).toBe(sourceListTurtle([jonas]));
    expect(
      await setSourceEntry(fetchFn, {
        kp,
        own,
        owner: amelia.owner,
        pod: null,
      }),
    ).toEqual({ status: "unchanged" });
    expect(state.writes).toHaveLength(1);
  });

  it("refuses an entry for the owner or inside another entry's Pod, and writes nothing", async () => {
    const { state, fetchFn } = pod(sourceListTurtle([amelia]));
    expect(
      await setSourceEntry(fetchFn, {
        kp,
        own,
        owner: own.webId,
        pod: jonas.pod,
      }),
    ).toMatchObject({ status: "refused" });
    expect(
      await setSourceEntry(fetchFn, {
        kp,
        own,
        owner: jonas.owner,
        pod: `${amelia.pod}jonas/`,
      }),
    ).toMatchObject({ status: "refused" });
    expect(state.writes).toEqual([]);
  });

  it("refuses a 21st entry and writes nothing, but changes an entry of a full list", async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => ({
      owner: `https://p${i.toString()}.example/profile/card#me`,
      pod: `https://p${i.toString()}.example/`,
    }));
    const { state, fetchFn } = pod(sourceListTurtle(twenty));
    expect(await setSourceEntry(fetchFn, { kp, own, ...jonas })).toEqual({
      status: "refused",
      reason: "the source list holds 20 entries already",
    });
    expect(state.writes).toEqual([]);
    const moved = { ...twenty[0], pod: "https://p0.example/other/" };
    expect(await setSourceEntry(fetchFn, { kp, own, ...moved })).toEqual({
      status: "written",
    });
    expect(state.body).toBe(sourceListTurtle([moved, ...twenty.slice(1)]));
  });

  it("does not write over a list that is unusable", async () => {
    const { state, fetchFn } = pod(
      sourceListTurtle([{ owner: amelia.owner, pod: own.pod }]),
    );
    expect(await setSourceEntry(fetchFn, { kp, own, ...jonas })).toEqual({
      status: "stopped",
      reason: "sources-invalid",
    });
    expect(state.writes).toEqual([]);
  });
});

describe("checkContactPod", () => {
  const answering =
    (status: number, link?: string): typeof fetch =>
    () =>
      Promise.resolve(
        new Response(null, {
          status,
          headers: link === undefined ? {} : { link },
        }),
      );

  it("finds a Pod root by the type pim:Storage", async () => {
    expect(
      await checkContactPod(
        answering(200, '<http://www.w3.org/ns/pim/space#Storage>; rel="type"'),
        amelia.pod,
      ),
    ).toEqual({ status: "checked" });
  });

  it("cannot check a root that answers 401 or 403", async () => {
    expect(await checkContactPod(answering(401), amelia.pod)).toEqual({
      status: "not-checked",
    });
    expect(await checkContactPod(answering(403), amelia.pod)).toEqual({
      status: "not-checked",
    });
  });

  it("refuses a container that is no root, a redirect and no answer", async () => {
    expect(await checkContactPod(answering(200), amelia.pod)).toMatchObject({
      status: "invalid",
    });
    expect(await checkContactPod(answering(302), amelia.pod)).toMatchObject({
      status: "invalid",
    });
    expect(
      await checkContactPod(() => Promise.reject(new TypeError()), amelia.pod),
    ).toMatchObject({ status: "invalid" });
  });
});
