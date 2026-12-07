// Prepares the demo's Pods for a run (task D.3; ADR-0051, "How the demo
// runs" in the specification "Demo and interface design"). It runs only
// against the local Solid server (`npm run solid` at the root), signed
// in with the demo's test accounts, and can run again before every run:
//
// 1. the people of seed.json exist (`seed`);
// 2. each Pod has the layout of specification 1.2, the person's default
//    agent is entered in its `#agents` blocks and named in the profile
//    (specification 1.3, steps 8 and 9), as `kp init` and the last steps
//    of `kp agent add --default` do, and its preferences document names
//    the documented classification (ADR-0056), as `kp config set` does,
//    so that a memory server with the same start values classifies;
// 3. the memories in the owner's Pod are removed, the items of the last
//    run among them;
// 4. the prepared memories are stored again through `remember`, as the
//    owner's agent, so that their classification comes from the model
//    of the documented setup (task 5.2), called as the memory server
//    calls it.
//
// Not here yet, each with what it waits for: taking the readers' access
// and the topic's entry in the list of shared topics away, as `kp share
// remove` does (task 4.1); the film's topics Product, Investors and
// Health (no command adds a topic yet); Jonas and Lea as Richard's
// contacts (`kp contact add`); the readers' source lists (ADR-0055).
import { Session } from "@inrupt/solid-client-authn-node";
import { list, read, remove } from "@knowledge-pods/core";
import {
  modelChecker,
  modelClassifier,
  remember,
  type Checker,
  type Classifier,
  type RememberedFact,
} from "@knowledge-pods/memory";
import {
  enterAgent,
  nameDefaultAgent,
  setClassification,
  setUpPod,
} from "@knowledge-pods/owner-tool";
import people from "../seed.json" with { type: "json" };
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

/** The memories that are in the owner's Pod before a run (step 3 of the story). */
export const preparedMemories = [
  "Jonas takes over the backend from Monday",
  "Pilot customer Sarah finds our pricing page confusing",
];

/**
 * The documented classification (ADR-0056; specification 1.5, the start
 * values): Ollama on this machine. The memory server of a run needs the
 * same start values, or it holds every memory back as a mismatch.
 */
export const documentedClassification = {
  endpoint: "http://localhost:11434/v1",
  model: "qwen3:14b",
} as const;

// The classifier of the documented setup, with a fetch without any
// session, as the memory server builds it: the endpoint never sees a
// Solid token.
const documentedClassifier = (): Classifier =>
  modelClassifier({ ...documentedClassification, fetch: globalThis.fetch });

// The check before a write of the memory server (task 5.3), with the
// same documented setup and the same fetch.
const documentedChecker = (): Checker =>
  modelChecker({ ...documentedClassification, fetch: globalThis.fetch });

const json = { "content-type": "application/json" };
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
      for (const key of ["endpoint", "model"] as const) {
        const set = await setClassification(fetchFn, {
          kp: appFolder(person),
          key,
          value: documentedClassification[key],
        });
        if (set.status !== "written")
          throw new Error(
            `Setting the classification ${key} of ${person.pod} failed (${set.status}).`,
          );
      }
      // What a run that shared a topic leaves, until the reset takes the
      // access away (task 4.1).
      if (setUp.aclDiffers.length > 0)
        console.warn(
          `ACLs that differ from the layout, left as they are: ${setUp.aclDiffers.join(", ")}`,
        );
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
  classifier: Classifier,
  checker: Checker,
): Promise<RememberedFact[]> {
  return signedIn(token, own, agentId(owner), async (fetchFn) => {
    const facts: RememberedFact[] = [];
    for (const content of contents) {
      const result = await remember(
        {
          fetch: fetchFn,
          appFolder: appFolder(owner),
          agent: agentId(owner),
          classifier,
          checker,
          // Step 2 wrote the same endpoint and model into the Pod.
          classifierMismatch: false,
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

/**
 * Stores a memory as the owner's agent, as step 1 of the story does;
 * `classifier` and `checker` replace the model in tests.
 */
export async function store(
  content: string,
  classifier: Classifier = documentedClassifier(),
  checker: Checker = documentedChecker(),
): Promise<RememberedFact[]> {
  const [owner] = people;
  return withAccount(owner, (token, own) =>
    rememberAll(token, own, owner, [content], classifier, checker),
  );
}

/**
 * Prepares the Pods of seed.json for a run; the first person is the
 * owner whose memory the story starts from. Safe to run again: the
 * layout is left as it is, the memories are removed and stored anew.
 * `classifier` and `checker` replace the model in tests.
 */
export async function prepare(
  classifier: Classifier = documentedClassifier(),
  checker: Checker = documentedChecker(),
): Promise<{
  removed: number;
  stored: RememberedFact[];
}> {
  await seed();
  for (const person of people) await layout(person);

  const [owner] = people;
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
        return addresses.length;
      },
    );
    const stored = await rememberAll(
      token,
      own,
      owner,
      preparedMemories,
      classifier,
      checker,
    );
    return { removed, stored };
  });
}

if (import.meta.main) {
  const { removed, stored } = await prepare();
  console.log(
    `Prepared ${people.map((p) => p.pod).join(", ")}: ${removed} memories removed, ${
      // A fact held already names an item, but writes none.
      stored.filter((fact) => fact.outcome !== "unchanged").length
    } stored.`,
  );
  // The check after a reset (ADR-0051): what the classification gave
  // each prepared memory, read back from the Pod.
  for (const item of await storedItems())
    console.log(
      `- "${item.content}": in ${item.container}, topic ${item.topic ?? "none"}, ${item.memoryType}${item.aboutOtherPerson ? ", about another person" : ""}${item.confirmation ? `, ${item.confirmation}` : ""}`,
    );
}
