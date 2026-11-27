// The command line kp (specification 1.5): for now the person's sign-in
// and the setup of the Pod (task 2.0b), and the default agent (task
// 2.0c). Everything it touches comes in
// as `Deps`, so that tests replace the keychain, the files and the
// person's answers. Prompts and progress go to standard error; with
// --json, standard output holds one JSON object and nothing else.
import { Command, CommanderError } from "commander";
import {
  accountLogin,
  accountLogout,
  agentCredentialsName,
  agentWebId,
  createClientCredentials,
  defaultAgentsOf,
  enterAgent,
  isAgentSetOfMachine,
  linkWebId,
  nameDefaultAgent,
  writeAgentDocument,
  deleteClientCredentials,
  isOfMachine,
  listClientCredentials,
  ownerCredentialsName,
  issuerOrigin,
  printable,
  readIssuer,
  setUpPod,
  type Account,
  type AccountFailure,
} from "@knowledge-pods/owner-tool";
import {
  credentialsPath,
  deleteOwner,
  KeychainError,
  readOwner,
  readStartValues,
  signInAsOwner,
  SignInError,
  signInWith,
  StartValuesError,
  storeOwner,
  writeMachine,
  type Credentials,
  type Keychain,
  type SignedIn,
  type StartValues,
} from "@knowledge-pods/signin";

export interface Deps {
  env: Record<string, string | undefined>;
  platform: string;
  home: string;
  readFile: (path: string) => string | null;
  writeFile: (path: string, content: string) => void;
  keychain: Keychain;
  /** Asks the person one line; `hidden` for a password or a secret. */
  ask: (question: string, hidden: boolean) => Promise<string>;
  /** Standard output and standard error, one line each. */
  out: (text: string) => void;
  err: (text: string) => void;
  /** A fetch that is not signed in, for the profile and the account. */
  fetch: typeof fetch;
  randomUUID: () => string;
  /** An agent's credentials file, checked; null when there is none or it is broken. */
  readCredentials: (path: string) => Credentials | null;
  /** Writes an agent's credentials file readable by the user only (ADR-0023). */
  writeCredentials: (path: string, credentials: Credentials) => void;
  /** Signs in as the agent of a credentials file. */
  signInAgent: (path: string) => Promise<SignedIn>;
}

/** A failure the command line reports with its code (specification 1.5). */
class CliError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const startValue = (values: StartValues, key: "webid" | "pod"): string => {
  const value = values[key];
  if (value !== undefined) {
    // The profile names where the password and the secret go, and the
    // owner's token goes to the Pod: https, or http on this machine only,
    // as for the issuer (specification 1.3).
    const parsed = URL.canParse(value) ? new URL(value) : null;
    const local =
      parsed !== null &&
      ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
    if (
      parsed === null ||
      !(parsed.protocol === "https:" || (parsed.protocol === "http:" && local))
    )
      throw new CliError(
        "start-value-invalid",
        key === "webid"
          ? "The WebID must be an https address (http only on this machine)."
          : "The Pod must be an https address (http only on this machine).",
      );
    return value;
  }
  throw new CliError(
    "start-value-missing",
    key === "webid"
      ? "No WebID of the owner. Run `kp config set webid <WebID>` or set the variable."
      : "No Pod of the owner. Run `kp config set pod <URL>` or set the variable.",
  );
};

// The Pod's root as a container address; a start value without the
// final slash names the same root (as for the memory server).
function podRoot(pod: string): string {
  if (!URL.canParse(pod))
    throw new CliError("start-value-invalid", "The Pod is no URL.");
  const root = new URL(pod);
  if (!root.pathname.endsWith("/")) root.pathname += "/";
  return root.href;
}

// An account step that failed, as the person can act on it.
function accountError(failure: AccountFailure): CliError {
  switch (failure.status) {
    case "wrong-login":
      return new CliError(
        "login-refused",
        "The account refused the email and password. Check them and run the command again.",
      );
    case "foreign-address":
      return new CliError(
        "account-foreign-address",
        "The Solid server's account interface named an address on another server; nothing was sent there.",
      );
    case "unreachable":
      return new CliError(
        "server-unreachable",
        "The Solid server did not answer. Try again later.",
      );
    case "failed":
      return new CliError(
        "account-failed",
        `The Solid server's account interface answered ${failure.httpStatus}.`,
      );
  }
}

