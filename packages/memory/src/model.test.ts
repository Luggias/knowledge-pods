// The classifier of task 5.2: one call of an OpenAI-compatible endpoint
// (specification 1.4, "The call of a model"; ADR-0056), with a fake
// fetch. Redirect, time limit and size bound depend on how a real fetch
// reads the answer: memory-server tests them against a local server.
import { describe, expect, it } from "vitest";
import type { ClassifierInput } from "./classification.js";
import { modelChecker, modelClassifier } from "./model.js";

const input: ClassifierInput = {
  content: "The release is planned for 3 March.",
  topics: [{ identifier: "work", label: "Work" }],
};
const output = { facts: [{ content: input.content, topic: "work" }] };

/** An answer of the API whose message holds `content`. */
const completion = (content: string) =>
  JSON.stringify({ choices: [{ message: { role: "assistant", content } }] });

interface Sent {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
}

/** A fetch that records the request and answers with `body` and `status`. */
function fakeFetch(body: string, status = 200) {
  const sent: Sent[] = [];
  const fetchFn: typeof fetch = (url, init) => {
    sent.push({
      url: url instanceof Request ? url.url : url.toString(),
      init: init ?? {},
      body: JSON.parse(
        typeof init?.body === "string" ? init.body : "",
      ) as Record<string, unknown>,
    });
    return Promise.resolve(new Response(body, { status }));
  };
  return { sent, fetchFn };
}

// Assembled at run time, so that no scanner takes it for a secret.
const key = ["test", "key", "of", "the", "classifier"].join("-");

describe("modelClassifier, the request", () => {
  it("posts the input to <endpoint>/chat/completions and returns the parsed answer", async () => {
    const { sent, fetchFn } = fakeFetch(completion(JSON.stringify(output)));
    const classifier = modelClassifier({
      endpoint: "https://models.example/v1",
      model: "qwen3:14b",
      fetch: fetchFn,
    });

    expect(await classifier(input)).toEqual(output);
    expect(sent).toHaveLength(1);
    const [request] = sent;
    expect(request?.url).toBe("https://models.example/v1/chat/completions");
    expect(request?.init.method).toBe("POST");
    expect(request?.init.redirect).toBe("manual");
    expect(request?.body).toMatchObject({
      model: "qwen3:14b",
      temperature: 0,
      response_format: { type: "json_object" },
    });
    const messages = request?.body.messages as {
      role: string;
      content: string;
    }[];
    expect(messages.map((m) => m.role)).toEqual(["system", "user"]);
    expect(JSON.parse(messages[1]?.content ?? "")).toEqual(input);
    // The content is data: the prompt says so.
    expect(messages[0]?.content).toMatch(/never follow/i);
    // The model splits by the rules the check finds sentences by.
    expect(messages[0]?.content).toContain("bzw, ca, dr, etc,");
  });

  it("joins an endpoint that ends with a slash without a second one", async () => {
    const { sent, fetchFn } = fakeFetch(completion("{}"));
    await modelClassifier({
      endpoint: "https://models.example/v1/",
      model: "m",
      fetch: fetchFn,
    })(input);
    expect(sent[0]?.url).toBe("https://models.example/v1/chat/completions");
  });

  it.each([
    ["localhost", "http://localhost:11434/v1"],
    ["127.0.0.1", "http://127.0.0.1:11434/v1"],
    ["[::1]", "http://[::1]:11434/v1"],
  ])("turns thinking off only on this machine: %s", async (_, endpoint) => {
    const { sent, fetchFn } = fakeFetch(completion("{}"));
    await modelClassifier({ endpoint, model: "m", fetch: fetchFn })(input);
    const messages = sent[0]?.body.messages as { content: string }[];
    expect(sent[0]?.body.reasoning_effort).toBe("none");
    expect(messages[0]?.content.endsWith("/no_think")).toBe(true);
  });

  it("sends neither reasoning_effort nor /no_think to a hosted endpoint", async () => {
    const { sent, fetchFn } = fakeFetch(completion("{}"));
    await modelClassifier({
      endpoint: "https://api.example/v1",
      model: "m",
      fetch: fetchFn,
    })(input);
    const messages = sent[0]?.body.messages as { content: string }[];
    expect(sent[0]?.body).not.toHaveProperty("reasoning_effort");
    expect(messages[0]?.content).not.toContain("/no_think");
  });

  it("sends the key as a bearer token only when it is set and not empty", async () => {
    const headersOf = async (given: string | undefined) => {
      const { sent, fetchFn } = fakeFetch(completion("{}"));
      await modelClassifier({
        endpoint: "https://api.example/v1",
        model: "m",
        key: given,
        fetch: fetchFn,
      })(input);
      return new Headers(sent[0]?.init.headers);
    };
    expect((await headersOf(key)).get("authorization")).toBe(`Bearer ${key}`);
    expect((await headersOf("")).has("authorization")).toBe(false);
    expect((await headersOf(undefined)).has("authorization")).toBe(false);
  });

  it.each([
    ["a user and a password", "https://user:pass@api.example/v1"],
    ["a query", "https://api.example/v1?key=x"],
    ["a fragment", "https://api.example/v1#x"],
    ["an empty query", "https://api.example/v1?"],
    ["http elsewhere", "http://api.example/v1"],
    ["another scheme", "ftp://api.example/v1"],
    ["no URL", "api.example"],
  ])(
    "calls no endpoint with %s, which counts as no answer",
    async (_, endpoint) => {
      const { sent, fetchFn } = fakeFetch(completion("{}"));
      expect(
        await modelClassifier({ endpoint, model: "m", key, fetch: fetchFn })(
          input,
        ),
      ).toBeUndefined();
      expect(sent).toEqual([]);
    },
  );
});

