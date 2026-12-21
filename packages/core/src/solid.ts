// Solid access on a given fetch (ADR-0027): the libraries receive an
// authenticated fetch and never sign in. Reads, conditional writes
// (ADR-0009) and container listings, with HTTP answers turned into
// results the callers can tell apart.
import { Parser } from "n3";

const ldpContains = "http://www.w3.org/ns/ldp#contains";

/** An answer that is not a success, by what it means for the caller. */
export type Refusal =
  | { status: "not-found" }
  | { status: "forbidden" }
  | { status: "unauthorized" }
  | { status: "unreachable" }
  | { status: "failed"; httpStatus: number };

export type ReadResult =
  | { status: "ok"; body: string; contentType: string; etag: string | null }
  | Refusal;

/**
 * How long one request may take, its body included, and how many bytes
 * a body read may hold (#137, specification 1.3). Past the time the
 * result is `unreachable`, past the size `failed`; a body is never
 * returned in part. A caller that bounds its requests more tightly, as
 * `recall` does for the Pods of others, passes its own fetch.
 */
export interface Limits {
  timeoutMs: number;
  maxBytes: number;
}

export const solidLimits: Readonly<Limits> = Object.freeze({
  timeoutMs: 30_000,
  maxBytes: 10 * 1024 * 1024,
});

export interface WriteOptions extends Partial<Limits> {
  contentType: string;
  /**
   * Write only if the resource still has this ETag (ADR-0009). CSS 7.3.0
   * creates a resource that does not exist, whatever the ETag.
   */
  ifMatch?: string;
  /** `"*"`: write only if the resource does not exist yet. */
  ifNoneMatch?: "*";
}

export type WriteResult =
  /**
   * `etag` is the server's ETag of the new version, if it sends one.
   * CSS 7.3.0 sends none, so a caller that writes again reads first.
   */
  | { status: "written"; etag: string | null }
  /** The condition failed: the ETag is outdated, or the resource exists. */
  | { status: "changed-elsewhere" }
  | Refusal;

export type RemoveResult =
  | { status: "deleted" }
  /** The ETag is outdated: nothing was deleted. */
  | { status: "changed-elsewhere" }
  | Refusal;

export type ListResult =
  | {
      status: "ok";
      members: string[];
      /**
       * Members the server named that are not counted (see `list`): a
       * check that must see everything stops on them (fail closed).
       */
      dropped: string[];
    }
  | { status: "not-container" }
  | Refusal;

export type AclAddressResult =
  /** `url`: the ACL the server links to the resource. */
  | { status: "ok"; url: string }
  /** The server names no ACL on the resource's own origin. */
  | { status: "no-acl" }
  | Refusal;

// A body nobody reads keeps its connection busy until it is collected
// (Node's fetch), so it is cancelled.
async function discard(response: Response): Promise<void> {
  await response.body?.cancel();
}

async function refusal(response: Response): Promise<Refusal> {
  await discard(response);
  const httpStatus = response.status;
  if (httpStatus === 404) return { status: "not-found" };
  if (httpStatus === 403) return { status: "forbidden" };
  if (httpStatus === 401) return { status: "unauthorized" };
  return { status: "failed", httpStatus };
}

// The messages of the TypeError that fetch throws when no answer
// arrives or the connection breaks while the body arrives: Node
// (undici), Chromium, Firefox, Safari.
const networkMessages = new Set([
  "fetch failed",
  "terminated",
  "Failed to fetch",
  "NetworkError when attempting to fetch resource.",
  "Load failed",
]);

// A network failure, told apart from a bug in the given fetch, which
// also may throw a TypeError: Node gives a network failure a cause,
// browsers give it one of the messages above.
function isNetworkError(error: unknown): boolean {
  return (
    error instanceof TypeError &&
    (error.cause !== undefined || networkMessages.has(error.message))
  );
}

// A wrong address is a bug of the caller, not a server that is down:
// it is thrown before any request, whichever fetch the caller holds
// (a plain fetch would report it as a network failure, a signed-in one
// throws). Only http and https addresses name a Solid resource.
function address(url: string): URL {
  const parsed = new URL(url);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
    throw new TypeError(`${url} is no http or https address`);
  return parsed;
}

