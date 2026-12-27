---
summary: The person signs in to the owner commands of the CLI with client credentials issued for their own WebID, created by the CLI with the account's password once (or by hand on the account page), kept in the operating system's keychain (never in a file) and never read by the memory server; sign-in through a browser (Solid-OIDC with a local redirect, no lasting secret) is the cleaner solution, described in full as a later step.
read_when:
  - Implementing sign-in of the owner commands of the CLI.
  - Creating, storing or deleting the person's own credentials.
  - Building the web app or the local app of the owner tool, or browser sign-in.
---

# 0031. Owner sign-in from the command line

- Status: accepted, amended by ADR-0085
- Date: 2026-11-21
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #64

## Context and problem statement

ADR-0028 makes the command line a full interface: every action of the
owner tool (ADR-0009) runs from a terminal, signed in as the person,
not as an agent. ADR-0008 decides sign-in for agents only. The person's
WebID holds `acl:Control` on their Pod: whoever signs in as the person
can read everything, change who reads what and delete data. ADR-0023
keeps agent secrets in a plain file, accepted because a copied agent
secret cannot change access; that reason does not hold for the
person's secret. The owner commands are needed in M3 (2026-11-27).

## Decision drivers

- The person's credentials can change access; they must be better
  protected than an agent's
- Works on Community Solid Server 7.3.0 (ADR-0021)
- Scripted runs and the evaluation need owner actions without a person
  present (setting up test users, topics and grants)
- Effort before M3
- The memory server never holds the person's credentials (ADR-0009)

## Considered options

How the person signs in:

1. Client credentials for the person's own WebID
2. Sign-in through a browser opened from the terminal (Solid-OIDC with
   a local redirect), token kept for the session only
3. Sign-in through a browser once, then a stored refresh token
4. The email and password of the Solid account, entered in the CLI

Where the client credentials of Option 1 lie:

a. A file, as for agents (ADR-0023)
b. The operating system's keychain
c. Nowhere: asked for in every session and kept in memory

How the client credentials of Option 1 are created:

i. By hand on the account page of the Solid server, then entered in
   the CLI
ii. By the CLI, with the account's email and password once, as for
    agents (specification 1.3)
iii. Both: ii by default, i as the alternative

How the stored secret is protected beyond the keychain, after the
measurement of 2026-11-23 (Not verified):

α. Accept the limit and document it
β. As α, and the command that signs the person out can also revoke
   the credentials on the Solid server
γ. An executable of our own for the CLI, so that macOS binds the entry
   to it instead of to Node.js
δ. Sign-in through a browser (Option 2) already in the prototype

## Decision outcome

