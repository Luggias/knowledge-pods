// Checks of the addresses the owner tool writes into ACLs and documents,
// shared by the modules of this package and not exported from it.

// Characters Turtle does not allow in an IRI (IRIREF), and that the URL
// parser lets through in a path or fragment.
export const notInIri = /[\u0000-\u0020<>"{}|^`\\]/;

// A WebID must be an http or https address (specification 1.3), written
// as entered: the Solid server compares the WebID of a token with
// `acl:agent` exactly, so a WebID in another spelling (a capital in the
// host, a default port) would grant nobody. It is checked before
// anything is sent, as a wrong one is a bug of the caller.
export function webId(value: string): string {
  if (notInIri.test(value))
    throw new TypeError(`${value} holds a character no IRI may hold`);
  const parsed = new URL(value);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
    throw new TypeError(`${value} is no http or https WebID`);
  if (parsed.href !== value)
    throw new TypeError(`${value} is not written as ${parsed.href}`);
  return value;
}
