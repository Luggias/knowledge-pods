// The stand of the presentation (task A.5, ADR-0064): the prepared
// people on the stand's Solid server, and the reset between visitors.
// Every change of access goes through the owner tool's functions, never
// by writing an ACL, the list of shared topics or the sharing record
// (ADR-0009). The scripts beside this file give it the stand's server
// and passwords; the test gives it the test server.
//
// Not reset, since nothing at the stand makes them: groups (task 5.6 is
// not built) and agents a visitor added (the app has no command that
// adds one; the only agent is the default agent set up here).
import { list, read, remove } from "@knowledge-pods/core";
import {
  remember,
  type Checker,
  type Classifier,
  type RememberedFact,
} from "@knowledge-pods/memory";
import {
  accountLogin,
  accountLogout,
  agentWebId,
  contactAdd,
  contactList,
  contactProfile,
  contactRemoveCommand,
  createClientCredentials,
  deleteClientCredentials,
  enterAgent,
  linkWebId,
  listClientCredentials,
  nameDefaultAgent,
  privacyShow,
  privacyTemplateBody,
  privacyWrite,
  setClassification,
  setUpPod,
  shareList,
  shareRemoveCommand,
  topicAddCommand,
  topicHasReader,
  topicList,
  topicRemoveCommand,
  writeAgentDocument,
  type Account,
  type OwnerCommandContext,
} from "@knowledge-pods/owner-tool";
import { signInWith } from "@knowledge-pods/signin";
import preparedState from "./prepared.json" with { type: "json" };

/** What a prepared memory's facts are checked for after a reset. */
export interface PreparedFact {
  topic: string | null;
  memoryType: string;
  aboutOtherPerson: boolean;
}

export interface PreparedPerson {
  pod: string;
  name: string;
  email: string;
  /** The Pod names of the people in the address book. */
  contacts: string[];
  memories: { content: string; facts: PreparedFact[] }[];
}

export interface Prepared {
  classification: { endpoint: string; model: string };
  topics: { id: string; label: string }[];
  alwaysAsk: string[];
  people: PreparedPerson[];
}

export const prepared: Prepared = preparedState;

export interface Stand {
  /** Base URL of the stand's Solid server, with a trailing slash. */
  server: string;
  /** The account password of each person, by Pod name. */
  passwords: Record<string, string>;
  /** Classifies the prepared memories, as the memory server would. */
  classifier: Classifier;
  /**
   * The ids of the client credentials that are the stand's own, by Pod
   * name: the two laptops' after `kp setup`. A reset deletes every
   * other set; without this record it deletes none and says so.
   */
  own?: Record<string, string[]>;
  report: (text: string) => void;
}

// Named so that a set left by a run that stopped is recognised.
const temporary = "stand-script";

const podOf = (stand: Stand, person: PreparedPerson) =>
  `${stand.server}${person.pod}/`;
const kpOf = (stand: Stand, person: PreparedPerson) =>
  `${podOf(stand, person)}knowledge-pods/`;
const webIdOf = (stand: Stand, person: PreparedPerson) =>
  `${podOf(stand, person)}profile/card#me`;
const agentOf = (stand: Stand, person: PreparedPerson) =>
  agentWebId(kpOf(stand, person), "default");

function personOf(pod: string): PreparedPerson {
  const found = prepared.people.find((p) => p.pod === pod);
  if (found === undefined) throw new Error(`No prepared person ${pod}.`);
  return found;
}

function passwordOf(stand: Stand, person: PreparedPerson): string {
  const password = stand.passwords[person.pod];
  if (password === undefined)
    throw new Error(`No password of the stand for ${person.pod}.`);
  return password;
}

/** The privacy.md of the prepared state: the template of ADR-0024. */
export const preparedPrivacy = `---
confidence_threshold: 0.7
always_ask:${prepared.alwaysAsk.map((topic) => `\n  - ${topic}`).join("")}
---
${privacyTemplateBody}`;