Chosen options: "Option 1" with "Option b", "Option iii" and "Option β".
Option 1
reuses the sign-in module of ADR-0008, needs no browser flow before M3
and lets scripted runs perform owner actions. Option b keeps the most
powerful secret of the system encrypted at rest, at the cost of one
native dependency that ADR-0023 already chose for its later step.
Option iii (Lukas, 2026-11-23, from the review of PR #81) spares the
person the account page, using the step that creating an agent already
has, and keeps the manual way for whoever does not type the password
into the CLI. Option β (Lukas, 2026-11-23, after Amelia's measurement
in the review of PR #81) states the limit openly and gives the secret
a lifetime, without a browser flow before M3.

Sign-in:

- The person signs in to the owner commands with client credentials
  issued by the Solid server for their own WebID.
- By default the CLI command that signs the person in creates them: it
  asks for the account's email and password once, signs in to the
  account, creates client credentials for the person's WebID through
  the account interface of the Community Solid Server, as it does for
  an agent (specification 1.3), stores them and forgets the password.
- Alternatively the person creates them on the account page of the
  Solid server, and the same command takes the id and the secret and
  stores them.
- Password and secret are read from a hidden prompt or from standard
  input, never from a command-line argument, which would end up in the
  shell history.
- Sign-in goes through the sign-in module of ADR-0008, which hands out
  a connection signed in as the person's WebID.

Storage:

- The id and the secret lie in the operating system's keychain (macOS
  Keychain, Windows Credential Manager, the Secret Service on Linux),
  reached through `@napi-rs/keyring`, under one entry per WebID. On
  macOS the entry is limited to Node.js programs: every Node.js script
  of the user reads it without a prompt, other programs have to ask
  the user (measured on 2026-11-23, Not verified).
- They never lie in a file. Where no keychain is available (CI, Linux
  without a Secret Service, for example a server reached over SSH),
  the CLI refuses to store them and says why. The person then cannot
  use the owner commands with their real account on that machine
  until browser sign-in is built (Later steps, 1), which needs no
  keychain and so works on every operating system.
- Scripted runs and the evaluation sign in as the test accounts whose
  credentials lie in the environment file of the repository (ADR-0021,
  ADR-0023); the CLI reads them from there and never stores them. A
  person's real credentials are never put there.
- The secret never appears in a log, an error message or a tool
  result.
- Only the owner commands of the CLI read the entry. The memory server
  reads only its own agent's file (ADR-0023) and has no way to name the
  entry.
- The CLI command that signs the person out deletes the entry. On
  request it also deletes the credentials on the Solid server, asking
  for the account's password once; that ends their use everywhere,
  also for a copy taken from the keychain. With the default way of
  creating them, credentials then live from one sign-in to the next
  revocation.

### Consequences

- Good: no browser flow to build before M3; one sign-in module for
  agents and person.
- Good: by default no step on the account page: one command creates
  the person's credentials and signs them in.
- Good: the secret with full control of the Pod is encrypted at rest,
  not in backups of the configuration folder, and on macOS not
  readable by programs other than Node.js without the user's
  consent.
- Good: scripted runs and the evaluation work through the test
  accounts, without a person and without a keychain.
- Good: the memory server cannot reach the person's credentials, so a
  misled model still cannot change access through its tools (ADR-0009).
- Good: a secret taken from the keychain stops working once the person
  revokes the credentials on signing out.
- Bad: the secret does not expire. Whoever gets it out of the keychain
  can read every item, grant access to anyone and delete data until
  the person deletes the credentials on the Solid server. (Amended by
  ADR-0085: on some servers also after that, with credentials made in
  another account.)
- Bad: revoking helps only if the person signs out with it, and it
  asks for the account's password each time.
- Bad: a native dependency (prebuilt, nothing is compiled) and three
  platforms to test; the agents' secrets and the person's lie in two
  different places.
- Bad: on a machine without a keychain the person cannot use the owner
  commands with their real account.
- Bad: by default the CLI handles the account's password once at
  sign-in, in memory for that procedure only; whoever does not want
  that creates the credentials by hand on the account page, a step
  more.
- Bad: the default way uses the account interface of the Community
  Solid Server, not of Solid; on another server only the manual way
  works.
- Bad: creating an agent still needs the account's password
  (ADR-0008: the owner tool creates agent credentials "signed in to
  their account"). The command line asks for it once per agent
  creation, keeps it in memory for that procedure and never stores it
  (specification 1.3). Option 4 is rejected as the way the person
  signs in, where it would be stored or asked for on every command;
  for two rare, interactive actions, creating the person's credentials
  and creating an agent, it is accepted.
- Bad: client credentials are a feature of the Community Solid Server
  (ADR-0008); a person whose Pod lies on another server cannot sign
  in this way.

### Limits

- On Linux the Secret Service hands an entry to every process of the
  user's session once the keyring is unlocked; on Windows the
  Credential Manager does the same for processes of the user. Only
  macOS limits the entry, and only to Node.js programs: any Node.js
  script that runs as the user reads it without a prompt. The keychain
  protects the secret at rest and in backups, not against a malicious
  process that runs as the user (on macOS, a Node.js one).
- Any program the person runs as their user can take the secret, on
  macOS any Node.js program. This includes a coding agent with a
  shell, such as the harness the memory server runs in (ADR-0012), and
  the install scripts of an npm package. That agents never change
  access (ADR-0009) holds for the memory server's tools, not for the
  shell of a harness on a machine where the person is signed in.
- Whoever has the test accounts' credentials from the environment file
  has full control of those test Pods; they hold no real data.

### Later steps

1. Sign-in through a browser (Option 2), the cleanest solution: no
   lasting secret exists at all. Condition: after the prototype, or
   when the web app of the owner tool is built, which needs the
   browser flow anyway (#65); at the latest before anyone but the two
   students uses the owner commands, for example once testers are
   invited through a public post. What it takes, so that only the sign-in
   module changes:
   1. A client identifier document for the CLI, published at a stable
      address (Solid-OIDC "Client Identifier"), naming the redirect
      address `http://localhost:<port>/callback`, or a dynamic
      registration where the identity provider offers it.
   2. A key pair for DPoP, created per session and kept in memory
      only; every request to the Pod carries a DPoP proof made with it.
   3. The flow: the CLI starts a server on `localhost` on a free port,
      opens the person's browser at their identity provider with an
      authorization request (PKCE, a random `state`), receives the
      code at the redirect address, checks `state`, exchanges the code
      for an access token and an ID token bound to the DPoP key, and
      stops the server.
   4. The token lives in memory for one terminal session; nothing that
      lasts lies on disk, so there is nothing to copy. Every sign-in
      is visible to the person and protected by what their identity
      provider demands (password, second factor).
   5. When the token expires, owner commands stop with a message that
      asks the person to sign in again; nothing is written until then.
   6. Scripted runs keep using the test accounts (client
      credentials), since a browser flow needs a person.
   7. Tests: the flow against the Community Solid Server 7.3.0 in
      memory, with a browser driven by the test; a refusal at the
      identity provider; a wrong `state`; an expired token.
   It works on every Solid server that follows Solid-OIDC, and it
   removes Option 1 for the person; the keychain entry is then
   deleted. Since nothing is stored, it also works on every operating
   system, including machines without a keychain, where the person
   cannot use the owner commands until then. On a machine without a
   browser of its own, such as a server reached over SSH, the redirect
   address lies on that machine: the person opens the sign-in link in
   the browser of their own computer and forwards the port over SSH
   (`ssh -L <port>:localhost:<port>`).
2. The agents' files move into the keychain as described in ADR-0023
   (Later steps); this ADR does not change that step or its
   condition.

### Not verified

- Checked on Community Solid Server 7.3.0 in memory (spike 7, PR
  #82): it issues client credentials for a person's WebID that holds
  `acl:Control`, and a connection signed in with them writes the ACLs
  of `agents/` and `memory/`. On the hosted server (spike 8,
  2026-11-23 and 2026-11-24): client credentials for a person's WebID, created on the
  account page, sign in and write into that person's Pod; writing ACLs
  was not checked there (#70).
- Measured on macOS on 2026-11-23 with `@napi-rs/keyring` 2.1.2 (a
  dummy entry, deleted again): another Node.js script reads the entry
  without a prompt, also under another Node.js version; another
  program (`security find-generic-password`) waits for the user's
  consent. Not checked: Linux with a Secret Service; checked when the
  person's sign-in is built (#109).
- Health of `@napi-rs/keyring`, checked on npm on 2026-11-23: version
  2.1.2 of 2026-10-19, MIT.
- The Windows path: built but not tested, as in ADR-0023.

## Pros and cons of the options

### Option 1: Client credentials for the person's own WebID

- Good: no browser; reuses ADR-0008; unattended owner actions for
  scripted runs.
- Bad: a secret with full control that does not expire; created by
  hand; depends on a feature of the Solid server.

### Option 2: Browser sign-in per session

- Good: the standard Solid-OIDC way; works on every conforming Solid
  server; nothing lasting on disk; the identity provider's protection
  (second factor) applies; the cleanest solution.
- Bad: a local redirect server, a client identifier and DPoP to build
  before M3; no owner actions without a person present, so scripted
  runs and the evaluation need the test accounts.

### Option 3: Browser once, then a stored refresh token

- Good: a browser only for the first sign-in; works on every
  conforming Solid server.
- Bad: the full browser flow of Option 2 still has to be built, and a
  long-lived secret (the refresh token and the DPoP key) is stored as
  in Option 1; the token ends at some point and owner commands then
  fail until the person signs in again; how the Community Solid Server
  7.3.0 handles refresh was not tested.

### Option 4: Account email and password in the CLI

- Good: no credentials to create by hand; the CLI could create the
  person's and the agents' client credentials itself.
- Bad: the CLI handles the account password, which can do more than
  any WebID: delete Pods, change the login, create further
  credentials. Storing it is far worse than storing client
  credentials; asking for it every time ends scripted runs. The
  account interface is specific to the Community Solid Server.

### Option a: A file, as for agents

- Good: no extra code and no dependency; the same mechanism as
  ADR-0023; works on every system.
- Bad: unencrypted on disk; every process of the user and every backup
  of the folder can read it. ADR-0023 accepts this for agents because
  their secret cannot change access; the person's can.

### Option b: The operating system's keychain

- Good: encrypted at rest; not in backups of the configuration folder;
  on macOS limited to Node.js programs; the established place for such a
  secret; the library was already chosen in ADR-0023.
- Bad: a native dependency and three platforms to test; no keychain in
  CI or on Linux without a Secret Service; on Linux and Windows other
  processes of the user can still read the entry.

Where no keychain is available, three behaviours were weighed:
refusing (chosen; the secret is never unencrypted anywhere, but the
owner commands cannot be used there with a real account until browser
sign-in exists); a file with a warning (works everywhere, but brings
back the unencrypted secret of Option a on exactly those machines, and
warnings are clicked away); and asking once per terminal session,
keeping the secret in memory (works everywhere and stores nothing, but
the secret is pasted per session and passes through the clipboard).

### Option c: Asked for in every session

- Good: nothing stored by us; no dependency.
- Bad: the secret is pasted again and again and passes through the
  clipboard; in practice it is kept in a password manager or a note,
  so it is stored after all, only elsewhere; scripted runs need the
  test accounts as with Option b.

### Option i: By hand on the account page

- Good: the CLI never sees the account's password.
- Bad: a manual step on a web page before the first command; id and
  secret are copied by hand and pass through the clipboard.

### Option ii: By the CLI, with the account's password once

- Good: one step; the same procedure as for agents (specification
  1.3); nothing is copied by hand.
- Bad: the CLI handles the account's password; it depends on the
  account interface of the Community Solid Server.

### Option iii: Both, the CLI by default

- Good: the convenience of ii, with i for other servers and for
  whoever does not type the password into the CLI.
- Bad: two ways to build and test; the manual one is needed anyway.

### Option α: Accept the limit

- Good: no effort; honest about what the keychain does.
- Bad: a taken secret works until the person deletes it on the
  server by hand.

### Option β: As α, and revoke on signing out

- Good: gives the secret a lifetime; little effort, since signing in
  already knows the account steps.
- Bad: helps only if the person signs out with it; one password
  prompt each time.

### Option γ: An executable of our own on macOS

- Good: restores the limit to our CLI on macOS.
- Bad: macOS only; every new build changes the executable and asks
  for consent again unless it is signed; Linux and Windows stay open.

### Option δ: Browser sign-in already in the prototype

- Good: removes the lasting secret on every system (Later steps, 1).
- Bad: about two to three days of work; does not fit before M3, so
  the risk stays until then anyway.

## Links

- Issue #64; related #65 (web app and local app), #70 (server checks)
- Amended by ADR-0085 (credentials for a WebID in another account)
- ADR-0008 (sign-in module, client credentials), ADR-0009 (owner tool,
  signed in as the person), ADR-0021 (Solid server and test accounts),
  ADR-0023 (agent credentials, `@napi-rs/keyring` as its later step),
  ADR-0028 (command line as a full interface)
- Solid-OIDC: https://solidproject.org/TR/oidc
- Community Solid Server, client credentials:
  https://communitysolidserver.github.io/CommunitySolidServer/latest/usage/client-credentials/
- `@napi-rs/keyring`: https://github.com/Brooooooklyn/keyring-node
