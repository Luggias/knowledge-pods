// The app's interface (specification of the app, "The interface"; task
// A.2): every owner command the app offers runs the function the command
// line runs for it, with the same result and error codes (ADR-0028), one
// at a time; the reads run beside them. A command that needs a decision
// answers `decision-needed`, as without a terminal.
import {
  agentList,
  checkContactOptions,
  checkItemIdentifier,
  CommandError,
  contactAdd,
  contactList,
  contactRemoveCommand,
  privacyAskCommand,
  privacyShow,
  privacyTemplateBody,
  privacyThresholdCommand,
  privacyWrite,
  contactProfile,
  itemAssignTopicCommand,
  itemDecisionCommand,
  itemDeleteCommand,
  itemList,
  itemMoveCommand,
  itemEditCommand,
  itemWithdrawCommand,
  notAWebId,
  ownPodOf,
  readContactProfile,
  refusalCode,
  shareAddCommand,
  sharedWithMe,
  shareList,
  shareRemoveCommand,
  groupAddCommand,
  groupList,
  groupMemberAddCommand,
  groupMemberRemoveCommand,
  groupRemoveCommand,
  groupRenameCommand,
  profileCheckWith,
  topicAddCommand,
  topicRemoveCommand,
  topicRenameCommand,
  topicList,
  type CommandResult,
  type OwnerCommandContext,
} from "@knowledge-pods/owner-tool";
import {
  checkAddress,
  SignInError,
  StartValuesError,
} from "@knowledge-pods/signin";
import { isLocalEndpoint, type ChatModel } from "./chat.js";
import type { Route, RouteAnswer } from "./server.js";

/** What the interface runs with: the person's sign-in, and a fetch without. */
export interface InterfaceContext {
  fetch: typeof fetch;
  owner: string;
  kp: string;
  publicFetch: typeof fetch;
  /** The chat's model, for whether it is configured. */
  chat: ChatModel;
  /**
   * The WebID the memory server signed in as with the default agent's
   * credentials file on this machine; null when it cannot start. The
   * app never reads that file (ADR-0063).
   */
  localAgent: () => Promise<string | null>;
}

type Args = Record<string, string | boolean | string[]>;

interface Offered {
  /** The arguments and flags it takes, by the command line's names. */
  args: Record<
    string,
    { type: "string" | "boolean" | "list"; required?: true }
  >;
  run: (
    ctx: OwnerCommandContext,
    args: Args,
    c: InterfaceContext,
  ) => Promise<CommandResult>;
}

const text = (args: Args, key: string) =>
  typeof args[key] === "string" ? args[key] : undefined;

