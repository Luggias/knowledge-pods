// What the owner commands say when the Solid server does not answer
// (specification 1.5, "Errors"). The server here is a fetch that stops
// answering; against a real server the commands are tested where their
// steps are.
import { expect, test } from "vitest";
import {
  agentList,
  contactList,
  contactRemoveCommand,
  itemList,
  privacyShow,
  shareAddCommand,
  topicAddCommand,
  type CommandResult,
  type OwnerCommandContext,
} from "./commands.js";
import { groupMemberAddCommand } from "./group-commands.js";

const kp = "https://pod.example/knowledge-pods/";
const words = "The Solid server did not answer. Try again later.";

// Answers `owner/`, so that the Pod counts as set up, and `rest` for
// everything else.
const context = (rest: () => Promise<Response>): OwnerCommandContext => ({
  owner: "https://pod.example/profile/card#me",
  kp,
  report: () => undefined,
  fetch: (input) =>
    (input instanceof Request ? input.url : String(input)) === `${kp}owner/`
      ? Promise.resolve(
          new Response("", { headers: { "content-type": "text/turtle" } }),
        )
      : rest(),
});

const noAnswer = () =>
  Promise.reject(new TypeError("fetch failed", { cause: "ECONNREFUSED" }));

type Command = (ctx: OwnerCommandContext) => Promise<CommandResult>;
const commands: [string, Command, string][] = [
  ["kp contact list", contactList, "The address book cannot be read."],
  [
    "kp contact remove",
    (ctx) => contactRemoveCommand(ctx, "amelia"),
    "The address book cannot be read.",
  ],
  ["kp item list", (ctx) => itemList(ctx, {}), "The Pod cannot be read."],
  ["kp privacy show", privacyShow, "privacy.md cannot be read."],
  [
    "kp agent list",
    (ctx) => agentList(ctx, null),
    "The profile cannot be read.",
  ],
];

test.each(commands)(
  "%s says that the server did not answer, and keeps its own message for another failure",
  async (_, command, other) => {
    await expect(command(context(noAnswer))).rejects.toMatchObject({
      code: "server-unreachable",
      message: words,
    });
    await expect(
      command(
        context(() => Promise.resolve(new Response("", { status: 503 }))),
      ),
    ).rejects.toMatchObject({ code: "failed", message: other });
  },
);

test("a command whose first read gets no answer says so", async () => {
  await expect(
    contactList({ ...context(noAnswer), fetch: noAnswer }),
  ).rejects.toMatchObject({ code: "server-unreachable", message: words });
});

test("kp group member add says that the server did not answer", async () => {
  await expect(
    groupMemberAddCommand(context(noAnswer), "team", "amelia", {
      everyRole: true,
    }),
  ).rejects.toMatchObject({ code: "server-unreachable", message: words });
});

test.each<[string, Command]>([
  ["kp topic add", (ctx) => topicAddCommand(ctx, "food", null)],
  [
    "kp share add",
    (ctx) =>
      shareAddCommand(ctx, "food", { contact: "amelia", everyRole: true }),
  ],
])("%s also names the step it stopped at", async (_, command) => {
  await expect(command(context(noAnswer))).rejects.toMatchObject({
    code: "server-unreachable",
    message: `${words} Stopped at topics.`,
  });
});
