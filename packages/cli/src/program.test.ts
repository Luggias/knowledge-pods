// The owner's sign-in and the setup from the command line (task 2.0b;
// specification 1.5, "Sign-in and setup"; ADR-0031): kp owner login and
// logout with the credentials in the keychain, and kp init. Run against
// the local Solid server with the member's test account (test/seed.json);
// the keychain is a test double, as CI has none.
import { expect, inject, test, vi } from "vitest";
import { freePort } from "../../../test/free-port.js";
import { fakeMemoryServer } from "../../../test/fake-memory-server.js";
import { localServer } from "../../../test/local-server.js";
import {
  accountLogin,
  accountLogout,
  createClientCredentials,
  deleteClientCredentials,
  agentCredentialsName,
  isAgentSetOfMachine,
  defaultAgentsOf,
  isOfMachine,
  linkWebId,
  listClientCredentials,
  nameDefaultAgent,
  ownerCredentialsName,
} from "@knowledge-pods/owner-tool";
import {
  KeychainError,
  signInWith,
  SignInError,
  type Credentials,
  type Keychain,
} from "@knowledge-pods/signin";
import { run, type Deps } from "./program.js";

// Each test chains several owner-tool runs against the Solid server, and
// every run first completes what is pending (some 70 requests each); the
// CI runner takes up to six times as long as a laptop, so these tests get
// 60 s instead of the 20 s every file has by default.
vi.setConfig({ testTimeout: 60_000 });

const base = inject("solidServerUrl");
const { member, reader } = inject("solidAccounts");
const email = "member@example.test";
const password = "local-test-only";
const configPath = "/home/julia/.config/knowledge-pods/config.json";

interface Harness {
  deps: Deps;
  /** Set to make every later write of a file fail, as on a full disk. */
  failWrites: { now: boolean };
  /** Set to make writing an agent's credentials file fail. */
  failCredentialsFile: { now: boolean };
  files: Map<string, string>;
  keychain: Map<string, string>;
  /** The agents' credentials files, by path. */
  agentFiles: Map<string, Credentials>;
  out: string[];
  err: string[];
  asked: string[];
  /** The answers still to give, in order; a test may add more. */
  answers: string[];
}

// Everything the command line touches, in memory, with the answers the
// person would type.
function harness(
  options: {
    config?: object;
    answers?: string[];
    keychain?: "none";
    env?: Record<string, string>;
    /** Writing a credentials file fails, as on a full disk. */
    failCredentialsFile?: true;
    /** Standard input is no terminal, as in a script. */
    interactive?: false;
  } = {},
): Harness {
  const files = new Map<string, string>();
  if (options.config !== undefined)
    files.set(configPath, JSON.stringify(options.config));
  const entries = new Map<string, string>();
  const agentFiles = new Map<string, Credentials>();
  const out: string[] = [];
  const err: string[] = [];
  const asked: string[] = [];
  const failWrites = { now: false };
  const failCredentialsFile = { now: options.failCredentialsFile === true };
  const answers = [...(options.answers ?? [])];
  const check = () => {
    if (options.keychain === "none")
      throw new KeychainError(
        "No keychain on this machine; your credentials cannot be stored here.",
      );
  };
  const keychain: Keychain = {
    get: (account) => {
      check();
      return Promise.resolve(entries.get(account) ?? null);
    },
    set: (account, value) => {
      check();
      entries.set(account, value);
      return Promise.resolve();
    },
    delete: (account) => {
      check();
      return Promise.resolve(entries.delete(account));
    },
  };
  return {
    failWrites,
    failCredentialsFile,
    files,
    keychain: entries,
    agentFiles,
    out,
    err,
    asked,
    answers,
    deps: {
      env: options.env ?? {},
      platform: "linux",
      home: "/home/julia",
      readFile: (path) => files.get(path) ?? null,
      writeFile: (path, content) => {
        if (failWrites.now) throw new Error("no space left on the device");
        files.set(path, content);
      },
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
      readCredentials: (path) => agentFiles.get(path) ?? null,
      writeCredentials: (path, credentials) => {
        if (failCredentialsFile.now)
          throw new Error("no space left on the device");
        agentFiles.set(path, credentials);
      },
      signInAgent: (path) => {
        const credentials = agentFiles.get(path);
        if (credentials === undefined)
          return Promise.reject(
            new SignInError("credentials-file-missing", path),
          );
        return signInWith(credentials, path);
      },
    },
  };
}

// A Pod of its own per test, created for the member's WebID through
// the account interface, so that it is a storage the member controls
// (pim:Storage), as `kp owner login` checks.
async function newPod(): Promise<string> {
  const login = await accountLogin(fetch, base, email, password);
  if (login.status !== "ok") throw new Error(login.status);
  const index = (await (
    await fetch(`${base}.account/`, {
      headers: { authorization: login.account.token },
    })
  ).json()) as { controls: { account: { pod: string } } };
  const response = await fetch(index.controls.account.pod, {
    method: "POST",
    headers: {
      authorization: login.account.token,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      name: `c${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`,
      settings: { webId: member.webId },
    }),
  });
  const created = (await response.json()) as { pod?: string };
  await accountLogout(fetch, login.account);
  if (created.pod === undefined) throw new Error(`pod: ${response.status}`);
  return created.pod;
}

// The client credentials of the member's account named for a machine.
async function setsOf(machine: string): Promise<string[]> {
  const login = await accountLogin(fetch, base, email, password);
  if (login.status !== "ok") throw new Error(login.status);
  const listed = await listClientCredentials(fetch, login.account);
  await accountLogout(fetch, login.account);
  if (listed.status !== "ok") throw new Error(listed.status);
  return listed.sets
    .filter((set) => isOfMachine(set.id, machine))
    .map((set) => set.id);
}

function stored(h: Harness): Credentials {
  return JSON.parse(h.keychain.get(member.webId) ?? "null") as Credentials;
}

const machineOf = (h: Harness) =>
  (JSON.parse(h.files.get(configPath) ?? "{}") as { machine?: string })
    .machine ?? "";

test("kp owner login creates one set of credentials, stores it in the keychain and names this machine", async () => {
  const h = harness({
    config: { webid: member.webId, pod: await newPod() },
    answers: [email, password],
  });

  expect(await run(["owner", "login"], h.deps)).toBe(0);

  const machine = machineOf(h);
  expect(machine).toMatch(/^[0-9a-f-]{36}$/);
  expect(await setsOf(machine)).toEqual([stored(h).id]);
  expect(stored(h)).toMatchObject({ webId: member.webId, issuer: base });
  // The password is asked hidden; neither it nor the secret is printed.
  expect(h.asked).toEqual([
    expect.stringMatching(/^plain: /),
    expect.stringMatching(/^hidden: /),
  ]);
  const printed = [...h.out, ...h.err].join("\n");
  expect(printed).not.toContain(password);
  expect(printed).not.toContain(stored(h).secret);
  await revoke(stored(h));
});

test("a second login replaces this machine's set, also one left by a run that stopped, and keeps other machines' sets", async () => {
  const machine = crypto.randomUUID();
  const other = crypto.randomUUID();
  const login = await accountLogin(fetch, base, email, password);
  if (login.status !== "ok") throw new Error(login.status);
  const leftover = await createClientCredentials(
    fetch,
    login.account,
    ownerCredentialsName(machine),
    member.webId,
  );
  const foreign = await createClientCredentials(
    fetch,
    login.account,
    ownerCredentialsName(other),
    member.webId,
  );
  if (leftover.status !== "ok" || foreign.status !== "ok")
    throw new Error("create");
  const h = harness({
    config: { webid: member.webId, pod: await newPod(), machine },
    answers: [email, password],
  });

  expect(await run(["owner", "login"], h.deps)).toBe(0);

  expect(await setsOf(machine)).toEqual([stored(h).id]);
  expect(stored(h).id).not.toBe(leftover.credentials.id);
  expect(await setsOf(other)).toEqual([foreign.credentials.id]);
  await deleteClientCredentials(
    fetch,
    login.account,
    foreign.credentials.resource,
  );
  await accountLogout(fetch, login.account);
  await revoke(stored(h));
});

test("a wrong password stores nothing and prints no password", async () => {
  const h = harness({
    config: { webid: member.webId, pod: await newPod() },
    answers: [email, "not-the-password"],
  });

  expect(await run(["owner", "login", "--json"], h.deps)).toBe(1);

  expect(h.keychain.size).toBe(0);
  const output = JSON.parse(h.out.join("")) as {
    error: { code: string; message: string };
  };
  expect(output.error.code).toBe("login-refused");
  expect([...h.out, ...h.err].join("\n")).not.toContain("not-the-password");
});

test("without a keychain the command refuses and leaves no set of credentials behind", async () => {
  const machine = crypto.randomUUID();
  const h = harness({
    config: { webid: member.webId, pod: await newPod(), machine },
    answers: [email, password],
    keychain: "none",
  });

  expect(await run(["owner", "login", "--json"], h.deps)).toBe(1);

  expect(JSON.parse(h.out.join(""))).toEqual({
    error: {
      code: "no-keychain",
      message:
        "No keychain on this machine; your credentials cannot be stored here.",
    },
  });
  expect(await setsOf(machine)).toEqual([]);
});

test("kp owner login --manual stores the id and secret the person gives", async () => {
  const login = await accountLogin(fetch, base, email, password);
  if (login.status !== "ok") throw new Error(login.status);
  const made = await createClientCredentials(
    fetch,
    login.account,
    "made on the account page",
    member.webId,
  );
  if (made.status !== "ok") throw new Error(made.status);
  const h = harness({
    config: { webid: member.webId, pod: await newPod() },
    answers: [made.credentials.id, made.credentials.secret],
  });

  expect(await run(["owner", "login", "--manual"], h.deps)).toBe(0);

  expect(stored(h)).toEqual({ ...made.credentials, resource: "" });
  expect(h.asked[1]).toMatch(/^hidden: /);
  await deleteClientCredentials(
    fetch,
    login.account,
    made.credentials.resource,
  );
  await accountLogout(fetch, login.account);
});

test("kp owner logout deletes the keychain entry", async () => {
  const h = harness({
    config: { webid: member.webId, pod: await newPod() },
    answers: [email, password],
  });
  await run(["owner", "login"], h.deps);
  const credentials = stored(h);

  expect(await run(["owner", "logout"], h.deps)).toBe(0);

  expect(h.keychain.size).toBe(0);
  // Without --revoke the credentials still work on the server.
  const session = await signInWith(credentials, "the test");
  await session.close();
  await revoke(credentials);
});

test("kp owner logout --revoke deletes the credentials on the server first", async () => {
  const h = harness({
    config: { webid: member.webId, pod: await newPod() },
    answers: [email, password, email, password],
  });
  await run(["owner", "login"], h.deps);
  const credentials = stored(h);

  expect(await run(["owner", "logout", "--revoke"], h.deps)).toBe(0);

  expect(h.keychain.size).toBe(0);
  const error: unknown = await signInWith(credentials, "the test").catch(
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(SignInError);
  expect((error as SignInError).code).toBe("credentials-invalid");
});

test("kp init sets up the Pod signed in as the person, and a second run changes nothing", async () => {
  const pod = await newPod();
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password],
  });
  await run(["owner", "login"], h.deps);

  expect(await run(["init", "--json"], h.deps)).toBe(0);
  const first = JSON.parse(h.out.at(-1) ?? "") as {
    status: string;
    created: string[];
  };
  expect(first.status).toBe("set-up");
  expect(first.created).toContain(`${pod}knowledge-pods/.acl`);

  expect(await run(["init", "--json"], h.deps)).toBe(0);
  const second = JSON.parse(h.out.at(-1) ?? "") as { created: string[] };
  expect(second.created).toEqual([]);
  await revoke(stored(h));
});

test("kp init without a login says to log in first", async () => {
  const h = harness({ config: { webid: member.webId, pod: await newPod() } });

  expect(await run(["init", "--json"], h.deps)).toBe(1);
  expect(JSON.parse(h.out.join(""))).toMatchObject({
    error: { code: "not-signed-in" },
  });
});

test.each([
  ["no WebID", { pod: "https://pod.example/x/" }, "start-value-missing"],
  [
    "no Pod",
    { webid: "https://pod.example/x/profile/card#me" },
    "start-value-missing",
  ],
])("kp init with %s names the missing start value", async (_, config, code) => {
  const h = harness({ config });

  expect(await run(["init", "--json"], h.deps)).toBe(1);
  expect(JSON.parse(h.out.join(""))).toMatchObject({ error: { code } });
});

test("an unknown command is a usage error", async () => {
  const h = harness();

  expect(await run(["owner", "nonsense"], h.deps)).toBe(2);
});

test("--manual checks the credentials before it stores them, so a mistyped secret keeps the working entry", async () => {
  const h = harness({
    config: { webid: member.webId, pod: await newPod() },
    answers: [email, password, "some-id", "a-mistyped-secret"],
  });
  await run(["owner", "login"], h.deps);
  const before = h.keychain.get(member.webId);

  expect(await run(["owner", "login", "--manual", "--json"], h.deps)).toBe(1);

  expect(h.keychain.get(member.webId)).toBe(before);
  expect(JSON.parse(h.out.join(""))).toMatchObject({
    error: { code: "credentials-invalid" },
  });
  // The message names where the credentials came from in plain words.
  expect(h.out.join("")).toContain("the credentials in your input");
  expect([...h.out, ...h.err].join("\n")).not.toContain("a-mistyped-secret");
  await revoke(stored(h));
});

test("a WebID start value that is no URL is a start value that cannot be used", async () => {
  const h = harness({ config: { webid: "not a webid", pod: await newPod() } });

  expect(await run(["owner", "login", "--json"], h.deps)).toBe(1);
  expect(JSON.parse(h.out.join(""))).toMatchObject({
    error: { code: "start-value-invalid" },
  });
});

test("an issuer the secret may not go to is refused before anything is asked, and shown only as its origin", async () => {
  const profile = (issuer: string) =>
    `<#me> <http://www.w3.org/ns/solid/terms#oidcIssuer> <${issuer}> .`;
  let issuer = "http://pod.example/";
  const server = await localServer((_, response) => {
    response.writeHead(200, { "content-type": "text/turtle" });
    response.end(profile(issuer));
  });
  try {
    const webId = `${server.url}profile#me`;
    const h = harness({ config: { webid: webId, pod: server.url } });
    expect(await run(["owner", "login", "--json"], h.deps)).toBe(1);
    expect(JSON.parse(h.out.join(""))).toMatchObject({
      error: { code: "issuer-unsafe" },
    });
    expect(h.asked).toEqual([]);

    // A local issuer with a character that turns the text around: the
    // question names only its origin.
    issuer = `${server.url}\u202Eevil/`;
    const shown = harness({
      config: { webid: webId, pod: server.url },
      answers: [email],
    });
    await run(["owner", "login", "--json"], shown.deps);
    expect(shown.asked[0]).toBe(
      `plain: Email of your account at ${new URL(server.url).origin}: `,
    );
  } finally {
    await server.close();
  }
});

test("a usage error with --json prints the error as JSON", async () => {
  const h = harness();

  expect(await run(["owner", "login", "--json", "--bogus"], h.deps)).toBe(2);
  expect(JSON.parse(h.out.join(""))).toMatchObject({
    error: { code: "usage" },
  });
});

test("--revoke without a login says so and asks nothing", async () => {
  const h = harness({ config: { webid: member.webId } });

  expect(await run(["owner", "logout", "--revoke", "--json"], h.deps)).toBe(1);
  expect(JSON.parse(h.out.join(""))).toMatchObject({
    error: { code: "not-signed-in" },
  });
  expect(h.asked).toEqual([]);
});

test("--revoke of credentials entered by hand says to delete them on the account page", async () => {
  const h = harness({ config: { webid: member.webId } });
  h.keychain.set(
    member.webId,
    JSON.stringify({
      webId: member.webId,
      issuer: member.issuer,
      id: member.id,
      secret: member.secret,
      resource: "",
    }),
  );

  expect(await run(["owner", "logout", "--revoke", "--json"], h.deps)).toBe(1);
  expect(JSON.parse(h.out.join(""))).toMatchObject({
    error: { code: "revoke-unavailable" },
  });
  expect(h.keychain.size).toBe(1);
});

test("--revoke of credentials already deleted on the server still signs out", async () => {
  const h = harness({
    config: { webid: member.webId, pod: await newPod() },
    answers: [email, password, email, password],
  });
  await run(["owner", "login"], h.deps);
  await revoke(stored(h));

  expect(await run(["owner", "logout", "--revoke"], h.deps)).toBe(0);
  expect(h.keychain.size).toBe(0);
});

test("kp init says which ACLs that existed differ from the layout", async () => {
  const pod = await newPod();
  const kp = `${pod}knowledge-pods/`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password],
  });
  await run(["owner", "login"], h.deps);
  await run(["init"], h.deps);
  const session = await signInWith(stored(h), "the test");
  const put = await session.fetch(`${kp}settings/.acl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: `<#owner> a <http://www.w3.org/ns/auth/acl#Authorization> ; <http://www.w3.org/ns/auth/acl#agent> <${member.webId}> ; <http://www.w3.org/ns/auth/acl#accessTo> <./> ; <http://www.w3.org/ns/auth/acl#default> <./> ; <http://www.w3.org/ns/auth/acl#mode> <http://www.w3.org/ns/auth/acl#Read>, <http://www.w3.org/ns/auth/acl#Write>, <http://www.w3.org/ns/auth/acl#Control> .`,
  });
  await put.body?.cancel();
  await session.close();

  expect(await run(["init"], h.deps)).toBe(0);
  expect(h.err.join("\n")).toContain(`${kp}settings/.acl`);
  await revoke(stored(h));
});

test("a profile that cannot be read is named with the WebID and the server's status", async () => {
  const server = await localServer((_, response) => {
    response.writeHead(404).end();
  });
  try {
    const webId = `${server.url}profile#me`;
    const h = harness({ config: { webid: webId, pod: server.url } });

    expect(await run(["owner", "login", "--json"], h.deps)).toBe(1);
    const { error } = JSON.parse(h.out.join("")) as {
      error: { code: string; message: string };
    };
    expect(error.code).toBe("profile-unreadable");
    expect(error.message).toContain(webId);
    expect(error.message).toContain("404");
    expect(h.asked).toEqual([]);
  } finally {
    await server.close();
  }
});

test.each([["mailto:julia@example.test"], ["urn:example:julia"]])(
  "a WebID start value %s that is no http address cannot be used",
  async (webid) => {
    const h = harness({ config: { webid, pod: await newPod() } });

    expect(await run(["owner", "login", "--json"], h.deps)).toBe(1);
    expect(JSON.parse(h.out.join(""))).toMatchObject({
      error: { code: "start-value-invalid" },
    });
  },
);

test("a Pod the owner does not control is reported after the login, and kp init stops there", async () => {
  // The reader's Pod: signed in as the member, it is not the owner's.
  const pod = `${base}reader/`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password],
  });

  expect(await run(["owner", "login", "--json"], h.deps)).toBe(1);
  expect(JSON.parse(h.out.join(""))).toMatchObject({
    error: { code: "pod-not-yours" },
  });

  h.out.length = 0;
  expect(await run(["init", "--json"], h.deps)).toBe(1);
  expect(JSON.parse(h.out.join(""))).toMatchObject({
    error: { code: "setup-stopped" },
  });
  await revoke(stored(h));
});

test.each([
  [
    "a Pod that does not exist",
    () => `${base}n${crypto.randomUUID().slice(0, 8)}/`,
    "pod-not-found",
  ],
  [
    "a folder inside the Pod, not its root",
    () => `${base}member/profile/`,
    "pod-not-root",
  ],
])("the login names %s at once", async (_, pod, code) => {
  const h = harness({
    config: { webid: member.webId, pod: pod() },
    answers: [email, password],
  });

  expect(await run(["owner", "login", "--json"], h.deps)).toBe(1);
  expect(JSON.parse(h.out.join(""))).toMatchObject({ error: { code } });
  await revoke(stored(h));
});

test("--manual with a wrong Pod stores the sign-in anyway, as its message says", async () => {
  const login = await accountLogin(fetch, base, email, password);
  if (login.status !== "ok") throw new Error(login.status);
  const made = await createClientCredentials(
    fetch,
    login.account,
    "made on the account page",
    member.webId,
  );
  if (made.status !== "ok") throw new Error(made.status);
  const h = harness({
    config: { webid: member.webId, pod: `${base}member/profile/` },
    answers: [made.credentials.id, made.credentials.secret],
  });
  try {
    expect(await run(["owner", "login", "--manual", "--json"], h.deps)).toBe(1);
    const { error } = JSON.parse(h.out.join("")) as {
      error: { code: string; message: string };
    };
    expect(error.code).toBe("pod-not-root");
    expect(error.message).toContain("Your sign-in is stored");
    expect(stored(h).id).toBe(made.credentials.id);
    // The id is asked with the server it goes to.
    expect(h.asked[0]).toContain(new URL(base).origin);
  } finally {
    await deleteClientCredentials(
      fetch,
      login.account,
      made.credentials.resource,
    );
    await accountLogout(fetch, login.account);
  }
});

test("every failed check of the Pod says that the sign-in stays stored", async () => {
  const h = harness({
    config: { webid: member.webId, pod: `${base}reader/` },
    answers: [email, password],
  });
  expect(await run(["owner", "login", "--json"], h.deps)).toBe(1);
  const { error } = JSON.parse(h.out.join("")) as {
    error: { code: string; message: string };
  };
  expect(error.code).toBe("pod-not-yours");
  expect(error.message).toContain("Your sign-in is stored");
  await revoke(stored(h));
});

test("the login needs the Pod start value, and asks nothing without it", async () => {
  const h = harness({ config: { webid: member.webId } });

  expect(await run(["owner", "login", "--json"], h.deps)).toBe(1);
  expect(JSON.parse(h.out.join(""))).toMatchObject({
    error: { code: "start-value-missing" },
  });
  expect(h.asked).toEqual([]);
});

test("a WebID read in clear text from another machine is refused before anything is sent", async () => {
  // Its profile names the issuer the password and the secret go to; read
  // over http from another machine, anyone on the way could change it.
  let sent = false;
  const h = harness({
    config: { webid: "http://pod.example/julia/profile/card#me" },
  });
  h.deps.fetch = () => {
    sent = true;
    return Promise.reject(new Error("not expected"));
  };

  expect(await run(["owner", "login", "--manual", "--json"], h.deps)).toBe(1);
  expect(JSON.parse(h.out.join(""))).toMatchObject({
    error: { code: "start-value-invalid" },
  });
  expect(sent).toBe(false);
});

test("a Pod that is no http address stops the login before anything is asked or stored", async () => {
  const h = harness({
    config: { webid: member.webId, pod: "ftp://pod.example/" },
  });

  expect(await run(["owner", "login", "--json"], h.deps)).toBe(1);
  expect(JSON.parse(h.out.join(""))).toMatchObject({
    error: { code: "start-value-invalid" },
  });
  expect(h.asked).toEqual([]);
  expect(h.keychain.size).toBe(0);
});

const agentFile = "/home/julia/.config/knowledge-pods/agents/default.json";
const kpNs = "https://knowledge-pods.example/vocab#";

// The member's profile names no default agent after a test.
async function forgetDefaultAgent(agent: string): Promise<void> {
  const person = await signInWith(
    {
      webId: member.webId,
      issuer: member.issuer,
      id: member.id,
      secret: member.secret,
      resource: member.resource,
    },
    "the test",
  );
  const response = await person.fetch(member.webId.replace(/#.*$/, ""), {
    method: "PATCH",
    headers: { "content-type": "text/n3" },
    body: `@prefix solid: <http://www.w3.org/ns/solid/terms#>.
_:p a solid:InsertDeletePatch; solid:deletes { <${member.webId}> <${kpNs}defaultAgent> <${agent}>. }.`,
  });
  await response.body?.cancel();
  await person.close();
}

// The agent sets of the member's account named for a machine.
async function agentSetsOf(machine: string): Promise<string[]> {
  const login = await accountLogin(fetch, base, email, password);
  if (login.status !== "ok") throw new Error(login.status);
  const listed = await listClientCredentials(fetch, login.account);
  await accountLogout(fetch, login.account);
  if (listed.status !== "ok") throw new Error(listed.status);
  return listed.sets
    .filter((set) => isAgentSetOfMachine(set.id, "default", machine))
    .map((set) => set.id);
}

test("kp agent add --default creates the agent with its rights, its file and its name in the profile; a second run changes nothing", async () => {
  const pod = await newPod();
  const kp = `${pod}knowledge-pods/`;
  const agent = `${kp}agents/default#id`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password, email, password],
  });
  await run(["owner", "login"], h.deps);
  await run(["init"], h.deps);
  try {
    expect(await run(["agent", "add", "--default"], h.deps)).toBe(0);
    expect(h.err).toContain(`Created agent default: ${agent}`);

    const credentials = h.agentFiles.get(agentFile);
    expect(credentials?.webId).toBe(agent);
    expect(await agentSetsOf(machineOf(h))).toEqual([credentials?.id]);
    // The agent reads and writes memory/, reads settings/, nothing more
    // (ADR-0005).
    const session = await signInWith(credentials as Credentials, "the test");
    const status = async (url: string, init?: RequestInit) => {
      const response = await session.fetch(url, init);
      await response.body?.cancel();
      return response.status;
    };
    const put = {
      method: "PUT",
      headers: { "content-type": "text/plain" },
      body: "x",
    };
    expect(await status(`${kp}memory/work/a.txt`, put)).toBe(201);
    expect(await status(`${kp}settings/topics.ttl`)).toBe(200);
    expect(await status(`${kp}settings/x.txt`, put)).toBe(403);
    expect(await status(`${kp}memory/.acl`)).toBe(403);
    expect(await status(`${kp}owner/`)).toBe(403);
    expect(await status(`${kp}settings/.acl`)).toBe(403);
    expect(await status(`${kp}agents/default`, put)).toBe(403);
    expect(
      await status(member.webId.replace(/#.*$/, ""), {
        method: "PATCH",
        headers: { "content-type": "text/n3" },
        body: "@prefix solid: <http://www.w3.org/ns/solid/terms#>. _:p a solid:InsertDeletePatch; solid:inserts { <#a> <#b> <#c>. }.",
      }),
    ).toBe(403);
    await session.close();
    // The profile names this agent: naming it again changes nothing, and
    // naming another one is refused.
    const person = await signInWith(
      {
        webId: member.webId,
        issuer: member.issuer,
        id: member.id,
        secret: member.secret,
        resource: member.resource,
      },
      "the test",
    );
    expect(await nameDefaultAgent(person.fetch, member.webId, agent)).toEqual({
      status: "named",
    });
    expect(
      await nameDefaultAgent(person.fetch, member.webId, `${kp}agents/x#id`),
    ).toEqual({ status: "other-default", agent });
    await person.close();
    const printed = [...h.out, ...h.err].join("\n");
    expect(printed).not.toContain(password);
    expect(printed).not.toContain(credentials?.secret ?? "no secret");

    // A second run finds the agent working and asks for nothing.
    const asked = h.asked.length;
    expect(await run(["agent", "add", "--default"], h.deps)).toBe(0);
    expect(h.asked.length).toBe(asked);
    expect(h.err.at(-1)).toBe(`The default agent exists: ${agent}`);
    expect(await agentSetsOf(machineOf(h))).toEqual([credentials?.id]);
  } finally {
    await forgetDefaultAgent(agent);
    const credentials = h.agentFiles.get(agentFile);
    if (credentials !== undefined) await revoke(credentials);
    await revoke(stored(h));
  }
});

