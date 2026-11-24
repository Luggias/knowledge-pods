// Keeps a connection signed in. CSS issues client-credentials tokens
// for 600 seconds and sends no refresh token, so Inrupt's fetch cannot
// renew: after the expiry it emits sessionExpired and sends requests
// without any token, which a private resource answers with 401
// (measured on CSS 7.3.0, review of PR #131, point 1). A 401 on
// a signed-in connection usually means the token is no longer accepted:
// an agent without access gets 403. So on a 401 the connection signs in
// once more and repeats the request.
//
// A 401 can also have other causes that a new token does not cure (an
// agent document without solid:oidcIssuer, a server that does not
// accept our issuer, credentials deleted). So no sign-in is tried
// within `minimumAge` of the last attempt, successful or not: an
// expired token is always older, and a lasting 401 costs at most one
// sign-in per `minimumAge`.

/** A signed-in fetch and the way to end it. */
export interface Connection {
  fetch: typeof fetch;
  close(): Promise<void>;
}

/** A connection that signs in again, with the reason it last could not. */
export interface RenewingConnection extends Connection {
  /** The error of the last failed renewal; cleared by a successful one. */
  readonly renewalError: unknown;
}

export interface RenewingOptions {
  /** The clock, in milliseconds; the test sets its own. */
  now?: () => number;
  /** A connection younger than this is not renewed (milliseconds). */
  minimumAge?: number;
}

/**
 * Wraps a connection so that a 401 signs in again once, shared by all
 * requests waiting at that moment, and repeats the request. Requests
 * are repeated as given, so a body must be a string, not a stream.
 * If signing in again fails, or the last attempt was less than
 * `minimumAge` ago, the caller gets the 401. After `close`, nothing
 * signs in again.
 */
export function renewing(
  first: Connection,
  signInAgain: () => Promise<Connection>,
  options: RenewingOptions = {},
): RenewingConnection {
  const now = options.now ?? Date.now;
  const minimumAge = options.minimumAge ?? 60_000;
  let current = first;
  let lastAttempt = now();
  let renewal: Promise<Connection> | undefined;
  let renewalError: unknown;
  let closed = false;

  async function renew(used: Connection): Promise<boolean> {
    if (current !== used) return true;
    if (renewal === undefined) {
      if (now() - lastAttempt < minimumAge) return false;
      lastAttempt = now();
      renewal = signInAgain().finally(() => {
        renewal = undefined;
      });
    }
    let next: Connection;
    try {
      next = await renewal;
    } catch (error) {
      renewalError = error;
      return false;
    }
    renewalError = undefined;
    if (current === used) {
      current = next;
      // The old session only needs its timer cleared; if that fails,
      // the new one is still good.
      await used.close().catch(() => {});
    }
    if (closed) await next.close().catch(() => {});
    return !closed;
  }

  const renewingFetch: typeof fetch = async (input, init) => {
    const used = current;
    const response = await used.fetch(input, init);
    if (response.status !== 401 || closed) return response;
    if (!(await renew(used))) return response;
    await response.body?.cancel();
    return current.fetch(input, init);
  };

  return {
    fetch: renewingFetch,
    async close() {
      closed = true;
      await current.close();
    },
    get renewalError() {
      return renewalError;
    },
  };
}
