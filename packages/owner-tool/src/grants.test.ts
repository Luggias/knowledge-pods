// Grant directories (task 4.3; specification 1.2, "Grant directories";
// ADR-0004): one document per agent entered as a reader, in the owner's
// Pod, naming the containers granted to that agent, readable only by the
// owner, that agent and the person it belongs to.
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { signedIn } from "../../../test/signed-in.js";
import { grantDirectoryUrl, readGrantDirectory } from "@knowledge-pods/core";
import { writeGrantDirectory } from "./grants.js";
import { setUpPod } from "./pod-setup.js";

const base = inject("solidServerUrl");
const accounts = inject("solidAccounts");
const agents = inject("solidAgents");
type Session = Awaited<ReturnType<typeof signedIn>>;
const sessions: Record<string, Session> = {};

beforeAll(async () => {
  sessions.owner = await signedIn(accounts.owner);
  sessions.reader = await signedIn(accounts.reader);
  sessions.readerAgent = await signedIn(agents.reader);
  sessions.member = await signedIn(accounts.member);
});

afterAll(async () => {
  for (const session of Object.values(sessions)) await session.close();
});

// A Pod set up in the layout of specification 1.2, of its own per test.
async function appFolder(): Promise<string> {
  const pod = `${base}owner/gd-${crypto.randomUUID()}/`;
  const result = await setUpPod(sessions.owner.fetch, {
    pod,
    owner: accounts.owner.webId,
  });
  expect(result.status).toBe("set-up");
  return `${pod}knowledge-pods/`;
}

const status = async (session: Session | null, url: string) => {
  const response = await (session?.fetch ?? fetch)(url);
  await response.body?.cancel();
  return response.status;
};

const reader = {
  agent: agents.reader.webId,
  person: accounts.reader.webId,
};

test("written, the directory names the containers and only its agent and person read it", async () => {
  const kp = await appFolder();
  const containers = [`${kp}memory/food/`, `${kp}memory/work/`];

  expect(
    await writeGrantDirectory(sessions.owner.fetch, {
      kp,
      owner: accounts.owner.webId,
      ...reader,
      containers,
      basedOn: "none",
    }),
  ).toEqual({ status: "written" });

  const url = await grantDirectoryUrl(kp, reader.agent);
  expect(await status(sessions.readerAgent, url)).toBe(200);
  expect(await status(sessions.reader, url)).toBe(200);
  expect(await status(sessions.member, url)).toBe(403);
  expect(await status(null, url)).toBe(401);

  const read = await readGrantDirectory(sessions.owner.fetch, kp, reader.agent);
  expect(read.status).toBe("ok");
  if (read.status === "ok") expect(read.containers.sort()).toEqual(containers);
});

test("a write on an outdated version changes nothing", async () => {
  const kp = await appFolder();
  const options = {
    kp,
    owner: accounts.owner.webId,
    ...reader,
    containers: [`${kp}memory/food/`],
  };
  await writeGrantDirectory(sessions.owner.fetch, {
    ...options,
    basedOn: "none",
  });
  const first = await readGrantDirectory(
    sessions.owner.fetch,
    kp,
    reader.agent,
  );
  if (first.status !== "ok" || first.etag === null)
    throw new Error("no version");
  expect(
    await writeGrantDirectory(sessions.owner.fetch, {
      ...options,
      containers: [`${kp}memory/food/`, `${kp}memory/work/`],
      basedOn: { etag: first.etag },
    }),
  ).toEqual({ status: "written" });

  const sent: string[] = [];
  const recording: typeof fetch = (input, init) => {
    if (init?.method !== undefined && init.method !== "GET")
      sent.push(`${init.method} ${target(input)}`);
    return sessions.owner.fetch(input, init);
  };
  for (const containers of [[], [`${kp}memory/other/`]])
    expect(
      await writeGrantDirectory(recording, {
        ...options,
        containers,
        basedOn: { etag: first.etag },
      }),
    ).toEqual({ status: "changed-elsewhere" });
  expect(sent.filter((s) => !s.startsWith("HEAD"))).toEqual([]);
  const now = await readGrantDirectory(sessions.owner.fetch, kp, reader.agent);
  expect(now.status === "ok" && now.containers.length).toBe(2);
});

