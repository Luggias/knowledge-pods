// Reading a grant directory (task 4.3; specification 1.2, "Grant
// directories"; ADR-0004): its address, derived from an agent's WebID,
// and the topic containers it names. In core, so that the owner tool
// that writes it and the reader's recall (task 4.4) use one rule.
import { expect, test } from "vitest";
import {
  grantDirectoryUrl,
  isGrantedContainer,
  readGrantDirectory,
} from "./grants.js";

const kp = "https://pod.example/julia/knowledge-pods/";
const agent = "https://server.example/amelia/knowledge-pods/agents/default#id";

const turtle = (body: string) =>
  new Response(body, {
    status: 200,
    headers: { "content-type": "text/turtle", etag: '"v1"' },
  });
const answering =
  (response: () => Response): typeof fetch =>
  () =>
    Promise.resolve(response());

test("the address of a grant directory is the SHA-256 of the agent's WebID", async () => {
  // Computed apart from the code, with shasum -a 256.
  expect(await grantDirectoryUrl(kp, agent)).toBe(
    `${kp}grants/ca9d294a22450d8d2049b2af66cde9f58a5b11c77851fc8b089b504750a70492.ttl`,
  );
});

test.each([
  ["a host in capitals", "https://Server.example/amelia/agents/default#id"],
  ["a default port", "https://server.example:443/amelia/agents/default#id"],
  ["no http address", "urn:uuid:5f0c9b1e-7a24-4d83-b6f1-2e8a4c7d9035"],
])(
  "a WebID with %s is refused, so that one agent never has two names",
  async (_, other) => {
    await expect(grantDirectoryUrl(kp, other)).rejects.toThrow(TypeError);
  },
);

test.each([
  ["a bare question mark", `${kp}?`],
  ["a bare hash", `${kp}#`],
  ["user info", "https://me@pod.example/julia/knowledge-pods/"],
  ["another last segment", "https://pod.example/julia/other/"],
])("an app folder with %s is refused", async (_, folder) => {
  await expect(grantDirectoryUrl(folder, agent)).rejects.toThrow(TypeError);
});

test("a directory is read with its version", async () => {
  const read = await readGrantDirectory(
    answering(() =>
      turtle(
        `<> <https://knowledge-pods.example/vocab#grantedContainer> <${kp}memory/food/> .`,
      ),
    ),
    kp,
    agent,
  );
  expect(read).toEqual({
    status: "ok",
    containers: [`${kp}memory/food/`],
    ignored: 0,
    etag: '"v1"',
  });
});

test("a missing directory is none: the agent reads nothing in this Pod", async () => {
  expect(
    await readGrantDirectory(
      answering(() => new Response(null, { status: 404 })),
      kp,
      agent,
    ),
  ).toEqual({ status: "none" });
});

test("only topic containers of this app folder, named by the directory itself, are read", async () => {
  const url = await grantDirectoryUrl(kp, agent);
  const read = await readGrantDirectory(
    answering(() =>
      turtle(
        [
          "@prefix kp: <https://knowledge-pods.example/vocab#> .",
          `<> kp:grantedContainer <${kp}memory/food/>, <${kp}memory/food/>, "text", [],`,
          "  <https://elsewhere.example/x/knowledge-pods/memory/food/>,",
          `  <${kp}memory/private/>, <${kp}memory/food/item.jsonld>,`,
          `  <${kp}settings/>, <${kp}memory/Food/> .`,
          `<${url}#other> kp:grantedContainer <${kp}memory/work/> .`,
        ].join("\n"),
      ),
    ),
    kp,
    agent,
  );
  expect(read.status === "ok" && read.containers).toEqual([
    `${kp}memory/food/`,
  ]);
  // The owner sees that the stored document names more (task 5.1): the
  // foreign address, private/, the item, settings/ and Food/.
  expect(read.status === "ok" && read.ignored).toBe(5);
});

test("signed in as a reader, 403 means no grant, as specification 1.2 says", async () => {
  const forbidden = answering(() => new Response(null, { status: 403 }));
  expect(
    await readGrantDirectory(forbidden, kp, agent, { asReader: true }),
  ).toEqual({ status: "none" });
  // For the owner, 403 stays what it is: the owner may read every one.
  expect(await readGrantDirectory(forbidden, kp, agent)).toEqual({
    status: "forbidden",
  });
});

test("whether an address is a topic container depends on a valid app folder", () => {
  expect(isGrantedContainer(kp, `${kp}memory/food/`)).toBe(true);
  expect(() => isGrantedContainer("", "memory/food/")).toThrow(TypeError);
  expect(() => isGrantedContainer(`${kp}?`, `${kp}?memory/food/`)).toThrow(
    TypeError,
  );
});

test("a directory that is no Turtle is a failed read, not an empty one", async () => {
  expect(
    await readGrantDirectory(
      answering(() => turtle("<<< no turtle")),
      kp,
      agent,
    ),
  ).toEqual({ status: "failed", httpStatus: 200 });
});
