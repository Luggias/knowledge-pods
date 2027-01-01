// A person of the enforcement matrix (plan task 5.4c, ADR-0043): a Pod
// and a WebID of their own on the local Solid server, set up with `kp
// setup`, and every step after that taken with the command line, as a
// user takes it. Files and the keychain are kept in memory; the memory
// server runs in this process, with an invented model.
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { run, type Deps } from "@knowledge-pods/cli";
import { startMemoryServer } from "@knowledge-pods/memory-server";
import {
  accountLogin,
  accountLogout,
  createClientCredentials,
} from "@knowledge-pods/owner-tool";
import {
  signInWith,
  type Credentials,
  type SignedIn,
} from "@knowledge-pods/signin";

/** What the invented model says about a text given to `remember`. */
export interface Fact {
  topic: string | null;
  sensitivity: "low" | "high";
  /** The new fact replaces the item it is compared with. */
  replaces?: true;
}

export interface Person {
  webId: string;
  /** The WebID of the person's default agent. */
  agentId: string;
  pod: string;
  /** The app folder of the Pod, `<pod>knowledge-pods/`. */
  folder: string;
  /** Signed in as the person. */
  self: SignedIn;
  /** Signed in as the person's default agent. */
  agent: SignedIn;
  /** Runs one command line; its exit code and what `--json` prints. */
  kp: (...argv: string[]) => Promise<{ exit: number; result: unknown }>;
  /** `kp remember`, with the classification given; the item's identifier. */
  remember: (content: string, fact: Fact) => Promise<string>;
  /** Answers questions on the terminal; without it, there is none. */
  answers: { with?: (question: string) => string };
  close: () => Promise<void>;
}

const password = "local-test-only";
const configFile = "/home/test/.config/knowledge-pods/config.json";
const agentFile = "/home/test/.config/knowledge-pods/agents/default.json";
const classification = {
  endpoint: "https://classifier.example/v1",
  model: "invented",
};

/** The model of the classification and of the check before a write. */
const modelOf =
  (facts: ReadonlyMap<string, Fact>): typeof fetch =>
  (_url, init) => {
    const { messages } = JSON.parse(init?.body as string) as {
      messages: { content: string }[];
    };
    const input = JSON.parse(messages[1]?.content ?? "") as
      { content: string } | { fact: { content: string } };
    const content = "fact" in input ? input.fact.content : input.content;
    const fact = facts.get(content);
    if (fact === undefined) throw new Error("a text the test did not give");
    const { topic, sensitivity, replaces } = fact;
    const answer =
      "fact" in input
        ? replaces === true
          ? { decision: "replace", item: 1 }
          : { decision: "add", item: null }
        : {
            facts: [
              {
                content,
                topic,
                proposedTopic: null,
                memoryType: "semantic",
                sensitivity,
                confidence: 0.9,
                aboutOtherPerson: false,
                onwardSharing: "allowed",
                tags: [],
              },
            ],
          };
    return Promise.resolve(
      Response.json({
        choices: [{ message: { content: JSON.stringify(answer) } }],
      }),
    );
  };

/**
 * A new person with an account of test/seed.json: a new Pod, whose
 * WebID lies in it, then `kp setup`.
 */