test("a new directory is written before its ACL, so it starts owner-only", async () => {
  const kp = await appFolder();
  const url = await grantDirectoryUrl(kp, reader.agent);
  const puts: string[] = [];
  const recording: typeof fetch = (input, init) => {
    if (init?.method === "PUT") puts.push(target(input));
    return sessions.owner.fetch(input, init);
  };
  expect(
    await writeGrantDirectory(recording, {
      kp,
      owner: accounts.owner.webId,
      ...reader,
      containers: [`${kp}memory/food/`],
      basedOn: "none",
    }),
  ).toEqual({ status: "written" });
  expect(puts).toEqual([url, `${url}.acl`]);
});

test("a directory with no container left is deleted, and then answers as any other", async () => {
  const kp = await appFolder();
  const options = { kp, owner: accounts.owner.webId, ...reader };
  await writeGrantDirectory(sessions.owner.fetch, {
    ...options,
    containers: [`${kp}memory/food/`],
    basedOn: "none",
  });
  const read = await readGrantDirectory(sessions.owner.fetch, kp, reader.agent);
  if (read.status !== "ok" || read.etag === null) throw new Error("no version");

  expect(
    await writeGrantDirectory(sessions.owner.fetch, {
      ...options,
      containers: [],
      basedOn: { etag: read.etag },
    }),
  ).toEqual({ status: "deleted" });

  const url = await grantDirectoryUrl(kp, reader.agent);
  expect(
    await readGrantDirectory(sessions.owner.fetch, kp, reader.agent),
  ).toEqual({ status: "none" });
  // Specification 1.2: an agent without grants gets 403 signed in,
  // which the reader reads as no grant.
  expect(await status(sessions.readerAgent, url)).toBe(403);
  expect(
    await readGrantDirectory(sessions.readerAgent.fetch, kp, reader.agent, {
      asReader: true,
    }),
  ).toEqual({ status: "none" });
});

test.each([
  [
    "a container of another Pod",
    "https://elsewhere.example/x/knowledge-pods/memory/food/",
  ],
  ["the private container", "private"],
  ["a document, not a container", "memory/food/item.jsonld"],
  ["an address outside memory/", "settings/"],
  ["memory/ itself", "memory/"],
  ["a container without its slash", "memory/food"],
  ["a container below a topic", "memory/food/sub/"],
  ["a topic in capitals", "memory/Food/"],
  ["a container with a query", "memory/food/?x"],
  ["a container with a fragment", "memory/food/#x"],
  ["a dot segment", "memory/../settings/"],
])(
  "a directory naming %s is refused before anything is written",
  async (_, container) => {
    const kp = "https://pod.example/julia/knowledge-pods/";
    let sent = false;
    const spy: typeof fetch = () => {
      sent = true;
      return Promise.reject(new Error("not expected"));
    };
    const address = container.startsWith("https://")
      ? container
      : container === "private"
        ? `${kp}memory/private/`
        : `${kp}${container}`;
    await expect(
      writeGrantDirectory(spy, {
        kp,
        owner: "https://pod.example/julia/profile/card#me",
        ...reader,
        containers: [address],
        basedOn: "none",
      }),
    ).rejects.toThrow(TypeError);
    expect(sent).toBe(false);
  },
);

test("the agent and its person read the directory with their own sign-in; others are refused", async () => {
  const kp = await appFolder();
  await writeGrantDirectory(sessions.owner.fetch, {
    kp,
    owner: accounts.owner.webId,
    ...reader,
    containers: [`${kp}memory/food/`],
    basedOn: "none",
  });

  for (const session of [sessions.readerAgent, sessions.reader]) {
    const read = await readGrantDirectory(session.fetch, kp, reader.agent);
    expect(read.status === "ok" && read.containers).toEqual([
      `${kp}memory/food/`,
    ]);
  }
  expect(
    await readGrantDirectory(sessions.member.fetch, kp, reader.agent),
  ).toEqual({ status: "forbidden" });
  expect(await readGrantDirectory(fetch, kp, reader.agent)).toEqual({
    status: "unauthorized",
  });
});

