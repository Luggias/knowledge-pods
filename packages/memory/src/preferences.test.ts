// The preferences document as the memory server reads it when it starts
// (specification 1.4, "User settings"; specification 1.2; ADR-0039).
import { write } from "@knowledge-pods/core";
import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { signedIn } from "../../../test/signed-in.js";
import { readPreferences } from "./preferences.js";

const base = inject("solidServerUrl");
const { owner } = inject("solidAccounts");
let session: Awaited<ReturnType<typeof signedIn>>;

beforeAll(async () => {
  session = await signedIn(owner);
});

afterAll(async () => {
  await session.close();
});

const folder = () => `${base}owner/preferences-test-${crypto.randomUUID()}/`;
const defaults = {
  returnAllUpTo: 30,
  defaultLimit: 10,
  maxLimit: 50,
  maxResultChars: 8000,
};

it("reads the settings and the classification of the Pod", async () => {
  const kp = folder();
  await write(
    session.fetch,
    `${kp}settings/preferences.ttl`,
    `@prefix kp: <https://knowledge-pods.example/vocab#> .
<> kp:recallMaxLimit 40 ; kp:classificationModel "example-model-1" .`,
    { contentType: "text/turtle" },
  );

  expect(await readPreferences(session.fetch, kp)).toEqual({
    settings: { ...defaults, maxLimit: 40 },
    classification: { model: "example-model-1" },
    warnings: [],
  });
});

it("uses the defaults and warns when the document is missing", async () => {
  expect(await readPreferences(session.fetch, folder())).toEqual({
    settings: defaults,
    classification: {},
    warnings: ["settings-defaults"],
  });
});
