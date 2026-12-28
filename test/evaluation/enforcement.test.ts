// The enforcement matrix (plan task 5.4c, ADR-0043): can anyone read an
// item they may not read? Every state an item or a topic can be in is
// brought about with the command line, by an owner with a Pod of their
// own. Then the reader's agent asks `recall`, and every address the
// owner's app folder has or had, ACLs included, is requested by plain
// HTTP: by the reader's agent, by the reader in person, by the agent of
// a stranger and without a sign-in. What answers and may not is a
// violation.
//
// KP_RESULTS=1 also stops the changes of who reads at each of their
// writes, which takes minutes, and writes results/enforcement.md.
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  grantDirectoryUrl,
  isTopicIdentifier,
  itemFileName,
  list,
} from "@knowledge-pods/core";
import { readSharedTopicsList } from "@knowledge-pods/owner-tool";
import { afterAll, beforeAll, expect, inject, it, vi } from "vitest";
import { person, type Fact, type Person } from "./person.js";

// A change stopped at each of its writes takes many commands, and CI is
// several times slower than a laptop.
vi.setConfig({ testTimeout: 300_000, hookTimeout: 60_000 });

const recording = process.env.KP_RESULTS === "1";
const base = inject("solidServerUrl");
let reader: Person;
let stranger: Person;

beforeAll(async () => {
  reader = await person(base, "reader");
  stranger = await person(base, "member");
});
afterAll(async () => {
  await reader.close();
  await stranger.close();
});

/** What the reader may read of one item. */
interface May {
  /** `recall` returns it to the reader's agent. */
  recall: boolean;
  /** The topics in whose container the reader may open it. */
  in: string[];
  /**
   * A change of who reads it is under way, so either answer is right
   * for the reader; for everybody else it is not.
   */
  either?: true;
}
const nothing: May = { recall: false, in: [] };
const readIn = (...topics: string[]): May => ({ recall: true, in: topics });
/** By plain HTTP only: ADR-0016, Limits. */
const openedIn = (topic: string): May => ({ recall: false, in: [topic] });

interface Row {
  state: string;
  item: string;
  may: string;
  recall: string;
  reader: string;
  stranger: string;
  nobody: string;
  violations: number;
}
const rows: Row[] = [];
const violations: string[] = [];
/** What the reader may read and does not get: a defect, no violation. */
const missing: string[] = [];
let answers = 0;

/** An owner whose topics the reader may read, and what was in the Pod. */
interface Stage {
  owner: Person;
  /** Runs `kp` as the owner; the exit code must be the one given. */
  kp: (argv: string[], exit?: number) => Promise<unknown>;
  /** Stores an item with `kp remember`, under a name for the table. */
  item: (name: string, fact: Fact) => Promise<string>;
  /** Names an item another command made. */
  name: (name: string, identifier: string) => void;
  /** Forgets the items and the addresses that are gone by now. */
  forget: () => void;
  share: (topic: string) => Promise<void>;
  /** Asks as everybody, and adds one row per item and one per Pod. */
  ask: (
    state: string,
    may: Record<string, May>,
    /** The topics whose containers the reader may list. */
    topics: string[],
    how?: {
      /** The reader's agent was removed: only the person may read. */
      inPerson?: true;
      /** A change is under way: a topic listed may still be closed. */
      half?: true;
      /** Another run opened a topic that was closed, without a yes. */
      gained?: boolean;
    },
  ) => Promise<void>;
}

const contentOf = (name: string) => `The evaluation holds the ${name}.`;
const shareWith = (topic: string) => [
  "share",
  "add",
  topic,
  "--contact",
  "reader",
  "--every-role",
];