test("deleting with no version read, while a directory exists, changes nothing", async () => {
  const kp = await appFolder();
  const options = { kp, owner: accounts.owner.webId, ...reader };
  await writeGrantDirectory(sessions.owner.fetch, {
    ...options,
    containers: [`${kp}memory/food/`],
    basedOn: "none",
  });

  expect(
    await writeGrantDirectory(sessions.owner.fetch, {
      ...options,
      containers: [],
      basedOn: "none",
    }),
  ).toEqual({ status: "changed-elsewhere" });
  const now = await readGrantDirectory(sessions.owner.fetch, kp, reader.agent);
  expect(now.status === "ok" && now.containers.length).toBe(1);
});

test("on a rewrite the ACL is put right before the document, so a wrong reader never sees new containers", async () => {
  const kp = await appFolder();
  const options = { kp, owner: accounts.owner.webId, ...reader };
  await writeGrantDirectory(sessions.owner.fetch, {
    ...options,
    containers: [`${kp}memory/food/`],
    basedOn: "none",
  });
  const url = await grantDirectoryUrl(kp, reader.agent);
  // A hand edit lets the member read the directory too.
  const widened = await sessions.owner.fetch(`${url}.acl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: [
      "@prefix acl: <http://www.w3.org/ns/auth/acl#> .",
      `<#owner> a acl:Authorization ; acl:agent <${accounts.owner.webId}> ;`,
      `  acl:accessTo <${url}> ; acl:mode acl:Read, acl:Write, acl:Control .`,
      `<#reader> a acl:Authorization ; acl:agent <${accounts.member.webId}> ;`,
      `  acl:accessTo <${url}> ; acl:mode acl:Read .`,
    ].join("\n"),
  });
  await widened.body?.cancel();
  expect(widened.ok).toBe(true);
  const read = await readGrantDirectory(sessions.owner.fetch, kp, reader.agent);
  if (read.status !== "ok" || read.etag === null) throw new Error("no version");

  const puts: string[] = [];
  const recording: typeof fetch = (input, init) => {
    if (init?.method === "PUT") puts.push(target(input));
    return sessions.owner.fetch(input, init);
  };
  expect(
    await writeGrantDirectory(recording, {
      ...options,
      containers: [`${kp}memory/food/`, `${kp}memory/work/`],
      basedOn: { etag: read.etag },
    }),
  ).toEqual({ status: "written" });
  expect(puts).toEqual([`${url}.acl`, url]);
  expect(await status(sessions.member, url)).toBe(403);
});

// The address a fetch was called with, whatever form it was given in.
const target = (input: Parameters<typeof fetch>[0]) =>
  input instanceof Request
    ? input.url
    : input instanceof URL
      ? input.href
      : input;

// A fetch that answers from a table, for the cases a Solid server does
// not produce on demand.
function scripted(
  answer: (method: string, url: string) => Response | Error,
  seen: string[] = [],
): typeof fetch {
  return (input, init) => {
    const method = init?.method ?? "GET";
    seen.push(`${method} ${target(input)}`);
    const result = answer(method, target(input));
    return result instanceof Error
      ? Promise.reject(result)
      : Promise.resolve(result);
  };
}

const fakeKp = "https://pod.example/julia/knowledge-pods/";
const fakeOwner = "https://pod.example/julia/profile/card#me";

test("an ACL the server links elsewhere than <directory>.acl is not written", async () => {
  const url = await grantDirectoryUrl(fakeKp, reader.agent);
  const seen: string[] = [];
  const fetchFn = scripted((method) => {
    if (method === "PUT") return new Response(null, { status: 201 });
    if (method === "HEAD")
      return new Response(null, {
        status: 200,
        headers: { link: `<${fakeKp}grants/other.acl>; rel="acl"` },
      });
    return new Response(null, { status: 404 });
  }, seen);

  expect(
    await writeGrantDirectory(fetchFn, {
      kp: fakeKp,
      owner: fakeOwner,
      ...reader,
      containers: [`${fakeKp}memory/food/`],
      basedOn: "none",
    }),
  ).toEqual({ status: "not-confirmed" });
  expect(seen.filter((s) => s.startsWith("PUT"))).toEqual([`PUT ${url}`]);
});

