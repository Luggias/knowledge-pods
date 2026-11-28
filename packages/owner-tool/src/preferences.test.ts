// The classification in the preferences document (ADR-0039;
// specification 1.2, "The preferences document"; specification 1.5,
// `kp config set`): the owner tool writes the endpoint and the model
// into the Pod as well, since the memory server holds items back while
// they differ from its start values.
import { parsePreferences, read } from "@knowledge-pods/core";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { signedIn } from "../../../test/signed-in.js";
import { setUpPod } from "./pod-setup.js";
import { setClassification } from "./preferences.js";

const base = inject("solidServerUrl");
const accounts = inject("solidAccounts");
type Session = Awaited<ReturnType<typeof signedIn>>;
let owner: Session;

beforeAll(async () => {
  owner = await signedIn(accounts.owner);
});

afterAll(async () => {
  await owner.close();
});

// A Pod set up in the layout of specification 1.2, of its own per test.
async function appFolder(classification = {}): Promise<string> {
  const pod = `${base}owner/pref-${crypto.randomUUID()}/`;
  const result = await setUpPod(owner.fetch, {
    pod,
    owner: accounts.owner.webId,
    classification,
  });
  expect(result.status).toBe("set-up");
  return `${pod}knowledge-pods/`;
}

async function preferencesOf(kp: string) {
  const url = `${kp}settings/preferences.ttl`;
  const result = await read(owner.fetch, url, { accept: "text/turtle" });
  if (result.status !== "ok") throw new Error(result.status);
  return { body: result.body, parsed: parsePreferences(result.body, url) };
}

test("the endpoint is written into the preferences, and every other setting is kept", async () => {
  const kp = await appFolder({ model: "example-model-1" });
  const before = await preferencesOf(kp);

  expect(
    await setClassification(owner.fetch, {
      kp,
      key: "endpoint",
      value: "https://classifier.example/v1",
    }),
  ).toEqual({ status: "written" });

  const after = await preferencesOf(kp);
  expect(after.parsed).toEqual({
    status: "ok",
    settings: before.parsed.status === "ok" ? before.parsed.settings : null,
    classification: {
      endpoint: "https://classifier.example/v1",
      model: "example-model-1",
    },
  });
});

test("the model replaces the one before, never adds a second", async () => {
  const kp = await appFolder({ model: "example-model-1" });
  await setClassification(owner.fetch, {
    kp,
    key: "model",
    value: "example-model-2",
  });
  const after = await preferencesOf(kp);
  expect(after.parsed.status === "ok" && after.parsed.classification).toEqual({
    model: "example-model-2",
  });
});

test("a Pod without the preferences document is reported, and nothing is created", async () => {
  const kp = await appFolder();
  const url = `${kp}settings/preferences.ttl`;
  const gone = await owner.fetch(url, { method: "DELETE" });
  await gone.body?.cancel();

  expect(
    await setClassification(owner.fetch, {
      kp,
      key: "model",
      value: "example-model-1",
    }),
  ).toEqual({ status: "missing" });
  const after = await read(owner.fetch, url);
  expect(after.status).toBe("not-found");
});

test("a document that is no Turtle is not overwritten", async () => {
  const kp = await appFolder();
  const url = `${kp}settings/preferences.ttl`;
  const broken = await owner.fetch(url, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: "<<< no turtle",
  });
  await broken.body?.cancel();

  expect(
    await setClassification(owner.fetch, {
      kp,
      key: "model",
      value: "example-model-1",
    }),
  ).toEqual({ status: "invalid" });
  const after = await read(owner.fetch, url);
  expect(after.status === "ok" && after.body).toBe("<<< no turtle");
});

// A fetch that, before each of its first `times` writes, lets another
// device change the document.
function racing(kp: string, times: number): typeof fetch {
  const url = `${kp}settings/preferences.ttl`;
  let left = times;
  return async (input, init) => {
    if (init?.method === "PUT" && left > 0) {
      left -= 1;
      const other = await owner.fetch(url, {
        method: "PUT",
        headers: { "content-type": "text/turtle" },
        body: `<> <https://knowledge-pods.example/vocab#classificationModel> "from-elsewhere-${left}" ; <https://example.test/other> "kept" .`,
      });
      await other.body?.cancel();
    }
    return owner.fetch(input, init);
  };
}

test("a document changed once between read and write is read again, and the change applied to it", async () => {
  const kp = await appFolder({ model: "example-model-1" });
  expect(
    await setClassification(racing(kp, 1), {
      kp,
      key: "model",
      value: "example-model-2",
    }),
  ).toEqual({ status: "written" });
  const after = await preferencesOf(kp);
  expect(after.parsed.status === "ok" && after.parsed.classification).toEqual({
    model: "example-model-2",
  });
  // The other device's statement is kept.
  expect(after.body).toContain("https://example.test/other");
});

test("a document that keeps changing is left as the other device wrote it", async () => {
  const kp = await appFolder({ model: "example-model-1" });
  expect(
    await setClassification(racing(kp, 2), {
      kp,
      key: "model",
      value: "example-model-2",
    }),
  ).toEqual({ status: "changed-elsewhere" });
  const after = await preferencesOf(kp);
  expect(after.parsed.status === "ok" && after.parsed.classification).toEqual({
    model: "from-elsewhere-0",
  });
});

