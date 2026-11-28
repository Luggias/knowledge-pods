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

test("a document changed between the read and the write changes nothing", async () => {
  const kp = await appFolder({ model: "example-model-1" });
  const url = `${kp}settings/preferences.ttl`;
  let changed = false;
  const racing: typeof fetch = async (input, init) => {
    if (init?.method === "PUT" && !changed) {
      changed = true;
      const other = await owner.fetch(url, {
        method: "PUT",
        headers: { "content-type": "text/turtle" },
        body: `<> <https://knowledge-pods.example/vocab#classificationModel> "from-elsewhere" .`,
      });
      await other.body?.cancel();
    }
    return owner.fetch(input, init);
  };

  expect(
    await setClassification(racing, {
      kp,
      key: "model",
      value: "example-model-2",
    }),
  ).toEqual({ status: "changed-elsewhere" });
  const after = await preferencesOf(kp);
  expect(after.parsed.status === "ok" && after.parsed.classification).toEqual({
    model: "from-elsewhere",
  });
});

test.each([
  ["an endpoint that is no address", "endpoint", "not an address"],
  ["an endpoint Turtle cannot hold", "endpoint", "https://c.example/a b"],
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
