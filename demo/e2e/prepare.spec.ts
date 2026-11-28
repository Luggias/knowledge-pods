// Preparing the demo's Pods for a run (task D.3, ADR-0051): the layout
// of specification 1.2 in every Pod, the owner's memories removed and
// the prepared ones stored again through `remember`. No browser: the
// script talks to the local Solid server itself.
import { expect, test } from "@playwright/test";
import {
  prepare,
  preparedMemories,
  store,
  storedContents,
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
});