// The limits of one call: the defaults, unless the caller names its own.
function limitsOf(options: Partial<Limits>): Limits {
  return {
    timeoutMs: options.timeoutMs ?? solidLimits.timeoutMs,
    maxBytes: options.maxBytes ?? solidLimits.maxBytes,
  };
}

// Thrown by `bodyOf` when the body is longer than the limit.
class TooLarge extends Error {
  constructor(readonly httpStatus: number) {
    super("body larger than the limit");
  }
}

// Runs a request with the reading of its body under one time limit; a
// network failure or the time limit in either becomes the refusal
// `unreachable`, a body past the size limit `failed`, anything else is
// rethrown. The work is raced against the time limit, so that a fetch
// that does not honour the signal everywhere (a renewal of the
// signed-in fetch ignores it) still ends the call in time; what it does
// afterwards is left to it.
async function answer<T>(
  limits: Limits,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<
  T | { status: "unreachable" } | { status: "failed"; httpStatus: number }
> {
  const signal = AbortSignal.timeout(limits.timeoutMs);
  const timedOut = new Promise<never>((_, reject) =>
    signal.addEventListener("abort", () => reject(signal.reason as Error), {
      once: true,
    }),
  );
  try {
    return await Promise.race([work(signal), timedOut]);
  } catch (error) {
    if (error instanceof TooLarge)
      return { status: "failed", httpStatus: error.httpStatus };
    if (isNetworkError(error) || isTimeout(error, signal))
      return { status: "unreachable" };
    throw error;
  }
}

// The time limit of this call ran out: the fetch or the body read
// rejects with the signal's reason (a TimeoutError), or with an
// AbortError for it. Any other error, also one a caller's fetch throws
// after the limit, is not taken for it.
function isTimeout(error: unknown, signal: AbortSignal): boolean {
  return (
    signal.aborted &&
    error instanceof Error &&
    (error === signal.reason ||
      error.name === "TimeoutError" ||
      error.name === "AbortError")
  );
}

// Reads a body up to `max` bytes and decodes it as UTF-8 as it
// arrives. A body that announces more, or turns out longer, is
// cancelled and throws `TooLarge`, so that it is never held in memory
// past the limit.
async function bodyOf(response: Response, max: number): Promise<string> {
  const announced = Number(response.headers.get("content-length"));
  if (Number.isFinite(announced) && announced > max) {
    await discard(response);
    throw new TooLarge(response.status);
  }
  if (response.body === null) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parts: string[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new TooLarge(response.status);
    }
    parts.push(decoder.decode(value, { stream: true }));
  }
  parts.push(decoder.decode());
  return parts.join("");
}

// No redirect is followed. A signed-in fetch repeats a redirected
// request at the target with its token when the target answers 401 or
// 403, so a foreign server could send the agent to read or overwrite
// the user's own Pod (review of PR #131). A 3xx answer is the refusal
// `failed`; Solid servers do not redirect resources (specification
// 1.3, ADR-0048).
const manualRedirect = { redirect: "manual" } as const;

/**
 * A fetch that sends every request with `redirect: "manual"`, whatever
 * the caller asks. Outside core, a fetch is called through this or with
 * the flag written in the call (ADR-0061).
 */
export function noRedirect(fetchFn: typeof fetch): typeof fetch {
  return (input, init) => fetchFn(input, { ...init, ...manualRedirect });
}

/**
 * Reads a resource with its content type and ETag; `accept` asks for a
 * format, as a server may answer RDF in another one by default.
 */
export async function read(
  fetchFn: typeof fetch,
  url: string,
  options: { accept?: string } & Partial<Limits> = {},
): Promise<ReadResult> {
  const target = address(url).href;
  const limits = limitsOf(options);
  return answer(limits, async (signal): Promise<ReadResult> => {
    const response = await fetchFn(target, {
      ...manualRedirect,
      signal,
      ...(options.accept === undefined
        ? {}
        : { headers: { accept: options.accept } }),
    });
    if (!response.ok) return refusal(response);
    return {
      status: "ok",
      body: await bodyOf(response, limits.maxBytes),
      contentType: response.headers.get("content-type") ?? "",
      etag: response.headers.get("etag"),
    };
  });
}

