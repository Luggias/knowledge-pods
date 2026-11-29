// The ACL of a topic with readers (task 4.2; specification 1.2, "Topic
// containers and their ACL"; ADR-0003, ADR-0005, ADR-0006): the owner
// with control, the owner's agents reading and writing, and every
// individual reader, person and agent, reading only.
import { Parser } from "n3";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { signedIn } from "../../../test/signed-in.js";
import {
  editTopicAcl,
  readTopicAcl,
  topicAcl,
  writeTopicAcl,
  type TopicAccess,
} from "./topic-acl.js";

const base = inject("solidServerUrl");
const accounts = inject("solidAccounts");
const agents = inject("solidAgents");
type Session = Awaited<ReturnType<typeof signedIn>>;
const sessions: Record<string, Session> = {};

beforeAll(async () => {
  sessions.owner = await signedIn(accounts.owner);
  sessions.ownerAgent = await signedIn(agents.owner);
  sessions.reader = await signedIn(accounts.reader);
  sessions.readerAgent = await signedIn(agents.reader);
  sessions.member = await signedIn(accounts.member);
});

afterAll(async () => {
  for (const session of Object.values(sessions)) await session.close();
});

// A topic container of its own per test, in the owner's app folder,
// with one item in it; it inherits the owner's rights until it has an
// ACL of its own.
async function topic(): Promise<string> {
  const url = `${base}owner/knowledge-pods/memory/t-${crypto.randomUUID()}/`;
  const response = await sessions.owner.fetch(`${url}item.txt`, {
    method: "PUT",
    headers: { "content-type": "text/plain" },
    body: "an item",
  });
  expect(response.status).toBe(201);
  return url;
}

const access = (readers: string[]): TopicAccess => ({
  owner: accounts.owner.webId,
  agents: [agents.owner.webId],
  readers,
});

const status = async (
  session: Session | null,
  url: string,
  init?: RequestInit,
) => {
  const response = await (session?.fetch ?? fetch)(url, init);
  await response.body?.cancel();
  return response.status;
};

test("the reader and the reader's default agent read the topic; a WebID not entered is refused", async () => {
  const url = await topic();
  const result = await writeTopicAcl(
    sessions.owner.fetch,
    url,
    access([accounts.reader.webId, agents.reader.webId]),
    { basedOn: "none" },
  );
  expect(result).toEqual({ status: "written" });
  expect(await status(sessions.reader, `${url}item.txt`)).toBe(200);
  expect(await status(sessions.readerAgent, `${url}item.txt`)).toBe(200);
  expect(await status(sessions.member, `${url}item.txt`)).toBe(403);
  expect(await status(null, `${url}item.txt`)).toBe(401);
});

test("a reader only reads: neither the person nor the agent writes or reads the ACL", async () => {
  const url = await topic();
  await writeTopicAcl(
    sessions.owner.fetch,
    url,
    access([accounts.reader.webId, agents.reader.webId]),
    { basedOn: "none" },
  );
  const put = {
    method: "PUT",
    body: "x",
    headers: { "content-type": "text/plain" },
  };
  for (const reader of [sessions.reader, sessions.readerAgent]) {
    expect(await status(reader, `${url}other.txt`, put)).toBe(403);
    expect(await status(reader, `${url}.acl`)).toBe(403);
  }
});

test("the owner keeps control; the owner's agents read and write but hold no control", async () => {
  const url = await topic();
  await writeTopicAcl(
    sessions.owner.fetch,
    url,
    access([accounts.reader.webId]),
    {
      basedOn: "none",
    },
  );
  const put = {
    method: "PUT",
    body: "x",
    headers: { "content-type": "text/plain" },
  };
  expect(await status(sessions.owner, `${url}.acl`)).toBe(200);
  expect(await status(sessions.ownerAgent, `${url}item.txt`)).toBe(200);
  expect(await status(sessions.ownerAgent, `${url}new.txt`, put)).toBe(201);
  expect(await status(sessions.ownerAgent, `${url}.acl`)).toBe(403);
});

test("the ACL has the blocks of specification 1.2 in order", async () => {
  const topicUrl = `${base}owner/knowledge-pods/memory/example/`;
  const aclUrl = `${topicUrl}.acl`;
  const withReaders = await topicAcl(
    access([accounts.reader.webId]),
    topicUrl,
    aclUrl,
  );
  const owner = withReaders.indexOf("#owner>");
  const ownAgents = withReaders.indexOf("#agents>");
  const individual = withReaders.indexOf("#individual>");
  expect(owner).toBeGreaterThanOrEqual(0);
  expect(ownAgents).toBeGreaterThan(owner);
  expect(individual).toBeGreaterThan(ownAgents);
  expect(withReaders).not.toContain("seeAlso");
  expect(withReaders).toContain("<./>");
});

