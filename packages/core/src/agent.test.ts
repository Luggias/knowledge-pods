// The person an agent acts for, read from the agent's own WebID
// document, not from a start value someone else may set (#203).
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { signedIn } from "../../../test/signed-in.js";
import { ownerOfAgent } from "./agent.js";

const base = inject("solidServerUrl");
const accounts = inject("solidAccounts");
const agents = inject("solidAgents");
type Session = Awaited<ReturnType<typeof signedIn>>;
let owner: Session;
let agent: Session;

beforeAll(async () => {
  owner = await signedIn(accounts.owner);
  agent = await signedIn(agents.owner);
});

afterAll(async () => {
  await owner.close();
  await agent.close();
});

// A document the owner writes, as an agent document would be.
async function document(body: string, contentType = "text/turtle") {
  const url = `${base}owner/core-test-${crypto.randomUUID()}/agent`;
  const response = await owner.fetch(url, {
    method: "PUT",
    headers: { "content-type": contentType },
    body,
  });
  await response.body?.cancel();
  expect(response.ok).toBe(true);
  return `${url}#id`;
}

const prov = "@prefix prov: <http://www.w3.org/ns/prov#> .";

test("the owner is the person the agent's document names", async () => {
  expect(await ownerOfAgent(agent.fetch, agents.owner.webId)).toBe(
    accounts.owner.webId,
  );
});

test("a document that names two persons names no owner", async () => {
  const id = await document(
    `${prov}\n<#id> prov:actedOnBehalfOf <${accounts.owner.webId}>, <${accounts.reader.webId}> .`,
  );
  expect(await ownerOfAgent(owner.fetch, id)).toBeUndefined();
});

test("a document that names nobody, or names a person for another subject, names no owner", async () => {
  const none = await document(`${prov}\n<#id> a prov:SoftwareAgent .`);
  expect(await ownerOfAgent(owner.fetch, none)).toBeUndefined();
  const other = await document(
    `${prov}\n<#other> prov:actedOnBehalfOf <${accounts.owner.webId}> .`,
  );
  expect(await ownerOfAgent(owner.fetch, other)).toBeUndefined();
});

test("a document that cannot be read, or is no Turtle, names no owner", async () => {
  expect(
    await ownerOfAgent(
      owner.fetch,
      `${base}owner/no-such-${crypto.randomUUID()}#id`,
    ),
  ).toBeUndefined();
  const text = await document("not turtle at all <", "text/plain");
  expect(await ownerOfAgent(owner.fetch, text)).toBeUndefined();
  expect(await ownerOfAgent(owner.fetch, "not a WebID")).toBeUndefined();
});

test("an owner that is no WebID as the URL parser writes it is no owner", async () => {
  const id = await document(
    `${prov}\n<#id> prov:actedOnBehalfOf <mailto:owner@example.org> .`,
  );
  expect(await ownerOfAgent(owner.fetch, id)).toBeUndefined();
});

// Answers no Solid server gives in the tests: a stub fetch.
const answering =
  (response: () => Response): typeof fetch =>
  () =>
    Promise.resolve(response());
const agentId = "https://pod.example/kp/knowledge-pods/agents/default#id";
const named = `${prov}\n<#id> prov:actedOnBehalfOf <https://pod.example/kp/profile/card#me> .`;

test("a redirect, a network failure or Turtle under another type names no owner", async () => {
  const redirect = answering(
    () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://elsewhere.example/agent" },
      }),
  );
  expect(await ownerOfAgent(redirect, agentId)).toBeUndefined();
  const failing: typeof fetch = () =>
    Promise.reject(new TypeError("fetch failed"));
  expect(await ownerOfAgent(failing, agentId)).toBeUndefined();
  const plain = answering(
    () => new Response(named, { headers: { "content-type": "text/plain" } }),
  );
  expect(await ownerOfAgent(plain, agentId)).toBeUndefined();
  // The same document as Turtle does name the owner.
  const turtle = answering(
    () => new Response(named, { headers: { "content-type": "text/turtle" } }),
  );
  expect(await ownerOfAgent(turtle, agentId)).toBe(
    "https://pod.example/kp/profile/card#me",
  );
});
