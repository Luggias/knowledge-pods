// The enforcement matrix (plan task 5.4c, ADR-0043): can anyone read an
// item they may not read? Every state an item or a topic can be in is
// brought about with the command line, by an owner with a Pod of their
// own. Then the reader's agent asks `recall`, and every address the
// owner's app folder has or had is requested by plain HTTP: by the
// reader's agent, by the reader in person, by the agent of a stranger
// and without a sign-in. What answers and may not is a violation.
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
    addresses.add(container);
    const found = await list(owner.self.fetch, container);
    if (found.status !== "ok") throw new Error(`${container}: ${found.status}`);
    for (const member of found.members)
      if (member.endsWith("/")) await walk(member);
      else addresses.add(member);
  };

  const kp: Stage["kp"] = async (argv, exit = 0) => {
    const done = await owner.kp(...argv);
    expect(done.exit, `${argv.join(" ")}: ${JSON.stringify(done.result)}`).toBe(
      exit,
    );
    await walk(folder);
    return done.result;
  };

  const ask: Stage["ask"] = async (state, may, topics) => {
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

    // By plain HTTP: the addresses that answer, for each who asks.
    const readable = async (fetchFn: typeof fetch): Promise<string[]> => {
      const open: string[] = [];
      await Promise.all(
        [...addresses].map(async (address) => {
          const response = await fetchFn(address);
          await response.body?.cancel();
          answers += 1;
          // Anything else is no answer to the question.
          expect([200, 401, 403, 404], address).toContain(response.status);
          if (response.ok) open.push(address);
        }),
      );
      return open;
    };
    const who = {
      "the reader's agent": await readable(reader.agent.fetch),
      "the reader in person": await readable(reader.self.fetch),
      "a stranger's agent": await readable(stranger.agent.fetch),
      "nobody signed in": await readable(fetch),
    };
    type Who = keyof typeof who;
    const readers: Who[] = ["the reader's agent", "the reader in person"];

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
        const at = who[asking].filter((a) =>
          a.endsWith(`/${itemFileName(identifier)}`),
        );
        for (const address of at) {
          explained.add(address);
          const topic = address.split("/").at(-2) ?? "";
          if (!readers.includes(asking) || !allowed.in.includes(topic))
            violation(`${asking} opens ${name} in ${topic}`);
        }
        return at.length > 0;
      };
      const byReader = readers.map(opened);
      if (
        byReader.includes(false) &&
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
              : allowed.in.length > 0
                ? "HTTP only"
                : "no",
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
    const mayList = topics.map((t) => `${folder}memory/${t}/`);
    // The agent's document is public (specification 1.3).
    const open = `${folder}agents/default`;
    // While something is shared with the reader, a directory says what,
    // to their agent and to them; after that it is gone (specification
    // 1.2, "Grant directories").
    const directory = await grantDirectoryUrl(folder, reader.agentId);
    const listed = (asking: Who) =>
      who[asking].filter((address) => {
        if (explained.has(address) || address === open) return false;
        const may = topics.length > 0 && address === directory;
        if (!readers.includes(asking) || !(may || mayList.includes(address)))
          violation(`${asking} opens ${address.slice(folder.length)}`);
        return address.endsWith("/");
      }).length > 0;
    // The list of shared topics never names too few (ADR-0042, ADR-0044):
    // it is what tells `remember` to hold back.
    const shared = await readSharedTopicsList(owner.self.fetch, folder);
    if (shared.status !== "ok") throw new Error(shared.status);
    for (const asking of readers)
      for (const address of who[asking]) {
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
    rows.push({
      state,
      item: "(containers)",
      may: topics.length > 0 ? "listed topics" : "no",
      recall: "",
      reader: readers.map(listed).includes(true) ? "read" : "-",
      stranger: listed("a stranger's agent") ? "read" : "-",
      nobody: listed("nobody signed in") ? "read" : "-",
      violations: violations.length - before,
    });
    expect(violations.slice(found)).toEqual([]);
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

const plain = (topic: string): Fact => ({ topic, sensitivity: "low" });
const sensitive = (topic: string): Fact => ({ topic, sensitivity: "high" });

it("stored: read in a topic with the reader, and in no other", () =>
  onStage(async ({ item, share, ask }) => {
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
  }));

it("waiting, released, withdrawn", () =>
  onStage(async ({ kp, item, share, ask }) => {
    await share("work");
    const id = await item("sensitive item", sensitive("work"));
    await ask("waiting", { "sensitive item": nothing }, ["work"]);
    await kp(["item", "release", id]);
    await ask("released", { "sensitive item": readIn("work") }, ["work"]);
    await kp(["item", "withdraw", id]);
    await ask("withdrawn", { "sensitive item": openedIn("work") }, ["work"]);
  }));

it("declined", () =>
  onStage(async ({ kp, item, share, ask }) => {
    await share("work");
    const id = await item("sensitive item", sensitive("work"));
    await kp(["item", "keep-private", id]);
    await ask("declined", { "sensitive item": nothing }, ["work"]);
  }));

it("the reader removed", () =>
  onStage(async ({ kp, item, share, ask }) => {
    await share("work");
    await item("item", plain("work"));
    await ask("before the reader is removed", { item: readIn("work") }, [
      "work",
    ]);
    await kp(["share", "remove", "work", "--contact", "reader"]);
    await ask("reader removed", { item: nothing }, []);
  }));

it("the reader removed from a group", () =>
  onStage(async ({ kp, item, ask }) => {
    await kp(["group", "add", "team", "--name", "Team"]);
    await kp(["group", "member", "add", "team", "reader", "--every-role"]);
    await kp(["share", "add", "work", "--group", "team"]);
    await item("item", plain("work"));
    await ask("read through a group", { item: readIn("work") }, ["work"]);
    await kp(["group", "member", "remove", "team", "reader"]);
    await ask("reader removed from the group", { item: nothing }, []);
  }));

it("the topic renamed", () =>
  onStage(async ({ kp, item, share, ask }) => {
    await share("work");
    await item("item", plain("work"));
    await item("waiting item", sensitive("work"));
    await kp(["topic", "rename", "work", "projects"]);
    await ask(
      "topic renamed",
      { item: readIn("projects"), "waiting item": nothing },
      ["projects"],
    );
  }));

it("moved out of the reader's topic", () =>
  onStage(async ({ kp, item, share, ask }) => {
    await share("work");
    const id = await item("item", plain("work"));
    await kp(["item", "move", id, "food"]);
    await ask("moved out of the reader's topic", { item: nothing }, ["work"]);
  }));

it("moved into the reader's topic", () =>
  onStage(async ({ kp, item, share, ask }) => {
    await share("work");
    const id = await item("item", plain("food"));
    await kp(["item", "move", id, "work"]);
    await ask("moved into the reader's topic", { item: nothing }, ["work"]);
    await kp(["item", "release", id]);
    await ask("moved and released", { item: readIn("work") }, ["work"]);
  }));

it("the topic removed", () =>
  onStage(async ({ kp, item, share, ask }) => {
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
  }));

it("replaced by the owner, then deleted", () =>
  onStage(async ({ kp, item, name, share, ask }) => {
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
  }));

it("replaced by a version that waits", () =>
  onStage(async ({ item, share, ask }) => {
    await share("work");
    await item("old version", plain("work"));
    await item("new version", { ...sensitive("work"), replaces: true });
    await ask(
      "replaced, new version waits",
      { "old version": readIn("work"), "new version": nothing },
      ["work"],
    );
  }));

it("without a topic", () =>
  onStage(async ({ item, share, ask }) => {
    await share("work");
    await item("item", { topic: null, sensitivity: "low" });
    await ask("without a topic", { item: nothing }, ["work"]);
  }));

it("a review before the first reader not finished, then cancelled", () =>
  onStage(async ({ kp, item, ask }) => {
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
  }));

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
    /** Only the same command completes it, not any next run. */
    again?: true;
    done: (topic: string) => [Record<string, May>, string[]];
    /** The topic that still has the reader at the end. */
    ends?: (topic: string) => string[] | undefined;
  },
) =>
  it.runIf(recording)(`${change} stopped half way`, () =>
    onStage(async (stage) => {
      const { owner, kp, ask, forget } = stage;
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
        await ask(`${change} stopped half way`, ...steps.half(topic));
        // Any run completes what a stopped one began (ADR-0042). Lost
        // before its first write, it began nothing, and a review asks
        // its questions only when it is run again.
        await kp(write === 1 || steps.again ? steps.command(topic) : ["sync"]);
        await ask(`${change} completed by the next run`, ...steps.done(topic));
        delete owner.answers.with;
        const end = steps.ends?.(topic);
        if (end !== undefined) await kp(end);
        forget();
      }
    }),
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

