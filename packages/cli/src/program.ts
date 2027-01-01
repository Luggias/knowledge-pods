// The command line kp (specification 1.5): for now the person's sign-in
// and the setup of the Pod (task 2.0b), and the default agent (task
// 2.0c). Everything it touches comes in
// as `Deps`, so that tests replace the keychain, the files and the
// person's answers. Prompts and progress go to standard error; with
// --json, standard output holds one JSON object and nothing else,
// except for --help (specification 1.5).
import { Command, CommanderError } from "commander";
import { addProjectCommands } from "./project-cli.js";
import {
  connectMemoryServer,
  memoryServerTransport,
  startApp,
  type AppStart,
  type Question,
} from "@knowledge-pods/app";
import {
  accountLogin,
  accountLogout,
  agentCredentialsName,
  agentWebId,
  createClientCredentials,
  defaultAgentsOf,
  deleteAgentCredentials,
  enterAgent,
  isAgentSetOfMachine,
  linkWebId,
  nameDefaultAgent,
  writeAgentDocument,
  deleteClientCredentials,
  isOfMachine,
  listClientCredentials,
  ownerCredentialsName,
  isDefaultAgentAddress,
  issuerOrigin,
  printable,
  printableLine,
  readIssuer,
  type Decision,
  type ReleasedItem,
  type ReviewItem,
  shownItem,
  type SecondLook,
  setClassification,
  setUpPod,
  type Account,
  type AccountFailure,
  type AddressBookEntry,
  checkContactOptions,
  checkHandle,
  checkItemIdentifier,
  checkThreshold,
  checkTopicIdentifier,
  CommandError,
  type CommandResult,
  contactAdd,
  contactList,
  contactProfile,
  contactRemoveOldAgent,
  contactRemoveCommand,
  agentList,
  itemAssignTopicCommand,
  itemDecisionCommand,
  itemDeleteCommand,
  itemEditCommand,
  itemList,
  itemMoveCommand,
  itemWithdrawCommand,
  type MoveQuestion,
  itemShow,
  notAWebId,
  shareList,
  privacyAskCommand,
  privacyShow,
  privacyThresholdCommand,
  privacyWrite,
  topicAddCommand,
  topicList,
  topicRemoveCommand,
  topicRenameCommand,
  type OwnerCommandContext,
  type ShownContact,
  shareAddCommand,
  podRootVerdict,
  shareRemoveCommand,
  groupAddCommand,
  groupList,
  groupMemberAddCommand,
  groupMemberRemoveCommand,
  groupRemoveCommand,
  groupRenameCommand,
  profileCheckWith,
  shareAddGroupCommand,
  shareCancelCommand,
  shareRemoveGroupCommand,
  syncCommand,
  type GroupQuestions,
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
  /**
   * Opens `text` in the person's editor and resolves what they saved;
   * null when the editor failed (`kp privacy edit`).
   */
  editText?: (text: string) => Promise<string | null>;
  /** Opens an address in the default browser (`kp app`). */
  openUrl?: (url: string) => void;
  /** Resolves when `kp app` is to stop: on an interrupt. */
  untilStopped?: () => Promise<void>;
  /** For tests: the memory server and the model `kp app` talks to. */
  appStart?: Pick<AppStart, "memoryTransport" | "modelFetch" | "publicFetch">;
  /** Standard input until its end, for a text given as `-`. */
  readInput?: () => Promise<string>;
  /**
   * Whether the terminal itself can take answers once a text given as
   * `-` was read from standard input (specification 1.5, "Memory").
   */
  answersFromTerminal?: () => boolean;
  /**
   * Whether the input the answers come from has ended (Ctrl-D), also
   * when it handed on a last answer typed without Enter.
   */
  inputEnded?: () => boolean;
  /**
   * The memory server of the memory commands, as the agent named; by
   * default its executable, as `kp app` starts it.
   */
  memoryTransport?: (agent: string) => MemoryTransport;
}

type MemoryTransport = ReturnType<typeof memoryServerTransport>;

