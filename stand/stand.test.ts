// The stand's reset against the test run's Solid server (task A.5,
// ADR-0064): the prepared people are set up, a visitor changes what the
// app lets a visitor change, and a reset leaves the prepared state and
// passes its check. The classification is scripted from prepared.json,
// so the test needs no model.
import { expect, inject, test } from "vitest";
import { modelClassifier, remember } from "@knowledge-pods/memory";
import {
  agentWebId,
  contactRemoveCommand,
  createClientCredentials,
  privacyThresholdCommand,
  shareAddCommand,
  topicAddCommand,
  topicRemoveCommand,
} from "@knowledge-pods/owner-tool";
import {
  asAgent,
  asPerson,
  check,
  ownCredentials,
  prepared,
  reset,
  setUpPeople,
  type Stand,
} from "./stand.ts";

const server = inject("solidServerUrl");

// The facts prepared.json expects for a prepared memory; for anything
// else, as a visitor types it, one fact in the topic "product".
const classify: typeof fetch = (_input, init) => {
  const { messages } = JSON.parse(init?.body as string) as {
    messages: { content: string }[];
  };
  const { content } = JSON.parse(messages.at(-1)?.content ?? "{}") as {
    content: string;
  };
  const known = prepared.people
    .flatMap((p) => p.memories)
    .find((m) => m.content === content);
  const facts = (
    known?.facts ?? [
      { topic: "product", memoryType: "semantic", aboutOtherPerson: false },
    ]
  ).map((fact) => ({
    content,
    topic: fact.topic,
    secondTopic: null,
    proposedTopic: null,
    memoryType: fact.memoryType,
    sensitivity: "low",
    confidence: 0.95,
    aboutOtherPerson: fact.aboutOtherPerson,
    onwardSharing: "allowed",
    tags: [],
  }));
  return Promise.resolve(
    new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ facts }) } }],
      }),
      { headers: { "content-type": "application/json" } },
    ),
  );
};

const stand: Stand = {
  server,
  passwords: Object.fromEntries(
    prepared.people.map((p) => [p.pod, `test-only-${p.pod}`]),
  ),
  classifier: modelClassifier({ ...prepared.classification, fetch: classify }),
  // Every fact is new: the check before a write needs no model here.
  checker: () => Promise.resolve({ decision: "add", item: null }),
  report: () => {},
};

const richardsPod = `${server}richard/knowledge-pods/`;

// What Jonas's agent gets for the topic Richard shared.
const jonasReadsProduct = () =>
  asAgent(stand, "jonas", async (fetchFn) => {
    const response = await fetchFn(`${richardsPod}memory/product/`);
    await response.body?.cancel();
    return response.status;
  });

test("the prepared people are set up, and a first reset passes the check", async () => {
  await setUpPeople(stand);
  // Again, as a second start of the stand runs it.
  await setUpPeople(stand);
  const reports = await reset(stand);
  expect(reports.map((r) => r.stored.length)).toEqual([2, 0, 0]);
  expect(await check(stand)).toEqual([]);
}, 240_000);

test("a reset after a visitor leaves the prepared state and the check passes", async () => {
  // A visitor at Richard's laptop: a memory, a topic of their own, a
  // topic shared with Jonas, another whose review is left half way.
  await asAgent(stand, "richard", async (fetchFn) => {
    for (const content of [
      "The visitor likes the new onboarding.",
      "Pricing changes in March.",
    ]) {
      const stored = await remember(
        {
          fetch: fetchFn,
          appFolder: richardsPod,
          agent: agentWebId(richardsPod, "default"),
          classifier: stand.classifier,
          checker: stand.checker,
          classifierMismatch: false,
        },
        content,
      );
      expect(stored.status).toBe("ok");
    }
  });
  await asPerson(stand, "richard", async (ctx) => {
    await topicAddCommand(ctx, "visitors", "Visitors");
    await topicRemoveCommand(ctx, "hobbies");
    await privacyThresholdCommand(ctx, "0.2");
    const shared = await shareAddCommand(
      ctx,
      "product",
      { contact: "jonas", everyRole: true },
      (items) =>
        Promise.resolve(
          Object.fromEntries(items.map((i) => [i.identifier, "release"])),
        ),
    );
    expect(shared.result).toMatchObject({ status: "shared" });
    // Left half way: the item about another person waits for a decision.
    await expect(
      shareAddCommand(ctx, "work", { contact: "lea", everyRole: true }),
    ).rejects.toMatchObject({ code: "decision-needed" });
  });
  // Jonas's agent reads what Richard shared.
  expect(await jonasReadsProduct()).toBe(200);
  // A visitor at Jonas's laptop removes a contact.
  await asPerson(stand, "jonas", async (ctx) => {
    await contactRemoveCommand(ctx, "lea");
  });
  expect((await check(stand)).length).toBeGreaterThan(0);

  const reports = await reset(stand);
  expect(reports[0]).toMatchObject({ pod: "richard", memoriesRemoved: 4 });
  expect(reports[0]?.sharesRemoved).toBeGreaterThan(0);
  expect(await check(stand)).toEqual([]);
  expect(await jonasReadsProduct()).toBe(403);
}, 240_000);

test("a reset deletes client credentials that are not the stand's own", async () => {
  const own = await ownCredentials(stand);
  // What a visitor could leave: a set of credentials for Richard.
  const left = await asPerson(stand, "richard", async (ctx, account) => {
    const made = await createClientCredentials(
      fetch,
      account,
      "visitor",
      ctx.owner,
    );
    if (made.status !== "ok") throw new Error(made.status);
    return made.credentials.id;
  });
  expect((await ownCredentials(stand)).richard).toContain(left);

  // Without the record nothing is deleted.
  const [unrecorded] = await reset(stand);
  expect(unrecorded?.credentialsRemoved).toBe(0);
  expect((await ownCredentials(stand)).richard).toContain(left);

  const [recorded] = await reset({ ...stand, own });
  expect(recorded?.credentialsRemoved).toBe(1);
  expect(await ownCredentials(stand)).toEqual(own);
  expect(await check(stand)).toEqual([]);
}, 240_000);