async function issuerOf(deps: Deps, webId: string): Promise<string> {
  const result = await readIssuer(deps.fetch, webId);
  if (result.status === "ok") {
    // Checked before anything is asked: the password and the secret go
    // there.
    try {
      issuerOrigin(result.issuer);
    } catch {
      throw new CliError(
        "issuer-unsafe",
        "The profile names an issuer that is no https address; the password and the secret would be sent there, so nothing was asked.",
      );
    }
    return result.issuer;
  }
  if (result.status === "no-issuer")
    throw new CliError(
      "no-issuer",
      `The profile of ${webId} names no single Solid-OIDC issuer (solid:oidcIssuer).`,
    );
  if (result.status === "profile-unreadable")
    throw new CliError(
      "profile-unreadable",
      `The profile of ${webId} could not be read (${result.httpStatus}); check the WebID in the start values.`,
    );
  throw accountError(result);
}

async function signInToAccount(deps: Deps, issuer: string): Promise<Account> {
  // Only the origin is shown: a path could hold characters that turn
  // the text around and make it read as another server.
  const email = await deps.ask(
    `Email of your account at ${issuerOrigin(issuer)}: `,
    false,
  );
  const password = await deps.ask("Password: ", true);
  const login = await accountLogin(deps.fetch, issuer, email, password);
  if (login.status !== "ok") throw accountError(login);
  return login.account;
}

// `kp owner login` (specification 1.5, steps 1 to 6).
async function login(deps: Deps, manual: boolean): Promise<object> {
  const values = readStartValues(deps);
  const webId = startValue(values, "webid");
  // A Pod that cannot be used stops the login before anything is asked.
  if (values.pod !== undefined) startValue(values, "pod");
  const issuer = await issuerOf(deps, webId);

  if (manual) {
    const id = await deps.ask("Id of the client credentials: ", false);
    const secret = await deps.ask("Secret of the client credentials: ", true);
    // Entered by hand, the address to delete them is not known. They are
    // checked before they replace an entry that may work.
    const credentials = { webId, issuer, id, secret, resource: "" };
    const session = await signInWith(credentials, "the credentials entered");
    try {
      await check(session, values);
    } finally {
      await session.close();
    }
    await storeOwner(deps.keychain, credentials);
    deps.err(`Signed in as ${webId}.`);
    return { webId };
  }
  // The machine is named before anything is created, so that a run
  // that stops later finds and deletes its own set (step 3).
  let machine = values.machine;
  if (machine === undefined) {
    machine = deps.randomUUID();
    writeMachine(deps, machine);
  }
  const account = await signInToAccount(deps, issuer);
  try {
    const listed = await listClientCredentials(deps.fetch, account);
    if (listed.status !== "ok") throw accountError(listed);
    for (const set of listed.sets.filter((set) =>
      isOfMachine(set.id, machine),
    )) {
      const deleted = await deleteClientCredentials(
        deps.fetch,
        account,
        set.resource,
      );
      if (deleted.status !== "ok") throw accountError(deleted);
    }
    const created = await createClientCredentials(
      deps.fetch,
      account,
      ownerCredentialsName(machine),
      webId,
    );
    if (created.status !== "ok") throw accountError(created);
    try {
      await storeOwner(deps.keychain, created.credentials);
    } catch (error) {
      // No set may remain whose secret is lost (step 5).
      await deleteClientCredentials(
        deps.fetch,
        account,
        created.credentials.resource,
      );
      throw error;
    }
  } finally {
    await accountLogout(deps.fetch, account);
  }

  // Step 6: sign in once from the keychain and check.
  const session = await signInAsOwner(deps.keychain, webId);
  try {
    await check(session, values);
  } finally {
    await session.close();
  }
  deps.err(`Signed in as ${webId}.`);
  return { webId };
}

// Checks, as the person, that the Pod start value names a Pod the
// person owns (step 6): its root answers 200, says it is a storage
// (`Link: <pim:Storage>; rel="type"`, Solid Protocol) and grants the
// person control (`WAC-Allow`, Web Access Control). A server that sends
// no WAC-Allow is judged by the first two alone.
async function check(session: SignedIn, values: StartValues): Promise<void> {
  if (values.pod === undefined) return;
  const pod = podRoot(startValue(values, "pod"));
  const response = await session.fetch(pod, {
    method: "HEAD",
    redirect: "manual",
  });
  await response.body?.cancel();
  if (response.status === 404)
    throw new CliError(
      "pod-not-found",
      `Signed in, but there is no Pod at ${pod}; check the pod start value.`,
    );
  if (response.status !== 200)
    throw new CliError(
      "login-check-failed",
      `Signed in, but the Pod answered ${response.status} to the owner; check the WebID and the Pod in the start values.`,
    );
  const types = [
    ...(response.headers.get("link") ?? "").matchAll(
      /<([^>]*)>\s*;\s*rel="?type"?/g,
    ),
  ].map((match) => match[1]);
  if (!types.includes("http://www.w3.org/ns/pim/space#Storage"))
    throw new CliError(
      "pod-not-root",
      `Signed in, but ${pod} is no Pod's root, only a folder; set the pod start value to the root of your Pod.`,
    );
  const allow = response.headers.get("wac-allow");
  const user = allow === null ? null : /user="([^"]*)"/.exec(allow)?.[1];
  if (user !== null && !(user ?? "").split(/\s+/).includes("control"))
    throw new CliError(
      "pod-not-yours",
      `Signed in, but ${pod} is not your Pod: you may not control it. Check the WebID and the Pod in the start values.`,
    );
}