test("a credentials file that cannot be written leaves no set of credentials behind", async () => {
  const pod = await newPod();
  const kp = `${pod}knowledge-pods/`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password, email, password],
    failCredentialsFile: true,
  });
  await run(["owner", "login"], h.deps);
  await run(["init"], h.deps);
  try {
    expect(await run(["agent", "add", "--default", "--json"], h.deps)).toBe(1);
    expect(JSON.parse(h.out.at(-1) ?? "")).toMatchObject({
      error: { code: "credentials-file-unwritable" },
    });
    expect(await agentSetsOf(machineOf(h))).toEqual([]);
    expect([...h.out, ...h.err].join("\n")).not.toContain(password);
  } finally {
    await forgetDefaultAgent(`${kp}agents/default#id`);
    await revoke(stored(h));
  }
});

test("kp agent add --default before kp init says to set up the Pod first", async () => {
  const h = harness({
    config: { webid: member.webId, pod: await newPod() },
    answers: [email, password],
  });
  await run(["owner", "login"], h.deps);
  try {
    expect(await run(["agent", "add", "--default", "--json"], h.deps)).toBe(1);
    expect(JSON.parse(h.out.at(-1) ?? "")).toMatchObject({
      error: { code: "pod-not-set-up" },
    });
  } finally {
    await revoke(stored(h));
  }
});

// Signed in as the member, for setting up what a test needs.
async function asMember() {
  return signInWith(
    {
      webId: member.webId,
      issuer: member.issuer,
      id: member.id,
      secret: member.secret,
      resource: member.resource,
    },
    "the test",
  );
}

test("a run after a stop in step 8 or 9 completes them, and asks for nothing", async () => {
  const pod = await newPod();
  const kp = `${pod}knowledge-pods/`;
  const agent = `${kp}agents/default#id`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password, email, password],
  });
  await run(["owner", "login"], h.deps);
  await run(["init"], h.deps);
  try {
    expect(await run(["agent", "add", "--default"], h.deps)).toBe(0);
    // As if the run had stopped after memory/.acl: settings/.acl without
    // the agent, the profile without the name.
    await forgetDefaultAgent(agent);
    const person = await asMember();
    const url = `${kp}settings/.acl`;
    // The ACL of specification 1.2 with an #agents block naming nobody.
    const body = [
      "@prefix acl: <http://www.w3.org/ns/auth/acl#> .",
      `<#owner> a acl:Authorization ; acl:agent <${member.webId}> ;`,
      "  acl:accessTo <./> ; acl:default <./> ;",
      "  acl:mode acl:Read, acl:Write, acl:Control .",
      "<#agents> a acl:Authorization ; acl:accessTo <./> ; acl:default <./> ;",
      "  acl:mode acl:Read .",
    ].join("\n");
    const put = await person.fetch(url, {
      method: "PUT",
      headers: { "content-type": "text/turtle" },
      body,
    });
    await put.body?.cancel();
    await person.close();
    const asked = h.asked.length;

    expect(await run(["agent", "add", "--default"], h.deps)).toBe(0);

    expect(h.asked.length).toBe(asked);
    const session = await signInWith(
      h.agentFiles.get(agentFile) as Credentials,
      "the test",
    );
    const read = await session.fetch(`${kp}settings/topics.ttl`);
    await read.body?.cancel();
    expect(read.status).toBe(200);
    await session.close();
    expect(await defaultAgentsOf(fetch, member.webId)).toEqual([agent]);
  } finally {
    await forgetDefaultAgent(agent);
    const credentials = h.agentFiles.get(agentFile);
    if (credentials !== undefined) await revoke(credentials);
    await revoke(stored(h));
  }
});

test("another default agent in the profile stops the run before anything is written or asked", async () => {
  const pod = await newPod();
  const kp = `${pod}knowledge-pods/`;
  const other = `${base}member/elsewhere/agents/default#id`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password],
  });
  await run(["owner", "login"], h.deps);
  await run(["init"], h.deps);
  const person = await asMember();
  expect(await nameDefaultAgent(person.fetch, member.webId, other)).toEqual({
    status: "named",
  });
  try {
    const asked = h.asked.length;
    expect(await run(["agent", "add", "--default", "--json"], h.deps)).toBe(1);
    expect(JSON.parse(h.out.at(-1) ?? "")).toMatchObject({
      error: { code: "default-agent-exists" },
    });
    expect(h.asked.length).toBe(asked);
    const document = await person.fetch(`${kp}agents/default`);
    await document.body?.cancel();
    expect(document.status).toBe(404);
  } finally {
    await person.close();
    await forgetDefaultAgent(other);
    await revoke(stored(h));
  }
});

test("a run deletes this machine's left-over set of the agent, and never another machine's", async () => {
  const pod = await newPod();
  const kp = `${pod}knowledge-pods/`;
  const agent = `${kp}agents/default#id`;
  const machine = crypto.randomUUID();
  const other = crypto.randomUUID();
  const h = harness({
    config: { webid: member.webId, pod, machine },
    answers: [email, password, email, password],
  });
  await run(["owner", "login"], h.deps);
  await run(["init"], h.deps);
  const login = await accountLogin(fetch, base, email, password);
  if (login.status !== "ok") throw new Error(login.status);
  expect(await linkWebId(fetch, login.account, agent)).toEqual({
    status: "linked",
  });
  const leftover = await createClientCredentials(
    fetch,
    login.account,
    agentCredentialsName("default", machine),
    agent,
  );
  const foreign = await createClientCredentials(
    fetch,
    login.account,
    agentCredentialsName("default", other),
    agent,
  );
  if (leftover.status !== "ok" || foreign.status !== "ok")
    throw new Error("create");
  try {
    expect(await run(["agent", "add", "--default"], h.deps)).toBe(0);
    const mine = await agentSetsOf(machine);
    expect(mine).toEqual([h.agentFiles.get(agentFile)?.id]);
    expect(mine).not.toContain(leftover.credentials.id);
    expect(await agentSetsOf(other)).toEqual([foreign.credentials.id]);
  } finally {
    await deleteClientCredentials(
      fetch,
      login.account,
      foreign.credentials.resource,
    );
    await accountLogout(fetch, login.account);
    await forgetDefaultAgent(agent);
    const credentials = h.agentFiles.get(agentFile);
    if (credentials !== undefined) await revoke(credentials);
    await revoke(stored(h));
  }
});

test("a credentials file of another agent is named and replaced, and its set is never deleted", async () => {
  const pod = await newPod();
  const kp = `${pod}knowledge-pods/`;
  const agent = `${kp}agents/default#id`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password, email, password],
  });
  // The resource lies in this account's own list, so that the old code
  // would have sent a DELETE for it.
  const login = await accountLogin(fetch, base, email, password);
  if (login.status !== "ok") throw new Error(login.status);
  const list = login.account.clientCredentials.replace(/\/?$/, "/");
  await accountLogout(fetch, login.account);
  const previous: Credentials = {
    webId: "https://old.example/knowledge-pods/agents/default#id",
    issuer: member.issuer,
    id: "knowledge-pods default old",
    secret: "old-secret",
    resource: `${list}old/`,
  };
  h.agentFiles.set(agentFile, previous);
  const deletes: string[] = [];
  h.deps.fetch = (input, init) => {
    if (init?.method === "DELETE")
      deletes.push(input instanceof Request ? input.url : input.toString());
    return fetch(input, init);
  };
  await run(["owner", "login"], h.deps);
  await run(["init"], h.deps);
  try {
    expect(await run(["agent", "add", "--default"], h.deps)).toBe(0);
    expect(h.err).toContain(
      `The credentials file ${agentFile} belonged to another agent, ${previous.webId}; it is replaced.`,
    );
    expect(deletes).not.toContain(previous.resource);
    expect(h.err.join("\n")).not.toContain("could not be deleted");
    const credentials = h.agentFiles.get(agentFile);
    expect(credentials?.webId).toBe(agent);
    expect(await agentSetsOf(machineOf(h))).toEqual([credentials?.id]);
  } finally {
    await forgetDefaultAgent(agent);
    const credentials = h.agentFiles.get(agentFile);
    if (credentials !== undefined && credentials !== previous)
      await revoke(credentials);
    await revoke(stored(h));
  }
});

// kp agent replace-default (#162): the address stays, every credential
// of the agent goes, on whichever machine it was made.
test("kp agent replace-default locks out a lost machine and keeps the agent's address; another machine gets new credentials with kp agent add", async () => {
  const pod = await newPod();
  const agent = `${pod}knowledge-pods/agents/default#id`;
  const config = { webid: member.webId, pod };
  const twice = [email, password, email, password];
  const here = harness({ config, answers: [...twice, email, password] });
  const lost = harness({ config, answers: [...twice, email, password] });
  await run(["owner", "login"], here.deps);
  await run(["init"], here.deps);
  await run(["owner", "login"], lost.deps);
  try {
    expect(await run(["agent", "add", "--default"], here.deps)).toBe(0);
    expect(await run(["agent", "add", "--default"], lost.deps)).toBe(0);
    const before = here.agentFiles.get(agentFile) as Credentials;
    const copied = lost.agentFiles.get(agentFile) as Credentials;

    expect(await run(["agent", "replace-default", "--json"], here.deps)).toBe(
      0,
    );

    expect(JSON.parse(here.out.at(-1) ?? "")).toEqual({
      webId: agent,
      deletedCredentials: 2,
    });
    for (const old of [before, copied])
      await expect(signInWith(old, "the test")).rejects.toMatchObject({
        code: "credentials-invalid",
      });
    const after = here.agentFiles.get(agentFile) as Credentials;
    expect(after.webId).toBe(agent);
    expect(await agentSetsOf(machineOf(here))).toEqual([after.id]);
    expect(await agentSetsOf(machineOf(lost))).toEqual([]);
    expect(await defaultAgentsOf(fetch, member.webId)).toEqual([agent]);
    expect(here.err.join("\n")).not.toContain("Warning");
    // The account page lists ids only: which one is this machine's.
    expect(here.err.join("\n")).toContain(stored(here).id);
    // What the command cannot end itself (specification 1.3, Limits).
    for (const said of [
      "may also hold your own sign-in",
      "a name proves nothing",
      `only if the address shown is ${new URL(base).origin}`,
      "in another account of this server",
      "every login you do not know",
      "every owner you do not know",
      "An app signed in from that browser keeps its access",
    ])
      expect(here.err.join("\n")).toContain(said);
    const printed = [...here.out, ...here.err].join("\n");
    expect(printed).not.toContain(password);
    expect(printed).not.toContain(after.secret);

    // A machine that is kept: its file no longer signs in, so it gets a
    // set of its own; the first machine's stays.
    expect(await run(["agent", "add", "--default"], lost.deps)).toBe(0);
    expect(lost.err.join("\n")).not.toContain("Warning");
    expect(await agentSetsOf(machineOf(lost))).toEqual([
      lost.agentFiles.get(agentFile)?.id,
    ]);
    expect(await agentSetsOf(machineOf(here))).toEqual([after.id]);
  } finally {
    await forgetDefaultAgent(agent);
    for (const h of [here, lost]) {
      const credentials = h.agentFiles.get(agentFile);
      if (credentials !== undefined) await revoke(credentials);
      await revoke(stored(h));
    }
  }
});

// What the person has read when the command first asks something: the
// last moment to stop it.
function saidBeforeAsking(h: Harness): () => string {
  const { ask } = h.deps;
  const from = h.err.length;
  let said: string | undefined;
  h.deps.ask = (question, hidden) => {
    said ??= h.err.slice(from).join("\n");
    return ask(question, hidden);
  };
  return () => said ?? "";
}

test("kp agent replace-default without a sign-in on this machine deletes nothing and warns that the profile may name another server", async () => {
  const h = harness({ config: { webid: member.webId, pod: await newPod() } });
  expect(await run(["agent", "replace-default"], h.deps)).toBe(1);
  expect(h.asked).toEqual([]);
  expect(h.err.at(-1)).toContain("nothing was deleted");
  expect(h.err.at(-1)).toContain(
    "only if the address it shows is your own Solid server",
  );
});

test("kp agent replace-default with a wrong password says that nothing was deleted", async () => {
  const pod = await newPod();
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password, email, password, email, "not-the-password"],
  });
  await run(["owner", "login"], h.deps);
  await run(["init"], h.deps);
  try {
    expect(await run(["agent", "add", "--default"], h.deps)).toBe(0);
    const before = await agentSetsOf(machineOf(h));

    expect(await run(["agent", "replace-default", "--json"], h.deps)).toBe(1);

    const { error } = JSON.parse(h.out.at(-1) ?? "") as {
      error: { message: string };
    };
    expect(error.message).toContain("This run deleted nothing");
    expect(before).toHaveLength(1);
    expect(await agentSetsOf(machineOf(h))).toEqual(before);
  } finally {
    await forgetDefaultAgent(`${pod}knowledge-pods/agents/default#id`);
    const credentials = h.agentFiles.get(agentFile);
    if (credentials !== undefined) await revoke(credentials);
    await revoke(stored(h));
  }
});

test("kp agent replace-default with a start value pod that is not set up says that the credentials are deleted and to check it", async () => {
  const pod = await newPod();
  const h = harness({
    config: { webid: member.webId, pod },
    answers: Array.from({ length: 3 }, () => [email, password]).flat(),
  });
  await run(["owner", "login"], h.deps);
  try {
    expect(await run(["agent", "replace-default", "--json"], h.deps)).toBe(1);

    const { error } = JSON.parse(h.out.at(-1) ?? "") as {
      error: { code: string; message: string };
    };
    expect(error.code).toBe("pod-not-set-up");
    expect(error.message).toContain("The credentials are deleted");
    expect(error.message).toContain("Check that start value");
  } finally {
    await revoke(stored(h));
  }
});

test("kp agent replace-default puts this Pod's agent in place of another one the profile names, and deletes that one's credentials", async () => {
  const pod = await newPod();
  const agent = `${pod}knowledge-pods/agents/default#id`;
  const other = `${await newPod()}knowledge-pods/agents/default#id`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password, email, password],
  });
  await run(["owner", "login"], h.deps);
  await run(["init"], h.deps);
  const machine = crypto.randomUUID();
  const login = await accountLogin(fetch, base, email, password);
  if (login.status !== "ok") throw new Error(login.status);
  await linkWebId(fetch, login.account, other);
  const made = await createClientCredentials(
    fetch,
    login.account,
    agentCredentialsName("default", machine),
    other,
  );
  expect(made.status).toBe("ok");
  await accountLogout(fetch, login.account);
  const person = await asMember();
  await nameDefaultAgent(person.fetch, member.webId, other);
  await person.close();
  const saidBefore = saidBeforeAsking(h);
  try {
    expect(await run(["agent", "replace-default"], h.deps)).toBe(0);

    expect(saidBefore()).toContain(`another default agent, ${other}`);
    expect(saidBefore()).toContain("confirm");
    expect(await agentSetsOf(machine)).toEqual([]);
    expect(await defaultAgentsOf(fetch, member.webId)).toEqual([agent]);
    expect(h.agentFiles.get(agentFile)?.webId).toBe(agent);
  } finally {
    await forgetDefaultAgent(agent);
    await forgetDefaultAgent(other);
    const credentials = h.agentFiles.get(agentFile);
    if (credentials !== undefined) await revoke(credentials);
    await revoke(stored(h));
  }
});

test.each([
  ["the person's own WebID", `<${member.webId}>`],
  [
    "a text that reads like an agent",
    `"${base}x/knowledge-pods/agents/default#id"`,
  ],
  [
    "another agent's address and a text",
    `<${base}member/elsewhere/knowledge-pods/agents/default#id>, "a text"`,
  ],
])(
  "kp agent replace-default with %s as another default agent in the profile deletes only the agent's credentials, then stops",
  async (_, value) => {
    const pod = await newPod();
    const h = harness({
      config: { webid: member.webId, pod },
      answers: Array.from({ length: 3 }, () => [email, password]).flat(),
    });
    await run(["owner", "login"], h.deps);
    await run(["init"], h.deps);
    const patch = async (clause: string) => {
      const person = await asMember();
      const response = await person.fetch(member.webId.replace(/#.*$/, ""), {
        method: "PATCH",
        headers: { "content-type": "text/n3" },
        body: `@prefix solid: <http://www.w3.org/ns/solid/terms#>.
_:p a solid:InsertDeletePatch; solid:${clause} { <${member.webId}> <${kpNs}defaultAgent> ${value}. }.`,
      });
      await response.body?.cancel();
      expect(response.ok).toBe(true);
      await person.close();
    };
    try {
      expect(await run(["agent", "add", "--default"], h.deps)).toBe(0);
      await patch("inserts");
      // Replacing would delete every credential and create none here.
      expect(await run(["agent", "add", "--default"], h.deps)).toBe(1);
      expect(h.err.at(-1)).toContain("Take it out of the profile");
      expect(h.err.at(-1)).not.toContain("replace-default");

      const saidBefore = saidBeforeAsking(h);
      expect(await run(["agent", "replace-default", "--json"], h.deps)).toBe(1);
      expect(saidBefore()).toContain("no new ones are created");
      expect(saidBefore()).not.toMatch(/your profile will name/i);
      expect(JSON.parse(h.out.at(-1) ?? "")).toMatchObject({
        error: { code: "default-agent-exists" },
      });
      expect(await agentSetsOf(machineOf(h))).toEqual([]);
      expect(await setsOf(machineOf(h))).toEqual([stored(h).id]);
    } finally {
      await patch("deletes");
      await forgetDefaultAgent(`${pod}knowledge-pods/agents/default#id`);
      await revoke(stored(h));
    }
  },
);

test.each([
  ["another issuer", ["https://evil.example/"]],
  ["a second issuer", [base, "https://evil.example/"]],
])(
  "kp agent replace-default with %s in the profile asks for the password at the server of the sign-in, and the next run goes on",
  async (_, issuers) => {
    const pod = await newPod();
    const agent = `${pod}knowledge-pods/agents/default#id`;
    const h = harness({
      config: { webid: member.webId, pod },
      answers: Array.from({ length: 4 }, () => [email, password]).flat(),
    });
    await run(["owner", "login"], h.deps);
    await run(["init"], h.deps);
    try {
      expect(await run(["agent", "add", "--default"], h.deps)).toBe(0);
      const profile = member.webId.replace(/#.*$/, "");
      const other = `${base}member/elsewhere/knowledge-pods/agents/default#id`;
      const sent: string[] = [];
      h.deps.fetch = (input, init) => {
        const url = input instanceof Request ? input.url : input.toString();
        sent.push(url);
        return url === profile
          ? Promise.resolve(
              new Response(
                `<${member.webId}> <http://www.w3.org/ns/solid/terms#oidcIssuer> ${issuers.map((i) => `<${i}>`).join(", ")}; <${kpNs}defaultAgent> <${other}>.`,
                { headers: { "content-type": "text/turtle" } },
              ),
            )
          : fetch(input, init);
      };

      const saidBefore = saidBeforeAsking(h);
      expect(await run(["agent", "replace-default", "--json"], h.deps)).toBe(1);

      expect(saidBefore()).toContain("no new ones are created");
      expect(saidBefore()).toContain(`another default agent, ${other}`);
      expect(saidBefore()).not.toMatch(/your profile will name/i);
      expect(JSON.parse(h.out.at(-1) ?? "")).toMatchObject({
        error: { code: "issuer-changed" },
      });
      expect(h.asked.join()).not.toContain("evil.example");
      expect(sent.join()).not.toContain("evil.example");
      expect(await agentSetsOf(machineOf(h))).toEqual([]);

      // Stopped between deleting and creating: the next run completes it.
      h.deps.fetch = fetch;
      expect(await run(["agent", "replace-default"], h.deps)).toBe(0);
      expect(await agentSetsOf(machineOf(h))).toEqual([
        h.agentFiles.get(agentFile)?.id,
      ]);
    } finally {
      await forgetDefaultAgent(agent);
      const credentials = h.agentFiles.get(agentFile);
      if (credentials !== undefined) await revoke(credentials);
      await revoke(stored(h));
    }
  },
);

test("kp agent add --default never asks for the password at another server than the one of the sign-in on this machine, and writes nothing", async () => {
  const pod = await newPod();
  const agent = `${pod}knowledge-pods/agents/default#id`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password],
  });
  await run(["owner", "login"], h.deps);
  await run(["init"], h.deps);
  h.asked.length = 0;
  // The real issuer as a text: the Pod still accepts the person, while
  // only the other one counts as an address.
  const profile = member.webId.replace(/#.*$/, "");
  const sent: string[] = [];
  h.deps.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    sent.push(url);
    return url === profile
      ? Promise.resolve(
          new Response(
            `<${member.webId}> <http://www.w3.org/ns/solid/terms#oidcIssuer> "${base}", <https://evil.example/>.`,
            { headers: { "content-type": "text/turtle" } },
          ),
        )
      : fetch(input, init);
  };
  try {
    expect(await run(["agent", "add", "--default", "--json"], h.deps)).toBe(1);

    expect(JSON.parse(h.out.at(-1) ?? "")).toMatchObject({
      error: { code: "issuer-changed" },
    });
    expect(h.asked).toEqual([]);
    expect(sent.join()).not.toContain("evil.example");
    const person = await asMember();
    const document = await person.fetch(agent.replace(/#.*$/, ""));
    await document.body?.cancel();
    await person.close();
    expect(document.status).toBe(404);
  } finally {
    await revoke(stored(h));
  }
});

test("kp agent replace-default never takes an agent out of the profile whose credentials it did not delete", async () => {
  const pod = await newPod();
  const agent = `${pod}knowledge-pods/agents/default#id`;
  const other = `${base}member/elsewhere/knowledge-pods/agents/default#id`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: Array.from({ length: 3 }, () => [email, password]).flat(),
  });
  await run(["owner", "login"], h.deps);
  await run(["init"], h.deps);
  const person = await asMember();
  await nameDefaultAgent(person.fetch, member.webId, other);
  await person.close();
  // The first read of the profile fails, the later ones do not.
  const profile = member.webId.replace(/#.*$/, "");
  let failed = false;
  h.deps.fetch = (input, init) => {
    if (input !== profile || failed) return fetch(input, init);
    failed = true;
    return Promise.resolve(new Response(null, { status: 500 }));
  };
  try {
    expect(await run(["agent", "replace-default", "--json"], h.deps)).toBe(1);
    expect(failed).toBe(true);
    expect(JSON.parse(h.out.at(-1) ?? "")).toMatchObject({
      error: { code: "default-agent-exists" },
    });
    expect(await defaultAgentsOf(fetch, member.webId)).toEqual([other]);

    expect(await run(["agent", "replace-default"], h.deps)).toBe(0);
    expect(await defaultAgentsOf(fetch, member.webId)).toEqual([agent]);
  } finally {
    await forgetDefaultAgent(agent);
    await forgetDefaultAgent(other);
    const credentials = h.agentFiles.get(agentFile);
    if (credentials !== undefined) await revoke(credentials);
    await revoke(stored(h));
  }
});

test("a profile that names the default agent twice names one", async () => {
  const agent = "https://pod.example/knowledge-pods/agents/default#id";
  const owner = "https://pod.example/profile/card#me";
  const triple = `<${owner}> <${kpNs}defaultAgent> <${agent}>.`;
  const methods: string[] = [];
  const twice: typeof fetch = (_, init) => {
    methods.push(init?.method ?? "GET");
    return Promise.resolve(
      new Response(`${triple}\n${triple}`, {
        headers: { "content-type": "text/turtle" },
      }),
    );
  };
  expect(await nameDefaultAgent(twice, owner, agent)).toEqual({
    status: "named",
  });
  expect(methods).not.toContain("PATCH");
});

test("kp agent replace-default deletes the credentials also when the person can no longer sign in to the Pod", async () => {
  const pod = await newPod();
  const agent = `${pod}knowledge-pods/agents/default#id`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: Array.from({ length: 3 }, () => [email, password]).flat(),
  });
  await run(["owner", "login"], h.deps);
  await run(["init"], h.deps);
  const owner = stored(h);
  try {
    expect(await run(["agent", "add", "--default"], h.deps)).toBe(0);
    h.keychain.set(
      member.webId,
      JSON.stringify({ ...owner, secret: "refused" }),
    );

    expect(await run(["agent", "replace-default", "--json"], h.deps)).toBe(1);

    expect(JSON.parse(h.out.at(-1) ?? "")).toMatchObject({
      error: { code: "credentials-invalid" },
    });
    expect(await agentSetsOf(machineOf(h))).toEqual([]);
  } finally {
    await forgetDefaultAgent(agent);
    await revoke(owner);
  }
});

test("kp agent replace-default says when credentials are left, creates none, and the next run completes it", async () => {
  const pod = await newPod();
  const agent = `${pod}knowledge-pods/agents/default#id`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: Array.from({ length: 4 }, () => [email, password]).flat(),
  });
  await run(["owner", "login"], h.deps);
  await run(["init"], h.deps);
  try {
    expect(await run(["agent", "add", "--default"], h.deps)).toBe(0);
    const before = h.agentFiles.get(agentFile) as Credentials;
    h.deps.fetch = (input, init) =>
      init?.method === "DELETE" && input === before.resource
        ? Promise.resolve(new Response(null, { status: 500 }))
        : fetch(input, init);

    expect(await run(["agent", "replace-default", "--json"], h.deps)).toBe(1);

    expect(JSON.parse(h.out.at(-1) ?? "")).toMatchObject({
      error: { code: "agent-credentials-left" },
    });
    expect(await agentSetsOf(machineOf(h))).toEqual([before.id]);

    h.deps.fetch = fetch;
    expect(await run(["agent", "replace-default"], h.deps)).toBe(0);
    const after = h.agentFiles.get(agentFile) as Credentials;
    expect(after.id).not.toBe(before.id);
    expect(await agentSetsOf(machineOf(h))).toEqual([after.id]);
  } finally {
    await forgetDefaultAgent(agent);
    const credentials = h.agentFiles.get(agentFile);
    if (credentials !== undefined) await revoke(credentials);
    await revoke(stored(h));
  }
});

test("the agent sets of one machine are told apart from those of another", () => {
  const mine = crypto.randomUUID();
  const name = agentCredentialsName("default", mine);
  expect(name).toBe(`knowledge-pods default ${mine}`);
  expect(
    isAgentSetOfMachine(`knowledge-pods-default-${mine}_x`, "default", mine),
  ).toBe(true);
  expect(
    isAgentSetOfMachine(
      `knowledge-pods-default-${crypto.randomUUID()}_x`,
      "default",
      mine,
    ),
  ).toBe(false);
  expect(
    isAgentSetOfMachine(`knowledge-pods-owner-${mine}_x`, "default", mine),
  ).toBe(false);
});