test.each([
  [
    "the connection breaks",
    () => Object.assign(new TypeError("fetch failed"), { cause: new Error() }),
  ],
  ["the server fails", () => new Response(null, { status: 503 })],
])(
  "a write whose outcome is unknown because %s is not-confirmed",
  async (_, failure) => {
    const fetchFn = scripted((method) =>
      method === "PUT" ? failure() : new Response(null, { status: 404 }),
    );
    expect(
      await writeGrantDirectory(fetchFn, {
        kp: fakeKp,
        owner: fakeOwner,
        ...reader,
        containers: [`${fakeKp}memory/food/`],
        basedOn: "none",
      }),
    ).toEqual({ status: "not-confirmed" });
  },
);

test("a write the server refuses stays a refusal", async () => {
  const fetchFn = scripted(
    (method) => new Response(null, { status: method === "PUT" ? 403 : 404 }),
  );
  expect(
    await writeGrantDirectory(fetchFn, {
      kp: fakeKp,
      owner: fakeOwner,
      ...reader,
      containers: [`${fakeKp}memory/food/`],
      basedOn: "none",
    }),
  ).toEqual({ status: "forbidden" });
});

test.each([
  ["the agent", { agent: fakeOwner, person: reader.person }],
  ["the person", { agent: reader.agent, person: fakeOwner }],
])(
  "the owner as %s of a directory is refused before anything is sent",
  async (_, who) => {
    const seen: string[] = [];
    const fetchFn = scripted(() => new Error("not expected"), seen);
    await expect(
      writeGrantDirectory(fetchFn, {
        kp: fakeKp,
        owner: fakeOwner,
        ...who,
        containers: [`${fakeKp}memory/food/`],
        basedOn: "none",
      }),
    ).rejects.toThrow(TypeError);
    expect(seen).toEqual([]);
  },
);

const turtle = (body: string, etag?: string) =>
  new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/turtle",
      ...(etag === undefined ? {} : { etag }),
    },
  });

test("a directory read back otherwise than written is not-confirmed", async () => {
  const url = await grantDirectoryUrl(fakeKp, reader.agent);
  let written = false;
  const fetchFn = scripted((method, address) => {
    if (method === "PUT") {
      if (address === url) written = true;
      return new Response(null, { status: 201 });
    }
    if (method === "HEAD")
      return new Response(null, {
        status: 200,
        headers: { link: `<${url}.acl>; rel="acl"` },
      });
    if (address === url && written)
      return turtle(
        `<> <https://knowledge-pods.example/vocab#grantedContainer> <${fakeKp}memory/work/> .`,
      );
    return new Response(null, { status: 404 });
  });
  expect(
    await writeGrantDirectory(fetchFn, {
      kp: fakeKp,
      owner: fakeOwner,
      ...reader,
      containers: [`${fakeKp}memory/food/`],
      basedOn: "none",
    }),
  ).toEqual({ status: "not-confirmed" });
});

// A directory that exists, for the rewrite cases: the server answers
// its HEAD with `head`, and every PUT with `put`.
async function rewrite(
  head: Response,
  put: (address: string) => Response = () =>
    new Response(null, { status: 201 }),
) {
  const url = await grantDirectoryUrl(fakeKp, reader.agent);
  const seen: string[] = [];
  const fetchFn = scripted((method, address) => {
    if (method === "HEAD") return head;
    if (method === "PUT") return put(address);
    if (address === url)
      return turtle(
        `<> <https://knowledge-pods.example/vocab#grantedContainer> <${fakeKp}memory/food/> .`,
        '"v1"',
      );
    return new Response(null, { status: 404 });
  }, seen);
  const result = await writeGrantDirectory(fetchFn, {
    kp: fakeKp,
    owner: fakeOwner,
    ...reader,
    containers: [`${fakeKp}memory/food/`, `${fakeKp}memory/work/`],
    basedOn: { etag: '"v1"' },
  });
  return { result, puts: seen.filter((s) => s.startsWith("PUT")), url };
}