// `kp owner logout [--revoke]`.
async function logout(deps: Deps, revoke: boolean): Promise<object> {
  const webId = startValue(readStartValues(deps), "webid");
  if (revoke) {
    const credentials = await readOwner(deps.keychain, webId);
    if (credentials === null)
      throw new CliError(
        "not-signed-in",
        "Not signed in as the owner; there are no credentials to revoke.",
      );
    if (credentials.resource === "")
      throw new CliError(
        "revoke-unavailable",
        "These credentials were entered by hand; delete them on your account page, then run `kp owner logout`.",
      );
    const account = await signInToAccount(deps, credentials.issuer);
    try {
      const deleted = await deleteClientCredentials(
        deps.fetch,
        account,
        credentials.resource,
      );
      // Already deleted, for example on the account page: revoked.
      const gone = deleted.status === "failed" && deleted.httpStatus === 404;
      if (deleted.status !== "ok" && !gone) throw accountError(deleted);
    } finally {
      await accountLogout(deps.fetch, account);
    }
  }
  const had = await deleteOwner(deps.keychain, webId);
  deps.err(had ? "Signed out." : "Not signed in; nothing to delete.");
  return { webId, revoked: revoke };
}

// The status of the agent's own read of memory/, the check of step 10.
async function memoryAnswers(session: SignedIn, kp: string): Promise<number> {
  const response = await session.fetch(`${kp}memory/`, {
    method: "HEAD",
    redirect: "manual",
  });
  await response.body?.cancel();
  return response.status;
}

// `kp agent add --default` (specification 1.3, "Creating an agent";
// task 2.0c). Steps 3 to 7 are skipped for a default agent whose file
// signs in and reads memory/ (Lukas, 2026-11-27); steps 8 to 10 always
// run, so that a run after a stop goes on where it stopped.
async function addDefaultAgent(deps: Deps): Promise<object> {
  const values = readStartValues(deps);
  const webId = startValue(values, "webid");
  const kp = `${podRoot(startValue(values, "pod"))}knowledge-pods/`;
  const agent = agentWebId(kp, "default");
  const path = credentialsPath(deps, "default");

  const existing = deps.readCredentials(path);
  let working = false;
  if (existing !== null && existing.webId === agent) {
    try {
      const session = await deps.signInAgent(path);
      try {
        working = (await memoryAnswers(session, kp)) === 200;
      } finally {
        await session.close();
      }
    } catch {
      // Not working: created again below.
    }
  }

  const person = await signInAsOwner(deps.keychain, webId);
  try {
    // Step 2: agents/ and its ACL come from kp init.
    const folder = await person.fetch(`${kp}agents/`, {
      method: "HEAD",
      redirect: "manual",
    });
    await folder.body?.cancel();
    if (folder.status === 404)
      throw new CliError(
        "pod-not-set-up",
        "No /knowledge-pods/ in this Pod. Run `kp init`.",
      );
    if (folder.status !== 200)
      throw new CliError(
        "agent-failed",
        `The Pod answered ${folder.status} for ${kp}agents/; check the WebID and the Pod in the start values.`,
      );
    // The profile names exactly one default agent (step 9): another one
    // stops the run before anything is written or asked.
    const named = await defaultAgentsOf(person.fetch, webId);
    if (!Array.isArray(named))
      throw new CliError(
        "profile-unreadable",
        `The profile of ${webId} could not be read (${named.status}).`,
      );
    const other = named.find((value) => value !== agent);
    if (other !== undefined)
      throw new CliError(
        "default-agent-exists",
        `Your profile names another default agent, ${printable(other)}; replace it with kp agent replace-default.`,
      );

    if (!working)
      await createDefaultAgent(deps, values, person, kp, agent, path, existing);

    // Step 8.
    const entered = await enterAgent(person.fetch, kp, agent);
    if (entered.status !== "entered")
      throw new CliError(
        "agent-rights-failed",
        entered.status === "agents-block-differs"
          ? `The #agents block of ${entered.at} grants other rights than specification 1.2; the agent was not entered there. Check that ACL, then run the command again.`
          : `The agent could not be entered in ${entered.at} (${entered.status}); run the command again.`,
      );
    // Step 9.
    const done = await nameDefaultAgent(person.fetch, webId, agent);
    if (done.status === "other-default")
      throw new CliError(
        "default-agent-exists",
        `Your profile names another default agent, ${printable(done.agent)}; replace it with kp agent replace-default.`,
      );
    if (done.status !== "named")
      throw new CliError(
        "agent-failed",
        `Your profile could not name the default agent (${done.status}).`,
      );
  } finally {
    await person.close();
  }

  // Step 10: only an agent that signs in and reads memory/ counts.
  const session = await deps.signInAgent(path);
  try {
    const status = await memoryAnswers(session, kp);
    if (status !== 200)
      throw new CliError(
        "agent-check-failed",
        `The agent signed in, but memory/ answered ${status}; run the command again.`,
      );
  } finally {
    await session.close();
  }
  deps.err(
    working
      ? `The default agent exists: ${agent}`
      : `Created agent default: ${agent}`,
  );
  return { webId: agent, created: !working };
}

