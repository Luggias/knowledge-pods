// `kp project create` (task P.1; specification "Project Pod and shared
// groups", "Creating a Project Pod"; ADR-0001, ADR-0079, ADR-0081): the
// Project Pod's own account on a Solid server the team chooses, its
// Pod, the containers `<kp>`, `<kp>memory/` and `<kp>groups/`, the root
// ACL with the creator's own WebID in `#owners` and the ACLs of the
// three containers. The account's email and password come from the
// creator, who keeps them (ADR-0081); this library keeps neither, and
// the client credentials it makes for the setup are deleted at the end.
// What exists is read and kept, so a run that stopped is completed by
// running it again, and a second run changes nothing.
import { aclAddress, webId, write } from "@knowledge-pods/core";
import {
  accountLogin,
  accountLogout,
  createAccount,
  createClientCredentials,
  createPasswordLogin,
  createPod,
  deleteClientCredentials,
  issuerOrigin,
  listClientCredentials,
  listPods,
  listWebIds,
  type Account,
  type AccountFailure,
  type CreatedCredentials,
} from "./account.js";
import {
  blockSubject,
  hasBlock,
  readAcl,
  withBlock,
  writeAcl,
  type BlockSpec,
} from "./project-acl.js";

/** The name of the setup credentials (specification, confirmed). */
export const projectSetupName = "knowledge-pods project setup";

/**
 * Whether a set of client credentials is a setup set of `kp project
 * create`: CSS turns the name into the start of the id, spaces into
 * hyphens, followed by `_` and a UUID of its own (measured on 7.3.0).
 */
export const isProjectSetupSet = (id: string) =>
  id.startsWith("knowledge-pods-project-setup_");

export interface ProjectCreateOptions {
  /** The Solid server's base address, where `.account/` lies. */
  server: string;
  /** The name of the Pod. */
  name: string;
  /** Email and password of the Project Pod's account, kept by the creator. */
  email: string;
  password: string;
  /** The creator's own WebID, the first owner. */
  creator: string;
  /** A fetch that is not signed in, for the account interface. */
  fetch: typeof fetch;
  /** Signs in with the setup credentials, in memory only. */
  signIn: (
    credentials: CreatedCredentials,
  ) => Promise<{ fetch: typeof fetch; close: () => Promise<void> }>;
}

export type ProjectCreateResult =
  /** The Project Pod is complete: `root` and its own `webId`. */
  | { status: "created"; root: string; webId: string }
  /** The email has a login with another password. */
  | { status: "login-refused" }
  /** Another account holds a Pod of that name. */
  | { status: "project-name-taken" }
  /** The account holds a Pod of that name but no WebID in it. */
  | { status: "project-pod-unclear" }
  /** The account holds the creator's own WebID: their personal one. */
  | { status: "project-pod-own" }
  | { status: "account-foreign-address" }
  | { status: "account-failed"; httpStatus: number }
  | { status: "server-unreachable" }
  /**
   * A resource of the Pod could not be created or written as it should;
   * `address` names it. Running the command again goes on from there.
   */
  | {
      status: "incomplete";
      address: string;
      reason: string;
      /** The address is that of setup credentials left behind. */
      credentials?: true;
    };

function accountResult(failure: AccountFailure): ProjectCreateResult {
  switch (failure.status) {
    case "wrong-login":
      return { status: "login-refused" };
    case "foreign-address":
      return { status: "account-foreign-address" };
    case "unreachable":
      return { status: "server-unreachable" };
    case "failed":
      return { status: "account-failed", httpStatus: failure.httpStatus };
  }
}

// Whether a Pod root of the account is the Pod of that name: in a path
// (`<server><name>/`) or as a host (`<name>.<server host>`).
function isPodNamed(pod: string, server: string, name: string): boolean {
  const root = new URL(pod);
  const base = new URL(server);
  return (
    root.search === "" &&
    root.hash === "" &&
    ((root.origin === base.origin && root.pathname === `/${name}/`) ||
      (root.protocol === base.protocol &&
        root.host === `${name}.${base.host}` &&
        root.pathname === "/"))
  );
}

