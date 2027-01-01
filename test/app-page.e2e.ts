// The app's page end to end (task A.4; specification of the app): two
// people, each with the app in a browser, against one Solid server. The
// owner's chat remembers a message, the owner shares its topic with the
// reader after the review before the first reader, and the reader's chat
// recalls it. Markup and script in an item, a reply, a name and a label
// are shown as text in every view and never run (ADR-0063). Then what
// the owner takes back or changes: a reader taken off a topic, an item
// edited and deleted with and without readers, the settings of the
// Privacy view, and a Solid server that does not answer.
//
// The chat's model is scripted; the memory server is the real one,
// signed in as each person's default agent, in this process.
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { chromium, type Browser, type Page } from "@playwright/test";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import type { ProvidedContext } from "vitest";
import type { TestProject } from "vitest/node";
import { startApp, type RunningApp } from "@knowledge-pods/app";
import { startMemoryServer } from "@knowledge-pods/memory-server";
import {
  enterAgent,
  nameDefaultAgent,
  setClassification,
  setUpPod,
  shareAddGroupCommand,
} from "@knowledge-pods/owner-tool";
import type { Keychain } from "@knowledge-pods/signin";
import { scriptedModel, type Scripted } from "./fake-memory-server.js";
import { signedIn } from "./signed-in.js";
import startSolidServer, { type TestAccount } from "./solid-server.js";

const shared: ProvidedContext = {
  solidServerUrl: inject("solidServerUrl"),
  solidAccounts: inject("solidAccounts"),
  solidAgents: inject("solidAgents"),
};

// What must never run: each sets a mark the test looks for.
const markup = {
  item: `Nightly deploy at 02:00 <img src=x onerror="window.__xss='item'"> <script>window.__xss='item-script'</script> javascript:window.__xss='link'`,
  reply: `Noted. <img src=x onerror="window.__xss='reply'">`,
  name: `Richard <img src=x onerror="window.__xss='name'">`,
  label: `Product <script>window.__xss='label'</script>`,
};

interface Person {
  name: string;
  account: TestAccount;
  agent: TestAccount;
  pod: string;
  kp: string;
}

function person(pod: string, name: string, on = shared): Person {
  const base = on.solidServerUrl;
  const account = on.solidAccounts[pod];
  const agent = on.solidAgents[pod];
  if (account === undefined || agent === undefined)
    throw new Error(`No test account ${pod}.`);
  return {
    name,
    account,
    agent,
    pod: `${base}${pod}/`,
    kp: `${base}${pod}/knowledge-pods/`,
  };
}

const owner = person("owner", markup.name);
const reader = person("reader", "Jonas Gruber");

// The classification of the owner's memory server, scripted like the
// chat's model: the Pod's preferences name the same endpoint and model,
// so that remember calls it (specification 1.4).
const classification = {
  endpoint: "http://127.0.0.1:9/v1",
  model: "scripted-classifier",
};
const lisbon = "We fly to Lisbon in May.";
// Long, and with an end that Markdown would not show, so that the
// Review must show more than a few lines and the text as stored (#308).
const approvals = `A deploy needs two approvals.${" One comes from the team that runs the service.".repeat(20)}\n\n[^1]: The other from the owner.\u{e0041}`;
const approvalsShown = approvals.replace("\u{e0041}", "\ufffd");
// A rule in a topic nobody reads: remember asks whether to adopt it
// (task 3.4).
// Long, since the chat must show the whole fact it asks about (#308).
const rule = `Always name the sources of a recipe.${" A link is enough, a book needs its page.".repeat(60)}`;
const doorKey = "The workshop key hangs behind the blue door.";
const oven = "The oven in the kitchen runs ten degrees too hot.";
const ladder = "The ladder is on loan until Friday.";
const paint = "The fence gets two coats of paint.";
const drill = "The drill is in the red box.";

// The topic the model finds for a fact; none for any other.
const topicFor: Record<string, string> = {
  [rule]: "hobbies",
  [doorKey]: "workshop",
  [oven]: "kitchen",
  [ladder]: "attic",
  [paint]: "garden",
  [drill]: "tools",
};

// One fact, in its topic if it has one above, otherwise without, as a
// model answers that finds none: with a new topic proposed for the trip.
const classify: typeof fetch = (_input, init) => {
  const { messages } = JSON.parse(init?.body as string) as {
    messages: { role: string; content: string }[];
  };
  const { content } = JSON.parse(messages.at(-1)?.content ?? "{}") as {
    content: string;
  };
  const facts = [
    {
      content,
      topic: topicFor[content] ?? null,
      secondTopic: null,
      proposedTopic: content === lisbon ? "travel" : null,
      memoryType: content === rule ? "procedural" : "semantic",
      sensitivity: "low",
      confidence: 0.9,
      aboutOtherPerson: false,
      onwardSharing: "allowed",
      tags: [],
    },
  ];
  return Promise.resolve(
    new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ facts }) } }],
      }),
      { headers: { "content-type": "application/json" } },
    ),
  );
};

// What kp setup does for a person whose default agent exists: the Pod
// set up, the agent entered and named in the profile, and a name.
async function setUp(p: Person): Promise<void> {
  const session = await signedIn(p.account);
  try {
    const set = await setUpPod(session.fetch, {
      pod: p.pod,
      owner: p.account.webId,
    });
    expect(set.status).not.toBe("stopped");
    expect(await enterAgent(session.fetch, p.kp, p.agent.webId)).toEqual({
      status: "entered",
    });
    expect(
      await nameDefaultAgent(session.fetch, p.account.webId, p.agent.webId),
    ).toEqual({ status: "named" });
    const profile = p.account.webId.split("#")[0] ?? "";
    const named = await session.fetch(profile, {
      method: "PATCH",
      headers: { "content-type": "text/n3" },
      body: `@prefix solid: <http://www.w3.org/ns/solid/terms#> .
_:p a solid:InsertDeletePatch ;
  solid:inserts { <#me> <http://xmlns.com/foaf/0.1/name> ${JSON.stringify(p.name)} . } .`,
    });
    expect(named.ok).toBe(true);
    if (p === owner)
      for (const key of ["endpoint", "model"] as const)
        expect(
          await setClassification(session.fetch, {
            kp: p.kp,
            key,
            value: classification[key],
          }),
        ).toEqual({ status: "written" });
  } finally {
    await session.close();
  }
}