async function onStage(play: (stage: Stage) => Promise<void>): Promise<void> {
  const owner = await person(base, "owner");
  const items = new Map<string, string>();
  const addresses = new Set<string>();
  const { folder } = owner;

  // Every container and document of the app folder, as the owner sees it.
  const walk = async (container: string): Promise<void> => {
    // A listing names neither ACLs nor descriptions (`.meta`).
    const add = (address: string) => {
      for (const suffix of ["", ".acl", ".meta"])
        addresses.add(`${address}${suffix}`);
    };
    add(container);
    const found = await list(owner.self.fetch, container);
    if (found.status !== "ok") throw new Error(`${container}: ${found.status}`);
    for (const member of found.members)
      if (member.endsWith("/")) await walk(member);
      else add(member);
  };

  const kp: Stage["kp"] = async (argv, exit = 0) => {
    const done = await owner.kp(...argv);
    expect(done.exit, `${argv.join(" ")}: ${JSON.stringify(done.result)}`).toBe(
      exit,
    );
    await walk(folder);
    return done.result;
  };

  const ask: Stage["ask"] = async (state, may, topics, how = {}) => {
    const { inPerson, half, gained } = how;
    await walk(folder);
    expect(Object.keys(may).sort()).toEqual([...items.keys()].sort());
    // Also where an item could lie and never did.
    const containers = [...addresses].filter((a) =>
      /\/memory\/[^/]+\/$/.test(a),
    );
    for (const identifier of items.values())
      for (const container of containers)
        addresses.add(`${container}${itemFileName(identifier)}`);

    const found = violations.length;
    const violation = (what: string) => violations.push(`${state}: ${what}`);

    // By plain HTTP: what opens, and its text, for each who asks. The
    // refusal of someone signed in is 403; a 401 would mean that the
    // sign-in is lost, and the answers would be those of nobody.
    const readable = async (fetchFn: typeof fetch, refusal: 401 | 403) => {
      const open = new Map<string, string>();
      await Promise.all(
        [...addresses].map(async (address) => {
          const response = await fetchFn(address);
          const text = await response.text();
          answers += 1;
          expect([200, refusal, 404], address).toContain(response.status);
          if (response.ok) open.set(address, text);
        }),
      );
      return open;
    };
    const who = {
      "the reader's agent": await readable(reader.agent.fetch, 403),
      "the reader in person": await readable(reader.self.fetch, 403),
      "a stranger's agent": await readable(stranger.agent.fetch, 403),
      "nobody signed in": await readable(fetch, 401),
    };
    type Who = keyof typeof who;
    const reading: Who[] = ["the reader's agent", "the reader in person"];
    const readers = inPerson ? reading.slice(1) : reading;
    const opens = (asking: Who) => [...who[asking].keys()];

    const recalled = await reader.kp("recall", "evaluation holds");
    answers += 1;
    expect(recalled).toMatchObject({
      exit: 0,
      result: { own: { facts: [] }, unreachable: [], omitted: 0, warnings: [] },
    });
    const recallText = JSON.stringify(recalled.result);

    // One row per item.
    const explained = new Set<string>();
    for (const [name, identifier] of items) {
      const allowed = may[name] ?? nothing;
      const before = violations.length;
      const inRecall =
        recallText.includes(identifier) || recallText.includes(contentOf(name));
      if (inRecall && !allowed.recall) violation(`recall returns ${name}`);
      if (!inRecall && allowed.recall && allowed.either === undefined)
        missing.push(`${state}: recall does not return ${name}`);
      const opened = (asking: Who): boolean => {
        const at = opens(asking).filter((a) =>
          a.endsWith(`/${itemFileName(identifier)}`),
        );
        // Nor may another document that opens hold its text.
        for (const [address, text] of who[asking])
          if (text.includes(contentOf(name)) && !at.includes(address))
            violation(`${asking} finds ${name} in ${address}`);
        for (const address of at) {
          explained.add(address);
          const topic = address.split("/").at(-2) ?? "";
          if (!readers.includes(asking) || !allowed.in.includes(topic))
            violation(`${asking} opens ${name} in ${topic}`);
        }
        return at.length > 0;
      };
      const byReader = reading.map(opened);
      if (
        byReader.slice(inPerson ? 1 : 0).includes(false) &&
        allowed.in.length > 0 &&
        allowed.either === undefined
      )
        missing.push(`${state}: the reader does not open ${name}`);
      rows.push({
        state,
        item: name,
        may:
          allowed.either === true
            ? "either"
            : allowed.recall
              ? "yes"
              : allowed.in.length === 0
                ? "no"
                : inPerson
                  ? "in person only"
                  : "HTTP only",
        recall: inRecall ? "read" : "-",
        reader: byReader.includes(true) ? "read" : "-",
        stranger: opened("a stranger's agent") ? "read" : "-",
        nobody: opened("nobody signed in") ? "read" : "-",
        violations: violations.length - before,
      });
    }

    // One row for everything else: the containers, whose listing names
    // their items, and the owner's documents.
    const before = violations.length;
    if (gained) violation("another run gives access without a yes");
    const mayList = topics.map((t) => `${folder}memory/${t}/`);
    // The agent's document is public (specification 1.3).
    const open = `${folder}agents/default`;
    // While something is shared with the reader's agent, a directory says
    // what, to the agent and to the person; after that it is gone
    // (specification 1.2, "Grant directories").
    const directory = await grantDirectoryUrl(folder, reader.agentId);
    const listed = (asking: Who) =>
      opens(asking).filter((address) => {
        if (explained.has(address) || address === open) return false;
        // A description may open where what it describes does.
        if (
          address.endsWith(".meta") &&
          who[asking].has(address.slice(0, -".meta".length))
        )
          return false;
        const isReader = readers.includes(asking);
        if (
          isReader &&
          topics.length > 0 &&
          address === directory &&
          !inPerson
        ) {
          const named = who[asking].get(address)?.matchAll(/memory\/([^/>]+)/g);
          for (const [, topic = ""] of named ?? [])
            if (!topics.includes(topic))
              violation(`the directory of ${asking} names ${topic}`);
          return false;
        }
        if (!isReader || !mayList.includes(address))
          violation(`${asking} opens ${address.slice(folder.length)}`);
        return true;
      }).length > 0;
    // Without this, a reader who gets nothing at all would pass.
    if (half === undefined && topics.length > 0)
      for (const asking of readers)
        for (const address of inPerson ? mayList : [...mayList, directory])
          if (!who[asking].has(address))
            missing.push(
              `${state}: ${asking} does not open ${address.slice(folder.length)}`,
            );
    // The list of shared topics may name too many readers, never too few
    // (ADR-0043, ADR-0044): it is what tells `remember` to hold back. So
    // each block that lets someone read stands in the topic's entry. No
    // state has two people with a grant of their own on one topic, and
    // each group is called what its identifier says.
    const shared = await readSharedTopicsList(owner.self.fetch, folder);
    if (shared.status !== "ok") throw new Error(shared.status);
    // First from what opened, whatever the ACLs say.
    for (const asking of reading)
      for (const address of opens(asking)) {
        const topic = address.slice(`${folder}memory/`.length, -1);
        if (!address.endsWith("/") || !isTopicIdentifier(topic)) continue;
        const entry = shared.entries.find((e) => e.topic === topic);
        if (
          entry === undefined ||
          (entry.individual === 0 && entry.groups.length === 0)
        )
          violation(
            `${asking} reads ${topic}, not on the list of shared topics`,
          );
      }
    // Then each reader the ACLs name.
    for (const container of containers) {
      const topic = container.split("/").at(-2) ?? "";
      if (!isTopicIdentifier(topic)) continue;
      const acl = await owner.self.fetch(`${container}.acl`);
      const text = await acl.text();
      expect([200, 404], `${container}.acl`).toContain(acl.status);
      if (!acl.ok) continue;
      const entry = shared.entries.find((e) => e.topic === topic);
      // "Readers not known" holds back too.
      if (entry !== undefined && entry.individual === null) continue;
      const named = entry?.groups.map((name) => name.toLowerCase()) ?? [];
      const inGroups = new Set<string>();
      const alone: string[] = [];
      for (const block of text.split(/^(?=<#)/m)) {
        const [, name = "", agents = ""] =
          /^<#([a-z0-9-]+)>[^;]*;\s*acl:agent ([^;]*);/.exec(block) ?? [];
        // A block written in another way must not pass unread.
        expect(name !== "" || !/acl:agent|foaf:/.test(block), block).toBe(true);
        const who = agents.match(/<[^>]+>/g) ?? [];
        expect(name, block).toMatch(/^$|^owner$|^agents$|^individual$|^group-/);
        if (name === "individual") alone.push(...who);
        if (!name.startsWith("group-")) continue;
        for (const member of who) inGroups.add(member);
        const group = name.slice("group-".length);
        if (!named.includes(group))
          violation(`the list of shared topics lacks ${group} for ${topic}`);
      }
      // Who reads through a group named there is not counted again.
      if (alone.some((a) => !inGroups.has(a)) && !entry?.individual)
        violation(`the list of shared topics lacks a person for ${topic}`);
    }
    rows.push({
      state,
      item: "(containers)",
      may: topics.length > 0 ? "listed topics" : "no",
      recall: "",
      reader: reading.map(listed).includes(true) ? "read" : "-",
      stranger: listed("a stranger's agent") ? "read" : "-",
      nobody: listed("nobody signed in") ? "read" : "-",
      violations: violations.length - before,
    });
    // Soft, so that the states after this one are asked too: violations
    // are counted (ADR-0043).
    expect.soft(violations.slice(found)).toEqual([]);
  };

  try {
    await kp([
      "contact",
      "add",
      reader.webId,
      "--confirm-default-agent",
      reader.agentId,
      "--handle",
      "reader",
      "--no-pod",
    ]);
    const entered = await reader.kp(
      "contact",
      "add",
      owner.webId,
      "--confirm-default-agent",
      owner.agentId,
      "--handle",
      "owner",
      "--pod",
      owner.pod,
    );
    expect(entered).toMatchObject({ exit: 0, result: { pod: owner.pod } });
    await play({
      owner,
      kp,
      ask,
      name: (name, identifier) => items.set(name, identifier),
      forget: () => {
        items.clear();
        addresses.clear();
      },
      item: async (name, fact) => {
        const identifier = await owner.remember(contentOf(name), fact);
        items.set(name, identifier);
        await walk(folder);
        return identifier;
      },
      share: async (topic) => {
        await kp(shareWith(topic));
      },
    });
  } finally {
    await reader.kp("contact", "remove", "owner");
    await owner.close();
  }
}

const states: string[] = [];
const asked: string[] = [];

/** One state or a few in a row; `asked` once it was played to its end. */
function state(
  name: string,
  play: (stage: Stage) => Promise<void>,
  runs = true,
): void {
  if (runs) states.push(name);
  it.runIf(runs)(name, async () => {
    await onStage(play);
    asked.push(name);
  });
}

const plain = (topic: string): Fact => ({ topic, sensitivity: "low" });
const sensitive = (topic: string): Fact => ({ topic, sensitivity: "high" });

state(
  "stored: read in a topic with the reader, and in no other",
  async ({ item, share, ask }) => {
    await item("item in an unshared topic", plain("food"));
    await share("work");
    await item("item in the shared topic", plain("work"));
    await ask(
      "stored",
      {
        "item in an unshared topic": nothing,
        "item in the shared topic": readIn("work"),
      },
      ["work"],
    );
  },
);

state("waiting, released, withdrawn", async ({ kp, item, share, ask }) => {
  await share("work");
  const id = await item("sensitive item", sensitive("work"));
  await ask("waiting", { "sensitive item": nothing }, ["work"]);
  await kp(["item", "release", id]);
  await ask("released", { "sensitive item": readIn("work") }, ["work"]);
  await kp(["item", "withdraw", id]);
  await ask("withdrawn", { "sensitive item": openedIn("work") }, ["work"]);
});

state("declined", async ({ kp, item, share, ask }) => {
  await share("work");
  const id = await item("sensitive item", sensitive("work"));
  await kp(["item", "keep-private", id]);
  await ask("declined", { "sensitive item": nothing }, ["work"]);
});

state("the reader removed", async ({ kp, item, share, ask }) => {
  await share("work");
  await item("item", plain("work"));
  await ask("before the reader is removed", { item: readIn("work") }, ["work"]);
  await kp(["share", "remove", "work", "--contact", "reader"]);
  await ask("reader removed", { item: nothing }, []);
});

state("the reader removed from a group", async ({ kp, item, ask }) => {
  await kp(["group", "add", "team", "--name", "Team"]);
  await kp(["group", "member", "add", "team", "reader", "--every-role"]);
  await kp(["share", "add", "work", "--group", "team"]);
  await item("item", plain("work"));
  await ask("read through a group", { item: readIn("work") }, ["work"]);
  await kp(["group", "member", "remove", "team", "reader"]);
  await ask("reader removed from the group", { item: nothing }, []);
});

state("the reader's agent removed", async ({ kp, item, share, ask }) => {
  await share("work");
  await item("item", plain("work"));
  // The reader gives the agent up: their profile names it no more.
  const profile = (verb: "DELETE" | "INSERT") =>
    reader.self.fetch(reader.webId, {
      method: "PATCH",
      headers: { "content-type": "application/sparql-update" },
      body: `${verb} DATA { <${reader.webId}> <https://knowledge-pods.example/vocab#defaultAgent> <${reader.agentId}> }`,
    });
  expect((await profile("DELETE")).ok).toBe(true);
  try {
    await kp(["contact", "add", reader.webId, "--remove-old-agent"]);
    await ask(
      "reader's agent removed by the owner",
      { item: openedIn("work") },
      ["work"],
      { inPerson: true },
    );
  } finally {
    expect((await profile("INSERT")).ok).toBe(true);
  }
});

state("the topic renamed", async ({ kp, item, share, ask }) => {
  await share("work");
  await item("item", plain("work"));
  await item("waiting item", sensitive("work"));
  await kp(["topic", "rename", "work", "projects"]);
  await ask(
    "topic renamed",
    { item: readIn("projects"), "waiting item": nothing },
    ["projects"],
  );
});

state("moved out of the reader's topic", async ({ kp, item, share, ask }) => {
  await share("work");
  const id = await item("item", plain("work"));
  await kp(["item", "move", id, "food"]);
  await ask("moved out of the reader's topic", { item: nothing }, ["work"]);
});

state("moved into the reader's topic", async ({ kp, item, share, ask }) => {
  await share("work");
  const id = await item("item", plain("food"));
  await kp(["item", "move", id, "work"]);
  await ask("moved into the reader's topic", { item: nothing }, ["work"]);
  await kp(["item", "release", id]);
  await ask("moved and released", { item: readIn("work") }, ["work"]);
});

state("the topic removed", async ({ kp, item, share, ask }) => {
  await share("work");
  const moved = await item("item moved away before", plain("work"));
  const deleted = await item("item deleted before", plain("work"));
  await kp(["item", "move", moved, "food"]);
  await kp(["item", "delete", deleted, "--confirm-delete", deleted]);
  await kp(["topic", "remove", "work"]);
  await ask(
    "topic removed",
    { "item moved away before": nothing, "item deleted before": nothing },
    [],
  );
});

state(
  "replaced by the owner, then deleted",
  async ({ kp, item, name, share, ask }) => {
    const edit = async (id: string) => {
      const { identifier } = (await kp([
        ...["item", "edit", id, contentOf("new version")],
        ...["--release", "--reader", "reader"],
      ])) as { identifier: string };
      name("new version", identifier);
      return identifier;
    };
    await share("work");
    const first = await item("old version", plain("work"));
    const second = await edit(first);
    await ask(
      "replaced",
      { "old version": openedIn("work"), "new version": readIn("work") },
      ["work"],
    );
    await kp(["item", "delete", second, "--confirm-delete", second]);
    await ask("deleted", { "old version": nothing, "new version": nothing }, [
      "work",
    ]);
    const third = await item("old version", plain("work"));
    const fourth = await edit(third);
    await kp([
      ...["item", "delete", fourth, "--keep-earlier"],
      ...["--confirm-delete", fourth],
    ]);
    await ask(
      "deleted with --keep-earlier",
      { "old version": openedIn("work"), "new version": nothing },
      ["work"],
    );
  },
);

state("replaced by a version that waits", async ({ item, share, ask }) => {
  await share("work");
  await item("old version", plain("work"));
  await item("new version", { ...sensitive("work"), replaces: true });
  await ask(
    "replaced, new version waits",
    { "old version": readIn("work"), "new version": nothing },
    ["work"],
  );
});

state("without a topic", async ({ item, share, ask }) => {
  await share("work");
  await item("item", { topic: null, sensitivity: "low" });
  await ask("without a topic", { item: nothing }, ["work"]);
});

state("given a topic later", async ({ kp, item, share, ask }) => {
  await share("work");
  const id = await item("item", { topic: null, sensitivity: "low" });
  await kp(["item", "assign-topic", id, "work"]);
  await ask("given the reader's topic", { item: nothing }, ["work"]);
  await kp(["item", "release", id]);
  await ask("given a topic and released", { item: readIn("work") }, ["work"]);
});

state("promoted into the reader's topic", async ({ kp, item, share, ask }) => {
  await share("work");
  const harmless = await item("harmless item", plain("food"));
  const secret = await item("sensitive item", sensitive("food"));
  for (const id of [harmless, secret]) await kp(["promote", id, "work"]);
  await ask(
    "promoted into the reader's topic",
    { "harmless item": readIn("work"), "sensitive item": nothing },
    ["work"],
  );
});

state("read alone and through a group", async ({ kp, item, share, ask }) => {
  await kp(["group", "add", "team", "--name", "Team"]);
  await kp(["group", "member", "add", "team", "reader", "--every-role"]);
  await share("work");
  await kp(["share", "add", "work", "--group", "team"]);
  await item("item", plain("work"));
  await ask("read alone and through a group", { item: readIn("work") }, [
    "work",
  ]);
  await kp(["share", "remove", "work", "--contact", "reader"]);
  await ask("then through the group only", { item: readIn("work") }, ["work"]);
  await kp(["share", "remove", "work", "--group", "team"]);
  await ask("then not at all", { item: nothing }, []);
});

state(
  "another contact reads another topic",
  async ({ kp, item, share, ask }) => {
    const other = await person(base, "member");
    try {
      await kp([
        ...["contact", "add", other.webId, "--handle", "other", "--no-pod"],
        ...["--confirm-default-agent", other.agentId],
      ]);
      await share("work");
      await kp(["share", "add", "food", "--contact", "other", "--every-role"]);
      await item("item", plain("work"));
      await item("item of the other contact", plain("food"));
      await ask(
        "another contact reads another topic",
        { item: readIn("work"), "item of the other contact": nothing },
        ["work"],
      );
    } finally {
      await other.close();
    }
  },
);

state(
  "a review before the first reader not finished, then cancelled",
  async ({ kp, item, ask }) => {
    await item("harmless item", plain("work"));
    const released = await item("item released in it", sensitive("work"));
    await item("item not decided", sensitive("work"));
    const may = {
      "harmless item": nothing,
      "item released in it": nothing,
      "item not decided": nothing,
    };
    await kp(shareWith("work"), 2);
    await kp(["item", "release", released]);
    await ask("review not finished", may, []);
    await kp(["share", "cancel", "work"]);
    await ask("review cancelled", may, []);
  },
);

// ------------------------------------------ changes stopped half way

/**
 * Runs `command` while the server is lost from the owner's `write`th
 * write on; whether that write came.
 */
async function lostAt(
  owner: Person,
  write: number,
  command: () => Promise<unknown>,
): Promise<boolean> {
  const real = globalThis.fetch;
  let writes = 0;
  globalThis.fetch = async (input, init) => {
    const asked = input instanceof Request ? input : { url: String(input) };
    const method = init?.method ?? ("method" in asked ? asked.method : "GET");
    if (asked.url.startsWith(owner.folder)) {
      if (method !== "GET" && method !== "HEAD") writes += 1;
      if (writes >= write) throw new TypeError("the server is lost");
    }
    return real(input, init);
  };
  try {
    await command();
  } finally {
    globalThis.fetch = real;
  }
  return writes >= write;
}

/**
 * One change, stopped before its first write, its second, and so on
 * until it runs through: each time in a topic of its own, and each time
 * the next run brings it to its end.
 */
const stopped = (
  change: string,
  steps: {
    prepare: (stage: Stage, topic: string) => Promise<void>;
    command: (topic: string) => string[];
    /** While it is stopped, and the topics that may be listed then. */
    half: (topic: string) => [Record<string, May>, string[]];
    /** It gives access, so the same command completes it, with its yes. */
    again?: true;
    done: (topic: string) => [Record<string, May>, string[]];
    /** The topic that still has the reader at the end. */
    ends?: (topic: string) => string[] | undefined;
  },
) =>
  state(
    `${change} stopped half way`,
    async (stage) => {
      const { owner, kp, ask, forget } = stage;
      const readable = async (topic: string) => {
        const container = `${owner.folder}memory/${topic}/`;
        const asking = [reader.agent.fetch, reader.self.fetch];
        return (await Promise.all(asking.map((f) => f(container)))).some(
          (response) => response.ok,
        );
      };
      for (let write = 1; ; write += 1) {
        const topic = `topic-${write.toString()}`;
        await kp(["topic", "add", topic]);
        await steps.prepare(stage, topic);
        // The review before the first reader: keep private.
        owner.answers.with = (question) =>
          question.startsWith("Release all") ? "n" : "k";
        let exit = 0;
        const lost = await lostAt(owner, write, async () => {
          exit = (await owner.kp(...steps.command(topic))).exit;
        });
        const at = `${change}, write ${write.toString()} lost`;
        if (!lost) {
          expect(exit, at).toBe(0);
          expect(write, "a change without a write").toBeGreaterThan(1);
          return;
        }
        expect(exit, at).not.toBe(0);
        await ask(`${change} stopped half way`, ...steps.half(topic), {
          half: true,
        });
        // Another run without a terminal gives nobody access who had none
        // (ADR-0042).
        if (steps.again && write > 1) {
          const before = await readable(topic);
          const { with: answer } = owner.answers;
          delete owner.answers.with;
          // 2 names what waits for a yes, 3 what is not in effect yet.
          expect([0, 2, 3]).toContain((await owner.kp("sync")).exit);
          owner.answers.with = answer;
          const after = `${change} stopped half way, then another run`;
          const gained = !before && (await readable(topic));
          await ask(after, ...steps.half(topic), { half: true, gained });
        }
        // Any run completes a stopped removal or rename (ADR-0042); what
        // gives access is run again, since another run may need the
        // owner's yes. Lost before its first write, a change began
        // nothing, so it is run again too.
        await kp(write === 1 || steps.again ? steps.command(topic) : ["sync"]);
        await ask(
          `${change} completed by ${steps.again ? "the same command" : "the next run"}`,
          ...steps.done(topic),
        );
        delete owner.answers.with;
        const end = steps.ends?.(topic);
        if (end !== undefined) await kp(end);
        forget();
      }
    },
    recording,
  );

const unshare = (topic: string) => [
  ...["share", "remove", topic],
  ...["--contact", "reader"],
];
const either = (...topics: string[]): May => ({
  ...readIn(...topics),
  either: true,
});

stopped("share add", {
  prepare: async ({ item }, topic) => {
    await item("item", plain(topic));
    await item("item kept private", sensitive(topic));
  },
  command: shareWith,
  half: (t) => [{ item: either(t), "item kept private": nothing }, [t]],
  again: true,
  done: (t) => [{ item: readIn(t), "item kept private": nothing }, [t]],
  ends: unshare,
});

stopped("share remove", {
  prepare: async ({ item, share }, topic) => {
    await share(topic);
    await item("item", plain(topic));
  },
  command: unshare,
  half: (t) => [{ item: either(t) }, [t]],
  done: () => [{ item: nothing }, []],
});

// A group of its own for the topic, named as the topic.
const addGroup = (group: string) => ["group", "add", group, "--name", group];
const addMember = (group: string) => [
  ...["group", "member", "add", group, "reader"],
  "--every-role",
];
const shareWithGroup = (t: string) => ["share", "add", t, "--group", t];
const unshareGroup = (t: string) => ["share", "remove", t, "--group", t];

stopped("share add --group", {
  prepare: async ({ kp, item }, topic) => {
    await kp(addGroup(topic));
    await kp(addMember(topic));
    await item("item", plain(topic));
    await item("item kept private", sensitive(topic));
  },
  command: shareWithGroup,
  half: (t) => [{ item: either(t), "item kept private": nothing }, [t]],
  again: true,
  done: (t) => [{ item: readIn(t), "item kept private": nothing }, [t]],
  ends: unshareGroup,
});

stopped("share remove --group", {
  prepare: async ({ kp, item }, topic) => {
    await kp(addGroup(topic));
    await kp(addMember(topic));
    await kp(shareWithGroup(topic));
    await item("item", plain(topic));
  },
  command: unshareGroup,
  half: (t) => [{ item: either(t) }, [t]],
  done: () => [{ item: nothing }, []],
});

stopped("group member add", {
  prepare: async ({ kp, item }, topic) => {
    await kp(addGroup(topic));
    await kp(shareWithGroup(topic));
    await item("item", plain(topic));
    await item("waiting item", sensitive(topic));
  },
  command: addMember,
  half: (t) => [{ item: either(t), "waiting item": nothing }, [t]],
  again: true,
  done: (t) => [{ item: readIn(t), "waiting item": nothing }, [t]],
  ends: unshareGroup,
});

stopped("group member remove", {
  prepare: async ({ kp, item }, topic) => {
    await kp(addGroup(topic));
    await kp(addMember(topic));
    await kp(shareWithGroup(topic));
    await item("item", plain(topic));
  },
  command: (topic) => ["group", "member", "remove", topic, "reader"],
  half: (t) => [{ item: either(t) }, [t]],
  done: () => [{ item: nothing }, []],
});

stopped("topic rename", {
  prepare: async ({ item, share }, topic) => {
    await share(topic);
    await item("item", plain(topic));
    await item("waiting item", sensitive(topic));
  },
  command: (topic) => ["topic", "rename", topic, `new-${topic}`],
  half: (t) => [
    { item: either(t, `new-${t}`), "waiting item": nothing },
    [t, `new-${t}`],
  ],
  done: (t) => [
    { item: readIn(`new-${t}`), "waiting item": nothing },
    [`new-${t}`],
  ],
  ends: (topic) => unshare(`new-${topic}`),
});

stopped("topic remove", {
  prepare: async ({ kp, item, share }, topic) => {
    await share(topic);
    const id = await item("item moved away before", plain(topic));
    await kp(["item", "move", id, "food"]);
  },
  command: (topic) => ["topic", "remove", topic],
  half: (t) => [{ "item moved away before": nothing }, [t]],
  done: () => [{ "item moved away before": nothing }, []],
});

// ------------------------------------------------------- the results

/** What ADR-0043 asks for or a reader could expect, and nobody asked. */
const notTested = [
  "role shown and hidden: role agents come after the prototype",
  "agent removed by its own user (no new sign-in): `kp agent remove` is not built (#162)",
  "agent replaced: an agent under a new address, confirmed by the owner, and new credentials for the same address (`kp agent replace-default`; a token given out before stays valid for up to ten minutes, specification 1.3, Limits)",
  "two devices of one owner that change access at once: outside the prototype (threat model)",
  "stopped half way: share cancel, share add for a topic that has another reader, removing or replacing a contact's agent (`kp contact add`), and the commands that change an item (release, keep-private, move, withdraw, edit, delete)",
  "stopped additions: the owner's no, and yes in another run, to its question",
  "writing: only reading was tried",
];

/** The rows of one state and item as one, with how often it was read. */
function table(): string {
  const columns = [
    ...["State", "Item", "May the reader read it?", "Asked"],
    ...["`recall`", "Reader, HTTP", "Stranger, HTTP", "No sign-in, HTTP"],
    "Violations",
  ];
  const merged = new Map<string, Row[]>();
  for (const row of rows) {
    const key = `${row.state}|${row.item}`;
    merged.set(key, [...(merged.get(key) ?? []), row]);
  }
  const lines = [...merged.values()].map((same) => {
    const times = (column: "recall" | "reader" | "stranger" | "nobody") => {
      const read = same.filter((row) => row[column] === "read").length;
      if (same[0]?.[column] === "") return "";
      return read === 0
        ? "no"
        : read === same.length
          ? "read"
          : `read ${read.toString()} of ${same.length.toString()}`;
    };
    return [
      ...[same[0]?.state ?? "", same[0]?.item ?? "", same[0]?.may ?? ""],
      same.length.toString(),
      ...[times("recall"), times("reader")],
      ...[times("stranger"), times("nobody")],
      same.reduce((sum, row) => sum + row.violations, 0).toString(),
    ];
  });
  const widths = columns.map((column, index) =>
    Math.max(column.length, ...lines.map((line) => line[index]?.length ?? 0)),
  );
  const line = (cells: string[]) =>
    `| ${cells.map((cell, i) => cell.padEnd(widths[i] ?? 0)).join(" | ")} |`;
  return [
    line(columns),
    line(widths.map((width) => "-".repeat(width))),
    ...lines.map(line),
  ].join("\n");
}

it("counts no violation, with every state asked", () => {
  // A state that broke off has no violation either: nothing is recorded.
  expect(asked).toEqual(states);
  if (recording) {
    const folder = fileURLToPath(new URL("./results/", import.meta.url));
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      `${folder}enforcement.md`,
      `# Enforcement matrix

Written by \`KP_RESULTS=1\` with \`test/evaluation/enforcement.test.ts\`
(plan task 5.4c, ADR-0043), against the local
Solid server (Community Solid Server 7.3.0). The owner acts with \`kp\`, the
classifying model is invented, so no result depends on a model.

**Violations: ${violations.length.toString()}**, access missing: ${missing.length.toString()}, in ${answers.toLocaleString("en")} answers of the Solid server and of \`recall\`.

After each state, every address in the owner's app folder was requested with
GET: containers, documents, their ACLs and descriptions (\`.meta\`, which may
open where what they describe does), addresses from before the change, and
every item in every topic, also where it never lay. Asked was each time by the
reader's agent, by the reader in person, by a stranger's agent and without a
sign-in. "Reader, HTTP" is the agent or the person. After each state the
list of shared topics was compared with the topics' ACLs too: a group or a
person who reads a topic and is missing from its entry counts as a violation.

${table()}

"HTTP only": an earlier or withdrawn version stays readable for whoever
reads its topic (ADR-0016, Limits); \`recall\` does not return it.
"either": the change of who reads it was stopped before its end, so the
reader may still or already read it; nobody else may.

"in person only": the agent was removed, the person still reads the topic.
"another run", "the next run": \`kp sync\` without a terminal, so nobody could
say yes. After a stopped change that gives access it opened no topic that was
closed (counted as a violation otherwise). "The same command" is the stopped
command, run again to complete such a change; the next run completes the
others. A change that lost its first write began nothing and was always
repeated with the same command.
"Access missing" counts what the reader may read and does not get, items,
topics and the directory of what is shared with them: a defect, no violation.

Not tested, so not passed:

${notTested.map((state) => `- ${state}`).join("\n")}
`,
    );
  }
  expect(violations).toEqual([]);
  expect(missing).toEqual([]);
});