/** Creates a Project Pod, or completes one a stopped run left. */
export async function createProjectPod(
  options: ProjectCreateOptions,
): Promise<ProjectCreateResult> {
  const creator = webId(options.creator);
  // Throws a TypeError for a server the password may not go to.
  const server = `${issuerOrigin(options.server)}/`;
  const login = await accountLogin(
    options.fetch,
    server,
    options.email,
    options.password,
  );
  let account: Account;
  if (login.status === "ok") account = login.account;
  else if (login.status === "wrong-login") {
    // No login with this email and password: a new account. CSS cannot
    // tell an unknown email from a wrong password, so a taken email
    // shows only when the login is added; that account then stays
    // without a login, which nobody can reach.
    const created = await createAccount(options.fetch, server);
    if (created.status !== "ok") return accountResult(created);
    account = created.account;
    const password = await createPasswordLogin(
      options.fetch,
      account,
      options.email,
      options.password,
    );
    if (password.status !== "ok") {
      await accountLogout(options.fetch, account);
      return password.status === "email-taken"
        ? { status: "login-refused" }
        : accountResult(password);
    }
  } else return accountResult(login);
  try {
    return await withAccount(options, server, creator, account);
  } finally {
    await accountLogout(options.fetch, account);
  }
}

async function withAccount(
  options: ProjectCreateOptions,
  server: string,
  creator: string,
  account: Account,
): Promise<ProjectCreateResult> {
  // A Project Pod has an account of its own (ADR-0081): an account
  // that holds the creator's own WebID is their personal one.
  const ids = await listWebIds(options.fetch, account);
  if (ids.status !== "ok") return accountResult(ids);
  if (ids.webIds.includes(creator)) return { status: "project-pod-own" };
  const pods = await listPods(options.fetch, account);
  if (pods.status !== "ok") return accountResult(pods);
  let root = pods.pods.find((p) => isPodNamed(p, server, options.name));
  let podWebId: string;
  if (root === undefined) {
    const made = await createPod(options.fetch, account, options.name);
    if (made.status === "pod-name-taken")
      return { status: "project-name-taken" };
    if (made.status !== "ok") return accountResult(made);
    root = made.pod;
    podWebId = made.webId;
  } else {
    const inPod = ids.webIds.filter((w) => w.startsWith(root ?? ""));
    if (inPod.length !== 1 || inPod[0] === undefined)
      return { status: "project-pod-unclear" };
    podWebId = inPod[0];
  }
  // The Pod lies on the server named, or nothing is sent to it.
  if (!isPodNamed(root, server, options.name))
    return { status: "account-foreign-address" };

  // Every setup set a stopped run left is deleted before another is made.
  const sets = await listClientCredentials(options.fetch, account);
  if (sets.status !== "ok") return accountResult(sets);
  for (const set of sets.sets.filter((s) => isProjectSetupSet(s.id))) {
    const gone = await deleteClientCredentials(
      options.fetch,
      account,
      set.resource,
    );
    if (gone.status !== "ok") return accountResult(gone);
  }
  const made = await createClientCredentials(
    options.fetch,
    account,
    projectSetupName,
    podWebId,
  );
  if (made.status !== "ok") return accountResult(made);
  let deleted: Awaited<ReturnType<typeof deleteClientCredentials>>;
  let setUp: ProjectCreateResult;
  try {
    const session = await options.signIn(made.credentials);
    try {
      setUp = await setUpProjectPod(session.fetch, root, creator);
    } finally {
      await session.close();
    }
  } finally {
    // Nobody signs in as the project in daily work (ADR-0081).
    deleted = await deleteClientCredentials(
      options.fetch,
      account,
      made.credentials.resource,
    );
  }
  // Credentials left behind would let anyone holding them act as the
  // Pod; running the command again deletes them before anything else.
  if (deleted.status !== "ok")
    return {
      status: "incomplete",
      address: made.credentials.resource,
      reason: deleted.status,
      credentials: true,
    };
  if (setUp.status !== "created") return setUp;
  return { status: "created", root, webId: podWebId };
}