const startValue = (values: StartValues, key: "webid" | "pod"): string => {
  const value = values[key];
  // The rule of the configuration file (signin, specification 1.5); its
  // StartValuesError is reported as start-value-invalid.
  if (value !== undefined) return checkAddress(key, value);
  throw new CommandError(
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
function accountError(failure: AccountFailure): CommandError {
  switch (failure.status) {
    case "wrong-login":
      return new CommandError(
        "login-refused",
        "The account refused the email and password. Check them and run the command again.",
      );
    case "foreign-address":
      return new CommandError(
        "account-foreign-address",
        "The Solid server's account interface named an address on another server; nothing was sent there.",
      );
    case "unreachable":
      return new CommandError(
        "server-unreachable",
        "The Solid server did not answer. Try again later.",
      );
    case "failed":
      return new CommandError(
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
      throw new CommandError(
        "issuer-unsafe",
        "The profile names an issuer that is no https address; the password and the secret would be sent there, so nothing was asked.",
      );
    }
    return result.issuer;
  }
  if (result.status === "no-issuer")
    throw new CommandError(
      "no-issuer",
      `The profile of ${webId} names no single Solid-OIDC issuer (solid:oidcIssuer).`,
    );
  if (result.status === "profile-unreadable")
    throw new CommandError(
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
// person owns (step 6; owner-tool's pod-check.ts). The sign-in is stored before, so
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
    throw new CommandError(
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
      throw new CommandError(
        "pod-not-found",
        `There is no Pod at ${pod}. ${kept}`,
      );
    case "pod-not-root":
      throw new CommandError(
        "pod-not-root",
        `${pod} is a folder inside a Pod, not its root. ${kept}`,
      );
    case "pod-not-yours":
      throw new CommandError(
        "pod-not-yours",
        `${pod} is not your Pod: you may not control it. ${kept}`,
      );
    case "login-check-failed":
      throw new CommandError(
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
      throw new CommandError(
        "not-signed-in",
        "Not signed in as the owner; there are no credentials to revoke.",
      );
    if (credentials.resource === "")
      throw new CommandError(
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
//
// With `replace` it is `kp agent replace-default` ("Replacing the
// default agent"; #162): the agent keeps its address, and every set of
// its credentials, on every machine, is deleted before a new one is made.
async function addDefaultAgent(
  deps: Deps,
  accounts: AccountSession,
  replace = false,
): Promise<{ webId: string; created: boolean; deletedCredentials: number }> {
  const values = readStartValues(deps);
  const webId = startValue(values, "webid");
  const kp = `${podRoot(startValue(values, "pod"))}knowledge-pods/`;
  const agent = agentWebId(kp, "default");
  const path = credentialsPath(deps, "default");

  const existing = deps.readCredentials(path);
  let working = false;
  let deletedCredentials = 0;
  if (!replace && existing !== null && existing.webId === agent) {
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

  // Before any request signed in as the person: whoever holds a lost
  // machine may have changed the profile so that the Pod refuses the
  // person, and the account needs no Pod. A profile that cannot be read
  // is reported below, once the agent's own credentials are gone.
  let replaced: string[] = [];
  if (replace) {
    const named = await defaultAgentsOf(deps.fetch, webId);
    if (Array.isArray(named))
      replaced = named.filter((value) => value !== agent);
    deletedCredentials = await deleteEveryCredential(
      deps,
      accounts,
      webId,
      agent,
      replaced,
    );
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
      throw new CommandError(
        "pod-not-set-up",
        replace
          ? `The credentials are deleted, but there is no /knowledge-pods/ in the Pod of the start value pod, so no new ones were created. Check that start value (${kp}); if it is right, run \`kp init\`. Then run the command again.`
          : "No /knowledge-pods/ in this Pod. Run `kp init`.",
      );
    if (folder.status !== 200)
      throw new CommandError(
        "agent-failed",
        `The Pod answered ${folder.status} for ${kp}agents/; check the WebID and the Pod in the start values.`,
      );
    // The profile names exactly one default agent (step 9): another one
    // stops the run before anything is written or asked.
    const named = await defaultAgentsOf(person.fetch, webId);
    if (!Array.isArray(named))
      throw new CommandError(
        "profile-unreadable",
        `The profile of ${webId} could not be read (${named.status}).`,
      );
    const others = named.filter(
      (value) => value !== agent && !replaced.includes(value),
    );
    // A value that is no agent's address first: with one in the profile,
    // replacing would delete every credential and create none.
    const other =
      others.find((value) => !isDefaultAgentAddress(value)) ?? others[0];
    if (other !== undefined)
      throw new CommandError("default-agent-exists", otherAgent(other));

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
      throw new CommandError(
        "agent-rights-failed",
        entered.status === "agents-block-differs"
          ? `The #agents block of ${entered.at} grants other rights than specification 1.2; the agent was not entered there. Check that ACL, then run the command again.`
          : `The agent could not be entered in ${entered.at} (${entered.status}); run the command again.`,
      );
    // Step 9.
    const done = await nameDefaultAgent(person.fetch, webId, agent, {
      replace: replaced,
    });
    if (done.status === "other-default")
      throw new CommandError("default-agent-exists", otherAgent(done.agent));
    if (done.status !== "named")
      throw new CommandError(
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
      throw new CommandError(
        "agent-check-failed",
        `The agent signed in, but memory/ answered ${status}; run the command again.`,
      );
  } finally {
    await session.close();
  }
  deps.err(
    replace
      ? `New credentials for the default agent on this machine: ${agent}`
      : working
        ? `The default agent exists: ${agent}`
        : `Created agent default: ${agent}`,
  );
  return { webId: agent, created: !working, deletedCredentials };
}

const otherAgent = (value: string) =>
  isDefaultAgentAddress(value)
    ? `Your profile names another default agent, ${printable(value)}; replace it with kp agent replace-default.`
    : `Your profile names ${printable(value)} as your default agent, which is no agent's address. Take it out of the profile, then run the command again.`;

// The first half of `kp agent replace-default`: nobody signs in as the
// agent any more, nor as another default agent the profile names. It
// comes before the new credentials and before the profile changes, so
// that a run after a stop still finds what is left.
async function deleteEveryCredential(
  deps: Deps,
  accounts: AccountSession,
  owner: string,
  agent: string,
  others: string[],
): Promise<number> {
  // A value that is no agent's is never looked up: the person's own WebID
  // would delete the person's own sign-ins. It stops the command only
  // after the deletion, or whoever wrote it there could prevent that.
  const agents = [agent, ...others.filter(isDefaultAgentAddress)];
  const wrong = others.find((value) => !isDefaultAgentAddress(value));
  // The server of the sign-in on this machine, not the one the profile
  // names now: whoever holds a lost machine may have changed the profile
  // to have the password sent to a server of their own.
  const signIn = await readOwner(deps.keychain, owner);
  if (signIn === null)
    throw new CommandError(
      "not-signed-in",
      "Not signed in as the owner; nothing was deleted. Run `kp owner login`, and enter your password only if the address it shows is your own Solid server: whoever has a lost machine may have changed your profile to name another. If that fails, delete the agent's credentials on your account page.",
    );
  const { issuer } = signIn;
  const sameIssuer = async () => {
    const named = await readIssuer(deps.fetch, owner);
    return named.status === "ok" && named.issuer === issuer;
  };
  const issuerFits = await sameIssuer();
  // Said before the password is asked, while the person can still stop.
  for (const other of agents.slice(1))
    deps.err(
      `Your profile names another default agent, ${printable(other)}; its credentials in this account will be deleted as well.${
        wrong === undefined && issuerFits
          ? ` Once the new credentials are made, your profile will name ${agent} instead; anyone who shares with you and has confirmed the other agent has to confirm this one.`
          : ""
      }`,
    );
  if (wrong !== undefined)
    deps.err(
      `Your profile names ${printable(wrong)} as your default agent, which is no agent's address. The credentials of your agent will be deleted on every machine all the same, but no new ones are created until you take it out of the profile.`,
    );
  if (!issuerFits)
    deps.err(
      `Your profile cannot be read or does not name the issuer of your sign-in on this machine (${issuerOrigin(issuer)}) as its only one. The credentials of your agent will be deleted on every machine all the same, but no new ones are created until solid:oidcIssuer in your profile is right.`,
    );
  let account: Account;
  try {
    account = await accounts.get(issuer);
  } catch (error) {
    if (!(error instanceof CommandError)) throw error;
    throw new CommandError(
      error.code,
      `This run deleted nothing; any credentials of your agent that are left still sign in. ${error.message}`,
      error.exit,
      error.extra,
    );
  }
  let count = 0;
  let failure: AccountFailure | null = null;
  for (const webId of agents) {
    const result = await deleteAgentCredentials(deps.fetch, account, webId);
    const found = result.deleted.length;
    count += found;
    if (result.status !== "ok") failure ??= result;
    else
      deps.err(
        found === 0
          ? `This account holds no credentials of ${printable(webId)} (an earlier run may have deleted them); any made in another account would still sign in.`
          : `Deleted ${found} ${found === 1 ? "set" : "sets"} of credentials of ${printable(webId)}, of every machine; a sign-in made with them before ends within ten minutes.`,
      );
  }
  if (failure !== null)
    throw new CommandError(
      "agent-credentials-left",
      `Not every set of credentials in your account could be read and deleted; one that is left may still sign in as your agent. ${accountError(failure).message} Run the command again.`,
    );
  // The person's own sign-in first: whoever holds it can change the
  // profile again while the other machines are set up.
  deps.err(
    "A lost machine may also hold your own sign-in, which controls the whole Pod: delete it on your account page, then check your profile and who reads your topics.",
  );
  // The account page of CSS lists the sets by their ids alone.
  deps.err(
    `This machine's sign-in on that page is ${printable(signIn.id)}. The page shows names only, and a name proves nothing: whoever makes a set chooses it. If you cannot tell which sets the lost machine had, delete all of them, then run kp owner login and kp agent add --default again on each machine you keep, this one too.`,
  );
  // `kp owner login` goes to the issuer the profile names by then.
  deps.err(
    `Whenever kp owner login asks for your password, enter it only if the address shown is ${issuerOrigin(issuer)}: whoever has the lost machine may change your profile to name a server of their own.`,
  );
  // ADR-0085: refused by the servers this project starts, by others not.
  deps.err(
    "Whoever used your own sign-in may also have made credentials for you or your agent in another account of this server. Your account page does not show them, and nothing you delete ends them. If you suspect that, ask whoever runs the server to remove your WebID and your agent's from every other account.",
  );
  deps.err(
    "A browser there that is still signed in to your account can create new credentials, add an email and password of its own to your account, and enter another owner of your Pod. On your account page, delete every login you do not know, and in the settings of your Pod every owner you do not know. Look again later, and run this command again if a set you do not know appears. An app signed in from that browser keeps its access until that sign-in expires; this command cannot end it.",
  );
  deps.err(
    "Then, on each other machine you still use, run kp agent add --default.",
  );
  if (wrong !== undefined)
    throw new CommandError(
      "default-agent-exists",
      `The credentials are deleted, but your profile names ${printable(wrong)} as your default agent, which is no agent's address, so no new ones were created. Take it out of the profile, then run the command again.`,
    );
  if (!(await sameIssuer()))
    throw new CommandError(
      "issuer-changed",
      `The credentials are deleted, but your profile cannot be read or does not name the issuer of your sign-in on this machine (${issuerOrigin(issuer)}) as its only one, so no new ones were created. Check solid:oidcIssuer in your profile; if you changed it yourself, run kp owner login. Then run the command again.`,
    );
  return count;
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
  // set belongs to that agent's account, so this step never deletes it
  // and says why the file is replaced (#173).
  const foreign = existing !== null && existing.webId !== agent;
  if (foreign)
    deps.err(
      `The credentials file ${path} belonged to another agent, ${printable(existing.webId)}; it is replaced.`,
    );
  const own = foreign ? null : existing;
  const issuer = await issuerOf(deps, webId);
  // Whoever holds the person's sign-in of a lost machine can have the
  // profile name a server of their own, which would get the password and
  // be written into the agent document as its issuer.
  const signedInAt = (await readOwner(deps.keychain, webId))?.issuer;
  if (signedInAt !== issuer)
    throw new CommandError(
      "issuer-changed",
      `Your profile names ${issuerOrigin(issuer)} as your Solid server, but your sign-in on this machine is ${signedInAt === undefined ? "gone" : `at ${issuerOrigin(signedInAt)}`}, so no credentials were created. Check solid:oidcIssuer in your profile; if you changed it yourself, run kp owner login. Then run the command again.`,
    );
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
    throw new CommandError(
      "agent-document-differs",
      `The agent document of ${agent} says something else than specification 1.3; check or delete it, then run the command again.`,
    );
  if (document.status !== "created" && document.status !== "existed")
    throw new CommandError(
      "agent-failed",
      `The agent document of ${agent} could not be written (${document.status}).`,
    );

  // Steps 4 to 7, signed in to the account.
  const account = await accounts.get(issuer);
  const linked = await linkWebId(deps.fetch, account, agent);
  if (linked.status === "registration-token-required")
    throw new CommandError(
      "registration-token-required",
      "This Solid server does not see the Pod as your account's own and asks for a registration token, which is never written; the agent cannot be created here.",
    );
  if (linked.status === "link-refused")
    throw new CommandError(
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
    throw new CommandError(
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
    // Deleted before, for example by `kp agent replace-default`.
    const missing = gone.status === "failed" && gone.httpStatus === 404;
    if (gone.status !== "ok" && !missing)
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
      throw new CommandError(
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

// The question of specification 1.5, "A changed default agent": remove
// the old agent (preselected), replace it, or later; with no agent in
// the profile, only remove or later; with no old agent, only replace or
// later (later preselected: nothing is granted without a yes); for an
// agent whose document is gone or names someone else, remove or later
// with later preselected.
async function askAgentChange(
  deps: Deps,
  handle: string,
  agent: string | null,
  old: string | null,
  later = false,
): Promise<"remove" | "replace" | "later"> {
  if (later) {
    const typed = (
      await deps.ask(
        `${handle}'s default agent no longer acts for ${handle}. Remove it (r), or later (l)? [r/L] `,
        false,
      )
    )
      .trim()
      .toLowerCase();
    return typed === "r" ? "remove" : "later";
  }
  if (old === null && agent !== null) {
    const typed = (
      await deps.ask(
        `${handle}'s profile names a default agent, ${printable(agent)}. Confirm it (n), or later (l)? [n/L] `,
        false,
      )
    )
      .trim()
      .toLowerCase();
    return typed === "n" ? "replace" : "later";
  }
  const typed = (
    await deps.ask(
      agent === null
        ? `${handle}'s profile names no default agent that can be used. Remove the old agent (r), or later (l)? [R/l] `
        : `${handle}'s profile names another default agent, ${printable(agent)}. Remove the old agent (r), replace it with the new one (n), or later (l)? [R/n/l] `,
      false,
    )
  )
    .trim()
    .toLowerCase();
  if (agent === null) return typed === "" || typed === "r" ? "remove" : "later";
  // Only r or Return removes: any other answer changes nothing.
  return typed === "n"
    ? "replace"
    : typed === "" || typed === "r"
      ? "remove"
      : "later";
}

// The context of an owner command: the person signed in, the Pod's app
// folder, reports on standard error. The steps of each command lie in
// owner-tool (ADR-0027 as amended by ADR-0062), so that the app runs
// the same ones.
async function asOwner(
  deps: Deps,
  run: (ctx: OwnerCommandContext) => Promise<CommandResult>,
  beforeSignIn?: () => void,
): Promise<CommandResult> {
  const values = readStartValues(deps);
  const owner = startValue(values, "webid");
  const kp = `${podRoot(startValue(values, "pod"))}knowledge-pods/`;
  beforeSignIn?.();
  const session = await signInAsOwner(deps.keychain, owner);
  try {
    return await run({
      fetch: session.fetch,
      owner: session.webId,
      kp,
      report: deps.err,
      ...(deps.interactive
        ? { askDefaultAgent: (h, a, o, l) => askAgentChange(deps, h, a, o, l) }
        : {}),
    });
  } finally {
    await session.close();
  }
}

// `kp app` (specification of the app, "Starting"; task A.1): the app's
// server for the person of the start values, signed in with the keychain
// credentials, until interrupted. The address carries the token and is
// printed on standard error only.
async function appCommand(
  deps: Deps,
  options: Record<string, unknown>,
): Promise<CommandResult> {
  const given = String(options.port);
  const port = Number(given);
  if (!/^\d{1,5}$/.test(given) || port < 1 || port > 65535)
    throw new CommandError(
      "usage",
      "--port takes a number from 1 to 65535.",
      2,
    );
  const values = readStartValues(deps);
  const owner = startValue(values, "webid");
  const kp = `${podRoot(startValue(values, "pod"))}knowledge-pods/`;
  // The rule of the start values, before the sign-in, as `kp init` has it
  // for the classification: a variable or an edited file is not checked
  // by `kp config set`, and the endpoint gets KP_CHAT_KEY.
  if (values.chat.endpoint !== undefined)
    checkAddress("chat.endpoint", values.chat.endpoint);
  if (values.chat.model !== undefined)
    checkStartValue("chat.model", values.chat.model);
  if (values.speech.endpoint !== undefined)
    checkAddress("speech.endpoint", values.speech.endpoint);
  const app = await startApp({
    keychain: deps.keychain,
    owner,
    kp,
    port,
    agent: values.agent,
    chat: {
      ...values.chat,
      ...(deps.env.KP_CHAT_KEY === undefined || deps.env.KP_CHAT_KEY === ""
        ? {}
        : { key: deps.env.KP_CHAT_KEY }),
    },
    speech: values.speech,
    publicFetch: deps.fetch,
    ...deps.appStart,
  });
  try {
    deps.err(`The app runs at ${app.server.url}`);
    deps.err("Stop it with Ctrl-C.");
    if (options.open !== false) deps.openUrl?.(app.server.url);
    const stopped = (
      deps.untilStopped ?? (() => new Promise<void>(() => {}))
    )();
    const out = await Promise.race([
      stopped.then(() => false),
      app.signedOut.then(() => true),
    ]);
    if (out) deps.err("Signed out.");
  } finally {
    await app.close();
  }
  return { result: { status: "stopped" }, exit: 0 };
}

// `kp contact add <webid>` (specification 1.5, "Contacts"; task 4.1):
// the profile and the default agent read without sign-in and checked
// both ways (specification 1.3), shown, and entered after the owner
// confirms; without a terminal, `--confirm-default-agent` names the
// agent the owner checked. Grants nothing. Then whether the owner's
// agents read what the contact shares, and from which Pod (ADR-0055).
async function contactAddCommand(
  deps: Deps,
  person: string,
  given: {
    handle?: string;
    confirmDefaultAgent?: string;
    removeOldAgent?: boolean;
    pod?: string;
    noPod?: boolean;
  },
): Promise<CommandResult> {
  const options = checkContactOptions(given);
  const values = readStartValues(deps);
  const owner = startValue(values, "webid");
  const kp = `${podRoot(startValue(values, "pod"))}knowledge-pods/`;
  let checked: string;
  try {
    checked = checkAddress("webid", person);
  } catch (error) {
    if (error instanceof TypeError || error instanceof StartValuesError)
      throw notAWebId();
    throw error;
  }
  let shown: ShownContact;
  try {
    shown = await contactProfile(
      deps.fetch,
      checked,
      options.confirmDefaultAgent,
    );
  } catch (error) {
    // Removing the old agent needs only the WebID (specification 1.5):
    // a profile that names no agent that can be used, or cannot be read
    // at all, does not stop it.
    if (
      options.removeOldAgent !== true ||
      !(error instanceof CommandError) ||
      ![
        "no-default-agent",
        "default-agent-unclear",
        "agent-not-theirs",
        "contact-profile-unreadable",
      ].includes(error.code)
    )
      throw error;
    const session = await signInAsOwner(deps.keychain, owner);
    try {
      const removed = await contactRemoveOldAgent(
        { fetch: session.fetch, owner: session.webId, kp, report: deps.err },
        checked,
        {
          ...(options.handle === undefined ? {} : { handle: options.handle }),
          ...(given.pod === undefined ? {} : { pod: given.pod }),
          ...(given.noPod === true ? { noPod: true } : {}),
          publicFetch: deps.fetch,
        },
      );
      if (removed === undefined) throw error;
      return removed;
    } finally {
      await session.close();
    }
  }
  const session = await signInAsOwner(deps.keychain, owner);
  try {
    return await contactAdd(
      { fetch: session.fetch, owner: session.webId, kp, report: deps.err },
      shown,
      {
        ...(options.handle === undefined ? {} : { handle: options.handle }),
        ...(options.removeOldAgent === true ? { removeOldAgent: true } : {}),
        ...(given.pod === undefined ? {} : { pod: given.pod }),
        ...(given.noPod === true ? { noPod: true } : {}),
        publicFetch: deps.fetch,
      },
      deps.interactive
        ? {
            handle: async (proposed) => {
              const typed = (
                await deps.ask(
                  proposed === null ? "Handle: " : `Handle [${proposed}]: `,
                  false,
                )
              ).trim();
              return typed === "" ? proposed : typed;
            },
            confirm: async (handle) =>
              /^y(es)?$/i.test(
                (
                  await deps.ask(`Add ${handle} as a contact? [y/N] `, false)
                ).trim(),
              ),
            readsFrom: async (handle, current) => {
              const typed = (
                await deps.ask(
                  `Shall your agents read what ${handle} shares? ${current ? "[Y/n]" : "[y/N]"} `,
                  false,
                )
              ).trim();
              return typed === "" ? current : /^y(es)?$/i.test(typed);
            },
            pod: async (proposed) => {
              const typed = (
                await deps.ask(
                  proposed === null
                    ? "Pod root: "
                    : `Pod root [${printable(proposed)}]: `,
                  false,
                )
              ).trim();
              return typed === "" ? proposed : typed;
            },
            agentChange: (handle, agent, old) =>
              askAgentChange(deps, handle, agent, old),
            enterUnchecked: async (pod) =>
              /^y(es)?$/i.test(
                (
                  await deps.ask(
                    `${printable(pod)} answers only after sign-in, so it cannot be checked to be a Pod root. Enter it anyway? [y/N] `,
                    false,
                  )
                ).trim(),
              ),
          }
        : undefined,
    );
  } finally {
    await session.close();
  }
}

// `kp contact list`, printed one contact a line.
async function contactListCommand(
  deps: Deps,
  json: boolean,
): Promise<CommandResult> {
  const done = await asOwner(deps, contactList);
  const { contacts } = done.result as {
    contacts: (AddressBookEntry & { pod: string | null })[];
  };
  if (!json && contacts.length === 0) deps.err("No contacts.");
  if (!json)
    for (const c of contacts)
      deps.out(
        [
          c.handle,
          c.name ?? "-",
          c.person,
          c.defaultAgent ?? "-",
          c.pod ?? "no Pod entered",
        ]
          .map(printable)
          .join("  "),
      );
  return done;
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
      ...items.map(
        (i) => `  ${i.identifier}  [${i.sensitivity}]  ${shownItem(i)}`,
      ),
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
    // The fact on a line of its own, so that it cannot pass for the
    // question, which is asked below it.
    deps.err(`${i.identifier}:\n  ${shownItem(i)}`);
    let answer = "";
    while (!["r", "k", "a"].includes(answer))
      answer = (
        await deps.ask(
          `${i.identifier}: [r]elease, [k]eep private, release [a]ll the rest? `,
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

// The second look in a terminal (specification 1.5, "A review that
// stopped"), at items the owner tool listed: "stays released" or "keep
// private" for each; an empty answer leaves the item released.
async function askSecondLook(
  deps: Deps,
  items: ReleasedItem[],
): Promise<Record<string, SecondLook>> {
  const answers: Record<string, SecondLook> = {};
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
    throw new CommandError(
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
          throw new CommandError(
            "preferences-missing",
            "The Pod has no preferences document. Run kp init first.",
          );
        case "invalid":
          throw new CommandError(
            "preferences-invalid",
            "The preferences document in the Pod is no Turtle; nothing was changed. Fix or remove it, then run kp init.",
          );
        case "changed-elsewhere":
          throw new CommandError(
            "changed-elsewhere",
            "Changed on another device; run the command again.",
          );
        case "not-confirmed":
          throw new CommandError(
            "not-confirmed",
            "The preferences may have been written but could not be read back; nothing was written on this machine. Run the command again.",
          );
        case "unreachable":
          throw new CommandError(
            "server-unreachable",
            "The Solid server did not answer. Try again later. Nothing was changed.",
          );
        default:
          // A refusal (401, 403, 404, another status) or a document sent
          // without a version: nothing was written.
          throw new CommandError(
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
    throw new CommandError(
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
  const overridden = variable !== null && (deps.env[variable] ?? "") !== "";
  if (overridden)
    deps.err(
      `${variable} is set and overrides ${key} on this machine until it is unset.`,
    );
  // The memory server compares the classification only when it starts
  // (specification 1.4, "User settings"); a restart alone keeps the
  // value of the variable.
  if (inPod)
    deps.err(
      overridden
        ? `Unset ${variable ?? ""}, then restart the memory server in your harness so that it uses the new value.`
        : "Restart the memory server in your harness so that it uses the new value.",
    );
  return { result: { key, value: checked, file, pod: inPod }, exit: 0 };
}

// The code and message of a failure; never a secret (the messages of
// the libraries name none).
function failure(error: unknown): { code: string; message: string } {
  if (error instanceof CommandError || error instanceof SignInError)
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

// ------------------------------------------- the reading commands (O.1)
// The steps lie in owner-tool; here only the lines a person reads. The
// text the Pod holds goes through `printable`, so that no control
// character in an item or a name reaches the terminal.

const line = (parts: (string | number)[]) =>
  parts.map((p) => printable(String(p))).join("  ");

// The new text of `kp item edit`: given, or read from a file, not both.
function editText(deps: Deps, text: string | undefined, file: unknown): string {
  if ((text === undefined) === (typeof file !== "string"))
    throw new CommandError(
      "usage",
      "Give the new text or --file, not both.",
      2,
    );
  if (text !== undefined) return text;
  const content = deps.readFile(String(file));
  if (content === null)
    throw new CommandError(
      "file-unreadable",
      `${printable(String(file))} cannot be read.`,
      2,
    );
  return content;
}

// `kp item list`, one item a line.
async function itemListCommand(
  deps: Deps,
  options: Record<string, unknown>,
): Promise<CommandResult> {
  const done = await asOwner(deps, (ctx) =>
    itemList(ctx, {
      waiting: options.waiting === true,
      declined: options.declined === true,
      invalid: options.invalid === true,
      ...(typeof options.topic === "string" ? { topic: options.topic } : {}),
    }),
  );
  if (options.json === true) return done;
  const result = done.result as {
    items?: {
      identifier: string;
      topic: string | null;
      memoryType: string;
      state: string;
      content: string;
    }[];
    invalid?: { address: string; error: string }[];
  };
  if (result.invalid !== undefined) {
    if (result.invalid.length === 0) deps.err("No invalid items.");
    for (const d of result.invalid) deps.out(line([d.address, d.error]));
    return done;
  }
  const items = result.items ?? [];
  if (items.length === 0) deps.err("No items.");
  for (const i of items)
    deps.out(
      line([
        i.identifier,
        i.topic ?? "without a topic",
        i.memoryType,
        i.state,
        i.content,
      ]),
    );
  return done;
}

// `kp item show <id>`: the item's keys, then its versions.
async function itemShowCommand(
  deps: Deps,
  id: string,
  options: Record<string, unknown>,
): Promise<CommandResult> {
  const done = await asOwner(
    deps,
    (ctx) => itemShow(ctx, id),
    () => checkItemIdentifier(id),
  );
  if (options.json === true) return done;
  const result = done.result as {
    status: "ok" | "invalid";
    item?: Record<string, unknown>;
    versions?: { identifier: string; state: string; valid: boolean }[];
    address?: string;
    error?: string;
    document?: string;
  };
  if (result.status === "invalid") {
    deps.out(line([result.address ?? "", `fails ${result.error ?? ""}`]));
    deps.out(printable(result.document ?? ""));
    return done;
  }
  for (const [key, value] of Object.entries(result.item ?? {}))
    if (key !== "@context") deps.out(line([`${key}:`, JSON.stringify(value)]));
  deps.out("Versions, oldest first:");
  for (const v of result.versions ?? [])
    deps.out(line([v.identifier, v.state, v.valid ? "valid" : "not valid"]));
  return done;
}

// How the readers of a topic read in a line.
function readersText(r: {
  groups: string[];
  individual: number | null;
}): string {
  const people =
    r.individual === null
      ? "readers not known"
      : r.individual === 1
        ? "1 person"
        : `${r.individual.toString()} people`;
  return [...r.groups, people].join(", ");
}

// `kp topic list`, one topic a line.
async function topicListCommand(
  deps: Deps,
  options: Record<string, unknown>,
): Promise<CommandResult> {
  const done = await asOwner(deps, topicList);
  if (options.json === true) return done;
  const { topics } = done.result as {
    topics: {
      identifier: string;
      label: string;
      renamed: boolean;
      readers: {
        groups: string[];
        people: string[];
        individual: number | null;
      };
      items: number;
    }[];
  };
  for (const t of topics)
    deps.out(
      line([
        t.identifier,
        t.label,
        t.readers.groups.length === 0 && t.readers.individual === null
          ? "not shared"
          : readersText(t.readers),
        `${t.items.toString()} items`,
        ...(t.renamed ? ["rename pending"] : []),
      ]),
    );
  return done;
}

// `kp share list [<topic>]`, one topic a line, then its readers.
// Which reader a sharing command names: exactly one of --contact and
// --group.
function oneReader(options: Record<string, unknown>): "contact" | "group" {
  const contact = typeof options.contact === "string";
  const group = typeof options.group === "string";
  if (contact === group)
    throw new CommandError(
      "usage",
      "Name the reader with --contact <handle> or --group <group>, one of them.",
      2,
    );
  return group ? "group" : "contact";
}

// How a command asks about readers in a terminal; without one, nothing
// is asked.
function groupQuestions(deps: Deps): GroupQuestions {
  return {
    checkProfile: profileCheckWith(deps.fetch),
    ...(deps.interactive
      ? {
          decide: (items, readers) => askDecisions(deps, items, readers),
          recheck: (items) => askSecondLook(deps, items),
          ask: async (groupId, person, topics) =>
            /^y(es)?$/i.test(
              (
                await deps.ask(
                  `The addition of ${printable(person)} to ${groupId} is not in effect in ${topics.join(", ")}. Complete it (y), or take them out of ${groupId} (n)? [y/N] `,
                  false,
                )
              ).trim(),
            ),
        }
      : {}),
  };
}

// `kp group list`, one group a line, its members and topics below.
async function groupListCommand(
  deps: Deps,
  options: Record<string, unknown>,
): Promise<CommandResult> {
  const done = await asOwner(deps, groupList);
  if (options.json === true) return done;
  const { groups } = done.result as {
    groups: {
      id: string;
      name: string | null;
      valid: boolean;
      problem?: string;
      members: { handle: string | null; person: string }[];
      topics: { topic: string; state: string }[];
    }[];
  };
  if (groups.length === 0) deps.err("No groups.");
  for (const g of groups) {
    deps.out(
      line([
        g.id,
        g.name === null ? "-" : `"${g.name}"`,
        ...(g.valid ? [] : [`not valid (${g.problem ?? ""})`]),
      ]),
    );
    for (const m of g.members) deps.out(line([" ", m.handle ?? m.person]));
    for (const t of g.topics)
      deps.out(
        line([
          " ",
          t.topic,
          t.state === "granted" ? "reads" : `${t.state}, not finished`,
        ]),
      );
  }
  return done;
}

async function shareListCommand(
  deps: Deps,
  topic: string | undefined,
  options: Record<string, unknown>,
): Promise<CommandResult> {
  const done = await asOwner(deps, (ctx) => shareList(ctx, topic));
  if (options.json === true) return done;
  const { topics } = done.result as {
    topics: {
      topic: string;
      groups: string[];
      individual: number | null;
      readers: { handle: string | null; person: string; state: string }[];
      groupReaders?: { group: string; state: string }[];
      review: boolean;
    }[];
  };
  if (topics.length === 0) deps.err("No topic is shared.");
  for (const t of topics) {
    deps.out(
      line([
        t.topic,
        readersText(t),
        ...(t.review
          ? ["review not finished: its new items are held back"]
          : []),
      ]),
    );
    for (const g of t.groupReaders ?? [])
      deps.out(
        line([
          " ",
          `group ${g.group}`,
          g.state === "granted" ? "reads" : `${g.state}, not finished`,
        ]),
      );
    for (const r of t.readers)
      deps.out(
        line([
          " ",
          r.handle ?? r.person,
          r.state === "granted" ? "reads" : `${r.state}, not finished`,
        ]),
      );
  }
  return done;
}

// `kp agent list`: the default agent and its credentials file here.
async function agentListCommand(
  deps: Deps,
  options: Record<string, unknown>,
): Promise<CommandResult> {
  const local =
    deps.readCredentials(credentialsPath(deps, "default"))?.webId ?? null;
  const done = await asOwner(deps, (ctx) => agentList(ctx, local));
  if (options.json === true) return done;
  const { agents } = done.result as {
    agents: {
      name: string;
      webId: string;
      default: boolean;
      credentialsValid: boolean;
    }[];
  };
  if (agents.length === 0)
    deps.err("No agent. Create one with `kp agent add --default`.");
  for (const a of agents)
    deps.out(
      line([
        a.name,
        a.webId,
        a.default ? "default agent" : "not named in the profile",
        a.credentialsValid
          ? "credentials file valid"
          : "no valid credentials file on this machine",
      ]),
    );
  return done;
}

// ---------------------------------------------- the item commands (O.2)

// The question of `kp item move` before an item waits: who reads the
// target (ADR-0044), and release or keep private, asked until answered.
async function askMove(deps: Deps, q: MoveQuestion): Promise<Decision> {
  const where = [
    q.topic,
    ...(q.readers === null ? [] : [`read by ${readersText(q.readers)}`]),
    ...(q.rule ? ["where it becomes a rule for your agents"] : []),
  ].join(", ");
  deps.err(`${q.identifier}:\n  ${printableLine(q.content)}`);
  let answer = "";
  while (!["r", "k"].includes(answer))
    answer = (
      await deps.ask(
        `Move ${q.identifier} into ${printable(where)}: [r]elease or [k]eep private? `,
        false,
      )
    )
      .trim()
      .toLowerCase();
  return answer === "r" ? "release" : "keep-private";
}

// The question of `kp item delete`: what goes, and that it is for good.
async function askDelete(
  deps: Deps,
  q: { identifier: string; earlier: number; keepEarlier: boolean },
): Promise<boolean> {
  const also =
    q.earlier === 0
      ? ""
      : q.keepEarlier
        ? ` and withdraw its ${q.earlier.toString()} earlier versions`
        : ` with its ${q.earlier.toString()} earlier versions`;
  const answer = await deps.ask(
    `Delete ${q.identifier}${also} for good? This cannot be undone. [y/N] `,
    false,
  );
  return /^y(es)?$/i.test(answer.trim());
}

// `kp privacy edit`: the editor opens privacy.md; an invalid file names
// what is wrong and opens again with the owner's text, until it is valid
// or the owner says no (Lukas, 2026-12-05).
function privacyEditCommand(deps: Deps): Promise<CommandResult> {
  return asOwner(
    deps,
    async (ctx) => {
      const shown = (await privacyShow(ctx)).result as {
        content: string;
        version: string;
      };
      let text = shown.content;
      for (;;) {
        const edited = await deps.editText!(text);
        if (edited === null)
          throw new CommandError(
            "editor-failed",
            "The editor did not finish; nothing is written.",
          );
        try {
          return await privacyWrite(ctx, edited, shown.version);
        } catch (error) {
          if (
            !(error instanceof CommandError) ||
            error.code !== "privacy-invalid"
          )
            throw error;
          deps.err(error.message);
          const again = await deps.ask(
            "Open it again with your text? [Y/n] ",
            false,
          );
          if (/^n(o)?$/i.test(again.trim())) throw error;
          text = edited;
        }
      }
    },
    () => {
      if (!deps.interactive || deps.editText === undefined)
        throw new CommandError(
          "usage",
          "kp privacy edit needs a terminal and an editor ($VISUAL or $EDITOR); without one use kp privacy ask and kp privacy threshold.",
          2,
        );
    },
  );
}

// ------------------------------------------ the memory commands (3.4)
// kp remember, kp recall and kp promote (specification 1.5, "Memory"):
// they start the memory server as the agent, as `kp app` does, call its
// tool and print its result, the text or, with --json, its structured
// result. Its confirmation question is asked here, on standard error,
// instead of through a form; without a terminal the client declares no
// elicitation, so nothing is asked and the items wait (specification
// 1.4). The memory server's own limit of 10 minutes for an answer holds
// on the terminal too.

type Answer = Awaited<
  ReturnType<NonNullable<Parameters<typeof connectMemoryServer>[2]>>
>;

const historyWarning =
  "The text was given as an argument and may be in the shell history; give it as - to read it from standard input.";

const gaveUpSentence =
  "The memory server gave the question up; what was not answered waits for the owner tool (kp item release, kp item keep-private).";

/** One sentence a line, without a control character of the Pod's text. */
const printLines = (print: (text: string) => void, text: string) => {
  for (const part of text.split("\n")) print(printable(part));
};

// The question of the memory server, one item after the other: a choice
// by its number or its words, Enter to leave the item out, so that it
// waits. An end of standard input breaks the question off, as Ctrl-C
// does: every item waits, also one answered before (Lukas, 2026-12-21).
// `stop` ends it when the memory server gave it up.
async function askOnTerminal(
  deps: Deps,
  question: Question,
  stop: Promise<void>,
): Promise<Answer> {
  const schema = (
    question as {
      requestedSchema?: {
        properties?: Record<string, { enum?: unknown; title?: unknown }>;
      };
    }
  ).requestedSchema;
  printLines(deps.err, question.message);
  const content: Record<string, string> = {};
  const stopped = stop.then(() => null);
  for (const [key, field] of Object.entries(schema?.properties ?? {})) {
    const choices = Array.isArray(field.enum)
      ? field.enum.filter((c): c is string => typeof c === "string")
      : [];
    if (choices.length === 0) continue;
    deps.err(
      `${printable(key)}: ${printableLine(typeof field.title === "string" ? field.title : "")}`,
    );
    deps.err(
      `  ${choices.map((c, i) => `${(i + 1).toString()}) ${printable(c)}`).join("  ")}`,
    );
    for (;;) {
      // An ended input breaks the question off, also right after it
      // handed on an answer: no item takes an answer then.
      if (deps.inputEnded?.() === true) return { action: "cancel" };
      let typed: string | null;
      try {
        typed = await Promise.race([
          deps.ask(
            `Choose 1 to ${choices.length.toString()}, or Enter to leave it waiting: `,
            false,
          ),
          stopped,
        ]);
      } catch {
        return { action: "cancel" };
      }
      if (typed === null || deps.inputEnded?.() === true)
        return { action: "cancel" };
      const answer = typed.trim();
      if (answer === "") break;
      const chosen = /^\d+$/.test(answer)
        ? choices[Number(answer) - 1]
        : choices.find((c) => c.toLowerCase() === answer.toLowerCase());
      if (chosen !== undefined) {
        content[key] = chosen;
        break;
      }
      deps.err("That is no choice: type a number from the list, or Enter.");
    }
  }
  return { action: "accept", content };
}

async function memoryCommand(
  deps: Deps,
  agent: string,
  name: "remember" | "recall" | "promote",
  args: Record<string, unknown>,
  json: boolean,
  fromArgument: boolean,
): Promise<CommandResult> {
  // A question still open when the call ends was given up by the memory
  // server, whose cancel the client may not hear (the SDK drops a cancel
  // of the request with id 0, which its first question has).
  let open = 0;
  let saidGivenUp = false;
  let endCall: () => void = () => {};
  const callEnded = new Promise<void>((resolve) => {
    endCall = resolve;
  });
  const givenUp = () => {
    if (saidGivenUp) return;
    saidGivenUp = true;
    deps.err(gaveUpSentence);
  };
  // A text read from standard input leaves the terminal itself for the
  // answers; without one, the memory server asks nothing.
  const canAsk =
    deps.interactive ||
    (name === "remember" &&
      !fromArgument &&
      deps.answersFromTerminal?.() === true);
  const ask = canAsk
    ? async (question: Question, gaveUp: AbortSignal): Promise<Answer> => {
        open += 1;
        const stop = new Promise<void>((resolve) => {
          if (gaveUp.aborted) resolve();
          gaveUp.addEventListener("abort", () => resolve(), { once: true });
          void callEnded.then(resolve);
        });
        try {
          const answer = await askOnTerminal(deps, question, stop);
          if (gaveUp.aborted) givenUp();
          return answer;
        } finally {
          open -= 1;
        }
      }
    : undefined;
  const transport = (deps.memoryTransport ?? memoryServerTransport)(agent);
  const memory = await connectMemoryServer(transport, agent, ask);
  let outcome: Awaited<ReturnType<typeof memory.call>>;
  try {
    outcome = await memory.call(name, args);
  } catch {
    throw new CommandError(
      "memory-server-failed",
      `The memory server did not complete ${name}.`,
    );
  } finally {
    if (open > 0) givenUp();
    endCall();
    await memory.close().catch(() => {});
  }
  if (outcome.isError) {
    // A tool error reads "<code>: <message>" (specification 1.4).
    const split = /^([a-z][a-z0-9-]*): (.*)$/s.exec(outcome.text);
    const code = split?.[1] ?? "failed";
    let message = split?.[2] ?? outcome.text;
    if (code === "secret-found" && fromArgument)
      message +=
        " The text was an argument, so it may be in the shell history.";
    throw new CommandError(code, printable(message));
  }
  if (!json) printLines(deps.out, outcome.text);
  return { result: outcome.structured ?? {}, exit: 0 };
}

const collect = (value: string, previous: string[]) => [...previous, value];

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
        const extra = error instanceof CommandError ? error.extra : {};
        if (json)
          deps.out(JSON.stringify({ error: { code, message, ...extra } }));
        else deps.err(message);
        exit = error instanceof CommandError ? error.exit : 1;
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
  const agent = program
    .command("agent")
    .description("The owner's agents (specification 1.3)");
  agent
    .command("list")
    .description(
      "The default agent with its WebID and whether its credentials file is valid",
    )
    .option("--json", "print one JSON object")
    .action(action((options) => agentListCommand(deps, options)));
  agent
    .command("add")
    .description("Create the default agent")
    .requiredOption("--default", "the default agent (role agents come later)")
    .option("--json", "print one JSON object")
    .action(
      action(async () => {
        const { webId, created } = await withAccount(deps, (accounts) =>
          addDefaultAgent(deps, accounts),
        );
        return { result: { webId, created }, exit: 0 };
      }),
    );
  agent
    .command("replace-default")
    .description(
      "Delete the default agent's credentials on every machine and create new ones here; its address stays",
    )
    .option("--json", "print one JSON object")
    .action(
      action(async () => {
        const { webId, deletedCredentials } = await withAccount(
          deps,
          (accounts) => addDefaultAgent(deps, accounts, true),
        );
        return { result: { webId, deletedCredentials }, exit: 0 };
      }),
    );
  program
    .command("init")
    .description("Set up the Pod in the layout of specification 1.2")
    .option("--json", "print one JSON object")
    .action(action(() => init(deps)));
  program
    .command("app")
    .description(
      "Start the local app on 127.0.0.1 and open it in the browser (ADR-0063)",
    )
    .option("--port <n>", "the port on 127.0.0.1", "4280")
    .option("--no-open", "print the address only")
    .action(action((options) => appCommand(deps, options)));
  program
    .command("remember")
    .description(
      "Store what the agent should remember, as the memory server's remember does (specification 1.5)",
    )
    .argument("<content>", "the text, or - to read it from standard input")
    .option("--agent <name>", "the agent", "default")
    .option("--json", "print one JSON object")
    .action((given: string, options: Record<string, unknown>) =>
      action(async () => {
        const fromArgument = given !== "-";
        if (fromArgument) deps.err(historyWarning);
        const content = fromArgument
          ? given
          : await (deps.readInput ?? (() => Promise.resolve("")))();
        return memoryCommand(
          deps,
          String(options.agent),
          "remember",
          { content },
          options.json === true,
          fromArgument,
        );
      })(options),
    );
  program
    .command("recall")
    .description(
      "Find what the agent remembers, as the memory server's recall does (specification 1.5)",
    )
    .argument("<query>", "the words to look for")
    .option("--topic <id>", "a topic to look in (repeatable)", collect, [])
    .option("--limit <n>", "the most items to return")
    .option("--agent <name>", "the agent", "default")
    .option("--json", "print one JSON object")
    .action((query: string, options: Record<string, unknown>) =>
      action(async () => {
        const topics = options.topic as string[];
        // Commander gives an option's value as a string.
        const limit = options.limit as string | undefined;
        if (limit !== undefined && !/^\d+$/.test(limit))
          throw new CommandError("usage", "--limit takes a whole number.", 2);
        return memoryCommand(
          deps,
          String(options.agent),
          "recall",
          {
            query,
            ...(topics.length === 0 ? {} : { topics }),
            ...(limit === undefined ? {} : { limit: Number(limit) }),
          },
          options.json === true,
          false,
        );
      })(options),
    );
  program
    .command("promote")
    .description(
      "Move an item of the agent into a topic, as the memory server's promote does (specification 1.5)",
    )
    .argument("<id>", "the item's identifier")
    .argument("<topic>", "the topic")
    .option("--agent <name>", "the agent", "default")
    .option("--json", "print one JSON object")
    .action((id: string, topic: string, options: Record<string, unknown>) =>
      action(() =>
        memoryCommand(
          deps,
          String(options.agent),
          "promote",
          { item: id, target: topic },
          options.json === true,
          false,
        ),
      )(options),
    );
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
    .option(
      "--remove-old-agent",
      "for a contact whose profile names another default agent: remove the old one",
    )
    .option(
      "--pod <url>",
      "the contact's Pod root your agents read from (ADR-0055)",
    )
    .option("--no-pod", "your agents read nothing from the contact's Pod")
    .option("--json", "print one JSON object")
    .action((person: string, options: Record<string, unknown>) =>
      action(() =>
        contactAddCommand(deps, person, {
          ...(typeof options.handle === "string"
            ? { handle: options.handle }
            : {}),
          ...(typeof options.confirmDefaultAgent === "string"
            ? { confirmDefaultAgent: options.confirmDefaultAgent }
            : {}),
          ...(options.removeOldAgent === true ? { removeOldAgent: true } : {}),
          ...(typeof options.pod === "string" ? { pod: options.pod } : {}),
          ...(options.pod === false ? { noPod: true } : {}),
        }),
      )(options),
    );
  contact
    .command("list")
    .description(
      "Handle, name, WebID, default agent and Pod read from of every contact",
    )
    .option("--json", "print one JSON object")
    .action(
      action((options) => contactListCommand(deps, options.json === true)),
    );
  contact
    .command("remove")
    .description(
      "Remove a contact who reads nothing; their Pod leaves the source list first",
    )
    .argument("<handle>")
    .option("--json", "print one JSON object")
    .action((handle: string, options: Record<string, unknown>) =>
      action(() =>
        asOwner(
          deps,
          (ctx) => contactRemoveCommand(ctx, handle),
          () => checkHandle(handle),
        ),
      )(options),
    );

  const share = program
    .command("share")
    .description("Who reads a topic (specification 1.5, Sharing)");
  share
    .command("add")
    .description(
      "Give a topic a reader; for its first reader, the review before the first reader runs first",
    )
    .argument("<topic>")
    .option("--contact <handle>", "the contact who reads it")
    .option("--group <group>", "the group that reads it")
    .option("--every-role", "the contact's WebID and confirmed default agent")
    .option("--role <agent>", "one role agent (after the prototype)")
    .option("--json", "print one JSON object")
    .action((topic: string, options: Record<string, unknown>) =>
      action(() =>
        oneReader(options) === "group"
          ? asOwner(deps, (ctx) =>
              shareAddGroupCommand(
                ctx,
                topic,
                String(options.group),
                groupQuestions(deps),
              ),
            )
          : asOwner(deps, (ctx) =>
              shareAddCommand(
                ctx,
                topic,
                {
                  contact: String(options.contact),
                  everyRole: options.everyRole === true,
                  ...(typeof options.role === "string"
                    ? { role: options.role }
                    : {}),
                },
                groupQuestions(deps),
              ),
            ),
      )(options),
    );
  share
    .command("list")
    .description(
      "Readers per topic, changes not finished, and reviews not finished",
    )
    .argument("[topic]")
    .option("--json", "print one JSON object")
    .action((topic: string | undefined, options: Record<string, unknown>) =>
      action(() => shareListCommand(deps, topic, options))(options),
    );
  share
    .command("remove")
    .description("Take a topic away from a contact or a group")
    .argument("<topic>")
    .option("--contact <handle>", "the contact who reads it")
    .option("--group <group>", "the group that reads it")
    .option("--json", "print one JSON object")
    .action((topic: string, options: Record<string, unknown>) =>
      action(() =>
        oneReader(options) === "group"
          ? asOwner(deps, (ctx) =>
              shareRemoveGroupCommand(ctx, topic, String(options.group)),
            )
          : asOwner(deps, (ctx) =>
              shareRemoveCommand(ctx, topic, String(options.contact)),
            ),
      )(options),
    );
  share
    .command("cancel")
    .description("End a review before the first reader that is not finished")
    .argument("<topic>")
    .option("--json", "print one JSON object")
    .action((topic: string, options: Record<string, unknown>) =>
      action(() => asOwner(deps, (ctx) => shareCancelCommand(ctx, topic)))(
        options,
      ),
    );

  const group = program
    .command("group")
    .description("Personal groups of readers (specification 1.5, Groups)");
  group
    .command("list")
    .description("Groups, their names, members and the topics they read")
    .option("--json", "print one JSON object")
    .action(action((options) => groupListCommand(deps, options)));
  group
    .command("add")
    .description("Create an empty group with a required, unique name")
    .argument("<id>")
    .requiredOption("--name <text>", "the name your agents see")
    .option("--json", "print one JSON object")
    .action((id: string, options: Record<string, unknown>) =>
      action(() =>
        asOwner(deps, (ctx) =>
          groupAddCommand(ctx, id, String(options.name), groupQuestions(deps)),
        ),
      )(options),
    );
  group
    .command("rename")
    .description("Give a group another name")
    .argument("<id>")
    .argument("<name>")
    .option("--json", "print one JSON object")
    .action((id: string, name: string, options: Record<string, unknown>) =>
      action(() =>
        asOwner(deps, (ctx) =>
          groupRenameCommand(ctx, id, name, groupQuestions(deps)),
        ),
      )(options),
    );
  group
    .command("remove")
    .description("Delete a group that reads no topic")
    .argument("<id>")
    .option("--json", "print one JSON object")
    .action((id: string, options: Record<string, unknown>) =>
      action(() => asOwner(deps, (ctx) => groupRemoveCommand(ctx, id)))(
        options,
      ),
    );
  const member = group.command("member").description("The people of a group");
  member
    .command("add")
    .description("Add a contact to a group; they read every topic it reads")
    .argument("<group>")
    .argument("<handle>")
    .option("--every-role", "the contact's WebID and confirmed default agent")
    .option("--role <agent>", "one role agent (after the prototype)")
    .option("--json", "print one JSON object")
    .action(
      (groupId: string, handle: string, options: Record<string, unknown>) =>
        action(() =>
          asOwner(deps, (ctx) =>
            groupMemberAddCommand(
              ctx,
              groupId,
              handle,
              {
                everyRole: options.everyRole === true,
                ...(typeof options.role === "string"
                  ? { role: options.role }
                  : {}),
              },
              groupQuestions(deps),
            ),
          ),
        )(options),
    );
  member
    .command("remove")
    .description("Take a contact out of a group, and out of its topics")
    .argument("<group>")
    .argument("<handle>")
    .option("--json", "print one JSON object")
    .action(
      (groupId: string, handle: string, options: Record<string, unknown>) =>
        action(() =>
          asOwner(deps, (ctx) =>
            groupMemberRemoveCommand(ctx, groupId, handle),
          ),
        )(options),
    );
  program
    .command("sync")
    .description(
      "Compare and correct group blocks, grant directories, the list of shared topics and the source list, and check the contacts' profiles",
    )
    .option("--json", "print one JSON object")
    .action(
      action(() =>
        asOwner(deps, (ctx) => syncCommand(ctx, groupQuestions(deps))),
      ),
    );
  addProjectCommands(program, {
    ask: deps.ask,
    out: deps.out,
    err: deps.err,
    fetch: deps.fetch,
    person: () => startValue(readStartValues(deps), "webid"),
    pod: () => podRoot(startValue(readStartValues(deps), "pod")),
    interactive: deps.interactive,
    signedIn: (run) =>
      asOwner(deps, (ctx) => run({ fetch: ctx.fetch, webId: ctx.owner })),
    action,
  });
  const item = program
    .command("item")
    .description(
      "The owner's items and decisions on them (specification 1.5, Items)",
    );
  item
    .command("list")
    .description(
      "Items with identifier, topic, type, state and the first 80 characters",
    )
    .option("--waiting", "only the items that wait for a decision")
    .option("--declined", "only the items kept private")
    .option("--invalid", "the documents that fail a check, with the check")
    .option("--topic <id>", "only the items of one topic")
    .option("--json", "print one JSON object")
    .action(action((options) => itemListCommand(deps, options)));
  item
    .command("move")
    .description(
      "Move an item into another topic; into one others read it waits for your release",
    )
    .argument("<id>")
    .argument("<topic>")
    .option("--json", "print one JSON object")
    .action((id: string, topic: string, options: Record<string, unknown>) =>
      action(() =>
        asOwner(
          deps,
          (ctx) =>
            itemMoveCommand(
              ctx,
              id,
              topic,
              deps.interactive ? (q) => askMove(deps, q) : undefined,
            ),
          () => checkItemIdentifier(id),
        ),
      )(options),
    );
  item
    .command("assign-topic")
    .description("Give an item without a topic its topic")
    .argument("<id>")
    .argument("<topic>")
    .option(
      "--move-if-unread",
      "move it into the topic at once if nobody reads it; otherwise it waits",
    )
    .option("--json", "print one JSON object")
    .action((id: string, topic: string, options: Record<string, unknown>) =>
      action(() =>
        asOwner(
          deps,
          (ctx) =>
            itemAssignTopicCommand(ctx, id, topic, {
              moveIfUnread: options.moveIfUnread === true,
            }),
          () => checkItemIdentifier(id),
        ),
      )(options),
    );
  item
    .command("withdraw")
    .description(
      "Mark an item withdrawn: kept as an earlier version, no longer used",
    )
    .argument("<id>")
    .option("--json", "print one JSON object")
    .action((id: string, options: Record<string, unknown>) =>
      action(() =>
        asOwner(
          deps,
          (ctx) => itemWithdrawCommand(ctx, id),
          () => checkItemIdentifier(id),
        ),
      )(options),
    );
  item
    .command("edit")
    .description(
      "Write a new version of an item with new text; a released one stays released",
    )
    .argument("<id>")
    .argument("[text]")
    .option("--file <path>", "read the new text from a file")
    .option(
      "--release",
      "save it in a topic with readers without asking; they see it at once",
    )
    .option(
      "--reader <name>",
      "with --release, required: a reader you were shown; another set of readers asks again (repeat for each)",
      (name: string, names: string[] = []) => [...names, name],
    )
    .option("--json", "print one JSON object")
    .action(
      (
        id: string,
        text: string | undefined,
        options: Record<string, unknown>,
      ) => {
        let content = "";
        return action(() =>
          asOwner(
            deps,
            (ctx) =>
              itemEditCommand(
                ctx,
                id,
                content,
                {
                  release: options.release === true,
                  ...(Array.isArray(options.reader)
                    ? { readers: options.reader as string[] }
                    : {}),
                },
                deps.interactive
                  ? async (topic, readers) =>
                      /^y(es)?$/i.test(
                        (
                          await deps.ask(
                            `${topic} is read by ${readers.length === 0 ? "others" : readers.join(", ")}; they see the new text at once. Save it? [y/N] `,
                            false,
                          )
                        ).trim(),
                      )
                  : undefined,
              ),
            () => {
              checkItemIdentifier(id);
              content = editText(deps, text, options.file);
            },
          ),
        )(options);
      },
    );
  item
    .command("delete")
    .description(
      "Delete an item for good, with its earlier versions; asks first",
    )
    .argument("<id>")
    .option("--keep-earlier", "withdraw the earlier versions instead")
    .option(
      "--confirm-delete <id>",
      "repeats the identifier (needed without a terminal)",
    )
    .option("--json", "print one JSON object")
    .action((id: string, options: Record<string, unknown>) =>
      action(() =>
        asOwner(
          deps,
          (ctx) =>
            itemDeleteCommand(ctx, id, {
              keepEarlier: options.keepEarlier === true,
              confirmation: deps.interactive
                ? { ask: (q) => askDelete(deps, q) }
                : {
                    repeated:
                      typeof options.confirmDelete === "string"
                        ? options.confirmDelete
                        : undefined,
                  },
            }),
          () => checkItemIdentifier(id),
        ),
      )(options),
    );
  item
    .command("show")
    .description("One item in full, with its chain of versions")
    .argument("<id>")
    .option("--json", "print one JSON object")
    .action((id: string, options: Record<string, unknown>) =>
      action(() => itemShowCommand(deps, id, options))(options),
    );
  const privacy = program
    .command("privacy")
    .description("privacy.md: the owner's policy (ADR-0010, ADR-0024)");
  privacy
    .command("show")
    .description("Print privacy.md")
    .option(
      "--json",
      "print one JSON object, with its version and what is wrong",
    )
    .action(
      action(async (options) => {
        const done = await asOwner(deps, privacyShow);
        if (options.json === true) return done;
        const shown = done.result as {
          content: string;
          problem?: { line: number | null; message: string };
        };
        deps.out(shown.content.replace(/\n$/, ""));
        if (shown.problem !== undefined)
          deps.err(
            `privacy.md is not valid${shown.problem.line === null ? "" : ` (line ${shown.problem.line.toString()})`}: ${shown.problem.message}.`,
          );
        return { result: {}, exit: 0 };
      }),
    );
  privacy
    .command("edit")
    .description("Open privacy.md in $VISUAL or $EDITOR; written only if valid")
    .option("--json", "print one JSON object")
    .action(action(() => privacyEditCommand(deps)));
  const ask = privacy
    .command("ask")
    .description("The topics whose items always wait for your confirmation");
  for (const change of ["add", "remove"] as const)
    ask
      .command(change)
      .description(
        change === "add"
          ? "Items of the topic always wait for confirmation once it has readers"
          : "Items of the topic wait only when a rule of ADR-0014 holds",
      )
      .argument("<topic>")
      .option("--json", "print one JSON object")
      .action((topic: string, options: Record<string, unknown>) =>
        action(() =>
          asOwner(
            deps,
            (ctx) => privacyAskCommand(ctx, change, topic),
            () => checkTopicIdentifier(topic),
          ),
        )(options),
      );
  privacy
    .command("threshold")
    .description("Set confidence_threshold, strictly between 0 and 1")
    .argument("<number>")
    .option("--json", "print one JSON object")
    .action((value: string, options: Record<string, unknown>) =>
      action(() =>
        asOwner(
          deps,
          (ctx) => privacyThresholdCommand(ctx, value),
          () => checkThreshold(value),
        ),
      )(options),
    );

  const topic = program
    .command("topic")
    .description("The owner's topics (specification 1.5, Topics)");
  topic
    .command("list")
    .description("Topics with label, readers and number of items")
    .option("--json", "print one JSON object")
    .action(action((options) => topicListCommand(deps, options)));
  topic
    .command("add")
    .description("Add a topic: its container, then its entry in the list")
    .argument("<id>")
    .option("--label <text>", "the name shown for it")
    .option("--json", "print one JSON object")
    .action((id: string, options: Record<string, unknown>) =>
      action(() =>
        asOwner(
          deps,
          (ctx) =>
            topicAddCommand(
              ctx,
              id,
              typeof options.label === "string" ? options.label : null,
            ),
          () => checkTopicIdentifier(id),
        ),
      )(options),
    );
  topic
    .command("rename")
    .description(
      "Rename a topic: its items move to a new container with the same readers",
    )
    .argument("<old>")
    .argument("<new>")
    .option("--json", "print one JSON object")
    .action((from: string, to: string, options: Record<string, unknown>) =>
      action(() =>
        asOwner(
          deps,
          (ctx) =>
            topicRenameCommand(
              ctx,
              from,
              to,
              deps.interactive
                ? async (question) =>
                    /^y(es)?$/i.test((await deps.ask(question, false)).trim())
                : undefined,
              groupQuestions(deps),
            ),
          () => {
            checkTopicIdentifier(from);
            checkTopicIdentifier(to);
          },
        ),
      )(options),
    );
  topic
    .command("remove")
    .description(
      "Remove an empty topic; its readers are taken out first (kp share remove)",
    )
    .argument("<id>")
    .option("--json", "print one JSON object")
    .action((id: string, options: Record<string, unknown>) =>
      action(() =>
        asOwner(
          deps,
          (ctx) => topicRemoveCommand(ctx, id),
          () => checkTopicIdentifier(id),
        ),
      )(options),
    );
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
        action(() =>
          asOwner(
            deps,
            (ctx) => itemDecisionCommand(ctx, id, decision),
            () => checkItemIdentifier(id),
          ),
        )(options),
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
