// Prepares the demo's Pods for a run (task D.3; ADR-0051, "How the demo
// runs" in the specification "Demo and interface design"). It runs only
// against the local Solid server (`npm run solid` at the root), signed
// in with the demo's test accounts, and can run again before every run:
//
// 1. the people of seed.json exist (`seed`);
// 2. each Pod has the layout of specification 1.2, the person's default
//    agent is entered in its `#agents` blocks and named in the profile
//    (specification 1.3, steps 8 and 9), as `kp init` and the last steps
//    of `kp agent add --default` do;
// 3. the memories in the owner's Pod are removed, the items of the last
//    run among them;
// 4. the owner's topics are those of the story, Product, Investors and
//    Health, and `privacy.md` asks only for Health (no command adds or
//    removes a topic yet);
// 5. the other people are the owner's contacts, as `kp contact add`
//    enters them, and their access to every topic of the story and the
//    topics' entries in the list of shared topics are taken away, as
//    `kp share remove` does;
// 6. the prepared memories are stored again through `remember`, as the
//    owner's agent, so that their classification comes from the library.
//
// Not here yet: the readers' source lists (ADR-0055, proposed). Until a
// model classifies (task 5.2, #67) the placeholder holds every prepared
// memory back without a topic (src/classification.ts).
import { Session } from "@inrupt/solid-client-authn-node";
import { aclAddress, list, read, remove, write } from "@knowledge-pods/core";
import { remember, type RememberedFact } from "@knowledge-pods/memory";
import {
  addContact,
  enterAgent,
  nameDefaultAgent,
  readContactProfile,
  readSharedTopicsList,
  readSharingRecord,
  readTopicAcl,
  setUpPod,
  shareRemove,
} from "@knowledge-pods/owner-tool";
import people from "../seed.json" with { type: "json" };
import {
  classification as demoClassification,
  type DemoClassification,
} from "../src/classification.ts";
import {
  account,
  answer,
  controls,
  failure,
  logOut,
  onLocalServer,
  seed,
  solidServer,
  type Controls,
  type Person,
} from "./seed.ts";

/** The topics of the story, in the order the Pod shows them. */
export const storyTopics: [identifier: string, label: string][] = [
  ["product", "Product"],
  ["investors", "Investors"],
  ["health", "Health"],
];

/** The memories that are in the owner's Pod before a run (step 3 of the story). */
export const preparedMemories = [
  "Jonas takes over the backend from Monday",
  "Pilot customer Sarah finds our pricing page confusing",
];

const json = { "content-type": "application/json" };
const turtle = "text/turtle";
const pod = (person: Person) => `${solidServer}${person.pod}/`;
const appFolder = (person: Person) => `${pod(person)}knowledge-pods/`;
const personId = (person: Person) => `${pod(person)}profile/card#me`;
const agentId = (person: Person) => `${appFolder(person)}agents/default#id`;

// Runs `work` with a fetch signed in as `webId`, a WebID of the account:
// with client credentials made for it and deleted again afterwards, as
// the seed does for the agent documents.
async function signedIn<T>(
  token: string,
  own: Controls,
  webId: string,
  work: (fetchFn: typeof fetch) => Promise<T>,
): Promise<T> {
  const authorization = `CSS-Account-Token ${token}`;
  const credentials = await answer<{
    id: string;
    secret: string;
    resource: string;
  }>(
    await fetch(own.account.clientCredentials, {
      method: "POST",
      headers: { authorization, ...json },
      body: JSON.stringify({ name: "demo prepare", webId }),
    }),
  );
  const session = new Session();
  let result: T | undefined;
  let failed: unknown;
  try {
    await session.login({
      clientId: credentials.id,
      clientSecret: credentials.secret,
      oidcIssuer: solidServer,
      tokenType: "DPoP",
    });
    result = await work(session.fetch);
  } catch (error) {
    failed = error;
  }
  // The client credentials go in any case. A failure to delete them is
  // an error of its own when nothing failed before, and is reported
  // without hiding the error that came first otherwise, as in seed.ts.
  await session.logout().catch(() => undefined);
  let left: Error | undefined;
  try {
    const removed = await fetch(onLocalServer(credentials.resource), {
      method: "DELETE",
      headers: { authorization },
    });
    if (!removed.ok) left = await failure(removed);
    else await removed.body?.cancel();
  } catch (error) {
    left = error instanceof Error ? error : new Error(String(error));
  }
  if (failed !== undefined) {
    if (left)
      console.error(`Temporary client credentials left: ${left.message}`);
    throw failed instanceof Error
      ? failed
      : new Error("Preparing failed.", { cause: failed });
  }
  if (left)
    throw new Error(`Temporary client credentials left: ${left.message}`);
  return result as T;
}