// The commands the app offers so far: the ones the owner tool has. Each
// task that adds an owner command (O.1 to O.4) adds it here.
const offered: Record<string, Offered> = {
  "contact add": {
    args: {
      webid: { type: "string", required: true },
      handle: { type: "string" },
      "confirm-default-agent": { type: "string" },
      pod: { type: "string" },
      "no-pod": { type: "boolean" },
    },
    run: async (ctx, args, c) => {
      const pod = text(args, "pod");
      if (pod !== undefined && args["no-pod"] === true)
        throw new CommandError("usage", "Give pod or no-pod, not both.", 2);
      const handle = text(args, "handle");
      const confirm = text(args, "confirm-default-agent");
      const options = checkContactOptions({
        ...(handle === undefined ? {} : { handle }),
        ...(confirm === undefined ? {} : { confirmDefaultAgent: confirm }),
      });
      let person: string;
      try {
        person = checkAddress("webid", String(args.webid));
      } catch (error) {
        if (error instanceof TypeError || error instanceof StartValuesError)
          throw notAWebId();
        throw error;
      }
      const shown = await contactProfile(
        c.publicFetch,
        person,
        options.confirmDefaultAgent,
      );
      return contactAdd(
        ctx,
        shown,
        {
          ...(options.handle === undefined ? {} : { handle: options.handle }),
          ...(pod === undefined ? {} : { pod }),
          ...(args["no-pod"] === true ? { noPod: true } : {}),
          publicFetch: c.publicFetch,
        },
        undefined,
      );
    },
  },
  "contact list": { args: {}, run: (ctx) => contactList(ctx) },
  "agent list": {
    args: {},
    run: async (ctx, _args, c) => agentList(ctx, await c.localAgent()),
  },
  "contact remove": {
    args: { handle: { type: "string", required: true } },
    run: (ctx, args) => contactRemoveCommand(ctx, String(args.handle)),
  },
  "topic add": {
    args: {
      id: { type: "string", required: true },
      label: { type: "string" },
    },
    run: (ctx, args) =>
      topicAddCommand(ctx, String(args.id), text(args, "label") ?? null),
  },
  // As without a terminal: the tags and lines of privacy.md that keep
  // the old name are only reported.
  "topic rename": {
    args: {
      old: { type: "string", required: true },
      new: { type: "string", required: true },
    },
    run: (ctx, args) =>
      topicRenameCommand(ctx, String(args.old), String(args.new), undefined),
  },
  "privacy show": { args: {}, run: (ctx) => privacyShow(ctx) },
  // The whole text, written only on the version privacy show gave
  // (If-Match, ADR-0024; Lukas, 2026-12-05).
  "privacy edit": {
    args: {
      content: { type: "string", required: true },
      version: { type: "string", required: true },
    },
    run: (ctx, args) =>
      privacyWrite(ctx, String(args.content), String(args.version)),
  },
  // ask remove as well, so that the form's checkbox can be unticked
  // (Lukas, 2026-12-05).
  "privacy ask add": {
    args: { topic: { type: "string", required: true } },
    run: (ctx, args) => privacyAskCommand(ctx, "add", String(args.topic)),
  },
  "privacy ask remove": {
    args: { topic: { type: "string", required: true } },
    run: (ctx, args) => privacyAskCommand(ctx, "remove", String(args.topic)),
  },
  "privacy threshold": {
    args: { value: { type: "string", required: true } },
    run: (ctx, args) => privacyThresholdCommand(ctx, String(args.value)),
  },
  "topic remove": {
    args: { id: { type: "string", required: true } },
    run: (ctx, args) => topicRemoveCommand(ctx, String(args.id)),
  },
  "share add": {
    args: {
      topic: { type: "string", required: true },
      contact: { type: "string", required: true },
      "every-role": { type: "boolean" },
      role: { type: "string" },
    },
    run: (ctx, args, c) => {
      const role = text(args, "role");
      return shareAddCommand(
        ctx,
        String(args.topic),
        {
          contact: String(args.contact),
          everyRole: args["every-role"] === true,
          ...(role === undefined ? {} : { role }),
          checkProfile: profileCheckWith(c.publicFetch),
        },
        undefined,
      );
    },
  },
  "share remove": {
    args: {
      topic: { type: "string", required: true },
      contact: { type: "string", required: true },
    },
    run: (ctx, args) =>
      shareRemoveCommand(ctx, String(args.topic), String(args.contact)),
  },
  // The group commands (task 5.6), as without a terminal: a review
  // before the first reader returns the items to decide, and a member
  // addition not in effect is not asked about.
  "group list": { args: {}, run: (ctx) => groupList(ctx) },
  "group add": {
    args: {
      id: { type: "string", required: true },
      name: { type: "string", required: true },
    },
    run: (ctx, args) =>
      groupAddCommand(ctx, String(args.id), String(args.name)),
  },
  "group rename": {
    args: {
      id: { type: "string", required: true },
      name: { type: "string", required: true },
    },
    run: (ctx, args) =>
      groupRenameCommand(ctx, String(args.id), String(args.name)),
  },
  "group remove": {
    args: { id: { type: "string", required: true } },
    run: (ctx, args) => groupRemoveCommand(ctx, String(args.id)),
  },
  "group member add": {
    args: {
      group: { type: "string", required: true },
      handle: { type: "string", required: true },
      "every-role": { type: "boolean" },
      role: { type: "string" },
    },
    run: (ctx, args, c) => {
      const role = text(args, "role");
      return groupMemberAddCommand(
        ctx,
        String(args.group),
        String(args.handle),
        {
          everyRole: args["every-role"] === true,
          ...(role === undefined ? {} : { role }),
        },
        { checkProfile: profileCheckWith(c.publicFetch) },
      );
    },
  },
  "group member remove": {
    args: {
      group: { type: "string", required: true },
      handle: { type: "string", required: true },
    },
    run: (ctx, args) =>
      groupMemberRemoveCommand(ctx, String(args.group), String(args.handle)),
  },
  "item release": {
    args: { id: { type: "string", required: true } },
    run: (ctx, args) =>
      itemDecisionCommand(ctx, checkItemIdentifier(String(args.id)), "release"),
  },
  "item keep-private": {
    args: { id: { type: "string", required: true } },
    run: (ctx, args) =>
      itemDecisionCommand(
        ctx,
        checkItemIdentifier(String(args.id)),
        "keep-private",
      ),
  },
  // As without a terminal: an item that would wait waits, and the page
  // shows it in the Review.
  "item move": {
    args: {
      id: { type: "string", required: true },
      topic: { type: "string", required: true },
    },
    run: (ctx, args) =>
      itemMoveCommand(ctx, String(args.id), String(args.topic), undefined),
  },
  "item assign-topic": {
    args: {
      id: { type: "string", required: true },
      topic: { type: "string", required: true },
      "move-if-unread": { type: "boolean" },
    },
    run: (ctx, args) =>
      itemAssignTopicCommand(ctx, String(args.id), String(args.topic), {
        moveIfUnread: args["move-if-unread"] === true,
      }),
  },
  // The page's editor saves the whole text (ADR-0068).
  "item edit": {
    args: {
      id: { type: "string", required: true },
      text: { type: "string", required: true },
      // The page names the readers first and asks (ADR-0070), and
      // sends those it named, as `--reader` does, so that no other
      // reader gets the text.
      release: { type: "boolean" },
      reader: { type: "list" },
    },
    run: (ctx, args) =>
      itemEditCommand(ctx, String(args.id), String(args.text), {
        release: args.release === true,
        ...(Array.isArray(args.reader) ? { readers: args.reader } : {}),
      }),
  },
  "item withdraw": {
    args: { id: { type: "string", required: true } },
    run: (ctx, args) => itemWithdrawCommand(ctx, String(args.id)),
  },
  // The page asks first and repeats the identifier, as a person without
  // a terminal does.
  "item delete": {
    args: {
      id: { type: "string", required: true },
      "keep-earlier": { type: "boolean" },
      "confirm-delete": { type: "string" },
    },
    run: (ctx, args) =>
      itemDeleteCommand(ctx, String(args.id), {
        keepEarlier: args["keep-earlier"] === true,
        confirmation: { repeated: text(args, "confirm-delete") },
      }),
  },
};

