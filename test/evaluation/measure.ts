// The measurement points of plan task 5.4b (ADR-0043): per call of
// `remember` and `recall` its time, its requests and the tokens of its
// result, one JSON line each. They sit around the memory server, in the
// sign-in and the model's fetch it is started with and in the client
// that calls it, so the product itself records nothing (ADR-0017).
import { appendFileSync } from "node:fs";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { SignedIn } from "@knowledge-pods/signin";

/**
 * One call. Numbers and fixed words only: no content, query, topic or
 * address (ADR-0017).
 */
export interface CallRecord {
  tool: "remember" | "recall";
  /** `ok`, the code of the tool's error, or `failed` without a result. */
  outcome: string;
  /** From the client's request to its result, the model included. */
  durationMs: number;
  /**
   * Requests to Solid servers, as the memory library sends them: a
   * request the sign-in repeats after a 401, and the requests of the
   * sign-in itself, are not counted.
   */
  podRequests: number;
  modelRequests: number;
  /** The time of the model's requests, added up. */
  modelMs: number;
  /** Tokens of the result's text, and of its structured form as JSON. */
  textTokens: number;
  structuredTokens: number;
}

export interface MeasuringOptions {
  /** The results file; a line is added to it per call. */
  file: string;
  signIn: (credentials: string) => Promise<SignedIn>;
  modelFetch: typeof fetch;
  /** Runs after the call has ended, so its time is not in the record. */
  countTokens: (text: string) => Promise<number>;
}

const milliseconds = (value: number) => Math.round(value * 10) / 10;

/** The code of a tool error, `<code>: <message>`, without its message. */
const errorCode = (text: string) =>
  /^([a-z]+(?:-[a-z]+)*): /.exec(text)?.[1] ?? "failed";

/**
 * Start the memory server with `signIn` and `modelFetch` of the result
 * and call its tools through `call`, one at a time: the requests of two
 * calls running together could not be told apart.
 */
export function measuring(options: MeasuringOptions) {
  let running: Pick<
    CallRecord,
    "podRequests" | "modelRequests" | "modelMs"
  > | null = null;

  const signIn = async (credentials: string): Promise<SignedIn> => {
    const session = await options.signIn(credentials);
    // No spread: it would copy `renewalError` once instead of reading it.
    return {
      webId: session.webId,
      fetch: (input, init) => {
        if (running !== null) running.podRequests += 1;
        return session.fetch(input, init);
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
    try {
      return await options.modelFetch(input, init);
    } finally {
      if (call !== null) {
        call.modelRequests += 1;
        call.modelMs += performance.now() - start;
      }
    }
  };

  async function call(
    client: Client,
    tool: CallRecord["tool"],
    args: Record<string, unknown>,
  ): Promise<CallToolResult> {
    if (running !== null)
      throw new Error("Measurements take one call at a time.");
    const counts = { podRequests: 0, modelRequests: 0, modelMs: 0 };
    running = counts;
    const start = performance.now();
    let result: CallToolResult | undefined;
    try {
      result = (await client.callTool({
        name: tool,
        arguments: args,
      })) as CallToolResult;
      return result;
    } finally {
      const durationMs = milliseconds(performance.now() - start);
      running = null;
      const text = (result?.content ?? [])
        .map((block) => (block.type === "text" ? block.text : ""))
        .join("\n");
      const structured = result?.structuredContent;
      const record: CallRecord = {
        tool,
        outcome:
          result === undefined
            ? "failed"
            : result.isError === true
              ? errorCode(text)
              : "ok",
        durationMs,
        podRequests: counts.podRequests,
        modelRequests: counts.modelRequests,
        modelMs: milliseconds(counts.modelMs),
        textTokens: text === "" ? 0 : await options.countTokens(text),
        structuredTokens:
          structured === undefined
            ? 0
            : await options.countTokens(JSON.stringify(structured)),
      };
      appendFileSync(options.file, `${JSON.stringify(record)}\n`);
    }
  }

  return { signIn, modelFetch, call };
}

/**
 * Counts tokens as a model of a local Ollama does, so no tokenizer has
 * to be added as a dependency: the text is evaluated as it is, without
 * the model's chat template.
 */
export const ollamaTokens =
  (model: string, address = "http://localhost:11434") =>
  async (text: string): Promise<number> => {
    const response = await fetch(`${address}/api/generate`, {
      method: "POST",
      redirect: "manual",
      body: JSON.stringify({
        model,
        prompt: text,
        raw: true,
        stream: false,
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
