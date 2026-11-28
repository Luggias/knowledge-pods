// The command line kp (specification 1.5): for now the person's sign-in
// and the setup of the Pod (task 2.0b). Everything it touches comes in
// as `Deps`, so that tests replace the keychain, the files and the
// person's answers. Prompts and progress go to standard error; with
// --json, standard output holds one JSON object and nothing else,
// except for --help (specification 1.5).
import { Command, CommanderError } from "commander";
import { podRootVerdict } from "./pod-check.js";
import {
  accountLogin,
  accountLogout,
  createClientCredentials,
  deleteClientCredentials,
  isOfMachine,
  listClientCredentials,
  ownerCredentialsName,
  issuerOrigin,
  readIssuer,
  setUpPod,
  type Account,
  type AccountFailure,
} from "@knowledge-pods/owner-tool";
import {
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
    // A user and password would be shown in messages, and fetch refuses
    // them; a Pod's root has neither query nor fragment. The value is
    // not named, since it may hold a password.
    if (
      parsed.username !== "" ||
      parsed.password !== "" ||
      // After normalising, `?` and `#` are only delimiters; the parser
      // reports an empty query or fragment as none but keeps the sign.
      (key === "pod" && (value.includes("?") || value.includes("#")))
    )
      throw new CliError(
        "start-value-invalid",
        key === "webid"
          ? "The WebID may not hold a user name or a password."
          : "The Pod may not hold a user name, a password, a query or a fragment.",
      );
    // readStartValues gives it as the URL parser writes it.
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
  // The login checks the Pod (step 6), so it needs the Pod start value;
  // one that is missing or cannot be used stops it before anything is
  // asked.
  startValue(values, "pod");
  const issuer = await issuerOf(deps, webId);

  if (manual) {
    // The server the secret goes to is named before it is asked.
    const id = await deps.ask(
      `Id of the client credentials at ${issuerOrigin(issuer)}: `,
      false,
    );
    const secret = await deps.ask("Secret of the client credentials: ", true);
    // Entered by hand, the address to delete them is not known. A sign-in
    // checks them before they replace an entry that may work; then they
    // are stored, as in the default way, before the Pod is checked.
    const credentials = { webId, issuer, id, secret, resource: "" };
    const session = await signInWith(credentials, "your input");
    try {
      await storeOwner(deps.keychain, credentials);
      await check(session, values);
    } finally {
      await session.close();
    }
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
// person owns (step 6; pod-check.ts). The sign-in is stored before, so
// a failure says so: after the start value is fixed, `kp init` works
// without a new login.
async function check(session: SignedIn, values: StartValues): Promise<void> {
  const pod = podRoot(startValue(values, "pod"));
  const kept =
    "Your sign-in is stored; check the WebID and the pod start values, then run kp init.";
  let response: Response;
  try {
    response = await session.fetch(pod, { method: "HEAD", redirect: "manual" });
  } catch {
    throw new CliError(
      "server-unreachable",
      `The server of ${pod} did not answer. ${kept}`,
    );
  }
  await response.body?.cancel();
  const verdict = podRootVerdict(
    response.status,
    response.headers.get("link"),
    response.headers.get("wac-allow"),
  );
  switch (verdict.status) {
    case "ok":
      return;
    case "pod-not-found":
      throw new CliError("pod-not-found", `There is no Pod at ${pod}. ${kept}`);
    case "pod-not-root":
      throw new CliError(
        "pod-not-root",
        `${pod} is a folder inside a Pod, not its root. ${kept}`,
      );
    case "pod-not-yours":
      throw new CliError(
        "pod-not-yours",
        `${pod} is not your Pod: you may not control it. ${kept}`,
      );
    case "login-check-failed":
      throw new CliError(
        "login-check-failed",
        `The Pod answered ${verdict.httpStatus} to the owner. ${kept}`,
      );
  }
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

// A usage error as the person can act on it, by the kind Commander
// gives; never with anything that was typed.
function usage(code: string): string {
  const help = "Run the command with --help to see what it takes.";
  switch (code) {
    case "commander.unknownOption":
      return `Unknown option. ${help}`;
    case "commander.excessArguments":
      return `Too many arguments. ${help}`;
    case "commander.unknownCommand":
      return "Unknown command. Run kp --help to see the commands.";
    default:
      return `The command line is not valid. ${help}`;
  }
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

  // Commander's own error messages repeat what was typed (an unknown
  // option with its value, extra arguments, an unknown command), and a
  // secret typed there by mistake must not reach the output, a CI log
  // for example. So they are not printed; `usage` below says what kind
  // of mistake it was and nothing of the input.
  const program = new Command("kp").exitOverride().configureOutput({
    writeOut: (text) => deps.out(text.trimEnd()),
    writeErr: (text) => deps.err(text.trimEnd()),
    outputError: () => {},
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
      const message = usage(error.code);
      if (argv.includes("--json"))
        deps.out(JSON.stringify({ error: { code: "usage", message } }));
      else deps.err(message);
      return 2;
    }
    throw error;
  }
  return exit;
}