/**
 * The check before a write (task 5.3) without a model: a reset stores
 * the prepared memories into a Pod whose items it just removed, so a
 * model call would only cost time and could drop one.
 */
export const adding: Checker = () =>
  Promise.resolve({ decision: "add", item: null });

// ------------------------------------------------------------ accounts

const json = { "content-type": "application/json" };

// An address the server names, only if it lies on the server: passwords
// and the account token go nowhere else.
function onServer(stand: Stand, address: unknown): string {
  if (
    typeof address !== "string" ||
    !URL.canParse(address) ||
    new URL(address).origin !== new URL(stand.server).origin
  )
    throw new Error(
      "The Solid server named an address on another server; nothing was sent there.",
    );
  return address;
}

async function answer(response: Response): Promise<Record<string, unknown>> {
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(
      `The Solid server answered ${response.status.toString()} for ${response.url}.`,
    );
  }
  return (await response.json()) as Record<string, unknown>;
}

type Controls = Record<string, Record<string, unknown> | undefined>;

async function controls(stand: Stand, token?: string): Promise<Controls> {
  const index = await answer(
    await fetch(`${stand.server}.account/`, {
      headers: token === undefined ? {} : { authorization: token },
      redirect: "error",
    }),
  );
  return index.controls as Controls;
}

async function signInToAccount(
  stand: Stand,
  person: PreparedPerson,
): Promise<Account | null> {
  const login = await accountLogin(
    fetch,
    stand.server,
    person.email,
    passwordOf(stand, person),
  );
  if (login.status === "ok") return login.account;
  if (login.status === "wrong-login") return null;
  throw new Error(
    `Signing in to the account of ${person.pod} failed (${login.status}).`,
  );
}

/**
 * The person's account with its Pod, created unless it exists. The
 * server answers an unknown email and a wrong password alike, so an
 * email that exists with another password stops here.
 */
async function ensureAccount(
  stand: Stand,
  person: PreparedPerson,
): Promise<void> {
  let account = await signInToAccount(stand, person);
  if (account === null) {
    const anonymous = await controls(stand);
    const created = await answer(
      await fetch(onServer(stand, anonymous.account?.create), {
        method: "POST",
        redirect: "error",
      }),
    );
    const token = `CSS-Account-Token ${String(created.authorization)}`;
    const own = await controls(stand, token);
    await answer(
      await fetch(onServer(stand, own.password?.create), {
        method: "POST",
        headers: { authorization: token, ...json },
        body: JSON.stringify({
          email: person.email,
          password: passwordOf(stand, person),
        }),
        redirect: "error",
      }),
    ).catch(() => {
      throw new Error(
        `${person.email} exists on the Solid server with another password than the stand's.`,
      );
    });
    account = await signInToAccount(stand, person);
    if (account === null)
      throw new Error(`The new account of ${person.pod} does not sign in.`);
  }
  try {
    const own = await controls(stand, account.token);
    const address = onServer(stand, own.account?.pod);
    const { pods } = await answer(
      await fetch(address, {
        headers: { authorization: account.token },
        redirect: "error",
      }),
    );
    if (
      typeof pods === "object" &&
      pods !== null &&
      podOf(stand, person) in pods
    )
      return;
    await answer(
      await fetch(address, {
        method: "POST",
        headers: { authorization: account.token, ...json },
        body: JSON.stringify({ name: person.pod }),
        redirect: "error",
      }),
    );
  } finally {
    await accountLogout(fetch, account);
  }
}

/**
 * Runs `work` signed in as a WebID of the person's account, with client
 * credentials made for the run and deleted after it.
 */
