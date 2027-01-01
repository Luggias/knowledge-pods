// `kp project ...` (specification "Project Pod and shared groups"; plan
// `docs/plan/project-pod.md`, tasks P.1 to P.3): the command line of the
// Project Pod commands. The steps of each lie in owner-tool (ADR-0027 as
// amended by ADR-0062); this file asks, signs in and prints.
import {
  checkProjectRole,
  CommandError,
  contactProfile,
  createProjectPod,
  issuerOrigin,
  printable,
  projectMemberAdd,
  projectMemberLevel,
  projectMemberRemove,
  projectOwnerAdd,
  projectOwnerRemove,
  projectGroupAdd,
  projectGroupJoin,
  projectGroupLeave,
  projectGroupLevel,
  projectGroupMemberAdd,
  projectGroupMemberRemove,
  projectGroupRemove,
  projectRoot,
  projectShow,
  type CommandResult,
  type ConfirmedPerson,
  type ProjectContext,
  type ProjectCreateResult,
  type ProjectQuestions,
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
  /** The root of the person's own Pod from the start values. */
  pod: () => string;
  /**
   * Standard input is a terminal. Without one, a command that needs a
   * decision asks nothing and exits 2 (specification 1.5).
   */
  interactive: boolean;
  /** Runs `run` signed in as the person, from the keychain. */
  signedIn: (
    run: (session: {
      fetch: typeof fetch;
      webId: string;
    }) => Promise<CommandResult>,
  ) => Promise<CommandResult>;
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
    case "project-pod-own":
      return new CommandError(
        "project-pod-own",
        "This account holds your own WebID, so it is your personal account: a Project Pod has an account of its own (ADR-0081). Use a new email for it; nothing was changed.",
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

// A value in a command the owner may paste into a shell.
const shellWord = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

const yes = (answer: string) => /^y(es)?$/i.test(answer.trim());

// How a Project Pod command asks, where someone can be asked: the same
// question as for a personal group's addition that stopped.
function questions(cli: ProjectCli): ProjectQuestions {
  return cli.interactive
    ? {
        ask: async (group, person, containers) =>
          yes(
            await cli.ask(
              `The addition of ${printable(person)} to ${group} is not in effect in ${containers.join(", ")}. Complete it (y), or take them out of ${group} (n)? [y/N] `,
              false,
            ),
          ),
      }
    : {};
}

// Runs a Project Pod command signed in as the person.
function inProject(
  cli: ProjectCli,
  options: Record<string, unknown>,
  run: (ctx: ProjectContext) => Promise<CommandResult>,
): Promise<CommandResult> {
  const project = projectRoot(String(options.project));
  return cli.signedIn((session) =>
    run({
      fetch: session.fetch,
      publicFetch: cli.fetch,
      person: session.webId,
      project,
      report: cli.err,
      ownPod: cli.pod(),
    }),
  );
}

// Every role or one role: nothing is preselected (ADR-0006). Without
// either option the command asks, or exits 2 without a terminal.
async function chosenRole(
  cli: ProjectCli,
  options: Record<string, unknown>,
): Promise<{ everyRole: boolean; role?: string }> {
  const role = typeof options.role === "string" ? options.role : undefined;
  let everyRole = options.everyRole === true;
  if (!everyRole && role === undefined && cli.interactive)
    everyRole = yes(
      await cli.ask(
        "Enter the person in every role, by their WebID and default agent (role agents come after the prototype)? [y/N] ",
        false,
      ),
    );
  const chosen = { everyRole, ...(role === undefined ? {} : { role }) };
  checkProjectRole(chosen);
  return chosen;
}

// The person's WebIDs, as for a contact (specification 1.5, `kp contact
// add`): the profile and the default agent read without sign-in, checked
// both ways, shown, and confirmed by the owner; without a terminal,
// `--confirm-default-agent` names the agent the owner checked. Null when
// the owner says no.
async function confirmedPerson(
  cli: ProjectCli,
  person: string,
  options: Record<string, unknown>,
  command: string,
): Promise<ConfirmedPerson | null> {
  const given =
    typeof options.confirmDefaultAgent === "string"
      ? options.confirmDefaultAgent
      : undefined;
  const shown = await contactProfile(cli.fetch, person, given);
  cli.err(
    [
      shown.name ?? "(no name in the profile)",
      `WebID: ${printable(shown.person)}`,
      `Default agent: ${printable(shown.defaultAgent)} (its agent document names this WebID)`,
    ].join("\n"),
  );
  if (shown.confirmed === undefined) {
    if (!cli.interactive)
      throw new CommandError(
        "decision-needed",
        `Check the default agent, then run:\n  ${command.replace("<webid>", shellWord(shown.person))} --confirm-default-agent ${shellWord(shown.defaultAgent)}`,
        2,
        {
          name: shown.name ?? null,
          person: shown.person,
          defaultAgent: shown.defaultAgent,
        },
      );
    if (
      !yes(
        await cli.ask(
          `Enter ${shown.name === null ? printable(shown.person) : shown.name} with this default agent into the Project Pod? [y/N] `,
          false,
        ),
      )
    )
      return null;
  }
  return { person: shown.person, agent: shown.defaultAgent };
}

const notAdded = (cli: ProjectCli): CommandResult => {
  cli.err("Nothing was changed.");
  return { result: { status: "not-added" }, exit: 0 };
};

// What a change command prints: what is not in effect, on standard error.
function printed(
  cli: ProjectCli,
  done: CommandResult,
  line: string,
): CommandResult {
  const { notInEffect } = done.result as { notInEffect?: string[] };
  if (notInEffect !== undefined && notInEffect.length > 0)
    cli.err(
      `Not in effect everywhere; run the command again to complete it:\n${notInEffect.map((n) => `  ${n}`).join("\n")}`,
    );
  else cli.err(line);
  return done;
}

const projectFlag = (o: Record<string, unknown>) =>
  `--project ${shellWord(String(o.project))}`;

// `kp project show --project <url>` (P.2).
async function showCommand(
  cli: ProjectCli,
  options: Record<string, unknown>,
): Promise<CommandResult> {
  const done = await inProject(cli, options, (ctx) =>
    projectShow(ctx, questions(cli)),
  );
  if (options.json === true) return done;
  const shown = done.result as {
    owners: string[];
    ownerAgents: { person: string; agents: string[] }[];
    members: { person: string; level: string | null; agents: string[] }[];
    groups: {
      id: string;
      name: string | null;
      level: string | null;
      members: string[];
    }[];
    containers: string[];
  };
  cli.out("Owners:");
  for (const o of shown.ownerAgents)
    cli.out(
      `  ${printable(o.person)}${o.agents.length === 0 ? "" : ` (agents: ${o.agents.map(printable).join(", ")})`}`,
    );
  cli.out("Members:");
  if (shown.members.length === 0) cli.out("  (none)");
  for (const m of shown.members)
    cli.out(
      `  ${printable(m.person)} ${m.level ?? "-"}${m.agents.length === 0 ? "" : ` (agents: ${m.agents.map(printable).join(", ")})`}`,
    );
  cli.out("Groups:");
  if (shown.groups.length === 0) cli.out("  (none)");
  for (const g of shown.groups)
    cli.out(
      `  ${g.id} ${g.name === null ? "" : `"${printable(g.name)}" `}${g.level ?? "not a member"}: ${g.members.map(printable).join(", ") || "no members"}`,
    );
  cli.out(`Memory containers: ${shown.containers.length.toString()}`);
  return done;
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
    // The password goes to the account interface at the server's root,
    // so an address below it is not silently cut off.
    if (new URL(String(options.server)).pathname !== "/")
      throw new TypeError("a path");
  } catch {
    throw new CommandError(
      "usage",
      "--server takes the Solid server's https address (http only on this machine), without a path.",
      2,
    );
  }
  const name = String(options.name);
  // Community Solid Server changes any other name (lowercase, hyphens for
  // other characters) and makes a Pod this command would not find again.
  if (!/^[a-z0-9_-]+$/.test(name))
    throw new CommandError(
      "usage",
      "--name takes lowercase letters, digits, hyphens and underscores.",
      2,
    );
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
      result.credentials === true
        ? `The setup credentials ${result.address}, which let anyone holding them act as the Project Pod, could not be deleted (${result.reason}). Run kp project create again with the same email and password; it deletes them first.`
        : `${result.address} could not be set up (${result.reason}). Run kp project create again with the same email and password; it goes on from there.`,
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

  project
    .command("show")
    .description("Owners, members and groups of a Project Pod (owners only)")
    .requiredOption("--project <url>", "the root of the Project Pod")
    .option("--json", "print one JSON object")
    .action(cli.action((options) => showCommand(cli, options)));

  const owner = project
    .command("owner")
    .description("The owners of a Project Pod");
  owner
    .command("add")
    .description("Make a person an owner of the Project Pod")
    .argument("<webid>")
    .requiredOption("--project <url>", "the root of the Project Pod")
    .option("--every-role", "their WebID and default agent")
    .option("--role <agent>", "one role agent (after the prototype)")
    .option(
      "--confirm-default-agent <webid>",
      "the default agent you checked, without a terminal",
    )
    .option("--json", "print one JSON object")
    .action((webid: string, options: Record<string, unknown>) =>
      cli.action(async (o) => {
        projectRoot(String(o.project));
        const role = await chosenRole(cli, o);
        const who = await confirmedPerson(
          cli,
          webid,
          o,
          `kp project owner add <webid> ${projectFlag(o)} --every-role`,
        );
        if (who === null) return notAdded(cli);
        return printed(
          cli,
          await inProject(cli, o, (ctx) =>
            projectOwnerAdd(ctx, who, role, questions(cli)),
          ),
          `${printable(who.person)} is an owner of the Project Pod.`,
        );
      })(options),
    );
  owner
    .command("remove")
    .description("Take a person's owner level away")
    .argument("<webid>")
    .requiredOption("--project <url>", "the root of the Project Pod")
    .option("--keep-as <level>", "keep them as contributor or reader")
    .option("--json", "print one JSON object")
    .action((webid: string, options: Record<string, unknown>) =>
      cli.action(async (o) =>
        printed(
          cli,
          await inProject(cli, o, (ctx) =>
            projectOwnerRemove(
              ctx,
              webid,
              typeof o.keepAs === "string" ? { keepAs: o.keepAs } : {},
            ),
          ),
          `${printable(webid)} is no owner of the Project Pod any more.`,
        ),
      )(options),
    );

  const member = project
    .command("member")
    .description("The individual members of a Project Pod");
  member
    .command("add")
    .description(
      "Add a person as contributor or reader to every memory container",
    )
    .argument("<webid>")
    .requiredOption("--project <url>", "the root of the Project Pod")
    .requiredOption("--level <level>", "contributor or reader")
    .option("--every-role", "their WebID and default agent")
    .option("--role <agent>", "one role agent (after the prototype)")
    .option(
      "--confirm-default-agent <webid>",
      "the default agent you checked, without a terminal",
    )
    .option("--json", "print one JSON object")
    .action((webid: string, options: Record<string, unknown>) =>
      cli.action(async (o) => {
        projectRoot(String(o.project));
        const level = String(o.level);
        const role = await chosenRole(cli, o);
        const who = await confirmedPerson(
          cli,
          webid,
          o,
          `kp project member add <webid> ${projectFlag(o)} --level ${shellWord(level)} --every-role`,
        );
        if (who === null) return notAdded(cli);
        return printed(
          cli,
          await inProject(cli, o, (ctx) =>
            projectMemberAdd(ctx, who, { level, ...role }, questions(cli)),
          ),
          `${printable(who.person)} is a ${level} of the Project Pod.`,
        );
      })(options),
    );
  member
    .command("level")
    .description("Change an individual member's level")
    .argument("<webid>")
    .requiredOption("--project <url>", "the root of the Project Pod")
    .requiredOption("--level <level>", "contributor or reader")
    .option("--json", "print one JSON object")
    .action((webid: string, options: Record<string, unknown>) =>
      cli.action(async (o) =>
        printed(
          cli,
          await inProject(cli, o, (ctx) =>
            projectMemberLevel(
              ctx,
              webid,
              { level: String(o.level) },
              questions(cli),
            ),
          ),
          `${printable(webid)} is a ${String(o.level)} of the Project Pod.`,
        ),
      )(options),
    );
  member
    .command("remove")
    .description("Take an individual member out of every memory container")
    .argument("<webid>")
    .requiredOption("--project <url>", "the root of the Project Pod")
    .option("--json", "print one JSON object")
    .action((webid: string, options: Record<string, unknown>) =>
      cli.action(async (o) =>
        printed(
          cli,
          await inProject(cli, o, (ctx) => projectMemberRemove(ctx, webid)),
          `${printable(webid)} is no individual member of the Project Pod any more.`,
        ),
      )(options),
    );

  const group = project
    .command("group")
    .description("The shared groups of a Project Pod");
  group
    .command("add")
    .description("Create an empty group of the Project Pod")
    .argument("<id>")
    .requiredOption("--name <text>", "the group's name")
    .requiredOption("--project <url>", "the root of the Project Pod")
    .option("--json", "print one JSON object")
    .action((id: string, options: Record<string, unknown>) =>
      cli.action(async (o) =>
        printed(
          cli,
          await inProject(cli, o, (ctx) =>
            projectGroupAdd(ctx, id, String(o.name), questions(cli)),
          ),
          `Added the group ${id}; make it a member with kp project group join.`,
        ),
      )(options),
    );
  const groupMember = group
    .command("member")
    .description("The members of a group of the Project Pod");
  groupMember
    .command("add")
    .description("Add a person to a group of the Project Pod")
    .argument("<id>")
    .argument("<webid>")
    .requiredOption("--project <url>", "the root of the Project Pod")
    .option("--every-role", "their WebID and default agent")
    .option("--role <agent>", "one role agent (after the prototype)")
    .option(
      "--confirm-default-agent <webid>",
      "the default agent you checked, without a terminal",
    )
    .option("--json", "print one JSON object")
    .action((id: string, webid: string, options: Record<string, unknown>) =>
      cli.action(async (o) => {
        projectRoot(String(o.project));
        const role = await chosenRole(cli, o);
        const who = await confirmedPerson(
          cli,
          webid,
          o,
          `kp project group member add ${shellWord(id)} <webid> ${projectFlag(o)} --every-role`,
        );
        if (who === null) return notAdded(cli);
        return printed(
          cli,
          await inProject(cli, o, (ctx) =>
            projectGroupMemberAdd(ctx, id, who, role, questions(cli)),
          ),
          `${printable(who.person)} is in the group ${id}.`,
        );
      })(options),
    );
  groupMember
    .command("remove")
    .description("Take a person out of a group of the Project Pod")
    .argument("<id>")
    .argument("<webid>")
    .requiredOption("--project <url>", "the root of the Project Pod")
    .option("--json", "print one JSON object")
    .action((id: string, webid: string, options: Record<string, unknown>) =>
      cli.action(async (o) =>
        printed(
          cli,
          await inProject(cli, o, (ctx) =>
            projectGroupMemberRemove(ctx, id, webid),
          ),
          `${printable(webid)} is no member of the group ${id} any more.`,
        ),
      )(options),
    );
  group
    .command("join")
    .description("Make a group of the Project Pod a member at a level")
    .argument("<group-url>")
    .requiredOption("--project <url>", "the root of the Project Pod")
    .requiredOption("--level <level>", "contributor or reader")
    .option("--json", "print one JSON object")
    .action((groupUrl: string, options: Record<string, unknown>) =>
      cli.action(async (o) =>
        printed(
          cli,
          await inProject(cli, o, (ctx) =>
            projectGroupJoin(
              ctx,
              groupUrl,
              { level: String(o.level) },
              questions(cli),
            ),
          ),
          `The group is a ${String(o.level)} of the Project Pod.`,
        ),
      )(options),
    );
  group
    .command("level")
    .description("Change a group's level")
    .argument("<group-url>")
    .requiredOption("--project <url>", "the root of the Project Pod")
    .requiredOption("--level <level>", "contributor or reader")
    .option("--json", "print one JSON object")
    .action((groupUrl: string, options: Record<string, unknown>) =>
      cli.action(async (o) =>
        printed(
          cli,
          await inProject(cli, o, (ctx) =>
            projectGroupLevel(
              ctx,
              groupUrl,
              { level: String(o.level) },
              questions(cli),
            ),
          ),
          `The group is a ${String(o.level)} of the Project Pod.`,
        ),
      )(options),
    );
  group
    .command("leave")
    .description("Take a group's blocks out of every memory container")
    .argument("<group-url>")
    .requiredOption("--project <url>", "the root of the Project Pod")
    .option("--json", "print one JSON object")
    .action((groupUrl: string, options: Record<string, unknown>) =>
      cli.action(async (o) =>
        printed(
          cli,
          await inProject(cli, o, (ctx) => projectGroupLeave(ctx, groupUrl)),
          "The group is no member of the Project Pod any more.",
        ),
      )(options),
    );
  group
    .command("remove")
    .description("Delete a group of the Project Pod that is no member")
    .argument("<id>")
    .requiredOption("--project <url>", "the root of the Project Pod")
    .option("--json", "print one JSON object")
    .action((id: string, options: Record<string, unknown>) =>
      cli.action(async (o) =>
        printed(
          cli,
          await inProject(cli, o, (ctx) =>
            projectGroupRemove(ctx, id, questions(cli)),
          ),
          `Deleted the group ${id}.`,
        ),
      )(options),
    );
}
