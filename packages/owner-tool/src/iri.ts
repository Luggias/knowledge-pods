// Checks of the addresses the owner tool writes into ACLs and documents,
// shared by the modules of this package and not exported from it.

// Characters Turtle does not allow in an IRI (IRIREF), and that the URL
// parser lets through in a path or fragment.
export const notInIri = /[\u0000-\u0020<>"{}|^`\\]/;

// A WebID must be an http or https address (specification 1.3), written
// as entered: the Solid server compares the WebID of a token with
// `acl:agent` exactly, so a WebID in another spelling (a capital in the
// host, a default port) would grant nobody. It is checked before
// anything is sent, as a wrong one is a bug of the caller. The value is
// never repeated in a message, which may be printed or logged.
export function webId(value: string): string {
  const parsed = URL.canParse(value) ? new URL(value) : null;
  if (
    notInIri.test(value) ||
    parsed === null ||
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.href !== value
  )
    throw new TypeError(
      "a WebID must be an http or https address, written as the URL parser writes it",
    );
  return value;
}

// The classification endpoint, written as an IRI (specification 1.2)
// into the preferences, which every agent of the owner reads, where no
// secret may lie (ADR-0039); the content to classify goes there. https,
// or http on this machine only; no user, password, query or fragment,
// which could hold a key. The rule of the start values in signin
// (`checkAddress`); the message never repeats the value.
export function classificationEndpoint(value: string): string {
  const parsed = URL.canParse(value) ? new URL(value) : null;
  const local =
    parsed !== null &&
    ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  // Checked on the form written, as signin's checkAddress does, so that
  // both accept the same values (spaces at either end are removed).
  if (
    parsed === null ||
    notInIri.test(parsed.href) ||
    !(parsed.protocol === "https:" || (parsed.protocol === "http:" && local)) ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.href.includes("?") ||
    parsed.href.includes("#")
  )
    throw new TypeError(
      "the classification endpoint must be an https address (http only on this machine) without a user, query or fragment",
    );
  return parsed.href;
}