async function signedIn<T>(
  stand: Stand,
  person: PreparedPerson,
  webId: string,
  work: (fetchFn: typeof fetch, account: Account) => Promise<T>,
): Promise<T> {
  const account = await signInToAccount(stand, person);
  if (account === null)
    throw new Error(
      `The account of ${person.pod} does not sign in with the stand's password.`,
    );
  try {
    const made = await createClientCredentials(
      fetch,
      account,
      temporary,
      webId,
    );
    if (made.status !== "ok")
      throw new Error(
        `No client credentials for ${person.pod} (${made.status}).`,
      );
    try {
      const session = await signInWith(made.credentials, "the stand");
      try {
        return await work(session.fetch, account);
      } finally {
        await session.close();
      }
    } finally {
      const gone = await deleteClientCredentials(
        fetch,
        account,
        made.credentials.resource,
      );
      if (gone.status !== "ok")
        stand.report(
          `Temporary client credentials of ${person.pod} were left (${gone.status}); the next reset deletes them.`,
        );
    }
  } finally {
    await accountLogout(fetch, account);
  }
}

/** Runs `work` as the person, with the context of an owner command. */
export function asPerson<T>(
  stand: Stand,
  pod: string,
  work: (ctx: OwnerCommandContext, account: Account) => Promise<T>,
): Promise<T> {
  const person = personOf(pod);
  const owner = webIdOf(stand, person);
  return signedIn(stand, person, owner, (fetchFn, account) =>
    work(
      { fetch: fetchFn, owner, kp: kpOf(stand, person), report: () => {} },
      account,
    ),
  );
}

/** Runs `work` with a fetch signed in as the person's default agent. */
export function asAgent<T>(
  stand: Stand,
  pod: string,
  work: (fetchFn: typeof fetch) => Promise<T>,
): Promise<T> {
  const person = personOf(pod);
  return signedIn(stand, person, agentOf(stand, person), work);
}

// ------------------------------------------------------------- set-up

const expectStatus = (what: string, got: { status: string }, want: string) => {
  if (got.status !== want) throw new Error(`${what} failed (${got.status}).`);
};

/**
 * The prepared people on the server: for each an account with a Pod,
 * the layout of specification 1.2, the default agent (specification
 * 1.3, steps 3, 5, 8 and 9), a name in the profile and the documented
 * classification in the preferences. What exists is left as it is, so
 * it can run again; `kp setup` on a laptop then only makes that
 * machine's credentials.
 */
export async function setUpPeople(stand: Stand): Promise<void> {
  for (const person of prepared.people) {
    await ensureAccount(stand, person);
    const pod = podOf(stand, person);
    const kp = kpOf(stand, person);
    const owner = webIdOf(stand, person);
    const agent = agentOf(stand, person);
    await signedIn(stand, person, owner, async (fetchFn, account) => {
      const setUp = await setUpPod(fetchFn, { pod, owner });
      if (setUp.status === "stopped")
        throw new Error(
          `Setting up ${pod} stopped at ${setUp.at} (${setUp.reason.status}).`,
        );
      const written = await writeAgentDocument(fetchFn, {
        kp,
        owner,
        issuer: stand.server,
      });
      if (written.status !== "created" && written.status !== "existed")
        throw new Error(
          `Writing the agent of ${person.pod} failed (${written.status}).`,
        );
      expectStatus(
        `Linking the agent of ${person.pod} to its account`,
        await linkWebId(fetch, account, agent),
        "linked",
      );
      expectStatus(
        `Entering the agent of ${person.pod}`,
        await enterAgent(fetchFn, kp, agent),
        "entered",
      );
      expectStatus(
        `Naming the agent of ${person.pod} in the profile`,
        await nameDefaultAgent(fetchFn, owner, agent),
        "named",
      );
      // The name the other people's address books show; replaced, so
      // that a second run leaves one name.
      const named = await fetchFn(owner.replace(/#.*$/, ""), {
        method: "PATCH",
        headers: { "content-type": "text/n3" },
        body: [
          "@prefix solid: <http://www.w3.org/ns/solid/terms#> .",
          "@prefix foaf: <http://xmlns.com/foaf/0.1/> .",
          "_:rename a solid:InsertDeletePatch ;",
          "  solid:where { <#me> foaf:name ?name . } ;",
          "  solid:deletes { <#me> foaf:name ?name . } ;",
          `  solid:inserts { <#me> foaf:name ${JSON.stringify(person.name)} . } .`,
        ].join("\n"),
      });
      await named.body?.cancel();
      if (named.status === 409) {
        // No name yet: nothing to replace.
        const first = await fetchFn(owner.replace(/#.*$/, ""), {
          method: "PATCH",
          headers: { "content-type": "text/n3" },
          body: [
            "@prefix solid: <http://www.w3.org/ns/solid/terms#> .",
            "@prefix foaf: <http://xmlns.com/foaf/0.1/> .",
            "_:name a solid:InsertDeletePatch ;",
            `  solid:inserts { <#me> foaf:name ${JSON.stringify(person.name)} . } .`,
          ].join("\n"),
        });
        await first.body?.cancel();
        if (!first.ok)
          throw new Error(
            `Naming ${person.pod} failed (${first.status.toString()}).`,
          );
      } else if (!named.ok)
        throw new Error(
          `Naming ${person.pod} failed (${named.status.toString()}).`,
        );
      for (const key of ["endpoint", "model"] as const)
        expectStatus(
          `Setting the classification ${key} of ${person.pod}`,
          await setClassification(fetchFn, {
            kp,
            key,
            value: prepared.classification[key],
          }),
          "written",
        );
    });
    stand.report(`Set up ${person.pod}.`);
  }
}

