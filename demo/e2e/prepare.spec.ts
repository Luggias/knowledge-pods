// Preparing the demo's Pods for a run (task D.3, ADR-0051): the layout
// of specification 1.2 in every Pod, the owner's memories removed and
// the prepared ones stored again through `remember`. No browser: run
// with `npm run test:prepare`, which needs the local Solid server only.
import { expect, test } from "@playwright/test";
import { defaultAgentsOf } from "@knowledge-pods/owner-tool";
import people from "../seed.json" with { type: "json" };
import { solidServer } from "../scripts/seed.ts";
import {
  prepare,
  preparedMemories,
  store,
  storedContents,
  storedItems,
} from "../scripts/prepare.ts";

test.describe("prepare", () => {
  // Three Pods are set up and compared on every run.
  test.setTimeout(120_000);

  test("every run leaves exactly the prepared memories, stored anew", async () => {
    const first = await prepare();
    expect(first.stored.map((fact) => fact.content)).toEqual(preparedMemories);
    expect(await storedContents()).toEqual([...preparedMemories].sort());

    const second = await prepare();
    // The items of the run before are gone, not added to.
    expect(second.removed).toBe(preparedMemories.length);
    expect(await storedContents()).toEqual([...preparedMemories].sort());
    const identifiers = (run: typeof first) =>
      run.stored.map((fact) => fact.identifier);
    for (const identifier of identifiers(second))
      expect(identifiers(first)).not.toContain(identifier);
  });

  test("what a run added besides the prepared memories is removed by the next", async () => {
    await prepare();
    // A memory of the run itself, as step 1 of the story stores one.
    await store("Our nightly deploy runs at 02:00");
    expect(await storedContents()).toHaveLength(preparedMemories.length + 1);

    const again = await prepare();
    expect(again.removed).toBe(preparedMemories.length + 1);
    expect(await storedContents()).toEqual([...preparedMemories].sort());
  });
  test("every Pod gets the layout, with its default agent entered and named in the profile", async () => {
    await prepare();
    for (const person of people) {
      const pod = `${solidServer}${person.pod}/`;
      const agent = `${pod}knowledge-pods/agents/default#id`;
      // The profile is public: it names the default agent (step 9),
      // read as the owner tool reads it.
      expect(
        await defaultAgentsOf(fetch, `${pod}profile/card#me`),
        person.pod,
      ).toEqual([agent]);
      // The app folder is the owner's only: no anonymous read.
      const memory = await fetch(`${pod}knowledge-pods/memory/`);
      await memory.body?.cancel();
      expect(memory.status, person.pod).toBe(401);
    }
  });

  test("the check after a reset reads what each prepared memory was given", async () => {
    await prepare();
    const items = await storedItems();
    expect(items.map((item) => item.content)).toEqual(
      [...preparedMemories].sort(),
    );
    // With the placeholder until task 5.2: held back without a topic.
    for (const item of items) {
      expect(item.container).toBe("private");
      expect(item.topic).toBeNull();
      expect(item.confirmation).toBe("waiting");
    }
  });
});