/**
 * Writes a resource. With `ifMatch` or `ifNoneMatch`, the write happens
 * only if the condition holds; otherwise nothing is written and the
 * result says it changed elsewhere (412).
 */
export async function write(
  fetchFn: typeof fetch,
  url: string,
  body: string,
  options: WriteOptions,
): Promise<WriteResult> {
  const target = address(url).href;
  const headers: Record<string, string> = {
    "content-type": options.contentType,
  };
  if (options.ifMatch !== undefined) headers["if-match"] = options.ifMatch;
  if (options.ifNoneMatch !== undefined)
    headers["if-none-match"] = options.ifNoneMatch;
  return answer(limitsOf(options), async (signal): Promise<WriteResult> => {
    const response = await fetchFn(target, {
      ...manualRedirect,
      signal,
      method: "PUT",
      headers,
      body,
    });
    if (!response.ok && response.status !== 412) return refusal(response);
    await discard(response);
    if (response.status === 412) return { status: "changed-elsewhere" };
    return { status: "written", etag: response.headers.get("etag") };
  });
}

/**
 * Deletes a resource. With `ifMatch`, only if it still has that ETag;
 * otherwise nothing is deleted and the result says it changed elsewhere
 * (412). A missing resource is the refusal `not-found`.
 */
export async function remove(
  fetchFn: typeof fetch,
  url: string,
  options: { ifMatch?: string } & Partial<Limits> = {},
): Promise<RemoveResult> {
  const target = address(url).href;
  return answer(limitsOf(options), async (signal): Promise<RemoveResult> => {
    const response = await fetchFn(target, {
      ...manualRedirect,
      signal,
      method: "DELETE",
      ...(options.ifMatch === undefined
        ? {}
        : { headers: { "if-match": options.ifMatch } }),
    });
    if (response.status === 412) {
      await discard(response);
      return { status: "changed-elsewhere" };
    }
    // 202 Accepted: the server will delete later, or not; no deletion yet.
    if (!response.ok || response.status === 202) return refusal(response);
    await discard(response);
    return { status: "deleted" };
  });
}

/**
 * Lists the addresses a container holds (`ldp:contains`). An address
 * that does not end with a slash is no container (Solid Protocol,
 * "Resource containment"). The address is normalised first (host in
 * lower case, no default port, no fragment), so that it matches the
 * server's names. Only members directly inside the container count: a
 * server could list any address, the user's own Pod or a local service
 * among them. A body that is no Turtle is the refusal `failed`.
 */
export async function list(
  fetchFn: typeof fetch,
  containerUrl: string,
  options: Partial<Limits> = {},
): Promise<ListResult> {
  const container = address(containerUrl);
  const limits = limitsOf(options);
  container.hash = "";
  if (!container.pathname.endsWith("/")) return { status: "not-container" };
  // A member counts only if its address, as the URL parser reads it,
  // is exactly the one written (no dot segments or encodings that a
  // request would turn into another address) and names one segment
  // directly inside the container.
  const inside = (member: string) => {
    let parsed: URL;
    try {
      parsed = new URL(member);
    } catch {
      return false;
    }
    if (parsed.href !== member || parsed.origin !== container.origin)
      return false;
    // User info cannot be fetched (it throws); an encoded slash or
    // backslash could be decoded by a server or proxy into a path
    // outside the container.
    if (parsed.username !== "" || parsed.password !== "") return false;
    if (/%2f|%5c/i.test(parsed.pathname)) return false;
    if (!parsed.pathname.startsWith(container.pathname)) return false;
    const segment = parsed.pathname
      .slice(container.pathname.length)
      .replace(/\/$/, "");
    if (parsed.search !== "" || parsed.hash !== "") return false;
    return (
      segment !== "" &&
      !segment.includes("/") &&
      !/^(\.|%2e){1,2}$/i.test(segment)
    );
  };
  return answer(limits, async (signal): Promise<ListResult> => {
    const response = await fetchFn(container.href, {
      ...manualRedirect,
      signal,
      headers: { accept: "text/turtle" },
    });
    if (!response.ok) return refusal(response);
    const text = await bodyOf(response, limits.maxBytes);
    let quads;
    try {
      quads = new Parser({ baseIRI: container.href }).parse(text);
    } catch {
      return { status: "failed", httpStatus: response.status };
    }
    const named = quads
      .filter(
        (quad) =>
          quad.subject.value === container.href &&
          quad.predicate.value === ldpContains,
      )
      .map((quad) => quad.object);
    const members = named
      .filter((term) => term.termType === "NamedNode" && inside(term.value))
      .map((term) => term.value);
    const dropped = named
      .filter((term) => term.termType !== "NamedNode" || !inside(term.value))
      .map((term) => term.value);
    return { status: "ok", members, dropped };
  });
}