// Runs `work` signed in to the person's account, and logs out after.
async function withAccount<T>(
  person: Person,
  work: (token: string, own: Controls) => Promise<T>,
): Promise<T> {
  const token = await account(person);
  let own: Controls | undefined;
  try {
    own = await controls(token);
    return await work(token, own);
  } finally {
    if (own) await logOut(token, own);
  }
}

// The layout of specification 1.2 and the agent's rights, as the person.
async function layout(person: Person): Promise<void> {
  await withAccount(person, (token, own) =>
    signedIn(token, own, personId(person), async (fetchFn) => {
      const setUp = await setUpPod(fetchFn, {
        pod: pod(person),
        owner: personId(person),
      });
      if (setUp.status !== "set-up")
        throw new Error(
          `Setting up ${pod(person)} stopped at ${setUp.at} (${setUp.reason.status}).`,
        );
      const entered = await enterAgent(
        fetchFn,
        appFolder(person),
        agentId(person),
      );
      if (entered.status !== "entered")
        throw new Error(
          `Entering the agent of ${person.pod} failed (${entered.status}).`,
        );
      const named = await nameDefaultAgent(
        fetchFn,
        personId(person),
        agentId(person),
      );
      if (named.status !== "named")
        throw new Error(
          `Naming the agent of ${person.pod} in the profile failed (${named.status}).`,
        );
      // A topic ACL a run's share left differs from the layout until
      // the readers are taken away below; it is checked after that.
    }),
  );
}

// The addresses of every item in the person's memory, in every
// container, read as the person.
async function itemAddresses(
  fetchFn: typeof fetch,
  person: Person,
): Promise<string[]> {
  const memory = `${appFolder(person)}memory/`;
  const containers = await list(fetchFn, memory);
  if (containers.status !== "ok")
    throw new Error(`Listing ${memory} failed (${containers.status}).`);
  const addresses: string[] = [];
  for (const container of containers.members.filter((m) => m.endsWith("/"))) {
    const items = await list(fetchFn, container);
    if (items.status !== "ok")
      throw new Error(`Listing ${container} failed (${items.status}).`);
    addresses.push(...items.members.filter((m) => !m.endsWith("/")));
  }
  return addresses;
}

/** What an item in the owner's memory holds that a run is checked for. */
export interface StoredItem {
  content: string;
  container: string;
  topic: string | null;
  memoryType: string;
  aboutOtherPerson: boolean;
  confirmation: string | null;
}

/**
 * Every item in the owner's memory, sorted by content, with the values
 * the check after a reset looks at (ADR-0051): where it lies, its topic,
 * its type and whether it is about another person. A resource that is
 * no item is listed with its address as content.
 */
export async function storedItems(): Promise<StoredItem[]> {
  const [owner] = people;
  const memory = `${appFolder(owner)}memory/`;
  return withAccount(owner, (token, own) =>
    signedIn(token, own, personId(owner), async (fetchFn) => {
      const items: StoredItem[] = [];
      for (const address of await itemAddresses(fetchFn, owner)) {
        const container = address.slice(memory.length).split("/")[0] ?? "";
        const resource = await read(fetchFn, address);
        if (resource.status !== "ok")
          throw new Error(`Reading ${address} failed (${resource.status}).`);
        let item: Record<string, unknown> = {};
        try {
          item = JSON.parse(resource.body) as Record<string, unknown>;
        } catch {
          // No item: listed by its address.
        }
        items.push({
          content: typeof item.content === "string" ? item.content : address,
          container,
          topic: typeof item.topic === "string" ? item.topic : null,
          memoryType:
            typeof item.memoryType === "string" ? item.memoryType : "",
          aboutOtherPerson: item.aboutOtherPerson === true,
          confirmation:
            typeof item.confirmation === "string" ? item.confirmation : null,
        });
      }
      return items.sort((a, b) => a.content.localeCompare(b.content));
    }),
  );
}

/** The content of every item in the owner's memory, sorted. */
export async function storedContents(): Promise<string[]> {
  return (await storedItems()).map((item) => item.content);
}

// Stores each content through `remember`, as the owner's agent.
async function rememberAll(
  token: string,
  own: Controls,
  owner: Person,
  contents: readonly string[],
  classification: DemoClassification,
): Promise<RememberedFact[]> {
  return signedIn(token, own, agentId(owner), async (fetchFn) => {
    const facts: RememberedFact[] = [];
    for (const content of contents) {
      const result = await remember(
        {
          fetch: fetchFn,
          appFolder: appFolder(owner),
          agent: agentId(owner),
          classifier: classification.classifier,
          classifierMismatch: classification.classifierMismatch,
        },
        content,
      );
      if (result.status !== "ok")
        throw new Error(`Storing a memory failed (${result.code}).`);
      facts.push(...result.facts);
    }
    return facts;
  });
}