test("a statement the owner tool does not know is kept", async () => {
  const kp = await appFolder();
  const url = `${kp}settings/preferences.ttl`;
  const current = await preferencesOf(kp);
  const put = await owner.fetch(url, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: `${current.body}\n<> <https://example.test/other> "kept" .\n`,
  });
  await put.body?.cancel();
  await setClassification(owner.fetch, {
    kp,
    key: "model",
    value: "example-model-2",
  });
  expect((await preferencesOf(kp)).body).toContain(
    "https://example.test/other",
  );
});

// A fetch that answers from a table, for answers a Solid server does not
// give on demand.
function scripted(
  answer: (method: string) => Response,
  seen: string[] = [],
): typeof fetch {
  return (_, init) => {
    const method = init?.method ?? "GET";
    seen.push(method);
    return Promise.resolve(answer(method));
  };
}
const preferencesBody = (etag: string | null) =>
  new Response(
    `<> <https://knowledge-pods.example/vocab#classificationModel> "m" .`,
    {
      status: 200,
      headers: {
        "content-type": "text/turtle",
        ...(etag === null ? {} : { etag }),
      },
    },
  );

test("a write the server refuses is that refusal, since nothing was written", async () => {
  const fetchFn = scripted((method) =>
    method === "PUT"
      ? new Response(null, { status: 403 })
      : preferencesBody('"v1"'),
  );
  expect(
    await setClassification(fetchFn, {
      kp: "https://pod.example/julia/knowledge-pods/",
      key: "model",
      value: "example-model-2",
    }),
  ).toEqual({ status: "forbidden" });
});

test("a document the server sends without a version is not written", async () => {
  const seen: string[] = [];
  const fetchFn = scripted(() => preferencesBody(null), seen);
  expect(
    await setClassification(fetchFn, {
      kp: "https://pod.example/julia/knowledge-pods/",
      key: "model",
      value: "example-model-2",
    }),
  ).toEqual({ status: "no-version" });
  expect(seen).toEqual(["GET"]);
});

test.each([
  ["an endpoint that is no address", "endpoint", "not an address"],
  [
    "an endpoint with a character Turtle cannot hold",
    "endpoint",
    "https://c.example/a|b",
  ],
  ["an empty model", "model", ""],
  ["an endpoint on another scheme", "endpoint", "ftp://c.example/v1"],
  [
    "an endpoint with a user and password",
    "endpoint",
    "https://me:pw@c.example/v1",
  ],
  [
    "an endpoint on http elsewhere than this machine",
    "endpoint",
    "http://c.example/v1",
  ],
  [
    "an endpoint with a query, which could hold a key",
    "endpoint",
    "https://c.example/v1?key=sk-1",
  ],
  ["an endpoint with a bare fragment", "endpoint", "https://c.example/v1#"],
])("%s is refused before anything is sent", async (_, key, value) => {
  let sent = false;
  const spy: typeof fetch = () => {
    sent = true;
    return Promise.reject(new Error("not expected"));
  };
  await expect(
    setClassification(spy, {
      kp: "https://pod.example/julia/knowledge-pods/",
      key: key as "endpoint" | "model",
      value,
    }),
  ).rejects.toThrow(TypeError);
  expect(sent).toBe(false);
});

test.each([
  ["the server fails", () => new Response(null, { status: 500 })],
  [
    "the connection breaks",
    () => Object.assign(new TypeError("fetch failed"), { cause: new Error() }),
  ],
])(
  "a write whose outcome is unknown because %s is not-confirmed",
  async (_, failure) => {
    const fetchFn: typeof fetch = (_input, init) => {
      if (init?.method === "PUT") {
        const result = failure();
        return result instanceof Error
          ? Promise.reject(result)
          : Promise.resolve(result);
      }
      return Promise.resolve(preferencesBody('"v1"'));
    };
    expect(
      await setClassification(fetchFn, {
        kp: "https://pod.example/julia/knowledge-pods/",
        key: "model",
        value: "example-model-2",
      }),
    ).toEqual({ status: "not-confirmed" });
  },
);

test("a write read back with another value is not-confirmed", async () => {
  const fetchFn = scripted((method) =>
    method === "PUT"
      ? new Response(null, { status: 205 })
      : preferencesBody('"v1"'),
  );
  expect(
    await setClassification(fetchFn, {
      kp: "https://pod.example/julia/knowledge-pods/",
      key: "model",
      value: "example-model-2",
    }),
  ).toEqual({ status: "not-confirmed" });
});

test("an endpoint is accepted as signin accepts it, with spaces at either end", async () => {
  const kp = await appFolder();
  expect(
    await setClassification(owner.fetch, {
      kp,
      key: "endpoint",
      value: " https://classifier.example/v1 ",
    }),
  ).toEqual({ status: "written" });
});

test("a document the memory server would not use is not written", async () => {
  // Valid Turtle, but a limit out of its range: the read-back could never
  // confirm the write, and every run would write again.
  const seen: string[] = [];
  const fetchFn = scripted(
    () =>
      new Response(
        `<> <https://knowledge-pods.example/vocab#recallMaxLimit> "99999"^^<http://www.w3.org/2001/XMLSchema#integer> .`,
        {
          status: 200,
          headers: { "content-type": "text/turtle", etag: '"v1"' },
        },
      ),
    seen,
  );
  expect(
    await setClassification(fetchFn, {
      kp: "https://pod.example/julia/knowledge-pods/",
      key: "model",
      value: "example-model-2",
    }),
  ).toEqual({ status: "invalid" });
  expect(seen).toEqual(["GET"]);
});