test.each([
  ["404, the directory gone since", 404, { status: "changed-elsewhere" }],
  ["403", 403, { status: "forbidden" }],
  ["401", 401, { status: "unauthorized" }],
])(
  "a rewrite whose ACL lookup answers %s writes nothing and says so",
  async (_, httpStatus, expected) => {
    const { result, puts } = await rewrite(
      new Response(null, { status: httpStatus }),
    );
    expect(result).toEqual(expected);
    expect(puts).toEqual([]);
  },
);

test("a rewrite whose ACL the server links elsewhere writes nothing and says so", async () => {
  const { result, puts } = await rewrite(
    new Response(null, {
      status: 200,
      headers: { link: `<${fakeKp}grants/other.acl>; rel="acl"` },
    }),
  );
  expect(result).toEqual({ status: "acl-elsewhere" });
  expect(puts).toEqual([]);
});

test.each([
  ["refuses the ACL", 403, { status: "forbidden" }],
  ["finds the ACL changed", 412, { status: "changed-elsewhere" }],
])(
  "a rewrite where the server %s writes no document",
  async (_, httpStatus, expected) => {
    const head = async () =>
      new Response(null, {
        status: 200,
        headers: {
          link: `<${await grantDirectoryUrl(fakeKp, reader.agent)}.acl>; rel="acl"`,
        },
      });
    const { result, puts, url } = await rewrite(
      await head(),
      () => new Response(null, { status: httpStatus }),
    );
    expect(result).toEqual(expected);
    expect(puts).toEqual([`PUT ${url}.acl`]);
  },
);

test("a rewrite whose document is refused after its ACL was written is not-confirmed", async () => {
  const url = await grantDirectoryUrl(fakeKp, reader.agent);
  const { result, puts } = await rewrite(
    new Response(null, {
      status: 200,
      headers: { link: `<${url}.acl>; rel="acl"` },
    }),
    (address) => new Response(null, { status: address === url ? 403 : 201 }),
  );
  expect(result).toEqual({ status: "not-confirmed" });
  expect(puts).toEqual([`PUT ${url}.acl`, `PUT ${url}`]);
});

test("a rewrite whose ACL was right already passes on the document's refusal", async () => {
  const kp = await appFolder();
  const options = { kp, owner: accounts.owner.webId, ...reader };
  await writeGrantDirectory(sessions.owner.fetch, {
    ...options,
    containers: [`${kp}memory/food/`],
    basedOn: "none",
  });
  const read = await readGrantDirectory(sessions.owner.fetch, kp, reader.agent);
  if (read.status !== "ok" || read.etag === null) throw new Error("no version");
  const url = await grantDirectoryUrl(kp, reader.agent);
  // The document changes between the first read and its write.
  let changed = false;
  const racing: typeof fetch = async (input, init) => {
    if (init?.method === "PUT" && target(input) === url && !changed) {
      changed = true;
      const other = await sessions.owner.fetch(url, {
        method: "PUT",
        headers: { "content-type": "text/turtle" },
        body: `<> <https://knowledge-pods.example/vocab#grantedContainer> <${kp}memory/x/> .`,
      });
      await other.body?.cancel();
    }
    return sessions.owner.fetch(input, init);
  };
  expect(
    await writeGrantDirectory(racing, {
      ...options,
      containers: [`${kp}memory/work/`],
      basedOn: { etag: read.etag },
    }),
  ).toEqual({ status: "changed-elsewhere" });
});

