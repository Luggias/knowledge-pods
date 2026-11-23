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

export interface WriteOptions {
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

export type ListResult =
  { status: "ok"; members: string[] } | { status: "not-container" } | Refusal;

function refusal(httpStatus: number): Refusal {
  if (httpStatus === 404) return { status: "not-found" };
  if (httpStatus === 403) return { status: "forbidden" };
  if (httpStatus === 401) return { status: "unauthorized" };
  return { status: "failed", httpStatus };
}

// fetch rejects with a TypeError when no answer arrives (refused
// connection, unknown host); anything else is a bug and is rethrown.
async function answer(
  fetchFn: typeof fetch,
  url: string,
  init?: RequestInit,
): Promise<Response | { status: "unreachable" }> {
  try {
    return await fetchFn(url, init);
  } catch (error) {
    if (error instanceof TypeError) return { status: "unreachable" };
    throw error;
  }
}

/** Reads a resource with its content type and ETag. */
export async function read(
  fetchFn: typeof fetch,
  url: string,
): Promise<ReadResult> {
  const response = await answer(fetchFn, url);
  if (!(response instanceof Response)) return response;
  if (!response.ok) return refusal(response.status);
  return {
    status: "ok",
    body: await response.text(),
    contentType: response.headers.get("content-type") ?? "",
    etag: response.headers.get("etag"),
  };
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
  const headers: Record<string, string> = {
    "content-type": options.contentType,
  };
  if (options.ifMatch !== undefined) headers["if-match"] = options.ifMatch;
  if (options.ifNoneMatch !== undefined)
    headers["if-none-match"] = options.ifNoneMatch;
  const response = await answer(fetchFn, url, {
    method: "PUT",
    headers,
    body,
  });
  if (!(response instanceof Response)) return response;
  if (response.status === 412) return { status: "changed-elsewhere" };
  if (!response.ok) return refusal(response.status);
  return { status: "written", etag: response.headers.get("etag") };
}

/**
 * Lists the addresses a container holds (`ldp:contains`). An address
 * that does not end with a slash is no container (Solid Protocol,
 * "Resource containment").
 */
export async function list(
  fetchFn: typeof fetch,
  containerUrl: string,
): Promise<ListResult> {
  if (!new URL(containerUrl).pathname.endsWith("/"))
    return { status: "not-container" };
  const response = await answer(fetchFn, containerUrl, {
    headers: { accept: "text/turtle" },
  });
  if (!(response instanceof Response)) return response;
  if (!response.ok) return refusal(response.status);
  const quads = new Parser({ baseIRI: containerUrl }).parse(
    await response.text(),
  );
  const members = quads
    .filter(
      (quad) =>
        quad.subject.value === containerUrl &&
        quad.predicate.value === ldpContains,
    )
    .map((quad) => quad.object.value);
  return { status: "ok", members };
}
