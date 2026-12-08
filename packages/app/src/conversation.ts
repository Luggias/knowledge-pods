// What the chat takes of a conversation (specification of the app, "The
// chat"): the server refuses more, and the page sends no more, so a long
// conversation goes on instead of failing. Imported by the server and by
// the page; nothing here runs only in Node.

/** A tool call made for an earlier answer, as its `tool` event named it. */
export interface EarlierCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  /**
   * The tool calls made for an answer, so that the model sees that it
   * called them; without them a small model copies its earlier "I
   * remembered it" and stops calling `remember`.
   */
  tools?: EarlierCall[];
}

export const maxMessages = 100;
/** The limit of a message's text, and of its tool calls as JSON. */
export const maxChars = 20_000;
/**
 * The tool calls of one answer: the loop makes at most 6 rounds, mostly
 * of one or two calls; each becomes a call and a result for the model.
 */
export const maxCalls = 24;
/** Below the server's 1 MiB for a body, with room for the rest of it. */
export const maxBodyBytes = 1_000_000;

const bytes = (m: ChatMessage) =>
  new TextEncoder().encode(JSON.stringify(m)).length + 1;

/**
 * A message cut to the limits: its text to `maxChars`; all its tool
 * calls left out when there are more than `maxCalls` or their JSON is
 * longer than `maxChars`.
 */
function cut(m: ChatMessage): ChatMessage {
  const short =
    m.content.length > maxChars
      ? { ...m, content: `${m.content.slice(0, maxChars - 1)}…` }
      : m;
  if (
    short.tools === undefined ||
    (short.tools.length <= maxCalls &&
      JSON.stringify(short.tools).length <= maxChars)
  )
    return short;
  return { role: short.role, content: short.content };
}

/**
 * The newest messages that fit: each cut to `maxChars`, at most
 * `maxMessages`, together at most `maxBodyBytes`, starting with one of
 * the person's. The model no longer sees what is left out; the page
 * still shows it.
 */
export function fitConversation(list: readonly ChatMessage[]): ChatMessage[] {
  let kept: ChatMessage[] = list.slice(-maxMessages).map(cut);
  let total = kept.reduce((n, m) => n + bytes(m), 20);
  for (const first of [...kept]) {
    if (kept.length === 1 || total <= maxBodyBytes) break;
    total -= bytes(first);
    kept = kept.slice(1);
  }
  for (const first of [...kept]) {
    if (kept.length === 1 || first.role === "user") break;
    kept = kept.slice(1);
  }
  return kept;
}