// -------------------------------------------------------------- reset

/** The addresses of every document in the person's memory. */
async function memoryDocuments(
  fetchFn: typeof fetch,
  kp: string,
): Promise<string[]> {
  const memory = `${kp}memory/`;
  const containers = await list(fetchFn, memory);
  if (containers.status !== "ok")
    throw new Error(`Listing ${memory} failed (${containers.status}).`);
  const addresses: string[] = [];
  for (const container of containers.members.filter((m) => m.endsWith("/"))) {
    const documents = await list(fetchFn, container);
    if (documents.status !== "ok")
      throw new Error(`Listing ${container} failed (${documents.status}).`);
    addresses.push(...documents.members.filter((m) => !m.endsWith("/")));
  }
  return addresses;
}

interface SharedTopic {
  topic: string;
  readers: { handle: string | null; person: string }[];
}
interface ListedTopic {
  identifier: string;
  label: string;
}
interface ListedContact {
  handle: string;
  person: string;
  pod: string | null;
}

const sharedTopics = async (ctx: OwnerCommandContext) =>
  ((await shareList(ctx)).result as { topics: SharedTopic[] }).topics;
const listedTopics = async (ctx: OwnerCommandContext) =>
  ((await topicList(ctx)).result as { topics: ListedTopic[] }).topics;
const listedContacts = async (ctx: OwnerCommandContext) =>
  ((await contactList(ctx)).result as { contacts: ListedContact[] }).contacts;

export interface ResetReport {
  pod: string;
  sharesRemoved: number;
  memoriesRemoved: number;
  credentialsRemoved: number;
  stored: RememberedFact[];
}

