// The measurement points of plan task 5.4b (ADR-0043): per call of
// `remember` and `recall` its time, its requests and the tokens of its
// result, one JSON line each. They sit around the memory server, in the
// sign-in and the model's fetch it is started with and in the client
// that calls it, so the product itself records nothing (ADR-0017).
import { appendFileSync } from "node:fs";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { SignedIn } from "@knowledge-pods/signin";

// The codes of the tools' errors (specification 1.4, "Errors").
const errorCodes = [
  "invalid-input",
  "own-pod-unreachable",
  "secret-found",
  "write-incomplete",
] as const;

// The warnings of a result (specification 1.4, "Common rules" and
// `recall`).
const warningCodes = [
  "check-skipped",
  "classifier-mismatch",
  "invalid-items",
  "privacy-unusable",
  "result-cut",
  "settings-defaults",
  "sources-unusable",
  "topic-folder-missing",
  "topic-list-unreadable",
] as const;

/**
 * One call. Numbers and fixed words only: no content, query, topic or
 * address (ADR-0017).
 */
export interface CallRecord {
  tool: "remember" | "recall";
  /**
   * The code of the tool's error, `other-error` for one not known here,
   * or `failed` for a call that ended without a result.
   */
  outcome: "ok" | (typeof errorCodes)[number] | "other-error" | "failed";
  /**
   * The warnings of the result, `other-warning` for one not known here.
   * With `modelFailures`, `factsWithoutTopic` and `unreachablePods` they
   * tell a call that did its work from one that is fast because a part
   * of it was missing.
   */
  warnings: ((typeof warningCodes)[number] | "other-warning")[];
  /**
   * From the client's request to its result, the model included, and a
   * new sign-in when the token ran out.
   */
  durationMs: number;
  /**
   * Requests to Solid servers, as the memory library sends them: a
   * request the sign-in repeats after a 401, and the requests of the
   * sign-in itself, are not counted.
   */
  podRequests: number;
  modelRequests: number;
  /**
   * Those of them with no answer or a status other than 200; an answer
   * the server cannot use is not counted here.
   */
  modelFailures: number;
  /** The time of the model's requests to the end of their answers, added up. */
  modelMs: number;
  /**
   * The facts in the result of `remember`, and those of them without a
   * topic: no topic fits, or the model's answer could not be used.
   * Either way nothing is compared with the memory, so the call is
   * shorter.
   */
  facts: number;
  factsWithoutTopic: number;
  /** The Pods of others that `recall` names as not read. */
  unreachablePods: number;
  /**
   * Tokens of the result's text, and of its structured form as JSON;
   * null when they could not be counted or the call has no result.
   */
  textTokens: number | null;
  structuredTokens: number | null;
}

export interface MeasuringOptions {
  signIn: (credentials: string) => Promise<SignedIn>;
  modelFetch: typeof fetch;
  /**
   * How long a call may take: by default 15 minutes, as in the app. The
   * MCP client's own 60 seconds end a `remember` whose model is slow
   * while the server goes on with it.
   */
  timeoutMs?: number;
}

/** A client, and `idle` of the memory server it is connected to. */
export interface Target {
  client: Client;
  idle: () => Promise<void>;
}

const milliseconds = (value: number) => Math.round(value * 10) / 10;

/** The outcome of a tool error, `<code>: <message>`, without its message. */
const errorOutcome = (text: string): CallRecord["outcome"] =>
  errorCodes.find((code) => text.startsWith(`${code}: `)) ?? "other-error";

// How long no request may run before a call counts as over: a server
// that has read a body starts its next request within it.
const quietMs = 250;

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/**
 * Start the memory server with `signIn` and `modelFetch` of the result,
 * call its tools through `call`, one at a time (the requests of two
 * calls running together could not be told apart), and write the records
 * with `write`. Until then they are only in memory, so call it in a
 * `finally`, and once before the first call: with no records it only
 * checks that the counter works. After every `write` that calls follow,
 * this first one included, make one `remember` that is not evaluated,
 * since counting made the local model load anew.
 */