// Step 4 of the specification, signed in as the Pod's WebID: the three
// containers, then the root ACL with `#owners`, then the ACLs of the
// containers, each read back.
async function setUpProjectPod(
  fetchFn: typeof fetch,
  root: string,
  creator: string,
): Promise<ProjectCreateResult> {
  const kp = `${root}knowledge-pods/`;
  const containers = [kp, `${kp}memory/`, `${kp}groups/`];
  for (const container of containers) {
    // CSS 7.3.0 answers a PUT on a container that exists with 409,
    // whatever the condition, so it is looked at first.
    // A container the Pod's WebID may not read (its ACL, or `<kp>.acl`,
    // was written by an earlier run) exists.
    const there = await aclAddress(fetchFn, container, { refusedToo: true });
    if (there.status === "ok" || there.status === "no-acl") continue;
    if (there.status !== "not-found")
      return { status: "incomplete", address: container, reason: there.status };
    const put = await write(fetchFn, container, "", {
      contentType: "text/turtle",
      ifNoneMatch: "*",
    });
    if (put.status !== "written" && put.status !== "changed-elsewhere")
      return { status: "incomplete", address: container, reason: put.status };
  }

  // The root ACL: the server's blocks stay, `#owners` is added, on the
  // version the server wrote. A root ACL that has `#owners` already was
  // written by an earlier run and is kept as it is.
  const rootAcl = await readAcl(fetchFn, root);
  if (rootAcl.status !== "ok")
    return { status: "incomplete", address: root, reason: rootAcl.status };
  const owners = blockSubject(rootAcl.url, "owners");
  let ownersNow = [creator];
  if (hasBlock(rootAcl.quads, owners)) {
    ownersNow = rootAcl.quads
      .filter(
        (q) =>
          q.subject.value === owners &&
          q.predicate.value === "http://www.w3.org/ns/auth/acl#agent",
      )
      .map((q) => q.object.value);
  } else {
    const written = await writeAcl(
      fetchFn,
      rootAcl.url,
      withBlock(rootAcl.quads, rootAcl.url, {
        fragment: "owners",
        agents: [creator],
        modes: ["Read", "Control"],
        resource: root,
        inherited: true,
      }),
      { etag: rootAcl.etag },
    );
    if (written.status !== "written")
      return {
        status: "incomplete",
        address: rootAcl.url,
        reason: written.status,
      };
  }

  // The containers' ACLs restate `#owners`, since ACLs are not merged;
  // `<kp>groups/` adds Write (specification, confirmed). An ACL that
  // exists is kept.
  for (const container of containers) {
    // Signed in as the Pod's WebID, which reads every ACL of the Pod but
    // no container once `<kp>.acl` holds only the owners.
    const found = await readAcl(fetchFn, container, { refusedToo: true });
    if (found.status === "ok") continue;
    if (found.status !== "none")
      return { status: "incomplete", address: container, reason: found.status };
    const spec: BlockSpec = {
      fragment: "owners",
      agents: ownersNow,
      modes:
        container === `${kp}groups/`
          ? ["Read", "Write", "Control"]
          : ["Read", "Control"],
      resource: container,
      inherited: true,
    };
    const written = await writeAcl(
      fetchFn,
      found.url,
      withBlock([], found.url, spec),
      "none",
    );
    if (written.status !== "written")
      return {
        status: "incomplete",
        address: found.url,
        reason: written.status,
      };
  }
  return { status: "created", root, webId: "" };
}