const errorAnswer = (
  status: number,
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
): RouteAnswer => ({ status, body: { error: { code, message, ...extra } } });

// The HTTP status of an exit code (specification of the app).
const statusOf = (exit: number) =>
  exit === 0 ? 200 : exit === 2 ? 400 : exit === 3 ? 409 : 500;

// A failure as the command line reports it with --json; anything else
// is `failed`, without its message, which could name internals.
function failure(error: unknown): RouteAnswer {
  if (error instanceof CommandError)
    return errorAnswer(
      statusOf(error.exit),
      error.code,
      error.message,
      error.extra,
    );
  if (error instanceof SignInError)
    return errorAnswer(500, error.code, error.message);
  if (error instanceof StartValuesError)
    return errorAnswer(500, "start-value-invalid", error.message);
  return errorAnswer(500, "failed", "The command failed.");
}

// The request checked against what the command takes; null if it holds
// anything else.
function parse(
  body: unknown,
): { name: string; command: Offered; args: Args } | RouteAnswer {
  const usage = (message: string) => errorAnswer(400, "usage", message);
  if (typeof body !== "object" || body === null)
    return usage("The request is no object.");
  const { command, args = {} } = body as { command?: unknown; args?: unknown };
  if (!Array.isArray(command) || !command.every((w) => typeof w === "string"))
    return usage("command is a list of words.");
  const name = command.join(" ");
  const found = Object.hasOwn(offered, name) ? offered[name] : undefined;
  if (found === undefined)
    return errorAnswer(
      400,
      "command-unknown",
      "The app does not offer this command.",
    );
  if (typeof args !== "object" || args === null || Array.isArray(args))
    return usage("args is an object.");
  const given = args as Record<string, unknown>;
  for (const [key, value] of Object.entries(given)) {
    const rule = Object.hasOwn(found.args, key) ? found.args[key] : undefined;
    if (rule === undefined) return usage(`${name} takes no ${key}.`);
    const fits =
      rule.type === "list"
        ? Array.isArray(value) && value.every((v) => typeof v === "string")
        : typeof value === rule.type;
    if (!fits)
      return usage(
        rule.type === "list"
          ? `${key} takes a list of texts.`
          : `${key} takes a ${rule.type}.`,
      );
  }
  for (const [key, rule] of Object.entries(found.args))
    if (rule.required === true && given[key] === undefined)
      return usage(`${name} needs ${key}.`);
  return { name, command: found, args: given as Args };
}

