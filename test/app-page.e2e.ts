// The app's page end to end (task A.4; specification of the app): two
// people, each with the app in a browser, against one Solid server. The
// owner's chat remembers a message, the owner shares its topic with the
// reader after the review before the first reader, and the reader's chat
// recalls it. Markup and script in an item, a reply, a name and a label
// are shown as text in every view and never run (ADR-0063).
//
// The chat's model is scripted; the memory server is the real one,
// signed in as each person's default agent, in this process.
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { chromium, type Browser, type Page } from "@playwright/test";
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { startApp, type RunningApp } from "@knowledge-pods/app";
import { startMemoryServer } from "@knowledge-pods/memory-server";
import {
  enterAgent,
  nameDefaultAgent,
  setClassification,
  setUpPod,
} from "@knowledge-pods/owner-tool";
import type { Keychain } from "@knowledge-pods/signin";
import { scriptedModel, type Scripted } from "./fake-memory-server.js";
import { signedIn } from "./signed-in.js";
import type { TestAccount } from "./solid-server.js";

const base = inject("solidServerUrl");
const accounts = inject("solidAccounts");
const agents = inject("solidAgents");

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

function person(pod: string, name: string): Person {
  const account = accounts[pod];
  const agent = agents[pod];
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
const approvals = "A deploy needs two approvals.";
// A rule in a topic nobody reads: remember asks whether to adopt it
// (task 3.4).
const rule = "Always name the sources of a recipe.";

// One fact without a topic, as a model answers that finds none: with a
// new topic proposed for the trip, without one otherwise.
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
      topic: content === rule ? "hobbies" : null,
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
async function app(p: Person, script: Scripted[]): Promise<RunningApp> {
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
  const held = a.locator(".rcard", { hasText: approvals });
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
  expect(text).toContain("Your agent wants to store 1 item(s)");
  expect(text).toContain(
    "hobbies: no readers on the list of shared topics; becomes a rule for your agents",
  );
  expect(text).toContain(rule);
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
          message: "Your agent wants to store 1 item(s) ...",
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
