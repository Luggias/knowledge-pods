import {
  grantDirectoryUrl,
  itemContext,
  itemFileName,
  sourceListTurtle,
} from "@knowledge-pods/core";
import { describe, expect, it } from "vitest";
import { sharedWithMe } from "./shared.js";
import { ownPodOf } from "./sources.js";

const kp = "https://server.example/lukas/knowledge-pods/";
const own = ownPodOf("https://server.example/lukas/profile/card#me", kp);
const agent = `${kp}agents/default#id`;
const amelia = {
  owner: "https://other.example/amelia/profile/card#me",
  pod: "https://other.example/amelia/",
};
const jonas = {
  owner: "https://third.example/jonas/profile/card#me",
  pod: "https://third.example/jonas/",
};
const ameliaKp = `${amelia.pod}knowledge-pods/`;
const product = `${ameliaKp}memory/product/`;

function item(fields: Record<string, unknown>) {
  const identifier = `urn:uuid:${crypto.randomUUID()}`;
  return {
    identifier,
    body: JSON.stringify({
      "@context": itemContext,
      "@id": "",
      "@type": "MemoryItem",
      identifier,
      memoryType: "semantic",
      topic: "product",
      content: "Launch is in May.",
      tags: [],
      sensitivity: "low",
      confidence: 0.9,
      onwardSharing: "allowed",
      aboutOtherPerson: false,
      "prov:wasAttributedTo": amelia.owner,
      "prov:generatedAtTime": "2026-12-01T10:00:00Z",
      ...fields,
    }),
  };
}

// Pods that answer the documents given; a number is a status, and an
// address not given is 404.
function pods(documents: Record<string, string | number>): typeof fetch {
  return (input) => {
    const url = String(input instanceof Request ? input.url : input);
    const found = documents[url];
    if (found === undefined)
      return Promise.resolve(new Response("", { status: 404 }));
    if (typeof found === "number")
      return Promise.resolve(new Response("", { status: found }));
    const type =
      url.endsWith(".ttl") || url.endsWith("/")
        ? "text/turtle"
        : "application/ld+json";
    return Promise.resolve(
      new Response(found, { headers: { "content-type": type } }),
    );
  };
}

const container = (url: string, members: string[]) =>
  `<> <http://www.w3.org/ns/ldp#contains> ${members.map((m) => `<${m}>`).join(", ")} .`;

describe("sharedWithMe", () => {
  it("gives the valid items of the containers granted to the agent, per Pod", async () => {
    const old = item({ content: "Launch is in April." });
    const current = item({ supersedes: old.identifier });
    const withdrawn = item({ invalidatedAt: "2026-12-02T10:00:00Z" });
    const at = (i: { identifier: string }) =>
      `${product}${itemFileName(i.identifier)}`;
    const fetchFn = pods({
      [`${kp}settings/sources.ttl`]: sourceListTurtle([amelia]),
      [await grantDirectoryUrl(ameliaKp, agent)]:
        `<> <https://knowledge-pods.example/vocab#grantedContainer> <${product}> .`,
      [product]: container(product, [at(old), at(current), at(withdrawn)]),
      [at(old)]: old.body,
      [at(current)]: current.body,
      [at(withdrawn)]: withdrawn.body,
    });

    const shared = await sharedWithMe(fetchFn, kp, own, agent);
    expect(shared.status).toBe("ok");
    if (shared.status !== "ok") return;
    expect(shared.pods).toHaveLength(1);
    const [pod] = shared.pods;
    expect(pod).toMatchObject({ ...amelia, status: "ok" });
    if (pod?.status !== "ok") return;
    expect(pod.items.map((i) => i.item.identifier)).toEqual([
      current.identifier,
    ]);
    expect(pod.items[0]?.topic).toBe("product");
  });

  it("reads nothing from a Pod without a grant directory, and marks one that does not answer", async () => {
    const fetchFn = pods({
      [`${kp}settings/sources.ttl`]: sourceListTurtle([amelia, jonas]),
      [await grantDirectoryUrl(`${jonas.pod}knowledge-pods/`, agent)]: 503,
    });
    const shared = await sharedWithMe(fetchFn, kp, own, agent);
    expect(shared).toEqual({
      status: "ok",
      pods: [
        { ...amelia, status: "ok", items: [] },
        { ...jonas, status: "unreachable", reason: 503 },
      ],
    });
  });

  it("reads no Pod without a source list, and none from a list that is unusable", async () => {
    expect(await sharedWithMe(pods({}), kp, own, agent)).toEqual({
      status: "ok",
      pods: [],
    });
    expect(
      await sharedWithMe(
        pods({
          [`${kp}settings/sources.ttl`]: sourceListTurtle([
            { owner: amelia.owner, pod: own.pod },
          ]),
        }),
        kp,
        own,
        agent,
      ),
    ).toEqual({ status: "unusable" });
  });
});