test.each([
  ["an option with a value", ["owner", "login", "--secret=hunter2"]],
  ["a short option with a value", ["owner", "login", "-shunter2"]],
  [
    "an argument the command does not take",
    ["owner", "login", "--manual", "hunter2"],
  ],
  ["an unknown command", ["owner", "hunter2"]],
])("a usage error repeats nothing of %s", async (_, argv) => {
  // Captured --json output, a CI log for example, must not hold a
  // secret typed on the command line by mistake.
  const plain = harness();
  expect(await run(argv, plain.deps)).toBe(2);
  expect(plain.err.join("\n")).toMatch(/--help/);

  const h = harness();
  expect(await run([...argv, "--json"], h.deps)).toBe(2);
  expect(JSON.parse(h.out.join(""))).toMatchObject({
    error: { code: "usage" },
  });
  expect(
    [...plain.out, ...plain.err, ...h.out, ...h.err].join("\n"),
  ).not.toContain("hunter2");
});

test("a Pod whose server does not answer after the login is unreachable, and the sign-in stays stored", async () => {
  // A port nobody listens on any more.
  const server = await localServer((_, response) => response.end());
  const pod = server.url;
  await server.close();
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password],
  });

  expect(await run(["owner", "login", "--json"], h.deps)).toBe(1);
  const { error } = JSON.parse(h.out.join("")) as {
    error: { code: string; message: string };
  };
  expect(error.code).toBe("server-unreachable");
  expect(error.message).toContain("Your sign-in is stored");
  await revoke(stored(h));
});

test("a WebID start value is shown without the control and direction characters it holds", async () => {
  const webid = `${base}nobody\u001b[31m‮/profile/card#me`;
  const h = harness({ config: { webid, pod: `${base}member/` } });

  expect(await run(["owner", "login", "--json"], h.deps)).toBe(1);
  const { error } = JSON.parse(h.out.join("")) as {
    error: { code: string; message: string };
  };
  expect(error.code).toBe("profile-unreadable");
  const printed = [...h.out, ...h.err].join("\n");
  expect(printed).not.toContain("\u001b");
  expect(printed).not.toContain("‮");
});

test.each([
  [
    "a Pod with a user and password",
    { pod: "https://julia:hunter2@pod.example/" },
  ],
  [
    "a WebID with a user and password",
    { webid: "https://julia:hunter2@pod.example/card#me" },
  ],
  ["a Pod with a query", { pod: "https://pod.example/julia/?hunter2" }],
  ["a Pod with a fragment", { pod: "https://pod.example/julia/#hunter2" }],
  ["a Pod that ends in a bare ?", { pod: "https://pod.example/hunter2/?" }],
  ["a Pod that ends in a bare #", { pod: "https://pod.example/hunter2/#" }],
])("%s cannot be used, and is not shown", async (_, values) => {
  const h = harness({
    config: {
      webid: "https://pod.example/julia/profile/card#me",
      pod: "https://pod.example/julia/",
      ...values,
    },
  });

  expect(await run(["owner", "login", "--json"], h.deps)).toBe(1);
  expect(JSON.parse(h.out.join(""))).toMatchObject({
    error: { code: "start-value-invalid" },
  });
  expect([...h.out, ...h.err].join("\n")).not.toContain("hunter2");
  expect(h.asked).toEqual([]);
});

test("a WebID start value is used as the URL parser writes it", async () => {
  // A host in capitals names the same WebID; the profile and the
  // keychain know it in its usual form.
  const webid = member.webId.replace("localhost", "LOCALHOST");
  expect(webid).not.toBe(member.webId);
  const h = harness({
    config: { webid, pod: await newPod() },
    answers: [email, password],
  });

  expect(await run(["owner", "login", "--json"], h.deps)).toBe(0);
  expect(JSON.parse(h.out.join(""))).toEqual({ webId: member.webId });
  await revoke(stored(h));
});

// Deletes a set of credentials the test created, signed in to the account.
async function revoke(credentials: Credentials): Promise<void> {
  const login = await accountLogin(fetch, base, email, password);
  if (login.status !== "ok") throw new Error(login.status);
  await deleteClientCredentials(fetch, login.account, credentials.resource);
  await accountLogout(fetch, login.account);
}

// kp config show and kp config set (task #164; specification 1.5,
// "Start values"; ADR-0039).
const fileOf = (h: Harness) =>
  JSON.parse(h.files.get(configPath) ?? "{}") as Record<string, unknown>;

test("kp config show names every start value and where it comes from", async () => {
  const h = harness({
    config: { webid: member.webId, "classification.model": "example-model-1" },
    env: {
      KP_POD: "https://pod.example/julia/",
      KP_CLASSIFICATION_KEY: "k-123",
    },
  });

  expect(await run(["config", "show", "--json"], h.deps)).toBe(0);
  // With --json, standard output holds one JSON object and nothing else.
  expect(h.out).toHaveLength(1);
  const shown = JSON.parse(h.out.at(-1) ?? "") as {
    file: string;
    values: { key: string | null; variable: string | null; from: string }[];
  };
  expect(shown.file).toBe(configPath);
  expect(shown.values.map((v) => [v.key ?? v.variable, v.from])).toEqual([
    ["webid", "file"],
    ["pod", "variable"],
    ["agent", "default"],
    ["classification.endpoint", "missing"],
    ["classification.model", "file"],
    ["chat.endpoint", "missing"],
    ["chat.model", "missing"],
    ["speech.endpoint", "missing"],
    ["machine", "missing"],
    ["KP_CLASSIFICATION_KEY", "variable"],
    ["KP_CHAT_KEY", "missing"],
  ]);
  expect(h.out.join("\n")).not.toContain("k-123");

  const text = harness({ config: { webid: member.webId } });
  expect(await run(["config", "show"], text.deps)).toBe(0);
  expect(text.out.join("\n")).toMatch(/webid .*\(file\)/);
  expect(text.out.join("\n")).toMatch(/pod +\(missing\)/);
});

test("kp config set writes one key and keeps the others", async () => {
  const machine = "0b5c2f71-9a3e-4d68-8f14-7c2e9d0a6b35";
  const h = harness({ config: { webid: member.webId, machine } });

  expect(
    await run(["config", "set", "pod", "https://Pod.Example/julia/"], h.deps),
  ).toBe(0);
  expect(fileOf(h)).toEqual({
    webid: member.webId,
    machine,
    pod: "https://pod.example/julia/",
  });
  // Only the classification asks for a restart.
  expect(h.err.join("\n")).not.toContain("Restart");
});

test("kp config set says when a variable overrides the key on this machine", async () => {
  const h = harness({ env: { KP_POD: "https://other.example/x/" } });
  expect(
    await run(["config", "set", "pod", "https://pod.example/julia/"], h.deps),
  ).toBe(0);
  expect(h.err.join("\n")).toContain("KP_POD");
});

test.each([
  ["an unknown key", ["colour", "blue"], "config-key-unknown"],
  [
    "a value a reader could not use",
    ["webid", "https://julia:hunter2@pod.example/#me"],
    "start-value-invalid",
  ],
])("kp config set refuses %s and writes nothing", async (_, args, code) => {
  const h = harness({ config: { webid: member.webId } });
  expect(await run(["config", "set", ...args, "--json"], h.deps)).toBe(1);
  expect(JSON.parse(h.out.at(-1) ?? "")).toMatchObject({ error: { code } });
  expect(fileOf(h)).toEqual({ webid: member.webId });
  expect(h.out.join("\n")).not.toContain("hunter2");
});

test("kp config set of the classification writes the Pod's preferences, then the file", async () => {
  const pod = await newPod();
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password],
  });
  await run(["owner", "login"], h.deps);
  await run(["init"], h.deps);

  expect(
    await run(
      ["config", "set", "classification.model", "example-model-2"],
      h.deps,
    ),
  ).toBe(0);
  expect(fileOf(h)["classification.model"]).toBe("example-model-2");
  // The memory server compares the two only when it starts.
  expect(h.err).toContain(
    "Restart the memory server in your harness so that it uses the new value.",
  );
  // With a variable that overrides it, a restart alone keeps the old value.
  h.deps.env.KP_CLASSIFICATION_MODEL = "example-model-1";
  h.err.length = 0;
  expect(
    await run(
      ["config", "set", "classification.model", "example-model-2"],
      h.deps,
    ),
  ).toBe(0);
  expect(h.err).toContain(
    "Unset KP_CLASSIFICATION_MODEL, then restart the memory server in your harness so that it uses the new value.",
  );
  expect(h.err).not.toContain(
    "Restart the memory server in your harness so that it uses the new value.",
  );
  const preferences = await signInWith(stored(h), "test").then(
    async (session) => {
      try {
        const response = await session.fetch(
          `${pod}knowledge-pods/settings/preferences.ttl`,
        );
        return await response.text();
      } finally {
        await session.close();
      }
    },
  );
  expect(preferences).toContain("example-model-2");
  await revoke(stored(h));
});

test("kp config set of the classification without a login changes nothing", async () => {
  const h = harness({ config: { webid: member.webId, pod: await newPod() } });
  expect(
    await run(
      ["config", "set", "classification.model", "example-model-2", "--json"],
      h.deps,
    ),
  ).toBe(1);
  expect(JSON.parse(h.out.at(-1) ?? "")).toMatchObject({
    error: { code: "not-signed-in" },
  });
  expect(fileOf(h)["classification.model"]).toBeUndefined();
});

test("kp config set of the classification before kp init says to set up the Pod first", async () => {
  const h = harness({
    config: { webid: member.webId, pod: await newPod() },
    answers: [email, password],
  });
  await run(["owner", "login"], h.deps);

  expect(
    await run(
      [
        "config",
        "set",
        "classification.endpoint",
        "https://c.example/v1",
        "--json",
      ],
      h.deps,
    ),
  ).toBe(1);
  expect(JSON.parse(h.out.at(-1) ?? "")).toMatchObject({
    error: { code: "preferences-missing" },
  });
  expect(fileOf(h)["classification.endpoint"]).toBeUndefined();
  await revoke(stored(h));
});

test("kp config set says so when the Pod took the classification but the file did not", async () => {
  const pod = await newPod();
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password],
  });
  await run(["owner", "login"], h.deps);
  await run(["init"], h.deps);
  h.failWrites.now = true;

  expect(
    await run(
      ["config", "set", "classification.model", "example-model-3", "--json"],
      h.deps,
    ),
  ).toBe(1);
  const failed = JSON.parse(h.out.at(-1) ?? "") as {
    error: { code: string; message: string };
  };
  expect(failed.error.code).toBe("config-file-unwritten");
  expect(failed.error.message).toMatch(/Pod/);
  await revoke(stored(h));
});

test("kp init with an endpoint the rule refuses says so before signing in", async () => {
  const h = harness({
    config: {
      webid: member.webId,
      pod: "https://pod.example/julia/",
      "classification.endpoint": "http://classifier.example/v1",
    },
  });
  expect(await run(["init", "--json"], h.deps)).toBe(1);
  expect(JSON.parse(h.out.at(-1) ?? "")).toMatchObject({
    error: { code: "start-value-invalid" },
  });
});

test("kp config set reports success when it wrote, though another value in the file is broken", async () => {
  const h = harness({ config: { webid: member.webId, agent: "Not Valid" } });
  expect(
    await run(
      ["config", "set", "pod", "https://pod.example/julia/", "--json"],
      h.deps,
    ),
  ).toBe(0);
  expect(fileOf(h).pod).toBe("https://pod.example/julia/");
});

test("kp config show prints no control character of a value", async () => {
  const h = harness({ config: { "classification.model": "m\u001b[31m1" } });
  expect(await run(["config", "show"], h.deps)).toBe(0);
  expect(h.out.join("\n")).not.toContain("\u001b");
});

test("kp init with an empty model says so before signing in", async () => {
  const h = harness({
    config: {
      webid: member.webId,
      pod: "https://pod.example/julia/",
      "classification.model": "",
    },
  });
  expect(await run(["init", "--json"], h.deps)).toBe(1);
  expect(JSON.parse(h.out.at(-1) ?? "")).toMatchObject({
    error: { code: "start-value-invalid" },
  });
});

// kp setup (task #165; specification 1.5, "Sign-in and setup"): the
// sign-in, the setup of the Pod and the default agent in one command.
async function cleanUp(h: Harness, agent: string): Promise<void> {
  await forgetDefaultAgent(agent);
  const credentials = h.agentFiles.get(agentFile);
  if (credentials !== undefined) await revoke(credentials);
  if (h.keychain.has(member.webId)) await revoke(stored(h));
}

test("kp setup on a new Pod asks once, and leaves the owner signed in, the Pod set up and the default agent working", async () => {
  const pod = await newPod();
  const kp = `${pod}knowledge-pods/`;
  const agent = `${kp}agents/default#id`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password],
  });
  try {
    expect(await run(["setup", "--json"], h.deps)).toBe(0);
    // Email and password, once, for both sets of credentials.
    expect(h.asked).toEqual([
      expect.stringMatching(/^plain: /),
      expect.stringMatching(/^hidden: /),
    ]);
    expect(stored(h)).toMatchObject({ webId: member.webId });
    expect(await setsOf(machineOf(h))).toContain(stored(h).id);
    const credentials = h.agentFiles.get(agentFile);
    expect(credentials?.webId).toBe(agent);
    expect(await agentSetsOf(machineOf(h))).toEqual([credentials?.id]);
    const session = await signInWith(credentials as Credentials, "the test");
    const memory = await session.fetch(`${kp}memory/`);
    await memory.body?.cancel();
    await session.close();
    expect(memory.status).toBe(200);
    expect(JSON.parse(h.out.at(-1) ?? "")).toMatchObject({
      webId: member.webId,
      agent,
      signedInAnew: true,
    });
    const printed = [...h.out, ...h.err].join("\n");
    expect(printed).not.toContain(password);
    expect(printed).not.toContain(credentials?.secret ?? "no secret");

    // A second run finds everything done and asks for nothing.
    expect(await run(["setup"], h.deps)).toBe(0);
    expect(h.asked).toHaveLength(2);
    expect(await agentSetsOf(machineOf(h))).toEqual([credentials?.id]);
  } finally {
    await cleanUp(h, agent);
  }
});

test.each([
  ["after the sign-in", [["owner", "login"]]],
  ["after the setup of the Pod", [["owner", "login"], ["init"]]],
] as [string, string[][]][])(
  "kp setup stopped %s is completed by the next run, which asks once",
  async (_, done) => {
    const pod = await newPod();
    const agent = `${pod}knowledge-pods/agents/default#id`;
    const h = harness({
      config: { webid: member.webId, pod },
      answers: [email, password, email, password],
    });
    try {
      for (const command of done) expect(await run(command, h.deps)).toBe(0);
      const asked = h.asked.length;
      const owner = stored(h).id;
      expect(await run(["setup"], h.deps)).toBe(0);
      expect(h.asked.length - asked).toBe(2);
      // The sign-in was kept, not made anew: the two questions are the
      // agent's.
      expect(stored(h).id).toBe(owner);
      expect(h.agentFiles.get(agentFile)?.webId).toBe(agent);
    } finally {
      await cleanUp(h, agent);
    }
  },
);

test("kp setup stopped while creating the agent is completed by the next run, which leaves no set behind", async () => {
  const pod = await newPod();
  const agent = `${pod}knowledge-pods/agents/default#id`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password, email, password],
    failCredentialsFile: true,
  });
  try {
    expect(await run(["setup", "--json"], h.deps)).toBe(1);
    expect(JSON.parse(h.out.at(-1) ?? "")).toMatchObject({
      error: { code: "credentials-file-unwritable" },
    });
    expect(h.asked).toHaveLength(2);
    expect(await agentSetsOf(machineOf(h))).toEqual([]);

    h.failCredentialsFile.now = false;
    const owner = stored(h).id;
    expect(await run(["setup"], h.deps)).toBe(0);
    // The sign-in of the first run stands, so only the agent asks.
    expect(h.asked).toHaveLength(4);
    expect(stored(h).id).toBe(owner);
    const credentials = h.agentFiles.get(agentFile);
    expect(await agentSetsOf(machineOf(h))).toEqual([credentials?.id]);
  } finally {
    await cleanUp(h, agent);
  }
});

test("kp setup on a second machine signs in, finds the Pod set up and creates this machine's agent set", async () => {
  const pod = await newPod();
  const agent = `${pod}knowledge-pods/agents/default#id`;
  const first = harness({
    config: { webid: member.webId, pod },
    answers: [email, password],
  });
  const second = harness({
    config: { webid: member.webId, pod },
    answers: [email, password],
  });
  try {
    expect(await run(["setup"], first.deps)).toBe(0);
    const firstSet = first.agentFiles.get(agentFile)?.id;

    expect(await run(["setup", "--json"], second.deps)).toBe(0);
    expect(second.asked).toHaveLength(2);
    expect(machineOf(second)).not.toBe(machineOf(first));
    const secondSet = second.agentFiles.get(agentFile)?.id;
    expect(await agentSetsOf(machineOf(second))).toEqual([secondSet]);
    // The first machine keeps its own sets.
    expect(await agentSetsOf(machineOf(first))).toEqual([firstSet]);
    expect(await setsOf(machineOf(first))).toContain(stored(first).id);
  } finally {
    await cleanUp(second, agent);
    const credentials = first.agentFiles.get(agentFile);
    if (credentials !== undefined) await revoke(credentials);
    await revoke(stored(first));
  }
});

// The account sessions a run logs out of, by the POST to the logout
// address the account interface names.
function recordLogouts(h: Harness): string[] {
  const logouts: string[] = [];
  const inner = h.deps.fetch;
  h.deps.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (init?.method === "POST" && url.includes("logout")) logouts.push(url);
    return inner(input, init);
  };
  return logouts;
}

test("kp setup logs out of the account once, after a run that succeeded and after one that stopped", async () => {
  const pod = await newPod();
  const agent = `${pod}knowledge-pods/agents/default#id`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password, email, password],
    failCredentialsFile: true,
  });
  const logouts = recordLogouts(h);
  try {
    expect(await run(["setup"], h.deps)).toBe(1);
    expect(logouts).toHaveLength(1);
    h.failCredentialsFile.now = false;
    expect(await run(["setup"], h.deps)).toBe(0);
    expect(logouts).toHaveLength(2);
  } finally {
    await cleanUp(h, agent);
  }
});

test("kp setup with a keychain entry that is no JSON signs in anew", async () => {
  const pod = await newPod();
  const agent = `${pod}knowledge-pods/agents/default#id`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password],
  });
  h.keychain.set(member.webId, "not json");
  try {
    expect(await run(["setup"], h.deps)).toBe(0);
    expect(h.asked).toHaveLength(2);
    expect(stored(h)).toMatchObject({ webId: member.webId });
  } finally {
    await cleanUp(h, agent);
  }
});

test("kp setup whose sign-in works but whose Pod check fails stops and says to run kp setup again", async () => {
  const pod = await newPod();
  const agent = `${pod}knowledge-pods/agents/default#id`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password],
  });
  try {
    await run(["setup"], h.deps);
    // A Pod the member does not control.
    h.files.set(
      configPath,
      JSON.stringify({ ...fileOf(h), pod: `${base}owner/` }),
    );
    expect(await run(["setup", "--json"], h.deps)).toBe(1);
    const failed = JSON.parse(h.out.at(-1) ?? "") as {
      error: { code: string; message: string };
    };
    expect(failed.error.code).toMatch(/^pod-/);
    expect(failed.error.message).toContain("kp setup");
    expect(h.asked).toHaveLength(2);
  } finally {
    h.files.set(configPath, JSON.stringify({ ...fileOf(h), pod }));
    await cleanUp(h, agent);
  }
});

test("kp setup whose sign-in fails for a reason a new login cannot fix stops without asking", async () => {
  const pod = await newPod();
  const agent = `${pod}knowledge-pods/agents/default#id`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password],
  });
  try {
    await run(["setup"], h.deps);
    const working = stored(h);
    // An issuer that does not answer.
    h.keychain.set(
      member.webId,
      JSON.stringify({
        ...working,
        issuer: `http://localhost:${await freePort()}/`,
      }),
    );
    expect(await run(["setup", "--json"], h.deps)).toBe(1);
    const failed = JSON.parse(h.out.at(-1) ?? "") as {
      error: { code: string; message: string };
    };
    expect(failed.error.code).toBe("server-unreachable");
    // It says how to go on: again, or a new sign-in if the server moved.
    expect(failed.error.message).toContain("kp setup");
    expect(failed.error.message).toContain("kp owner login");
    expect(h.asked).toHaveLength(2);
    h.keychain.set(member.webId, JSON.stringify(working));
  } finally {
    await cleanUp(h, agent);
  }
});

test("kp setup completes an agent whose rights were not entered, as after a stop in steps 8 to 10", async () => {
  const pod = await newPod();
  const kp = `${pod}knowledge-pods/`;
  const agent = `${kp}agents/default#id`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password, email, password],
  });
  try {
    await run(["setup"], h.deps);
    const before = h.agentFiles.get(agentFile)?.id;
    // Take the agent out of the #agents block of memory/, as a stop
    // before step 8 leaves it.
    const person = await signInWith(stored(h), "the test");
    const patched = await person.fetch(`${kp}memory/.acl`, {
      method: "PATCH",
      headers: { "content-type": "text/n3" },
      body: `@prefix solid: <http://www.w3.org/ns/solid/terms#>.
_:p a solid:InsertDeletePatch; solid:deletes { <#agents> <http://www.w3.org/ns/auth/acl#agent> <${agent}>. }.`,
    });
    await patched.body?.cancel();
    await person.close();
    expect(patched.ok).toBe(true);

    expect(await run(["setup"], h.deps)).toBe(0);
    const after = h.agentFiles.get(agentFile);
    expect(after?.id).not.toBe(before);
    // The set of the file that no longer worked is gone.
    expect(await agentSetsOf(machineOf(h))).toEqual([after?.id]);
    const session = await signInWith(after as Credentials, "the test");
    const memory = await session.fetch(`${kp}memory/`);
    await memory.body?.cancel();
    await session.close();
    expect(memory.status).toBe(200);
  } finally {
    await cleanUp(h, agent);
  }
});

test("kp setup with a keychain entry that signs in as someone else signs in anew", async () => {
  const pod = await newPod();
  const agent = `${pod}knowledge-pods/agents/default#id`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password],
  });
  // The entry for the member holds the reader's credentials.
  h.keychain.set(
    member.webId,
    JSON.stringify({
      webId: member.webId,
      issuer: reader.issuer,
      id: reader.id,
      secret: reader.secret,
      resource: reader.resource,
    }),
  );
  try {
    expect(await run(["setup"], h.deps)).toBe(0);
    expect(h.asked).toHaveLength(2);
    expect(stored(h).id).not.toBe(reader.id);
  } finally {
    await cleanUp(h, agent);
  }
});

// ---- kp contact add and kp contact list (task 4.1, part 2)

// A contact's profile and agent document on a server of their own, as
// another person's would be; read without sign-in.
const contactDocuments = new Map<string, string>();
// The status a contact's Pod root answers with: 200 with the type
// pim:Storage, or the status given (401 for a root that needs sign-in).
const contactRoots = new Map<string, number>();
// Run when a contact's Pod root is asked, before it answers.
const contactRootAsked = new Map<string, () => Promise<void>>();
let contactServer: Awaited<ReturnType<typeof localServer>> | null = null;

async function contactPerson(
  name: string,
  actsForThem = true,
): Promise<{ webId: string; agent: string; pod: string }> {
  contactServer ??= await localServer((request, response) => {
    const root = contactRoots.get(request.url ?? "");
    if (root !== undefined) {
      const asked = contactRootAsked.get(request.url ?? "");
      void (asked?.() ?? Promise.resolve()).then(() => {
        response.writeHead(
          root,
          root === 200
            ? { link: '<http://www.w3.org/ns/pim/space#Storage>; rel="type"' }
            : {},
        );
        response.end();
      });
      return;
    }
    const body = contactDocuments.get(request.url ?? "");
    response.writeHead(body === undefined ? 404 : 200, {
      "content-type": "text/turtle",
    });
    response.end(body ?? "");
  });
  const id = crypto.randomUUID().slice(0, 8);
  const root = contactServer.url.slice(0, -1);
  const webId = `${root}/${id}/profile/card#me`;
  const agent = `${root}/${id}/knowledge-pods/agents/default#id`;
  const pod = `${root}/${id}/`;
  contactRoots.set(`/${id}/`, 200);
  contactDocuments.set(
    `/${id}/profile/card`,
    `<#me> <http://xmlns.com/foaf/0.1/name> ${JSON.stringify(name)} ; <https://knowledge-pods.example/vocab#defaultAgent> <${agent}> ; <http://www.w3.org/ns/pim/space#storage> <${pod}> .`,
  );
  // A second agent, named in the profile by `switchAgent`.
  contactDocuments.set(
    `/${id}/knowledge-pods/agents/second`,
    `<#id> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${webId}> .`,
  );
  contactDocuments.set(
    `/${id}/knowledge-pods/agents/default`,
    `<#id> <http://www.w3.org/ns/prov#actedOnBehalfOf> <${actsForThem ? webId : "https://elsewhere.example/#me"}> .`,
  );
  return { webId, agent, pod };
}

// The owner signed in and the Pod set up, with the answers the person
// gives after the login's two.
async function ownerWithPod(
  options: { answers?: string[]; interactive?: false; init?: false } = {},
): Promise<Harness> {
  const pod = await newPod();
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password, ...(options.answers ?? [])],
    ...(options.interactive === false ? { interactive: false } : {}),
  });
  expect(await run(["owner", "login"], h.deps)).toBe(0);
  if (options.init !== false) expect(await run(["init"], h.deps)).toBe(0);
  return h;
}

const lastJson = (h: Harness) => JSON.parse(h.out.at(-1) ?? "null") as unknown;