// The links of a Link header (RFC 8288): each target with its
// parameters, names in lower case. A quoted value may hold commas and
// semicolons; a backslash escapes the next character in it.
function parseLinks(
  header: string,
): { target: string; params: Map<string, string> }[] {
  const links: { target: string; params: Map<string, string> }[] = [];
  let i = 0;
  const skip = (chars: string) => {
    while (i < header.length && chars.includes(header[i])) i++;
  };
  while (i < header.length) {
    skip(" \t,");
    if (header[i] !== "<") break;
    const end = header.indexOf(">", i);
    if (end < 0) break;
    const target = header.slice(i + 1, end);
    i = end + 1;
    const params = new Map<string, string>();
    for (;;) {
      skip(" \t");
      if (header[i] !== ";") break;
      i++;
      skip(" \t");
      let name = "";
      while (i < header.length && !"=;, \t".includes(header[i]))
        name += header[i++];
      skip(" \t");
      let value = "";
      if (header[i] === "=") {
        i++;
        skip(" \t");
        if (header[i] === '"') {
          i++;
          while (i < header.length && header[i] !== '"') {
            if (header[i] === "\\") i++;
            value += header[i++] ?? "";
          }
          i++;
        } else {
          while (i < header.length && !";, \t".includes(header[i]))
            value += header[i++];
        }
      }
      // A parameter given twice counts once, the first time (RFC 8288).
      const key = name.toLowerCase();
      if (key !== "" && !params.has(key)) params.set(key, value);
    }
    links.push({ target, params });
    skip(" \t");
    if (header[i] !== ",") break;
  }
  return links;
}

// The targets of the links whose rel includes `acl`, resolved against
// the resource's address. A link whose `anchor` names another resource
// is about that one, so it names no ACL of this one.
function aclLinks(header: string, base: string): string[] {
  const links: string[] = [];
  for (const { target, params } of parseLinks(header)) {
    const types = (params.get("rel") ?? "").toLowerCase().split(/\s+/);
    if (!types.includes("acl")) continue;
    try {
      const anchor = params.get("anchor");
      if (anchor !== undefined && new URL(anchor, base).href !== base) continue;
      links.push(new URL(target, base).href);
    } catch {
      // A target that is no address names no ACL.
    }
  }
  return links;
}

/**
 * Finds the address of a resource's ACL as the server names it in the
 * Link header with rel="acl" (Solid Protocol, Web Access Control),
 * instead of guessing it. Only an ACL on the resource's own origin
 * counts: the caller writes it with a signed-in fetch, which must not
 * be sent to another server (ADR-0048).
 */
export async function aclAddress(
  fetchFn: typeof fetch,
  url: string,
  options: Partial<Limits> & {
    /**
     * Also take the ACL a 401 or 403 names: the Pod's own WebID may write
     * an ACL of a container it cannot read (Community Solid Server gives
     * a Pod's owners control on every ACL; `kp project create`).
     */
    refusedToo?: boolean;
  } = {},
): Promise<AclAddressResult> {
  const target = address(url);
  return answer(
    limitsOf(options),
    async (signal): Promise<AclAddressResult> => {
      const response = await fetchFn(target.href, {
        ...manualRedirect,
        signal,
        method: "HEAD",
      });
      const refused =
        options.refusedToo === true &&
        (response.status === 401 || response.status === 403);
      if (!response.ok && !refused) return refusal(response);
      await discard(response);
      const acl = aclLinks(
        response.headers.get("link") ?? "",
        target.href,
      ).find((link) => new URL(link).origin === target.origin);
      return acl === undefined
        ? { status: "no-acl" }
        : { status: "ok", url: acl };
    },
  );
}