test("a directory gone since it was read is changed-elsewhere, for a delete and a rewrite", async () => {
  const kp = await appFolder();
  const options = { kp, owner: accounts.owner.webId, ...reader };
  await writeGrantDirectory(sessions.owner.fetch, {
    ...options,
    containers: [`${kp}memory/food/`],
    basedOn: "none",
  });
  const read = await readGrantDirectory(sessions.owner.fetch, kp, reader.agent);
  if (read.status !== "ok" || read.etag === null) throw new Error("no version");
  const gone = await sessions.owner.fetch(
    await grantDirectoryUrl(kp, reader.agent),
    { method: "DELETE" },
  );
  await gone.body?.cancel();

  for (const containers of [[], [`${kp}memory/work/`]])
    expect(
      await writeGrantDirectory(sessions.owner.fetch, {
        ...options,
        containers,
        basedOn: { etag: read.etag },
      }),
    ).toEqual({ status: "changed-elsewhere" });
  expect(
    await readGrantDirectory(sessions.owner.fetch, kp, reader.agent),
  ).toEqual({ status: "none" });
});

test("a delete the server only accepts (202) is not-confirmed", async () => {
  const url = await grantDirectoryUrl(fakeKp, reader.agent);
  const fetchFn = scripted((method, address) => {
    if (method === "DELETE") return new Response(null, { status: 202 });
    if (address === url)
      return turtle(
        `<> <https://knowledge-pods.example/vocab#grantedContainer> <${fakeKp}memory/food/> .`,
        '"v1"',
      );
    return new Response(null, { status: 404 });
  });
  expect(
    await writeGrantDirectory(fetchFn, {
      kp: fakeKp,
      owner: fakeOwner,
      ...reader,
      containers: [],
      basedOn: { etag: '"v1"' },
    }),
  ).toEqual({ status: "not-confirmed" });
});

test("a rewrite whose ACL lookup fails at the server passes the failure on, as nothing was written", async () => {
  const { result, puts } = await rewrite(new Response(null, { status: 503 }));
  expect(result).toEqual({ status: "failed", httpStatus: 503 });
  expect(puts).toEqual([]);
});

test("a rewrite whose ACL cannot be read passes the failure on, as nothing was written", async () => {
  const url = await grantDirectoryUrl(fakeKp, reader.agent);
  const seen: string[] = [];
  const fetchFn = scripted((method, address) => {
    if (method === "HEAD")
      return new Response(null, {
        status: 200,
        headers: { link: `<${url}.acl>; rel="acl"` },
      });
    if (address === `${url}.acl`) return new Response(null, { status: 503 });
    if (method === "PUT") return new Response(null, { status: 201 });
    return turtle(
      `<> <https://knowledge-pods.example/vocab#grantedContainer> <${fakeKp}memory/food/> .`,
      '"v1"',
    );
  }, seen);
  expect(
    await writeGrantDirectory(fetchFn, {
      kp: fakeKp,
      owner: fakeOwner,
      ...reader,
      containers: [`${fakeKp}memory/work/`],
      basedOn: { etag: '"v1"' },
    }),
  ).toEqual({ status: "failed", httpStatus: 503 });
  expect(seen.filter((s) => s.startsWith("PUT"))).toEqual([]);
});

// Measured only against this stand-in: whether Community Solid Server
// keeps an ACL whose resource was deleted is not verified.
test("a stale ACL left at a new directory's address is put right before the document", async () => {
  const url = await grantDirectoryUrl(fakeKp, reader.agent);
  const stored = new Map<string, string>([
    [
      `${url}.acl`,
      `<#all> a <http://www.w3.org/ns/auth/acl#Authorization> ; <http://www.w3.org/ns/auth/acl#agentClass> <http://xmlns.com/foaf/0.1/Agent> .`,
    ],
  ]);
  const puts: string[] = [];
  const fetchFn: typeof fetch = (input, init) => {
    const address = target(input);
    const method = init?.method ?? "GET";
    if (method === "PUT") {
      puts.push(address);
      stored.set(address, typeof init?.body === "string" ? init.body : "");
      return Promise.resolve(new Response(null, { status: 201 }));
    }
    if (method === "HEAD")
      return Promise.resolve(
        new Response(null, {
          status: stored.has(address) ? 200 : 404,
          headers: { link: `<${url}.acl>; rel="acl"` },
        }),
      );
    const body = stored.get(address);
    return Promise.resolve(
      body === undefined
        ? new Response(null, { status: 404 })
        : turtle(body, `"${puts.length}"`),
    );
  };
  expect(
    await writeGrantDirectory(fetchFn, {
      kp: fakeKp,
      owner: fakeOwner,
      ...reader,
      containers: [`${fakeKp}memory/food/`],
      basedOn: "none",
    }),
  ).toEqual({ status: "written" });
  expect(puts).toEqual([`${url}.acl`, url]);
});