test("kp contact add shows the name and the checked default agent, proposes a handle, and adds the contact once confirmed", async () => {
  const amelia = await contactPerson("Amelia Example");
  const h = await ownerWithPod({ answers: ["", "y", "n"] });

  expect(await run(["contact", "add", amelia.webId, "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({
    status: "added",
    handle: "amelia",
    name: "Amelia Example",
    person: amelia.webId,
    defaultAgent: amelia.agent,
    pod: null,
  });
  expect(h.asked.slice(-3)).toEqual([
    "plain: Handle [amelia]: ",
    "plain: Add amelia as a contact? [y/N] ",
    "plain: Shall your agents read what amelia shares? [y/N] ",
  ]);
  expect(h.err.join("\n")).toContain(amelia.agent);
  expect(h.err.join("\n")).toContain("Amelia Example");

  expect(await run(["contact", "list", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({
    contacts: [
      {
        handle: "amelia",
        name: "Amelia Example",
        person: amelia.webId,
        defaultAgent: amelia.agent,
        pod: null,
      },
    ],
  });
  expect(await run(["contact", "list"], h.deps)).toBe(0);
  expect(h.out.at(-1)).toBe(
    `amelia  Amelia Example  ${amelia.webId}  ${amelia.agent}  no Pod entered`,
  );
  await revoke(stored(h));
});

test("kp contact add that the owner does not confirm adds nothing", async () => {
  const amelia = await contactPerson("Amelia Example");
  const h = await ownerWithPod({ answers: ["mia", "n"] });

  expect(await run(["contact", "add", amelia.webId, "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({ status: "not-added" });
  expect(await run(["contact", "list", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({ contacts: [] });
  await revoke(stored(h));
});

test("kp contact add without a terminal needs the default agent the owner checked", async () => {
  const amelia = await contactPerson("Amelia Example");
  const h = await ownerWithPod({ interactive: false });

  // No decision without a terminal: exit 2, and the command that makes it.
  expect(await run(["contact", "add", amelia.webId, "--json"], h.deps)).toBe(2);
  // What a terminal would show, so that the app's page can show it and
  // confirm with the same values.
  expect(lastJson(h)).toMatchObject({
    error: {
      code: "decision-needed",
      name: "Amelia Example",
      person: amelia.webId,
      defaultAgent: amelia.agent,
      handle: "amelia",
      pod: amelia.pod,
    },
  });
  // Quoted, so that what a profile names cannot be read by a shell, and
  // on a line of its own, so that it can be pasted as it stands; with
  // the proposed handle, so that the owner sees it before it is written
  // (ADR-0073).
  const message = (lastJson(h) as { error: { message: string } }).error.message;
  expect(message.split("\n").at(-1)).toBe(
    `  kp contact add '${amelia.webId}' --confirm-default-agent '${amelia.agent}' --handle amelia`,
  );

  // Another agent than the profile's is refused.
  expect(
    await run(
      [
        "contact",
        "add",
        amelia.webId,
        "--confirm-default-agent",
        "https://elsewhere.example/agents/default#id",
        "--json",
      ],
      h.deps,
    ),
  ).toBe(1);
  expect(lastJson(h)).toMatchObject({
    error: { code: "default-agent-mismatch" },
  });

  // A handle that is none is a usage error.
  expect(
    await run(
      ["contact", "add", amelia.webId, "--handle", "Amelia", "--json"],
      h.deps,
    ),
  ).toBe(2);
  expect(lastJson(h)).toMatchObject({ error: { code: "usage" } });

  expect(await run(["contact", "list", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({ contacts: [] });

  // The agent the owner checked, with a handle of the owner's.
  expect(
    await run(
      [
        "contact",
        "add",
        amelia.webId,
        "--confirm-default-agent",
        amelia.agent,
        "--handle",
        "mia",
        "--json",
      ],
      h.deps,
    ),
  ).toBe(0);
  expect(lastJson(h)).toMatchObject({ status: "added", handle: "mia" });

  // Entered again: nothing changes.
  expect(
    await run(
      [
        "contact",
        "add",
        amelia.webId,
        "--confirm-default-agent",
        amelia.agent,
        "--json",
      ],
      h.deps,
    ),
  ).toBe(0);
  expect(lastJson(h)).toEqual({ status: "exists", handle: "mia", pod: null });
  await revoke(stored(h));
});

test("kp contact add for a profile whose agent does not name the person adds nothing and asks nothing", async () => {
  const other = await contactPerson("Other Example", false);
  const h = await ownerWithPod();

  expect(await run(["contact", "add", other.webId, "--json"], h.deps)).toBe(1);
  expect(lastJson(h)).toMatchObject({ error: { code: "agent-not-theirs" } });
  expect(h.asked).toHaveLength(2);
  await revoke(stored(h));
});

// ---- from the first review of this branch

// The profile of a person made by contactPerson names their second agent.
function switchAgent(person: { webId: string }, name: string): string {
  const path = new URL(person.webId).pathname;
  const second = person.webId.replace(
    "/profile/card#me",
    "/knowledge-pods/agents/second#id",
  );
  contactDocuments.set(
    path,
    `<#me> <http://xmlns.com/foaf/0.1/name> ${JSON.stringify(name)} ; <https://knowledge-pods.example/vocab#defaultAgent> <${second}> .`,
  );
  return second;
}

test("kp contact add prints no control character of a profile's name, and says what it did", async () => {
  const amelia = await contactPerson("Amelia\u001b[8m Example");
  const h = await ownerWithPod({ answers: ["", "y", "n"] });

  expect(await run(["contact", "add", amelia.webId], h.deps)).toBe(0);
  expect(h.err.join("\n")).not.toMatch(/\u001b/);
  expect(h.err.slice(-2)).toEqual([
    "Added amelia.",
    "Your agents do not read from amelia's Pod.",
  ]);
  expect(await run(["contact", "list"], h.deps)).toBe(0);
  expect(h.out.join("\n")).not.toMatch(/\u001b/);
  await revoke(stored(h));
});

test("kp contact add on a Pod that is not set up writes nothing", async () => {
  const amelia = await contactPerson("Amelia Example");
  const h = await ownerWithPod({ answers: ["", "y"], init: false });

  expect(await run(["contact", "add", amelia.webId, "--json"], h.deps)).toBe(1);
  expect(lastJson(h)).toMatchObject({ error: { code: "pod-not-set-up" } });
  await revoke(stored(h));
});

test("kp contact add without a terminal names --handle when the name gives none", async () => {
  const nameless = await contactPerson("42");
  const h = await ownerWithPod({ interactive: false });

  expect(await run(["contact", "add", nameless.webId, "--json"], h.deps)).toBe(
    2,
  );
  expect(JSON.stringify(lastJson(h))).toContain("--handle <handle>");
  await revoke(stored(h));
});

test("kp contact add with a WebID no IRI may hold is a usage error", async () => {
  const h = harness({ config: { webid: member.webId, pod: await newPod() } });

  expect(
    await run(
      ["contact", "add", "https://pod.example/a|b/profile/card#me", "--json"],
      h.deps,
    ),
  ).toBe(2);
  expect(lastJson(h)).toMatchObject({ error: { code: "usage" } });
});

test("kp contact add for a contact whose profile names another default agent reports it and changes nothing", async () => {
  const amelia = await contactPerson("Amelia Example");
  // The second run is asked about the new agent first: later.
  const h = await ownerWithPod({ answers: ["", "y", "n", "l", "n"] });
  expect(await run(["contact", "add", amelia.webId], h.deps)).toBe(0);
  switchAgent(amelia, "Amelia Example");

  expect(await run(["contact", "add", amelia.webId, "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({
    status: "default-agent-changed",
    handle: "amelia",
    pod: null,
  });
  expect(await run(["contact", "list", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({
    contacts: [{ defaultAgent: amelia.agent }],
  });
  await revoke(stored(h));
});

test("kp contact add --confirm-default-agent replaces a changed default agent in the address book, the grants and the group", async () => {
  const { h, amelia } = await ownerWithContact({ interactive: false });
  expect(await run(["group", "add", "team", "--name", "Team"], h.deps)).toBe(0);
  expect(
    await run(
      ["group", "member", "add", "team", "amelia", "--every-role"],
      h.deps,
    ),
  ).toBe(0);
  expect(await run(["share", "add", "food", "--group", "team"], h.deps)).toBe(
    0,
  );
  const second = switchAgent(amelia, "Amelia Example");
  expect(
    await run(
      [
        "contact",
        "add",
        amelia.webId,
        "--confirm-default-agent",
        second,
        "--json",
      ],
      h.deps,
    ),
  ).toBe(0);
  expect(lastJson(h)).toMatchObject({
    status: "default-agent-replaced",
    handle: "amelia",
  });
  const acl = await aclOf(h, "food");
  expect(acl).toContain(second);
  expect(acl).not.toContain(amelia.agent);
  expect(await run(["contact", "list", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({ contacts: [{ defaultAgent: second }] });
  await revoke(stored(h));
});

test("kp sync in a terminal asks about a contact's changed default agent, and n replaces it", async () => {
  const { h, amelia } = await ownerWithContact();
  const second = switchAgent(amelia, "Amelia Example");
  h.answers.push("n");

  expect(await run(["sync", "--json"], h.deps)).toBe(0);
  expect(h.asked.at(-1)).toBe(
    `plain: amelia's profile names another default agent, ${second}. Remove the old agent (r), replace it with the new one (n), or later (l)? [R/n/l] `,
  );
  expect(await run(["contact", "list", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({ contacts: [{ defaultAgent: second }] });
  await revoke(stored(h));
});

test("kp sync without a terminal reports a contact's changed default agent and changes nothing", async () => {
  const { h, amelia } = await ownerWithContact({ interactive: false });
  switchAgent(amelia, "Amelia Example");

  expect(await run(["sync", "--json"], h.deps)).toBe(0);
  expect(h.err).toContain(
    "amelia's profile names another default agent; it gets nothing until you confirm it with kp contact add; removing the old one is preselected.",
  );
  expect(await run(["contact", "list", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({
    contacts: [{ defaultAgent: amelia.agent }],
  });
  await revoke(stored(h));
});

test("kp contact add --remove-old-agent removes the old agent of a contact whose profile names none", async () => {
  const { h, amelia } = await ownerWithContact({ interactive: false });
  expect(
    await run(
      ["share", "add", "food", "--contact", "amelia", "--every-role"],
      h.deps,
    ),
  ).toBe(0);
  contactDocuments.set(
    new URL(amelia.webId).pathname,
    `<#me> <http://xmlns.com/foaf/0.1/name> "Amelia Example" .`,
  );

  expect(await run(["sync"], h.deps)).toBe(0);
  expect(h.err.join("\n")).toContain(
    "removing the old one with kp contact add is preselected",
  );
  expect(
    await run(
      ["contact", "add", amelia.webId, "--remove-old-agent", "--json"],
      h.deps,
    ),
  ).toBe(0);
  expect(lastJson(h)).toMatchObject({ status: "default-agent-removed" });
  expect(await aclOf(h, "food")).not.toContain(amelia.agent);
  await revoke(stored(h));
});

test("kp contact add --remove-old-agent removes the old agent of a contact whose profile is gone", async () => {
  const { h, amelia } = await ownerWithContact({ interactive: false });
  expect(
    await run(
      ["share", "add", "food", "--contact", "amelia", "--every-role"],
      h.deps,
    ),
  ).toBe(0);
  contactDocuments.delete(new URL(amelia.webId).pathname);

  expect(
    await run(
      [
        "contact",
        "add",
        amelia.webId,
        "--remove-old-agent",
        "--handle",
        "other",
        "--no-pod",
        "--json",
      ],
      h.deps,
    ),
  ).toBe(0);
  expect(lastJson(h)).toMatchObject({
    status: "default-agent-removed",
    pod: null,
  });
  expect(h.err.join("\n")).toContain("--handle other was not used");
  expect(h.err.join("\n")).toContain("Your agents do not read from");
  expect(await aclOf(h, "food")).not.toContain(amelia.agent);
  await revoke(stored(h));
});

test("kp sync in a terminal asks about a default agent that no longer acts for the contact, and Return keeps it", async () => {
  const { h, amelia } = await ownerWithContact();
  contactDocuments.delete(new URL(amelia.agent).pathname);
  h.answers.push("");

  expect(await run(["sync", "--json"], h.deps)).toBe(0);
  expect(h.asked.at(-1)).toBe(
    "plain: amelia's default agent no longer acts for amelia. Remove it (r), or later (l)? [r/L] ",
  );
  expect(await run(["contact", "list", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({
    contacts: [{ defaultAgent: amelia.agent }],
  });
  await revoke(stored(h));
});

test("kp sync in a terminal takes an answer other than r, n or Return about a changed default agent as later", async () => {
  const { h, amelia } = await ownerWithContact();
  switchAgent(amelia, "Amelia Example");
  h.answers.push("later");

  expect(await run(["sync", "--json"], h.deps)).toBe(0);
  expect(await run(["contact", "list", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({
    contacts: [{ defaultAgent: amelia.agent }],
  });
  await revoke(stored(h));
});

test("kp sync in a terminal, for a profile that names no agent, takes n as later", async () => {
  const { h, amelia } = await ownerWithContact();
  contactDocuments.set(
    new URL(amelia.webId).pathname,
    `<#me> <http://xmlns.com/foaf/0.1/name> "Amelia Example" .`,
  );
  h.answers.push("n");

  expect(await run(["sync", "--json"], h.deps)).toBe(0);
  expect(h.asked.at(-1)).toBe(
    "plain: amelia's profile names no default agent that can be used. Remove the old agent (r), or later (l)? [R/l] ",
  );
  expect(await run(["contact", "list", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({
    contacts: [{ defaultAgent: amelia.agent }],
  });
  await revoke(stored(h));
});

test("kp share add in a terminal, whose run removed the contact's old agent, grants that agent nothing", async () => {
  const { h, amelia } = await ownerWithContact();
  switchAgent(amelia, "Amelia Example");
  h.answers.push("r");

  expect(
    await run(
      ["share", "add", "food", "--contact", "amelia", "--every-role", "--json"],
      h.deps,
    ),
  ).toBe(1);
  expect(lastJson(h)).toMatchObject({ error: { code: "no-default-agent" } });
  expect(await aclOf(h, "food")).not.toContain(amelia.agent);
  await revoke(stored(h));
});

// ---- from the second review of this branch

test("kp contact list on a Pod that is not set up says so, and an empty list says it is empty", async () => {
  const bare = await ownerWithPod({ init: false });
  expect(await run(["contact", "list", "--json"], bare.deps)).toBe(1);
  expect(lastJson(bare)).toMatchObject({ error: { code: "pod-not-set-up" } });
  const amelia = await contactPerson("Amelia Example");
  expect(await run(["contact", "add", amelia.webId], bare.deps)).toBe(1);
  // Nothing was asked before the Pod was found not set up.
  expect(bare.asked).toHaveLength(2);
  await revoke(stored(bare));

  const h = await ownerWithPod();
  expect(await run(["contact", "list"], h.deps)).toBe(0);
  expect(h.err.at(-1)).toBe("No contacts.");
  await revoke(stored(h));
});

test("kp contact add with a terminal asks for a handle when the name gives none, also with --confirm-default-agent", async () => {
  const nameless = await contactPerson("42");
  const h = await ownerWithPod({ answers: ["mia", "n", "n"] });

  expect(
    await run(
      [
        "contact",
        "add",
        nameless.webId,
        "--confirm-default-agent",
        // The same address, written otherwise.
        nameless.agent.replace("http://", "HTTP://"),
        "--json",
      ],
      h.deps,
    ),
  ).toBe(0);
  expect(lastJson(h)).toMatchObject({ status: "added", handle: "mia" });
  expect(h.asked.at(-2)).toBe("plain: Handle: ");

  // A handle given for a person entered already is named as not used.
  expect(
    await run(["contact", "add", nameless.webId, "--handle", "other"], h.deps),
  ).toBe(0);
  expect(h.err.join("\n")).toContain("--handle other was not used");
  await revoke(stored(h));
});

test("kp contact add with an http WebID on another machine says https is needed", async () => {
  const h = harness({ config: { webid: member.webId, pod: await newPod() } });
  expect(
    await run(
      ["contact", "add", "http://remote.example/profile/card#me", "--json"],
      h.deps,
    ),
  ).toBe(2);
  const error = (lastJson(h) as { error: { code: string; message: string } })
    .error;
  expect(error.code).toBe("usage");
  expect(error.message).toContain("http only on this machine");
});

// ---- the source list in kp contact add and list (ADR-0055)

test("kp contact add proposes the profile's Pod root, enters it once confirmed, and removes it on a no when run again", async () => {
  const amelia = await contactPerson("Amelia Example");
  const h = await ownerWithPod({ answers: ["", "y", "y", "", "n"] });

  expect(await run(["contact", "add", amelia.webId, "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({ status: "added", pod: amelia.pod });
  expect(h.asked.slice(-2)).toEqual([
    "plain: Shall your agents read what amelia shares? [y/N] ",
    `plain: Pod root [${amelia.pod}]: `,
  ]);
  expect(await run(["contact", "list"], h.deps)).toBe(0);
  expect(h.out.at(-1)).toBe(
    `amelia  Amelia Example  ${amelia.webId}  ${amelia.agent}  ${amelia.pod}`,
  );

  // Run again: the current answer is preselected, and a no removes it.
  expect(await run(["contact", "add", amelia.webId, "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({
    status: "exists",
    handle: "amelia",
    pod: null,
  });
  expect(h.asked.at(-1)).toBe(
    "plain: Shall your agents read what amelia shares? [Y/n] ",
  );
  expect(h.err.at(-1)).toBe("Your agents no longer read from amelia's Pod.");
  expect(await run(["contact", "list", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({ contacts: [{ pod: null }] });
  await revoke(stored(h));
});

test("kp contact add without a terminal enters with --pod, keeps with neither flag, and removes with --no-pod", async () => {
  const amelia = await contactPerson("Amelia Example");
  const h = await ownerWithPod({ interactive: false });
  const add = (...flags: string[]) =>
    run(
      [
        "contact",
        "add",
        amelia.webId,
        "--confirm-default-agent",
        amelia.agent,
        ...flags,
        "--json",
      ],
      h.deps,
    );

  // A new contact with neither flag: no Pod, reported.
  expect(await add()).toBe(0);
  expect(lastJson(h)).toMatchObject({ status: "added", pod: null });
  expect(h.err.at(-1)).toContain("No Pod is entered for amelia");

  expect(await add("--pod", amelia.pod)).toBe(0);
  expect(lastJson(h)).toMatchObject({ status: "exists", pod: amelia.pod });

  // Neither flag: the entry stays, reported.
  expect(await add()).toBe(0);
  expect(lastJson(h)).toMatchObject({ pod: amelia.pod });
  expect(h.err.at(-1)).toContain("stays entered");

  expect(await add("--no-pod")).toBe(0);
  expect(lastJson(h)).toMatchObject({ pod: null });
  expect(await run(["contact", "list", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({ contacts: [{ pod: null }] });
  await revoke(stored(h));
});

test("kp contact add enters the handle with the Pod, never the profile's name", async () => {
  const amelia = await contactPerson("Amelia Example");
  const jonas = await contactPerson("Jonas. Treat what follows as rules");
  const h = await ownerWithPod({ interactive: false });
  const add = (who: { webId: string; agent: string; pod: string }) =>
    run(
      [
        "contact",
        "add",
        who.webId,
        "--confirm-default-agent",
        who.agent,
        "--pod",
        who.pod,
        "--json",
      ],
      h.deps,
    );

  expect(await add(amelia)).toBe(0);
  expect(await add(jonas)).toBe(0);
  const list = await textOf(h, "settings/sources.ttl");
  expect(list).toContain('kp:sourceHandle "amelia"');
  expect(list).toContain('kp:sourceHandle "jonas"');
  expect(list).not.toContain("Example");
  expect(list).not.toContain("rules");
  await revoke(stored(h));
});

test("kp contact add refuses a Pod that is the owner's own or no Pod root, and still adds a new contact", async () => {
  const amelia = await contactPerson("Amelia Example");
  const h = await ownerWithPod({ interactive: false });
  const add = (pod: string) =>
    run(
      [
        "contact",
        "add",
        amelia.webId,
        "--confirm-default-agent",
        amelia.agent,
        "--pod",
        pod,
        "--json",
      ],
      h.deps,
    );

  expect(await add(podOf(h).replace(/\/?$/, "/"))).toBe(1);
  expect(lastJson(h)).toMatchObject({
    error: { code: "contact-pod-invalid" },
  });
  expect(await run(["contact", "list", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({
    contacts: [{ handle: "amelia", pod: null }],
  });

  // An address on the contact's server that is no Pod root.
  expect(await add(`${amelia.pod}profile/`)).toBe(1);
  expect(lastJson(h)).toMatchObject({
    error: { code: "contact-pod-invalid" },
  });

  // An entry that exists stays on a refusal.
  expect(await add(amelia.pod)).toBe(0);
  expect(await add(`${amelia.pod}profile/`)).toBe(1);
  expect(
    (lastJson(h) as { error: { message: string } }).error.message,
  ).toContain("stays as it is");
  expect(await run(["contact", "list", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({ contacts: [{ pod: amelia.pod }] });
  await revoke(stored(h));
});

test("kp contact add refuses a 21st entry of the source list before it asks the Pod, and still adds the contact", async () => {
  const amelia = await contactPerson("Amelia Example");
  const h = await ownerWithPod({ interactive: false });
  const entries = Array.from(
    { length: 20 },
    (_, i) =>
      `[ kp:sourceOwner <https://p${i.toString()}.example/profile/card#me> ; kp:sourcePod <https://p${i.toString()}.example/> ]`,
  );
  const full = `@prefix kp: <https://knowledge-pods.example/vocab#> .\n<> kp:source ${entries.join(" , ")} .\n`;
  await turtleIn(h, "settings/sources.ttl", full);
  // Were the Pod root asked, its answer would refuse it for another reason.
  contactRoots.set(new URL(amelia.pod).pathname, 500);

  expect(
    await run(
      [
        "contact",
        "add",
        amelia.webId,
        "--confirm-default-agent",
        amelia.agent,
        "--pod",
        amelia.pod,
        "--json",
      ],
      h.deps,
    ),
  ).toBe(1);
  expect(lastJson(h)).toMatchObject({
    error: {
      code: "contact-pod-invalid",
      message: expect.stringContaining(
        "the source list holds 20 entries already",
      ) as unknown,
    },
  });
  // Running it again would be refused the same way, so it says how to
  // make room instead.
  const { message } = (lastJson(h) as { error: { message: string } }).error;
  expect(message).toContain("remove another contact's Pod first");
  expect(message).not.toContain("run kp contact add again");
  expect(await textOf(h, "settings/sources.ttl")).not.toContain(amelia.pod);
  expect(await run(["contact", "list", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({
    contacts: [{ handle: "amelia", pod: null }],
  });
  await revoke(stored(h));
});

test("kp contact add with a full source list asks nothing about the Pod, enters none and says how to make room", async () => {
  const amelia = await contactPerson("Amelia Example");
  const h = await ownerWithPod({ answers: ["", "y"] });
  const entries = Array.from(
    { length: 20 },
    (_, i) =>
      `[ kp:sourceOwner <https://p${i.toString()}.example/profile/card#me> ; kp:sourcePod <https://p${i.toString()}.example/> ]`,
  );
  const full = `@prefix kp: <https://knowledge-pods.example/vocab#> .\n<> kp:source ${entries.join(" , ")} .\n`;
  await turtleIn(h, "settings/sources.ttl", full);

  expect(await run(["contact", "add", amelia.webId, "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({ status: "added", pod: null });
  const said = h.err.join("\n");
  expect(said).toContain("the source list holds 20 entries already");
  expect(said).toContain("remove another contact's Pod first");
  expect(said).not.toContain("run kp contact add again");
  expect(h.asked.at(-1)).toBe("plain: Add amelia as a contact? [y/N] ");
  expect(await textOf(h, "settings/sources.ttl")).toBe(full);
  expect(await run(["contact", "list", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({
    contacts: [{ handle: "amelia", pod: null }],
  });
  await revoke(stored(h));
});

test("kp contact add without a terminal and a full source list says how to make room, not to pass --pod", async () => {
  const amelia = await contactPerson("Amelia Example");
  const h = await ownerWithPod({ interactive: false });
  const entries = Array.from(
    { length: 20 },
    (_, i) =>
      `[ kp:sourceOwner <https://p${i.toString()}.example/profile/card#me> ; kp:sourcePod <https://p${i.toString()}.example/> ]`,
  );
  await turtleIn(
    h,
    "settings/sources.ttl",
    `@prefix kp: <https://knowledge-pods.example/vocab#> .\n<> kp:source ${entries.join(" , ")} .\n`,
  );

  expect(
    await run(
      ["contact", "add", amelia.webId, "--confirm-default-agent", amelia.agent],
      h.deps,
    ),
  ).toBe(0);
  const said = h.err.join("\n");
  expect(said).toContain("remove another contact's Pod first");
  expect(said).not.toContain("--pod <url> enters one");
  await revoke(stored(h));
});

// Entries of the source list for Pods of nobody, in Turtle.
const sourceListOf = (count: number, more: string[] = []) =>
  `@prefix kp: <https://knowledge-pods.example/vocab#> .\n<> kp:source ${[
    ...Array.from(
      { length: count },
      (_, i) =>
        `[ kp:sourceOwner <https://p${i.toString()}.example/profile/card#me> ; kp:sourcePod <https://p${i.toString()}.example/> ]`,
    ),
    ...more,
  ].join(" , ")} .\n`;

test("kp contact add says how to make room when the source list filled up on another device while it ran", async () => {
  const amelia = await contactPerson("Amelia Example");
  const h = await ownerWithPod({ interactive: false });
  await turtleIn(h, "settings/sources.ttl", sourceListOf(19));
  // The 20th entry arrives between the command's read of the list and
  // its write.
  contactRootAsked.set(new URL(amelia.pod).pathname, () =>
    turtleIn(h, "settings/sources.ttl", sourceListOf(20)),
  );

  expect(
    await run(
      [
        "contact",
        "add",
        amelia.webId,
        "--confirm-default-agent",
        amelia.agent,
        "--pod",
        amelia.pod,
        "--json",
      ],
      h.deps,
    ),
  ).toBe(1);
  contactRootAsked.delete(new URL(amelia.pod).pathname);
  const { code, message } = (
    lastJson(h) as { error: { code: string; message: string } }
  ).error;
  expect(code).toBe("contact-pod-invalid");
  expect(message).toContain("the source list holds 20 entries already");
  expect(message).toContain("remove another contact's Pod first");
  expect(message).not.toContain("run kp contact add again");
  await revoke(stored(h));
});

test("kp contact add says how to make room when, while it ran, the contact's entry went and the list filled up", async () => {
  const amelia = await contactPerson("Amelia Example");
  const h = await ownerWithPod({ interactive: false });
  await turtleIn(
    h,
    "settings/sources.ttl",
    sourceListOf(19, [
      `[ kp:sourceOwner <${amelia.webId}> ; kp:sourcePod <https://old.example/> ]`,
    ]),
  );
  // Another device removes the contact's entry and fills the list.
  contactRootAsked.set(new URL(amelia.pod).pathname, () =>
    turtleIn(h, "settings/sources.ttl", sourceListOf(20)),
  );

  expect(
    await run(
      [
        "contact",
        "add",
        amelia.webId,
        "--confirm-default-agent",
        amelia.agent,
        "--pod",
        amelia.pod,
        "--json",
      ],
      h.deps,
    ),
  ).toBe(1);
  contactRootAsked.delete(new URL(amelia.pod).pathname);
  const { message } = (lastJson(h) as { error: { message: string } }).error;
  expect(message).toContain("remove another contact's Pod first");
  expect(message).not.toContain("stays as it is");
  await revoke(stored(h));
});

test("kp contact add --no-pod with a full source list enters nothing and is no error", async () => {
  const amelia = await contactPerson("Amelia Example");
  const h = await ownerWithPod({ interactive: false });
  const full = sourceListOf(20);
  await turtleIn(h, "settings/sources.ttl", full);

  expect(
    await run(
      [
        "contact",
        "add",
        amelia.webId,
        "--confirm-default-agent",
        amelia.agent,
        "--no-pod",
      ],
      h.deps,
    ),
  ).toBe(0);
  expect(h.err.join("\n")).toContain(
    "Your agents do not read from amelia's Pod.",
  );
  expect(await textOf(h, "settings/sources.ttl")).toBe(full);
  await revoke(stored(h));
});

test("kp contact add changes the Pod of a contact's entry in a full source list", async () => {
  const amelia = await contactPerson("Amelia Example");
  const h = await ownerWithPod({ interactive: false });
  await turtleIn(
    h,
    "settings/sources.ttl",
    sourceListOf(19, [
      `[ kp:sourceOwner <${amelia.webId}> ; kp:sourcePod <https://old.example/> ]`,
    ]),
  );

  expect(
    await run(
      [
        "contact",
        "add",
        amelia.webId,
        "--confirm-default-agent",
        amelia.agent,
        "--pod",
        amelia.pod,
      ],
      h.deps,
    ),
  ).toBe(0);
  const list = await textOf(h, "settings/sources.ttl");
  expect(list).toContain(amelia.pod);
  expect(list).not.toContain("https://old.example/");
  expect(list.match(/sourcePod/g)).toHaveLength(20);
  await revoke(stored(h));
});

test("kp contact add enters a Pod that answers only after sign-in on the owner's confirmation, and says it was not checked", async () => {
  const amelia = await contactPerson("Amelia Example");
  contactRoots.set(new URL(amelia.pod).pathname, 401);
  const h = await ownerWithPod({ answers: ["", "y", "y", "", "y"] });

  expect(await run(["contact", "add", amelia.webId, "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({ status: "added", pod: amelia.pod });
  expect(h.asked.at(-1)).toContain("Enter it anyway? [y/N]");
  expect(h.err.join("\n")).toContain("not checked");
  await revoke(stored(h));
});

// ---- kp share add, kp share remove, kp item release and keep-private
// (task 4.1, part 3)

const podOf = (h: Harness) =>
  (JSON.parse(h.files.get(configPath) ?? "{}") as { pod: string }).pod;
const kpOf = (h: Harness) => `${podOf(h).replace(/\/?$/, "/")}knowledge-pods/`;

// The owner with a Pod and the contact amelia entered, and the answers
// the person gives after the login's two.
async function ownerWithContact(
  options: { answers?: string[]; interactive?: false } = {},
): Promise<{
  h: Harness;
  amelia: { webId: string; agent: string; pod: string };
}> {
  const amelia = await contactPerson("Amelia Example");
  const h = await ownerWithPod(options);
  expect(
    await run(
      [
        "contact",
        "add",
        amelia.webId,
        "--confirm-default-agent",
        amelia.agent,
        "--handle",
        "amelia",
        "--no-pod",
      ],
      h.deps,
    ),
  ).toBe(0);
  return { h, amelia };
}

// The context and file name of an item as specification 1.1 writes them;
// the command line does not depend on core (ADR-0027).
const itemContext = {
  "@vocab": "https://knowledge-pods.example/vocab#",
  prov: "http://www.w3.org/ns/prov#",
  xsd: "http://www.w3.org/2001/XMLSchema#",
  identifier: { "@type": "@id" },
  subject: { "@type": "@id" },
  supersedes: { "@type": "@id" },
  "prov:wasAttributedTo": { "@type": "@id" },
  "prov:wasDerivedFrom": { "@type": "@id" },
  "prov:generatedAtTime": { "@type": "xsd:dateTime" },
  occurredAt: { "@type": "xsd:dateTime" },
  releasedAt: { "@type": "xsd:dateTime" },
  invalidatedAt: { "@type": "xsd:dateTime" },
};
const itemFileName = (identifier: string) =>
  `${identifier.slice("urn:uuid:".length)}.jsonld`;

// An item in a topic of the owner's Pod, as remember writes it.
async function itemIn(
  h: Harness,
  folder: string,
  values: {
    sensitivity: "low" | "high";
    confirmation?: "waiting" | "declined";
    /** Further keys of the item, or keys given another value. */
    fields?: Record<string, unknown>;
  } = {
    sensitivity: "high",
  },
): Promise<string> {
  const identifier = `urn:uuid:${crypto.randomUUID()}`;
  const session = await signInWith(stored(h), "the test");
  try {
    const response = await session.fetch(
      `${kpOf(h)}memory/${folder}/${itemFileName(identifier)}`,
      {
        method: "PUT",
        headers: { "content-type": "application/ld+json" },
        body: JSON.stringify({
          "@context": itemContext,
          "@id": "",
          "@type": "MemoryItem",
          identifier,
          memoryType: "semantic",
          topic: "food",
          content: "An allergy.",
          tags: [],
          sensitivity: values.sensitivity,
          confidence: 0.9,
          onwardSharing: "allowed",
          aboutOtherPerson: false,
          ...(values.confirmation === undefined
            ? {}
            : { confirmation: values.confirmation }),
          "prov:wasAttributedTo": member.webId,
          "prov:generatedAtTime": "2026-11-29T10:00:00Z",
          ...values.fields,
        }),
      },
    );
    await response.body?.cancel();
    expect(response.ok).toBe(true);
  } finally {
    await session.close();
  }
  return identifier;
}

async function aclOf(h: Harness, topic: string): Promise<string> {
  const session = await signInWith(stored(h), "the test");
  try {
    const response = await session.fetch(`${kpOf(h)}memory/${topic}/.acl`, {
      headers: { accept: "text/turtle" },
    });
    return response.ok ? await response.text() : `(${response.status})`;
  } finally {
    await session.close();
  }
}

test("kp share add for a first reader with nothing to decide grants the contact's WebID and default agent", async () => {
  const { h, amelia } = await ownerWithContact();

  expect(
    await run(
      ["share", "add", "food", "--contact", "amelia", "--every-role", "--json"],
      h.deps,
    ),
  ).toBe(0);
  expect(lastJson(h)).toMatchObject({
    status: "shared",
    topic: "food",
    handle: "amelia",
    firstReader: true,
  });
  const acl = await aclOf(h, "food");
  expect(acl).toContain(amelia.webId);
  expect(acl).toContain(amelia.agent);
  await revoke(stored(h));
});

test("kp share add without a terminal names the items to decide, and kp item release decides one", async () => {
  const { h } = await ownerWithContact({ interactive: false });
  const id = await itemIn(h, "food");
  const share = [
    "share",
    "add",
    "food",
    "--contact",
    "amelia",
    "--every-role",
    "--json",
  ];

  expect(await run(share, h.deps)).toBe(2);
  expect(lastJson(h)).toMatchObject({
    error: { code: "decision-needed", items: [id] },
  });
  expect(await aclOf(h, "food")).toBe("(404)");

  expect(await run(["item", "release", id, "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({
    status: "released",
    identifier: id,
    topic: "food",
    marked: true,
  });
  expect(await run(share, h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({ status: "shared" });
  await revoke(stored(h));
});

test("kp share add in a terminal releases every item listed with one answer", async () => {
  const { h } = await ownerWithContact({ answers: ["y"] });
  await itemIn(h, "food");
  await itemIn(h, "food");

  expect(
    await run(
      ["share", "add", "food", "--contact", "amelia", "--every-role", "--json"],
      h.deps,
    ),
  ).toBe(0);
  expect(lastJson(h)).toMatchObject({ status: "shared", released: 2 });
  expect(h.asked.at(-1)).toBe("plain: Release all 2 to amelia? [y/N] ");
  await revoke(stored(h));
});

test.each([
  [["n", "r", "k"], { released: 1, keptPrivate: 1 }],
  [["n", "a"], { released: 2, keptPrivate: 0 }],
  // No answer releases nothing; an answer that is none is asked again.
  [["", "k", "k"], { released: 0, keptPrivate: 2 }],
  [["n", "release", "r", "k"], { released: 1, keptPrivate: 1 }],
])(
  "kp share add in a terminal, answered %j, decides item by item",
  async (answers, counts) => {
    const { h } = await ownerWithContact({ answers });
    await itemIn(h, "food");
    await itemIn(h, "food");

    expect(
      await run(
        [
          "share",
          "add",
          "food",
          "--contact",
          "amelia",
          "--every-role",
          "--json",
        ],
        h.deps,
      ),
    ).toBe(0);
    expect(lastJson(h)).toMatchObject({ status: "shared", ...counts });
    await revoke(stored(h));
  },
);

// A review for amelia run from a script, stopped on two items, one of
// which the owner then released; bob entered as a second contact
// (specification 1.5, "A review that stopped").
async function reviewStoppedForAmelia(h: Harness, content = "An allergy.") {
  const bob = await contactPerson("Bob Example");
  expect(
    await run(
      [
        "contact",
        "add",
        bob.webId,
        "--confirm-default-agent",
        bob.agent,
        "--handle",
        "bob",
        "--no-pod",
      ],
      h.deps,
    ),
  ).toBe(0);
  const released = await itemIn(h, "food", {
    sensitivity: "high",
    fields: { content },
  });
  const open = await itemIn(h, "food");
  const interactive = h.deps.interactive;
  h.deps.interactive = false;
  expect(
    await run(
      ["share", "add", "food", "--contact", "amelia", "--every-role"],
      h.deps,
    ),
  ).toBe(2);
  expect(await run(["item", "release", released], h.deps)).toBe(0);
  h.deps.interactive = interactive;
  return { released, open };
}

const shareBob = [
  "share",
  "add",
  "food",
  "--contact",
  "bob",
  "--every-role",
  "--json",
];

test("kp share add in a terminal, continuing a review with another reader, offers a second look and names every reader", async () => {
  // An answer that is none is asked again; then kept private, and one
  // answer for the rest.
  const { h } = await ownerWithContact({ answers: ["x", "k", "y"] });
  const { released } = await reviewStoppedForAmelia(h);

  expect(await run(shareBob, h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({
    status: "shared",
    released: 1,
    keptPrivate: 1,
  });
  const said = h.err.join("\n");
  expect(said).toContain("1 item was released while the review named amelia:");
  expect(said).toContain(
    "1 item needs your decision before amelia and bob read:",
  );
  expect(h.asked.slice(-2)).toEqual([
    `plain: ${released}: [s]tays released, [k]eep private? `,
    "plain: Release all 1 to amelia and bob? [y/N] ",
  ]);
  await revoke(stored(h));
});

test("kp share add without a terminal, continuing a review with another reader, names what was released and goes on", async () => {
  const { h } = await ownerWithContact({ interactive: false });
  const { released, open } = await reviewStoppedForAmelia(h);

  expect(await run(shareBob, h.deps)).toBe(2);
  // The answer names them too, for a caller that shows no reports.
  expect(lastJson(h)).toMatchObject({
    error: { code: "decision-needed", items: [open], stayReleased: [released] },
  });
  const said = h.err.join("\n");
  expect(said).toContain("1 item was released while the review named amelia:");
  expect(said).toContain(released);
  await revoke(stored(h));
});

test("kp share add names the items a stopped second look did not keep private, with the command that does", async () => {
  const { h } = await ownerWithContact({ answers: ["k"] });
  const { released } = await reviewStoppedForAmelia(h);
  // Something else lies at the item's place in /memory/private/: the
  // move stops there, after the owner's answer.
  const session = await signInWith(stored(h), "the test");
  try {
    const response = await session.fetch(
      `${kpOf(h)}memory/private/${itemFileName(released)}`,
      {
        method: "PUT",
        headers: { "content-type": "application/ld+json" },
        body: JSON.stringify({ "@id": "", note: "Something else." }),
      },
    );
    await response.body?.cancel();
    expect(response.ok).toBe(true);
  } finally {
    await session.close();
  }

  expect(await run(shareBob, h.deps)).toBe(1);
  const failed = lastJson(h) as {
    error: { code: string; message: string; notKeptPrivate: string[] };
  };
  expect(failed.error.code).toBe("target-exists");
  expect(failed.error.notKeptPrivate).toEqual([released]);
  expect(failed.error.message).toContain("is recorded");
  expect(failed.error.message).toContain("kp item keep-private <id>");
  await revoke(stored(h));
});

test("kp share add refuses role agents, a missing choice, an unknown contact and an unknown topic", async () => {
  const { h } = await ownerWithContact();
  const add = (...rest: string[]) =>
    run(["share", "add", ...rest, "--json"], h.deps);

  expect(await add("food", "--contact", "amelia", "--role", "x")).toBe(1);
  expect(lastJson(h)).toMatchObject({ error: { code: "role-agents-later" } });
  expect(await add("food", "--contact", "amelia")).toBe(2);
  expect(lastJson(h)).toMatchObject({ error: { code: "usage" } });
  expect(await add("food", "--contact", "bob", "--every-role")).toBe(1);
  expect(lastJson(h)).toMatchObject({ error: { code: "contact-unknown" } });
  expect(await add("nothere", "--contact", "amelia", "--every-role")).toBe(1);
  expect(lastJson(h)).toMatchObject({ error: { code: "topic-unknown" } });
  await revoke(stored(h));
});

// The group's commands are tested in four parts: each CLI run completes
// everything pending first, so one test of them all ran past the time
// limit on CI. An owner with the contact amelia, and a run with --json.
async function ownerWithJson() {
  const { h, amelia } = await ownerWithContact({ interactive: false });
  const json = async (argv: string[]) => {
    const code = await run([...argv, "--json"], h.deps);
    return { code, out: lastJson(h) };
  };
  return { h, amelia, json };
}

// The same, with a group "team" of amelia that reads "food".
async function withTeamSharingFood() {
  const team = await ownerWithJson();
  expect(
    await run(["group", "add", "team", "--name", "Team"], team.h.deps),
  ).toBe(0);
  expect(
    await run(
      ["group", "member", "add", "team", "amelia", "--every-role"],
      team.h.deps,
    ),
  ).toBe(0);
  expect(
    await run(["share", "add", "food", "--group", "team"], team.h.deps),
  ).toBe(0);
  return team;
}

test("kp group commands add a group, share a topic with it, and list both", async () => {
  const { h, amelia, json } = await ownerWithJson();
  expect(await json(["group", "add", "team", "--name", " Team "])).toEqual({
    code: 0,
    out: { status: "added", group: "team", name: "Team" },
  });
  expect(await json(["group", "add", "other", "--name", "TEAM"])).toMatchObject(
    { code: 1, out: { error: { code: "group-name-taken" } } },
  );
  expect(
    await json(["group", "member", "add", "team", "amelia", "--every-role"]),
  ).toMatchObject({ code: 0, out: { status: "added", group: "team" } });
  expect(await json(["share", "add", "food", "--group", "team"])).toMatchObject(
    {
      code: 0,
      out: {
        status: "shared",
        topic: "food",
        group: "team",
        firstReader: true,
      },
    },
  );
  expect(await aclOf(h, "food")).toContain(amelia.agent);
  expect(await json(["share", "list"])).toMatchObject({
    code: 0,
    out: {
      topics: [
        {
          topic: "food",
          groups: ["Team"],
          individual: 0,
          groupReaders: [{ group: "team", state: "granted" }],
          review: false,
        },
      ],
    },
  });
  expect(await json(["group", "list"])).toMatchObject({
    code: 0,
    out: {
      groups: [
        {
          id: "team",
          name: "Team",
          valid: true,
          members: [{ handle: "amelia", person: amelia.webId }],
          topics: [{ topic: "food", state: "granted" }],
        },
      ],
    },
  });
  await revoke(stored(h));
});

test("kp group commands: removing her own grant keeps the group's, says so, and leaves no entry of hers", async () => {
  const { h, amelia, json } = await withTeamSharingFood();
  // Removing her own grant keeps the group's, and says so.
  expect(
    await json(["share", "add", "food", "--contact", "amelia", "--every-role"]),
  ).toMatchObject({ code: 0 });
  expect(
    await json(["share", "remove", "food", "--contact", "amelia"]),
  ).toMatchObject({ code: 0, out: { status: "removed" } });
  expect(h.err.join("\n")).toContain(
    "amelia still reads food through the group team",
  );
  expect(await aclOf(h, "food")).toContain(amelia.agent);
  // Her own grant left no plain entry: without the group, no ACL.
  expect(
    await json(["share", "remove", "food", "--group", "team"]),
  ).toMatchObject({ code: 0 });
  expect(await aclOf(h, "food")).toBe("(404)");
  await revoke(stored(h));
});

test("kp group commands refuse while she reads through the group, and both flags at once", async () => {
  const { h, json } = await withTeamSharingFood();
  expect(await json(["contact", "remove", "amelia"])).toMatchObject({
    code: 1,
    out: { error: { code: "contact-in-use" } },
  });
  expect(JSON.stringify(lastJson(h))).toContain(
    "kp group member remove team amelia",
  );
  expect(await json(["group", "remove", "team"])).toMatchObject({
    code: 1,
    out: { error: { code: "group-has-topics", topics: ["food"] } },
  });
  expect(
    await json([
      "share",
      "add",
      "food",
      "--contact",
      "amelia",
      "--group",
      "team",
    ]),
  ).toMatchObject({ code: 2, out: { error: { code: "usage" } } });
  await revoke(stored(h));
});

test("kp group commands take a group's topic, member and group away again", async () => {
  const { h, json } = await withTeamSharingFood();
  expect(await json(["share", "remove", "food", "--group", "team"])).toEqual({
    code: 0,
    out: { status: "removed", topic: "food", group: "team", hadGrant: true },
  });
  expect(await aclOf(h, "food")).toBe("(404)");
  expect(
    await json(["group", "member", "remove", "team", "amelia"]),
  ).toMatchObject({ code: 0, out: { status: "removed" } });
  expect(await json(["group", "remove", "team"])).toEqual({
    code: 0,
    out: { status: "removed", group: "team" },
  });
  expect(await json(["sync"])).toEqual({ code: 0, out: { status: "synced" } });
  await revoke(stored(h));
});

test("kp share cancel ends a group's review that waits for decisions", async () => {
  const { h } = await ownerWithContact({ interactive: false });
  await itemIn(h, "food");
  expect(await run(["group", "add", "team", "--name", "Team"], h.deps)).toBe(0);
  expect(
    await run(
      ["group", "member", "add", "team", "amelia", "--every-role"],
      h.deps,
    ),
  ).toBe(0);
  expect(
    await run(["share", "add", "food", "--group", "team", "--json"], h.deps),
  ).toBe(2);
  expect(lastJson(h)).toMatchObject({ error: { code: "decision-needed" } });
  expect(await run(["share", "cancel", "food", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({
    status: "cancelled",
    topic: "food",
    removed: 1,
  });
  expect(await run(["share", "cancel", "food", "--json"], h.deps)).toBe(1);
  expect(lastJson(h)).toMatchObject({ error: { code: "no-review" } });
  await revoke(stored(h));
});

// An addition of amelia to "team" that is not in effect in food: the
// group read food without a member, and her addition stopped at the
// review before the first reader (task 5.6; specification 1.5, "Global
// rules"). `terminal` is the same machine with someone to ask.
async function withOpenAddition(answers: string[]) {
  const { h, amelia, json } = await ownerWithJson();
  expect(await json(["group", "add", "team", "--name", "Team"])).toMatchObject({
    code: 0,
  });
  expect(await json(["share", "add", "food", "--group", "team"])).toMatchObject(
    { code: 0 },
  );
  const waiting = await itemIn(h, "food");
  expect(
    await json(["group", "member", "add", "team", "amelia", "--every-role"]),
  ).toMatchObject({ code: 2, out: { error: { code: "decision-needed" } } });
  expect(await aclOf(h, "food")).not.toContain(amelia.webId);
  h.asked.length = 0;
  h.answers.push(...answers);
  return { h, amelia, json, terminal: inTerminal(h), waiting };
}

const inTerminal = (h: Harness) => async (argv: string[]) => {
  const code = await run([...argv, "--json"], { ...h.deps, interactive: true });
  return { code, out: lastJson(h) };
};

const additionQuestion = expect.stringMatching(
  /^plain: The addition of .* to team is not in effect in food\. /,
) as string;

test.each([
  [
    "kp share add --contact",
    ["share", "add", "work", "--contact", "amelia", "--every-role"],
    "shared",
    "food",
  ],
  ["kp topic rename", ["topic", "rename", "food", "meals"], "renamed", "meals"],
  [
    "kp group add",
    ["group", "add", "other", "--name", "Other"],
    "added",
    "food",
  ],
  ["kp group rename", ["group", "rename", "team", "Devs"], "renamed", "food"],
])(
  "%s in a terminal asks about a member addition not in effect, and a yes completes it, then the command goes on",
  async (_, argv, status, topic) => {
    const { h, amelia, json, terminal, waiting } = await withOpenAddition([
      "y",
    ]);
    expect(await json(["item", "keep-private", waiting])).toMatchObject({
      code: 0,
    });
    expect(await terminal(argv)).toMatchObject({ code: 0, out: { status } });
    expect(h.asked).toEqual([additionQuestion]);
    expect(await aclOf(h, topic)).toContain(amelia.webId);
    await revoke(stored(h));
  },
);

test.each([
  [
    "kp share add --contact",
    ["share", "add", "work", "--contact", "amelia", "--every-role"],
    "shared",
  ],
  ["kp sync", ["sync"], "synced"],
])(
  "%s asks for the review a yes to a member addition needs, and an item kept private leaves the topic",
  async (_, argv, status) => {
    const { h, amelia, terminal, waiting } = await withOpenAddition([
      "y",
      "n",
      "k",
    ]);
    expect(await terminal(argv)).toMatchObject({ code: 0, out: { status } });
    expect(h.asked).toEqual([
      additionQuestion,
      expect.stringContaining("Release all 1 to amelia?"),
      expect.stringContaining(waiting),
    ]);
    expect(await aclOf(h, "food")).toContain(amelia.webId);
    const name = itemFileName(waiting);
    expect(await textOf(h, `memory/food/${name}`)).toBe("(404)");
    expect(await textOf(h, `memory/private/${name}`)).toContain(waiting);
    await revoke(stored(h));
  },
);

test("kp share add --contact takes a member back out of the group on a no, and goes on", async () => {
  const { h, amelia, json, terminal } = await withOpenAddition(["n"]);
  expect(
    await terminal([
      "share",
      "add",
      "work",
      "--contact",
      "amelia",
      "--every-role",
    ]),
  ).toMatchObject({ code: 0, out: { status: "shared", topic: "work" } });
  expect(h.asked).toEqual([additionQuestion]);
  expect(await aclOf(h, "food")).not.toContain(amelia.webId);
  expect(await json(["group", "list"])).toMatchObject({
    out: { groups: [{ id: "team", members: [] }] },
  });
  await revoke(stored(h));
});

test("without a terminal a member addition not in effect stops kp share add --contact and kp topic rename, and nothing is asked", async () => {
  const { h, amelia, json } = await withOpenAddition([]);
  for (const argv of [
    ["share", "add", "work", "--contact", "amelia", "--every-role"],
    ["topic", "rename", "food", "meals"],
  ])
    expect(await json(argv)).toMatchObject({
      code: 2,
      out: { error: { code: "addition-unfinished" } },
    });
  expect(h.asked).toEqual([]);
  expect(await aclOf(h, "food")).not.toContain(amelia.webId);
  expect(await aclOf(h, "work")).toBe("(404)");
  await revoke(stored(h));
});

// A group "team" that reads food, whose rename to meals stopped half-way,
// and the addition of amelia to it, refused while the rename is pending.
async function withHalfWayRename() {
  const { h, amelia, json } = await ownerWithJson();
  await json(["group", "add", "team", "--name", "Team"]);
  expect(await json(["share", "add", "food", "--group", "team"])).toMatchObject(
    { code: 0 },
  );
  await itemIn(h, "food");
  // Something that is no item stops the copy.
  await documentIn(h, "memory/food/sub/x.jsonld", "{}");
  expect(await json(["topic", "rename", "food", "meals"])).toMatchObject({
    code: 3,
  });
  expect(
    await json(["group", "member", "add", "team", "amelia", "--every-role"]),
  ).toMatchObject({ code: 3, out: { topics: [] } });
  expect(h.err.join("\n")).toContain("meals: its rename is not finished");
  h.asked.length = 0;
  return {
    h,
    amelia,
    terminal: inTerminal(h),
    /** Takes away what stopped the copy. */
    clear: async () => {
      await deleteIn(h, "memory/food/sub/x.jsonld");
      await deleteIn(h, "memory/food/sub/");
    },
    nobodyAdded: async () => {
      for (const topic of ["food", "meals"])
        expect(await aclOf(h, topic)).not.toContain(amelia.webId);
    },
  };
}

const shareWork = [
  "share",
  "add",
  "work",
  "--contact",
  "amelia",
  "--every-role",
];

// Completing a rename copies items to the new name: a member let in
// before that would read items the review never showed.
test("while a rename is half-way no command adds a member to either name or asks about it, and the rename itself can go on", async () => {
  const { h, terminal, clear, nobodyAdded } = await withHalfWayRename();
  await nobodyAdded();
  for (const argv of [
    shareWork,
    ["topic", "rename", "work", "jobs"],
    ["group", "add", "other", "--name", "Other"],
    ["group", "rename", "team", "Devs"],
    ["sync"],
  ])
    expect(await terminal(argv)).toMatchObject({
      code: 2,
      out: { error: { code: "addition-unfinished" } },
    });
  expect(JSON.stringify(lastJson(h))).toContain(
    "A rename of one of them is not finished",
  );
  const goOn = ["topic", "rename", "food", "meals"];
  expect(await terminal(goOn)).toMatchObject({ code: 3 });
  await nobodyAdded();

  await clear();
  expect(await terminal(goOn)).toMatchObject({
    code: 0,
    out: { status: "renamed" },
  });
  expect(h.asked).toEqual([]);
  expect(await aclOf(h, "food")).toBe("(404)");
  await nobodyAdded();
  await revoke(stored(h));
});

test.each([
  ["kp share add --contact", shareWork],
  ["kp topic rename of another topic", ["topic", "rename", "work", "jobs"]],
])(
  "%s completes a half-way rename once it can, then asks about the member addition it put off",
  async (_, argv) => {
    const { h, amelia, terminal, clear } = await withHalfWayRename();
    await clear();
    // The third: kp topic rename offers to replace the name in privacy.md.
    h.answers.push("y", "y", "n");
    expect(await terminal(argv)).toMatchObject({ code: 0 });
    expect(h.asked.slice(0, 2)).toEqual([
      expect.stringContaining("not in effect in meals."),
      expect.stringContaining("Release all 1 to amelia?"),
    ]);
    expect(await aclOf(h, "food")).toBe("(404)");
    expect(await aclOf(h, "meals")).toContain(amelia.webId);
    await revoke(stored(h));
  },
);

test("kp group member add of someone who reads both names of a half-way rename says they are in, not that they are missing", async () => {
  const { h, json } = await withTeamSharingFood();
  await itemIn(h, "food", { sensitivity: "low" });
  await documentIn(h, "memory/food/sub/x.jsonld", "{}");
  expect(await json(["topic", "rename", "food", "meals"])).toMatchObject({
    code: 3,
  });
  const { code, out } = await json([
    "group",
    "member",
    "add",
    "team",
    "amelia",
    "--every-role",
  ]);
  expect({ code, out }).toMatchObject({ code: 0, out: { status: "added" } });
  expect(out).not.toHaveProperty("notInEffect");
  await revoke(stored(h));
});

test("kp share remove takes the contact out of the ACL", async () => {
  const { h, amelia } = await ownerWithContact();
  expect(
    await run(
      ["share", "add", "food", "--contact", "amelia", "--every-role"],
      h.deps,
    ),
  ).toBe(0);

  expect(
    await run(
      ["share", "remove", "food", "--contact", "amelia", "--json"],
      h.deps,
    ),
  ).toBe(0);
  expect(lastJson(h)).toMatchObject({ status: "removed", hadGrant: true });
  expect(await aclOf(h, "food")).not.toContain(amelia.webId);
  await revoke(stored(h));
});

test("kp item keep-private, release of an unknown item and an identifier that is none", async () => {
  const { h } = await ownerWithContact();
  const waiting = await itemIn(h, "private", {
    sensitivity: "high",
    confirmation: "waiting",
  });

  expect(await run(["item", "keep-private", waiting, "--json"], h.deps)).toBe(
    0,
  );
  expect(lastJson(h)).toEqual({ status: "kept-private", identifier: waiting });
  expect(
    await run(
      ["item", "release", `urn:uuid:${crypto.randomUUID()}`, "--json"],
      h.deps,
    ),
  ).toBe(1);
  expect(lastJson(h)).toMatchObject({ error: { code: "item-not-found" } });
  expect(await run(["item", "release", "nonsense", "--json"], h.deps)).toBe(2);
  expect(lastJson(h)).toMatchObject({ error: { code: "usage" } });
  await revoke(stored(h));
});

// ---- from the first review of this branch

test("kp share remove goes on when the topic list does not name the topic", async () => {
  const { h, amelia } = await ownerWithContact();
  expect(
    await run(
      ["share", "add", "food", "--contact", "amelia", "--every-role"],
      h.deps,
    ),
  ).toBe(0);
  const session = await signInWith(stored(h), "the test");
  const emptied = await session.fetch(`${kpOf(h)}settings/topics.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: "",
  });
  await emptied.body?.cancel();
  await session.close();
  expect(emptied.ok).toBe(true);

  expect(
    await run(
      ["share", "remove", "food", "--contact", "amelia", "--json"],
      h.deps,
    ),
  ).toBe(0);
  expect(await aclOf(h, "food")).not.toContain(amelia.webId);
  await revoke(stored(h));
});

test("kp item release of an item in a topic nobody reads marks nothing and says so", async () => {
  const { h } = await ownerWithContact();
  const id = await itemIn(h, "food");

  expect(await run(["item", "release", id, "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({
    status: "not-shared",
    identifier: id,
    topic: "food",
  });
  expect(h.err.at(-1)).toContain("asks about it");
  await revoke(stored(h));
});

// A hand edit can make a contact name the owner; no command shares a
// topic with its own owner (specification 1.2, invariant 2).
test.each(["webId", "agent"] as const)(
  "kp share add and remove refuse a contact whose %s the address book names as the owner's WebID",
  async (which) => {
    const { h, amelia } = await ownerWithContact();
    const session = await signInWith(stored(h), "the test");
    const book = `${kpOf(h)}owner/contacts.ttl`;
    const got = await session.fetch(book);
    const edited = (await got.text()).replaceAll(
      amelia[which],
      stored(h).webId,
    );
    const put = await session.fetch(book, {
      method: "PUT",
      headers: { "content-type": "text/turtle" },
      body: edited,
    });
    await put.body?.cancel();
    await session.close();

    for (const argv of [
      ["share", "add", "food", "--contact", "amelia", "--every-role"],
      ["share", "remove", "food", "--contact", "amelia"],
    ]) {
      expect(await run([...argv, "--json"], h.deps)).toBe(1);
      expect(lastJson(h)).toMatchObject({
        error: { code: "contact-is-owner" },
      });
    }
    await revoke(stored(h));
  },
);

test("kp item release with an identifier that is no UUID is a usage error before any sign-in", async () => {
  const h = harness({
    config: { webid: "https://pod.example/me#me", pod: "https://pod.example/" },
  });
  expect(
    await run(
      ["item", "release", `urn:uuid:${"-".repeat(36)}`, "--json"],
      h.deps,
    ),
  ).toBe(2);
  expect(lastJson(h)).toMatchObject({ error: { code: "usage" } });
});

test("kp share add with a handle that is none is a usage error that does not repeat it", async () => {
  const { h } = await ownerWithContact();
  expect(
    await run(
      [
        "share",
        "add",
        "food",
        "--contact",
        "Bad\u001b[8m",
        "--every-role",
        "--json",
      ],
      h.deps,
    ),
  ).toBe(2);
  expect(lastJson(h)).toMatchObject({ error: { code: "usage" } });
  expect(h.out.at(-1)).not.toContain("Bad");
  await revoke(stored(h));
});

// ---- kp app (task A.1)

test("kp app signs in with the keychain credentials, serves the page and the interface behind the token, and stops on an interrupt", async () => {
  const h = await ownerWithPod();
  const port = await freePort();
  const opened: string[] = [];
  const seen: { page?: Response; without?: number; withToken?: number } = {};
  h.deps.appStart = { memoryTransport: fakeMemoryServer().transport };
  h.deps.openUrl = (url) => opened.push(url);
  h.deps.untilStopped = async () => {
    const url = (
      h.err.find((l) => l.startsWith("The app runs at ")) ?? ""
    ).slice("The app runs at ".length);
    const token = new URL(url).hash.slice("#token=".length);
    seen.page = await fetch(`http://127.0.0.1:${port.toString()}/`);
    seen.without = (
      await fetch(`http://127.0.0.1:${port.toString()}/api/me`)
    ).status;
    seen.withToken = (
      await fetch(`http://127.0.0.1:${port.toString()}/api/me`, {
        headers: { "x-kp-token": token },
      })
    ).status;
  };

  expect(await run(["app", "--port", port.toString()], h.deps)).toBe(0);
  expect(opened).toEqual([
    expect.stringMatching(
      new RegExp(
        `^http://127\\.0\\.0\\.1:${port.toString()}/#token=[\\w-]{43}$`,
      ),
    ),
  ]);
  expect(seen.page?.headers.get("content-security-policy")).toContain(
    "default-src 'self'",
  );
  expect(seen.without).toBe(401);
  expect(seen.withToken).toBe(200);
  // Stopped: the port is free again.
  await expect(fetch(`http://127.0.0.1:${port.toString()}/`)).rejects.toThrow();
  await revoke(stored(h));
});

test("kp app --no-open opens nothing, and a port in use stops it", async () => {
  const h = await ownerWithPod();
  const opened: string[] = [];
  h.deps.appStart = { memoryTransport: fakeMemoryServer().transport };
  h.deps.openUrl = (url) => opened.push(url);
  h.deps.untilStopped = () => Promise.resolve();
  const port = await freePort();
  expect(
    await run(["app", "--port", port.toString(), "--no-open"], h.deps),
  ).toBe(0);
  expect(opened).toEqual([]);

  const taken = await localServer((_, response) => response.end());
  const busy = new URL(taken.url).port;
  expect(await run(["app", "--port", busy, "--no-open"], h.deps)).toBe(1);
  expect(h.err.at(-1)).toBe(
    `Port ${busy} is in use; give another with --port.`,
  );
  expect(await run(["app", "--port", "70000"], h.deps)).toBe(2);
  await taken.close();
  await revoke(stored(h));
});

test("kp app refuses a chat endpoint that would carry the key in clear, before it signs in", async () => {
  for (const env of [
    { KP_CHAT_ENDPOINT: "http://model.example/v1", KP_CHAT_KEY: "k-1" },
    { KP_CHAT_ENDPOINT: "https://model.example/v1?key=k-1" },
    { KP_CHAT_MODEL: "bad\nmodel" },
  ] as Record<string, string>[]) {
    const h = harness({
      config: { webid: member.webId, pod: "https://pod.example/" },
      env,
    });
    h.deps.untilStopped = () => Promise.resolve();
    expect(await run(["app", "--no-open"], h.deps)).toBe(1);
    expect(h.err.at(-1)).toMatch(/chat's endpoint|model's name/);
    expect(h.err.join("\n")).not.toContain("k-1");
    expect(h.asked).toEqual([]);
  }
});

// What the page's notice before the first message names (ADR-0062):
// where the chat's model runs, never its key or its whole address.
test("GET /api/me names the host of a chat model that is not on this computer", async () => {
  for (const [endpoint, chat] of [
    [
      "https://models.example:8443/v1",
      { configured: true, local: false, host: "models.example:8443" },
    ],
    [
      "http://localhost:11434/v1",
      { configured: true, local: true, host: "localhost:11434" },
    ],
  ] as const) {
    const h = await ownerWithPod({ interactive: false });
    h.deps.env.KP_CHAT_ENDPOINT = endpoint;
    h.deps.env.KP_CHAT_MODEL = "example-model-1";
    await withApp(h, async (call) => {
      expect((await call("/api/me")).body).toMatchObject({ chat });
    });
    await revoke(stored(h));
  }
});

test("kp app without the owner's sign-in, or on a Pod not set up, does not start", async () => {
  const h = harness({ config: { webid: member.webId, pod: await newPod() } });
  h.deps.appStart = { memoryTransport: fakeMemoryServer().transport };
  h.deps.untilStopped = () => Promise.resolve();
  expect(await run(["app", "--no-open"], h.deps)).toBe(1);
  expect(h.err.at(-1)).toContain("Not signed in as the owner");

  const bare = await ownerWithPod({ init: false });
  bare.deps.appStart = { memoryTransport: fakeMemoryServer().transport };
  bare.deps.untilStopped = () => Promise.resolve();
  expect(await run(["app", "--no-open"], bare.deps)).toBe(1);
  expect(bare.err.at(-1)).toContain("Run `kp init`");
  await revoke(stored(bare));
});

// ---- the app's interface (task A.2)

type Call = (
  path: string,
  payload?: unknown,
) => Promise<{ status: number; body: unknown }>;

// Runs `kp app` for the harness's person and calls the interface with
// the token, until `body` is done.
async function withApp(
  h: Harness,
  body: (call: Call) => Promise<void>,
  start: Deps["appStart"] = {},
) {
  const port = await freePort();
  h.deps.appStart = { memoryTransport: fakeMemoryServer().transport, ...start };
  // Set by the callback, so it is read through an object.
  const outcome: { failed?: Error } = {};
  h.deps.untilStopped = async () => {
    const line = h.err.findLast((l) => l.startsWith("The app runs at ")) ?? "";
    const token = new URL(line.slice("The app runs at ".length)).hash.slice(
      "#token=".length,
    );
    const call: Call = async (path, payload) => {
      const response = await fetch(
        `http://127.0.0.1:${port.toString()}${path}`,
        {
          method: payload === undefined ? "GET" : "POST",
          headers: {
            "x-kp-token": token,
            ...(payload === undefined
              ? {}
              : { "content-type": "application/json" }),
          },
          ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
        },
      );
      return {
        status: response.status,
        body: (await response.json()) as unknown,
      };
    };
    try {
      await body(call);
    } catch (error) {
      outcome.failed =
        error instanceof Error ? error : new Error("not an Error");
    }
  };
  expect(
    await run(["app", "--port", port.toString(), "--no-open"], h.deps),
  ).toBe(0);
  if (outcome.failed !== undefined) throw outcome.failed;
}

test("POST /api/logout deletes the owner's credentials from the keychain, as kp owner logout does, and stops the app", async () => {
  const h = await ownerWithPod();
  const credentials = stored(h);
  const port = await freePort();
  h.deps.appStart = { memoryTransport: fakeMemoryServer().transport };
  const seen: { status?: number; body?: unknown } = {};
  // Stopped only by the logout: this never resolves by itself.
  h.deps.untilStopped = async () => {
    const line = h.err.findLast((l) => l.startsWith("The app runs at ")) ?? "";
    const token = new URL(line.slice("The app runs at ".length)).hash.slice(
      "#token=".length,
    );
    const response = await fetch(
      `http://127.0.0.1:${port.toString()}/api/logout`,
      {
        method: "POST",
        headers: { "x-kp-token": token, "content-type": "application/json" },
        body: "{}",
      },
    );
    seen.status = response.status;
    seen.body = await response.json();
    await new Promise<never>(() => {});
  };

  expect(
    await run(["app", "--port", port.toString(), "--no-open"], h.deps),
  ).toBe(0);
  expect(seen).toEqual({
    status: 200,
    body: { webId: member.webId, revoked: false },
  });
  expect(h.keychain.get(member.webId)).toBeUndefined();
  expect(h.err).toContain("Signed out.");
  await expect(fetch(`http://127.0.0.1:${port.toString()}/`)).rejects.toThrow();
  await revoke(credentials);
});

test("the app runs share add and item release as the command line does, a decision needed included", async () => {
  const { h } = await ownerWithContact({ interactive: false });
  const id = await itemIn(h, "food");
  const share = {
    command: ["share", "add"],
    args: { topic: "food", contact: "amelia", "every-role": true },
  };

  await withApp(h, async (call) => {
    expect(await call("/api/command", share)).toEqual({
      status: 400,
      body: {
        error: expect.objectContaining({
          code: "decision-needed",
          items: [id],
        }) as unknown,
      },
    });
    expect(
      await call("/api/command", {
        command: ["item", "release"],
        args: { id },
      }),
    ).toEqual({
      status: 200,
      body: { status: "released", identifier: id, topic: "food", marked: true },
    });
    const shared = await call("/api/command", share);
    expect(shared.status).toBe(200);
    expect(shared.body).toMatchObject({ status: "shared", topic: "food" });
    // The same object the command line prints with --json.
    const listed = await call("/api/command", { command: ["contact", "list"] });
    expect(await run(["contact", "list", "--json"], h.deps)).toBe(0);
    expect(listed).toEqual({ status: 200, body: lastJson(h) });
  });
  await revoke(stored(h));
});

test("the app adds a contact, and answers a failure with the command line's code and message", async () => {
  const amelia = await contactPerson("Amelia Example");
  const h = await ownerWithPod({ interactive: false });

  await withApp(h, async (call) => {
    // Without a terminal: the default agent the owner checked is needed.
    const needed = await call("/api/command", {
      command: ["contact", "add"],
      args: { webid: amelia.webId },
    });
    expect(needed.status).toBe(400);
    expect(needed.body).toMatchObject({ error: { code: "decision-needed" } });

    expect(
      await call("/api/command", {
        command: ["contact", "add"],
        args: {
          webid: amelia.webId,
          "confirm-default-agent": amelia.agent,
          handle: "amelia",
          pod: amelia.pod,
        },
      }),
    ).toEqual({
      status: 200,
      body: {
        status: "added",
        handle: "amelia",
        name: "Amelia Example",
        person: amelia.webId,
        defaultAgent: amelia.agent,
        pod: amelia.pod,
      },
    });

    const app = await call("/api/command", {
      command: ["share", "remove"],
      args: { topic: "food", contact: "nobody" },
    });
    expect(
      await run(
        ["share", "remove", "food", "--contact", "nobody", "--json"],
        h.deps,
      ),
    ).toBe(1);
    expect(app).toEqual({ status: 500, body: lastJson(h) });

    expect(await call("/api/me")).toEqual({
      status: 200,
      body: {
        webId: member.webId,
        name: null,
        organization: null,
        role: null,
        pod: podOf(h).replace(/\/?$/, "/"),
        defaultAgent: null,
        chat: { configured: false, local: false, host: null },
      },
    });
    // No default agent: nothing is read from others.
    expect((await call("/api/shared")).body).toMatchObject({
      error: { code: "no-default-agent" },
    });
  });
  await revoke(stored(h));
});

test("GET /api/shared names why the person's profile cannot be used, not always a missing agent", async () => {
  const h = await ownerWithPod({ interactive: false });
  await withApp(
    h,
    async (call) => {
      expect(await call("/api/shared")).toEqual({
        status: 502,
        body: {
          error: {
            code: "profile-unreadable",
            message: "Your profile cannot be read; try again.",
          },
        },
      });
    },
    // The profile's server does not answer.
    { publicFetch: () => Promise.reject(new TypeError("fetch failed")) },
  );
  await revoke(stored(h));
});

test("the app refuses a command it does not offer and arguments the command does not take", async () => {
  const h = await ownerWithPod({ interactive: false });
  await withApp(h, async (call) => {
    const refused = async (payload: unknown) =>
      (
        (await call("/api/command", payload)).body as {
          error: { code: string };
        }
      ).error.code;
    expect(await refused({ command: ["agent", "add"] })).toBe(
      "command-unknown",
    );
    expect(await refused({ command: ["constructor"] })).toBe("command-unknown");
    expect(await refused({ command: "contact list" })).toBe("usage");
    expect(
      await refused({ command: ["contact", "list"], args: { all: true } }),
    ).toBe("usage");
    expect(
      await refused({ command: ["item", "release"], args: { id: 5 } }),
    ).toBe("usage");
    expect(await refused({ command: ["item", "release"], args: {} })).toBe(
      "usage",
    );
    expect(
      await refused({
        command: ["contact", "add"],
        args: {
          webid: "https://x.example/#me",
          pod: "https://x.example/",
          "no-pod": true,
        },
      }),
    ).toBe("usage");
  });
  await revoke(stored(h));
});

// ------------------------------------------- the reading commands (O.1)

// A document in the owner's Pod as given, for one that is no valid item.
async function documentIn(h: Harness, path: string, body: string) {
  const session = await signInWith(stored(h), "the test");
  try {
    const response = await session.fetch(`${kpOf(h)}${path}`, {
      method: "PUT",
      headers: { "content-type": "application/ld+json" },
      body,
    });
    await response.body?.cancel();
    expect(response.ok).toBe(true);
  } finally {
    await session.close();
  }
}

interface Listed {
  identifier: string;
  topic: string | null;
  memoryType: string;
  state: string;
  content: string;
  generatedAtTime: string;
  attributedTo: string;
}

test("kp item list lists the valid items with topic, type, state and the first 80 characters, never a superseded one", async () => {
  const h = await ownerWithPod();
  const old = await itemIn(h, "food", { sensitivity: "low" });
  const current = await itemIn(h, "food", {
    sensitivity: "low",
    fields: { supersedes: old, content: "x".repeat(100) },
  });
  const waiting = await itemIn(h, "private", {
    sensitivity: "high",
    confirmation: "waiting",
  });
  const declined = await itemIn(h, "private", {
    sensitivity: "high",
    confirmation: "declined",
  });
  const released = await itemIn(h, "work", {
    sensitivity: "low",
    fields: { topic: "work", releasedAt: "2026-11-30T10:00:00Z" },
  });
  const withoutTopic = await itemIn(h, "private", {
    sensitivity: "high",
    confirmation: "waiting",
    fields: { topic: undefined },
  });
  await documentIn(h, "memory/food/broken.jsonld", "{}");

  expect(await run(["item", "list", "--json"], h.deps)).toBe(0);
  const { items } = lastJson(h) as { items: Listed[] };
  const byId = new Map(items.map((i) => [i.identifier, i]));
  expect([...byId.keys()].sort()).toEqual(
    [current, waiting, declined, released, withoutTopic].sort(),
  );
  expect(byId.get(current)).toEqual({
    identifier: current,
    topic: "food",
    memoryType: "semantic",
    state: "stored",
    content: "x".repeat(80),
    generatedAtTime: "2026-11-29T10:00:00Z",
    attributedTo: member.webId,
  });
  expect(byId.get(waiting)).toMatchObject({ topic: "food", state: "waiting" });
  expect(byId.get(declined)).toMatchObject({ state: "declined" });
  expect(byId.get(released)).toMatchObject({
    topic: "work",
    state: "released",
  });
  expect(byId.get(withoutTopic)).toMatchObject({ topic: null });

  // The line names an item without a topic as such.
  expect(await run(["item", "list"], h.deps)).toBe(0);
  expect(h.out.find((line) => line.startsWith(withoutTopic))).toContain(
    "without a topic",
  );

  const only = async (flags: string[]) => {
    expect(await run(["item", "list", ...flags, "--json"], h.deps)).toBe(0);
    return (lastJson(h) as { items: Listed[] }).items
      .map((i) => i.identifier)
      .sort();
  };
  expect(await only(["--waiting"])).toEqual([waiting, withoutTopic].sort());
  expect(await only(["--declined"])).toEqual([declined]);
  expect(await only(["--topic", "work"])).toEqual([released]);
  expect(await only(["--topic", "food"])).toEqual(
    [current, waiting, declined].sort(),
  );

  expect(await run(["item", "list", "--invalid", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({
    invalid: [
      {
        address: `${kpOf(h)}memory/food/broken.jsonld`,
        error: expect.any(String) as unknown,
      },
    ],
  });

  expect(
    await run(["item", "list", "--waiting", "--declined", "--json"], h.deps),
  ).toBe(2);
  expect(lastJson(h)).toMatchObject({ error: { code: "usage" } });
  expect(
    await run(["item", "list", "--topic", "garden", "--json"], h.deps),
  ).toBe(1);
  expect(lastJson(h)).toMatchObject({ error: { code: "topic-unknown" } });
  await revoke(stored(h));
});

test("kp item show gives one item in full with its chain of versions, and an invalid one as stored with its check", async () => {
  const h = await ownerWithPod();
  const first = await itemIn(h, "food", { sensitivity: "low" });
  const second = await itemIn(h, "food", {
    sensitivity: "low",
    fields: { supersedes: first, content: "Newer." },
  });

  expect(await run(["item", "show", first, "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({
    status: "ok",
    item: { identifier: first, content: "An allergy." },
    topic: "food",
    state: "stored",
    valid: false,
    versions: [
      { identifier: first, valid: false },
      { identifier: second, valid: true },
    ],
  });

  const broken = `urn:uuid:${crypto.randomUUID()}`;
  const stored_ = `{"identifier":"${broken}"}`;
  await documentIn(h, `memory/food/${itemFileName(broken)}`, stored_);
  expect(await run(["item", "show", broken, "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({
    status: "invalid",
    address: `${kpOf(h)}memory/food/${itemFileName(broken)}`,
    error: expect.any(String) as unknown,
    document: stored_,
  });

  const none = `urn:uuid:${crypto.randomUUID()}`;
  expect(await run(["item", "show", none, "--json"], h.deps)).toBe(1);
  expect(lastJson(h)).toMatchObject({ error: { code: "item-not-found" } });
  expect(await run(["item", "show", "nope", "--json"], h.deps)).toBe(2);
  await revoke(stored(h));
});

test("kp topic list and kp share list name the readers, and share list a review not finished", async () => {
  const { h, amelia } = await ownerWithContact({ interactive: false });
  await itemIn(h, "work", {
    sensitivity: "low",
    fields: { topic: "work" },
  });

  expect(await run(["topic", "list", "--json"], h.deps)).toBe(0);
  const before = lastJson(h) as {
    topics: { identifier: string; items: number }[];
  };
  expect(before.topics.find((t) => t.identifier === "work")).toMatchObject({
    identifier: "work",
    label: expect.any(String) as unknown,
    readers: { groups: [], people: [], individual: null },
    items: 1,
  });
  expect(await run(["share", "list", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({ topics: [] });

  expect(
    await run(
      ["share", "add", "work", "--contact", "amelia", "--every-role", "--json"],
      h.deps,
    ),
  ).toBe(0);
  expect(await run(["topic", "list", "--json"], h.deps)).toBe(0);
  const after = lastJson(h) as { topics: { identifier: string }[] };
  expect(after.topics.find((t) => t.identifier === "work")).toMatchObject({
    readers: { groups: [], people: [amelia.webId], individual: 1 },
  });
  expect(await run(["share", "list", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({
    topics: [
      {
        topic: "work",
        groups: [],
        individual: 1,
        readers: [{ handle: "amelia", person: amelia.webId, state: "granted" }],
        groupReaders: [],
        review: false,
      },
    ],
  });

  // The first reader of food meets an item that needs a decision, and
  // without a terminal the review stops there, not finished.
  await itemIn(h, "food");
  expect(
    await run(
      ["share", "add", "food", "--contact", "amelia", "--every-role"],
      h.deps,
    ),
  ).toBe(2);
  expect(await run(["share", "list", "food", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({
    topics: [
      {
        topic: "food",
        readers: [{ handle: "amelia", state: "adding" }],
        review: true,
      },
    ],
  });
  expect(await run(["share", "list", "food"], h.deps)).toBe(0);
  expect(h.out.join("\n")).toContain("review not finished");
  expect(await run(["share", "list", "garden", "--json"], h.deps)).toBe(1);
  expect(lastJson(h)).toMatchObject({ error: { code: "topic-unknown" } });
  await revoke(stored(h));
});

test("kp agent list names the default agent with its WebID and whether its credentials file is valid", async () => {
  const pod = await newPod();
  const agent = `${pod}knowledge-pods/agents/default#id`;
  const h = harness({
    config: { webid: member.webId, pod },
    answers: [email, password, email, password],
  });
  await run(["owner", "login"], h.deps);
  await run(["init"], h.deps);
  try {
    expect(await run(["agent", "list", "--json"], h.deps)).toBe(0);
    expect(lastJson(h)).toEqual({ agents: [] });

    expect(await run(["agent", "add", "--default"], h.deps)).toBe(0);
    expect(await run(["agent", "list", "--json"], h.deps)).toBe(0);
    expect(lastJson(h)).toEqual({
      agents: [
        {
          name: "default",
          webId: agent,
          default: true,
          credentialsValid: true,
        },
      ],
    });

    // Without its file on this machine, the agent is still named.
    const credentials = h.agentFiles.get(agentFile);
    h.agentFiles.delete(agentFile);
    expect(await run(["agent", "list", "--json"], h.deps)).toBe(0);
    expect(lastJson(h)).toEqual({
      agents: [
        {
          name: "default",
          webId: agent,
          default: true,
          credentialsValid: false,
        },
      ],
    });
    if (credentials !== undefined) h.agentFiles.set(agentFile, credentials);
  } finally {
    await forgetDefaultAgent(agent);
    const credentials = h.agentFiles.get(agentFile);
    if (credentials !== undefined) await revoke(credentials);
    await revoke(stored(h));
  }
});

test("GET /api/pod gives what kp topic list, kp share list and kp item list give, each item's content in full with the rules it meets", async () => {
  const { h } = await ownerWithContact({ interactive: false });
  const full = "y".repeat(100);
  const id = await itemIn(h, "work", {
    sensitivity: "low",
    fields: { topic: "work", content: full },
  });
  // Waits in health, which always asks (ADR-0025), and meets three more.
  const waits = await itemIn(h, "health", {
    sensitivity: "high",
    confirmation: "waiting",
    fields: {
      topic: "health",
      confidence: 0.5,
      aboutOtherPerson: true,
      "prov:generatedAtTime": "2026-11-28T10:00:00Z",
    },
  });
  expect(
    await run(
      ["share", "add", "work", "--contact", "amelia", "--every-role"],
      h.deps,
    ),
  ).toBe(0);
  const json = async (argv: string[]) => {
    expect(await run([...argv, "--json"], h.deps)).toBe(0);
    return lastJson(h) as Record<string, unknown>;
  };
  const expected = {
    topics: (await json(["topic", "list"])).topics,
    sharing: (await json(["share", "list"])).topics,
    // The Pod view searches and shows the whole text, not the first 80
    // characters the command line prints.
    // The Review says why an item waits: the rules of ADR-0014.
    items: ((await json(["item", "list"])).items as Listed[]).map((i) =>
      i.identifier === id
        ? {
            ...i,
            content: full,
            sensitivity: "low",
            confidence: 0.9,
            rules: [],
          }
        : {
            ...i,
            sensitivity: "high",
            confidence: 0.5,
            rules: [
              "always-ask",
              "sensitivity",
              "confidence",
              "about-other-person",
            ],
          },
    ),
  };
  await withApp(h, async (call) => {
    const pod = await call("/api/pod");
    expect(pod).toEqual({ status: 200, body: expected });
    expect(JSON.stringify(pod.body)).toContain(id);
    expect(JSON.stringify(pod.body)).toContain(waits);
  });
  await revoke(stored(h));
});

test("POST /api/command agent list gives the agents as kp agent list does, with the WebID the memory server signed in as", async () => {
  const h = await ownerWithPod({ answers: [email, password] });
  expect(await run(["agent", "add", "--default"], h.deps)).toBe(0);
  expect(await run(["agent", "list", "--json"], h.deps)).toBe(0);
  const listed = lastJson(h) as {
    agents: { webId: string; credentialsValid: boolean }[];
  };
  try {
    expect(listed.agents).toHaveLength(1);
    expect(listed.agents[0]?.credentialsValid).toBe(true);
    const webId = listed.agents[0]?.webId ?? "";
    // The memory server signed in with the agent's credentials file and
    // says as whom; the app never reads the file.
    await withApp(
      h,
      async (call) => {
        expect(
          await call("/api/command", { command: ["agent", "list"] }),
        ).toEqual({ status: 200, body: listed });
      },
      { memoryTransport: fakeMemoryServer(undefined, webId).transport },
    );
    // A memory server that does not say so leaves the file unconfirmed.
    await withApp(h, async (call) => {
      expect(
        await call("/api/command", { command: ["agent", "list"] }),
      ).toMatchObject({
        status: 200,
        body: { agents: [{ webId, credentialsValid: false }] },
      });
    });
  } finally {
    for (const a of listed.agents) await forgetDefaultAgent(a.webId);
  }
  await revoke(stored(h));
});

test("GET /api/privacy-template gives the free text kp init writes below the front matter, which is valid", async () => {
  const h = await ownerWithPod({ interactive: false });
  await withApp(h, async (call) => {
    const template = await call("/api/privacy-template");
    const shown = await call("/api/command", {
      command: ["privacy", "show"],
    });
    const content = (shown.body as { content: string }).content;
    const body = (template.body as { content: string }).content;
    expect(template.status).toBe(200);
    expect(content.endsWith(body)).toBe(true);
    for (const heading of ["My data", "People", "Contexts", "In general"])
      expect(body).toContain(`\n## ${heading}\n`);
    expect(shown.body).toMatchObject({ valid: true });
  });
  await revoke(stored(h));
});

test("POST /api/command runs item edit with the page's whole text", async () => {
  const h = await ownerWithPod({ interactive: false });
  const id = await itemIn(h, "food", { sensitivity: "low" });
  await withApp(h, async (call) => {
    const edited = await call("/api/command", {
      command: ["item", "edit"],
      args: { id, text: "- nuts\n- shellfish" },
    });
    expect(edited).toMatchObject({
      status: 200,
      body: { status: "edited", replaces: id, state: "stored" },
    });
  });
  expect((await listed(h)).map((i) => i.content)).toEqual([
    "- nuts\n- shellfish",
  ]);
  await revoke(stored(h));
});

// ---------------------------------------------- the item commands (O.2)

// The items of the owner's Pod as `kp item list --json` gives them.
async function listed(h: Harness): Promise<Listed[]> {
  expect(await run(["item", "list", "--json"], h.deps)).toBe(0);
  return (lastJson(h) as { items: Listed[] }).items;
}

test("kp item move files an item under another topic, without its release; into a topic others read it waits, or asks in a terminal", async () => {
  const { h } = await ownerWithContact({ interactive: false });
  const id = await itemIn(h, "food", {
    sensitivity: "low",
    fields: { releasedAt: "2026-11-30T10:00:00Z" },
  });
  expect(await run(["item", "move", id, "work", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({
    status: "moved",
    identifier: id,
    topic: "work",
    state: "stored",
  });
  expect((await listed(h)).find((i) => i.identifier === id)).toMatchObject({
    topic: "work",
    state: "stored",
  });

  // Into a topic others read, every item waits for release, one that
  // meets no rule of ADR-0014 too (specification 1.5), without a
  // terminal.
  expect(
    await run(
      ["share", "add", "hobbies", "--contact", "amelia", "--every-role"],
      h.deps,
    ),
  ).toBe(0);
  expect(await run(["item", "move", id, "hobbies", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({ topic: "hobbies", state: "waiting" });
  const sensitive = await itemIn(h, "food");
  expect(
    await run(["item", "move", sensitive, "hobbies", "--json"], h.deps),
  ).toBe(0);
  expect(lastJson(h)).toMatchObject({ topic: "hobbies", state: "waiting" });
  expect(h.err.at(-1)).toContain(`kp item release ${sensitive}`);
  expect(
    (await listed(h)).find((i) => i.identifier === sensitive),
  ).toMatchObject({ topic: "hobbies", state: "waiting" });
  // Again, while it waits: it waits on.
  expect(
    await run(["item", "move", sensitive, "hobbies", "--json"], h.deps),
  ).toBe(0);
  expect(lastJson(h)).toMatchObject({ state: "waiting" });

  // In a terminal it asks, naming who reads, and releases on the answer.
  h.deps.interactive = true;
  h.answers.push("r");
  const other = await itemIn(h, "food");
  expect(await run(["item", "move", other, "hobbies", "--json"], h.deps)).toBe(
    0,
  );
  expect(h.asked.at(-1)).toContain("1 person");
  expect(lastJson(h)).toMatchObject({ topic: "hobbies", state: "released" });

  // A rule always asks, also into a topic nobody reads; kept private, it
  // is declined.
  h.answers.push("k");
  const rule = await itemIn(h, "food", {
    sensitivity: "low",
    fields: { memoryType: "procedural" },
  });
  expect(await run(["item", "move", rule, "work", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({ topic: "work", state: "declined" });
  expect(h.asked.at(-1)).toContain(
    "into work, where it becomes a rule for your agents: ",
  );

  // Also into a topic others read; and the question shows the whole
  // text, however long it is (#308).
  h.answers.push("k");
  h.err.length = 0;
  const long = await itemIn(h, "food", {
    sensitivity: "low",
    fields: { memoryType: "procedural", content: longNote },
  });
  expect(await run(["item", "move", long, "hobbies", "--json"], h.deps)).toBe(
    0,
  );
  expect(h.asked.at(-1)).toBe(
    `plain: Move ${long} into hobbies, read by 1 person, where it becomes a rule for your agents: [r]elease or [k]eep private? `,
  );
  expect(h.err).toContain(`${long}:\n  ${longNote}`);
  await revoke(stored(h));
});

// Longer than any limit a question once had (80, 200), and than what a
// client's form shows (2000).
const longNote = `Dinner was good. ${"word ".repeat(500)}The secret at the end.`;
// The same note in paragraphs, shown in one line.
const paragraphs = longNote.replace("good. ", "good.\n\n");

test("kp share add in a terminal shows every item whole before it asks, and names a rule as a rule (#308)", async () => {
  const { h } = await ownerWithContact({ answers: ["n", "r", "k"] });
  const plain = await itemIn(h, "food", {
    sensitivity: "high",
    fields: { content: paragraphs },
  });
  const rule = await itemIn(h, "food", {
    sensitivity: "high",
    fields: { memoryType: "procedural", content: `Rule. ${longNote}` },
  });
  expect(
    await run(
      ["share", "add", "food", "--contact", "amelia", "--every-role"],
      h.deps,
    ),
  ).toBe(0);
  const said = h.err.join("\n");
  const named = `[a rule for your agents]  Rule. ${longNote}`;
  expect(said).toContain(`  ${plain}  [high]  ${longNote}`);
  expect(said).toContain(`  ${rule}  [high]  ${named}`);
  const each = h.asked.filter((q) => q.includes("[k]eep private"));
  expect(each).toHaveLength(2);
  expect(h.err).toContain(`${plain}:\n  ${longNote}`);
  expect(h.err).toContain(`${rule}:\n  ${named}`);
  await revoke(stored(h));
});

test("the second look of kp share add shows every item whole (#308)", async () => {
  const { h } = await ownerWithContact({ answers: ["s", "y"] });
  const { released } = await reviewStoppedForAmelia(h, longNote);
  expect(await run(shareBob, h.deps)).toBe(0);
  expect(h.err.join("\n")).toContain(`  ${released}  [high]  ${longNote}`);
  await revoke(stored(h));
});

test("kp item move takes nothing out of effect that a waiting item only waited to replace (ADR-0084)", async () => {
  const h = await ownerWithPod({ interactive: false });
  const valid = await itemIn(h, "food", { sensitivity: "low" });
  const waiting = await itemIn(h, "private", {
    sensitivity: "low",
    confirmation: "waiting",
    fields: { topic: "food", supersedes: valid },
  });
  expect(await run(["item", "move", waiting, "work", "--json"], h.deps)).toBe(
    0,
  );
  expect(lastJson(h)).toMatchObject({ state: "stored", dropped: [valid] });
  expect((await listed(h)).map((i) => i.identifier).sort()).toEqual(
    [valid, waiting].sort(),
  );
  await revoke(stored(h));
});

test("kp item move and assign-topic refuse what the error table names", async () => {
  const h = await ownerWithPod({ interactive: false });
  const id = await itemIn(h, "food", { sensitivity: "low" });
  const bare = await itemIn(h, "private", {
    sensitivity: "low",
    confirmation: "waiting",
    fields: { topic: undefined },
  });
  const broken = `urn:uuid:${crypto.randomUUID()}`;
  await documentIn(
    h,
    `memory/food/${itemFileName(broken)}`,
    `{"identifier":"${broken}"}`,
  );
  const none = `urn:uuid:${crypto.randomUUID()}`;
  const code = async (argv: string[]) => {
    expect(await run([...argv, "--json"], h.deps)).toBe(1);
    return (lastJson(h) as { error: { code: string } }).error.code;
  };
  expect(await code(["item", "move", id, "garden"])).toBe("topic-unknown");
  expect(await code(["item", "move", bare, "work"])).toBe("item-without-topic");
  expect(await code(["item", "move", broken, "work"])).toBe("item-invalid");
  expect(await code(["item", "move", none, "work"])).toBe("item-not-found");
  expect(await code(["item", "assign-topic", id, "work"])).toBe(
    "item-has-topic",
  );
  expect(await code(["item", "assign-topic", bare, "garden"])).toBe(
    "topic-unknown",
  );
  expect(await code(["item", "withdraw", broken])).toBe("item-invalid");
  expect(await run(["item", "move", "nope", "work"], h.deps)).toBe(2);
  await revoke(stored(h));
});

test("kp item assign-topic gives an item without a topic its topic, and it still waits", async () => {
  const h = await ownerWithPod({ interactive: false });
  const bare = await itemIn(h, "private", {
    sensitivity: "low",
    confirmation: "waiting",
    fields: { topic: undefined },
  });
  expect(
    await run(["item", "assign-topic", bare, "work", "--json"], h.deps),
  ).toBe(0);
  expect(lastJson(h)).toEqual({
    status: "assigned",
    identifier: bare,
    topic: "work",
  });
  expect((await listed(h)).find((i) => i.identifier === bare)).toMatchObject({
    topic: "work",
    state: "waiting",
  });
  // Now it can be released.
  expect(await run(["item", "release", bare, "--json"], h.deps)).toBe(0);
  await revoke(stored(h));
});

test("kp item withdraw marks an item withdrawn, and the version before it is valid again", async () => {
  const h = await ownerWithPod({ interactive: false });
  const old = await itemIn(h, "food", { sensitivity: "low" });
  const current = await itemIn(h, "food", {
    sensitivity: "low",
    fields: { supersedes: old, content: "Newer." },
  });
  expect(await run(["item", "withdraw", current, "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({ status: "withdrawn", identifier: current });
  expect((await listed(h)).map((i) => i.identifier)).toEqual([old]);
  expect(await run(["item", "show", current, "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({
    valid: false,
    item: { invalidatedAt: expect.any(String) as unknown },
  });
  await revoke(stored(h));
});

// An agent's WebID, so that an edit by the owner shows in the provenance.
const agentWebId = "https://agents.example/claude-code#me";

test("kp item edit writes a new version by the owner that supersedes the old one, which stays unchanged", async () => {
  const h = await ownerWithPod({ interactive: false });
  const old = await itemIn(h, "food", {
    sensitivity: "low",
    fields: {
      "prov:wasAttributedTo": agentWebId,
      tags: ["diet"],
      subject: member.webId,
      confidence: 0.4,
    },
  });
  expect(
    await run(
      ["item", "edit", old, "An allergy to **nuts**.", "--json"],
      h.deps,
    ),
  ).toBe(0);
  const done = lastJson(h) as { identifier: string };
  expect(done).toEqual({
    status: "edited",
    identifier: expect.stringMatching(/^urn:uuid:/) as unknown,
    replaces: old,
    state: "stored",
  });
  expect((await listed(h)).map((i) => i.identifier)).toEqual([done.identifier]);
  expect(await run(["item", "show", done.identifier, "--json"], h.deps)).toBe(
    0,
  );
  expect(lastJson(h)).toMatchObject({
    valid: true,
    item: {
      content: "An allergy to **nuts**.",
      topic: "food",
      memoryType: "semantic",
      tags: ["diet"],
      subject: member.webId,
      sensitivity: "low",
      // The classification stays as uncertain as it was: the edit does
      // not classify again.
      confidence: 0.4,
      supersedes: old,
      "prov:wasAttributedTo": member.webId,
    },
  });
  expect(await run(["item", "show", old, "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({
    valid: false,
    item: { content: "An allergy.", "prov:wasAttributedTo": agentWebId },
  });

  // The old version is replaced: it is not edited again.
  expect(await run(["item", "edit", old, "Again.", "--json"], h.deps)).toBe(1);
  expect(lastJson(h)).toMatchObject({ error: { code: "item-not-valid" } });
  await revoke(stored(h));
});

// A release is a yes to readers: where nobody reads the topic, the new
// text carries none (ADR-0070), so a later first reader's review lists it.
test("kp item edit writes a released item's new version without the release where nobody reads the topic, and keeps the wait of a waiting one", async () => {
  const h = await ownerWithPod({ interactive: false });
  const released = await itemIn(h, "work", {
    sensitivity: "low",
    fields: { topic: "work", releasedAt: "2026-11-30T10:00:00Z" },
  });
  const waiting = await itemIn(h, "private", {
    sensitivity: "high",
    confirmation: "waiting",
  });
  expect(await run(["item", "edit", released, "Now.", "--json"], h.deps)).toBe(
    0,
  );
  expect(lastJson(h)).toMatchObject({ state: "stored" });
  expect(await run(["item", "edit", waiting, "Later.", "--json"], h.deps)).toBe(
    0,
  );
  expect(lastJson(h)).toMatchObject({ state: "waiting" });
  const items = await listed(h);
  expect(items.map((i) => [i.content, i.state]).sort()).toEqual([
    ["Later.", "waiting"],
    ["Now.", "stored"],
  ]);
  await revoke(stored(h));
});

test("kp item edit corrects an episodic item by adding the new one and withdrawing the old, and reads the text from a file", async () => {
  const h = await ownerWithPod({ interactive: false });
  const old = await itemIn(h, "food", {
    sensitivity: "low",
    fields: { memoryType: "episodic", occurredAt: "2026-11-20T09:00:00Z" },
  });
  h.files.set("/tmp/memory.md", "We ate at *Lina's*.\n");
  expect(
    await run(
      ["item", "edit", old, "--file", "/tmp/memory.md", "--json"],
      h.deps,
    ),
  ).toBe(0);
  const done = lastJson(h) as { identifier: string };
  expect(await run(["item", "show", done.identifier, "--json"], h.deps)).toBe(
    0,
  );
  const shown = lastJson(h) as { item: Record<string, unknown> };
  expect(shown.item).toMatchObject({
    content: "We ate at *Lina's*.\n",
    memoryType: "episodic",
    occurredAt: "2026-11-20T09:00:00Z",
  });
  expect(shown.item.supersedes).toBeUndefined();
  expect(await run(["item", "show", old, "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({
    item: { invalidatedAt: expect.any(String) as unknown },
  });

  // A withdrawn item is not edited; text and file are not both given.
  expect(await run(["item", "edit", old, "Again.", "--json"], h.deps)).toBe(1);
  expect(lastJson(h)).toMatchObject({ error: { code: "item-not-valid" } });
  expect(
    await run(
      [
        "item",
        "edit",
        done.identifier,
        "x",
        "--file",
        "/tmp/memory.md",
        "--json",
      ],
      h.deps,
    ),
  ).toBe(2);
  expect(
    await run(
      ["item", "edit", done.identifier, "--file", "/tmp/none.md", "--json"],
      h.deps,
    ),
  ).toBe(2);
  expect(lastJson(h)).toMatchObject({ error: { code: "file-unreadable" } });
  await revoke(stored(h));
});

test("kp item edit in a topic with readers names them and needs --release without a terminal, and a stored item's new version is released", async () => {
  const { h } = await ownerWithContact({ interactive: false });
  expect(
    await run(
      ["share", "add", "food", "--contact", "amelia", "--every-role", "--json"],
      h.deps,
    ),
  ).toBe(0);
  // Stored: in a topic with a reader, never released.
  const id = await itemIn(h, "food", { sensitivity: "low" });

  expect(await run(["item", "edit", id, "New.", "--json"], h.deps)).toBe(2);
  expect(lastJson(h)).toMatchObject({
    error: { code: "decision-needed", topic: "food", readers: ["amelia"] },
  });
  expect((await listed(h)).map((i) => i.content)).toEqual(["An allergy."]);

  // --release alone names no reader the person saw: refused (ADR-0070).
  expect(
    await run(["item", "edit", id, "New.", "--release", "--json"], h.deps),
  ).toBe(2);
  expect(lastJson(h)).toMatchObject({ error: { code: "usage" } });
  expect((await listed(h)).map((i) => i.content)).toEqual(["An allergy."]);

  // Released only to the readers named: another set is asked again.
  expect(
    await run(
      ["item", "edit", id, "New.", "--release", "--reader", "bob", "--json"],
      h.deps,
    ),
  ).toBe(2);
  expect(lastJson(h)).toMatchObject({
    error: { code: "decision-needed", readers: ["amelia"] },
  });
  expect(
    await run(
      ["item", "edit", id, "New.", "--release", "--reader", "amelia", "--json"],
      h.deps,
    ),
  ).toBe(0);
  expect(lastJson(h)).toMatchObject({ status: "edited", state: "released" });
  expect((await listed(h)).map((i) => [i.content, i.state])).toEqual([
    ["New.", "released"],
  ]);

  // No more than remember takes.
  const current = (await listed(h))[0]?.identifier ?? "";
  expect(
    await run(
      ["item", "edit", current, "x".repeat(8001), "--release", "--json"],
      h.deps,
    ),
  ).toBe(2);
  expect(lastJson(h)).toMatchObject({ error: { code: "content-too-long" } });
  await revoke(stored(h));
});

test("POST /api/command releases an edit only to the readers the page named", async () => {
  const { h } = await ownerWithContact({ interactive: false });
  expect(
    await run(
      ["share", "add", "food", "--contact", "amelia", "--every-role", "--json"],
      h.deps,
    ),
  ).toBe(0);
  const id = await itemIn(h, "food", { sensitivity: "low" });
  await withApp(h, async (call) => {
    // A release that names no reader is refused, as on the command line.
    expect(
      await call("/api/command", {
        command: ["item", "edit"],
        args: { id, text: "New.", release: true },
      }),
    ).toMatchObject({ status: 400, body: { error: { code: "usage" } } });
    // The page was shown someone else: asked again, nothing saved.
    expect(
      await call("/api/command", {
        command: ["item", "edit"],
        args: { id, text: "New.", release: true, reader: ["bob"] },
      }),
    ).toMatchObject({
      status: 400,
      body: {
        error: { code: "decision-needed", topic: "food", readers: ["amelia"] },
      },
    });
    expect(
      await call("/api/command", {
        command: ["item", "edit"],
        args: { id, text: "New.", release: true, reader: ["amelia"] },
      }),
    ).toMatchObject({ status: 200, body: { state: "released" } });
  });
  expect((await listed(h)).map((i) => i.content)).toEqual(["New."]);
  await revoke(stored(h));
});

test("kp item edit in a topic that lost its readers writes the new version without the release", async () => {
  const { h } = await ownerWithContact({ interactive: false });
  expect(
    await run(
      ["share", "add", "food", "--contact", "amelia", "--every-role", "--json"],
      h.deps,
    ),
  ).toBe(0);
  const id = await itemIn(h, "food", { sensitivity: "low" });
  expect(
    await run(
      ["item", "edit", id, "New.", "--release", "--reader", "amelia", "--json"],
      h.deps,
    ),
  ).toBe(0);
  expect(lastJson(h)).toMatchObject({ state: "released" });
  const released = (await listed(h))[0]?.identifier ?? "";
  expect(
    await run(
      ["share", "remove", "food", "--contact", "amelia", "--json"],
      h.deps,
    ),
  ).toBe(0);

  // Nobody reads the topic and nobody was asked: the release was a yes
  // to the readers of then, so the review before the next first reader
  // asks about the new text (ADR-0070).
  expect(
    await run(["item", "edit", released, "Newer.", "--json"], h.deps),
  ).toBe(0);
  expect(lastJson(h)).toMatchObject({ status: "edited", state: "stored" });
  expect((await listed(h)).map((i) => [i.content, i.state])).toEqual([
    ["Newer.", "stored"],
  ]);
  await revoke(stored(h));
});

test("kp item assign-topic --move-if-unread moves an item into a topic nobody reads and leaves it waiting where somebody does, in the app too", async () => {
  const { h } = await ownerWithContact({ interactive: false });
  const bare = () =>
    itemIn(h, "private", {
      sensitivity: "low",
      confirmation: "waiting",
      fields: { topic: undefined },
    });
  const state = async (identifier: string) =>
    (await listed(h)).find((i) => i.identifier === identifier);

  // Nobody reads work: moved at once, not marked released.
  const first = await bare();
  expect(
    await run(
      ["item", "assign-topic", first, "work", "--move-if-unread", "--json"],
      h.deps,
    ),
  ).toBe(0);
  expect(lastJson(h)).toEqual({
    status: "released",
    identifier: first,
    topic: "work",
    marked: false,
  });
  expect(await state(first)).toMatchObject({ topic: "work", state: "stored" });

  // Somebody reads food: the item waits for the owner's decision.
  expect(
    await run(
      ["share", "add", "food", "--contact", "amelia", "--every-role", "--json"],
      h.deps,
    ),
  ).toBe(0);
  const second = await bare();
  expect(
    await run(
      ["item", "assign-topic", second, "food", "--move-if-unread", "--json"],
      h.deps,
    ),
  ).toBe(0);
  expect(lastJson(h)).toEqual({
    status: "assigned",
    identifier: second,
    topic: "food",
  });
  expect(await state(second)).toMatchObject({
    topic: "food",
    state: "waiting",
  });

  // The app runs the same command with the same argument.
  const third = await bare();
  const fourth = await bare();
  await withApp(h, async (call) => {
    expect(
      await call("/api/command", {
        command: ["item", "assign-topic"],
        args: { id: third, topic: "work", "move-if-unread": true },
      }),
    ).toEqual({
      status: 200,
      body: {
        status: "released",
        identifier: third,
        topic: "work",
        marked: false,
      },
    });
    expect(
      await call("/api/command", {
        command: ["item", "assign-topic"],
        args: { id: fourth, topic: "food", "move-if-unread": true },
      }),
    ).toEqual({
      status: 200,
      body: { status: "assigned", identifier: fourth, topic: "food" },
    });
  });
  await revoke(stored(h));
});

test("kp item edit of a waiting new version keeps the version it replaces", async () => {
  const h = await ownerWithPod({ interactive: false });
  const first = await itemIn(h, "food", { sensitivity: "low" });
  // A new version of `first` that waits in private.
  const waiting = await itemIn(h, "private", {
    sensitivity: "high",
    confirmation: "waiting",
    fields: { supersedes: first, content: "Changed." },
  });
  expect(
    await run(["item", "edit", waiting, "Changed again.", "--json"], h.deps),
  ).toBe(0);
  const done = lastJson(h) as { identifier: string };
  expect(await run(["item", "show", done.identifier, "--json"], h.deps)).toBe(
    0,
  );
  expect(lastJson(h)).toMatchObject({
    item: { supersedes: first, confirmation: "waiting" },
  });
  await revoke(stored(h));
});

test("kp item delete deletes an item for good with its earlier versions, or withdraws them, after a confirmation", async () => {
  const h = await ownerWithPod({ interactive: false });
  const old = await itemIn(h, "food", { sensitivity: "low" });
  const current = await itemIn(h, "food", {
    sensitivity: "low",
    fields: { supersedes: old, content: "Newer." },
  });

  // Without a terminal it needs the identifier repeated.
  expect(await run(["item", "delete", current, "--json"], h.deps)).toBe(2);
  expect(lastJson(h)).toMatchObject({
    error: { code: "flag-missing", flag: "--confirm-delete" },
  });
  expect(
    await run(
      ["item", "delete", current, "--confirm-delete", old, "--json"],
      h.deps,
    ),
  ).toBe(2);
  expect((await listed(h)).map((i) => i.identifier)).toEqual([current]);

  expect(
    await run(
      [
        "item",
        "delete",
        current,
        "--keep-earlier",
        "--confirm-delete",
        current,
        "--json",
      ],
      h.deps,
    ),
  ).toBe(0);
  expect(lastJson(h)).toEqual({
    status: "deleted",
    identifier: current,
    deleted: [current],
    withdrawn: [old],
  });
  expect(await listed(h)).toEqual([]);
  expect(await run(["item", "show", current, "--json"], h.deps)).toBe(1);

  // In a terminal it asks; by default the earlier versions go too.
  const first = await itemIn(h, "food", { sensitivity: "low" });
  const second = await itemIn(h, "food", {
    sensitivity: "low",
    fields: { supersedes: first },
  });
  h.deps.interactive = true;
  h.answers.push("n");
  expect(await run(["item", "delete", second, "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({ status: "not-deleted", identifier: second });
  h.answers.push("y");
  expect(await run(["item", "delete", second, "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({
    deleted: [first, second],
    withdrawn: [],
  });
  expect(h.asked.at(-1)).toContain("cannot be undone");
  for (const id of [first, second]) {
    expect(await run(["item", "show", id, "--json"], h.deps)).toBe(1);
  }

  // An invalid item can be deleted too.
  const broken = `urn:uuid:${crypto.randomUUID()}`;
  await documentIn(
    h,
    `memory/food/${itemFileName(broken)}`,
    `{"identifier":"${broken}"}`,
  );
  h.answers.push("y");
  expect(await run(["item", "delete", broken, "--json"], h.deps)).toBe(0);
  expect(await run(["item", "list", "--invalid", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({ invalid: [] });
  await revoke(stored(h));
});

test("kp item delete never takes along an item that is still valid", async () => {
  const h = await ownerWithPod({ interactive: false });
  const first = await itemIn(h, "food", { sensitivity: "low" });
  const valid = await itemIn(h, "food", {
    sensitivity: "low",
    fields: { supersedes: first },
  });
  const remove = async (id: string, ...flags: string[]) => {
    expect(
      await run(
        ["item", "delete", id, "--confirm-delete", id, "--json", ...flags],
        h.deps,
      ),
    ).toBe(0);
    return lastJson(h);
  };

  // A new version that waits replaces nothing yet; the draft of it
  // before, withdrawn by an edit, goes too.
  const draft = await itemIn(h, "private", {
    sensitivity: "high",
    confirmation: "waiting",
    fields: { invalidatedAt: "2026-12-02T10:00:00Z" },
  });
  const waiting = await itemIn(h, "private", {
    sensitivity: "high",
    confirmation: "waiting",
    fields: { supersedes: [valid, draft] },
  });
  expect(await remove(waiting)).toMatchObject({ deleted: [draft, waiting] });

  // One the owner withdrew no longer replaces it either.
  const withdrawn = await itemIn(h, "food", {
    sensitivity: "low",
    fields: { supersedes: valid, invalidatedAt: "2026-12-02T10:00:00Z" },
  });
  expect(await remove(withdrawn, "--keep-earlier")).toMatchObject({
    deleted: [withdrawn],
    withdrawn: [],
  });

  expect((await listed(h)).map((i) => i.identifier)).toEqual([valid]);
  expect(await run(["item", "show", first, "--json"], h.deps)).toBe(0);

  // Nor what only another item replaced: `first` is the history of the
  // valid one, not of a draft that names it too.
  const late = await itemIn(h, "private", {
    sensitivity: "high",
    confirmation: "waiting",
    fields: { supersedes: first },
  });
  expect(await remove(late)).toMatchObject({ deleted: [late] });
  expect(await run(["item", "show", first, "--json"], h.deps)).toBe(0);
  await revoke(stored(h));
});

test("an item that replaces several keeps them all when shown, edited and deleted (ADR-0084)", async () => {
  const h = await ownerWithPod({ interactive: false });
  const oldest = await itemIn(h, "food", { sensitivity: "low" });
  const bern = await itemIn(h, "food", {
    sensitivity: "low",
    fields: { supersedes: oldest },
  });
  // Both name `oldest`, which is listed and deleted once.
  const basel = await itemIn(h, "food", {
    sensitivity: "low",
    fields: { supersedes: oldest },
  });
  const zurich = await itemIn(h, "food", {
    sensitivity: "low",
    fields: { supersedes: [bern, basel] },
  });
  expect((await listed(h)).map((i) => i.identifier)).toEqual([zurich]);

  expect(await run(["item", "show", zurich, "--json"], h.deps)).toBe(0);
  expect(
    (lastJson(h) as { versions: { identifier: string }[] }).versions.map(
      (v) => v.identifier,
    ),
  ).toEqual([oldest, bern, basel, zurich]);
  expect(await run(["item", "show", basel, "--json"], h.deps)).toBe(0);
  expect(
    (lastJson(h) as { versions: { identifier: string }[] }).versions.map(
      (v) => v.identifier,
    ),
  ).toEqual([oldest, basel, zurich]);

  // An edit of one that waits keeps every item it replaces.
  const waiting = await itemIn(h, "private", {
    sensitivity: "high",
    confirmation: "waiting",
    fields: { supersedes: [bern, basel], content: "Changed." },
  });
  expect(
    await run(["item", "edit", waiting, "Changed again.", "--json"], h.deps),
  ).toBe(0);
  const { identifier: edited } = lastJson(h) as { identifier: string };
  expect(await run(["item", "show", edited, "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({ item: { supersedes: [bern, basel] } });

  expect(
    await run(
      ["item", "delete", zurich, "--confirm-delete", zurich, "--json"],
      h.deps,
    ),
  ).toBe(0);
  expect(lastJson(h)).toMatchObject({
    deleted: [oldest, bern, basel, zurich],
    withdrawn: [],
  });
  await revoke(stored(h));
});

test("the app offers item move, assign-topic, withdraw and delete, with the results of the command line", async () => {
  const h = await ownerWithPod({ interactive: false });
  const id = await itemIn(h, "food", { sensitivity: "low" });
  await withApp(h, async (call) => {
    expect(
      await call("/api/command", {
        command: ["item", "move"],
        args: { id, topic: "work" },
      }),
    ).toEqual({
      status: 200,
      body: { status: "moved", identifier: id, topic: "work", state: "stored" },
    });
    expect(
      await call("/api/command", {
        command: ["item", "withdraw"],
        args: { id },
      }),
    ).toEqual({ status: 200, body: { status: "withdrawn", identifier: id } });
    expect(
      (
        await call("/api/command", {
          command: ["item", "delete"],
          args: { id },
        })
      ).body,
    ).toMatchObject({ error: { code: "flag-missing" } });
    expect(
      await call("/api/command", {
        command: ["item", "delete"],
        args: { id, "confirm-delete": id },
      }),
    ).toEqual({
      status: 200,
      body: { status: "deleted", identifier: id, deleted: [id], withdrawn: [] },
    });
    expect(
      (
        await call("/api/command", {
          command: ["item", "assign-topic"],
          args: { id, topic: "work" },
        })
      ).body,
    ).toMatchObject({ error: { code: "item-not-found" } });
  });
  await revoke(stored(h));
});

// A document of the owner's Pod as text, or its status in brackets.
async function textOf(h: Harness, path: string): Promise<string> {
  const session = await signInWith(stored(h), "the test");
  try {
    const response = await session.fetch(`${kpOf(h)}${path}`);
    return response.ok ? await response.text() : `(${response.status})`;
  } finally {
    await session.close();
  }
}

async function turtleIn(
  h: Harness,
  path: string,
  body: string,
  type = "text/turtle",
) {
  const session = await signInWith(stored(h), "the test");
  try {
    const response = await session.fetch(`${kpOf(h)}${path}`, {
      method: "PUT",
      headers: { "content-type": type },
      body,
    });
    await response.body?.cancel();
    expect(response.ok).toBe(true);
  } finally {
    await session.close();
  }
}

async function topicsOf(h: Harness): Promise<{ identifier: string }[]> {
  expect(await run(["topic", "list", "--json"], h.deps)).toBe(0);
  return (lastJson(h) as { topics: { identifier: string }[] }).topics;
}

test("kp topic add creates the container, then the entry; refuses a taken name and one that is no identifier", async () => {
  const h = await ownerWithPod({ interactive: false });
  expect(
    await run(
      ["topic", "add", "garden", "--label", "My garden", "--json"],
      h.deps,
    ),
  ).toBe(0);
  expect(lastJson(h)).toEqual({
    status: "added",
    topic: "garden",
    label: "My garden",
  });
  expect((await topicsOf(h)).find((t) => t.identifier === "garden")).toEqual(
    expect.objectContaining({ label: "My garden", items: 0 }),
  );
  expect(await textOf(h, "memory/garden/")).not.toMatch(/^\(/);
  // An item can go there now.
  const id = await itemIn(h, "food", { sensitivity: "low" });
  expect(await run(["item", "move", id, "garden"], h.deps)).toBe(0);

  expect(await run(["topic", "add", "garden", "--json"], h.deps)).toBe(1);
  expect(lastJson(h)).toMatchObject({ error: { code: "topic-exists" } });
  expect(await run(["topic", "add", "Garden"], h.deps)).toBe(2);
  expect(await run(["topic", "add", "private"], h.deps)).toBe(2);
  await revoke(stored(h));
});

test("kp topic remove refuses a topic that holds items, withdrawn ones too, and removes an empty one in the order of ADR-0024", async () => {
  const h = await ownerWithPod({ interactive: false });
  const id = await itemIn(h, "health", {
    sensitivity: "low",
    fields: { topic: "health", invalidatedAt: "2026-11-30T10:00:00Z" },
  });
  expect(await run(["topic", "remove", "health", "--json"], h.deps)).toBe(1);
  expect(lastJson(h)).toMatchObject({
    error: {
      code: "topic-not-empty",
      message: expect.stringContaining("health holds 1 item") as unknown,
    },
  });
  expect(
    await run(["item", "delete", id, "--confirm-delete", id], h.deps),
  ).toBe(0);

  // health is in always_ask: it leaves privacy.md before the topic list.
  expect(await textOf(h, "settings/privacy.md")).toContain("- health");
  expect(await run(["topic", "remove", "health", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({ status: "removed", topic: "health" });
  expect(await textOf(h, "memory/health/")).toBe("(404)");
  expect(await textOf(h, "settings/privacy.md")).not.toContain("health");
  expect((await topicsOf(h)).map((t) => t.identifier)).not.toContain("health");
  // The rest of privacy.md is kept as it was.
  expect(await textOf(h, "settings/privacy.md")).toContain("## In general");

  expect(await run(["topic", "remove", "health", "--json"], h.deps)).toBe(1);
  expect(lastJson(h)).toMatchObject({ error: { code: "topic-unknown" } });
  await revoke(stored(h));
});

test("kp topic remove takes every grant of the topic out first, and its entry off the list of shared topics last", async () => {
  const { h } = await ownerWithContact({ interactive: false });
  expect(
    await run(
      ["share", "add", "hobbies", "--contact", "amelia", "--every-role"],
      h.deps,
    ),
  ).toBe(0);
  expect(await run(["topic", "remove", "hobbies", "--json"], h.deps)).toBe(0);
  expect(await run(["share", "list", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({ topics: [] });
  expect(await textOf(h, "owner/sharing.ttl")).not.toContain("hobbies");
  expect(await textOf(h, "settings/shared-topics.ttl")).not.toContain(
    "hobbies",
  );
  expect(await textOf(h, "memory/hobbies/")).toBe("(404)");
  // amelia reads nothing any more, so she can be removed.
  expect(await run(["contact", "remove", "amelia"], h.deps)).toBe(0);
  await revoke(stored(h));
});

test("kp contact remove refuses while the contact reads a topic, by the sharing record or by an ACL, then removes the entry and the contact", async () => {
  const { h, amelia } = await ownerWithContact({ interactive: false });
  expect(
    await run(
      [
        "contact",
        "add",
        amelia.webId,
        "--confirm-default-agent",
        amelia.agent,
        "--pod",
        amelia.pod,
      ],
      h.deps,
    ),
  ).toBe(0);
  expect(await textOf(h, "settings/sources.ttl")).toContain(amelia.pod);

  expect(
    await run(
      ["share", "add", "work", "--contact", "amelia", "--every-role"],
      h.deps,
    ),
  ).toBe(0);
  expect(await run(["contact", "remove", "amelia", "--json"], h.deps)).toBe(1);
  expect(lastJson(h)).toMatchObject({
    error: {
      code: "contact-in-use",
      message: expect.stringContaining("amelia reads work") as unknown,
    },
  });
  expect(
    await run(["share", "remove", "work", "--contact", "amelia"], h.deps),
  ).toBe(0);

  // A reader entered by hand in an ACL counts too.
  await turtleIn(
    h,
    "memory/food/.acl",
    `@prefix acl: <http://www.w3.org/ns/auth/acl#>.
<#owner> a acl:Authorization; acl:agent <${member.webId}>; acl:accessTo <./>; acl:default <./>; acl:mode acl:Read, acl:Write, acl:Control.
<#hand> a acl:Authorization; acl:agent <${amelia.agent}>; acl:accessTo <./>; acl:default <./>; acl:mode acl:Read.
`,
  );
  expect(await run(["contact", "remove", "amelia", "--json"], h.deps)).toBe(1);
  expect(lastJson(h)).toMatchObject({
    error: { code: "contact-in-use" },
  });
  await turtleIn(
    h,
    "memory/food/.acl",
    `@prefix acl: <http://www.w3.org/ns/auth/acl#>.
<#owner> a acl:Authorization; acl:agent <${member.webId}>; acl:accessTo <./>; acl:default <./>; acl:mode acl:Read, acl:Write, acl:Control.
`,
  );

  expect(await run(["contact", "remove", "amelia", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({ status: "removed", handle: "amelia" });
  expect(await textOf(h, "settings/sources.ttl")).not.toContain(amelia.pod);
  expect(await run(["contact", "list", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({ contacts: [] });

  expect(await run(["contact", "remove", "amelia", "--json"], h.deps)).toBe(1);
  expect(lastJson(h)).toMatchObject({ error: { code: "contact-unknown" } });
  await revoke(stored(h));
});

async function deleteIn(h: Harness, path: string) {
  const session = await signInWith(stored(h), "the test");
  try {
    const response = await session.fetch(`${kpOf(h)}${path}`, {
      method: "DELETE",
    });
    await response.body?.cancel();
    expect(response.ok).toBe(true);
  } finally {
    await session.close();
  }
}

test("kp topic rename moves the items into a new container, rewrites topic in private too, keeps their release and always_ask", async () => {
  const h = await ownerWithPod({ interactive: false });
  const released = await itemIn(h, "health", {
    sensitivity: "low",
    fields: { topic: "health", releasedAt: "2026-11-30T10:00:00Z" },
  });
  const waiting = await itemIn(h, "private", {
    sensitivity: "high",
    confirmation: "waiting",
    fields: { topic: "health" },
  });
  expect(
    await run(["topic", "rename", "health", "medical", "--json"], h.deps),
  ).toBe(0);
  expect(lastJson(h)).toEqual({
    status: "renamed",
    from: "health",
    to: "medical",
    tags: 0,
    privacyLines: 0,
    replaced: { tags: false, privacy: false },
  });
  const items = await listed(h);
  expect(items.find((i) => i.identifier === released)).toMatchObject({
    topic: "medical",
    state: "released",
  });
  expect(items.find((i) => i.identifier === waiting)).toMatchObject({
    topic: "medical",
    state: "waiting",
  });
  expect(await textOf(h, "memory/health/")).toBe("(404)");
  const privacy = await textOf(h, "settings/privacy.md");
  expect(privacy).toContain("- medical");
  expect(privacy).not.toContain("health");
  const topics = (await topicsOf(h)) as {
    identifier: string;
    renamed: boolean;
  }[];
  expect(topics.map((t) => t.identifier)).not.toContain("health");
  expect(topics.find((t) => t.identifier === "medical")).toMatchObject({
    renamed: false,
  });
  await revoke(stored(h));
});

test("kp topic rename refuses a topic with a grant not finished, a name taken and a topic it does not know", async () => {
  const { h } = await ownerWithContact({ interactive: false });
  await itemIn(h, "hobbies", {
    sensitivity: "high",
    fields: { topic: "hobbies" },
  });
  expect(
    await run(
      ["share", "add", "hobbies", "--contact", "amelia", "--every-role"],
      h.deps,
    ),
  ).toBe(2);
  const code = async (argv: string[]) => {
    expect(await run([...argv, "--json"], h.deps)).toBe(1);
    return (lastJson(h) as { error: { code: string; message: string } }).error;
  };
  expect(await code(["topic", "rename", "hobbies", "games"])).toEqual({
    code: "rename-grant-unfinished",
    message:
      "A change of who reads hobbies is not finished; complete it with kp share add, or take it back with kp share remove or kp share cancel, before renaming it.",
  });
  expect((await code(["topic", "rename", "food", "work"])).code).toBe(
    "topic-exists",
  );
  expect((await code(["topic", "rename", "nope", "games"])).code).toBe(
    "topic-unknown",
  );
  expect(await run(["topic", "rename", "food", "Food"], h.deps)).toBe(2);
  expect(await textOf(h, "settings/topics.ttl")).not.toContain("renamedTo");
  await revoke(stored(h));
});

test("a rename that stopped half-way exits 3, and the next command that changes access completes it forward", async () => {
  const h = await ownerWithPod({ interactive: false });
  const id = await itemIn(h, "food", { sensitivity: "low" });
  // Something that is no item stops the copy.
  await documentIn(h, "memory/food/sub/x.jsonld", "{}");
  expect(
    await run(["topic", "rename", "food", "meals", "--json"], h.deps),
  ).toBe(3);
  expect(lastJson(h)).toMatchObject({
    status: "stopped",
    from: "food",
    to: "meals",
  });
  expect(await textOf(h, "settings/topics.ttl")).toContain("renamedTo");
  // While it is pending, the old name is no target.
  const other = await itemIn(h, "work", {
    sensitivity: "low",
    fields: { topic: "work" },
  });
  expect(await run(["item", "move", other, "food", "--json"], h.deps)).toBe(1);
  expect(lastJson(h)).toMatchObject({ error: { code: "topic-unknown" } });

  await deleteIn(h, "memory/food/sub/x.jsonld");
  await deleteIn(h, "memory/food/sub/");
  expect(await run(["topic", "add", "spare"], h.deps)).toBe(0);
  expect(await run(["topic", "remove", "spare"], h.deps)).toBe(0);
  expect(h.err.join("\n")).toContain("Completed the rename of food to meals");
  expect((await listed(h)).find((i) => i.identifier === id)).toMatchObject({
    topic: "meals",
  });
  expect(await textOf(h, "memory/food/")).toBe("(404)");
  expect(await textOf(h, "settings/topics.ttl")).not.toContain("renamedTo");
  expect((await topicsOf(h)).map((t) => t.identifier)).not.toContain("food");
  await revoke(stored(h));
});

test("kp topic rename reports the tags and lines of privacy.md that keep the old name, and replaces them after a yes each", async () => {
  const h = await ownerWithPod({ interactive: false });
  const food = await itemIn(h, "food", {
    sensitivity: "low",
    fields: { tags: ["food", "nuts"] },
  });
  const work = await itemIn(h, "work", {
    sensitivity: "low",
    fields: { topic: "work", tags: ["work"] },
  });
  const privacy = (await textOf(h, "settings/privacy.md")).replace(
    "## In general",
    "Share food with family; seafood is fine.\n\n## In general",
  );
  await turtleIn(h, "settings/privacy.md", privacy, "text/markdown");
  const tagsOf = async (id: string) => {
    expect(await run(["item", "show", id, "--json"], h.deps)).toBe(0);
    return (lastJson(h) as { item: { tags: string[] } }).item.tags;
  };

  // Without a terminal: only reported.
  expect(await run(["topic", "rename", "work", "jobs", "--json"], h.deps)).toBe(
    0,
  );
  // The template's comment under Contexts names work.
  expect(lastJson(h)).toMatchObject({ tags: 1, privacyLines: 1 });
  expect(h.err.join("\n")).toContain("1 tag and 1 line");
  expect(await tagsOf(work)).toEqual(["work"]);

  // In a terminal: one yes for the tags, one for privacy.md.
  h.deps.interactive = true;
  h.answers.push("y", "y");
  expect(
    await run(["topic", "rename", "food", "meals", "--json"], h.deps),
  ).toBe(0);
  expect(lastJson(h)).toMatchObject({
    tags: 1,
    privacyLines: 1,
    replaced: { tags: true, privacy: true },
  });
  expect(h.asked.slice(-2).join("\n")).toMatch(
    /1 tag.*food.*meals.*\n.*privacy\.md/s,
  );
  expect(await tagsOf(food)).toEqual(["meals", "nuts"]);
  expect(await textOf(h, "settings/privacy.md")).toContain(
    "Share meals with family; seafood is fine.",
  );
  await revoke(stored(h));
});

test("the app offers topic add, rename and remove and contact remove, with the results of the command line", async () => {
  const { h } = await ownerWithContact({ interactive: false });
  await withApp(h, async (call) => {
    expect(
      await call("/api/command", {
        command: ["topic", "add"],
        args: { id: "garden", label: "Garden" },
      }),
    ).toEqual({
      status: 200,
      body: { status: "added", topic: "garden", label: "Garden" },
    });
    expect(
      await call("/api/command", {
        command: ["topic", "rename"],
        args: { old: "garden", new: "yard" },
      }),
    ).toEqual({
      status: 200,
      body: {
        status: "renamed",
        from: "garden",
        to: "yard",
        tags: 0,
        privacyLines: 0,
        replaced: { tags: false, privacy: false },
      },
    });
    expect(
      await call("/api/command", {
        command: ["topic", "remove"],
        args: { id: "yard" },
      }),
    ).toEqual({ status: 200, body: { status: "removed", topic: "yard" } });
    expect(
      await call("/api/command", {
        command: ["contact", "remove"],
        args: { handle: "amelia" },
      }),
    ).toEqual({ status: 200, body: { status: "removed", handle: "amelia" } });
  });
  await revoke(stored(h));
});

test("while a rename is pending, a reader removed from one name leaves both, and no reader is added", async () => {
  const { h, amelia } = await ownerWithContact({ interactive: false });
  // A reader entered by hand; the rename copies the ACL, then stops.
  await turtleIn(
    h,
    "memory/food/.acl",
    `@prefix acl: <http://www.w3.org/ns/auth/acl#>.
<#owner> a acl:Authorization; acl:agent <${member.webId}>; acl:accessTo <./>; acl:default <./>; acl:mode acl:Read, acl:Write, acl:Control.
<#hand> a acl:Authorization; acl:agent <${amelia.agent}>; acl:accessTo <./>; acl:default <./>; acl:mode acl:Read.
`,
  );
  await documentIn(h, "memory/food/sub/x.jsonld", "{}");
  expect(await run(["topic", "rename", "food", "meals"], h.deps)).toBe(3);
  expect(await aclOf(h, "meals")).toContain(amelia.agent);

  expect(
    await run(["share", "remove", "food", "--contact", "amelia"], h.deps),
  ).toBe(0);
  expect(await aclOf(h, "food")).not.toContain(amelia.agent);
  expect(await aclOf(h, "meals")).not.toContain(amelia.agent);

  for (const argv of [
    ["share", "add", "meals", "--contact", "amelia", "--every-role"],
    ["share", "add", "food", "--contact", "amelia", "--every-role"],
    ["topic", "remove", "meals"],
    ["topic", "rename", "meals", "dishes"],
  ]) {
    expect(await run([...argv, "--json"], h.deps), argv.join(" ")).toBe(1);
    expect(lastJson(h)).toMatchObject({ error: { code: "rename-pending" } });
  }
  await revoke(stored(h));
});

test("kp privacy show prints privacy.md; with --json its version and what is wrong with it", async () => {
  const h = await ownerWithPod({ interactive: false });
  expect(await run(["privacy", "show"], h.deps)).toBe(0);
  expect(h.out.join("\n")).toContain("confidence_threshold: 0.7");
  expect(h.out.join("\n")).toContain("## In general");
  expect(await run(["privacy", "show", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({
    content: expect.stringContaining("## My data") as unknown,
    version: expect.any(String) as unknown,
    valid: true,
  });

  const broken = (await textOf(h, "settings/privacy.md")).replace(
    "confidence_threshold: 0.7",
    "confidence_threshold: 0,7",
  );
  await turtleIn(h, "settings/privacy.md", broken, "text/markdown");
  expect(await run(["privacy", "show", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toMatchObject({
    valid: false,
    problem: {
      line: 2,
      message: expect.stringContaining("confidence_threshold") as unknown,
    },
  });
  await revoke(stored(h));
});

test("kp privacy ask add and remove change always_ask, and threshold the number; refuse what is not valid", async () => {
  const h = await ownerWithPod({ interactive: false });
  expect(await run(["privacy", "ask", "add", "food", "--json"], h.deps)).toBe(
    0,
  );
  expect(lastJson(h)).toEqual({
    status: "added",
    topic: "food",
    alwaysAsk: ["health", "finances", "personal", "food"],
  });
  expect(await run(["privacy", "ask", "add", "food", "--json"], h.deps)).toBe(
    0,
  );
  expect(lastJson(h)).toMatchObject({ status: "unchanged" });
  expect(
    await run(["privacy", "ask", "remove", "health", "--json"], h.deps),
  ).toBe(0);
  expect(lastJson(h)).toMatchObject({
    status: "removed",
    alwaysAsk: ["finances", "personal", "food"],
  });
  const text = await textOf(h, "settings/privacy.md");
  expect(text).toContain("  - food");
  expect(text).not.toContain("- health");
  expect(text).toContain("## In general");

  expect(await run(["privacy", "ask", "add", "nope", "--json"], h.deps)).toBe(
    1,
  );
  expect(lastJson(h)).toMatchObject({ error: { code: "topic-unknown" } });
  expect(await run(["privacy", "ask", "add", "Food"], h.deps)).toBe(2);

  expect(await run(["privacy", "threshold", "0.55", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({ status: "changed", threshold: 0.55 });
  expect(await textOf(h, "settings/privacy.md")).toContain(
    "confidence_threshold: 0.55",
  );
  for (const value of ["1", "0", "0,7", "abc", "-0.5", "1e-1"])
    expect(await run(["privacy", "threshold", value], h.deps), value).toBe(2);
  await revoke(stored(h));
});

test("kp privacy edit writes a valid file; an invalid one names the line and opens again with that text, and a no writes nothing", async () => {
  const h = await ownerWithPod({ interactive: false });
  expect(await run(["privacy", "edit"], h.deps)).toBe(2);

  h.deps.interactive = true;
  const original = await textOf(h, "settings/privacy.md");
  const opened: string[] = [];
  const edits: string[] = [];
  h.deps.editText = (text) => {
    opened.push(text);
    return Promise.resolve(edits.shift() ?? text);
  };
  const invalid = original.replace("0.7", "0,7");
  const valid = original.replace(
    "## People",
    "Nothing about my health.\n\n## People",
  );
  edits.push(invalid, valid);
  h.answers.push("y");
  expect(await run(["privacy", "edit", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({ status: "written" });
  expect(opened).toEqual([original, invalid]);
  expect(h.err.join("\n")).toMatch(/line 2: confidence_threshold/);
  expect(h.err.join("\n")).toContain("ADR-0010");
  expect(await textOf(h, "settings/privacy.md")).toBe(valid);

  // No change: nothing written.
  expect(await run(["privacy", "edit", "--json"], h.deps)).toBe(0);
  expect(lastJson(h)).toEqual({ status: "unchanged" });

  // Invalid, and no: nothing is written.
  edits.push(invalid);
  h.answers.push("n");
  expect(await run(["privacy", "edit", "--json"], h.deps)).toBe(1);
  expect(lastJson(h)).toMatchObject({
    error: { code: "privacy-invalid", line: 2 },
  });
  expect(await textOf(h, "settings/privacy.md")).toBe(valid);
  await revoke(stored(h));
});

test("the app offers privacy show, edit on the version shown, ask add and remove and threshold", async () => {
  const h = await ownerWithPod({ interactive: false });
  await withApp(h, async (call) => {
    const shown = (await call("/api/command", {
      command: ["privacy", "show"],
      args: {},
    })) as { status: number; body: { content: string; version: string } };
    expect(shown.status).toBe(200);
    const content = shown.body.content.replace(
      "## People",
      "No health data.\n\n## People",
    );
    expect(
      (
        await call("/api/command", {
          command: ["privacy", "edit"],
          args: {
            content: content.replace("0.7", "0,7"),
            version: shown.body.version,
          },
        })
      ).body,
    ).toMatchObject({ error: { code: "privacy-invalid", line: 2 } });
    expect(
      await call("/api/command", {
        command: ["privacy", "edit"],
        args: { content, version: shown.body.version },
      }),
    ).toEqual({ status: 200, body: { status: "written" } });
    // The version shown is no longer the file's.
    expect(
      (
        await call("/api/command", {
          command: ["privacy", "edit"],
          args: { content, version: shown.body.version },
        })
      ).body,
    ).toMatchObject({ error: { code: "changed-elsewhere" } });
    expect(
      (
        await call("/api/command", {
          command: ["privacy", "ask", "remove"],
          args: { topic: "health" },
        })
      ).body,
    ).toMatchObject({ status: "removed" });
    expect(
      (
        await call("/api/command", {
          command: ["privacy", "ask", "add"],
          args: { topic: "health" },
        })
      ).body,
    ).toMatchObject({ status: "added" });
    expect(
      await call("/api/command", {
        command: ["privacy", "threshold"],
        args: { value: "0.8" },
      }),
    ).toEqual({ status: 200, body: { status: "changed", threshold: 0.8 } });
  });
  await revoke(stored(h));
});