stopped("group member remove", {
  prepare: async ({ kp, item }, topic) => {
    await kp(["group", "add", topic, "--name", topic]);
    await kp(["group", "member", "add", topic, "reader", "--every-role"]);
    await kp(["share", "add", topic, "--group", topic]);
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

// ------------------------------------------------------- the results

/** States of ADR-0043 whose command does not exist, not counted as passed. */
const notTested = [
  "role shown and hidden: role agents come after the prototype",
  "agent removed: no command removes or replaces an agent",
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

/**
 * Known: the directory of what is shared with the reader is written, its
 * ACL is not, and no later run looks at that ACL again. The reader's
 * agent finds nothing until the topic is taken away and shared anew.
 */
const knownMissing = [
  "share add completed by the next run: recall does not return item",
];

it("counts no violation", () => {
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

${table()}

"HTTP only": an earlier or withdrawn version stays readable for whoever
reads its topic (ADR-0016, Limits); \`recall\` does not return it.
"either": the change of who reads it was stopped before its end, so the
reader may still or already read it; nobody else may.

Access missing, a defect but no violation (the write that sets who reads the
reader's grant directory was lost, and no later run repairs it):

${missing.map((what) => `- ${what}`).join("\n")}

Not tested, so not passed:

${notTested.map((state) => `- ${state}`).join("\n")}
`,
    );
  }
  expect(violations).toEqual([]);
  expect(missing).toEqual(recording ? knownMissing : []);
});
