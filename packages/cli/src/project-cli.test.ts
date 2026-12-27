// `kp project ...` from the command line (tasks P.1 to P.3; specification
// "Project Pod and shared groups"), against the local Solid server. The
// keychain is a test double, as CI has none.
import { signInWith, type Keychain } from "@knowledge-pods/signin";
import { beforeAll, describe, expect, inject, test, vi } from "vitest";
import {
  memoryContainer,
  newProjectPod,
  publicWebWith,
  type TestProject,
} from "../../../test/project-pod.js";
import type { TestAccount } from "../../../test/solid-server.js";
import { run, type Deps } from "./program.js";

vi.setConfig({ testTimeout: 60_000 });

const base = inject("solidServerUrl");
const { owner, reader } = inject("solidAccounts");
const agents = inject("solidAgents");
const configPath = "/home/julia/.config/knowledge-pods/config.json";

export interface Harness {
  deps: Deps;
  out: string[];
  err: string[];
  asked: string[];
  answers: string[];
}

// Everything the command line touches, in memory, signed in as `person`
// (the owner commands read the keychain entry of the start value's WebID).
export function harness(
  person: TestAccount,
  options: {
    answers?: string[];
    interactive?: false;
    fetch?: typeof fetch;
  } = {},
): Harness {
  const files = new Map<string, string>([
    [
      configPath,
      JSON.stringify({
        webid: person.webId,
        pod: person.webId.replace("profile/card#me", ""),
      }),
    ],
  ]);
  const entries = new Map<string, string>([
    [person.webId, JSON.stringify(person)],
  ]);
  const keychain: Keychain = {
    get: (account) => Promise.resolve(entries.get(account) ?? null),
    set: (account, value) => {
      entries.set(account, value);
      return Promise.resolve();
    },
    delete: (account) => Promise.resolve(entries.delete(account)),
  };
  const out: string[] = [];
  const err: string[] = [];
  const asked: string[] = [];
  const answers = [...(options.answers ?? [])];
  return {
    out,
    err,
    asked,
    answers,
    deps: {
      env: {},
      platform: "linux",
      home: "/home/julia",
      readFile: (path) => files.get(path) ?? null,
      writeFile: (path, content) => files.set(path, content),
      keychain,
      interactive: options.interactive !== false,
      ask: (question, hidden) => {
        asked.push(`${hidden ? "hidden" : "plain"}: ${question}`);
        const answer = answers.shift();
        if (answer === undefined) throw new Error(`unexpected: ${question}`);
        return Promise.resolve(answer);
      },
      out: (text) => out.push(text),
      err: (text) => err.push(text),
      fetch: options.fetch ?? fetch,
      randomUUID: () => crypto.randomUUID(),
      readCredentials: () => null,
      writeCredentials: () => {},
      signInAgent: () => Promise.reject(new Error("no agent here")),
    },
  };
}

/** The one JSON object a command printed with --json. */
export function printed(h: Harness): Record<string, unknown> {
  expect(h.out).toHaveLength(1);
  return JSON.parse(h.out[0] ?? "") as Record<string, unknown>;
}

test("kp project create asks the account's email and a hidden password, and prints the root", async () => {
  const id = crypto.randomUUID().slice(0, 8);
  const h = harness(owner, {
    answers: [`cli-${id}@example.test`, `local-test-${id}`],
  });

  const exit = await run(
    ["project", "create", "--server", base, "--name", `cli-${id}`, "--json"],
    h.deps,
  );

  expect(exit).toBe(0);
  expect(printed(h)).toEqual({
    status: "created",
    project: `${base}cli-${id}/`,
    webId: `${base}cli-${id}/profile/card#me`,
  });
  expect(h.asked).toEqual([
    `plain: Email of the Project Pod's account at ${base.slice(0, -1)}: `,
    "hidden: New password of that account: ",
  ]);
  // The creator reads the root ACL: only its owners may.
  const session = await signInWith(owner, "test");
  try {
    const acl = await session.fetch(`${base}cli-${id}/.acl`);
    await acl.body?.cancel();
    expect(acl.status).toBe(200);
  } finally {
    await session.close();
  }
});

test("kp project create with a server the password may not go to asks nothing", async () => {
  const h = harness(owner);

  const exit = await run(
    [
      "project",
      "create",
      "--server",
      "http://example.org/",
      "--name",
      "x",
      "--json",
    ],
    h.deps,
  );

  expect(exit).toBe(2);
  expect(printed(h)).toMatchObject({ error: { code: "usage" } });
  expect(h.asked).toEqual([]);
});

// The server would make another Pod than the one named (Community Solid
// Server lowercases a name and replaces other characters by hyphens), or
// the password would go to another address than the one typed.
test.each([
  ["a name the server would change", base, "Acme"],
  ["a name with a dot", base, "acme.team"],
  ["a server address with a path", `${base}solid/`, "acme"],
])("kp project create with %s asks nothing", async (_, server, name) => {
  const h = harness(owner);
  const exit = await run(
    ["project", "create", "--server", server, "--name", name, "--json"],
    h.deps,
  );
  expect(exit).toBe(2);
  expect(printed(h)).toMatchObject({ error: { code: "usage" } });
  expect(h.asked).toEqual([]);
});

