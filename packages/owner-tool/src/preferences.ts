// The classification in the preferences document (ADR-0039;
// specification 1.2, "The preferences document"): `kp config set`
// writes the endpoint or the model into the Pod as well as into the
// machine's file, since the memory server holds items back while the
// two differ (specification 1.5). Signed in as the person. Every other
// statement of the document is kept as it is.
import {
  parsePreferences,
  read,
  write,
  type Refusal,
} from "@knowledge-pods/core";
import { DataFactory, Parser, Writer, type Quad } from "n3";
import { classificationEndpoint } from "./iri.js";

const kpNs = "https://knowledge-pods.example/vocab#";
const turtleType = "text/turtle";
const predicateOf = {
  endpoint: `${kpNs}classificationEndpoint`,
  model: `${kpNs}classificationModel`,
} as const;

export type ClassificationWrite =
  /** Written and read back with the new value. */
  | { status: "written" }
  /** The Pod has no preferences document: `kp init` writes it. */
  | { status: "missing" }
  /**
   * The document is no Turtle, or not one the memory server would use;
   * it is left as it is.
   */
  | { status: "invalid" }
  /**
   * The document changed between read and write twice; it was read and
   * the change applied again once (specification 1.5). Nothing written.
   */
  | { status: "changed-elsewhere" }
  /**
   * The server sends the document without a version, so it cannot be
   * written on the version read; nothing was written.
   */
  | { status: "no-version" }
  /**
   * Maybe written: no answer, a server error, or what was read back
   * differs or could not be read.
   */
  | { status: "not-confirmed" }
  | Refusal;

/**
 * Sets the classification endpoint or model in `<kp>settings/
 * preferences.ttl`, on the version read (ADR-0009), replacing the one
 * there. A value that the document cannot hold is a bug of the caller,
 * thrown before anything is sent; the command line checks the value as
 * a start value first.
 */
export async function setClassification(
  fetchFn: typeof fetch,
  options: { kp: string; key: "endpoint" | "model"; value: string },
): Promise<ClassificationWrite> {
  const { kp, key, value } = options;
  if (key === "endpoint") classificationEndpoint(value);
  if (key === "model" && value.trim() === "")
    throw new TypeError("the classification model must not be empty");

  const url = `${kp}settings/preferences.ttl`;
  const subject = DataFactory.namedNode(url);
  const predicate = DataFactory.namedNode(predicateOf[key]);
  const object =
    key === "endpoint"
      ? DataFactory.namedNode(new URL(value).href)
      : DataFactory.literal(value);

  // Read, replace, write on the version read; on 412 once more on what
  // the other device wrote (specification 1.5, Errors).
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const current = await read(fetchFn, url, { accept: turtleType });
    if (current.status === "not-found") return { status: "missing" };
    if (current.status !== "ok") return current;
    let quads: Quad[];
    try {
      quads = new Parser({ baseIRI: url }).parse(current.body);
    } catch {
      return { status: "invalid" };
    }
    // A document the memory server would not use (a limit out of its
    // range, two models) could never be confirmed by the read-back, so
    // every run would write again: it is left for the owner to fix.
    if (parsePreferences(current.body, url).status !== "ok")
      return { status: "invalid" };
    // Without a version the write could replace a document changed since.
    if (current.etag === null) return { status: "no-version" };
    const kept = quads.filter(
      (q) => !(q.subject.equals(subject) && q.predicate.equals(predicate)),
    );
    const body = await serialise(
      [...kept, DataFactory.quad(subject, predicate, object)],
      url,
    );
    const written = await write(fetchFn, url, body, {
      contentType: turtleType,
      ifMatch: current.etag,
    });
    if (written.status === "changed-elsewhere") continue;
    if (written.status === "written")
      return readBack(fetchFn, url, key, object.value);
    // An answer that did not arrive, or a server error, leaves it open;
    // a refusal (401, 403, 404) means nothing was written.
    return written.status === "unreachable" ||
      (written.status === "failed" && written.httpStatus >= 500)
      ? { status: "not-confirmed" }
      : written;
  }
  return { status: "changed-elsewhere" };
}

async function readBack(
  fetchFn: typeof fetch,
  url: string,
  key: "endpoint" | "model",
  expected: string,
): Promise<ClassificationWrite> {
  const back = await read(fetchFn, url, { accept: turtleType });
  if (back.status !== "ok") return { status: "not-confirmed" };
  const parsed = parsePreferences(back.body, url);
  return parsed.status === "ok" && parsed.classification[key] === expected
    ? { status: "written" }
    : { status: "not-confirmed" };
}

function serialise(quads: Quad[], base: string): Promise<string> {
  const writer = new Writer({
    baseIRI: base,
    prefixes: {
      kp: kpNs,
      xsd: "http://www.w3.org/2001/XMLSchema#",
    },
  });
  writer.addQuads(quads);
  return new Promise((resolve, reject) => {
    writer.end((error, result: string) => {
      if (error) reject(error);
      else resolve(result);
    });
  });
}
