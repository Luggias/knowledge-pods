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
import { notInIri } from "./iri.js";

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
  /** The document is no Turtle; it is left as it is. */
  | { status: "invalid" }
  /** The document changed since it was read; nothing was written. */
  | { status: "changed-elsewhere" }
  /** Written, but what was read back differs or could not be read. */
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
  if (key === "endpoint" && !isEndpoint(value))
    throw new TypeError(
      "the classification endpoint must be an https address (http only on this machine) with no user name or password",
    );
  if (key === "model" && value.trim() === "")
    throw new TypeError("the classification model must not be empty");

  const url = `${kp}settings/preferences.ttl`;
  const current = await read(fetchFn, url, { accept: turtleType });
  if (current.status === "not-found") return { status: "missing" };
  if (current.status !== "ok") return current;
  let quads: Quad[];
  try {
    quads = new Parser({ baseIRI: url }).parse(current.body);
  } catch {
    return { status: "invalid" };
  }
  // Without a version the write could replace a document changed since.
  if (current.etag === null) return { status: "not-confirmed" };

  const subject = DataFactory.namedNode(url);
  const predicate = DataFactory.namedNode(predicateOf[key]);
  const object =
    key === "endpoint"
      ? DataFactory.namedNode(new URL(value).href)
      : DataFactory.literal(value);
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
  if (written.status === "changed-elsewhere") return written;
  if (written.status !== "written") return { status: "not-confirmed" };

  const back = await read(fetchFn, url, { accept: turtleType });
  if (back.status !== "ok") return { status: "not-confirmed" };
  const parsed = parsePreferences(back.body, url);
  return parsed.status === "ok" && parsed.classification[key] === object.value
    ? { status: "written" }
    : { status: "not-confirmed" };
}

// The content to classify goes to the endpoint, and every agent reads
// the preferences: https, or http on this machine only, and no user name
// or password, whose secret would then lie in the Pod (ADR-0013 keeps
// the key in a variable only). The rule of the start values
// (specification 1.5), kept here too, as this library writes the Pod.
function isEndpoint(value: string): boolean {
  if (!URL.canParse(value) || notInIri.test(value)) return false;
  const parsed = new URL(value);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  return (
    (parsed.protocol === "https:" || (parsed.protocol === "http:" && local)) &&
    parsed.username === "" &&
    parsed.password === ""
  );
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