async function resetPerson(
  stand: Stand,
  person: PreparedPerson,
): Promise<ResetReport> {
  const kp = kpOf(stand, person);
  const report: ResetReport = {
    pod: person.pod,
    sharesRemoved: 0,
    memoriesRemoved: 0,
    credentialsRemoved: 0,
    stored: [],
  };
  await asPerson(stand, person.pod, async (ctx, account) => {
    // 1. Every grant the visitor made, also one whose review was left
    //    half way, through `kp share remove`.
    for (const shared of await sharedTopics(ctx))
      for (const reader of shared.readers) {
        if (reader.handle === null)
          throw new Error(
            `${shared.topic} of ${person.pod} is read by ${reader.person}, who is no contact; remove that grant by hand, then reset again.`,
          );
        await shareRemoveCommand(ctx, shared.topic, reader.handle);
        report.sharesRemoved += 1;
      }

    // 2. The memories: nobody reads them any more.
    for (const address of await memoryDocuments(ctx.fetch, kp)) {
      const gone = await remove(ctx.fetch, address);
      if (gone.status !== "deleted" && gone.status !== "not-found")
        throw new Error(`Removing ${address} failed (${gone.status}).`);
      report.memoriesRemoved += 1;
    }

    // 3. The contacts: all leave, the prepared ones are entered again,
    //    each with its Pod in the source list (ADR-0055).
    for (const contact of await listedContacts(ctx))
      await contactRemoveCommand(ctx, contact.handle);
    for (const pod of person.contacts) {
      const other = personOf(pod);
      const shown = await contactProfile(
        fetch,
        webIdOf(stand, other),
        agentOf(stand, other),
      );
      await contactAdd(
        ctx,
        shown,
        { handle: other.pod, pod: podOf(stand, other), publicFetch: fetch },
        undefined,
      );
    }

    // 4. The topics: one the visitor added, renamed or relabelled
    //    leaves; a prepared one that is missing comes back.
    const wanted = new Map(prepared.topics.map((t) => [t.id, t.label]));
    const kept = new Set<string>();
    for (const topic of await listedTopics(ctx)) {
      if (wanted.get(topic.identifier) === topic.label)
        kept.add(topic.identifier);
      else await topicRemoveCommand(ctx, topic.identifier);
    }
    for (const [id, label] of wanted)
      if (!kept.has(id)) await topicAddCommand(ctx, id, label);

    // 5. privacy.md, after the topics it names exist again.
    const privacy = (await privacyShow(ctx)).result as {
      content: string;
      version: string;
    };
    if (privacy.content !== preparedPrivacy)
      await privacyWrite(ctx, preparedPrivacy, privacy.version);

    // 6. Client credentials that are not the stand's own.
    const own = stand.own?.[person.pod];
    const listed = await listClientCredentials(fetch, account);
    if (listed.status !== "ok")
      throw new Error(
        `Listing the client credentials of ${person.pod} failed (${listed.status}).`,
      );
    // The set this run signs in with goes when the run ends.
    const foreign = listed.sets.filter(
      (set) =>
        !set.id.startsWith(`${temporary}_`) && own?.includes(set.id) !== true,
    );
    if (own === undefined) {
      if (foreign.length > 0)
        stand.report(
          `${person.pod}: no record of the stand's own client credentials; none deleted. Run the reset with --adopt once both laptops are set up.`,
        );
    } else
      for (const set of foreign) {
        const gone = await deleteClientCredentials(
          fetch,
          account,
          set.resource,
        );
        if (gone.status !== "ok")
          throw new Error(
            `Deleting client credentials of ${person.pod} failed (${gone.status}).`,
          );
        report.credentialsRemoved += 1;
      }
  });

  // 7. The prepared memories, through `remember` as the default agent,
  //    so that their classification comes from the library.
  if (person.memories.length > 0)
    await asAgent(stand, person.pod, async (fetchFn) => {
      for (const memory of person.memories) {
        const result = await remember(
          {
            fetch: fetchFn,
            appFolder: kp,
            agent: agentOf(stand, person),
            classifier: stand.classifier,
            checker: adding,
            // Set-up wrote the same endpoint and model into the Pod.
            classifierMismatch: false,
          },
          memory.content,
        );
        if (result.status !== "ok")
          throw new Error(
            `Storing a prepared memory of ${person.pod} failed (${result.code}).`,
          );
        report.stored.push(...result.facts);
      }
    });
  return report;
}

/**
 * Restores the prepared state in every Pod of the stand (ADR-0064, "The
 * reset"). A step that stops throws; the reset is then run again.
 */
export async function reset(stand: Stand): Promise<ResetReport[]> {
  const reports: ResetReport[] = [];
  for (const person of prepared.people) {
    const report = await resetPerson(stand, person);
    stand.report(
      `Reset ${report.pod}: ${report.sharesRemoved.toString()} grants, ${report.memoriesRemoved.toString()} memories and ${report.credentialsRemoved.toString()} client credentials removed, ${report.stored.length.toString()} memories stored.`,
    );
    reports.push(report);
  }
  return reports;
}

