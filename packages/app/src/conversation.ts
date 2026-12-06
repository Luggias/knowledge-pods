// What the chat takes of a conversation (specification of the app, "The
// chat"): the server refuses more, and the page sends no more, so a long
// conversation goes on instead of failing. Imported by the server and by
// the page; nothing here runs only in Node.

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export const maxMessages = 100;
export const maxChars = 20_000;
/** Below the server's 1 MiB for a body, with room for the rest of it. */
export const maxBodyBytes = 1_000_000;

const bytes = (m: ChatMessage) =>
  new TextEncoder().encode(JSON.stringify(m)).length + 1;

/**
 * The newest messages that fit: each cut to `maxChars`, at most
 * `maxMessages`, together at most `maxBodyBytes`, starting with one of
 * the person's. The model no longer sees what is left out; the page
 * still shows it.
 */
export function fitConversation(list: readonly ChatMessage[]): ChatMessage[] {
  let kept: ChatMessage[] = list
    .slice(-maxMessages)
    .map((m) =>
      m.content.length > maxChars
        ? { ...m, content: `${m.content.slice(0, maxChars - 1)}…` }
        : m,
    );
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
