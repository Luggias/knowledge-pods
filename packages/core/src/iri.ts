// Checks of the addresses the owner tool writes into ACLs and documents,
// and that a reader derives addresses from: in core, so that both use
// one rule (ADR-0027).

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

// The app folder as given: an http or https address ending with
// `knowledge-pods/`, written as the URL parser writes it, with no query
// or fragment. A bare `?` or `#` leaves the parser's search and hash
// empty but stays in the address, so the address is compared with its
// origin and path, not with those two.
export function appFolder(kp: string): string {
  const parsed = URL.canParse(kp) ? new URL(kp) : null;
  if (
    notInIri.test(kp) ||
    parsed === null ||
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    kp !== `${parsed.origin}${parsed.pathname}` ||
    !parsed.pathname.endsWith("/knowledge-pods/")
  )
    throw new TypeError(
      "the app folder must be an address ending in knowledge-pods/",
    );
  return kp;
}