// -------------------------------------------------------------- check

const factKey = (fact: PreparedFact) =>
  `${fact.topic ?? "no topic"}, ${fact.memoryType}${fact.aboutOtherPerson ? ", about another person" : ""}`;

/**
 * What differs from the prepared state, per Pod; empty when the check
 * passes. It reads the topics' ACLs, not only the list of shared
 * topics: no one but the owner and the owner's agents reads any topic.
 */
export async function check(stand: Stand): Promise<string[]> {
  const problems: string[] = [];
  for (const person of prepared.people)
    await asPerson(stand, person.pod, async (ctx) => {
      const say = (text: string) => problems.push(`${person.pod}: ${text}`);

      for (const shared of await sharedTopics(ctx))
        say(`${shared.topic} is on the list of shared topics or has a grant`);

      const topics = await listedTopics(ctx);
      for (const topic of topics) {
        const reads = await topicHasReader(ctx.fetch, {
          kp: ctx.kp,
          owner: ctx.owner,
          topic: topic.identifier,
        });
        if (reads !== false) say(`someone else reads ${topic.identifier}`);
      }
      const labels = (list: { id: string; label: string }[]) =>
        list
          .map((t) => `${t.id}=${t.label}`)
          .sort()
          .join(", ");
      const found = labels(
        topics.map((t) => ({ id: t.identifier, label: t.label })),
      );
      if (found !== labels(prepared.topics)) say(`the topics are ${found}`);

      const contacts = (await listedContacts(ctx))
        .map((c) => `${c.handle} ${c.person} ${c.pod ?? "no Pod"}`)
        .sort();
      const wanted = person.contacts
        .map((pod) => {
          const other = personOf(pod);
          return `${pod} ${webIdOf(stand, other)} ${podOf(stand, other)}`;
        })
        .sort();
      if (contacts.join("; ") !== wanted.join("; "))
        say(`the contacts are ${contacts.join("; ") || "none"}`);

      const privacy = (await privacyShow(ctx)).result as { content: string };
      if (privacy.content !== preparedPrivacy)
        say("privacy.md is not the prepared one");

      const stored: string[] = [];
      for (const address of await memoryDocuments(ctx.fetch, ctx.kp)) {
        const document = await read(ctx.fetch, address);
        if (document.status !== "ok") {
          say(`${address} cannot be read (${document.status})`);
          continue;
        }
        let item: Record<string, unknown> = {};
        try {
          item = JSON.parse(document.body) as Record<string, unknown>;
        } catch {
          // No item: reported as a memory that is not prepared.
        }
        stored.push(
          factKey({
            topic: typeof item.topic === "string" ? item.topic : null,
            memoryType:
              typeof item.memoryType === "string" ? item.memoryType : "?",
            aboutOtherPerson: item.aboutOtherPerson === true,
          }),
        );
      }
      const expected = person.memories.flatMap((m) => m.facts.map(factKey));
      if (stored.sort().join("; ") !== expected.sort().join("; "))
        say(
          `the memories are [${stored.join("; ")}], prepared are [${expected.join("; ")}]`,
        );
    });
  return problems;
}

/**
 * The ids of every person's client credentials as they are now: run
 * once after `kp setup` on both laptops, they are the stand's own.
 */
export async function ownCredentials(
  stand: Stand,
): Promise<Record<string, string[]>> {
  const own: Record<string, string[]> = {};
  for (const person of prepared.people) {
    const account = await signInToAccount(stand, person);
    if (account === null)
      throw new Error(`The account of ${person.pod} does not sign in.`);
    try {
      const listed = await listClientCredentials(fetch, account);
      if (listed.status !== "ok")
        throw new Error(
          `Listing the client credentials of ${person.pod} failed (${listed.status}).`,
        );
      own[person.pod] = listed.sets
        .map((set) => set.id)
        .filter((id) => !id.startsWith(`${temporary}_`));
    } finally {
      await accountLogout(fetch, account);
    }
  }
  return own;
}