// Steps 3 to 7: the document, the link, this machine's left-over sets,
// one new set and its file.
async function createDefaultAgent(
  deps: Deps,
  values: StartValues,
  person: SignedIn,
  kp: string,
  agent: string,
  path: string,
  existing: Credentials | null,
): Promise<void> {
  const webId = person.webId;
  const issuer = await issuerOf(deps, webId);
  let machine = values.machine;
  if (machine === undefined) {
    machine = deps.randomUUID();
    writeMachine(deps, machine);
  }
  // Step 3.
  const document = await writeAgentDocument(person.fetch, {
    kp,
    owner: webId,
    issuer,
  });
  if (document.status === "differs")
    throw new CliError(
      "agent-document-differs",
      `The agent document of ${agent} says something else than specification 1.3; check or delete it, then run the command again.`,
    );
  if (document.status !== "created" && document.status !== "existed")
    throw new CliError(
      "agent-failed",
      `The agent document of ${agent} could not be written (${document.status}).`,
    );

  // Steps 4 to 7, signed in to the account.
  const account = await signInToAccount(deps, issuer);
  try {
    const linked = await linkWebId(deps.fetch, account, agent);
    if (linked.status === "registration-token-required")
      throw new CliError(
        "registration-token-required",
        "This Solid server does not see the Pod as your account's own and asks for a registration token, which is never written; the agent cannot be created here.",
      );
    if (linked.status === "link-refused")
      throw new CliError(
        "link-refused",
        `The account refused to link ${agent}: ${linked.message}`,
      );
    if (linked.status !== "linked") throw accountError(linked);
    const listed = await listClientCredentials(deps.fetch, account);
    if (listed.status !== "ok") throw accountError(listed);
    for (const set of listed.sets) {
      if (!isAgentSetOfMachine(set.id, "default", machine)) continue;
      if (existing !== null && set.id === existing.id) continue;
      const deleted = await deleteClientCredentials(
        deps.fetch,
        account,
        set.resource,
      );
      if (deleted.status !== "ok") throw accountError(deleted);
    }
    const created = await createClientCredentials(
      deps.fetch,
      account,
      agentCredentialsName("default", machine),
      agent,
    );
    if (created.status !== "ok") throw accountError(created);
    try {
      deps.writeCredentials(path, created.credentials);
    } catch (error) {
      // No set may remain whose secret is lost (step 7).
      const deleted = await deleteClientCredentials(
        deps.fetch,
        account,
        created.credentials.resource,
      );
      const reason = error instanceof Error ? error.message : String(error);
      throw new CliError(
        "credentials-file-unwritable",
        deleted.status === "ok"
          ? `The credentials file ${path} could not be written (${reason}); the new credentials were deleted again.`
          : `The credentials file ${path} could not be written (${reason}), and the new credentials could not be deleted; the next run deletes them.`,
      );
    }
    // The set of a file that no longer signs in goes with it; if it cannot
    // be deleted, the person is told, since no later run knows its id.
    if (existing !== null && existing.resource !== "") {
      const gone = await deleteClientCredentials(
        deps.fetch,
        account,
        existing.resource,
      );
      if (gone.status !== "ok")
        deps.err(
          `Warning: the set of the old credentials file (${printable(existing.id)}) could not be deleted (${gone.status}); delete it on your account page.`,
        );
    }
  } finally {
    await accountLogout(deps.fetch, account);
  }
}