// The app for a person, its memory server in this process.
async function app(
  p: Person,
  script: Scripted[],
): Promise<RunningApp & { asked: () => string }> {
  const keychain: Keychain = {
    get: (account) =>
      Promise.resolve(
        account === p.account.webId ? JSON.stringify(p.account) : null,
      ),
    set: () => Promise.resolve(),
    delete: () => Promise.resolve(false),
  };
  const model = scriptedModel(script);
  const servers: { close: () => Promise<void> }[] = [];
  const running = await startApp({
    keychain,
    owner: p.account.webId,
    kp: p.kp,
    port: 0,
    agent: "default",
    chat: { endpoint: "http://127.0.0.1:9/v1", model: "scripted" },
    modelFetch: model.fetch,
    memoryTransport: () => {
      const [client, server] = InMemoryTransport.createLinkedPair();
      void startMemoryServer({
        values: {
          webid: p.account.webId,
          pod: p.pod,
          agent: "default",
          credentials: "in-process",
          classification: p === owner ? classification : {},
          chat: {},
          speech: {},
        },
        signIn: () => signedIn(p.agent),
        ...(p === owner ? { classification: { fetch: classify } } : {}),
      }).then(async (memory) => {
        servers.push(memory);
        await memory.server.connect(server);
      });
      return client;
    },
  });
  return {
    // What the chat's model was last sent, the tool results included.
    asked: () => JSON.stringify(model.requests.at(-1)?.body ?? null),
    server: running.server,
    signedOut: running.signedOut,
    close: async () => {
      await running.close();
      for (const s of servers) await s.close();
    },
  };
}

let browser: Browser;
const running: RunningApp[] = [];

beforeAll(async () => {
  await setUp(owner);
  await setUp(reader);
  browser = await chromium.launch();
});

afterAll(async () => {
  for (const r of running) await r.close();
  await browser.close();
});

const views = [
  "Chat",
  "Pod",
  "Review",
  "Shared with me",
  "People",
  "Agents",
  "Privacy",
];

// Vitest polls for one second by default; a step through the Solid
// server and the memory server takes longer.
const poll = <T>(read: () => T | Promise<T>) =>
  expect.poll(read, { timeout: 30_000, interval: 100 });

async function go(page: Page, view: string): Promise<void> {
  await page.getByRole("button", { name: view, exact: true }).click();
  await poll(() => page.getByRole("heading", { level: 1 }).textContent()).toBe(
    view,
  );
}

// What a view says when there is nothing in it, which a view that was
// not read must not say.
const emptyWords =
  /\b0 (topics|memories)|No one yet|Nothing shared with you yet|All caught up|memories written|No one shares/;

// Nothing of the markup became an element on the page as it is.
async function noElements(page: Page): Promise<void> {
  expect(await page.locator("img[src='x']").count()).toBe(0);
  expect(await page.locator("#root script").count()).toBe(0);
  expect(await page.locator("a[href^='javascript:']").count()).toBe(0);
}

// Nothing of the markup ran or became an element, in any view.
async function nothingRan(page: Page): Promise<void> {
  for (const view of views) {
    await go(page, view);
    expect(
      await page.evaluate(() => (window as { __xss?: string }).__xss),
    ).toBe(undefined);
    await noElements(page);
  }
}

