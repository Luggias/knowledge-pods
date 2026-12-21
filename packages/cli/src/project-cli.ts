// `kp project ...` (specification "Project Pod and shared groups"; plan
// `docs/plan/project-pod.md`, tasks P.1 to P.3): the command line of the
// Project Pod commands. The steps of each lie in owner-tool (ADR-0027 as
// amended by ADR-0062); this file asks, signs in and prints.
import {
  CommandError,
  createProjectPod,
  issuerOrigin,
  type CommandResult,
  type ProjectCreateResult,
} from "@knowledge-pods/owner-tool";
import { signInWith } from "@knowledge-pods/signin";
import type { Command } from "commander";

/** What the project commands need of the command line around them. */
export interface ProjectCli {
  /** Asks one line; `hidden` for a password. */
  ask: (question: string, hidden: boolean) => Promise<string>;
  out: (text: string) => void;
  err: (text: string) => void;
  /** A fetch that is not signed in. */
  fetch: typeof fetch;
  /** The person's own WebID from the start values. */
  person: () => string;
  /** Wraps a command body: prints its result or error, sets the exit. */
  action: (
    body: (options: Record<string, unknown>) => Promise<CommandResult>,
  ) => (options: Record<string, unknown>) => Promise<void>;
}

// A result of `createProjectPod` as the person can act on it.
function createError(
  result: Exclude<ProjectCreateResult, { status: "created" | "incomplete" }>,
): CommandError {
  switch (result.status) {
    case "login-refused":
      return new CommandError(
        "login-refused",
        "The account refused the email and password: this email has a login with another password. Check them and run the command again.",
      );
    case "project-name-taken":
      return new CommandError(
        "project-name-taken",
        "Another account on this server holds a Pod of that name. Choose another --name.",
      );
    case "project-pod-unclear":
      return new CommandError(
        "project-pod-unclear",
        "The account holds a Pod of that name, but no single WebID in it; nothing was changed.",
      );
    case "account-foreign-address":
      return new CommandError(
        "account-foreign-address",
        "The Solid server's account interface named an address on another server; nothing was sent there.",
      );
    case "server-unreachable":
      return new CommandError(
        "server-unreachable",
        "The Solid server did not answer. Try again later.",
      );
    case "account-failed":
      return new CommandError(
        "account-failed",
        `The Solid server's account interface answered ${result.httpStatus.toString()}.`,
      );
  }
}

// `kp project create --server <url> --name <name>` (P.1).
async function createCommand(
  cli: ProjectCli,
  options: Record<string, unknown>,
): Promise<CommandResult> {
  const creator = cli.person();
  let origin: string;
  try {
    origin = issuerOrigin(String(options.server));
  } catch {
    throw new CommandError(
      "usage",
      "--server takes the Solid server's https address (http only on this machine).",
      2,
    );
  }
  const name = String(options.name);
  // The server the password goes to is named before it is asked; both
  // stay in memory for this run only (ADR-0081).
  const email = (
    await cli.ask(`Email of the Project Pod's account at ${origin}: `, false)
  ).trim();
  const password = await cli.ask("New password of that account: ", true);
  const result = await createProjectPod({
    server: `${origin}/`,
    name,
    email,
    password,
    creator,
    fetch: cli.fetch,
    signIn: async (credentials) => {
      const session = await signInWith(credentials, "the setup credentials");
      return { fetch: session.fetch, close: () => session.close() };
    },
  });
  if (result.status === "incomplete") {
    // Not in effect everywhere yet (specification 1.5, global rules).
    cli.err(
      `${result.address} could not be set up (${result.reason}). Run kp project create again with the same email and password; it goes on from there.`,
    );
    return {
      result: {
        status: "incomplete",
        address: result.address,
        reason: result.reason,
      },
      exit: 3,
    };
  }
  if (result.status !== "created") throw createError(result);
  cli.err(
    `The Project Pod is ready; you are its first owner. Keep the email and password for recovery only.`,
  );
  if (options.json !== true) cli.out(result.root);
  return {
    result: { status: "created", project: result.root, webId: result.webId },
    exit: 0,
  };
}

/** Adds `kp project` and its commands to the program. */
export function addProjectCommands(program: Command, cli: ProjectCli): void {
  const project = program
    .command("project")
    .description("Project Pods: a team's memory with owners and members");
  project
    .command("create")
    .description(
      "Create a Project Pod on a Solid server; you become its first owner",
    )
    .requiredOption("--server <url>", "the Solid server")
    .requiredOption("--name <name>", "the name of the Pod")
    .option("--json", "print one JSON object")
    .action(cli.action((options) => createCommand(cli, options)));
}
