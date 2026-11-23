// Keeps a connection signed in. CSS issues client-credentials tokens
// for 600 seconds and sends no refresh token, so Inrupt's fetch would
// send the expired token forever (review of PR #131, point 1). A 401 on
// a signed-in connection means the token is no longer accepted: an
// agent without access gets 403. So on a 401 the connection signs in
// once more and repeats the request.

/** A signed-in fetch and the way to end it. */
export interface Connection {
  fetch: typeof fetch;
  close(): Promise<void>;
}

/**
 * Wraps a connection so that a 401 signs in again once, shared by all
 * requests waiting at that moment, and repeats the request. Requests
 * are repeated as given, so a body must be a string, not a stream.
 * If signing in again fails, the caller gets the 401. After `close`,
 * nothing signs in again.
 */
export function renewing(
  first: Connection,
  signInAgain: () => Promise<Connection>,
): Connection {
  let current = first;
  let renewal: Promise<Connection> | undefined;
  let closed = false;

  async function renew(used: Connection): Promise<boolean> {
    if (current !== used) return true;
    renewal ??= signInAgain().finally(() => {
      renewal = undefined;
    });
    try {
      const next = await renewal;
      if (current === used) {
        current = next;
        await used.close();
      }
      if (closed) await next.close();
      return !closed;
    } catch {
      return false;
    }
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
  };
}
