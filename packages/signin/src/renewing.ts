// Keeps a connection signed in. CSS issues client-credentials tokens
// for 600 seconds and sends no refresh token, so Inrupt's fetch cannot
// renew: after the expiry it emits sessionExpired and sends requests
// without any token, which a private resource answers with 401
// (measured on CSS 7.3.0, review of PR #131, point 1). A 401 on
// a signed-in connection usually means the token is no longer accepted:
// an agent without access gets 403. So on a 401 the connection signs in
// once more and repeats the request.
//
// That holds for the servers the caller names (`renewsFor`): the
// issuer's and the one the WebID lies on. Any other server, the Pod of
// someone else for example, decides itself what it answers; its 401
// would make the agent sign in at its own issuer whenever that server
// likes and use up the one attempt of that time, so it is returned as
// it is (review of PR #184).
//
// A 401 can also have other causes that a new token does not cure (an
// agent document without solid:oidcIssuer, a server that does not
// accept our issuer, credentials deleted). So no sign-in is tried
// within `minimumAge` of the last attempt, successful or not: an
// expired token is always older, and a lasting 401 costs at most one
// sign-in per `minimumAge`.
//
// Inrupt also knows, about five seconds before the expiry, that its
// session has run out. Then the connection signs in before it sends,
// so that no request leaves without a token: an anonymous request
// would be accepted by anything public, and nothing would notice
// (review of PR #131). If it cannot sign in, the caller gets a 401
// and nothing is sent; after `close`, too.

/** A signed-in fetch, whether it is still signed in, and its end. */
export interface Connection {
  fetch: typeof fetch;
  /** False once the session has expired or ended. */
  active(): boolean;
  close(): Promise<void>;
}

// The answer for a request that is not sent because no token is there.
const notSent = () =>
  new Response(null, { status: 401, statusText: "Unauthorized" });

/**
 * A connection that signs in again, with the reason it last could not.
 * Its `active()` is false only once it is closed: while open, it renews
 * itself.
 */
export interface RenewingConnection extends Connection {
  /** The error of the last failed renewal; cleared by a successful one. */
  readonly renewalError: unknown;
}

export interface RenewingOptions {
  /**
   * The clock for the minimum age, in milliseconds; a monotonic one by
   * default, so that a system clock set back cannot block renewal. The
   * test sets its own.
   */
  now?: () => number;
  /** A connection younger than this is not renewed (milliseconds). */
  minimumAge?: number;
  /**
   * Whether a 401 from this address signs in again; every address when
   * left out. An expired session is renewed before any request,
   * whatever its address.
   */
  renewsFor?: (url: string) => boolean;
}

// The address of a request, however it was given.
const addressOf = (input: Parameters<typeof fetch>[0]): string =>
  input instanceof Request ? input.url : String(input);

/**
 * Whether an address lies on one of the servers the credentials name:
 * the origin (scheme, host and port) of the issuer or of the WebID,
 * the Pod an agent acts for (ADR-0005). Only http and https addresses
 * name a server; anything else, or an address that cannot be read, is
 * on none.
 */
export function ownServers(
  issuer: string,
  webId: string,
): (url: string) => boolean {
  const origin = (address: string) => {
    if (!URL.canParse(address)) return null;
    const { protocol, origin } = new URL(address);
    return protocol === "https:" || protocol === "http:" ? origin : null;
  };
  const own = new Set([origin(issuer), origin(webId)]);
  own.delete(null);
  return (url) => own.has(origin(url));
}

/**
 * Wraps a connection so that a 401 signs in again once, shared by all
 * requests waiting at that moment, and repeats the request; only for a
 * 401 from an address `renewsFor` accepts. Requests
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
  const now = options.now ?? (() => performance.now());
  const minimumAge = options.minimumAge ?? 60_000;
  const renewsFor = options.renewsFor ?? (() => true);
  let current = first;
  let lastAttempt = now();
  let renewal: Promise<Connection> | undefined;
  let renewalError: unknown;
  let closed = false;

  async function renew(used: Connection): Promise<boolean> {
    // Another request has renewed already; that connection must still
    // be usable.
    if (current !== used) return !closed && current.active();
    if (renewal === undefined) {
      if (now() - lastAttempt < minimumAge) {
        // Leave a reason, so that a caller that gets 401 can say why.
        renewalError ??= new Error(
          `No new sign-in: the last attempt was less than ${Math.round(minimumAge / 1000).toString()} seconds ago.`,
        );
        return false;
      }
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
      // A connection stops being current before its close() starts:
      // Inrupt switches its fetch to an anonymous one one step before it
      // marks the session inactive, so a request on a closing connection
      // could leave without a token. Keep this order; close() below
      // relies on `closed` being set first for the same reason.
      current = next;
      // The old session only needs its timer cleared; if that fails,
      // the new one is still good.
      await used.close().catch(() => {});
    }
    if (closed) await next.close().catch(() => {});
    return !closed;
  }

  // Every send, the first and a repeated one, goes through this check,
  // right before the request: closed means nothing is sent; an expired
  // session is renewed first, and if that fails nothing is sent. No
  // redirect is followed: Inrupt's fetch repeats a redirected request
  // at the target, signed in, when the target answers 401 or 403, so a
  // foreign server could send the agent to the user's own Pod (#136).
  async function send(
    input: Parameters<typeof fetch>[0],
    init: Parameters<typeof fetch>[1],
  ): Promise<{ connection: Connection; response: Response } | undefined> {
    if (closed) return undefined;
    if (!current.active() && !(await renew(current))) return undefined;
    if (closed || !current.active()) return undefined;
    const connection = current;
    const response = await connection.fetch(input, {
      ...init,
      redirect: "manual",
    });
    return { connection, response };
  }

  const renewingFetch: typeof fetch = async (input, init) => {
    const first = await send(input, init);
    if (first === undefined) return notSent();
    if (first.response.status !== 401 || closed) return first.response;
    if (!renewsFor(addressOf(input))) return first.response;
    if (!(await renew(first.connection))) return first.response;
    await first.response.body?.cancel();
    const again = await send(input, init);
    return again === undefined ? notSent() : again.response;
  };

  return {
    fetch: renewingFetch,
    active: () => !closed,
    async close() {
      closed = true;
      // A sign-in still on its way is waited for; renew() closes the
      // session it brings.
      await renewal?.catch(() => {});
      await current.close();
    },
    get renewalError() {
      return renewalError;
    },
  };
}