// Specification 1.2: a topic without readers has no ACL of its own and
// inherits memory/.acl; removing its last reader deletes the ACL.
test("a topic without readers gets no ACL of its own", async () => {
  const url = await topic();
  await expect(topicAcl(access([]), url, `${url}.acl`)).rejects.toThrow(
    TypeError,
  );
  await expect(
    writeTopicAcl(sessions.owner.fetch, url, access([]), { basedOn: "none" }),
  ).rejects.toThrow(TypeError);
});

test("a write based on an outdated version writes nothing and says so", async () => {
  const url = await topic();
  await writeTopicAcl(
    sessions.owner.fetch,
    url,
    access([accounts.reader.webId]),
    {
      basedOn: "none",
    },
  );
  const first = await readTopicAcl(sessions.owner.fetch, url);
  if (first.status !== "ok" || first.etag === null)
    throw new Error(`no version to base a write on: ${JSON.stringify(first)}`);
  const etag = first.etag;
  // Another device changes the ACL in between.
  expect(
    await writeTopicAcl(
      sessions.owner.fetch,
      url,
      access([accounts.member.webId]),
      { basedOn: { etag } },
    ),
  ).toEqual({ status: "written" });
  const stale = await writeTopicAcl(
    sessions.owner.fetch,
    url,
    access([accounts.reader.webId, agents.reader.webId]),
    { basedOn: { etag } },
  );
  expect(stale).toEqual({ status: "changed-elsewhere" });
  expect(await status(sessions.readerAgent, `${url}item.txt`)).toBe(403);
});

test("an ACL meant to be new is not written over one that exists", async () => {
  const url = await topic();
  await writeTopicAcl(
    sessions.owner.fetch,
    url,
    access([accounts.member.webId]),
    {
      basedOn: "none",
    },
  );
  const again = await writeTopicAcl(
    sessions.owner.fetch,
    url,
    access([agents.reader.webId]),
    { basedOn: "none" },
  );
  expect(again).toEqual({ status: "changed-elsewhere" });
  expect(await status(sessions.readerAgent, `${url}item.txt`)).toBe(403);
});

test("readTopicAcl tells a topic without an ACL of its own", async () => {
  const url = await topic();
  expect(await readTopicAcl(sessions.owner.fetch, url)).toEqual({
    status: "none",
  });
});

test("a WebID that is no http or https address is thrown before anything is written", async () => {
  const url = await topic();
  await expect(
    writeTopicAcl(sessions.owner.fetch, url, access(["urn:example:reader"]), {
      basedOn: "none",
    }),
  ).rejects.toThrow(TypeError);
  expect(await readTopicAcl(sessions.owner.fetch, url)).toEqual({
    status: "none",
  });
});

