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
