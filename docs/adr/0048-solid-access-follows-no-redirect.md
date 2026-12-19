---
summary: The signed-in connection of the sign-in module and Solid access in core follow no HTTP redirect; a 3xx answer is the refusal failed, so that a foreign server cannot send an agent to read or overwrite the user's own Pod; following redirects within one origin or with our own handling is described and not taken.
read_when:
  - Changing the sign-in module, its fetch, or read, write and list in core.
  - Reading from or writing to a Pod of another owner or a Project Pod.
  - Choosing or configuring a Solid server that redirects.
---

# 0048. Solid access follows no redirect

- Status: accepted
- Date: 2026-11-24
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #136

## Context and problem statement

An agent reads the Pods of other owners and, later, Project Pods
(ADR-0001), signed in through the connection of the sign-in module
(ADR-0008). That connection uses Inrupt's fetch
(`@inrupt/solid-client-authn-core` 5.0.3), which repeats a redirected
request at the redirect target, signed in with a fresh DPoP proof,
when the target answers 401 or 403. A foreign server can therefore
answer `307` with a `Location` in the user's own Pod: the agent's
`GET` returns a private resource of the user as if it came from the
peer, and a `PUT` overwrites an item of the user, past "replace, never
overwrite" (ADR-0016) and past the rule that the owner's server
decides access. A test in PR #131 shows the `GET` case against
Community Solid Server 7.3.0.

## Decision drivers

- Access is decided by the owner and enforced by the owner's Solid
  server (`docs/architecture/overview.md`, principles)
- Peers and hosts of Project Pods are not trusted to choose where the
  agent reads or writes
- Effort before M3 and M4

## Considered options

1. Follow no redirect
2. Follow a redirect only within the same origin
3. Follow redirects, and send the token only to the origin first asked

## Decision outcome

Chosen option: "Option 1", because it closes the gap with the least
code; because Option 2 would not close it where the user's Pod and a
peer's lie on the same server, as on a hosted Community Solid Server;
and because, as far as tested, it loses nothing on the Solid server
the prototype uses (Lukas and Amelia, 2026-11-24; Not verified below).

- The connection the sign-in module hands out follows no redirect: it
  sends every request with `redirect: "manual"`, also on the request
  it repeats after a renewal. This holds for the agents' connections
  and for the person's sign-in to the owner commands, which works the
  same way (ADR-0031, specification 1.3) and carries `acl:Control`.
- `read`, `write` and `list` in `core` follow no redirect either and
  report a 3xx answer as the refusal `failed` (specification 1.3); in
  a browser, which hides the redirect, with `httpStatus` 0.
- This adds a rule to ADR-0008 and ADR-0034 and replaces none: the
  connection ADR-0008 describes ("hands out a connection that is
  signed in as a given WebID") and the `fetch` ADR-0034 returns follow
  no redirect. Every rule of both stays as decided. When this ADR is
  accepted, ADR-0008 gets a note pointing here.

### Consequences

- Good: no redirect sends an agent's signed-in request to another
  address, in the user's own Pod or elsewhere.
- Good: simple to build and to test; one flag on every request.
- Bad: a Solid server that redirects for good reasons (http to https,
  a moved Pod, a missing trailing slash) cannot be used; the agent
  reports `failed` and the user has to give the final address. The
  refusal carries the HTTP status (`httpStatus`, specification 1.3),
  so `kp` can say that the address redirects.

### Limits

- The rule covers every request sent through the connection of the
  sign-in module, whatever the method (an ACL write of the owner tool
  included), and `read`, `write` and `list` in `core` with any
  `fetch`. Only a request sent with a `fetch` the module did not hand
  out, and not through `core`, follows redirects unless it sets
  `redirect: "manual"` itself: the first such case is the demo app of
  ADR-0038 (PR #106), which signs in in the browser; it reads through
  `core`, which refuses a 3xx, and runs against the local server
  only. A harness or another tool that reads a Pod with its own
  client is not covered.
- Addresses a foreign server names in its content (a link in an item,
  a grant directory, a group document) are not redirects; the agent
  fetches them signed in. Only `list` filters what it returns, a
  separate rule of specification 1.3, still to confirm.
- Signing in itself (discovery of the issuer and the token request)
  runs inside Inrupt's library with its own `fetch`, which follows
  redirects; a `307` would carry the client secret on. The issuer is
  the user's own server, read from their profile, and must use
  `https:` (specification 1.3), so it is trusted here.

### Open points

- Whether every Solid request of the libraries has to go through
  `core` or set `redirect: "manual"`, and how that is checked (#141).
  Note: decided by ADR-0061 (accepted 2026-12-18), which adds a rule
  to this ADR and replaces none: outside Solid access in `core`, a
  `fetch` is called only through `noRedirect` or with the flag in the
  call, and a lint rule checks it.

### Not verified

- That the hosted server never redirects a resource after an update,
  whose version is not visible (#70). Tested locally on Community
  Solid Server 7.3.0 with the configuration of the automated tests
  (`test/memory-pod.json`) on 2026-11-25: `GET` and `HEAD`, signed in
  and anonymous, on a container and a document with and without the
  trailing slash, and on a Pod root without it. No answer was a `3xx`;
  an address with the wrong trailing slash answers `404`, although the
  Solid Protocol would allow a `301` there. Tested on the hosted server
  on 2026-12-02 (spike 10 in `spikes/css`, 51 requests): the cases
  above, `PUT`, `PATCH` and `DELETE` on a document or container at the
  wrong address, `POST` to an inbox without its slash, the account
  interface and the token endpoint. No answer was a `3xx`. A resource
  with the wrong trailing slash answers `401` anonymous and `403` or
  `404` signed in; `http` is refused rather than redirected. A `POST`
  to an inbox without its slash creates the item in the inbox (`201`),
  so the server accepts that address without a redirect.

### Later steps

- Option 2, a redirect within the same origin, signed in only if the
  target is in the container first asked. Condition: a Solid server
  in the evaluation, or a Project Pod host, redirects within its own
  origin.

## Pros and cons of the options

### Option 1: follow no redirect

- Good: simple; as far as tested, nothing is lost on Community Solid
  Server (Not verified above).
- Bad: a server that redirects for good reasons, such as http to
  https or a moved Pod, cannot be used.

### Option 2: only within the same origin

- Good: allows a trailing slash or a path change on the same server.
- Bad: more code and tests; a server can still redirect within its own
  origin, which reaches the user's own Pod when both lie on the same
  server, as on a hosted Community Solid Server.

### Option 3: follow, token only to the first origin

- Good: the most permissive.
- Bad: needs our own redirect handling around Inrupt's fetch, which
  signs in on its own when the target answers 401 or 403; the most
  code to get right.

## Links

- Issue #136; PR #131 (the code and its test)
- ADR-0008 (sign-in module) and ADR-0034 (the `fetch` it returns),
  both given a rule; ADR-0001 (Project Pods), ADR-0016 (replace, never
  overwrite), ADR-0031 (the person's sign-in)
- Specification 1.3 (`docs/spec/profile-and-agents.md`, PR #131)
- Fetch standard, `redirect` mode:
  https://fetch.spec.whatwg.org/#concept-request-redirect-mode