// Security review of the branch: the topic address goes into the ACL,
// so it is normalised once and must name a container (spec 1.2).
test("a topic address with characters that end an IRI cannot add a block", async () => {
  const url = await topic();
  // Without "#", which would start a fragment and cut the address; the
  // address ends with "/". Characters Turtle forbids in an IRI are
  // refused outright, so the crafted text never reaches the ACL.
  for (const crafted of [
    `${url}> . <urn:injected> <urn:grants> <urn:everyone> . <x/`,
    `${url}x/#> . <urn:a> <urn:b> <urn:c`,
  ]) {
    await expect(
      topicAcl(access([accounts.member.webId]), crafted, `${url}.acl`),
    ).rejects.toThrow(TypeError);
  }
  // An address the URL parser accepts gives only the three blocks, with
  // the terms of an authorization.
  const quads = new Parser({ baseIRI: `${url}.acl` }).parse(
    await topicAcl(access([accounts.member.webId]), url, `${url}.acl`),
  );
  expect(new Set(quads.map((q) => q.subject.value))).toEqual(
    new Set([`${url}.acl#owner`, `${url}.acl#agents`, `${url}.acl#individual`]),
  );
  for (const q of quads)
    expect(q.predicate.value).toMatch(
      /^http:\/\/www\.w3\.org\/(ns\/auth\/acl#|1999\/02\/22-rdf-syntax-ns#type$)/,
    );
});

test("a topic address that is no container is thrown before anything is written", async () => {
  const url = await topic();
  await expect(
    writeTopicAcl(
      sessions.owner.fetch,
      `${url}item.txt`,
      access([accounts.member.webId]),
      {
        basedOn: "none",
      },
    ),
  ).rejects.toThrow(TypeError);
});

test("a topic address written with dot segments governs the address it names", async () => {
  const url = await topic();
  const name = url.split("/").at(-2) ?? "";
  const roundabout = url.replace(`${name}/`, `x/../${name}/`);
  const result = await writeTopicAcl(
    sessions.owner.fetch,
    roundabout,
    access([agents.reader.webId]),
    { basedOn: "none" },
  );
  expect(result).toEqual({ status: "written" });
  expect(await status(sessions.readerAgent, `${url}item.txt`)).toBe(200);
});

// Code review of the branch: what happens after the write succeeded.
test("a write based on a version does not bring back an ACL deleted since", async () => {
  const url = await topic();
  await writeTopicAcl(
    sessions.owner.fetch,
    url,
    access([accounts.reader.webId]),
    {
      basedOn: "none",
    },
  );
  const first = await readTopicAcl(sessions.owner.fetch, url);
  if (first.status !== "ok" || first.etag === null)
    throw new Error(`no version to base a write on: ${JSON.stringify(first)}`);
  // Another device removes the last reader, which deletes the ACL.
  expect(await status(sessions.owner, `${url}.acl`, { method: "DELETE" })).toBe(
    205,
  );
  const stale = await writeTopicAcl(
    sessions.owner.fetch,
    url,
    access([accounts.reader.webId, agents.reader.webId]),
    { basedOn: { etag: first.etag } },
  );
  expect(stale).toEqual({ status: "changed-elsewhere" });
  expect(await readTopicAcl(sessions.owner.fetch, url)).toEqual({
    status: "none",
  });
});

// A fetch that answers the read-back of the ACL itself, after the write.
function readBackAnswers(answer: () => Response): typeof fetch {
  let written = false;
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? "GET";
    if (method === "PUT" && url.endsWith(".acl")) written = true;
    else if (written && method === "GET" && url.endsWith(".acl"))
      return answer();
    return sessions.owner.fetch(input, init);
  };
}

test("a read-back refused after the write is reported as not confirmed, not as nothing written", async () => {
  const url = await topic();
  const result = await writeTopicAcl(
    readBackAnswers(() => new Response(null, { status: 403 })),
    url,
    access([agents.reader.webId]),
    { basedOn: "none" },
  );
  expect(result).toEqual({ status: "not-confirmed" });
  expect(await status(sessions.readerAgent, `${url}item.txt`)).toBe(200);
});

test("a read-back that is no Turtle is reported as not confirmed, not thrown", async () => {
  const url = await topic();
  const result = await writeTopicAcl(
    readBackAnswers(
      () =>
        new Response("<html>a proxy page</html>", {
          headers: { "content-type": "text/html" },
        }),
    ),
    url,
    access([agents.reader.webId]),
    { basedOn: "none" },
  );
  expect(result).toEqual({ status: "not-confirmed" });
});

// Review round 2.
test("a write whose answer is lost is not confirmed, not reported as nothing written", async () => {
  const url = await topic();
  const lostAnswer: typeof fetch = async (input, init) => {
    const response = await sessions.owner.fetch(input, init);
    if ((init?.method ?? "GET") === "PUT") {
      await response.body?.cancel();
      throw new TypeError("fetch failed", {
        cause: new Error("socket hang up"),
      });
    }
    return response;
  };
  const result = await writeTopicAcl(
    lostAnswer,
    url,
    access([agents.reader.webId]),
    {
      basedOn: "none",
    },
  );
  expect(result).toEqual({ status: "not-confirmed" });
  expect(await status(sessions.readerAgent, `${url}item.txt`)).toBe(200);
});

test("a WebID is written exactly as entered or thrown, never changed", async () => {
  const url = await topic();
  for (const changed of [
    "https://Reader.example/profile/card#me",
    "https://reader.example:443/profile/card#me",
    "https://reader.example",
  ]) {
    await expect(
      writeTopicAcl(sessions.owner.fetch, url, access([changed]), {
        basedOn: "none",
      }),
      changed,
    ).rejects.toThrow(TypeError);
  }
});

test("a character Turtle forbids in an address is thrown", async () => {
  const url = await topic();
  await expect(
    writeTopicAcl(
      sessions.owner.fetch,
      url,
      access(["https://reader.example/p|q/card#me"]),
      { basedOn: "none" },
    ),
  ).rejects.toThrow(TypeError);
  await expect(
    writeTopicAcl(
      sessions.owner.fetch,
      `${url}a|b/`,
      access([agents.reader.webId]),
      {
        basedOn: "none",
      },
    ),
  ).rejects.toThrow(TypeError);
});

