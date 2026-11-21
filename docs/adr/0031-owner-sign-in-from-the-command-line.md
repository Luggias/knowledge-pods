---
summary: The person signs in to the owner commands of the CLI with client credentials issued for their own WebID, kept in a file of its own beside the agents' files and never read by the memory server; sign-in through a browser (Solid-OIDC with a local redirect) is the cleaner solution and a later step.
read_when:
  - Implementing sign-in of the owner commands of the CLI.
  - Creating, storing or deleting the person's own credentials.
  - Building the web app or the local app of the owner tool.
---

# 0031. Owner sign-in from the command line

- Status: proposed
- Date: 2026-11-21
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #64

## Context and problem statement

ADR-0028 makes the command line a full interface: every action of the
owner tool (ADR-0009) runs from a terminal, signed in as the person,
not as an agent. ADR-0008 decides sign-in for agents only. The person's
WebID holds `acl:Control` on their Pod: whoever signs in as the person
can read everything, change who reads what and delete data. The owner
commands are needed in M3 (2026-11-27).

## Decision drivers

- The person's credentials can change access; they must be at least as
  well protected as an agent's
- Works on Community Solid Server 7.3.0 (ADR-0021)
- Scripted runs and the evaluation need owner actions without a person
  present (setting up test users, topics and grants)
- Effort before M3
- The memory server never holds the person's credentials (ADR-0009)

## Considered options

1. Client credentials for the person's own WebID, stored like an
   agent's (ADR-0023)
2. Sign-in through a browser opened from the terminal (Solid-OIDC with
   a local redirect), token kept for the session only
3. Sign-in through a browser once, then a stored refresh token
4. The email and password of the Solid account, entered in the CLI

## Decision outcome

Chosen option: "Option 1", because it reuses the sign-in module of
ADR-0008 and the storage of ADR-0023, needs no browser flow before M3,
and lets scripted runs perform owner actions.

- The person signs in to the owner commands with client credentials
  issued by the Solid server for their own WebID. They create them
  once on the account page of the Solid server.
- A CLI command takes the id and the secret and stores them. The
  secret is read from a hidden prompt or from standard input, never
  from a command-line argument, which would end up in the shell
  history.
- The credentials lie in a file of their own in the user's
  configuration folder, for example
  `~/.config/knowledge-pods/owner.json`, outside the folder of the
  agents. The rules of ADR-0023 for the file apply: readable only by
  the user, checked before use, the CLI refuses to sign in if anyone
  else may read it, the secret never in a log, an error message or a
  tool result.
- Only the owner commands of the CLI read this file. The memory
  server reads only its own agent's file (ADR-0023) and has no way to
  name the owner file.
- Sign-in goes through the sign-in module of ADR-0008, which hands out
  a connection signed in as the person's WebID.
- A CLI command deletes the file. Deleting the credentials on the
  Solid server ends their use everywhere.

### Consequences

- Good: no browser flow to build before M3; one sign-in module for
  agents and person.
- Good: scripted runs and the evaluation can set up topics and grants
  without a person present.
- Good: the memory server cannot reach the person's credentials, so a
  misled model still cannot change access (ADR-0009).
- Bad: a secret that does not expire and holds full control of the
  Pod lies unencrypted on disk. Any process running as the user, and
  any backup of the folder, can read it. Whoever copies it can read
  every item, grant access to anyone and delete data until the person
  deletes the credentials on the Solid server. This is worse than a
  copied agent secret, which cannot change access (ADR-0008).
- Bad: the person has to create the credentials by hand on the Solid
  server's account page; the CLI cannot create them without the
  account's password (Option 4).
- Bad: client credentials are a feature of the Community Solid Server
  (ADR-0008); a person whose Pod lies on another server cannot sign
  in this way.

### Limits

- Nothing on the machine separates the owner file from a process that
  runs as the user. The separation from the memory server is enforced
  by our code, not by the operating system.

### Later steps

The cleanest solution is Option 2. It is described here in full so
that switching to it changes only the sign-in module.

1. Sign-in through a browser (Option 2). The CLI starts a small
   server on `localhost`, opens the person's browser at their identity
   provider, and receives the answer at the local address. It creates
   a key pair for DPoP and keeps the access token and the key in
   memory only, for one session. Nothing that lasts lies on disk, so
   there is nothing to copy; every sign-in is visible to the person
   and protected by whatever their identity provider demands (password,
   second factor). It works on every Solid server that follows
   Solid-OIDC. It needs: a client identifier document for the CLI or a
   registration, the local redirect server, the DPoP handling, and a
   valid sign-in before every scripted run, which ends unattended owner
   actions. Condition: after the prototype, or when the web app of the
   owner tool is built, which needs the browser flow anyway (#65).
2. Move the owner file into the operating system's keychain, together
   with the agents' files (ADR-0023, Later steps). Condition: as in
   ADR-0023; the owner file goes first, since it holds more power.

### Not verified

- That the Community Solid Server 7.3.0 issues client credentials for
  a person's WebID that holds `acl:Control`, and that a connection
  signed in with them can write ACLs. Tested so far only for agent
  WebIDs (#70).

## Pros and cons of the options

### Option 1: Client credentials for the person's own WebID

- Good: no browser; reuses ADR-0008 and ADR-0023; unattended owner
  actions for scripted runs.
- Bad: a secret with full control that does not expire, unencrypted
  on disk; created by hand; depends on a feature of the Solid server.

### Option 2: Browser sign-in per session

- Good: the standard Solid-OIDC way; works on every conforming Solid
  server; nothing lasting on disk; the identity provider's protection
  (second factor) applies; the cleanest solution.
- Bad: a local redirect server, a client identifier and DPoP to build
  before M3; no owner actions without a person present, so scripted
  runs and the evaluation need a workaround.

### Option 3: Browser once, then a stored refresh token

- Good: a browser only for the first sign-in; works on every
  conforming Solid server.
- Bad: the full browser flow of Option 2 still has to be built, and a
  long-lived secret (the refresh token and the DPoP key) lies on disk
  as in Option 1; the token ends at some point and owner commands then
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

## Links

- Issue #64; related #65 (web app and local app), #70 (server checks)
- ADR-0008 (sign-in module, client credentials), ADR-0009 (owner tool,
  signed in as the person), ADR-0021 (Solid server), ADR-0023 (file
  per agent), ADR-0028 (command line as a full interface)
- Solid-OIDC: https://solidproject.org/TR/oidc
- Community Solid Server, client credentials:
  https://communitysolidserver.github.io/CommunitySolidServer/latest/usage/client-credentials/
