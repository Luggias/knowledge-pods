// Preparing the demo's Pods for a run (task D.3, ADR-0051): the layout
// of specification 1.2 in every Pod, the owner's memories removed and
// the prepared ones stored again through `remember`. No browser: run
// with `npm run test:prepare`, which needs the local Solid server only.
import { expect, test } from "@playwright/test";
import { parseTopicList, read } from "@knowledge-pods/core";
import {
  defaultAgentsOf,
  readAddressBook,
  readSharedTopicsList,
  readSharingRecord,
  readTopicAcl,
  shareAdd,
} from "@knowledge-pods/owner-tool";
import people from "../seed.json" with { type: "json" };
import { solidServer } from "../scripts/seed.ts";
import {
  asOwner,
  prepare,
  preparedMemories,
  store,
  storedContents,
  storedItems,
  storyTopics,
} from "../scripts/prepare.ts";
import { storyClassification } from "./story-classifier.ts";

const kp = (name: string) => `${solidServer}${name}/knowledge-pods/`;
const personId = (name: string) => `${solidServer}${name}/profile/card#me`;
const agentId = (name: string) => `${kp(name)}agents/default#id`;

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

  test("a classification passed in stores the prepared memories as it classifies them", async () => {
    await prepare({ classification: storyClassification });
    const items = await storedItems();
    for (const item of items) {
      expect(item.container).toBe("product");
      expect(item.topic).toBe("product");
      expect(item.aboutOtherPerson).toBe(true);
    }
  });

  test("Richard's Pod has the story's topics, Jonas and Lea as contacts, and privacy.md asks only for Health", async () => {
    await prepare();
    await prepare();
    const [, jonas, lea] = people;
    await asOwner(async (fetchFn) => {
      const url = `${kp("richard")}settings/topics.ttl`;
      const topics = await read(fetchFn, url);
      if (topics.status !== "ok") throw new Error(topics.status);
      const list = parseTopicList(topics.body, url);
      expect(list.status === "ok" ? list.topics : []).toEqual(
        storyTopics.map(([identifier, label]) => ({
          identifier,
          label,
          renamed: false,
        })),
      );
      // Only the story's topic containers and private/ are left.
      const memory = await read(fetchFn, `${kp("richard")}memory/`);
      if (memory.status !== "ok") throw new Error(memory.status);
      for (const gone of ["work/", "food/", "finances/"])
        expect(memory.body).not.toContain(gone);

      const privacy = await read(
        fetchFn,
        `${kp("richard")}settings/privacy.md`,
      );
      if (privacy.status !== "ok") throw new Error(privacy.status);
      expect(privacy.body).toMatch(/always_ask:\n {2}- health\n---/);

      const book = await readAddressBook(fetchFn, kp("richard"));
      if (book.status !== "ok") throw new Error(book.status);
      expect(
        book.contacts.map((c) => [c.handle, c.person, c.defaultAgent]),
      ).toEqual([
        ["jonas", personId(jonas.pod), agentId(jonas.pod)],
        ["lea", personId(lea.pod), agentId(lea.pod)],
      ]);
    });
  });

  test("the next run takes a reader's access to every topic of the story away", async () => {
    await prepare();
    await asOwner(async (fetchFn) => {
      // Product as the story shares it; Lea on Investors, as a rehearsal
      // might.
      for (const [topic, reader] of [
        ["product", "jonas"],
        ["investors", "lea"],
      ] as const) {
        const shared = await shareAdd(fetchFn, {
          kp: kp("richard"),
          owner: personId("richard"),
          topic,
          contact: { person: personId(reader), agents: [agentId(reader)] },
        });
        expect(shared.status, topic).toBe("shared");
      }
    });

    await prepare();
    await asOwner(async (fetchFn) => {
      const record = await readSharingRecord(fetchFn, kp("richard"));
      expect(record.status === "ok" ? record.grants : []).toEqual([]);
      const list = await readSharedTopicsList(fetchFn, kp("richard"));
      expect(list.status === "ok" ? list.entries : []).toEqual([]);
      for (const topic of ["product", "investors"]) {
        const acl = await readTopicAcl(
          fetchFn,
          `${kp("richard")}memory/${topic}/`,
        );
        expect(acl.status, topic).toBe("none");
      }
    });
  });
});