export async function person(base: string, account: string): Promise<Person> {
  const email = `${account}@example.test`;
  const login = await accountLogin(fetch, base, email, password);
  if (login.status !== "ok") throw new Error(login.status);
  const authorization = { authorization: login.account.token };
  const { controls } = (await (
    await fetch(`${base}.account/`, { headers: authorization })
  ).json()) as { controls: { account: { pod: string } } };
  const created = (await (
    await fetch(controls.account.pod, {
      method: "POST",
      headers: { ...authorization, "content-type": "application/json" },
      body: JSON.stringify({
        name: `e${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`,
      }),
    })
  ).json()) as { pod?: string; webId?: string };
  const { pod, webId } = created;
  if (pod === undefined || webId === undefined)
    throw new Error("the Solid server created no Pod");
  const own = await createClientCredentials(
    fetch,
    login.account,
    "the evaluation",
    webId,
  );
  await accountLogout(fetch, login.account);
  if (own.status !== "ok") throw new Error(own.status);

  const files = new Map([
    [
      configFile,
      JSON.stringify({
        webid: webId,
        pod,
        "classification.endpoint": classification.endpoint,
        "classification.model": classification.model,
      }),
    ],
  ]);
  const keychain = new Map<string, string>();
  const agentFiles = new Map<string, Credentials>();
  const facts = new Map<string, Fact>();
  const answers: Person["answers"] = {};
  const servers: Promise<{ close: () => Promise<void> }>[] = [];
  const out: string[] = [];
  const err: string[] = [];
  const credentialsOf = (path: string) => {
    const credentials = agentFiles.get(path);
    if (credentials === undefined) throw new Error(`no ${path}`);
    return credentials;
  };
  const deps: Deps = {
    env: {},
    platform: "linux",
    home: "/home/test",
    readFile: (path) => files.get(path) ?? null,
    writeFile: (path, content) => files.set(path, content),
    keychain: {
      get: (name) => Promise.resolve(keychain.get(name) ?? null),
      set: (name, value) => {
        keychain.set(name, value);
        return Promise.resolve();
      },
      delete: (name) => Promise.resolve(keychain.delete(name)),
    },
    interactive: false,
    ask: (question) =>
      answers.with === undefined
        ? Promise.reject(new Error(`unexpected: ${question}`))
        : Promise.resolve(answers.with(question)),
    out: (text) => out.push(text),
    err: (text) => err.push(text),
    fetch,
    randomUUID: () => crypto.randomUUID(),
    readCredentials: (path) => agentFiles.get(path) ?? null,
    writeCredentials: (path, credentials) => agentFiles.set(path, credentials),
    signInAgent: (path) => signInWith(credentialsOf(path), path),
    memoryTransport: () => {
      const [client, server] = InMemoryTransport.createLinkedPair();
      servers.push(
        startMemoryServer({
          values: {
            webid: webId,
            pod,
            agent: "default",
            credentials: agentFile,
            classification,
            chat: {},
            speech: {},
          },
          signIn: (path) => signInWith(credentialsOf(path), path),
          classification: { fetch: modelOf(facts) },
        }).then(async (memory) => {
          await memory.server.connect(server);
          return memory;
        }),
      );
      return client;
    },
  };

  const kp: Person["kp"] = async (...argv) => {
    deps.interactive = answers.with !== undefined;
    out.length = 0;
    err.length = 0;
    const exit = await run([...argv, "--json"], deps);
    for (const memory of servers.splice(0)) await (await memory).close();
    return { exit, result: JSON.parse(out.at(-1) ?? "null") as unknown };
  };

  answers.with = (question) => (/mail/i.test(question) ? email : password);
  const setup = await kp("setup");
  delete answers.with;
  if (setup.exit !== 0)
    throw new Error(`kp setup: ${JSON.stringify(setup.result)}`);

  const self = await signInWith(own.credentials, "the evaluation");
  const agent = await signInWith(credentialsOf(agentFile), agentFile);
  return {
    webId,
    agentId: agent.webId,
    pod,
    folder: `${pod}knowledge-pods/`,
    self,
    agent,
    kp,
    answers,
    remember: async (content, fact) => {
      facts.set(content, fact);
      const { exit, result } = await kp("remember", content);
      const { facts: stored, warnings } = result as {
        facts?: { identifier: string; topic: string | null }[];
        warnings?: string[];
      };
      const [item] = stored ?? [];
      // A warning would mean the model given here was not used.
      if (
        exit !== 0 ||
        stored?.length !== 1 ||
        warnings?.length !== 0 ||
        item?.topic !== fact.topic
      )
        throw new Error(`kp remember: ${JSON.stringify(result)}`);
      return item.identifier;
    },
    close: async () => {
      await self.close();
      await agent.close();
    },
  };
}
