import { describe, expect, it } from "vitest";
import {
  fitConversation,
  maxBodyBytes,
  maxCalls,
  maxChars,
  maxMessages,
  type ChatMessage,
} from "./conversation.js";

const turn = (n: number, text = "x"): ChatMessage[] => [
  { role: "user", content: `${text} ${n.toString()}` },
  { role: "assistant", content: `${text} reply ${n.toString()}` },
];

describe("fitConversation", () => {
  it("keeps a short conversation as it is", () => {
    const list = [...turn(1), { role: "user" as const, content: "hi" }];
    expect(fitConversation(list)).toEqual(list);
  });

  it("leaves out the oldest messages beyond the limit, starting with the person", () => {
    const list = [
      ...Array.from({ length: 60 }, (_, i) => turn(i)).flat(),
      { role: "user" as const, content: "last" },
    ];
    const fitted = fitConversation(list);
    expect(fitted.length).toBeLessThanOrEqual(maxMessages);
    expect(fitted[0]?.role).toBe("user");
    expect(fitted.at(-1)).toEqual({ role: "user", content: "last" });
  });

  it("cuts a message longer than the limit", () => {
    const list: ChatMessage[] = [
      { role: "user", content: "a" },
      { role: "assistant", content: "b".repeat(maxChars * 3) },
      { role: "user", content: "c" },
    ];
    const fitted = fitConversation(list);
    expect(fitted[1]?.content.length).toBeLessThanOrEqual(maxChars);
    expect(fitted[1]?.content.endsWith("…")).toBe(true);
  });

  it("leaves out the oldest messages until the body fits", () => {
    const long = "ü".repeat(maxChars - 10);
    const list = [
      ...Array.from({ length: 40 }, (_, i) => turn(i, long)).flat(),
      { role: "user" as const, content: "last" },
    ];
    const fitted = fitConversation(list);
    const bytes = new TextEncoder().encode(
      JSON.stringify({ messages: fitted }),
    ).length;
    expect(bytes).toBeLessThanOrEqual(maxBodyBytes);
    expect(fitted.at(-1)?.content).toBe("last");
    expect(fitted[0]?.role).toBe("user");
  });
});

describe("fitConversation with the tool calls of an answer", () => {
  it("keeps the tool calls of an answer", () => {
    const list: ChatMessage[] = [
      { role: "user", content: "Remember x." },
      {
        role: "assistant",
        content: "Done.",
        tools: [{ name: "remember", arguments: { content: "x" } }],
      },
      { role: "user", content: "Hi." },
    ];
    expect(fitConversation(list)).toEqual(list);
  });

  it("leaves out tool calls longer than the limit of a message, and keeps the text", () => {
    const list: ChatMessage[] = [
      { role: "user", content: "Remember x." },
      {
        role: "assistant",
        content: "Done.",
        tools: [
          { name: "remember", arguments: { content: "x".repeat(maxChars) } },
        ],
      },
      { role: "user", content: "Hi." },
    ];
    expect(fitConversation(list)[1]).toEqual({
      role: "assistant",
      content: "Done.",
    });
  });

  it("leaves out all tool calls of an answer that names more than the limit", () => {
    const list: ChatMessage[] = [
      { role: "user", content: "Look." },
      {
        role: "assistant",
        content: "Found.",
        tools: Array.from({ length: maxCalls + 1 }, () => ({
          name: "recall",
          arguments: {},
        })),
      },
      { role: "user", content: "Hi." },
    ];
    expect(fitConversation(list)[1]).toEqual({
      role: "assistant",
      content: "Found.",
    });
  });
});