/** The requests of the interface, for the app's server. */
export function interfaceRoutes(c: InterfaceContext): Record<string, Route> {
  // One owner command at a time, in the order the requests came.
  let queue: Promise<unknown> = Promise.resolve();
  const own = ownPodOf(c.owner, c.kp);

  const profileRead = () => readContactProfile(c.publicFetch, c.owner);
  const profile = async () => {
    const read = await profileRead();
    return read.status === "ok" ? read : null;
  };

  return {
    "POST /api/command": (body) => {
      const parsed = parse(body);
      if ("status" in parsed) return Promise.resolve(parsed);
      // The reports are the command line's standard error; the answer
      // is the object --json prints, as the specification has it.
      const ctx: OwnerCommandContext = {
        fetch: c.fetch,
        owner: c.owner,
        kp: c.kp,
        report: () => {},
      };
      const run = queue.then(async (): Promise<RouteAnswer> => {
        try {
          const done = await parsed.command.run(ctx, parsed.args, c);
          return { status: statusOf(done.exit), body: done.result };
        } catch (error) {
          return failure(error);
        }
      });
      queue = run;
      return run;
    },
    "GET /api/me": async () => {
      const me = await profile();
      return {
        status: 200,
        body: {
          webId: c.owner,
          name: me?.name ?? null,
          organization: me?.organization ?? null,
          role: me?.role ?? null,
          pod: own.pod,
          defaultAgent: me?.defaultAgent ?? null,
          chat: {
            configured:
              c.chat.endpoint !== undefined && c.chat.model !== undefined,
            local:
              c.chat.endpoint !== undefined && isLocalEndpoint(c.chat.endpoint),
            // For the notice before the first message: where the model
            // runs, without the path or anything else of its address.
            host:
              c.chat.endpoint !== undefined && URL.canParse(c.chat.endpoint)
                ? new URL(c.chat.endpoint).host
                : null,
          },
        },
      };
    },
    // The Pod view and the Review (specification of the app, "The
    // views"): what `kp topic list`, `kp share list` and `kp item list`
    // print with --json, read as the person.
    "GET /api/pod": async () => {
      const ctx: OwnerCommandContext = {
        fetch: c.fetch,
        owner: c.owner,
        kp: c.kp,
        report: () => {},
      };
      try {
        const [topics, sharing, items] = await Promise.all([
          topicList(ctx),
          shareList(ctx),
          itemList(ctx, { full: true }),
        ]);
        return {
          status: 200,
          body: {
            topics: (topics.result as { topics: unknown }).topics,
            sharing: (sharing.result as { topics: unknown }).topics,
            items: (items.result as { items: unknown }).items,
          },
        };
      } catch (error) {
        return failure(error);
      }
    },
    // The free text of the template `kp init` writes, for a person whose
    // privacy.md still holds the short one (Lukas, 2026-12-06): the page
    // offers it in the editor, and only saving writes it.
    "GET /api/privacy-template": () =>
      Promise.resolve({
        status: 200,
        body: { content: privacyTemplateBody },
      }),
    "GET /api/shared": async () => {
      const me = await profileRead();
      // Why the profile cannot be used, each with what to do.
      if (me.status === "contact-profile-unreadable")
        return errorAnswer(
          502,
          "profile-unreadable",
          "Your profile cannot be read; try again.",
        );
      if (me.status === "default-agent-unclear")
        return errorAnswer(
          409,
          "default-agent-unclear",
          "Your profile names more than one default agent; run kp setup.",
        );
      if (me.status === "agent-not-theirs")
        return errorAnswer(
          409,
          "agent-not-theirs",
          "Your default agent does not name you as the person it acts for; run kp setup.",
        );
      if (me.status !== "ok")
        return errorAnswer(
          409,
          "no-default-agent",
          "Your profile names no default agent that acts for you; run kp setup.",
        );
      const shared = await sharedWithMe(c.fetch, c.kp, own, me.defaultAgent);
      if (shared.status === "unusable")
        return errorAnswer(
          500,
          "sources-invalid",
          "The source list is not in the form of specification 1.2.",
        );
      if (shared.status === "unreadable")
        return errorAnswer(
          500,
          refusalCode(shared.reason),
          "The source list cannot be read.",
        );
      return { status: 200, body: { pods: shared.pods } };
    },
  };
}