export function measuring(options: MeasuringOptions) {
  let running: Pick<
    CallRecord,
    "podRequests" | "modelRequests" | "modelFailures" | "modelMs"
  > | null = null;
  const measured: {
    record: Omit<CallRecord, "textTokens" | "structuredTokens">;
    text: string | null;
    structured: string | null;
  }[] = [];

  let writing = false;

  // Requests under way, and a number that changes with each one's start
  // and end.
  let underWay = 0;
  let changes = 0;
  const watched = async <T>(request: () => Promise<T>): Promise<T> => {
    underWay += 1;
    changes += 1;
    try {
      return await request();
    } finally {
      underWay -= 1;
      changes += 1;
    }
  };
  const quiet = async () => {
    let seen: number;
    do {
      seen = changes;
      await new Promise((resolve) => setTimeout(resolve, quietMs));
    } while (underWay > 0 || changes !== seen);
  };

  const signIn = async (credentials: string): Promise<SignedIn> => {
    const session = await options.signIn(credentials);
    // No spread: it would copy `renewalError` once instead of reading it.
    return {
      webId: session.webId,
      fetch: async (input, init) => {
        if (running !== null) running.podRequests += 1;
        const response = await watched(() => session.fetch(input, init));
        if (response.body === null) return response;
        // A request is under way as long as the server waits for a part
        // of its body. The body is passed on part by part and cancelled
        // when the server cancels it, so nothing takes longer or keeps
        // a connection because it is measured.
        const reader = response.body.getReader();
        const body = new ReadableStream<Uint8Array>(
          {
            pull: async (controller) => {
              const { done, value } = await watched(() => reader.read());
              if (done) controller.close();
              else controller.enqueue(value);
            },
            cancel: (reason) => reader.cancel(reason),
          },
          { highWaterMark: 0 },
        );
        return new Response(body, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        });
      },
      active: () => session.active(),
      close: () => session.close(),
      get renewalError() {
        return session.renewalError;
      },
    };
  };

  const modelFetch: typeof fetch = async (input, init) => {
    const call = running;
    const start = performance.now();
    let answered = false;
    try {
      // The body is read here, so that a model that sends its headers
      // first and writes its answer afterwards is timed to the end.
      const { response, body } = await watched(async () => {
        const response = await options.modelFetch(input, init);
        return { response, body: await response.arrayBuffer() };
      });
      answered = response.status === 200;
      return new Response(body.byteLength === 0 ? null : body, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    } finally {
      if (call !== null) {
        call.modelRequests += 1;
        if (!answered) call.modelFailures += 1;
        call.modelMs += performance.now() - start;
      }
    }
  };

  async function call(
    { client, idle }: Target,
    tool: CallRecord["tool"],
    args: Record<string, unknown>,
  ): Promise<CallToolResult> {
    if (running !== null || writing)
      throw new Error("Measurements take one call at a time.");
    const counts = {
      podRequests: 0,
      modelRequests: 0,
      modelFailures: 0,
      modelMs: 0,
    };
    running = counts;
    const start = performance.now();
    let result: CallToolResult | undefined;
    try {
      result = (await client.callTool(
        { name: tool, arguments: args },
        undefined,
        { timeout: options.timeoutMs ?? 15 * 60_000 },
      )) as CallToolResult;
      return result;
    } finally {
      const durationMs = milliseconds(performance.now() - start);
      // The server may still work on a call its client gave up, and a
      // call that has answered may leave requests under way (`recall`
      // when a read of the own Pod fails). What is still sent belongs to
      // this record, not to the next one.
      if (result === undefined) await idle();
      await quiet();
      running = null;
      const text = (result?.content ?? [])
        .map((block) => (block.type === "text" ? block.text : ""))
        .join("\n");
      const structured = result?.structuredContent;
      const facts = list(structured?.facts) as { topic?: unknown }[];
      measured.push({
        record: {
          tool,
          outcome:
            result === undefined
              ? "failed"
              : result.isError === true
                ? errorOutcome(text)
                : "ok",
          warnings: list(structured?.warnings).map(
            (warning) =>
              warningCodes.find((code) => code === warning) ?? "other-warning",
          ),
          durationMs,
          podRequests: counts.podRequests,
          modelRequests: counts.modelRequests,
          modelFailures: counts.modelFailures,
          modelMs: milliseconds(counts.modelMs),
          facts: facts.length,
          factsWithoutTopic: facts.filter(({ topic }) => topic === null).length,
          unreachablePods: list(structured?.unreachable).length,
        },
        text: result === undefined ? null : text,
        structured:
          result === undefined
            ? null
            : structured === undefined
              ? ""
              : JSON.stringify(structured),
      });
    }
  }

  /**
   * Adds one line per call since the last `write` to `file`. Tokens are
   * counted only here: a local model that counts between two calls is
   * loaded anew, which would slow the next call down. A count that
   * fails leaves null, never a missing record. A counter that does not
   * work at all, also not at a second try (Ollama starts a model that
   * crashed again), is an error too, once the records are written
   * without tokens: they may be all that is left of a long run.
   */
  async function write(
    file: string,
    countTokens: (text: string) => Promise<number>,
  ): Promise<void> {
    if (running !== null || writing)
      throw new Error("Write once at a time, and after the calls.");
    writing = true;
    try {
      const check = countTokens("token").catch(() => countTokens("token"));
      const works = await check.then(
        () => true,
        () => false,
      );
      const count = async (text: string | null) => {
        if (text === null || !works) return null;
        return text === "" ? 0 : countTokens(text).catch(() => null);
      };
      for (let next = measured[0]; next !== undefined; next = measured[0]) {
        const complete: CallRecord = {
          ...next.record,
          textTokens: await count(next.text),
          structuredTokens: await count(next.structured),
        };
        appendFileSync(file, `${JSON.stringify(complete)}\n`);
        // Only now, so that a file that cannot be written loses nothing.
        measured.shift();
      }
      await check;
    } finally {
      writing = false;
    }
  }

  return { signIn, modelFetch, call, write };
}

/**
 * Counts tokens as a model of the Ollama on this machine does, so no
 * tokenizer has to be added as a dependency; with a model that runs
 * locally, no result leaves the machine. The text is evaluated as it
 * is, without the model's chat template; one longer than the context is
 * an error, not cut.
 */
export const ollamaTokens =
  (model: string, port = 11434) =>
  async (text: string): Promise<number> => {
    const response = await fetch(`http://localhost:${port}/api/generate`, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(120_000),
      body: JSON.stringify({
        model,
        prompt: text,
        raw: true,
        stream: false,
        truncate: false,
        options: { num_predict: 1, num_ctx: 40960 },
      }),
    });
    if (!response.ok)
      throw new Error(`Ollama answered HTTP ${response.status}.`);
    const { prompt_eval_count: count } = (await response.json()) as {
      prompt_eval_count?: number;
    };
    if (count === undefined) throw new Error("Ollama counted no tokens.");
    return count;
  };
