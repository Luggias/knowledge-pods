// The page's only way out: the interface of the app's server
// (specification of the app, "The interface"). The token comes in the
// address's fragment, which no request carries, and is sent as
// `x-kp-token`; the page holds no Solid token (ADR-0063).

// It is taken out of the address at once, so it stays in no history,
// bookmark or shared link, and kept for this tab only, so a reload
// still works.
function takeToken(): string | null {
  const given = new URLSearchParams(window.location.hash.slice(1)).get("token");
  try {
    if (given !== null) sessionStorage.setItem("kp-token", given);
    else return sessionStorage.getItem("kp-token");
  } catch {
    // Storage refused: the token lasts until the page is left.
  }
  history.replaceState(
    null,
    "",
    window.location.pathname + window.location.search,
  );
  return given;
}

const token = takeToken();

export const hasToken = token !== null && token !== "";

const headers = (): Record<string, string> => ({
  "content-type": "application/json",
  "x-kp-token": token ?? "",
});

/** The error object of specification 1.5, with its further fields. */
export interface ApiError {
  code: string;
  message: string;
  [field: string]: unknown;
}

export type Answer<T> =
  | { ok: true; status: number; body: T }
  | { ok: false; status: number; error: ApiError };

const noAnswer = {
  ok: false as const,
  status: 0,
  error: { code: "failed", message: "The app did not answer." },
};

// The interface's answer; one that never came (the app stopped) is a
// failure like any other, so the page can say so.
async function ask<T>(path: string, init: RequestInit): Promise<Answer<T>> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    return noAnswer;
  }
  return answer<T>(response);
}

async function answer<T>(response: Response): Promise<Answer<T>> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  // Every answer of the interface is an object: without one it broke off.
  if (response.ok && body !== null)
    return { ok: true, status: response.status, body: body as T };
  if (response.ok) return noAnswer;
  const error = (body as { error?: ApiError } | null)?.error;
  return {
    ok: false,
    status: response.status,
    error: error ?? { code: "failed", message: `HTTP ${response.status}` },
  };
}

export async function get<T>(path: string): Promise<Answer<T>> {
  return ask<T>(path, { headers: headers() });
}

/** An owner command, as `POST /api/command` takes it. */
export async function command<T = Record<string, unknown>>(
  words: string,
  args: Record<string, string | boolean | string[]> = {},
): Promise<Answer<T>> {
  return ask<T>("/api/command", {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ command: words.split(" "), args }),
  });
}

export type ChatEvent =
  | {
      event: "tool";
      data: {
        name: string;
        arguments: Record<string, unknown>;
        result: unknown;
        isError: boolean;
      };
    }
  | { event: "delta"; data: { text: string } }
  | {
      event: "question";
      data: { id: string; message: string; schema: QuestionSchema };
    }
  | { event: "question-gone"; data: { id: string } }
  | { event: "reply"; data: { text: string } }
  | { event: "done"; data: Record<string, never> }
  | { event: "error"; data: { code: string; message: string } };

/** The form of an elicitation question (MCP, `requestedSchema`). */
export interface QuestionSchema {
  type: "object";
  properties: Record<
    string,
    {
      type: string;
      title?: string;
      description?: string;
      enum?: string[];
      enumNames?: string[];
      oneOf?: { const: string; title?: string }[];
    }
  >;
  required?: string[];
}

export type { ChatMessage, EarlierCall } from "../../src/conversation.ts";
import type { ChatMessage } from "../../src/conversation.ts";

/**
 * Sends the conversation and hands each event of the answer's stream
 * (server-sent events, read through fetch) to `on`.
 */
export async function chat(
  messages: ChatMessage[],
  on: (event: ChatEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const response = await fetch("/api/chat", {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ messages }),
    signal,
  });
  if (!response.ok || response.body === null) {
    const failed = await answer<never>(response);
    on({
      event: "error",
      data: failed.ok
        ? { code: "failed", message: "The chat did not answer." }
        : { code: failed.error.code, message: failed.error.message },
    });
    return;
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += value;
    let end: number;
    while ((end = buffer.indexOf("\n\n")) !== -1) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      let name = "";
      let data = "";
      for (const line of block.split("\n")) {
        if (line.startsWith("event: ")) name = line.slice(7);
        else if (line.startsWith("data: ")) data += line.slice(6);
      }
      try {
        const parsed: unknown = JSON.parse(data);
        on({ event: name, data: parsed } as ChatEvent);
      } catch {
        // A block that is no event of ours is skipped.
      }
    }
  }
}

export async function answerQuestion(
  id: string,
  answer:
    | { action: "accept"; content: Record<string, string | boolean | string[]> }
    | { action: "decline" | "cancel" },
): Promise<void> {
  await fetch("/api/chat/answer", {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ question: id, answer }),
  });
}

// ----------------------------------------------------------- the reads

export interface Me {
  webId: string;
  name: string | null;
  /** From the profile's `vcard:organization-name`. */
  organization: string | null;
  /** From the profile's `vcard:role`. */
  role: string | null;
  pod: string;
  defaultAgent: string | null;
  /** `host`: where the chat's model runs, for the notice when not here. */
  chat: { configured: boolean; local: boolean; host: string | null };
}

export interface Topic {
  identifier: string;
  label: string;
  renamed: boolean;
  readers: { groups: string[]; people: string[]; individual: number | null };
  items: number;
}

export interface Sharing {
  topic: string;
  groups: string[];
  individual: number | null;
  readers: { handle: string | null; person: string; state: string }[];
  groupReaders: { group: string; state: string }[];
  /** The review before the first reader is not finished. */
  review: boolean;
}

export interface Item {
  identifier: string;
  /** null for an item without a topic (ADR-0045). */
  topic: string | null;
  memoryType: "semantic" | "episodic" | "procedural";
  state: "stored" | "released" | "waiting" | "declined";
  /** In full: `GET /api/pod` does not cut it as the command line does. */
  content: string;
  generatedAtTime: string;
  /** The agent's WebID, or the owner's for a memory written by hand. */
  attributedTo: string;
  sensitivity: "low" | "medium" | "high";
  confidence: number;
  /** The rules of ADR-0014 it meets; empty without a topic. */
  rules: Rule[];
}

export type Rule =
  | "always-ask"
  | "sensitivity"
  | "confidence"
  | "uncertain-classification"
  | "about-other-person";

export interface Pod {
  topics: Topic[];
  sharing: Sharing[];
  items: Item[];
}

export interface SharedItem {
  topic: string;
  item: {
    identifier: string;
    content: string;
    memoryType: string;
    "prov:generatedAtTime": string;
  };
}

export type SharedPod =
  | { owner: string; pod: string; status: "ok"; items: SharedItem[] }
  | { owner: string; pod: string; status: "unreachable"; reason: string };

export interface Contact {
  handle: string;
  name: string | null;
  person: string;
  defaultAgent: string | null;
  pod: string | null;
}

export interface PrivacyFile {
  content: string;
  version: string;
  valid: boolean;
  problem?: { line: number | null; message: string };
}

/** A WAV recording to the local speech recognizer; its text back. */
export async function speech(wav: Blob): Promise<Answer<{ text: string }>> {
  const bytes = new Uint8Array(await wav.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return answer<{ text: string }>(
    await fetch("/api/speech", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ audio: btoa(binary) }),
    }),
  );
}

/** Logs the person out, as `kp owner logout`: the app stops after it. */
export async function logout(): Promise<Answer<{ webId: string }>> {
  return answer<{ webId: string }>(
    await fetch("/api/logout", {
      method: "POST",
      headers: headers(),
      body: "{}",
    }),
  );
}
