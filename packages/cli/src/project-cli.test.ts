// `kp project ...` from the command line (tasks P.1 to P.3; specification
// "Project Pod and shared groups"), against the local Solid server. The
// keychain is a test double, as CI has none.
import { signInWith, type Keychain } from "@knowledge-pods/signin";
import { expect, inject, test, vi } from "vitest";
import type { TestAccount } from "../../../test/solid-server.js";
import { run, type Deps } from "./program.js";

vi.setConfig({ testTimeout: 60_000 });

const base = inject("solidServerUrl");
const { owner } = inject("solidAccounts");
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
  options: { answers?: string[]; interactive?: false } = {},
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
      fetch,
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
