---
summary: Sign-in lives in a sixth package, signin, which runs in Node only, reads the credentials, checks their protection, signs in through Inrupt and hands out the authenticated fetch; memory-server and cli depend on it, the libraries never do; amends ADR-0027.
read_when:
  - Implementing sign-in (task 2.1), reading credentials or the keychain entry.
  - Adding a package or an import between packages.
  - Changing the lint rules for libraries.
---

# 0034. A sign-in package for the entry packages

- Status: proposed
- Date: 2026-11-22
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: none; found by the readiness check of task 2.1 (PR #82)

## Context and problem statement

ADR-0008 puts sign-in into one module. ADR-0027 forbids the libraries
(`core`, `memory`, `owner-tool`) to sign in or read files, since they
run in a browser too, and leaves both to the entry packages. There are
two entry packages, `memory-server` and `cli`, and `memory-server` may
not depend on `owner-tool`, which `cli` depends on. So no package can
hold the one sign-in module that both entries use. The module reads
the credentials file and checks its protection (ADR-0023), signs in
through Inrupt (ADR-0026), compares the WebID and hands out the
`fetch` (specification 1.3); the person's keychain entry joins it
(ADR-0031, proposed).

## Decision drivers

- One sign-in module (ADR-0008): the permission check and the WebID
  comparison exist once and are tested once
- Libraries stay free of Node, for the browser (ADR-0027)
- `memory-server` never reaches `owner-tool` (ADR-0027, ADR-0009)
- Little effort before task 2.1

## Considered options

1. A sixth package `signin`, Node only, used by both entry packages
2. A copy of the module in each entry package
3. The module in `core`, behind an export for Node only
   (`@knowledge-pods/core/node`)

## Decision outcome

Chosen option: "Option 1", because it is the only option that breaks
no accepted rule; it adds one.

- A package `signin` (`@knowledge-pods/signin`) holds the sign-in
  module. It runs in Node only and is neither a library nor an entry
  package: it reads files, the keychain and the environment, signs in,
  and starts no process and reads no arguments.
- It reads the agent's credentials file and checks its protection
  (ADR-0023), signs in with `@inrupt/solid-client-authn-node`
  (ADR-0026), checks the WebID (specification 1.3) and returns the
  authenticated `fetch`. With ADR-0031 it also reads the person's
  keychain entry.
- `memory-server` and `cli` depend on `signin`. No library depends on
  it, and it depends on no package of ours.
- The lint rules that keep Node out of the libraries do not apply to
  `signin`.

Replaced rules of ADR-0027 (amended):

> Libraries run in Node and in a browser. They receive an
> authenticated `fetch` and never sign in, read files, read arguments
> or the environment, or start a process. Entry packages do that: they
> read the configuration and the agent's credential file (ADR-0023),
> sign in (ADR-0008) and hand the `fetch` to the libraries.

now: entry packages read the configuration and the arguments, and
leave reading credentials and signing in to `signin`; the rule for
libraries stays.

> Dependencies point one way: `memory` and `owner-tool` depend on
> `core`; `memory-server` depends on `memory`; `cli` depends on
> `memory` and `owner-tool`.

now also: `memory-server` and `cli` depend on `signin`.

### Consequences

- Good: one sign-in module, as ADR-0008 says; the security-critical
  checks exist once.
- Good: the libraries stay free of Node; the browser path of ADR-0027
  is untouched.
- Good: the web app (after the prototype) gets a browser sign-in of its
  own without touching `signin` (ADR-0031, Later steps).
- Bad: a sixth package and a third kind of package next to library and
  entry; one more workspace to build.

### Limits

- `signin` is Node only; it does not help the web app, which signs in
  through a browser.

## Pros and cons of the options

### Option 1: A package `signin`

- Good: one module; no rule of ADR-0027 broken; fits the lint rules,
  which name the libraries.
- Bad: one more package and a new kind of package; amends ADR-0027.

### Option 2: A copy in each entry package

- Good: no ADR changes; no new package.
- Bad: breaks "one module" of ADR-0008; two copies of the permission
  check and the WebID comparison drift apart.

### Option 3: In `core`, behind an export for Node only

- Good: no new package.
- Bad: breaks the rule that libraries never sign in or read files,
  which keeps `core` usable in a browser; the lint rules for `core`
  need an exception; a bundler for the web app has to keep the Node
  export out.

## Links

- Amends ADR-0027 (package rules)
- ADR-0008 (one sign-in module), ADR-0023 (credentials file), ADR-0026
  (Inrupt for sign-in), ADR-0031 (person's sign-in, proposed)
- Specification 1.3 (PR #82)
