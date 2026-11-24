---
summary: The signed-in connection of the sign-in module and Solid access in core follow no HTTP redirect; a 3xx answer is the refusal failed, so that a foreign server cannot send an agent to read or overwrite the user's own Pod; following redirects within one origin or with our own handling is described and not taken.
read_when:
  - Changing the sign-in module, its fetch, or read, write and list in core.
  - Reading from or writing to a Pod of another owner or a Project Pod.
  - Choosing or configuring a Solid server that redirects.
---

# 0048. Solid access follows no redirect

- Status: proposed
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
code and loses nothing on the Solid server the prototype uses, which
does not redirect resources (Lukas and Amelia, 2026-11-24).

- The connection the sign-in module hands out follows no redirect: it
  sends every request with `redirect: "manual"`, also on the request
  it repeats after a renewal.
- `read`, `write` and `list` in `core` follow no redirect either and
  report a 3xx answer as the refusal `failed` (specification 1.3); in
  a browser, which hides the redirect, with `httpStatus` 0.
- This amends ADR-0008, which leaves the requests of the connection to
  the module: they follow no redirect. Every other rule of ADR-0008
  stays as decided. When this ADR is accepted, ADR-0008 gets a note
  pointing here.

### Consequences

- Good: no foreign server can send an agent's signed-in request to
  another address, in the user's own Pod or elsewhere.
- Good: simple to build and to test; one flag on every request.
- Bad: a Solid server that redirects for good reasons (http to https,
  a moved Pod, a missing trailing slash) cannot be used; the agent
  reports `failed` and the user has to give the final address.

### Limits

- The rule covers requests of our code through the sign-in module and
  `core`. A harness or another tool that reads a Pod with its own
  client is not covered.
- It does not decide which members `list` returns; that is a separate
  rule of specification 1.3, still to confirm.

### Later steps

- Option 2, a redirect within the same origin, signed in only if the
  target is in the container first asked. Condition: a Solid server
  in the evaluation, or a Project Pod host, redirects within its own
  origin.

## Pros and cons of the options

### Option 1: follow no redirect

- Good: simple; nothing is lost on Community Solid Server, which does
  not redirect resources.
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
- ADR-0008 (sign-in module, amended), ADR-0001 (Project Pods), ADR-0016
  (replace, never overwrite)
- Specification 1.3 (`docs/spec/profile-and-agents.md`, PR #131)
- Fetch standard, `redirect` mode:
  https://fetch.spec.whatwg.org/#concept-request-redirect-mode