describe("owners and members from the command line", () => {
  let project: TestProject;
  const web = publicWebWith([
    [reader.webId, agents.reader?.webId ?? ""],
    [owner.webId, agents.owner?.webId ?? ""],
  ]);
  beforeAll(async () => {
    project = await newProjectPod(base, owner.webId);
    await memoryContainer(project, "notes", {
      owners: [owner.webId],
      contributors: [owner.webId],
    });
  });

  test("without a terminal, member add names the command with the agent to confirm, and writes nothing", async () => {
    const h = harness(owner, { interactive: false, fetch: web });
    const exit = await run(
      [
        "project",
        "member",
        "add",
        reader.webId,
        "--project",
        project.root,
        "--level",
        "reader",
        "--every-role",
        "--json",
      ],
      h.deps,
    );
    expect(exit).toBe(2);
    const { error } = printed(h) as {
      error: { code: string; message: string; defaultAgent: string };
    };
    expect(error.code).toBe("decision-needed");
    expect(error.defaultAgent).toBe(agents.reader?.webId);
    expect(error.message).toContain(
      `kp project member add '${reader.webId}' --project '${project.root}' --level 'reader' --every-role --confirm-default-agent '${agents.reader?.webId ?? ""}'`,
    );

    // The command it names adds her, without a question.
    const again = harness(owner, { interactive: false, fetch: web });
    expect(
      await run(
        [
          "project",
          "member",
          "add",
          reader.webId,
          "--project",
          project.root,
          "--level",
          "reader",
          "--every-role",
          "--confirm-default-agent",
          agents.reader?.webId ?? "",
          "--json",
        ],
        again.deps,
      ),
    ).toBe(0);
    expect(printed(again)).toMatchObject({ status: "added", level: "reader" });
    expect(again.asked).toEqual([]);

    // kp project show lists her with her agent.
    const shown = harness(owner, { fetch: web });
    expect(
      await run(["project", "show", "--project", project.root], shown.deps),
    ).toBe(0);
    expect(shown.out).toContain(
      `  ${reader.webId} reader (agents: ${agents.reader?.webId ?? ""})`,
    );
    const removed = harness(owner, { fetch: web });
    expect(
      await run(
        [
          "project",
          "member",
          "remove",
          reader.webId,
          "--project",
          project.root,
        ],
        removed.deps,
      ),
    ).toBe(0);
  });

  test("on a terminal, member add asks for every role and for the agent, and a no changes nothing", async () => {
    const h = harness(owner, { answers: ["y", "n"], fetch: web });
    const exit = await run(
      [
        "project",
        "member",
        "add",
        reader.webId,
        "--project",
        project.root,
        "--level",
        "contributor",
      ],
      h.deps,
    );
    expect(exit).toBe(0);
    expect(h.asked).toHaveLength(2);
    expect(h.asked[1]).toContain(
      "with this default agent into the Project Pod?",
    );
    expect(h.err.at(-1)).toBe("Nothing was changed.");
    const shown = harness(owner, { fetch: web });
    await run(
      ["project", "show", "--project", project.root, "--json"],
      shown.deps,
    );
    expect(printed(shown)).toMatchObject({ members: [] });
  });

  test("the last owner is refused, and a root out of form is refused before anything is asked", async () => {
    const h = harness(owner, { fetch: web });
    expect(
      await run(
        [
          "project",
          "owner",
          "remove",
          owner.webId,
          "--project",
          project.root,
          "--json",
        ],
        h.deps,
      ),
    ).toBe(1);
    expect(printed(h)).toMatchObject({ error: { code: "project-last-owner" } });
    const bad = harness(owner, { fetch: web });
    expect(
      await run(
        [
          "project",
          "owner",
          "add",
          reader.webId,
          "--project",
          project.root.slice(0, -1),
          "--every-role",
          "--json",
        ],
        bad.deps,
      ),
    ).toBe(2);
    expect(printed(bad)).toMatchObject({
      error: { code: "project-address-invalid" },
    });
    expect(bad.asked).toEqual([]);
  });
});

test("kp project group: add, a member, join, show, and back", async () => {
  const project = await newProjectPod(base, owner.webId);
  await memoryContainer(project, "notes", {
    owners: [owner.webId],
    contributors: [owner.webId],
  });
  const web = publicWebWith([[reader.webId, agents.reader?.webId ?? ""]]);
  const kp = (args: string[]) => {
    const h = harness(owner, { interactive: false, fetch: web });
    return run([...args, "--project", project.root, "--json"], h.deps).then(
      (exit) => ({ exit, result: printed(h) }),
    );
  };
  const group = `${project.kp}groups/backend.ttl#group`;
  expect(
    await kp(["project", "group", "add", "backend", "--name", "Backend"]),
  ).toMatchObject({
    exit: 0,
    result: { status: "added", iri: group },
  });
  expect(
    await kp([
      "project",
      "group",
      "member",
      "add",
      "backend",
      reader.webId,
      "--every-role",
      "--confirm-default-agent",
      agents.reader?.webId ?? "",
    ]),
  ).toMatchObject({ exit: 0, result: { status: "added" } });
  expect(
    await kp(["project", "group", "join", group, "--level", "contributor"]),
  ).toMatchObject({ exit: 0, result: { level: "contributor", containers: 1 } });
  expect(await kp(["project", "show"])).toMatchObject({
    exit: 0,
    result: {
      groups: [
        { id: "backend", level: "contributor", members: [reader.webId] },
      ],
    },
  });
  expect(
    await kp(["project", "group", "join", group, "--level", "owner"]),
  ).toMatchObject({
    exit: 1,
    result: { error: { code: "project-group-owner" } },
  });
  expect(
    await kp(["project", "group", "level", group, "--level", "reader"]),
  ).toMatchObject({ exit: 0 });
  expect(
    await kp(["project", "group", "member", "remove", "backend", reader.webId]),
  ).toMatchObject({ exit: 0 });
  expect(await kp(["project", "group", "remove", "backend"])).toMatchObject({
    exit: 1,
    result: { error: { code: "group-has-topics" } },
  });
  expect(await kp(["project", "group", "leave", group])).toMatchObject({
    exit: 0,
  });
  expect(await kp(["project", "group", "remove", "backend"])).toMatchObject({
    exit: 0,
  });
});
