---
summary: Each agent's client credentials lie in a file of their own in the user's configuration folder, outside every repository and readable only by the user; the memory server is started with the agent's name and reads only that file; the operating system's keychain is the described alternative and a later step.
read_when:
  - Creating, storing, reading or deleting the credentials of an agent.
  - Starting the memory server for an agent.
  - Adding role agents, which makes the separation between sessions matter.
---

# 0023. Agent credentials in a file per agent

- Status: accepted
- Date: 2026-11-17
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #31

## Context and problem statement

An agent signs in with client credentials, an id and a secret that do
not expire (ADR-0008). Whoever holds them acts as the agent. ADR-0008
leaves open where they lie on the user's machine, so that a session
reaches only the credentials of its own agent. The memory server runs
locally (ADR-0022) and has to sign in without a person, also for
scripted runs.

## Decision drivers

- Never in a repository, a Pod or a log (`AGENTS.md`, ADR-0008)
- A session reaches only its own agent's credentials; this matters
  once there are role agents (ADR-0005)
- Works unattended, for scripted runs and the evaluation
- Works on macOS, Linux and Windows without native dependencies
- Effort before M3

## Considered options

1. A file per agent in the user's configuration folder
2. The operating system's keychain
3. The `env` block of the harness's MCP configuration
4. An encrypted file, unlocked with a passphrase per session
5. An encrypted file whose key lies in the operating system's store
6. A password manager's command line (for example 1Password or
   Bitwarden)
7. A secret management service (for example HashiCorp Vault)

## Decision outcome

Chosen option: "Option 1", because it works unattended on every
system without a native dependency, and keeps the secret out of every
folder that can be committed.

- Each agent's credentials lie in a file of their own in the user's
  configuration folder, outside every repository: for example
  `~/.config/knowledge-pods/agents/<agent>.json` on Linux and macOS,
  `%APPDATA%\knowledge-pods\agents\<agent>.json` on Windows.
- The file is readable and writable only by the user. On Linux and
  macOS its mode is 600. On Windows its access control list grants
  access to the current user only, with inherited permissions removed;
  the owner tool sets and the memory server reads the list through
  PowerShell (`Set-Acl`, `Get-Acl`), comparing security identifiers
  (SIDs), which do not depend on the language of the system.
  The owner tool sets this when it writes the file, which it does when
  it creates the credentials (ADR-0008, ADR-0009); it deletes the file
  when the agent is removed.
- The memory server is started with the name of its agent and reads
  only that agent's file. It never lists the folder.
- The memory server refuses to start if the file grants access to
  anyone but the user: on Linux and macOS if its mode allows group or
  others, on Windows if its access control list names another user or
  group.
- The secret is never written to a log, an error message or a tool
  result.
- Agent credentials are only ever in this file. The environment file
  of the repository holds the credentials of the test accounts used
  for scripted runs against the hosted test server (ADR-0021), never
  those of a real agent.

### Consequences

- Good: no native dependency, the same on every system, unattended
  runs work.
- Good: the secret is outside every repository; a committed MCP
  configuration contains the agent's name, not its secret.
- Bad: the secret lies unencrypted on disk. Any process that runs as
  the same user can read it, and so can a backup of the folder.
- Bad: that a session uses only its own agent's file is enforced by
  our code, not by the operating system. With one default agent in the
  prototype nothing is to be separated; with role agents a session
  could read another role's file if the memory server were changed or
  misled.
- Bad: the permission check differs per platform. Node.js reads a
  file's mode but not a Windows access control list; on Windows the
  check goes through PowerShell, which adds about half a second to the
  start and is one more path to build and test before M3.

### Limits

- On Windows an administrator can always take ownership of the file
  and read it; on Linux and macOS the root user can. The check keeps
  out other ordinary users, not the machine's administrators.

- Separation between the roles of one user is not enforced by the
  operating system. The separation by role that the Solid server
  enforces (ADR-0005, ADR-0006) holds only as long as a session does
  not read another role's file.

### Later steps