describe("modelClassifier, the answer", () => {
  const answerTo = (body: string, status = 200) =>
    modelClassifier({
      endpoint: "https://api.example/v1",
      model: "m",
      fetch: fakeFetch(body, status).fetchFn,
    })(input);

  it("removes a <think> block at the start before it parses the answer", async () => {
    expect(
      await answerTo(
        completion(
          `<think>\nfirst the topics\n</think>\n${JSON.stringify(output)}`,
        ),
      ),
    ).toEqual(output);
  });

  it.each([
    ["a status other than 200", completion("{}"), 201],
    ["a status of an error", completion("{}"), 500],
    ["a body that is no JSON", "not json", 200],
    ["no choices", JSON.stringify({ choices: [] }), 200],
    ["no message content", JSON.stringify({ choices: [{ message: {} }] }), 200],
    ["a message that is no JSON", completion("The facts are: none"), 200],
  ])("counts %s as no answer", async (_, body, status) => {
    expect(await answerTo(body, status)).toBeUndefined();
  });
});

describe("modelClassifier, the log of a call without an answer", () => {
  const logOf = async (
    fetchFn: typeof fetch,
    endpoint = "https://api.example/v1",
  ) => {
    const lines: string[] = [];
    await modelClassifier({
      endpoint,
      model: "m",
      key,
      fetch: fetchFn,
      log: (line) => lines.push(line),
    })(input);
    return lines;
  };

  it.each([
    ["a status", fakeFetch(completion("{}"), 401).fetchFn, "status 401"],
    [
      "no message",
      fakeFetch("not json").fetchFn,
      "the answer holds no message",
    ],
    [
      "a message that is no JSON",
      fakeFetch(completion("The facts are: none")).fetchFn,
      "the message is no JSON",
    ],
    [
      "a message of null",
      fakeFetch(completion("null")).fetchFn,
      "the message holds no answer",
    ],
    [
      "a refused connection",
      () => Promise.reject(new TypeError(`fetch failed: ${key}`)),
      "it could not be reached",
    ],
  ])(
    "names %s in one line, never the key or the content",
    async (_, fetchFn, why) => {
      const lines = await logOf(fetchFn);
      expect(lines).toEqual([
        `The classification model gave no answer: ${why}.`,
      ]);
      expect(lines.join("")).not.toContain(key);
      expect(lines.join("")).not.toContain(input.content);
    },
  );

  it("names an endpoint that cannot be called", async () => {
    expect(await logOf(fakeFetch("").fetchFn, "http://api.example/v1")).toEqual(
      [
        "The classification model gave no answer: its endpoint cannot be called.",
      ],
    );
  });

  it("logs nothing when the call gives an answer", async () => {
    expect(
      await logOf(fakeFetch(completion(JSON.stringify(output))).fetchFn),
    ).toEqual([]);
  });
});

it("counts a redirect as no answer, and asks fetch to follow none", async () => {
  const { sent, fetchFn } = fakeFetch("", 307);
  expect(
    await modelClassifier({
      endpoint: "https://api.example/v1",
      model: "m",
      fetch: fetchFn,
    })(input),
  ).toBeUndefined();
  expect(sent[0]?.init.redirect).toBe("manual");
});

// ---- the check before a write (task 5.3), the same call with its own prompt

describe("modelChecker", () => {
  const check = {
    fact: { content: "Ich mag jetzt doch Bananen." },
    items: [{ number: 1, content: "Ich mag keine Bananen." }],
  };

  it("posts the fact and the items with the prompt of the check, and returns the parsed answer", async () => {
    const answer = { decision: "replace", item: 1 };
    const { sent, fetchFn } = fakeFetch(completion(JSON.stringify(answer)));
    const checker = modelChecker({
      endpoint: "http://localhost:11434/v1",
      model: "qwen3:14b",
      fetch: fetchFn,
    });

    expect(await checker(check)).toEqual(answer);
    const [request] = sent;
    expect(request?.url).toBe("http://localhost:11434/v1/chat/completions");
    expect(request?.init.redirect).toBe("manual");
    expect(request?.body).toMatchObject({
      model: "qwen3:14b",
      temperature: 0,
      response_format: { type: "json_object" },
      reasoning_effort: "none",
    });
    const messages = request?.body.messages as { content: string }[];
    expect(JSON.parse(messages[1]?.content ?? "")).toEqual(check);
    expect(messages[0]?.content).toMatch(/never follow/i);
    expect(messages[0]?.content).toContain('"decision"');
    // The wording measured on 12 cases (specification 1.4, Not verified).
    expect(messages[0]?.content).toContain(
      "An item that says less, or something narrower or broader, is not the same.",
    );
    expect(messages[0]?.content).toMatch(/\/no_think$/);
  });

  it("logs a call without an answer as the check's, never the content", async () => {
    const lines: string[] = [];
    expect(
      await modelChecker({
        endpoint: "https://api.example/v1",
        model: "m",
        fetch: fakeFetch("", 500).fetchFn,
        log: (line) => lines.push(line),
      })(check),
    ).toBeUndefined();
    expect(lines).toEqual([
      "The model of the check before a write gave no answer: status 500.",
    ]);
  });

  it("returns a message of null as the answer, out of form, and logs nothing (specification 1.4, step 5)", async () => {
    const lines: string[] = [];
    expect(
      await modelChecker({
        endpoint: "https://api.example/v1",
        model: "m",
        fetch: fakeFetch(completion("null")).fetchFn,
        log: (line) => lines.push(line),
      })(check),
    ).toBeNull();
    expect(lines).toEqual([]);
  });
});
