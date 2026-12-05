// The person an agent acts for, as the agent's own WebID document names
// it (`prov:actedOnBehalfOf`, specification 1.3). Only the person writes
// that document (the ACL of agents/), while a start value such as
// KP_WEBID may come from a project's MCP configuration (#203).
import { Parser } from "n3";
import { webId } from "./iri.js";
import { read } from "./solid.js";

const actedFor = "http://www.w3.org/ns/prov#actedOnBehalfOf";
const turtle = "text/turtle";

/**
 * The WebID that `agent`'s document names in `prov:actedOnBehalfOf`, or
 * undefined if the document cannot be read, is no Turtle, or names no
 * WebID or more than one. The caller then counts every `subject` as
 * someone else (fail closed, `meetsRule`).
 */
export async function ownerOfAgent(
  fetchFn: typeof fetch,
  agent: string,
): Promise<string | undefined> {
  try {
    const document = new URL(agent);
    document.hash = "";
    const found = await read(fetchFn, document.href, { accept: turtle });
    if (found.status !== "ok" || !found.contentType.includes(turtle))
      return undefined;
    const named = new Set(
      new Parser({ baseIRI: document.href })
        .parse(found.body)
        .filter(
          (q) =>
            q.subject.termType === "NamedNode" &&
            q.subject.value === agent &&
            q.predicate.value === actedFor &&
            q.object.termType === "NamedNode",
        )
        .map((q) => q.object.value),
    );
    const [owner] = named;
    return named.size === 1 && owner !== undefined ? webId(owner) : undefined;
  } catch {
    return undefined;
  }
}