/** Stores a memory as the owner's agent, as step 1 of the story does. */
export async function store(
  content: string,
  classification: DemoClassification = demoClassification,
): Promise<RememberedFact[]> {
  const [owner] = people;
  return withAccount(owner, (token, own) =>
    rememberAll(token, own, owner, [content], classification),
  );
}

/** Runs `work` signed in as the owner, the person (for the tests). */
export async function asOwner<T>(
  work: (fetchFn: typeof fetch) => Promise<T>,
): Promise<T> {
  const [owner] = people;
  return withAccount(owner, (token, own) =>
    signedIn(token, own, personId(owner), work),
  );
}

// The story's topics in the owner's Pod (step 4). `privacy.md` first, so
// that it never names a topic the list lacks; a topic's container before
// its entry, and a removed topic loses its container before its entry
// (ADR-0024). A topic container to remove is empty: the memories are
// removed before.
async function setStoryTopics(
  fetchFn: typeof fetch,
  owner: Person,
): Promise<void> {
  const kp = appFolder(owner);
  const stop = (at: string, status: string): never => {
    throw new Error(`Setting the story's topics stopped at ${at} (${status}).`);
  };
  const keep = storyTopics.map(([identifier]) => identifier);

  const privacyUrl = `${kp}settings/privacy.md`;
  const privacy = await read(fetchFn, privacyUrl);
  if (privacy.status !== "ok") return stop(privacyUrl, privacy.status);
  const asked = privacy.body.replace(
    /^always_ask:(?:[^\n]*)(?:\n {2}- [^\n]*)*$/m,
    "always_ask:\n  - health",
  );
  // Only the form the layout writes is rewritten; anything else stops
  // the run rather than leave Health not asked, or the YAML broken.
  if (!/^---\n[\s\S]*^always_ask:\n {2}- health\n---$/m.test(asked))
    return stop(privacyUrl, "always_ask not in the form of the layout");
  if (asked !== privacy.body) {
    const written = await write(fetchFn, privacyUrl, asked, {
      contentType: "text/markdown",
      ...(privacy.etag === null ? {} : { ifMatch: privacy.etag }),
    });
    if (written.status !== "written") return stop(privacyUrl, written.status);
  }

  for (const topic of keep) {
    const url = `${kp}memory/${topic}/`;
    const there = await aclAddress(fetchFn, url);
    if (there.status === "ok" || there.status === "no-acl") continue;
    if (there.status !== "not-found") return stop(url, there.status);
    const made = await write(fetchFn, url, "", { contentType: turtle });
    if (made.status !== "written") return stop(url, made.status);
  }

  const memory = `${kp}memory/`;
  const containers = await list(fetchFn, memory);
  if (containers.status !== "ok") return stop(memory, containers.status);
  for (const url of containers.members) {
    const topic = url.slice(memory.length, -1);
    if (!url.endsWith("/") || topic === "private" || keep.includes(topic))
      continue;
    const gone = await remove(fetchFn, url);
    if (gone.status !== "deleted" && gone.status !== "not-found")
      return stop(url, gone.status);
  }

  const listUrl = `${kp}settings/topics.ttl`;
  const before = await read(fetchFn, listUrl);
  if (before.status !== "ok") return stop(listUrl, before.status);
  const body = [
    "@prefix kp: <https://knowledge-pods.example/vocab#>.",
    "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#>.",
    "",
    ...storyTopics.map(
      ([identifier, label]) =>
        `<#${identifier}> a kp:Topic; kp:topicIdentifier "${identifier}"; rdfs:label "${label}".`,
    ),
    "",
  ].join("\n");
  if (before.body === body) return;
  const listed = await write(fetchFn, listUrl, body, {
    contentType: turtle,
    ...(before.etag === null ? {} : { ifMatch: before.etag }),
  });
  if (listed.status !== "written") return stop(listUrl, listed.status);
}

