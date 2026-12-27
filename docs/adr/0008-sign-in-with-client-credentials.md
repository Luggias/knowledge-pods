---
summary: Agents sign in to Solid servers with client credentials, an id and a secret issued for the agent WebID, behind one sign-in module; no browser is involved; signing in through a browser with a stored refresh token is the described alternative.
read_when:
  - Implementing sign-in of the memory server, the CLI or another agent.
  - Creating, storing or deleting the credentials of an agent.
  - Choosing the Solid server (it has to offer client credentials).
---

# 0008. Sign-in with client credentials

- Status: accepted, amended by ADR-0085
- Date: 2026-11-15
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #31

## Context and problem statement

The memory server signs in as an agent, not as the user (ADR-0005). It
runs without a person in front of it: as a process started by a
harness, in the CLI, and in scripted evaluation runs (ADR-0012). The
usual sign-in of Solid, Solid-OIDC, leads through a browser.

## Decision drivers

- Works without a person: CLI and scripted evaluation runs
- The access of one agent can be ended without touching the user or
  other agents
- Does not bind the design to one way of signing in
- Works on any Solid server, if possible

## Considered options

1. Client credentials: an id and a secret bound to the agent WebID
2. Sign-in in a browser once, then a stored refresh token

## Decision outcome

Chosen option: "Option 1", behind one sign-in module, so that Option 2
can be added later.

Rules:

- An agent signs in with client credentials: an id and a secret that
  the Solid server issued for the agent's WebID. It exchanges them for
  a short-lived access token and renews that token itself.
- The user creates the client credentials in the owner tool, signed
  in to their account (ADR-0009). An agent never sees the login of the
  account.
- Every agent WebID has its own client credentials. Deleting them on
  the Solid server ends that agent's access. (Amended by ADR-0085: if
  no other account of the server has linked the agent's WebID.)
- Sign-in lives in one module. The module hands out a connection that
  is signed in as a given WebID; nothing else knows how the token was
  obtained. Client credentials are its only implementation in the
  prototype. (ADR-0048 adds a rule: this connection follows no
  redirect.)

### Consequences

- Good: no browser, ever, for an agent; scripted runs work.
- Good: an agent needs no login of its own; credentials can be deleted
  per agent.
- Bad: client credentials are a feature of the Solid server, described
  for the Community Solid Server, and not something every Solid server
  offers. The prototype runs only against a server that has them. The
  sign-in module keeps that dependency in one place.
- Bad: the secret does not expire. Whoever copies it from the user's
  machine acts as the agent until the user deletes it. They cannot
  change access, since an agent holds no `acl:Control` (ADR-0005).

### Later steps

Switching to Option 2, a stored refresh token. Unchanged by it: the
WebIDs, group documents and ACLs, the tools and everything else in the
memory server. It would need:

1. A second implementation of the sign-in module: the Solid-OIDC
   sign-in in a browser, a local address that receives the answer, and
   a key pair for DPoP that the agent creates and keeps.
2. A way for the agent to identify itself as a client to the Solid
   server: a client identifier document or a registration.
3. A login of its own for the agent WebID at the Solid server.
4. Handling of expiry: a refresh token ends at some point. The tools
   then fail with a message that names the cause and asks the user to
   sign in again; nothing is read or written until then.
5. Storage for the refresh token and the DPoP key, under the same
   rules as for the secret.
6. For scripted evaluation runs, a valid sign-in before the run
   starts; a run cannot sign in by itself.

### Open points

- Where the credentials are stored on the user's machine, so that a
  session reaches only those of its own agents. Never in the
  repository (settled: ADR-0023).
- How a web version of the owner tool hands credentials to the machine
  an agent runs on (#65).

### Not verified

- Tested on the hosted Community Solid Server 7.1.9 (spikes in
  `spikes/css/`, #43): one account with two Pods, each with its own
  WebID, and sign-in with client credentials per WebID work. Sign-in
  with client credentials was checked locally on 7.3.0 in the
  toolchain spike (PR #66); one account with two Pods was not re-run
  on 7.3.0 (#70).
- Tested locally on 7.3.0 (spike 7, specification 1.3): the WebID
  document of an agent can live at a path inside the same Pod as the
  person's, linked to the person's account, when the server's
  configuration uses `storage/location/pod.json`. On the hosted server
  (spike 8, 2026-11-23 and 2026-11-24): such a document is linked to the account
  without a registration token, as with `pod.json`, and a second
  account is refused that WebID and gets no token for it (spike 8,
  2026-11-26, 6 of 6). Not tested there: client credentials for the
  agent and its sign-in (#70).
- Tested locally on 7.3.0 (spike 7): deleting client credentials
  refuses new sign-ins at once; an access token issued before stays
  valid until it expires, 600 seconds on CSS 7.3.0. See Limits.
- Measured on CSS 7.3.0 with `@inrupt/solid-client-authn-node` 5.0.3
  (PR #131): the library does not renew a client-credentials token,
  since the server sends no refresh token; from about 595 seconds, when
  its timer marks the session expired, its fetch sends no token at
  all. The sign-in module therefore signs in again before sending,
  and when a request gets 401 from its own servers (specification 1.3, "Signing in as an
  agent"). Sessions longer than 660 seconds, with several renewals in
  a row, were not measured.

### Limits

- "Deleting them on the Solid server ends that agent's access" takes
  effect for new sign-ins at once and for a token already issued only
  when it expires: up to 600 seconds on CSS 7.3.0 (spike 7). Ending an
  agent's access therefore takes up to ten minutes.

## Pros and cons of the options

### Option 1: Client credentials

- Good: no browser; the agent needs no login; credentials per agent.
- Bad: depends on a feature of the Solid server; a secret without
  expiry on the user's machine.

### Option 2: Browser sign-in with a stored refresh token

- Good: the standard Solid-OIDC way; works on every Solid server that
  follows the specification.
- Bad: the agent WebID needs a login of its own; the refresh token
  ends, and tools then fail in the middle of work until the user signs
  in again; scripted evaluation runs become fragile.

## Links

- Issue #31; related #12 (Solid server), #25 (owner tool)
- Amended by ADR-0085 (credentials for a WebID in another account)
- ADR-0005 (agents), ADR-0009 (owner tool creates credentials),
  ADR-0012 (CLI and evaluation runs)
- Solid-OIDC: https://solidproject.org/TR/oidc
