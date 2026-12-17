import { sourceListTurtle } from "@knowledge-pods/core";
import { describe, expect, it } from "vitest";
import { sourcesOf } from "./sources.js";

const kp = "https://server.example/lukas/knowledge-pods/";
const agent = `${kp}agents/default#id`;
const person = "https://server.example/lukas/profile/card#me";
const amelia = {
  owner: "https://other.example/amelia/profile/card#me",
  pod: "https://other.example/amelia/",
};
const agentDocument = `<${agent}> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${person}> .`;

// A Pod that answers the agent's document and the source list as given.
function pod(documents: Record<string, string | number>): typeof fetch {
  return (input) => {
    const url = String(input instanceof Request ? input.url : input);
    const found = documents[url];
    if (found === undefined)
      return Promise.resolve(new Response("", { status: 404 }));
    if (typeof found === "number")
      return Promise.resolve(new Response("", { status: found }));
    return Promise.resolve(
      new Response(found, { headers: { "content-type": "text/turtle" } }),
    );
  };
}

const agentUrl = `${kp}agents/default`;
const listUrl = `${kp}settings/sources.ttl`;

describe("sourcesOf", () => {
  it("gives the entries, with the owner the agent's document names", async () => {
    const result = await sourcesOf(
      pod({ [agentUrl]: agentDocument, [listUrl]: sourceListTurtle([amelia]) }),
      kp,
      agent,
    );
    expect(result).toEqual({
      others: [amelia],
      own: { webId: person, pod: "https://server.example/lukas/" },
      unusable: false,
    });
  });

  it("reads no Pod of others and warns nothing without a list", async () => {
    const result = await sourcesOf(
      pod({ [agentUrl]: agentDocument }),
      kp,
      agent,
    );
    expect(result.others).toEqual([]);
    expect(result.unusable).toBe(false);
  });

  it("finds a list unusable that names the owner", async () => {
    const result = await sourcesOf(
      pod({
        [agentUrl]: agentDocument,
        [listUrl]: sourceListTurtle([{ owner: person, pod: amelia.pod }]),
      }),
      kp,
      agent,
    );
    expect(result).toMatchObject({ others: [], unusable: true });
  });

  it("finds a list unusable that cannot be read", async () => {
    const result = await sourcesOf(
      pod({ [agentUrl]: agentDocument, [listUrl]: 500 }),
      kp,
      agent,
    );
    expect(result).toMatchObject({ others: [], unusable: true });
  });

  it("fails closed when the agent's document names no owner: a list with entries is unusable", async () => {
    const result = await sourcesOf(
      pod({ [listUrl]: sourceListTurtle([amelia]) }),
      kp,
      agent,
    );
    expect(result).toMatchObject({ others: [], unusable: true });
  });
});