- Move the credentials to the operating system's keychain (Option 2)
  through `@napi-rs/keyring`, with the file as the fallback where no
  keychain runs (CI, Linux without a Secret Service). Condition: the
  core prototype is done, or role agents are built, whichever comes
  first. It encrypts the secret and replaces the per-platform
  permission checks with the system's own protection. Only the sign-in
  module (ADR-0008) changes.

### Not verified

- That the owner tool can set, and the memory server can read, a
  file's access control list through PowerShell from Node.js, compared
  by SIDs; checked when the sign-in module is built (#31).
- The Windows path as a whole: it is built in the prototype but not
  tested, since neither student has a Windows machine and CI runs on
  Linux. A Windows CI runner would test it.
- That Node.js reaches the macOS Keychain without a prompt in every
  unattended run once access was allowed; checked before the later
  step.

## Pros and cons of the options

### Option 1: A file per agent

- Good: simple; works on every system and unattended; no dependency.
- Bad: unencrypted at rest; any process of the same user can read it;
  separation between agents enforced by our code only.

### Option 2: The operating system's keychain

macOS Keychain, the Secret Service on Linux (GNOME Keyring, KWallet)
and the Windows Credential Manager, reached through a Node library.
`@napi-rs/keyring` (2.1.2, 2026-10, MIT) ships prebuilt binaries for
all three systems; `keytar` has had no release since 2022.

- Good: encrypted at rest; on macOS an entry can be limited to the
  program that created it, and other programs have to ask the user,
  which separates agents more strongly than a file.
- Good: the established place for secrets on a user's machine.
- Good: no permission check of our own on any platform.
- Bad: a native dependency (prebuilt, nothing is compiled) and three
  platforms to test; on Linux a Secret Service has to run, which is
  often missing on servers and in CI, so a fallback is needed.
- Bad: prompts can block an unattended run; a scripted run needs the
  keychain unlocked beforehand.
- Bad: every process signed in as the user can still reach entries
  that are not limited to one program; the separation depends on the
  platform.

### Option 3: The harness's MCP configuration

- Good: no code of ours; the harness passes the secret to the memory
  server as an environment variable.
- Bad: the secret lies in a configuration file that can sit in a
  project folder and be committed; every harness stores it
  differently; environment variables can reach child processes and
  crash reports.

### Option 4: An encrypted file with a passphrase

- Good: encrypted at rest without a native dependency.
- Bad: a passphrase per session, so no unattended runs, or a stored
  passphrase, which brings the problem back.

### Option 5: An encrypted file, key in the operating system's store

The file stays; it is encrypted with a key kept by the system: the
Keychain on macOS, DPAPI on Windows, the Secret Service on Linux.

- Good: encrypted at rest; the file can be backed up without exposing
  the secret.
- Bad: on Linux the key needs the same Secret Service as Option 2, so
  it does not solve that problem; it adds encryption code of our own
  on top of the store, two mechanisms instead of one.

### Option 6: A password manager's command line

- Good: strong protection; the secret follows the user across devices.
- Bad: depends on which product the user has, often a paid one; it has
  to be unlocked, so unattended runs need a session token kept
  somewhere, which brings the problem back.

### Option 7: A secret management service

- Good: auditing, rotation, central revocation.
- Bad: a service to run or pay for, reachable over the network; a
  central component the project avoids (ADR-0001); far beyond a
  prototype.

The check on Windows was considered in three forms: `icacls` (no
dependency, but its output uses localised names such as
`VORDEFINIERT\Administratoren` and is fragile to parse), PowerShell
comparing SIDs (chosen; robust, about half a second at start), and no
check, relying on the user profile folder that other ordinary users
cannot read by default (simplest, but no protection once someone
changed the folder's permissions).

Short-lived credentials instead of a secret that does not expire are
the alternative of ADR-0008 (a stored refresh token), not of this ADR.

## Links

- Issue #31; related #40 (runtime), #25 (owner tool)
- ADR-0005 (agents and roles), ADR-0006 (sharing per role), ADR-0008
  (client credentials), ADR-0009 (owner tool), ADR-0022 (agents run
  locally)