test("an ACL read back otherwise than written is not-confirmed", async () => {
  const url = await grantDirectoryUrl(fakeKp, reader.agent);
  let docWritten = false;
  const fetchFn = scripted((method, address) => {
    if (method === "PUT") {
      if (address === url) docWritten = true;
      return new Response(null, { status: 201 });
    }
    if (method === "HEAD")
      return new Response(null, {
        status: 200,
        headers: { link: `<${url}.acl>; rel="acl"` },
      });
    if (address === url && docWritten)
      return turtle(
        `<> <https://knowledge-pods.example/vocab#grantedContainer> <${fakeKp}memory/food/> .`,
      );
    if (address === `${url}.acl` && docWritten)
      return turtle(
        `<#all> a <http://www.w3.org/ns/auth/acl#Authorization> ; <http://www.w3.org/ns/auth/acl#agentClass> <http://xmlns.com/foaf/0.1/Agent> .`,
        '"other"',
      );
    return new Response(null, { status: 404 });
  });
  expect(
    await writeGrantDirectory(fetchFn, {
      kp: fakeKp,
      owner: fakeOwner,
      ...reader,
      containers: [`${fakeKp}memory/food/`],
      basedOn: "none",
    }),
  ).toEqual({ status: "not-confirmed" });
});

test("a new directory refused after a stale ACL was put right is not-confirmed", async () => {
  const url = await grantDirectoryUrl(fakeKp, reader.agent);
  const fetchFn = scripted((method, address) => {
    if (method === "PUT")
      return new Response(null, { status: address === url ? 403 : 201 });
    if (address === `${url}.acl`)
      return turtle(
        `<#all> a <http://www.w3.org/ns/auth/acl#Authorization> ; <http://www.w3.org/ns/auth/acl#agentClass> <http://xmlns.com/foaf/0.1/Agent> .`,
        '"old"',
      );
    return new Response(null, { status: 404 });
  });
  expect(
    await writeGrantDirectory(fetchFn, {
      kp: fakeKp,
      owner: fakeOwner,
      ...reader,
      containers: [`${fakeKp}memory/food/`],
      basedOn: "none",
    }),
  ).toEqual({ status: "not-confirmed" });
});

test("without a person the directory is written and its ACL stays as it is, and a new directory is refused", async () => {
  const kp = await appFolder();
  const options = {
    kp,
    owner: accounts.owner.webId,
    agent: reader.agent,
    containers: [`${kp}memory/food/`, `${kp}memory/work/`],
  };
  await expect(
    writeGrantDirectory(sessions.owner.fetch, {
      ...options,
      person: null,
      basedOn: "none",
    }),
  ).rejects.toThrow(TypeError);
  await writeGrantDirectory(sessions.owner.fetch, {
    ...options,
    person: reader.person,
    basedOn: "none",
  });
  const url = await grantDirectoryUrl(kp, reader.agent);
  const aclText = async () => (await sessions.owner.fetch(`${url}.acl`)).text();
  const acl = await aclText();
  const before = await readGrantDirectory(
    sessions.owner.fetch,
    kp,
    reader.agent,
  );
  if (before.status !== "ok" || before.etag === null) throw new Error("etag");
  expect(
    await writeGrantDirectory(sessions.owner.fetch, {
      ...options,
      person: null,
      containers: [`${kp}memory/food/`],
      basedOn: { etag: before.etag },
    }),
  ).toEqual({ status: "written" });
  expect(await aclText()).toBe(acl);
  expect(
    await readGrantDirectory(sessions.owner.fetch, kp, reader.agent),
  ).toMatchObject({ containers: [`${kp}memory/food/`] });
});