// `kp init`: the setup of task 2.0, signed in as the person.
async function init(deps: Deps): Promise<{ result: object; exit: number }> {
  const values = readStartValues(deps);
  const webId = startValue(values, "webid");
  const pod = podRoot(startValue(values, "pod"));
  const session = await signInAsOwner(deps.keychain, webId);
  try {
    // The owner is the WebID of this sign-in, never the start value
    // alone (Amelia's review of PR #160).
    const result = await setUpPod(session.fetch, {
      pod,
      owner: session.webId,
      classification: values.classification,
    });
    if (result.status === "stopped")
      throw new CliError(
        "setup-stopped",
        `Stopped at ${result.at} (${result.reason.status}); run kp init again once that is resolved.`,
      );
    deps.err(
      `Set up ${pod}knowledge-pods/: ${result.created.length} created, ${result.existed.length} existed.`,
    );
    if (result.aclDiffers.length > 0)
      deps.err(
        `These ACLs existed and differ from the layout, and were left unchanged: ${result.aclDiffers.join(", ")}.`,
      );
    if (result.listedWithoutFolder.length > 0)
      deps.err(
        `Topics in the list without their container: ${result.listedWithoutFolder.join(", ")}.`,
      );
    return { result, exit: 0 };
  } finally {
    await session.close();
  }
}

// The code and message of a failure; never a secret (the messages of
// the libraries name none).
function failure(error: unknown): { code: string; message: string } {
  if (error instanceof CliError || error instanceof SignInError)
    return { code: error.code, message: error.message };
  if (error instanceof KeychainError)
    return { code: error.code, message: error.message };
  if (error instanceof StartValuesError)
    return { code: "start-value-invalid", message: error.message };
  return {
    code: "failed",
    message: error instanceof Error ? error.message : String(error),
  };
}

/** Runs one command line; resolves its exit code (specification 1.5). */
export async function run(argv: string[], deps: Deps): Promise<number> {
  let exit = 0;
  let json = false;
  const report = (result: object) => {
    if (json) deps.out(JSON.stringify(result));
  };
  const action =
    (
      body: (options: Record<string, unknown>) => Promise<{
        result: object;
        exit: number;
      }>,
    ) =>
    async (options: Record<string, unknown>) => {
      json = options.json === true;
      try {
        const done = await body(options);
        report(done.result);
        exit = done.exit;
      } catch (error) {
        const { code, message } = failure(error);
        if (json) deps.out(JSON.stringify({ error: { code, message } }));
        else deps.err(message);
        exit = 1;
      }
    };

  const program = new Command("kp").exitOverride().configureOutput({
    writeOut: (text) => deps.out(text.trimEnd()),
    writeErr: (text) => deps.err(text.trimEnd()),
  });
  const owner = program
    .command("owner")
    .description("The person's sign-in for the owner commands");
  owner
    .command("login")
    .description(
      "Sign in as the owner and keep the credentials in the keychain",
    )
    .option("--manual", "enter the id and secret of credentials made by hand")
    .option("--json", "print one JSON object")
    .action(
      action(async (options) => ({
        result: await login(deps, options.manual === true),
        exit: 0,
      })),
    );
  owner
    .command("logout")
    .description("Delete the owner's credentials from the keychain")
    .option("--revoke", "delete them on the Solid server first")
    .option("--json", "print one JSON object")
    .action(
      action(async (options) => ({
        result: await logout(deps, options.revoke === true),
        exit: 0,
      })),
    );
  program
    .command("agent")
    .description("The owner's agents (specification 1.3)")
    .command("add")
    .description("Create the default agent")
    .requiredOption("--default", "the default agent (role agents come later)")
    .option("--json", "print one JSON object")
    .action(
      action(async () => ({ result: await addDefaultAgent(deps), exit: 0 })),
    );
  program
    .command("init")
    .description("Set up the Pod in the layout of specification 1.2")
    .option("--json", "print one JSON object")
    .action(action(() => init(deps)));

  try {
    await program.parseAsync(argv, { from: "user" });
  } catch (error) {
    if (error instanceof CommanderError) {
      // Help and version end with 0, every other parse error is a usage
      // error (exit 2), printed as JSON with --json.
      if (error.exitCode === 0) return 0;
      if (argv.includes("--json"))
        deps.out(
          JSON.stringify({ error: { code: "usage", message: error.message } }),
        );
      return 2;
    }
    throw error;
  }
  return exit;
}
