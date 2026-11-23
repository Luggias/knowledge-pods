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
  | { status: "failed"; httpStatus: number };

export type ReadResult =
  | { status: "ok"; body: string; contentType: string; etag: string | null }
  | Refusal;

export interface WriteOptions {
  contentType: string;
  /** Write only if the resource still has this ETag (ADR-0009). */
  ifMatch?: string;
}

export type WriteResult =
  | { status: "written"; etag: string | null }
  | { status: "changed-elsewhere" }
  | Refusal;

export type ListResult = { status: "ok"; members: string[] } | Refusal;

function refusal(httpStatus: number): Refusal {
  if (httpStatus === 404) return { status: "not-found" };
  if (httpStatus === 403) return { status: "forbidden" };
  if (httpStatus === 401) return { status: "unauthorized" };
  return { status: "failed", httpStatus };
}

/** Reads a resource with its content type and ETag. */
export async function read(
  fetchFn: typeof fetch,
  url: string,
): Promise<ReadResult> {
  const response = await fetchFn(url);
  if (!response.ok) return refusal(response.status);
  return {
    status: "ok",
    body: await response.text(),
    contentType: response.headers.get("content-type") ?? "",
    etag: response.headers.get("etag"),
  };
}

/**
 * Writes a resource. With `ifMatch`, the write happens only if the
 * resource still has that ETag; otherwise nothing is written and the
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
  const response = await fetchFn(url, { method: "PUT", headers, body });
  if (response.status === 412) return { status: "changed-elsewhere" };
  if (!response.ok) return refusal(response.status);
  return { status: "written", etag: response.headers.get("etag") };
}

/** Lists the addresses a container holds (`ldp:contains`). */
export async function list(
  fetchFn: typeof fetch,
  containerUrl: string,
): Promise<ListResult> {
  const response = await fetchFn(containerUrl, {
    headers: { accept: "text/turtle" },
  });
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