test("a message is remembered, shared after the review before the first reader, and recalled by the reader's chat; markup runs nowhere", async () => {
  // The owner's chat: the model stores the message, then replies.
  const owners = await app(owner, [
    { calls: [{ name: "remember", arguments: { content: markup.item } }] },
    { reply: markup.reply },
    { calls: [{ name: "remember", arguments: { content: lisbon } }] },
    { reply: "Noted, in a new topic if you like." },
    { calls: [{ name: "remember", arguments: { content: approvals } }] },
    { reply: "Noted for the review." },
  ]);
  running.push(owners);
  const readers = await app(reader, [
    { calls: [{ name: "recall", arguments: { query: "deploy" } }] },
    { reply: "The nightly deploy runs at 02:00." },
  ]);
  running.push(readers);

  const a = await browser.newPage();
  await a.goto(owners.server.url);
  const b = await browser.newPage();
  await b.goto(readers.server.url);

  // Each adds the other in People, as kp contact add does: the reader
  // reads the owner's Pod (its root in the reader's source list; the test
  // server's profiles name no pim:storage, so it is given), the owner
  // shares with the reader.
  const addContact = async (page: Page, other: Person, handle: string) => {
    await go(page, "People");
    await page.getByRole("button", { name: "Add a person" }).click();
    await page
      .getByRole("textbox", { name: "WebID", exact: true })
      .fill(other.account.webId);
    await page.getByRole("button", { name: "Look up" }).click();
    await poll(() =>
      page.getByRole("textbox", { name: "Handle", exact: true }).isVisible(),
    ).toBe(true);
    expect(
      await page
        .getByRole("switch", { name: "Read what they share with me" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    await page.getByRole("textbox", { name: "Pod" }).fill(other.pod);
    await page
      .getByRole("textbox", { name: "Handle", exact: true })
      .fill(handle);
    await page.getByRole("button", { name: /^Add / }).click();
    await poll(() => page.locator(".plist2 li").count()).toBeGreaterThan(0);
  };
  await addContact(a, reader, "jonas");
  await addContact(b, owner, "richard");

  // A topic with markup in its name; the identifier comes from the name.
  await go(a, "Pod");
  await a.getByRole("button", { name: "New topic" }).click();
  await a.getByLabel("Name of the new topic").fill(markup.label);
  await poll(() => a.locator(".newtopic .nid").textContent()).toBe(
    "product-script-window-xss-label-script",
  );
  await a.getByLabel("Name of the new topic").press("Enter");
  await poll(() => a.locator(".trow", { hasText: markup.label }).count()).toBe(
    1,
  );

  // The owner's chat remembers it; the reply is shown as text.
  await go(a, "Chat");
  await a
    .getByLabel("Message")
    .fill("Remember: our nightly deploy runs at 02:00.");
  await a.getByRole("button", { name: "Send" }).click();
  await poll(() => a.getByText(markup.reply).count()).toBe(1);
  await poll(() => a.locator(".memchip").count()).toBe(1);

  // A memory for which the classification proposes a new topic: the
  // chat offers to create it, and the memory goes there, with no review
  // since nobody reads a new topic.
  await a.getByLabel("Message").fill(`Remember: ${lisbon}`);
  await a.getByRole("button", { name: "Send" }).click();
  const proposal = a.getByRole("button", { name: "Create topic travel" });
  await poll(() => proposal.count()).toBe(1);
  await proposal.click();
  await poll(() => a.getByText("Remembered in travel").count()).toBe(1);
  await poll(() => proposal.count()).toBe(0);
  await go(a, "Pod");
  await poll(() => a.locator(".trow", { hasText: "travel" }).count()).toBe(1);

  // The classification found no topic for the first memory: the Review
  // gives it one. Nobody reads that topic, so choosing it files the
  // memory there with no further question; it is not marked released,
  // and the review before the first reader asks about it (specification
  // 1.5, `kp item release`).
  await go(a, "Review");
  const loose = a.locator(".rcard", { hasText: "Nightly deploy" });
  await loose.getByRole("combobox", { name: "Choose a topic" }).click();
  await a.getByRole("option", { name: markup.label }).click();
  await poll(() => loose.count()).toBe(0);

  // The topic always asks (privacy.md), so the review before the first
  // reader lists the item whatever the model judged.
  await go(a, "Privacy");
  const always = a.getByRole("switch", {
    name: `Always ask in ${markup.label}`,
  });
  await always.click();
  await poll(() => always.getAttribute("aria-checked")).toBe("true");

  // Shared with the reader: the review before the first reader lists it.
  await go(a, "Pod");
  await a.locator(".trow", { hasText: markup.label }).click();
  await a
    .getByRole("button", { name: `Share ${markup.label}`, exact: true })
    .click();
  await a.getByRole("option", { name: "Jonas Gruber" }).click();
  await a.getByRole("button", { name: "Share", exact: true }).click();
  await poll(() => a.getByRole("heading", { level: 1 }).textContent()).toBe(
    "Review",
  );
  await a
    .locator(".rcard", { hasText: "Nightly deploy" })
    .getByRole("button", { name: "Include", exact: true })
    .click();
  await go(a, "Pod");
  await a.locator(".trow", { hasText: markup.label }).click();
  await poll(() =>
    a.getByRole("button", { name: "Jonas Gruber" }).count(),
  ).toBe(1);

  // The topic has a reader now: a memory given this topic in the Review
  // still waits, with the reader shown, until the owner decides.
  await go(a, "Chat");
  await a.getByLabel("Message").fill(`Remember: ${approvals}`);
  await a.getByRole("button", { name: "Send" }).click();
  await poll(() => a.getByText("Noted for the review.").count()).toBe(1);
  await go(a, "Review");
  const held = a.locator(".rcard", { hasText: approvalsShown });
  // Its whole text is on the page, none of it cut off or faded out.
  expect(
    await held
      .locator(".rtext")
      .evaluate(
        (text) =>
          text.scrollHeight <= text.clientHeight &&
          getComputedStyle(text).maskImage === "none",
      ),
  ).toBe(true);
  await held.getByRole("combobox", { name: "Choose a topic" }).click();
  await a.getByRole("option", { name: markup.label }).click();
  await poll(() =>
    held.getByRole("button", { name: "Include", exact: true }).count(),
  ).toBe(1);
  await held.getByRole("button", { name: "Keep private", exact: true }).click();
  await poll(() => held.count()).toBe(0);

  // The reader's chat recalls it from the owner's Pod.
  await b.reload();
  await go(b, "Chat");
  await b.getByLabel("Message").fill("How do we deploy?");
  await b.getByRole("button", { name: "Send" }).click();
  await poll(() => b.getByText(`Found 1 from ${markup.name}`).count()).toBe(1);
  await go(b, "Shared with me");
  await poll(() =>
    b.getByText(markup.item.slice(0, 40), { exact: false }).count(),
  ).toBe(1);
  // Its text in full, as Markdown, shows only once the memory is chosen.
  await b.locator(".mrow").first().click();
  await poll(() => b.locator(".preview .memdoc").count()).toBe(1);
  await noElements(b);

  await nothingRan(a);
  await nothingRan(b);
});

// The notice before the first message (ADR-0062): the page of an app
// whose chat model runs elsewhere. The answer of /api/me is changed on
// its way to the page; the app here has a model on this machine.
test("a chat model that is not on this computer is named before the first message, and nothing is sent before the person has read it", async () => {
  // The reply's links: the host is left out only where the link's text
  // is the host or the whole address, never because the text names it
  // somewhere.
  const owners = await app(owner, [
    {
      reply: [
        "[bank.example](https://evil.example/x)",
        "[https://ok.example/a](https://ok.example/a)",
        "[ok.example](https://ok.example/b)",
        "[bank.example, not evil.example](https://evil.example/y)",
      ].join(" "),
    },
  ]);
  running.push(owners);
  const page = await browser.newPage();
  await page.route("**/api/me", async (route) => {
    const response = await route.fetch();
    const me = (await response.json()) as { chat: Record<string, unknown> };
    await route.fulfill({
      response,
      json: {
        ...me,
        chat: { configured: true, local: false, host: "models.example" },
      },
    });
  });
  await page.goto(owners.server.url);
  const notice = page.getByRole("group", { name: "Notice" });
  await poll(() => notice.count()).toBe(1);
  expect(await notice.textContent()).toContain("models.example");
  const field = page.getByRole("textbox", { name: "Message" });
  expect(await field.isDisabled()).toBe(true);

  // Read once, for this start of the app: other views do not ask again.
  await notice.getByRole("button", { name: "Understood" }).click();
  await poll(() => notice.count()).toBe(0);
  expect(await field.isDisabled()).toBe(false);
  await go(page, "Pod");
  await go(page, "Chat");
  expect(await notice.count()).toBe(0);
  await field.fill("Hi");
  await field.press("Enter");
  await poll(() => page.locator(".msg.theirs .bubble a").count()).toBe(4);
  expect(
    await page.locator(".msg.theirs .link-host").allTextContents(),
  ).toEqual([" (evil.example)", " (evil.example)"]);
  await page.close();
});

test("the memory server's question appears in the chat, and the answer adopts the rule inside the call (task 3.4)", async () => {
  const owners = await app(owner, [
    { calls: [{ name: "remember", arguments: { content: rule } }] },
    { reply: "Adopted." },
  ]);
  running.push(owners);
  const page = await browser.newPage();
  await page.goto(owners.server.url);
  const field = page.getByRole("textbox", { name: "Message" });
  await field.fill("Remember: always name the sources of a recipe.");
  await field.press("Enter");

  const card = page.getByRole("group", { name: "Question" });
  await poll(() => card.count()).toBe(1);
  const text = (await card.textContent()) ?? "";
  expect(text).toContain("Add this rule for your agents?");
  // Nothing is cut in the app, so it does not say where the rest is.
  expect(text).not.toContain("cut off");
  expect(text).toContain(
    "hobbies: no readers on the list of shared topics; becomes a rule for your agents",
  );
  expect(text).toContain(rule);

  // While the question is open, another window already shows the whole
  // fact in the Review, named as a rule (#308).
  const second = await browser.newPage();
  await second.goto(owners.server.url);
  await go(second, "Review");
  const waiting = second.locator(".rcard", { hasText: rule });
  await poll(() => waiting.count()).toBe(1);
  expect(await waiting.getByText("A rule for your agents").count()).toBe(1);
  await second.close();

  await card.getByRole("button", { name: "adopt as rule" }).click();
  await poll(() =>
    page.locator(".msg.theirs .bubble").last().textContent(),
  ).toBe("Adopted.");

  // In effect: in its topic, without a confirmation, and not released.
  const session = await signedIn(owner.account);
  try {
    const listed = await session.fetch(`${owner.kp}memory/hobbies/`);
    const files = (await listed.text()).match(/[0-9a-f-]{36}\.jsonld/g) ?? [];
    const items = await Promise.all(
      [...new Set(files)].map(async (file) => {
        const got = await session.fetch(`${owner.kp}memory/hobbies/${file}`);
        return (await got.json()) as Record<string, unknown>;
      }),
    );
    const adopted = items.find((item) => item.content === rule);
    expect(adopted).toMatchObject({
      memoryType: "procedural",
      topic: "hobbies",
    });
    expect(adopted).not.toHaveProperty("confirmation");
    expect(adopted).not.toHaveProperty("releasedAt");
  } finally {
    await session.close();
  }
  await page.close();
});

test("a question the memory server gave up on is taken off the page (task 3.4)", async () => {
  const owners = await app(owner, []);
  running.push(owners);
  const page = await browser.newPage();
  // The chat's stream as the app sends it when the memory server gives
  // its question up: the card comes, then goes.
  const event = (name: string, data: unknown) =>
    `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
  await page.route("**/api/chat", (route) =>
    route.fulfill({
      headers: { "content-type": "text/event-stream" },
      body: [
        event("question", {
          id: "q1",
          message: "Share this note?",
          schema: {
            type: "object",
            properties: {
              item1: { type: "string", enum: ["release", "keep private"] },
            },
            required: ["item1"],
          },
        }),
        event("question-gone", { id: "q1" }),
        event("reply", { text: "Kept for the Review view." }),
        event("done", {}),
      ].join(""),
    }),
  );
  await page.goto(owners.server.url);
  const field = page.getByRole("textbox", { name: "Message" });
  await field.fill("Remember the deploy time.");
  await field.press("Enter");

  await poll(() =>
    page.locator(".msg.theirs .bubble").last().textContent(),
  ).toBe("Kept for the Review view.");
  expect(await page.getByRole("group", { name: "Question" }).count()).toBe(0);
  await page.close();
});

// ---------------------------------------- what the owner takes back

// An owner command through the interface of the person's app, to put in
// place what a test starts from.
async function command(
  started: RunningApp,
  words: string,
  args: Record<string, string | boolean> = {},
): Promise<unknown> {
  const response = await fetch(
    new URL("/api/command", started.server.url).href,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-kp-token": started.server.token,
      },
      body: JSON.stringify({ command: words.split(" "), args }),
    },
  );
  const answer: unknown = await response.json();
  expect(response.status, JSON.stringify(answer)).toBe(200);
  return answer;
}

// `other` in the address book of the app's person, unless there already.
async function knows(started: RunningApp, other: Person, handle: string) {
  const { contacts } = (await command(started, "contact list")) as {
    contacts: { handle: string }[];
  };
  if (contacts.some((c) => c.handle === handle)) return;
  await command(started, "contact add", {
    webid: other.account.webId,
    handle,
    "confirm-default-agent": other.agent.webId,
    pod: other.pod,
  });
}

async function say(page: Page, text: string): Promise<void> {
  await page.getByRole("textbox", { name: "Message" }).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
}

const reply = (page: Page, text: string) =>
  poll(() => page.locator(".msg.theirs .bubble").last().textContent()).toBe(
    text,
  );

// The items in a topic of the owner's Pod: the address and the text.
async function itemsIn(
  fetchFn: typeof fetch,
  topic: string,
): Promise<{ url: string; content: string }[]> {
  const container = `${owner.kp}memory/${topic}/`;
  const listed = await fetchFn(container);
  expect(listed.status).toBe(200);
  const files = (await listed.text()).match(/[0-9a-f-]{36}\.jsonld/g) ?? [];
  return Promise.all(
    [...new Set(files)].map(async (file) => {
      const got = await fetchFn(container + file);
      const { content } = (await got.json()) as { content: string };
      return { url: container + file, content };
    }),
  );
}

// What the owner's grant directories name for the agents of others: the
// topics an agent is told it may read (ADR-0004).
async function grantsOf(fetchFn: typeof fetch): Promise<string> {
  const container = `${owner.kp}grants/`;
  const listed = await fetchFn(container);
  expect(listed.status).toBe(200);
  const files = (await listed.text()).match(/[0-9a-f]{64}\.ttl/g) ?? [];
  const texts = [...new Set(files)].map(async (file) =>
    (await fetchFn(container + file)).text(),
  );
  return (await Promise.all(texts)).join("\n");
}

const statusOf = async (fetchFn: typeof fetch, url: string) => {
  const response = await fetchFn(url);
  await response.body?.cancel();
  return response.status;
};

// Opens the memory in the Pod view, its text beside the lists.
async function openMemory(page: Page, topic: string, content: string) {
  await go(page, "Pod");
  await page.locator(".trow", { hasText: topic }).click();
  await page.locator(".mrow", { hasText: content }).click();
  await poll(() => page.locator(".preview .memdoc").textContent()).toContain(
    content,
  );
}

// Writes the whole text of the open editor anew.
async function write(page: Page, text: string): Promise<void> {
  const editor = page.locator(".editor .cm-content");
  await editor.click();
  await editor.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
}

test("after the owner stops sharing a topic, the reader's chat no longer finds its memory and the reader is refused; what is still shared stays", async () => {
  const owners = await app(owner, [
    { calls: [{ name: "remember", arguments: { content: doorKey } }] },
    { reply: "Noted the key." },
    { calls: [{ name: "remember", arguments: { content: oven } }] },
    { reply: "Noted the oven." },
  ]);
  running.push(owners);
  const readers = await app(reader, [
    { calls: [{ name: "recall", arguments: { query: "key oven" } }] },
    { reply: "I found both." },
    { calls: [{ name: "recall", arguments: { query: "key oven" } }] },
    { reply: "I found one." },
  ]);
  running.push(readers);
  await knows(owners, reader, "jonas");
  await knows(readers, owner, "richard");
  for (const [id, label] of [
    ["workshop", "Workshop"],
    ["kitchen", "Kitchen"],
  ] as const) {
    await command(owners, "topic add", { id, label });
    await command(owners, "share add", {
      topic: id,
      contact: "jonas",
      "every-role": true,
    });
  }

  const a = await browser.newPage();
  await a.goto(owners.server.url);
  await say(a, `Remember: ${doorKey}`);
  await reply(a, "Noted the key.");
  await say(a, `Remember: ${oven}`);
  await reply(a, "Noted the oven.");

  const b = await browser.newPage();
  await b.goto(readers.server.url);
  const asOwner = await signedIn(owner.account);
  const asReader = await signedIn(reader.account);
  const asAgent = await signedIn(reader.agent);
  try {
    // While it is shared: the chat finds it, and both may read it.
    await say(b, "What do you know about the house?");
    await reply(b, "I found both.");
    expect(readers.asked()).toContain(doorKey);
    expect(readers.asked()).toContain(oven);
    const item = (await itemsIn(asOwner.fetch, "workshop")).find(
      (i) => i.content === doorKey,
    );
    if (item === undefined) throw new Error("The memory is not in its topic.");
    const places = [item.url, `${owner.kp}memory/workshop/`];
    for (const who of [asAgent, asReader])
      for (const url of places)
        expect(await statusOf(who.fetch, url)).toBe(200);
    expect(await grantsOf(asOwner.fetch)).toContain("memory/workshop/");

    // The owner takes the reader off the topic; the button waits for
    // the handle.
    await go(a, "Pod");
    await a.locator(".trow", { hasText: "Workshop" }).click();
    await a.getByRole("button", { name: "Jonas Gruber" }).click();
    await a.getByRole("button", { name: "Stop sharing" }).click();
    const dialog = a.getByRole("alertdialog", {
      name: "Stop sharing Workshop with Jonas Gruber?",
    });
    const stop = dialog.getByRole("button", { name: "Stop sharing" });
    await poll(() => stop.count()).toBe(1);
    expect(await stop.isDisabled()).toBe(true);
    await dialog.getByRole("textbox").fill("jonas");
    await stop.click();
    await poll(() => a.locator(".pathbar").textContent()).toContain(
      "read by nobody",
    );

    // The Pod refuses the reader and their agent, item and list alike.
    for (const who of [asAgent, asReader])
      for (const url of places)
        expect(await statusOf(who.fetch, url)).toBe(403);
    // Nor is the agent still told of the topic.
    const grants = await grantsOf(asOwner.fetch);
    expect(grants).toContain("memory/kitchen/");
    expect(grants).not.toContain("memory/workshop/");

    // The same question finds only what is still shared.
    await say(b, "And now?");
    await reply(b, "I found one.");
    expect(readers.asked()).toContain(oven);
    expect(readers.asked()).not.toContain(doorKey);
    await b.reload();
    await go(b, "Shared with me");
    await poll(() => b.locator(".mrow", { hasText: oven }).count()).toBe(1);
    expect(await b.locator(".mrow", { hasText: doorKey }).count()).toBe(0);
  } finally {
    await asAgent.close();
    await asReader.close();
    await asOwner.close();
  }
  await a.close();
  await b.close();
});

test("a memory nobody else reads is edited and deleted without naming anyone", async () => {
  const owners = await app(owner, [
    { calls: [{ name: "remember", arguments: { content: ladder } }] },
    { reply: "Noted." },
  ]);
  running.push(owners);
  await command(owners, "topic add", { id: "attic", label: "Attic" });
  const page = await browser.newPage();
  await page.goto(owners.server.url);
  await say(page, `Remember: ${ladder}`);
  await reply(page, "Noted.");
  const session = await signedIn(owner.account);
  try {
    const texts = async () =>
      (await itemsIn(session.fetch, "attic")).map((i) => i.content);
    expect(await texts()).toEqual([ladder]);

    // Saved at once: there is nobody to ask about.
    const later = "The ladder is on loan until Monday.";
    await openMemory(page, "Attic", ladder);
    await page.getByRole("button", { name: "Edit the Markdown" }).click();
    await write(page, later);
    await page.getByRole("button", { name: "Save" }).click();
    await poll(() => page.locator(".preview .memdoc").textContent()).toBe(
      later,
    );
    expect(await page.locator(".mrow").allTextContents()).toEqual([
      expect.stringContaining(later),
    ]);
    // The earlier version stays in the Pod (ADR-0016).
    expect((await texts()).sort()).toEqual([ladder, later].sort());

    // Deleted for good, with its earlier version, once the person agreed.
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const dialog = page.getByRole("alertdialog", {
      name: "Delete this memory for good?",
    });
    await poll(() => dialog.count()).toBe(1);
    expect(await dialog.textContent()).toContain("This cannot be undone.");
    expect(await dialog.textContent()).not.toContain("no longer find it");
    await dialog.getByRole("button", { name: "Delete" }).click();
    await poll(() => page.locator(".mrow").count()).toBe(0);
    expect(await texts()).toEqual([]);
  } finally {
    await session.close();
  }
  await page.close();
});

test("a memory others read is edited and deleted only after its readers are named and the owner agreed", async () => {
  const owners = await app(owner, [
    { calls: [{ name: "remember", arguments: { content: paint } }] },
    { reply: "Noted." },
  ]);
  running.push(owners);
  await knows(owners, reader, "jonas");
  await command(owners, "topic add", { id: "garden", label: "Garden" });
  await command(owners, "share add", {
    topic: "garden",
    contact: "jonas",
    "every-role": true,
  });
  const page = await browser.newPage();
  await page.goto(owners.server.url);
  await say(page, `Remember: ${paint}`);
  await reply(page, "Noted.");
  const agent = await signedIn(reader.agent);
  try {
    const texts = async () =>
      (await itemsIn(agent.fetch, "garden")).map((i) => i.content);
    expect(await texts()).toEqual([paint]);

    // The reader is named; Cancel writes nothing and keeps the draft.
    const three = "The fence gets three coats of paint.";
    await openMemory(page, "Garden", paint);
    await page.getByRole("button", { name: "Edit the Markdown" }).click();
    await write(page, three);
    const save = page.locator(".editor").getByRole("button", { name: "Save" });
    await save.click();
    const release = page.getByRole("alertdialog", {
      name: "Save it for your readers too?",
    });
    await poll(() => release.count()).toBe(1);
    expect(await release.textContent()).toContain("Garden is read by jonas.");
    await release.getByRole("button", { name: "Cancel" }).click();
    await poll(() => release.count()).toBe(0);
    expect(await page.locator(".editor .cm-content").textContent()).toBe(three);
    expect(await texts()).toEqual([paint]);

    // Agreed: the reader gets the new text.
    await save.click();
    await release.getByRole("button", { name: "Save" }).click();
    await poll(() => page.locator(".preview .memdoc").textContent()).toBe(
      three,
    );
    expect(await texts()).toContain(three);

    // Deleting names the reader too, and Cancel keeps the memory.
    const remove = async () => {
      await page.getByRole("button", { name: "More", exact: true }).click();
      await page.getByRole("menuitem", { name: "Delete" }).click();
    };
    const dialog = page.getByRole("alertdialog", {
      name: "Delete this memory for good?",
    });
    await remove();
    await poll(() => dialog.count()).toBe(1);
    expect(await dialog.textContent()).toContain(
      "Readers who no longer find it: Jonas Gruber.",
    );
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await poll(() => dialog.count()).toBe(0);
    expect(await texts()).toContain(three);

    // Nothing of it is left for the reader, the earlier text included.
    await remove();
    await dialog.getByRole("button", { name: "Delete" }).click();
    await poll(() => page.locator(".mrow").count()).toBe(0);
    expect(await texts()).toEqual([]);
  } finally {
    await agent.close();
  }
  await page.close();
});

test("a topic only a group reads is shown as read by that group, never as private", async () => {
  const owners = await app(owner, [
    { calls: [{ name: "remember", arguments: { content: drill } }] },
    { reply: "Noted." },
  ]);
  running.push(owners);
  await knows(owners, reader, "jonas");
  await command(owners, "topic add", { id: "tools", label: "Tools" });
  await command(owners, "group add", { id: "crew", name: "Crew" });
  await command(owners, "group member add", {
    group: "crew",
    handle: "jonas",
    "every-role": true,
  });
  const session = await signedIn(owner.account);
  const member = await signedIn(reader.account);
  try {
    // The app does not offer to share with a group: as the command line
    // does it.
    await shareAddGroupCommand(
      {
        fetch: session.fetch,
        owner: owner.account.webId,
        kp: owner.kp,
        report: () => {},
      },
      "tools",
      "crew",
    );
    const page = await browser.newPage();
    await page.goto(owners.server.url);
    await say(page, `Remember: ${drill}`);
    await reply(page, "Noted.");
    // The member reads it, so nothing on the page may say otherwise.
    expect(
      (await itemsIn(member.fetch, "tools")).map((i) => i.content),
    ).toEqual([drill]);

    await go(page, "Pod");
    const row = page.locator(".trow", { hasText: "Tools" });
    await row.click();
    const details = page.locator(".preview");
    await poll(() => page.locator(".pathbar").textContent()).toContain(
      "1 shared · 0 waiting · read by Crew (group)",
    );
    expect(await row.locator(".mini").getAttribute("title")).toBe(
      "Crew (group)",
    );
    expect(await details.locator(".readers").textContent()).toBe(
      "Crew (group)",
    );
    expect(await details.textContent()).not.toContain("Only you");
    await page.locator(".mrow", { hasText: drill }).click();
    await poll(() => details.locator(".pill.shared").textContent()).toBe(
      "Crew (group) can read",
    );
    expect(await details.textContent()).not.toContain("Only you");

    // The filter finds it for the group, not as the owner's alone.
    await page.getByRole("button", { name: "Filters" }).click();
    for (const [who, found] of [
      ["Only you", 0],
      ["Crew (group)", 1],
    ] as const) {
      await page.getByRole("combobox", { name: "Can read" }).click();
      const option = page.getByRole("option", { name: who, exact: true });
      await option.click();
      await poll(() => option.count()).toBe(0);
      await poll(() => page.locator(".mrow").count()).toBe(found);
    }
    await page.keyboard.press("Escape");
    await poll(() => page.locator(".filters").count()).toBe(0);

    // The questions before it is taken away name the group.
    await page.locator(".mrow", { hasText: drill }).click();
    await poll(() => details.locator(".memdoc").count()).toBe(1);
    for (const [action, title] of [
      ["Withdraw", "Withdraw this memory?"],
      ["Delete", "Delete this memory for good?"],
    ] as const) {
      await page.getByRole("button", { name: "More", exact: true }).click();
      await page.getByRole("menuitem", { name: action }).click();
      const dialog = page.getByRole("alertdialog", { name: title });
      await poll(() => dialog.count()).toBe(1);
      expect(await dialog.textContent()).toContain(
        "Readers who no longer find it: Crew (group).",
      );
      // The last one is agreed to: only an empty topic can be removed.
      await dialog
        .getByRole("button", { name: action === "Delete" ? action : "Cancel" })
        .click();
      await poll(() => dialog.count()).toBe(0);
    }
    await poll(() => page.locator(".mrow").count()).toBe(0);
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "Remove topic" }).click();
    const removal = page.getByRole("alertdialog", {
      name: "Remove the topic Tools?",
    });
    await poll(() => removal.count()).toBe(1);
    expect(await removal.textContent()).toContain(
      "Readers who lose access: Crew (group).",
    );
    await page.close();
  } finally {
    await member.close();
    await session.close();
  }
});

test("the settings of the Privacy view are saved in the Pod and still there after a reload", async () => {
  const owners = await app(owner, []);
  running.push(owners);
  await command(owners, "topic add", { id: "letters", label: "Letters" });
  const page = await browser.newPage();
  await page.goto(owners.server.url);
  await go(page, "Privacy");
  const always = page.getByRole("switch", { name: "Always ask in Letters" });
  const threshold = page.getByRole("slider", { name: "Confidence threshold" });
  const general = page.getByRole("button", { name: "Edit In general" });
  const wish = "When in doubt, ask me before anyone reads it.";
  await poll(() => always.getAttribute("aria-checked")).toBe("false");
  const before = await threshold.inputValue();
  expect(before).not.toBe("0.85");
  expect(await general.textContent()).not.toContain(wish);

  const session = await signedIn(owner.account);
  try {
    const file = async () =>
      (await session.fetch(`${owner.kp}settings/privacy.md`)).text();

    await always.click();
    await poll(file).toMatch(/always_ask:[^#]*\bletters\b/);
    // Until the page has read the file again: it saves the text only on
    // the version it holds.
    const readAgain = page.waitForResponse(
      async (response) =>
        response.url().endsWith("/api/command") &&
        (await response.text()).includes("confidence_threshold: 0.85"),
    );
    await threshold.fill("0.85");
    await readAgain;
    expect(await file()).toMatch(/confidence_threshold: 0\.85\b/);
    // The first edit opens the guide; writing starts at the section.
    await general.click();
    await page.getByRole("button", { name: "Start writing" }).click();
    const editor = page.locator(".editor .cm-content");
    await poll(() => editor.count()).toBe(1);
    await editor.press("ControlOrMeta+End");
    await page.keyboard.insertText(`\n${wish}\n`);
    await page.getByRole("button", { name: "Save" }).click();
    await poll(() => general.textContent()).toContain(wish);
    expect(await file()).toContain(wish);
  } finally {
    await session.close();
  }

  await page.reload();
  await go(page, "Privacy");
  await poll(() => always.getAttribute("aria-checked")).toBe("true");
  expect(await threshold.inputValue()).toBe("0.85");
  expect(await general.textContent()).toContain(wish);
  // The two values as they were, for a test that comes after this one.
  await command(owners, "privacy threshold", { value: before });
  await command(owners, "privacy ask remove", { topic: "letters" });
  await page.close();
});

test("when the Solid server cannot be reached, the page says so, for a command and after a reload", async () => {
  // A server of its own to stop, since the other tests need theirs.
  const provided: Partial<ProvidedContext> = {};
  const stopServer = await startSolidServer({
    provide: (name: keyof ProvidedContext, value: never) => {
      provided[name] = value;
    },
  } as unknown as TestProject);
  let stopped = false;
  try {
    const alone = person("owner", "Nora Winter", provided as ProvidedContext);
    await setUp(alone);
    const alones = await app(alone, []);
    running.push(alones);
    const page = await browser.newPage();
    await page.goto(alones.server.url);
    await go(page, "Pod");
    await poll(() => page.locator(".trow").count()).toBeGreaterThan(0);
    const notes = page.getByRole("alert");
    expect(await notes.count()).toBe(0);

    stopped = true;
    await stopServer();
    // The words of specification 1.5, "Errors".
    const down = /The Solid server did not answer\. Try again later\./;
    await page.getByRole("button", { name: "New topic" }).click();
    const name = page.getByLabel("Name of the new topic");
    await name.fill("Attic finds");
    await name.press("Enter");
    await poll(() => notes.allTextContents()).toEqual([
      expect.stringMatching(down),
    ]);
    // What was typed stays, to try again.
    expect(await name.inputValue()).toBe("Attic finds");
    await page.reload();
    await poll(() => notes.allTextContents()).toEqual([
      expect.stringMatching(down),
    ]);
    // Also with the notification closed, no view looks as if everything
    // were gone (#310).
    await notes.getByRole("button", { name: "Close" }).click();
    expect(await notes.count()).toBe(0);
    for (const [view, title] of [
      ["Pod", "Your Pod could not be read"],
      ["Review", "Your Pod could not be read"],
      ["Shared with me", "What others share with you could not be read"],
      ["People", "Your contacts could not be read"],
      ["Agents", "Your Pod could not be read"],
    ] as const) {
      await go(page, view);
      const body = page.locator(".main");
      expect(await body.innerText()).not.toMatch(emptyWords);
      expect(await body.innerText()).toContain(title);
      expect(
        await body.getByRole("button", { name: "Try again" }).isEnabled(),
      ).toBe(true);
    }
    // The reason, and an attempt that fails again leaves the view as it is.
    await go(page, "People");
    await poll(() => page.locator(".main").innerText()).toMatch(down);
    await page.getByRole("button", { name: "Try again" }).click();
    await poll(() => notes.allTextContents()).toEqual([
      expect.stringMatching(down),
    ]);
    expect(await page.locator(".main").innerText()).toContain(
      "Your contacts could not be read",
    );
    await page.close();
  } finally {
    if (!stopped) await stopServer();
  }
});

test("a view says nothing before its read answers, why it failed, and shows what is there after Try again", async () => {
  const owners = await app(owner, []);
  running.push(owners);
  await knows(owners, reader, "jonas");
  const page = await browser.newPage();
  // The read of the Pod waits, then fails, then reaches the app.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const reason = "The sharing record is not valid.";
  await page.route("**/api/pod", async (route) => {
    await held;
    await route.fulfill({
      status: 500,
      json: { error: { code: "record-invalid", message: reason } },
    });
  });
  await page.goto(owners.server.url);
  const body = page.locator(".main");
  for (const view of ["Pod", "Review", "Shared with me", "People", "Agents"]) {
    await go(page, view);
    expect(await body.innerText()).not.toMatch(emptyWords);
  }
  release();

  await go(page, "Pod");
  await poll(() => body.innerText()).toContain("Your Pod could not be read");
  expect(await body.innerText()).toContain(reason);
  // The contacts were read, so they show; who reads what is not known.
  await go(page, "People");
  await poll(() => body.innerText()).toContain("Reads from you");
  const reads = page.locator(".pblock", {
    has: page.getByRole("heading", { name: "Reads from you" }),
  });
  expect(await reads.textContent()).toContain("Your Pod could not be read");
  expect(await reads.textContent()).not.toContain("Nothing yet");
  await go(page, "Privacy");
  const always = page.locator(".pcard", {
    has: page.getByRole("heading", { name: "Always ask" }),
  });
  await poll(() => always.textContent()).toContain(
    "Your Pod could not be read",
  );
  expect(await always.textContent()).not.toContain("0 of 0");

  await go(page, "Pod");
  await page.unroute("**/api/pod");
  await page.getByRole("button", { name: "Try again" }).click();
  await poll(() => page.locator(".trow").count()).toBeGreaterThan(0);
  // A later read that fails keeps what was read. The first failure's
  // notification is closed, so that the next one is this read's.
  const notes = page.getByRole("alert");
  await notes.getByRole("button", { name: "Close" }).click();
  await poll(() => notes.count()).toBe(0);
  await page.route("**/api/pod", (route) =>
    route.fulfill({
      status: 500,
      json: { error: { code: "record-invalid", message: reason } },
    }),
  );
  await page.getByRole("button", { name: "New topic" }).click();
  const name = page.getByLabel("Name of the new topic");
  await name.fill("Kept in sight");
  await name.press("Enter");
  await poll(() => notes.allTextContents()).toEqual([
    expect.stringContaining(reason),
  ]);
  expect(await page.locator(".trow").count()).toBeGreaterThan(0);

  // The Pod was read, the contacts were not: whom to share with is not
  // known, which is not "everyone reads it already".
  await page.unroute("**/api/pod");
  await page.route("**/api/command", async (route) => {
    const { command: words } = route.request().postDataJSON() as {
      command: string[];
    };
    if (words.join(" ") !== "contact list") return route.fallback();
    return route.fulfill({
      status: 500,
      json: { error: { code: "address-book-invalid", message: reason } },
    });
  });
  await page.reload();
  await go(page, "Pod");
  await page.locator(".trow", { hasText: "Kept in sight" }).click();
  await page
    .getByRole("button", { name: "Share Kept in sight", exact: true })
    .click();
  await poll(() => page.locator(".pop").innerText()).toContain(
    "Your contacts could not be read",
  );
  expect(await page.locator(".pop").innerText()).not.toContain("Everyone");
  await command(owners, "topic remove", { id: "kept-in-sight" });
  await page.close();
});