test("only a topic container directly in memory/ takes an ACL, never memory/, private/ or the Pod", async () => {
  for (const notTopic of [
    `${base}owner/knowledge-pods/memory/`,
    `${base}owner/knowledge-pods/memory/private/`,
    `${base}owner/`,
    `${base}owner/knowledge-pods/memory/a/b/`,
    `${base}owner/knowledge-pods/memory/Upper/`,
    `${base}owner/knowledge-pods/memory/private/knowledge-pods/memory/x/`,
    `${base}owner/knowledge-pods/memory/a/knowledge-pods/memory/x/`,
  ]) {
    await expect(
      writeTopicAcl(
        sessions.owner.fetch,
        notTopic,
        access([agents.reader.webId]),
        {
          basedOn: "none",
        },
      ),
      notTopic,
    ).rejects.toThrow(TypeError);
  }
});

test("the owner is never among the agents or readers, so no agent gets control", async () => {
  const url = await topic();
  await expect(
    writeTopicAcl(
      sessions.owner.fetch,
      url,
      {
        owner: agents.owner.webId,
        agents: [agents.owner.webId],
        readers: [agents.reader.webId],
      },
      { basedOn: "none" },
    ),
  ).rejects.toThrow(TypeError);
});

test("an empty list of readers is thrown before any request", async () => {
  let requests = 0;
  const counting: typeof fetch = async (input, init) => {
    requests++;
    return sessions.owner.fetch(input, init);
  };
  await expect(
    writeTopicAcl(counting, await topic(), access([]), { basedOn: "none" }),
  ).rejects.toThrow(TypeError);
  expect(requests).toBe(0);
});

test("readTopicAcl asks for Turtle and refuses an ACL that is no Turtle", async () => {
  const url = await topic();
  await writeTopicAcl(
    sessions.owner.fetch,
    url,
    access([agents.reader.webId]),
    {
      basedOn: "none",
    },
  );
  const accepts: string[] = [];
  const recording: typeof fetch = async (input, init) => {
    accepts.push(new Headers(init?.headers).get("accept") ?? "");
    return sessions.owner.fetch(input, init);
  };
  const result = await readTopicAcl(recording, url);
  expect(result.status).toBe("ok");
  expect(accepts.at(-1)).toBe("text/turtle");
  const jsonLd: typeof fetch = async (input, init) => {
    const response = await sessions.owner.fetch(input, init);
    if ((init?.method ?? "GET") !== "GET") return response;
    await response.body?.cancel();
    return new Response("{}", {
      headers: { "content-type": "application/ld+json", etag: '"1"' },
    });
  };
  expect((await readTopicAcl(jsonLd, url)).status).toBe("not-turtle");
});

// Review round 3: the server names the ACL, but only one directly in the
// topic container is the topic's own (not memory/.acl, for example).
test("an ACL the server names outside the topic container is not written", async () => {
  const url = await topic();
  const elsewhere: typeof fetch = async (input, init) => {
    const response = await sessions.owner.fetch(input, init);
    if (init?.method !== "HEAD") return response;
    return new Response(null, {
      status: 200,
      headers: { link: '<../.acl>; rel="acl"' },
    });
  };
  expect(
    await writeTopicAcl(elsewhere, url, access([agents.reader.webId]), {
      basedOn: "none",
    }),
  ).toEqual({ status: "no-acl" });
  expect(await readTopicAcl(elsewhere, url)).toEqual({ status: "no-acl" });
  expect(await readTopicAcl(sessions.owner.fetch, url)).toEqual({
    status: "none",
  });
});

test("an edit never takes the owner out of the ACL, and writes nothing then", async () => {
  const url = await topic();
  await writeTopicAcl(
    sessions.owner.fetch,
    url,
    access([agents.reader.webId]),
    {
      basedOn: "none",
    },
  );
  const current = await readTopicAcl(sessions.owner.fetch, url);
  if (current.status !== "ok" || current.etag === null)
    throw new Error(`no version: ${JSON.stringify(current)}`);
  // Refused as a stop, not thrown, so that a run of the owner tool goes
  // on with its other grants; compared in the normal form of a WebID.
  expect(
    await editTopicAcl(
      sessions.owner.fetch,
      url,
      {
        owner: accounts.owner.webId,
        add: [],
        remove: [
          accounts.owner.webId.replace(/^https?:\/\/[^/]+/, (o) =>
            o.toUpperCase(),
          ),
        ],
      },
      { basedOn: { etag: current.etag } },
    ),
  ).toEqual({ status: "removes-owner" });
  expect(await status(sessions.owner, `${url}.acl`)).toBe(200);
  expect(await status(sessions.readerAgent, `${url}item.txt`)).toBe(200);
});
