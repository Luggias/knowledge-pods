---
summary: Development and every automated test run on Community Solid Server 7.3.0 locally, the tests on a fresh in-memory server per run; runs across two machines use a hosted Community Solid Server; other servers, public Pod providers and commercial servers were weighed and not chosen.
read_when:
  - Setting up the local Solid server, the test setup or CI.
  - Running anything against the hosted server.
  - Claiming that something was tested on a Solid server.
---

# 0021. Community Solid Server, locally and hosted

- Status: accepted
- Date: 2026-11-17
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #12

## Context and problem statement

Development and automated tests need Solid servers with test accounts
that run without external services, and two people on two machines
need Pods they both can reach. The ADRs rest on behaviour the spikes
observed on Community Solid Server (CSS): conditional writes on ACLs,
`acl:Append`, listings, inheritance (ADR-0003, ADR-0009, ADR-0018).
Which server, which version, and how do the tests start it?

## Decision drivers

- The behaviour the ADRs rely on is observed on the server we use
- Tests run without network access and leave nothing behind
- Client-credentials sign-in with DPoP (ADR-0008)
- WAC as the access control language (ADR-0003)
- Two people on two machines can reach each other's Pods
- No cost and no personal data at a third party (`AGENTS.md`)
- Health of the dependency (`AGENTS.md`, section 6)

## Considered options

1. CSS locally for development and tests, a hosted CSS for runs across
   two machines
2. CSS locally only
3. Option 1, and the end-to-end tests also against Node Solid Server
   (NSS)
4. A public Pod provider
5. A commercial Solid server
6. CSS 8 (alpha)

## Decision outcome

Chosen option: "Option 1", because the spikes observed the behaviour
the ADRs rely on on CSS, both locally and on the hosted server, and a
local server keeps tests fast and independent.

- Local server: Community Solid Server 7.3.0, the latest stable
  release, configured for WAC. It is a development dependency of the
  repository (ADR-0020).
- Automated tests: Vitest starts one CSS per test run with the
  in-memory store, seeds the test accounts, creates their client
  credentials and stops it at the end. Nothing is written to disk.
- Development: the same version with the file store, data in a
  git-ignored folder.
- Hosted server: a CSS reachable by both students, used for scripted
  runs across two machines, never by the automated tests. Its address
  and the credentials of its test accounts stay outside the repository
  (`.env`, git-ignored); `.env.example` names the variables. These are
  test accounts only; a real agent's credentials lie in a file of its
  own (ADR-0023).
- No test account holds personal data, locally or hosted.

### Consequences

- Good: what the spikes observed holds for the server the code runs
  on; the spikes were re-run locally on 7.3.0 on 2026-11-17 with the
  same results as on 7.1.9.
- Good: tests need no network and no accounts elsewhere, and start
  from an empty server every run.
- Good: one server implementation, so the code is not tested against
  differences between servers it never meets in the prototype.
- Bad: the code is tested against one implementation only. A claim
  that it works with "any Solid server" cannot be made.
- Bad: the version of the hosted server is not ours to choose and not
  visible in its responses; a difference to 7.3.0 shows only in the
  scripted runs.
- Bad: the in-memory store is not the file store used in development;
  behaviour that depends on the store is not covered by the tests.

### Limits

- The project's claims about access are observed on CSS. The Solid
  Protocol and WAC leave room that other servers fill differently
  (for example how a group document is fetched, ADR-0003).

### Later steps

- Run the end-to-end tests against a second implementation (Option 3).
  Condition: the core prototype works on CSS, and the report claims
  more than CSS.

### Not verified

- Which version the hosted server runs (#70).
- That `@inrupt/solid-client-authn-node` signs in with client
  credentials against CSS 7.3.0 (ADR-0020): checked locally in the
  toolchain spike on 2026-11-18, 6 of 6 runs (PR #66), and again on
  Node.js 26.13.1 on 2026-11-19 (#5); not against the hosted server
  (#70).
- Found in the repository setup on 2026-11-19 (#5): started inside
  Vitest, CSS 7.3.0 fails on the first sign-in request with "jest is
  not defined". It loads its sign-in library through Jest whenever
  `NODE_ENV` is `test`, which Vitest sets as well. The test setup makes
  that first request itself with `NODE_ENV` cleared; after that the
  client credentials of the three test accounts get a token. Starting
  the server as a process of its own would avoid the dependence on
  this detail of CSS and was not needed so far.

## Pros and cons of the options

### Option 1: CSS locally, a hosted CSS across machines

- Good: the server the spikes ran on, maintained (7.3.0 on
  2026-11-02, 7.2.0 on 2026-07-22), MIT licence, written in TypeScript
  like our code.
- Good: the hosted server offers client credentials and DPoP; checked
  in its OpenID configuration on 2026-11-17.
- Bad: one implementation; hosted version unknown.

### Option 2: CSS locally only

- Good: no external dependency at all.
- Bad: both Pods on one machine; nothing runs between two people on
  two machines.

### Option 3: Option 1, and NSS for the end-to-end tests

- Good: shows that the code does not depend on one server; NSS is
  maintained (6.0.0, 2026-10).
- Bad: more setup before M3; NSS's support for client credentials and
  for the WAC behaviour the ADRs rely on is not checked.

### Option 4: A public Pod provider

- Good: nothing to run ourselves.
- Bad: test accounts and their data lie at a third party; terms,
  limits and version are not ours; no automated tests offline.

### Option 5: A commercial Solid server

- Good: production-grade operation.
- Bad: licence or hosting cost (`AGENTS.md`, "Costs"); ACP rather than
  WAC in some products (ADR-0003).

### Option 6: CSS 8 (alpha)

- Good: the next major release.
- Bad: not stable (8.0.0-alpha.3, 2026-03); the rules require the
  latest stable release.

### Test setup

Considered: one in-memory CSS per test run (chosen; fast, always clean,
nothing on disk) and the file store as in the spikes, wiped before each
run (closer to development, slower, leftover data after a crash).

## Links

- Issue #12; related #5 (stack), #40 (agent runtime), #31 (credentials)
- ADR-0003 (WAC), ADR-0008 (client credentials), ADR-0009 (conditional
  writes), ADR-0018 (`acl:Append`), ADR-0020 (stack)
- `spikes/css/` (the spikes, on CSS 7.1.9 and locally on 7.3.0)
