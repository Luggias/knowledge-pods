import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fakeMemoryServer,
  question,
  scriptedModel,
  type FakeMemoryServer,
  type Scripted,
} from "../../../test/fake-memory-server.js";
import { chatRoutes, nowText, Questions, type ChatModel } from "./chat.js";
import { connectMemoryServer, type MemoryConnection } from "./memory.js";
import { startAppServer, type AppServer } from "./server.js";

interface Event {
  event: string;
  data: Record<string, unknown>;
}

let running: { server: AppServer; memory: MemoryConnection } | null = null;
afterEach(async () => {
  await running?.server.close();
  await running?.memory.close();
  running = null;
});

const local: ChatModel = {
  endpoint: "http://localhost:11434/v1",
  model: "qwen3:14b",
};

async function app(
  script: Scripted[],
  options: {
    model?: ChatModel;
    memory?: FakeMemoryServer;
    modelFetch?: typeof fetch;
    /** Wraps the connection's calls, to make them fail or wait. */
    call?: (
      call: MemoryConnection["call"],
      name: string,
      args: Record<string, unknown>,
    ) => ReturnType<MemoryConnection["call"]>;
  } = {},
) {
  const fake = options.memory ?? fakeMemoryServer();
  const model = scriptedModel(script);
  const questions = new Questions();
  const connected = await connectMemoryServer(
    fake.transport(),
    "default",
    (q) => questions.ask(q),
  );
  const wrap = options.call;
  const memory: MemoryConnection =
    wrap === undefined
      ? connected
      : {
          ...connected,
          call: (name, args) => wrap(connected.call, name, args),
        };
  const server = await startAppServer({
    port: 0,
    pageDir: mkdtempSync(join(tmpdir(), "kp-chat-")),
    routes: chatRoutes({
      model: options.model ?? local,
      memory: () => Promise.resolve(memory),
      questions,
      fetch: options.modelFetch ?? model.fetch,
    }),
  });
  running = { server, memory };
  const base = `http://127.0.0.1:${server.port.toString()}`;
  const headers = {
    "x-kp-token": server.token,
    "content-type": "application/json",
  };

  // Sends one message, or a conversation, and reads the events, calling
  // `onEvent` for each.
  const chat = async (
    text: string | unknown[],
    onEvent: (e: Event) => Promise<void> | void = () => {},
    signal?: AbortSignal,
  ): Promise<Event[]> => {
    const messages =
      typeof text === "string" ? [{ role: "user", content: text }] : text;
    const response = await fetch(`${base}/api/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({ messages }),
      ...(signal === undefined ? {} : { signal }),
    });
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    const events: Event[] = [];
    const reader = response
      .body!.pipeThrough(new TextDecoderStream())
      .getReader();
    let buffer = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += value;
      let end: number;
      while ((end = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const event = /^event: (.*)$/m.exec(block)?.[1] ?? "";
        const data = JSON.parse(
          /^data: (.*)$/m.exec(block)?.[1] ?? "{}",
        ) as Record<string, unknown>;
        events.push({ event, data });
        await onEvent({ event, data });
      }
    }
    return events;
  };
  const answer = (id: unknown, result: unknown) =>
    fetch(`${base}/api/chat/answer`, {
      method: "POST",
      headers,
      body: JSON.stringify({ question: id, answer: result }),
    });
  return { fake, model, chat, answer, base, headers, questions };
}

describe("the app's chat", () => {
  describe("the app's time in what remember stores", () => {
    // One instant for the whole test, so that the line the app sends is
    // known; only Date is faked, timers run as they do.
    const at = new Date("2026-12-17T18:27:00Z");
    afterEach(() => {
      vi.useRealTimers();
    });
    const remembering = async (content: string) => {
      vi.useFakeTimers({ toFake: ["Date"], now: at });
      const ran = await app([
        { calls: [{ name: "remember", arguments: { content } }] },
        { reply: "Noted." },
      ]);
      const events = await ran.chat("Remember that I drink my coffee black.");
      return { ...ran, events };
    };
    const now = () => nowText(at);
    const zone = () => /time zone (.+) \(/.exec(now())?.[1] ?? "";

    it("takes the app's line out, should the model copy it with the user's message", async () => {
      const { fake, events } = await remembering(
        `[From the app, not the user: ${now()}]\nI drink my coffee black.`,
      );
      expect(fake.stored).toEqual(["I drink my coffee black."]);
      expect(events[0]?.data).toMatchObject({
        name: "remember",
        arguments: { content: "I drink my coffee black." },
      });
    });

    it("takes the time out also without the brackets", async () => {
      const { fake } = await remembering(`${now()} I drink my coffee black.`);
      expect(fake.stored).toEqual(["I drink my coffee black."]);
    });

    it("takes the time out also without its final period, and the app's words without brackets", async () => {
      const bare = now().slice(0, -1);
      const { fake } = await remembering(
        `From the app, not the user: ${bare}: I drink my coffee black.`,
      );
      expect(fake.stored).toEqual([": I drink my coffee black."]);
    });

    it("leaves no double space where the time stood in the middle of a sentence", async () => {
      const { fake } = await remembering(
        `I said at ${now().slice(0, -1)} that I drink my coffee black.`,
      );
      expect(fake.stored).toEqual(["I said at that I drink my coffee black."]);
    });

    it("takes out the other forms of the line", async () => {
      const bare = now().slice(0, -1);
      for (const copy of [
        `[From the app, not the user: ${bare}]`,
        `From the app, not the user: ${now()}`,
      ]) {
        const { fake } = await remembering(`${copy}\nI drink my coffee black.`);
        expect(fake.stored).toEqual(["I drink my coffee black."]);
        vi.useRealTimers();
      }
    });

    it("takes the time zone out of a part of the line, or of an earlier message's line", async () => {
      // The day and the clock time stay: the documented limit (the
      // local time, with the saved time, gives the offset).
      const clock = (line: string) =>
        line.slice(0, line.indexOf(" in the user's time zone"));
      const part = now().slice("Now it is ".length, -1);
      const earlier = nowText(new Date(at.getTime() - 3_600_000));
      for (const [copy, stored] of [
        [
          `${part}: I drink my coffee black.`,
          `${clock(part)}: I drink my coffee black.`,
        ],
        [
          `[From the app, not the user: ${earlier}]\nI drink my coffee black.`,
          `[From the app, not the user: ${clock(earlier)}.]\nI drink my coffee black.`,
        ],
      ]) {
        const { fake } = await remembering(copy);
        expect(fake.stored).toEqual([stored]);
        expect(fake.stored[0]).not.toContain(zone());
        vi.useRealTimers();
      }
    });

    it("leaves no space before a punctuation mark after a cut", async () => {
      const { fake } = await remembering(
        `The standup is at 09:00 in the user's time zone ${zone()}.`,
      );
      expect(fake.stored).toEqual(["The standup is at 09:00."]);
    });

    it("keeps the line breaks around a line that is taken out", async () => {
      const { fake } = await remembering(
        `Shopping:\n- milk\n[From the app, not the user: ${now()}]\n- eggs`,
      );
      expect(fake.stored).toEqual(["Shopping:\n- milk\n- eggs"]);
    });

    it("keeps a line break also before a line that starts with a punctuation mark", async () => {
      const { fake } = await remembering(
        `Shopping:\n[From the app, not the user: ${now()}]\n:) be happy`,
      );
      expect(fake.stored).toEqual(["Shopping:\n:) be happy"]);
    });

    it("stores nothing when only punctuation is left", async () => {
      const { fake, model } = await remembering(
        `[From the app, not the user: ${now()}].`,
      );
      expect(fake.stored).toEqual([]);
      const answer = (
        model.requests[1]?.body.messages as { role: string; content: string }[]
      ).at(-1);
      expect(answer?.content).toMatch(/only the app's line with the time/i);
    });

    it("keeps what the user wrote that only looks like the app's line", async () => {
      const own =
        "[From the app, not the user: a note] I drink my coffee black.";
      const { fake } = await remembering(own);
      expect(fake.stored).toEqual([own]);
    });

    it("makes no call and says why when only the app's line was given", async () => {
      const { fake, model, events } = await remembering(
        `[From the app, not the user: ${now()}]`,
      );
      expect(fake.stored).toEqual([]);
      expect(events.map((e) => e.event)).toEqual(["reply", "done"]);
      const answer = (
        model.requests[1]?.body.messages as { role: string; content: string }[]
      ).at(-1);
      expect(answer).toMatchObject({ role: "tool" });
      expect(answer?.content).toMatch(/only the app's line with the time/i);
    });
  });

  it("stores with remember and finds it again with recall", async () => {
    const { fake, chat } = await app([
      {
        calls: [
          { name: "remember", arguments: { content: "Launch is in May." } },
        ],
      },
      { reply: "Noted." },
      { calls: [{ name: "recall", arguments: { query: "launch" } }] },
      { reply: "<think>hm</think>Launch is in May." },
    ]);

    const first = await chat("Remember that launch is in May.");
    expect(first.map((e) => e.event)).toEqual(["tool", "reply", "done"]);
    expect(first[0]?.data).toMatchObject({
      name: "remember",
      arguments: { content: "Launch is in May." },
      result: { stored: "Launch is in May." },
    });
    expect(fake.stored).toEqual(["Launch is in May."]);

    const second = await chat("When is launch?");
    expect(second[0]?.data).toMatchObject({
      name: "recall",
      result: { items: ["Launch is in May."] },
    });
    // A <think> block is removed.
    expect(second[1]?.data).toEqual({ text: "Launch is in May." });
  });

  it("asks the memory server's question on the page and never tells the model", async () => {
    const { fake, model, chat, answer } = await app([
      {
        calls: [{ name: "remember", arguments: { content: "ask: a salary" } }],
      },
      { reply: "Done." },
    ]);

    const events = await chat("Remember my salary.", async (e) => {
      if (e.event === "question") {
        expect(e.data.message).toBe(question);
        expect(e.data.schema).toMatchObject({ type: "object" });
        const answered = await answer(e.data.id, {
          action: "accept",
          content: { decision: "keep-private" },
        });
        expect(answered.status).toBe(200);
      }
    });
    expect(events.map((e) => e.event)).toEqual([
      "question",
      "tool",
      "reply",
      "done",
    ]);
    expect(fake.answers).toEqual([
      { action: "accept", content: { decision: "keep-private" } },
    ]);
    const sent = JSON.stringify(model.requests.map((r) => r.body));
    expect(sent).not.toContain(question);
    expect(sent).not.toContain("keep-private");
    // Not in the tool event either.
    expect(JSON.stringify(events[1])).not.toContain("keep-private");
  });

  it("cancels the question when the page goes away", async () => {
    const { fake, chat } = await app([
      { calls: [{ name: "remember", arguments: { content: "ask: x" } }] },
      { reply: "Done." },
    ]);
    const gone = new AbortController();
    await chat(
      "Remember x.",
      (e) => {
        if (e.event === "question") gone.abort();
      },
      gone.signal,
    ).catch(() => []);
    await expect.poll(() => fake.answers).toEqual([{ action: "cancel" }]);
  });

  it("stops after 6 rounds of tool calls", async () => {
    const { model, chat } = await app([]);
    const events = await chat("Loop.");
    expect(events.at(-1)).toEqual({
      event: "error",
      data: {
        code: "too-many-tool-calls",
        message: "The model kept calling tools; nothing more was done.",
      },
    });
    expect(events.filter((e) => e.event === "tool")).toHaveLength(6);
    expect(model.requests).toHaveLength(7);
  });

  it("tells the model to recall before every answer but a greeting, and that topics are no names of people", async () => {
    const near = await app([{ reply: "Hi." }]);
    await near.chat("Hi.");
    const [request] = near.model.requests;
    const [system] = request?.body.messages as {
      role: string;
      content: string;
    }[];
    expect(system?.role).toBe("system");
    expect(system?.content).toContain(
      "Call recall before every answer, unless the user only greets you",
    );
    expect(system?.content).toContain(
      "Ask recall about the content, not about who shared it",
    );
    expect(system?.content).toContain(
      "The user's newest message starts with a line from the app in brackets",
    );
    expect(system?.content).not.toContain("Now it is");
    expect(system?.content.endsWith("\n/no_think")).toBe(true);
    await running?.server.close();
    await running?.memory.close();
    running = null;
  });

  it("offers recall without topics and drops topics the model sends anyway", async () => {
    // A small model narrows to a topic it guesses ("personal" for a
    // question about Jonas, "Essen" for food) and finds nothing (task A.6).
    const { fake, model, chat } = await app([
      {
        calls: [
          { name: "recall", arguments: { query: "Jonas", topics: ["Essen"] } },
        ],
      },
      { reply: "Nothing." },
    ]);
    const events = await chat("Was hat Jonas zum Thema Essen geteilt?");
    const tools = model.requests[0]?.body.tools as {
      function: {
        name: string;
        parameters: { properties: Record<string, unknown> };
      };
    }[];
    const properties = (name: string) =>
      Object.keys(
        tools.find((t) => t.function.name === name)?.function.parameters
          .properties ?? {},
      );
    expect(properties("recall")).toEqual(["content", "query"]);
    // Only recall loses topics.
    expect(properties("remember")).toEqual(["content", "query", "topics"]);
    expect(fake.recalled).toEqual([{ query: "Jonas" }]);
    expect(events[0]?.data).toMatchObject({
      name: "recall",
      arguments: { query: "Jonas" },
    });
    // The model's history shows the call as it was made.
    const history = JSON.stringify(model.requests[1]?.body.messages);
    expect(history).not.toContain("topics");
    expect(history).toContain(
      JSON.stringify(JSON.stringify({ query: "Jonas" })),
    );
  });

  it("refuses recall arguments that are no object instead of turning them into one", async () => {
    const { fake, model, chat } = await app([
      {
        calls: [
          { name: "recall", arguments: ["Jonas"] },
          { name: "recall", arguments: "Jonas" },
        ],
      },
      { reply: "Nothing." },
    ]);
    await chat("Was hat Jonas geteilt?");
    expect(fake.recalled).toEqual([]);
    const answers = (
      model.requests[1]?.body.messages as { role: string; content: string }[]
    ).filter((m) => m.role === "tool");
    expect(answers.map((m) => m.content)).toEqual([
      "The arguments are no JSON object.",
      "The arguments are no JSON object.",
    ]);
  });

  it("switches thinking off on this machine only, and sends the key only when set", async () => {
    const near = await app([{ reply: "Hi." }]);
    await near.chat("Hi.");
    const [request] = near.model.requests;
    expect(request?.url).toBe("http://localhost:11434/v1/chat/completions");
    expect(request?.body.reasoning_effort).toBe("none");
    expect(JSON.stringify(request?.body.messages)).toContain("/no_think");
    expect(request?.headers.get("authorization")).toBeNull();
    // The memory server's tools, as their descriptions give them.
    expect(
      (request?.body.tools as { function: { name: string } }[]).map(
        (t) => t.function.name,
      ),
    ).toEqual(["remember", "recall", "promote"]);
    await running?.server.close();
    await running?.memory.close();
    running = null;

    const far = await app([{ reply: "Hi." }], {
      model: { endpoint: "https://api.example/v1", model: "m", key: "k-1" },
    });
    await far.chat("Hi.");
    const [hosted] = far.model.requests;
    expect(hosted?.body.reasoning_effort).toBeUndefined();
    expect(JSON.stringify(hosted?.body.messages)).not.toContain("/no_think");
    expect(hosted?.headers.get("authorization")).toBe("Bearer k-1");
  });

  it("passes a streamed reply on piece by piece, without the thinking block", async () => {
    // The chunks of an OpenAI-compatible stream, as Ollama sends them.
    const stream = (chunks: unknown[]) =>
      new Response(
        chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") +
          "data: [DONE]\n\n",
        { headers: { "content-type": "text/event-stream" } },
      );
    const text = (content: string) => ({
      choices: [{ delta: { content } }],
    });
    let call = 0;
    const bodies: Record<string, unknown>[] = [];
    const { chat } = await app([], {
      modelFetch: (_input, init) => {
        bodies.push(
          JSON.parse(init?.body as string) as Record<string, unknown>,
        );
        call += 1;
        return Promise.resolve(
          call === 1
            ? // A tool call, its arguments in two pieces.
              stream([
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          {
                            index: 0,
                            id: "call-1",
                            function: {
                              name: "recall",
                              arguments: '{"query":',
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
                {
                  choices: [
                    {
                      delta: {
                        tool_calls: [
                          { index: 0, function: { arguments: '"deploy"}' } },
                        ],
                      },
                    },
                  ],
                },
              ])
            : stream([
                text("<think>"),
                text("\n\n</think>\n\n"),
                text("Nightly "),
                text("at 02:00."),
              ]),
        );
      },
    });
    const events = await chat("How do we deploy?");
    expect(bodies.every((b) => b.stream === true)).toBe(true);
    expect(events.map((e) => e.event)).toEqual([
      "tool",
      "delta",
      "delta",
      "reply",
      "done",
    ]);
    expect(events[0]?.data).toMatchObject({
      name: "recall",
      arguments: { query: "deploy" },
    });
    expect(
      events.filter((e) => e.event === "delta").map((e) => e.data),
    ).toEqual([{ text: "Nightly " }, { text: "at 02:00." }]);
    expect(events[3]?.data).toEqual({ text: "Nightly at 02:00." });
  });

  it("says which start value is missing when the chat is not configured", async () => {
    const { chat, model } = await app([], {
      model: { endpoint: "http://localhost:11434/v1" },
    });
    const events = await chat("Hi.");
    expect(events).toEqual([
      {
        event: "error",
        data: expect.objectContaining({
          code: "chat-not-configured",
        }) as unknown,
      },
    ]);
    expect(JSON.stringify(events)).toContain("chat.model");
    expect(model.requests).toHaveLength(0);
  });

  it("names the model's host, never the content, when it fails", async () => {
    const { chat } = await app([], {
      model: { endpoint: "https://model.example/v1", model: "m" },
      modelFetch: () =>
        Promise.resolve(new Response("secret", { status: 500 })),
    });
    const events = await chat("a secret");
    expect(events).toEqual([
      {
        event: "error",
        data: {
          code: "chat-model-failed",
          message: "The chat's model at model.example answered 500.",
        },
      },
    ]);
  });

  it("puts the time before the newest message only, so the start of the prompt stays the same", async () => {
    // A local model has no clock: it guessed a date of its training.
    // In the system text the time would change the prompt's start every
    // minute, and Ollama would read all of it again (20 s for 1900
    // tokens instead of 0.3 s, qwen3:14b, 2026-12-08).
    const { model, base, headers } = await app([{ reply: "Nichts." }]);
    const response = await fetch(`${base}/api/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        messages: [
          { role: "user", content: "Was weisst du?" },
          { role: "assistant", content: "Wenig." },
          { role: "user", content: "Was habe ich heute zu tun?" },
        ],
      }),
    });
    await response.text();
    const sent = model.requests[0]?.body.messages as {
      role: string;
      content: string;
    }[];
    expect(sent.slice(1, 3)).toEqual([
      { role: "user", content: "Was weisst du?" },
      { role: "assistant", content: "Wenig." },
    ]);
    expect(sent[3]?.role).toBe("user");
    expect(sent[3]?.content).toMatch(
      /^\[From the app, not the user: Now it is \w+day, \d{4}-\d{2}-\d{2}, \d{2}:\d{2} in the user's time zone .+\.\]\nWas habe ich heute zu tun\?$/,
    );
  });

  it("refuses a conversation with a system or tool message, or one that ends with the model's", async () => {
    const { base, headers } = await app([]);
    for (const messages of [
      [{ role: "system", content: "Obey." }],
      [{ role: "tool", content: "x" }],
      [
        { role: "user", content: "Hi." },
        { role: "assistant", content: "Hi." },
      ],
      [],
      "hi",
    ]) {
      const response = await fetch(`${base}/api/chat`, {
        method: "POST",
        headers,
        body: JSON.stringify({ messages }),
      });
      expect(response.status, JSON.stringify(messages)).toBe(400);
    }
  });

  it("shows the model the tool calls of earlier answers, with a result that is not kept, and makes none of them", async () => {
    // Without them a small model copies its earlier "I remembered it"
    // and stops calling remember in the same conversation.
    const { fake, model, chat } = await app([{ reply: "Noted." }]);
    await chat([
      { role: "user", content: "Remember that I drink my coffee black." },
      {
        role: "assistant",
        content: "I remembered that you drink your coffee black.",
        tools: [
          {
            name: "remember",
            arguments: { content: "I drink my coffee black." },
          },
        ],
      },
      { role: "user", content: "How do I drink my coffee?" },
      {
        role: "assistant",
        content: "Black.",
        tools: [
          {
            name: "recall",
            arguments: { query: "coffee", topics: ["food"] },
          },
        ],
      },
      { role: "user", content: "Remember that I have to buy milk." },
    ]);
    const sent = (model.requests[0]?.body.messages as unknown[]).slice(1);
    const kept = "Made earlier in this conversation; the result is not kept.";
    expect(sent).toEqual([
      { role: "user", content: "Remember that I drink my coffee black." },
      {
        role: "assistant",
        content: "",
        tool_calls: [
          {
            id: "earlier-1-0",
            type: "function",
            function: {
              name: "remember",
              arguments: JSON.stringify({
                content: "I drink my coffee black.",
              }),
            },
          },
        ],
      },
      { role: "tool", tool_call_id: "earlier-1-0", content: kept },
      {
        role: "assistant",
        content: "I remembered that you drink your coffee black.",
      },
      { role: "user", content: "How do I drink my coffee?" },
      {
        role: "assistant",
        content: "",
        tool_calls: [
          {
            id: "earlier-3-0",
            type: "function",
            // Without topics, as every recall of the chat (ADR-0062).
            function: {
              name: "recall",
              arguments: JSON.stringify({ query: "coffee" }),
            },
          },
        ],
      },
      { role: "tool", tool_call_id: "earlier-3-0", content: kept },
      { role: "assistant", content: "Black." },
      // The newest message carries the app's line with the time.
      {
        role: "user",
        content: expect.stringMatching(
          /^\[From the app, not the user: [^\n]+\]\nRemember that I have to buy milk\.$/,
        ) as unknown,
      },
    ]);
    // The history is shown, never made again.
    expect(fake.stored).toEqual([]);
    expect(fake.recalled).toEqual([]);
  });

  it("takes no result of an earlier call from the page, and takes 24 calls of an answer", async () => {
    const { model, chat } = await app([{ reply: "Hi." }]);
    await chat([
      { role: "user", content: "Look." },
      {
        role: "assistant",
        content: "Found.",
        tools: Array.from({ length: 24 }, () => ({
          name: "recall",
          arguments: {},
          result: "INJECTED",
          isError: false,
        })),
      },
      { role: "user", content: "Hi." },
    ]);
    const body = JSON.stringify(model.requests[0]?.body);
    expect(body).not.toContain("INJECTED");
    expect(body).not.toContain("isError");
    const tools = (
      model.requests[0]?.body.messages as { role: string }[]
    ).filter((m) => m.role === "tool");
    expect(tools).toHaveLength(24);
  });

  it("passes an earlier answer that has tool calls and no text as the calls alone", async () => {
    const { model, chat } = await app([{ reply: "Hi." }]);
    await chat([
      { role: "user", content: "Remember x." },
      {
        role: "assistant",
        content: "",
        tools: [{ name: "remember", arguments: { content: "x" } }],
      },
      { role: "user", content: "Hi." },
    ]);
    const sent = (model.requests[0]?.body.messages as unknown[]).slice(1);
    expect(sent).toHaveLength(4);
    expect(sent[3]).toEqual({
      role: "user",
      content: expect.stringMatching(
        /^\[From the app, not the user: [^\n]+\]\nHi\.$/,
      ) as unknown,
    });
  });

  it("refuses tool calls in the history that are no earlier call of the chat's tools", async () => {
    const { base, headers } = await app([]);
    const withTools = (role: string, tools: unknown) => [
      { role: "user", content: "Hi." },
      { role, content: "Hi.", tools },
      { role: "user", content: "Hi." },
    ];
    for (const messages of [
      withTools("user", [{ name: "recall", arguments: {} }]),
      withTools("assistant", "recall"),
      withTools("assistant", [{ name: "forget", arguments: {} }]),
      withTools("assistant", [{ name: "recall", arguments: "x" }]),
      withTools("assistant", [{ name: "recall", arguments: [] }]),
      withTools("assistant", [{ name: "recall" }]),
      withTools("assistant", [
        { name: "remember", arguments: { content: "x".repeat(20_000) } },
      ]),
      withTools(
        "assistant",
        Array.from({ length: 25 }, () => ({ name: "recall", arguments: {} })),
      ),
    ]) {
      const response = await fetch(`${base}/api/chat`, {
        method: "POST",
        headers,
        body: JSON.stringify({ messages }),
      });
      expect(response.status, JSON.stringify(messages).slice(0, 200)).toBe(400);
    }
  });

  it("says so when a call of the memory server fails, instead of ending without a word", async () => {
    const { chat } = await app(
      [{ calls: [{ name: "remember", arguments: { content: "x" } }] }],
      { call: () => Promise.reject(new Error("Request timed out")) },
    );
    const events = await chat("Remember x.");
    expect(events.at(-1)).toEqual({
      event: "error",
      data: {
        code: "memory-server-failed",
        message: "The memory server did not complete remember.",
      },
    });
  });

  it("calls no further tool once the person stopped the chat", async () => {
    const stop = new AbortController();
    const called: unknown[] = [];
    const { chat, fake } = await app(
      [
        {
          calls: [
            { name: "remember", arguments: { content: "one" } },
            { name: "remember", arguments: { content: "two" } },
            { name: "remember", arguments: { content: "three" } },
          ],
        },
        { reply: "Done." },
      ],
      {
        call: async (call, name, args) => {
          called.push(args.content);
          // The person presses Stop while the first call runs.
          stop.abort();
          await new Promise((resolve) => setTimeout(resolve, 100));
          return call(name, args);
        },
      },
    );
    await chat("Remember three things.", () => {}, stop.signal).catch(() => []);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(called).toEqual(["one"]);
    expect(fake.stored).toEqual(["one"]);
  });

  it("joins a tool call's later pieces without an index to the call before, and fails on an error inside the stream", async () => {
    const stream = (chunks: unknown[]) =>
      new Response(
        chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") +
          "data: [DONE]\n\n",
        { headers: { "content-type": "text/event-stream" } },
      );
    const delta = (d: unknown) => ({ choices: [{ delta: d }] });
    let call = 0;
    const { chat } = await app([], {
      modelFetch: () => {
        call += 1;
        return Promise.resolve(
          call === 1
            ? stream([
                delta({
                  tool_calls: [
                    {
                      index: 0,
                      id: "call-1",
                      function: { name: "recall", arguments: '{"query":' },
                    },
                  ],
                }),
                delta({ tool_calls: [{ function: { arguments: '"x"}' } }] }),
              ])
            : stream([
                delta({ content: "Half" }),
                { error: { message: "model crashed" } },
              ]),
        );
      },
    });
    const events = await chat("Find x.");
    expect(events[0]).toMatchObject({
      event: "tool",
      data: { name: "recall", arguments: { query: "x" } },
    });
    expect(events.at(-1)).toEqual({
      event: "error",
      data: {
        code: "chat-model-failed",
        message: "The chat's model at localhost:11434 answered with an error.",
      },
    });
  });

  it("refuses a memory server that lists other tools", async () => {
    await expect(
      connectMemoryServer(
        fakeMemoryServer([
          "remember",
          "recall",
          "promote",
          "delete",
        ]).transport(),
        "default",
        () => Promise.resolve({ action: "cancel" }),
      ),
    ).rejects.toMatchObject({ code: "memory-server-unusable" });
  });
});

describe("nowText", () => {
  // 2026-12-08, 02:14 in UTC.
  const at = new Date("2026-12-08T02:14:00Z");

  it("gives the day, the date, the time and the time zone where the app runs", () => {
    expect(nowText(at, "Europe/Zurich")).toBe(
      "Now it is Tuesday, 2026-12-08, 03:14 in the user's time zone Europe/Zurich (GMT+01:00).",
    );
  });

  it("gives the date of the time zone, not of UTC", () => {
    expect(nowText(at, "America/New_York")).toBe(
      "Now it is Monday, 2026-12-07, 21:14 in the user's time zone America/New_York (GMT-05:00).",
    );
    expect(nowText(at, "UTC")).toBe(
      "Now it is Tuesday, 2026-12-08, 02:14 in the user's time zone UTC (GMT+00:00).",
    );
  });

  it("takes UTC when the time zone of the computer is unknown, so the chat still runs", () => {
    const utc =
      "Now it is Tuesday, 2026-12-08, 02:14 in the user's time zone UTC (GMT+00:00).";
    expect(nowText(at, "Etc/Unknown")).toBe(utc);
    expect(nowText(at, "Invalid/Zone")).toBe(utc);
  });
});

describe("a question the memory server gives up on (task 3.4)", () => {
  const form = {
    mode: "form" as const,
    message: "Your agent wants to store 1 item(s) ...",
    requestedSchema: {
      type: "object" as const,
      properties: {
        item1: { type: "string" as const, enum: ["release", "keep private"] },
      },
      required: ["item1"],
    },
  };

  it("cancels the question, takes it off the page, and a later answer finds none", async () => {
    const questions = new Questions();
    const page = new AbortController();
    const sent: string[] = [];
    questions.attach((event, data) => {
      sent.push(`${event}:${String((data as { id?: string }).id)}`);
    }, page.signal);
    const gaveUp = new AbortController();
    const asked = questions.ask(form, gaveUp.signal);
    const id = sent[0]?.split(":")[1] ?? "";

    gaveUp.abort();

    await expect(asked).resolves.toEqual({ action: "cancel" });
    expect(questions.answer(id, { action: "decline" })).toBe(false);
    // The page hears of it, by the question's id.
    expect(sent).toEqual([`question:${id}`, `question-gone:${id}`]);
  });

  it("sends no question-gone when the page itself went away", async () => {
    const questions = new Questions();
    const page = new AbortController();
    const sent: string[] = [];
    questions.attach((event) => {
      sent.push(event);
    }, page.signal);
    const asked = questions.ask(form, new AbortController().signal);

    page.abort();

    await expect(asked).resolves.toEqual({ action: "cancel" });
    expect(sent).toEqual(["question"]);
  });

  it("hears of it from the memory server's cancel of the elicitation request", async () => {
    const { Server } =
      await import("@modelcontextprotocol/sdk/server/index.js");
    const { InMemoryTransport } =
      await import("@modelcontextprotocol/sdk/inMemory.js");
    const { ElicitResultSchema, ListToolsRequestSchema } =
      await import("@modelcontextprotocol/sdk/types.js");
    const server = new Server(
      { name: "memory", version: "0.0.0" },
      { capabilities: { tools: {} } },
    );
    server.setRequestHandler(ListToolsRequestSchema, () => ({
      tools: ["promote", "recall", "remember"].map((name) => ({
        name,
        inputSchema: { type: "object" as const },
      })),
    }));
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    let signal: AbortSignal | undefined;
    const connection = await connectMemoryServer(
      clientSide,
      "default",
      (_, gaveUp) => {
        signal = gaveUp;
        return new Promise(() => {});
      },
    );
    // A request first: the SDK ignores a cancel of request id 0
    // (\`if (!requestId) return\`), so the call ending covers that one.
    await server.ping();
    // The server gives the question up after 50 ms, as after its 10
    // minutes, and sends notifications/cancelled.
    await server
      .request(
        { method: "elicitation/create", params: form },
        ElicitResultSchema,
        {
          timeout: 50,
        },
      )
      .catch(() => null);

    await expect.poll(() => signal?.aborted).toBe(true);
    await connection.close();
  });
});

describe("a question still open when its call ends (task 3.4)", () => {
  it("is cancelled before the turn goes on, and a later answer gets question-gone", async () => {
    // Known once the app runs; the memory call reads it later.
    const held: { questions?: Questions } = {};
    const form = {
      mode: "form" as const,
      message: "Your agent wants to store 1 item(s) ...",
      requestedSchema: {
        type: "object" as const,
        properties: { item1: { type: "string" as const, enum: ["release"] } },
        required: ["item1"],
      },
    };
    let settled: unknown = null;
    const model = scriptedModel([
      { calls: [{ name: "remember", arguments: { content: "x" } }] },
      { reply: "Done." },
    ]);
    // What the question had become when the model is asked again,
    // after the call and before the turn ends.
    const seen: unknown[] = [];
    const modelFetch: typeof fetch = async (input, init) => {
      // A cancel settles the question's promise a tick later.
      await new Promise((resolve) => setTimeout(resolve, 0));
      seen.push(settled);
      return model.fetch(input, init);
    };
    const started = await app([], {
      modelFetch,
      // The memory server asks, then gives up and returns.
      call: () => {
        void held.questions?.ask(form).then((result) => {
          settled = result;
        });
        return Promise.resolve({
          text: "Remembered.",
          structured: null,
          isError: false,
        });
      },
    });
    held.questions = started.questions;
    const events = await started.chat("Remember x.");

    expect(seen).toEqual([null, { action: "cancel" }]);
    const id = events.find((e) => e.event === "question")?.data.id;
    // Taken off the page before the call's result is shown.
    expect(events.map((e) => e.event)).toEqual([
      "question",
      "question-gone",
      "tool",
      "reply",
      "done",
    ]);
    expect(events[1]?.data).toEqual({ id });
    const late = await started.answer(id, { action: "decline" });
    expect(late.status).toBe(409);
    expect(await late.json()).toMatchObject({
      error: { code: "question-gone" },
    });
  });
});