// The other people as the owner's contacts, with the default agent their
// profile names, and their access to the shared topic taken away
// (step 5). Both can run again: a contact entered is left, and a
// removal without a grant only puts the ACL and the directories right.
async function resetReaders(
  fetchFn: typeof fetch,
  owner: Person,
  readers: readonly Person[],
): Promise<void> {
  for (const reader of readers) {
    const person = personId(reader);
    const profile = await readContactProfile(fetch, person);
    if (profile.status !== "ok")
      throw new Error(
        `Reading the profile of ${reader.pod} failed (${profile.status}).`,
      );
    const added = await addContact(fetchFn, {
      kp: appFolder(owner),
      contact: {
        handle: reader.pod,
        name: profile.name,
        person,
        defaultAgent: profile.defaultAgent,
      },
    });
    if (added.status !== "added" && added.status !== "exists")
      throw new Error(
        `Entering ${reader.pod} as a contact failed (${added.status}).`,
      );
    // Every topic of the story: the stage can share any of them, and a
    // rehearsal may have.
    for (const [topic] of storyTopics) {
      const removed = await shareRemove(fetchFn, {
        kp: appFolder(owner),
        owner: personId(owner),
        topic,
        contact: { person, agents: [profile.defaultAgent] },
      });
      if (removed.status !== "removed")
        throw new Error(
          `Taking ${reader.pod}'s access to ${topic} away stopped at ${removed.at} (${removed.reason}).`,
        );
      // Access the owner tool does not write (memory/.acl, a class of
      // readers) would let the reader in without the review.
      if (removed.stillReads)
        throw new Error(
          `${reader.pod} still reads ${topic} through an ACL the owner tool does not write.`,
        );
    }
  }
}

// After the readers are taken away nobody reads: no grant in the record,
// no entry in the list of shared topics and no topic ACL of its own, so
// that the next share is a first reader's and the review runs. A grant
// for someone outside seed.json would otherwise survive the reset.
async function checkNobodyReads(
  fetchFn: typeof fetch,
  owner: Person,
): Promise<void> {
  const kp = appFolder(owner);
  const record = await readSharingRecord(fetchFn, kp);
  if (record.status === "ok" && record.grants.length > 0)
    throw new Error(
      `The sharing record still holds grants: ${record.grants.map((g) => `${g.topic} for ${g.person}`).join(", ")}.`,
    );
  if (record.status !== "ok" && record.status !== "none")
    throw new Error(`Reading the sharing record failed (${record.status}).`);
  const list = await readSharedTopicsList(fetchFn, kp);
  if (list.status !== "ok" || list.entries.length > 0)
    throw new Error(
      list.status === "ok"
        ? `Topics still on the list of shared topics: ${list.entries.map((e) => e.topic).join(", ")}.`
        : `Reading the list of shared topics failed (${list.status}).`,
    );
  for (const [topic] of storyTopics) {
    const acl = await readTopicAcl(fetchFn, `${kp}memory/${topic}/`);
    if (acl.status !== "none")
      throw new Error(`${topic} still has an ACL of its own (${acl.status}).`);
  }
}

/**
 * Prepares the Pods of seed.json for a run; the first person is the
 * owner whose memory the story starts from. Safe to run again: the
 * layout is left as it is; the topics, `privacy.md` and the contacts
 * are set to the story's; the readers' access to every topic of the
 * story is taken away; and the memories are removed and stored anew,
 * classified by `options.classification` (the demo's own when left
 * out).
 */
export async function prepare(
  options: { classification?: DemoClassification } = {},
): Promise<{
  removed: number;
  stored: RememberedFact[];
}> {
  await seed();
  for (const person of people) await layout(person);

  const [owner, ...readers] = people;
  return withAccount(owner, async (token, own) => {
    const removed = await signedIn(
      token,
      own,
      personId(owner),
      async (fetchFn) => {
        const addresses = await itemAddresses(fetchFn, owner);
        for (const address of addresses) {
          const gone = await remove(fetchFn, address);
          if (gone.status !== "deleted" && gone.status !== "not-found")
            throw new Error(`Removing ${address} failed (${gone.status}).`);
        }
        await setStoryTopics(fetchFn, owner);
        await resetReaders(fetchFn, owner, readers);
        await checkNobodyReads(fetchFn, owner);
        return addresses.length;
      },
    );
    const stored = await rememberAll(
      token,
      own,
      owner,
      preparedMemories,
      options.classification ?? demoClassification,
    );
    return { removed, stored };
  });
}

if (import.meta.main) {
  const { removed, stored } = await prepare();
  console.log(
    `Prepared ${people.map((p) => p.pod).join(", ")}: ${removed} memories removed, ${stored.length} stored.`,
  );
  // The check after a reset (ADR-0051): what the classification gave
  // each prepared memory, read back from the Pod.
  for (const item of await storedItems())
    console.log(
      `- "${item.content}": in ${item.container}, topic ${item.topic ?? "none"}, ${item.memoryType}${item.aboutOtherPerson ? ", about another person" : ""}${item.confirmation ? `, ${item.confirmation}` : ""}`,
    );
}
