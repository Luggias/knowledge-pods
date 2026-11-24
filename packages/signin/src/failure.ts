// How a failed sign-in ended, read from the error that
// @inrupt/solid-client-authn-node passes on from openid-client 5 and
// Node.
//
// openid-client puts the server's OAuth error code in `error` (RFC 6749,
// section 5.2), but also an unexpected HTTP status ("expected 200 OK,
// got: 404 Not Found"). Only the codes that reject the client mean
// refused credentials; a fault of the server is no refusal. No answer
// shows as a system error code, as openid-client's own timeout, or as
// the TypeError of fetch with its cause.

export type Failure = "refused" | "no-answer" | "other";

// Written as escapes in a string, so that no invisible character
// stands in the source itself.
const unsafe = new RegExp(
  "[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u202a-\\u202e\\u2066-\\u2069\\ufeff]",
  "g",
);

/**
 * Text from a server, made safe to show: line breaks and tabs become
 * spaces; other control characters (terminal escapes among them) and
 * the invisible and direction characters of Unicode, which can make a
 * name read differently from what it is, go.
 */
export function clean(text: string): string {
  return text.replace(/[\t\n\r]/g, " ").replace(unsafe, "");
}

const refusedCodes = new Set([
  "invalid_client",
  "unauthorized_client",
  "invalid_grant",
]);

const serverFaultCodes = new Set(["server_error", "temporarily_unavailable"]);

const networkCodes = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENETUNREACH",
]);

function field(error: unknown, name: string): unknown {
  return typeof error === "object" && error !== null
    ? (error as Record<string, unknown>)[name]
    : undefined;
}

export function failure(error: unknown): Failure {
  const oauth = field(error, "error");
  if (typeof oauth === "string" && refusedCodes.has(oauth)) return "refused";
  if (typeof oauth === "string" && serverFaultCodes.has(oauth))
    return "no-answer";
  const code = field(error, "code");
  if (typeof code === "string" && networkCodes.has(code)) return "no-answer";
  if (
    error instanceof Error &&
    error.message.startsWith("outgoing request timed out")
  )
    return "no-answer";
  if (error instanceof TypeError && error.cause !== undefined)
    return "no-answer";
  return "other";
}
