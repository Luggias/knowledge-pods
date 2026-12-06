// The command line kp (specification 1.5): for now the person's sign-in
// and the setup of the Pod (task 2.0b), and the default agent (task
// 2.0c). Everything it touches comes in
// as `Deps`, so that tests replace the keychain, the files and the
// person's answers. Prompts and progress go to standard error; with
// --json, standard output holds one JSON object and nothing else,
// except for --help (specification 1.5).
import { Command, CommanderError } from "commander";
import { podRootVerdict } from "./pod-check.js";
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
  addContact,
  addressBookPlace,
  completeStopped,
  contactOf,
  isOwnersTopic,
  keepPrivateById,
  releaseById,
  shareAdd,
  shareRemove,
  type Decision,
  type ReleasedItem,
  type ReviewItem,
  type SecondLook,
  type ShareStop,
  type StoppedDone,
  isHandle,
  proposeHandle,
  readAddressBook,
  readContactProfile,
  setClassification,
  setUpPod,
  type Account,
  type AccountFailure,
} from "@knowledge-pods/owner-tool";
import {
  checkAddress,
  checkStartValue,
  configFilePath,
  credentialsPath,
  describeStartValues,
  isStartValueKey,
  startValueVariable,
  writeStartValue,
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
  /**
   * Standard input is a terminal. Without one, an owner command that
   * needs a decision asks nothing and exits 2 (specification 1.5).
   */
  interactive: boolean;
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
    /** 1, or 2 for a usage error or a decision needed without a terminal. */
    readonly exit: 1 | 2 = 1,
    /** Further fields of the error object, such as `items`. */
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

const startValue = (values: StartValues, key: "webid" | "pod"): string => {
  const value = values[key];
  // The rule of the configuration file (signin, specification 1.5); its
  // StartValuesError is reported as start-value-invalid.
  if (value !== undefined) return checkAddress(key, value);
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
  // startValue has checked it with checkAddress.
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

// One sign-in to the account per command, made only when a step needs
// it: `kp setup` asks the email and password once for the owner's and
// the agent's credentials (specification 1.5). The command closes it,
// also when it stops.
interface AccountSession {
  get(issuer: string): Promise<Account>;
  close(): Promise<void>;
}

function accountSession(deps: Deps): AccountSession {
  let open: { issuer: string; account: Account } | null = null;
  return {
    async get(issuer) {
      if (open !== null) {
        // Owner and agent belong to one person, so one issuer; another
        // one would be a bug, not a second account to sign in to.
        if (open.issuer !== issuer)
          throw new Error("one account session serves one issuer");
        return open.account;
      }
      const account = await signInToAccount(deps, issuer);
      open = { issuer, account };
      return account;
    },
    async close() {
      if (open === null) return;
      const { account } = open;
      open = null;
      await accountLogout(deps.fetch, account);
    },
  };
}

// Runs a command with its own account session, closed at the end.
async function withAccount<T>(
  deps: Deps,
  body: (accounts: AccountSession) => Promise<T>,
): Promise<T> {
  const accounts = accountSession(deps);
  try {
    return await body(accounts);
  } finally {
    await accounts.close();
  }
}

// `kp owner login` (specification 1.5, steps 1 to 6).
async function login(
  deps: Deps,
  manual: boolean,
  accounts: AccountSession,
  next: "kp init" | "kp setup" = "kp init",
): Promise<object> {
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
      await check(session, values, next);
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
  const account = await accounts.get(issuer);
  const listed = await listClientCredentials(deps.fetch, account);
  if (listed.status !== "ok") throw accountError(listed);
  for (const set of listed.sets.filter((set) => isOfMachine(set.id, machine))) {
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

  // Step 6: sign in once from the keychain and check.
  const session = await signInAsOwner(deps.keychain, webId);
  try {
    await check(session, values, next);
  } finally {
    await session.close();
  }
  deps.err(`Signed in as ${webId}.`);
  return { webId };
}

// Checks, as the person, that the Pod start value names a Pod the
// person owns (step 6; pod-check.ts). The sign-in is stored before, so
// a failure says so: after the start value is fixed, the next command
// (`kp init`, or `kp setup` when it ran the check) works without a new
// login.
async function check(
  session: SignedIn,
  values: StartValues,
  next: "kp init" | "kp setup",
): Promise<void> {
  const pod = podRoot(startValue(values, "pod"));
  const kept = `Your sign-in is stored; check the WebID and the pod start values, then run ${next}.`;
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
async function addDefaultAgent(
  deps: Deps,
  accounts: AccountSession,
): Promise<{ webId: string; created: boolean }> {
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
      await createDefaultAgent(
        deps,
        values,
        person,
        kp,
        agent,
        path,
        existing,
        accounts,
      );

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
  accounts: AccountSession,
): Promise<void> {
  const webId = person.webId;
  // A file of another agent (after the start value `pod` changed): its
  // set belongs to that agent's account, so this run never deletes it
  // and says why the file is replaced (#173).
  const foreign = existing !== null && existing.webId !== agent;
  if (foreign)
    deps.err(
      `The credentials file ${path} belonged to another agent, ${printable(existing.webId)}; it is replaced.`,
    );
  const own = foreign ? null : existing;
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
  const account = await accounts.get(issuer);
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
    if (own !== null && set.id === own.id) continue;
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
  if (own !== null && own.resource !== "") {
    const gone = await deleteClientCredentials(
      deps.fetch,
      account,
      own.resource,
    );
    if (gone.status !== "ok")
      deps.err(
        `Warning: the set of the old credentials file (${printable(own.id)}) could not be deleted (${gone.status}); delete it on your account page.`,
      );
  }
}

// `kp setup` (task 2.0d; specification 1.5): the sign-in, the setup of
// the Pod and the default agent, each as its own command does it, with
// one account session for both sets of credentials.
async function setup(deps: Deps): Promise<{ result: object; exit: number }> {
  return withAccount(deps, async (accounts) => {
    const values = readStartValues(deps);
    const webId = startValue(values, "webid");
    startValue(values, "pod");
    // Step 1: skipped while the keychain entry signs in and the Pod
    // check passes. A new login runs only where it can help: no entry,
    // one that cannot be read, or credentials the server refuses or
    // that name another WebID. A server that does not answer or a clock
    // that is off would refuse the new credentials as well, and a Pod
    // check that fails is the owner's to fix; those stop the run.
    const renew = new Set([
      "not-signed-in",
      "credentials-invalid",
      "webid-mismatch",
    ]);
    let alreadySignedIn = false;
    let session: SignedIn | null = null;
    try {
      if ((await readOwner(deps.keychain, webId)) !== null)
        session = await signInAsOwner(deps.keychain, webId);
    } catch (error) {
      if (!(error instanceof SignInError)) throw error;
      // Said with how to go on from kp setup; a moved server or port of
      // the issuer is fixed by a new sign-in.
      if (!renew.has(error.code))
        throw new SignInError(
          error.code,
          `${error.message} Then run kp setup again; if the Solid server moved, run kp owner login first.`,
        );
    }
    if (session !== null) {
      try {
        await check(session, values, "kp setup");
        alreadySignedIn = true;
      } finally {
        await session.close();
      }
    }
    if (!alreadySignedIn) await login(deps, false, accounts, "kp setup");
    // Step 2.
    const pod = await init(deps, "kp setup");
    // Step 3.
    const agent = await addDefaultAgent(deps, accounts);
    return {
      result: {
        webId,
        signedInAnew: !alreadySignedIn,
        pod: pod.result,
        agent: agent.webId,
        agentCreated: agent.created,
      },
      exit: pod.exit,
    };
  });
}

// `kp init`: the setup of task 2.0, signed in as the person.
async function init(
  deps: Deps,
  next: "kp init" | "kp setup" = "kp init",
): Promise<{ result: object; exit: number }> {
  const values = readStartValues(deps);
  const webId = startValue(values, "webid");
  const pod = podRoot(startValue(values, "pod"));
  // The endpoint goes into the Pod: the rule of the start values, before
  // the sign-in, so that a refused one is start-value-invalid.
  if (values.classification.endpoint !== undefined)
    checkAddress("classification.endpoint", values.classification.endpoint);
  if (values.classification.model !== undefined)
    checkStartValue("classification.model", values.classification.model);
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
        `Stopped at ${result.at} (${result.reason.status}); run ${next} again once that is resolved.`,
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

// `kp contact add <webid>` (specification 1.5, "Contacts"; task 4.1):
// the profile and the default agent read without sign-in and checked
// both ways (specification 1.3), shown, and entered after the owner
// confirms; without a terminal, `--confirm-default-agent` names the
// agent the owner checked. Grants nothing.

const handleRule =
  "A handle has the characters of a topic: a small letter first, then small letters, digits and hyphens, at most 40.";

// A value in a command the owner may paste into a shell, quoted so that
// the shell reads it as one word.
const shellWord = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

// What a refusal of the Pod is called in the error table (specification
// 1.5): a server that did not answer, or any other failure.
const refusalCode = (status: string) =>
  status === "unreachable" ? "server-unreachable" : "failed";

// The address book's place exists, or the command stops before it asks
// or writes anything.
async function placeReady(fetchFn: typeof fetch, kp: string): Promise<void> {
  const place = await addressBookPlace(fetchFn, kp);
  if (place.status === "pod-not-set-up")
    throw new CliError(
      "pod-not-set-up",
      "No /knowledge-pods/ in this Pod. Run `kp init`.",
    );
  if (place.status !== "ok")
    throw new CliError(refusalCode(place.status), "The Pod cannot be read.");
}

async function contactAdd(
  deps: Deps,
  person: string,
  options: { handle?: string; confirmDefaultAgent?: string },
): Promise<{ result: object; exit: number }> {
  if (options.handle !== undefined && !isHandle(options.handle))
    throw new CliError("usage", handleRule, 2);
  const values = readStartValues(deps);
  const owner = startValue(values, "webid");
  const kp = `${podRoot(startValue(values, "pod"))}knowledge-pods/`;
  let profile: Awaited<ReturnType<typeof readContactProfile>>;
  try {
    profile = await readContactProfile(
      deps.fetch,
      checkAddress("webid", person),
    );
  } catch (error) {
    if (error instanceof TypeError || error instanceof StartValuesError)
      throw new CliError(
        "usage",
        "That is not a WebID kp reads: an https address (http only on this machine), without a character no IRI may hold.",
        2,
      );
    throw error;
  }
  if (profile.status === "contact-profile-unreadable")
    throw new CliError(
      profile.status,
      "The profile cannot be read as Turtle at that address.",
    );
  if (profile.status === "no-default-agent")
    throw new CliError(
      profile.status,
      "The profile names no default agent; the person creates one with kp agent add --default.",
    );
  if (profile.status === "default-agent-unclear")
    throw new CliError(
      profile.status,
      "The profile names more than one default agent, or one whose address is not accepted (https, or http on this machine, and no character a shell would read); nothing is guessed.",
    );
  if (profile.status === "agent-not-theirs")
    throw new CliError(
      profile.status,
      `The agent ${printable(profile.agent)} does not name this WebID as the person it acts for, so it is not theirs (specification 1.3).`,
    );
  // The agent given, written as the profile writes addresses (a scheme
  // or host in capitals is the same address).
  const confirmed =
    options.confirmDefaultAgent === undefined
      ? undefined
      : URL.canParse(options.confirmDefaultAgent)
        ? new URL(options.confirmDefaultAgent).href
        : options.confirmDefaultAgent;
  if (confirmed !== undefined && confirmed !== profile.defaultAgent)
    throw new CliError(
      "default-agent-mismatch",
      `The profile names ${printable(profile.defaultAgent)} as the default agent, not the one given.`,
    );

  const session = await signInAsOwner(deps.keychain, owner);
  try {
    // Before anything is asked: a Pod not set up gets no address book.
    await placeReady(session.fetch, kp);
    const book = await readAddressBook(session.fetch, kp);
    if (book.status === "invalid")
      throw new CliError(
        "address-book-invalid",
        "The address book is not in the form of specification 1.2; nothing is written.",
      );
    if (book.status !== "ok" && book.status !== "none")
      throw new CliError(
        refusalCode(book.status),
        "The address book cannot be read.",
      );
    const contacts = book.status === "ok" ? book.contacts : [];
    const known = contacts.find((c) => c.person === profile.person);
    if (known !== undefined && known.defaultAgent === profile.defaultAgent) {
      deps.err(
        `${known.handle} is a contact already${options.handle !== undefined && options.handle !== known.handle ? `; --handle ${options.handle} was not used` : ""}.`,
      );
      return { result: { status: "exists", handle: known.handle }, exit: 0 };
    }
    if (known !== undefined) {
      // A report, not an error (specification 1.5); replacing or removing
      // the old agent comes with part 2 of task 4.1.
      deps.err(
        `${known.handle}'s profile names another default agent; it gets nothing new until you confirm it, which comes with a later version of kp contact add.`,
      );
      return {
        result: { status: "default-agent-changed", handle: known.handle },
        exit: 0,
      };
    }

    deps.err(
      [
        profile.name ?? "(no name in the profile)",
        `WebID: ${printable(profile.person)}`,
        `Default agent: ${printable(profile.defaultAgent)} (its agent document names this WebID)`,
      ].join("\n"),
    );
    const proposed =
      options.handle ??
      proposeHandle(
        profile.name,
        contacts.map((c) => c.handle),
      );
    let handle = proposed;
    if (confirmed === undefined) {
      // The command on a line of its own, nothing after it, so that it
      // can be pasted as it stands.
      if (!deps.interactive)
        throw new CliError(
          "decision-needed",
          `Check the default agent, then run:\n  kp contact add ${shellWord(profile.person)} --confirm-default-agent ${shellWord(profile.defaultAgent)}${
            options.handle !== undefined
              ? ` --handle ${options.handle}`
              : proposed === null
                ? " --handle <handle>"
                : ""
          }`,
          2,
        );
      if (options.handle === undefined) {
        const typed = (
          await deps.ask(
            proposed === null ? "Handle: " : `Handle [${proposed}]: `,
            false,
          )
        ).trim();
        handle = typed === "" ? proposed : typed;
        if (handle !== null && !isHandle(handle))
          throw new CliError("usage", handleRule, 2);
      }
      if (handle !== null) {
        const yes = (
          await deps.ask(`Add ${handle} as a contact? [y/N] `, false)
        ).trim();
        if (!/^y(es)?$/i.test(yes)) {
          deps.err("Nothing was added.");
          return { result: { status: "not-added" }, exit: 0 };
        }
      }
    }
    // The agent given, and no handle from the name: asked where it can.
    if (handle === null && deps.interactive) {
      const typed = (await deps.ask("Handle: ", false)).trim();
      if (typed !== "" && !isHandle(typed))
        throw new CliError("usage", handleRule, 2);
      handle = typed === "" ? null : typed;
    }
    if (handle === null)
      throw new CliError(
        "usage",
        "No handle could be made from the name; give one with --handle.",
        2,
      );
    const entry = {
      handle,
      name: profile.name,
      person: profile.person,
      defaultAgent: profile.defaultAgent,
    };
    const added = await addContact(session.fetch, { kp, contact: entry });
    if (added.status === "added") {
      deps.err(`Added ${handle}.`);
      return { result: { status: "added", ...entry }, exit: 0 };
    }
    if (added.status === "exists") {
      deps.err(`${added.handle} is a contact already.`);
      return { result: { status: "exists", handle: added.handle }, exit: 0 };
    }
    if (added.status === "handle-taken")
      throw new CliError(
        "handle-taken",
        `Another contact has the handle ${added.handle}; give another with --handle.`,
      );
    if (added.status === "default-agent-changed") {
      deps.err(
        `${added.handle}'s profile names another default agent; it gets nothing new.`,
      );
      return {
        result: { status: "default-agent-changed", handle: added.handle },
        exit: 0,
      };
    }
    if (added.reason === "pod-not-set-up")
      throw new CliError(
        "pod-not-set-up",
        "The Pod is not set up for knowledge-pods. Run kp init first.",
      );
    if (added.reason === "address-book-invalid")
      throw new CliError(
        "address-book-invalid",
        "The address book is not in the form of specification 1.2; nothing is written.",
      );
    if (added.reason === "changed-elsewhere")
      throw new CliError(
        "changed-elsewhere",
        "Changed on another device; run the command again.",
      );
    if (added.reason === "not-confirmed")
      throw new CliError(
        "not-confirmed",
        "The address book may have been written but could not be read back; run kp contact list to see.",
      );
    throw new CliError(
      refusalCode(added.reason),
      `Nothing was added (${added.reason}); run kp contact add again.`,
    );
  } finally {
    await session.close();
  }
}

// `kp contact list`: handle, name, WebID and default agent of every
// contact (roles come after the prototype).
async function contactList(
  deps: Deps,
  json: boolean,
): Promise<{ result: object; exit: number }> {
  const values = readStartValues(deps);
  const webId = startValue(values, "webid");
  const kp = `${podRoot(startValue(values, "pod"))}knowledge-pods/`;
  const session = await signInAsOwner(deps.keychain, webId);
  try {
    await placeReady(session.fetch, kp);
    const book = await readAddressBook(session.fetch, kp);
    if (book.status === "invalid")
      throw new CliError(
        "address-book-invalid",
        "The address book is not in the form of specification 1.2.",
      );
    if (book.status !== "ok" && book.status !== "none")
      throw new CliError(
        refusalCode(book.status),
        "The address book cannot be read.",
      );
    const contacts = book.status === "ok" ? book.contacts : [];
    if (!json && contacts.length === 0) deps.err("No contacts.");
    if (!json)
      for (const c of contacts)
        deps.out(
          [c.handle, c.name ?? "-", c.person, c.defaultAgent ?? "-"]
            .map(printable)
            .join("  "),
        );
    return { result: { contacts }, exit: 0 };
  } finally {
    await session.close();
  }
}

// ------------------------------------------------- sharing (task 4.1)

// The stop reasons of the owner tool's sharing as codes of the Errors
// table (specification 1.5); a refusal of the Pod is a server that did
// not answer, or any other failure.
const sharingCodes = new Set([
  "shared-list-busy",
  "changed-elsewhere",
  "not-confirmed",
  "review-unfinished",
  "replacement-unfinished",
  "record-invalid",
  "record-missing",
  "list-invalid",
  "acl-invalid",
  "not-an-item",
  "target-exists",
  "review-changed",
  "individual-block-differs",
  "withdraw-failed",
  "removal-not-finished",
  "grant-invalid",
  "topic-unknown",
  "topic-folder-missing",
  "agent-of-another-grant",
  "no-version",
  "removes-owner",
]);

// The messages of the Errors table (specification 1.5) for the stops of
// sharing and items.
const stopMessages: Record<string, string> = {
  "record-invalid":
    "The sharing record is not in the form of specification 1.2; nothing is granted.",
  "record-missing":
    "The sharing record is missing while topics have readers; nothing is granted until it is put right.",
  "list-invalid":
    "The list of shared topics is not in the form of specification 1.2.",
  "acl-invalid":
    "An ACL the command needs (of a topic, or of memory/) cannot be read; nothing is written.",
  "not-an-item":
    "The topic holds something that is no item; nothing is granted until it is moved or deleted.",
  "target-exists":
    "Something else lies where the item would go; nothing is overwritten.",
  "review-changed":
    "The topic or the grant changed while the review asked; run kp share add again.",
  "individual-block-differs":
    "The topic's ACL grants more than reading where the contact would go; nothing is granted.",
  "removal-not-finished":
    "A removal of this contact from the topic is not finished; run kp share remove first.",
  "topic-unknown":
    "The item's topic is not on your topic list, or is being renamed. See kp topic list.",
  "topic-folder-missing":
    "The item's topic has no container. Run kp init to set the Pod up again.",
  "shared-list-busy":
    "The sharing record or the list of shared topics kept changing; run the command again.",
  "changed-elsewhere": "Changed on another device; run the command again.",
  "not-confirmed":
    "It may have been written but could not be read back; run the command again.",
  "replacement-unfinished":
    "The contact's new default agent is not in effect; run kp contact add with --confirm-default-agent.",
  "grant-invalid": "A grant in the sharing record names you as its contact.",
  "agent-of-another-grant":
    "Another contact who reads this topic has the same agent; nothing is granted, since removing either would take that agent from both.",
  "no-version":
    "A document came without a version, so nothing was changed on it; run the command again.",
  "removes-owner":
    "The change would take you out of the topic's ACL, and then nobody could change it again; nothing is written.",
};

// Stops the table has no code for, with their cause; running the
// command again would not help.
const failedMessages: Record<string, string> = {
  "no-acl":
    "The server's ACL for the topic is not the topic's own, so the owner tool cannot write it; nothing is written.",
  "topics-invalid":
    "Your topic list is not in the form of specification 1.2; nothing is changed.",
};

function stopError(stop: ShareStop, retry?: string): CliError {
  const error = stopErrorOf(stop, retry);
  // The second look stopped after the owner's answers (specification
  // 1.5): the items not kept private yet, and how to finish each.
  const left = stop.notKeptPrivate ?? [];
  if (left.length === 0) return error;
  return new CliError(
    error.code,
    `${error.message} You answered keep private for ${left.join(", ")}; run kp item keep-private <id> for each before kp share add again.`,
    error.exit,
    { ...error.extra, items: left },
  );
}

function stopErrorOf(stop: ShareStop, retry?: string): CliError {
  const reason = stop.reason.split(" ")[0] ?? stop.reason;
  // A missing topic list or list of shared topics: kp init did not
  // finish, though /knowledge-pods/ may be there.
  if (
    reason === "list-none" ||
    (stop.at === "topics" && reason === "not-found")
  )
    return new CliError(
      "pod-not-set-up",
      "The Pod is not fully set up. Run `kp init`.",
    );
  if (reason === "review-unfinished")
    return new CliError(
      reason,
      `The reader reads already; the review before the first reader is not finished. Run ${retry ?? "the command"} in a terminal.`,
      2,
    );
  if (reason === "withdraw-failed")
    return new CliError(
      reason,
      "What arrived during the review could not be moved away, and the reader could not be taken out of the ACL again: the reader may read it. Run the command again.",
    );
  // An ACL that is no Turtle the owner tool can read (specification
  // 1.5, Errors: "cannot be read as Turtle"). It may be the ACL of
  // another topic or of memory/, so no topic is named.
  if (reason === "not-turtle")
    return new CliError("acl-invalid", stopMessages["acl-invalid"] ?? "");
  const code = sharingCodes.has(reason)
    ? reason
    : reason === "unreachable"
      ? "server-unreachable"
      : "failed";
  return new CliError(
    code,
    stopMessages[code] ??
      failedMessages[reason] ??
      `Stopped at ${stop.at} (${printable(stop.reason)}); run the command again once that is resolved.`,
  );
}

// What the run completed or found before the command's own change
// (specification 1.5, "Any run"), as reports on standard error.
function reportAnyRun(
  deps: Deps,
  done: StoppedDone | ShareStop,
  handles: Map<string, string>,
): void {
  const who = (person: string) => handles.get(person) ?? printable(person);
  const again = (topic: string, person: string) =>
    handles.has(person)
      ? `kp share add ${topic} --contact ${who(person)} --every-role`
      : "kp share add";
  if (done.status === "stopped") {
    deps.err(
      `Unfinished changes could not be checked (${printable(done.reason)}).`,
    );
    return;
  }
  if (done.recordUnusable)
    deps.err(
      "The sharing record cannot be used; removals go on from the ACLs, and readers are not known.",
    );
  if (done.completed > 0)
    deps.err(`Completed ${done.completed.toString()} unfinished changes.`);
  for (const g of done.reviewUnfinished)
    deps.err(
      `${who(g.person)} reads ${g.topic}; its review before the first reader is not finished. Run ${again(g.topic, g.person)} in a terminal.`,
    );
  for (const g of done.additionUnfinished)
    deps.err(
      `Sharing ${g.topic} with ${who(g.person)} is not in effect; run ${again(g.topic, g.person)}, or kp share remove.`,
    );
  for (const g of done.stops)
    deps.err(
      `Could not complete the change of ${g.topic} for ${who(g.person)} (${printable(g.stop.reason)}).`,
    );
  for (const agent of done.agentNotChecked)
    deps.err(`The agent ${printable(agent)} could not be checked.`);
}

// The review before the first reader in a terminal (ADR-0014): the
// items listed, then one answer for all of them, and else item by item,
// with "release all the rest" (decided by Lukas and Amelia, 2026-11-29).
// `reader` names every reader of the topic (specification 1.5, step 1).
async function askDecisions(
  deps: Deps,
  items: ReviewItem[],
  reader: string,
): Promise<Record<string, Decision>> {
  deps.err(
    [
      `${items.length === 1 ? "1 item needs" : `${items.length.toString()} items need`} your decision before ${reader} ${reader.includes(" and ") ? "read" : "reads"}:`,
      ...items.map((i) => `  ${i.identifier}  [${i.sensitivity}]  ${short(i)}`),
    ].join("\n"),
  );
  const decisions: Record<string, Decision> = {};
  const all = (
    await deps.ask(
      `Release all ${items.length.toString()} to ${reader}? [y/N] `,
      false,
    )
  ).trim();
  if (/^y(es)?$/i.test(all)) {
    for (const i of items) decisions[i.identifier] = "release";
    return decisions;
  }
  for (const [n, i] of items.entries()) {
    // An answer that is none of the three is asked again; nothing is
    // released that was not answered.
    let answer = "";
    while (!["r", "k", "a"].includes(answer))
      answer = (
        await deps.ask(
          `${i.identifier} (${short(i)}): [r]elease, [k]eep private, release [a]ll the rest? `,
          false,
        )
      )
        .trim()
        .toLowerCase();
    if (answer === "a") {
      for (const rest of items.slice(n)) decisions[rest.identifier] = "release";
      break;
    }
    decisions[i.identifier] = answer === "r" ? "release" : "keep-private";
  }
  return decisions;
}

const short = (i: ReleasedItem) => printable(i.content).slice(0, 80);

// Readers as a person says them: "amelia", "amelia and bob",
// "amelia, bob and carol".
const spoken = (names: string[]) =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;

// The second look of a review continued with another reader
// (specification 1.5, "A review that stopped"): the items released while
// the review named others (or, when those are not known, before it named
// every reader), then in a terminal "stays released" or "keep
// private" for each; an empty answer leaves the item released. Without a
// terminal the items are named and the run goes on.
async function secondLook(
  deps: Deps,
  items: ReleasedItem[],
  readers: string,
  known: boolean,
): Promise<Record<string, SecondLook>> {
  const count =
    items.length === 1 ? "1 item was" : `${items.length.toString()} items were`;
  deps.err(
    [
      `${count} released ${known ? "while" : "before"} the review named ${readers}:`,
      ...items.map((i) => `  ${i.identifier}  [${i.sensitivity}]  ${short(i)}`),
      ...(deps.interactive
        ? []
        : ["They stay released; kp item keep-private <id> declines one."]),
    ].join("\n"),
  );
  const answers: Record<string, SecondLook> = {};
  if (!deps.interactive) return answers;
  for (const i of items) {
    let answer = "x";
    while (!["", "s", "k"].includes(answer))
      answer = (
        await deps.ask(
          `${i.identifier}: [s]tays released, [k]eep private? `,
          false,
        )
      )
        .trim()
        .toLowerCase();
    answers[i.identifier] = answer === "k" ? "keep-private" : "stays-released";
  }
  return answers;
}

// The handles of the address book by WebID, for the reports; empty when
// it cannot be read.
async function handlesOf(
  session: SignedIn,
  kp: string,
): Promise<Map<string, string>> {
  const book = await readAddressBook(session.fetch, kp);
  return new Map(
    book.status === "ok" ? book.contacts.map((c) => [c.person, c.handle]) : [],
  );
}

// The topic and the contact a sharing command names, signed in as the
// owner; refused before anything is changed.
async function shareTarget(
  session: SignedIn,
  kp: string,
  topic: string,
  handle: string,
  forRemoval: boolean,
): Promise<{ person: string; agents: string[] }> {
  // Checked before anything is printed: neither is repeated unchecked.
  if (!isHandle(topic))
    throw new CliError("usage", "A topic has the characters of a topic.", 2);
  if (!isHandle(handle))
    throw new CliError("usage", "A handle has the characters of a topic.", 2);
  // A removal needs no topic list: no question ever stops a removal
  // (specification 1.5, "Any run").
  if (!forRemoval) {
    const known = await isOwnersTopic(session.fetch, kp, topic);
    if (typeof known !== "boolean") throw stopError(known);
    if (!known)
      throw new CliError(
        "topic-unknown",
        `No topic ${topic}. See kp topic list.`,
      );
  }
  const found = await contactOf(session.fetch, kp, handle);
  if (found.status === "invalid")
    throw new CliError(
      "address-book-invalid",
      "The address book is not in the form of specification 1.2.",
    );
  if (found.status === "not-found" || found.status === "none")
    throw new CliError(
      "contact-unknown",
      `No contact ${handle}. Enter them with kp contact add <webid>.`,
    );
  if (!("contact" in found))
    throw new CliError(
      refusalCode(found.status),
      "The address book cannot be read.",
    );
  const agents =
    found.contact.defaultAgent === null ? [] : [found.contact.defaultAgent];
  // A hand edit can make a contact name the owner; the owner is no
  // reader of their own Pod (specification 1.2, invariant 2).
  const same = (a: string) =>
    URL.canParse(a) && new URL(a).href === new URL(session.webId).href;
  if ([found.contact.person, ...agents].some(same))
    throw new CliError(
      "contact-is-owner",
      `The address book names your own WebID for ${handle}; nothing is shared or removed. Correct the entry in owner/contacts.ttl, or enter the person under another handle with kp contact add --handle.`,
    );
  return { person: found.contact.person, agents };
}

// `kp share add <topic> --contact <handle> --every-role` (specification
// 1.5, "Sharing"): any run first, then the addition, with the review
// before the first reader asked in a terminal.
async function shareAddCommand(
  deps: Deps,
  topic: string,
  options: { contact: string; everyRole: boolean; role?: string },
): Promise<{ result: object; exit: number }> {
  if (options.role !== undefined)
    throw new CliError(
      "role-agents-later",
      "Role agents come after the prototype; share with --every-role.",
    );
  if (!options.everyRole)
    throw new CliError(
      "usage",
      "Give --every-role: the contact's WebID and confirmed default agent (role agents come after the prototype).",
      2,
    );
  const values = readStartValues(deps);
  const owner = startValue(values, "webid");
  const kp = `${podRoot(startValue(values, "pod"))}knowledge-pods/`;
  const session = await signInAsOwner(deps.keychain, owner);
  try {
    const contact = await shareTarget(
      session,
      kp,
      topic,
      options.contact,
      false,
    );
    if (contact.agents.length === 0)
      throw new CliError(
        "no-default-agent",
        `${options.contact} has no confirmed default agent; confirm one with kp contact add --confirm-default-agent.`,
      );
    const handles = await handlesOf(session, kp);
    reportAnyRun(
      deps,
      await completeStopped(session.fetch, {
        kp,
        owner: session.webId,
        except: [{ topic, person: contact.person }],
      }),
      handles,
    );
    // Readers by handle, in the order of their handles; the contact by
    // the handle given here.
    const named = (webIds: string[]) =>
      spoken(
        webIds
          .map((w) =>
            w === contact.person
              ? options.contact
              : (handles.get(w) ?? printable(w)),
          )
          .sort(),
      );
    const added = await shareAdd(session.fetch, {
      kp,
      owner: session.webId,
      topic,
      contact,
      recheck: (items, readers, known) =>
        secondLook(deps, items, named(readers), known),
      ...(deps.interactive
        ? {
            decide: (items: ReviewItem[], readers: string[]) =>
              askDecisions(deps, items, named(readers)),
          }
        : {}),
    });
    if (added.status === "decision-needed")
      throw new CliError(
        "decision-needed",
        `${added.items.length.toString()} items need your decision: ${added.items.join(", ")}. Run kp item release <id> or kp item keep-private <id> for each, then kp share add again.`,
        2,
        { items: added.items },
      );
    if (added.status === "stopped")
      throw stopError(
        added,
        `kp share add ${topic} --contact ${options.contact} --every-role`,
      );
    deps.err(`Shared ${topic} with ${options.contact}.`);
    return {
      result: {
        status: "shared",
        topic,
        handle: options.contact,
        firstReader: added.firstReader,
        released: added.released,
        keptPrivate: added.keptPrivate,
        movedAway: added.movedAway,
      },
      exit: 0,
    };
  } finally {
    await session.close();
  }
}

// `kp share remove <topic> --contact <handle>`: any run first, then the
// removal, which no question stops.
async function shareRemoveCommand(
  deps: Deps,
  topic: string,
  handle: string,
): Promise<{ result: object; exit: number }> {
  const values = readStartValues(deps);
  const owner = startValue(values, "webid");
  const kp = `${podRoot(startValue(values, "pod"))}knowledge-pods/`;
  const session = await signInAsOwner(deps.keychain, owner);
  try {
    const contact = await shareTarget(session, kp, topic, handle, true);
    reportAnyRun(
      deps,
      await completeStopped(session.fetch, {
        kp,
        owner: session.webId,
        except: [{ topic, person: contact.person }],
      }),
      await handlesOf(session, kp),
    );
    const removed = await shareRemove(session.fetch, {
      kp,
      owner: session.webId,
      topic,
      contact,
    });
    if (removed.status === "stopped") throw stopError(removed);
    deps.err(
      removed.hadGrant === false
        ? `${handle} had no grant for ${topic}; the ACL was put right.`
        : `Took ${topic} away from ${handle}.`,
    );
    for (const agent of removed.agentNotChecked)
      deps.err(`The agent ${printable(agent)} could not be checked.`);
    if (removed.stillReads)
      deps.err(
        `${handle} still reads ${topic} through something the owner tool does not write (memory/.acl or a class of readers); readers not known.`,
      );
    return {
      result: {
        status: "removed",
        topic,
        handle,
        hadGrant: removed.hadGrant,
        agentNotChecked: removed.agentNotChecked,
        stillReads: removed.stillReads,
      },
      exit: 0,
    };
  } finally {
    await session.close();
  }
}

// `kp item release <id>` and `kp item keep-private <id>` (specification
// 1.5, "Items"): exactly one identifier.
async function itemDecision(
  deps: Deps,
  identifier: string,
  decision: Decision,
): Promise<{ result: object; exit: number }> {
  const values = readStartValues(deps);
  const owner = startValue(values, "webid");
  const kp = `${podRoot(startValue(values, "pod"))}knowledge-pods/`;
  if (
    !/^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
      identifier,
    )
  )
    throw new CliError(
      "usage",
      "An item's identifier is a lowercase urn:uuid.",
      2,
    );
  const session = await signInAsOwner(deps.keychain, owner);
  try {
    const done =
      decision === "release"
        ? await releaseById(session.fetch, kp, identifier)
        : await keepPrivateById(session.fetch, kp, identifier);
    if (done.status === "not-found")
      throw new CliError("item-not-found", `No item ${identifier}.`);
    if (done.status === "item-without-topic")
      throw new CliError(
        "item-without-topic",
        `${identifier} has no topic. Run kp item assign-topic ${identifier} <topic> first.`,
      );
    if (done.status === "item-invalid")
      throw new CliError(
        "item-invalid",
        `${identifier} fails a check of specification 1.1 (${done.error}). Show it with kp item show, or delete it.`,
      );
    if (done.status === "stopped") throw stopError(done);
    if (done.status === "not-shared") {
      deps.err(
        `${done.topic} has no readers, so nothing is marked; the review before its first reader asks about it then.`,
      );
      return {
        result: { status: "not-shared", identifier, topic: done.topic },
        exit: 0,
      };
    }
    if (done.status === "released") {
      deps.err(
        done.marked
          ? `Released ${identifier} in ${done.topic}.`
          : `Moved ${identifier} into ${done.topic}, not marked released: the topic is not shared, so the review before its first reader asks about it.`,
      );
      return {
        result: {
          status: "released",
          identifier,
          topic: done.topic,
          marked: done.marked,
        },
        exit: 0,
      };
    }
    deps.err(`Kept ${identifier} private.`);
    return { result: { status: "kept-private", identifier }, exit: 0 };
  } finally {
    await session.close();
  }
}

// kp config show (specification 1.5): every start value, its source,
// and of the classification key only whether it is set.
function configShow(
  deps: Deps,
  json: boolean,
): { result: object; exit: number } {
  const report = describeStartValues(deps);
  // With --json, standard output holds the JSON object only.
  if (json) return { result: report, exit: 0 };
  deps.err(`Start values, from ${report.file} and the variables:`);
  for (const entry of report.values) {
    const name = entry.key ?? entry.variable ?? "";
    const value =
      entry.key === null
        ? entry.from === "missing"
          ? ""
          : "set"
        : printable(entry.value ?? "");
    const from = entry.invalid === true ? `${entry.from}, invalid` : entry.from;
    deps.out(`${name.padEnd(24)} ${value}${value === "" ? "" : " "}(${from})`);
  }
  return { result: report, exit: 0 };
}

// kp config set (specification 1.5): one key into the file; the
// classification first into the Pod's preferences, signed in as the
// person, so that a failed sign-in or write changes nothing here, and
// a stop between the two leaves them differing, which holds items back
// (ADR-0039).
async function configSet(
  deps: Deps,
  key: string,
  value: string,
): Promise<{ result: object; exit: number }> {
  if (!isStartValueKey(key))
    throw new CliError(
      "config-key-unknown",
      "Unknown key. Run kp config show to see the keys; the key of the classification is a variable only (KP_CLASSIFICATION_KEY).",
    );
  const checked = checkStartValue(key, value);
  let inPod = false;
  if (key === "classification.endpoint" || key === "classification.model") {
    const values = readStartValues(deps);
    const webId = startValue(values, "webid");
    const pod = podRoot(startValue(values, "pod"));
    const session = await signInAsOwner(deps.keychain, webId);
    try {
      const options = {
        kp: `${pod}knowledge-pods/`,
        key: key === "classification.endpoint" ? "endpoint" : "model",
        value: checked,
      } as const;
      // setClassification reads and applies the change again once on a
      // change elsewhere (specification 1.5, Errors).
      const written = await setClassification(session.fetch, options);
      switch (written.status) {
        case "written":
          break;
        case "missing":
          throw new CliError(
            "preferences-missing",
            "The Pod has no preferences document. Run kp init first.",
          );
        case "invalid":
          throw new CliError(
            "preferences-invalid",
            "The preferences document in the Pod is no Turtle; nothing was changed. Fix or remove it, then run kp init.",
          );
        case "changed-elsewhere":
          throw new CliError(
            "changed-elsewhere",
            "Changed on another device; run the command again.",
          );
        case "not-confirmed":
          throw new CliError(
            "not-confirmed",
            "The preferences may have been written but could not be read back; nothing was written on this machine. Run the command again.",
          );
        case "unreachable":
          throw new CliError(
            "server-unreachable",
            "The Solid server did not answer; nothing was changed. Try again later.",
          );
        default:
          // A refusal (401, 403, 404, another status) or a document sent
          // without a version: nothing was written.
          throw new CliError(
            "preferences-unwritable",
            `The preferences document could not be written (${written.status === "failed" ? `HTTP ${written.httpStatus}` : written.status}); nothing was changed.`,
          );
      }
      inPod = true;
    } finally {
      await session.close();
    }
  }
  try {
    writeStartValue(deps, key, checked);
  } catch (error) {
    if (!inPod) throw error;
    // The Pod has the new value and this machine the old one: the memory
    // server here holds items back until both agree (ADR-0039).
    throw new CliError(
      "config-file-unwritten",
      "The Pod's preferences hold the new value, but the configuration file on this machine could not be written; until it is, the memory server here holds items back. Run the command again.",
    );
  }
  // Not read again: another value in the file that a reader could not
  // use must not turn a write that happened into a failure.
  const file = configFilePath(deps);
  deps.err(
    `Set ${key} in ${file}${inPod ? " and in the Pod's preferences" : ""}.`,
  );
  const variable = startValueVariable(key);
  if (variable !== null && (deps.env[variable] ?? "") !== "")
    deps.err(
      `${variable} is set and overrides ${key} on this machine until it is unset.`,
    );
  return { result: { key, value: checked, file, pod: inPod }, exit: 0 };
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
        const extra = error instanceof CliError ? error.extra : {};
        if (json)
          deps.out(JSON.stringify({ error: { code, message, ...extra } }));
        else deps.err(message);
        exit = error instanceof CliError ? error.exit : 1;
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
        result: await withAccount(deps, (accounts) =>
          login(deps, options.manual === true, accounts),
        ),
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
      action(async () => ({
        result: await withAccount(deps, (accounts) =>
          addDefaultAgent(deps, accounts),
        ),
        exit: 0,
      })),
    );
  program
    .command("init")
    .description("Set up the Pod in the layout of specification 1.2")
    .option("--json", "print one JSON object")
    .action(action(() => init(deps)));
  program
    .command("setup")
    .description(
      "Sign in, set up the Pod and create the default agent, asking the account's password once",
    )
    .option("--json", "print one JSON object")
    .action(action(() => setup(deps)));

  const contact = program
    .command("contact")
    .description("The address book: the people the owner shares with");
  contact
    .command("add")
    .description(
      "Enter a person by WebID after checking their default agent; grants nothing",
    )
    .argument("<webid>")
    .option("--handle <handle>", "the handle to name the contact by")
    .option(
      "--confirm-default-agent <webid>",
      "the default agent the owner checked (needed without a terminal)",
    )
    .option("--json", "print one JSON object")
    .action((person: string, options: Record<string, unknown>) =>
      action(() =>
        contactAdd(deps, person, {
          ...(typeof options.handle === "string"
            ? { handle: options.handle }
            : {}),
          ...(typeof options.confirmDefaultAgent === "string"
            ? { confirmDefaultAgent: options.confirmDefaultAgent }
            : {}),
        }),
      )(options),
    );
  contact
    .command("list")
    .description("Handle, name, WebID and default agent of every contact")
    .option("--json", "print one JSON object")
    .action(action((options) => contactList(deps, options.json === true)));

  const share = program
    .command("share")
    .description("Who reads a topic (specification 1.5, Sharing)");
  share
    .command("add")
    .description(
      "Give a topic a reader; for its first reader, the review before the first reader runs first",
    )
    .argument("<topic>")
    .requiredOption("--contact <handle>", "the contact who reads it")
    .option("--every-role", "the contact's WebID and confirmed default agent")
    .option("--role <agent>", "one role agent (after the prototype)")
    .option("--json", "print one JSON object")
    .action((topic: string, options: Record<string, unknown>) =>
      action(() =>
        shareAddCommand(deps, topic, {
          contact: String(options.contact),
          everyRole: options.everyRole === true,
          ...(typeof options.role === "string" ? { role: options.role } : {}),
        }),
      )(options),
    );
  share
    .command("remove")
    .description("Take a topic away from a contact")
    .argument("<topic>")
    .requiredOption("--contact <handle>", "the contact who reads it")
    .option("--json", "print one JSON object")
    .action((topic: string, options: Record<string, unknown>) =>
      action(() => shareRemoveCommand(deps, topic, String(options.contact)))(
        options,
      ),
    );
  const item = program
    .command("item")
    .description("The owner's decisions on items (specification 1.5, Items)");
  for (const [name, decision, about] of [
    [
      "release",
      "release",
      "Release one item: where it lies, or out of private into its topic",
    ],
    ["keep-private", "keep-private", "Keep one item private, marked declined"],
  ] as const)
    item
      .command(name)
      .description(about)
      .argument("<id>")
      .option("--json", "print one JSON object")
      .action((id: string, options: Record<string, unknown>) =>
        action(() => itemDecision(deps, id, decision))(options),
      );

  const config = program
    .command("config")
    .description("Show and set the start values on this machine");
  config
    .command("show")
    .description("Print every start value and where it comes from")
    .option("--json", "print one JSON object")
    .action(
      action((options) =>
        Promise.resolve(configShow(deps, options.json === true)),
      ),
    );
  config
    .command("set")
    .description("Write a start value into the configuration file")
    .argument("<key>")
    .argument("<value>")
    .option("--json", "print one JSON object")
    .action((key: string, value: string, options: Record<string, unknown>) =>
      action(() => configSet(deps, key, value))(options),
    );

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
