---
summary: The command line kp (alias knowledge-pods) - every owner action as a noun-verb command signed in as the person, the memory commands signed in as an agent, interactive decisions with explicit per-item commands for scripts and no blanket option (one answer may release all items the review lists), text output with --json in the form of the MCP results, exit codes and errors.
read_when:
  - Implementing the cli package or an owner-tool function (tasks 2.0, 3.4, 4.1 to 4.3).
  - Adding, renaming or changing a command, a flag or an exit code.
  - Scripting a test, the evaluation or the end-to-end run (task 4.5).
---

# Owner tool commands

Specification 1.5 of the plan. It defines the command line
within the ADRs below and decides nothing of its own
(`docs/agents/documentation.md`).

Rests on: ADR-0002 (topics), ADR-0003 (groups), ADR-0006 (sharing per
role), ADR-0007 (contacts, role views), ADR-0009 (owner tool, the
run), ADR-0014 (review before the first reader), ADR-0015
(confirmation), ADR-0016 (withdraw, delete), ADR-0024 (`privacy.md`),
ADR-0028 (one full command line), ADR-0029 (procedural items entered
by hand), ADR-0031 (the person's sign-in), ADR-0032 (no secret check
on an item entered by hand), ADR-0035 (paths), ADR-0039 (settings and start values), ADR-0041
(removing and renaming a topic), ADR-0042 (unfinished changes that
give access), ADR-0044 (the reading groups in the list of shared
topics, required and unique group names), ADR-0045 (an item without a
topic), ADR-0046 (`aboutOtherPerson`, an optional `subject`), ADR-0054 (a
sharing record for individual grants), all accepted; ADR-0055 (the
Pods of others in a source list), accepted 2026-12-05; and ADR-0062
(the chat's start values), ADR-0063 (`kp app`, and what a command does
in the app, where it has no terminal), ADR-0066 (`speech.endpoint`)
and ADR-0070 (`kp item edit`, which amends ADR-0016), accepted
2026-12-14; and ADR-0077 (a second look owed is marked in the sharing
record, which amends ADR-0054), accepted 2026-12-19; and ADR-0078
(group grants in the sharing record, and the entries of the list of
shared topics written from the record; it amends ADR-0009, ADR-0042,
ADR-0054 and ADR-0057), accepted 2026-12-19; and ADR-0084 (an item can
replace several; what `kp item delete` and `kp item move` do with the
items it names; it amends ADR-0011, ADR-0016, ADR-0041, ADR-0047
and ADR-0070), accepted 2026-12-26; and ADR-0086 (an agent that may
still be in use is not removed by Return; it amends ADR-0009),
accepted 2026-12-21; and ADR-0087 (contact grants and the address book
say whose an agent is; it amends ADR-0003 and ADR-0006), accepted
2027-01-02.

Proposed, not accepted: ADR-0073 (`kp contact add` writes the handle
into the source list). Every row and sentence that rests on it says
that it is proposed, and holds only once it is accepted.

Choices made while drafting (Lukas, 2026-11-22): the command is `kp`
with the alias `knowledge-pods`; commands are noun then verb; owner
decisions are interactive, and scripts name every item with its own
command, with no option that releases everything at once; output is
text, and `--json` gives the form of the MCP results of specification
1.4. Choices made while drafting task 4.1 (Lukas, 2026-11-28): a topic
whose entry is "readers not known" stays so until task 5.1; a changed
default agent is reported, not an error, and the owner confirms
removing the old one (preselected) or replacing it (ADR-0009; the
exceptions of ADR-0086 are in "A changed default agent").

The functions behind every command live in the libraries (ADR-0027,
ADR-0028); the command line only reads arguments, prompts and prints.

## Global rules

- Owner commands run signed in as the person (ADR-0031); the
  memory commands as an agent (specification 1.3). No owner command is
  reachable through MCP (ADR-0009). A harness with a shell can still
  run every owner command with the person's credentials from the
  keychain (ADR-0031, Limits); the command line does not tell such a
  run apart.
- Text that may hold item content (`kp item add`, `kp remember`) is
  read from standard input when it is given as `-`, which is the form
  to use: an argument lands in the shell history and in the process
  list. An argument still works, and the command then warns, on
  standard error, that the text may be in the shell history; the same
  warning applies to `--tag`. The question of `remember` and
  `promote`, with the readers of ADR-0044, goes to standard error
  only, never into `--json` output (ADR-0044, invariant 2).
- `--json` prints one JSON object on standard output and nothing else;
  prompts and progress go to standard error. `--help` is the one
  exception: it prints the help on standard output, also with
  `--json`.
- An owner command that needs a decision and runs without a terminal
  (standard input is not a TTY) prompts nothing: it exits with code 2
  and names the per-item commands that make the decision. The memory
  commands do not: without a terminal they behave as the MCP tools
  without elicitation (specification 1.4), exit 0, leave the items
  waiting and name no owner command.
- Every command that changes groups, members, readers, contacts or
  agents runs the owner tool's comparison of ADR-0009 first and
  reports what it corrected; `kp sync` runs it alone.
- A change that is not in effect everywhere yet (ADR-0009) exits with
  code 3 and says what is missing, for example "removal of amelia from
  team not in effect in 2 of 5 topics".
- When the comparison finds an unfinished change that would add a
  reader through a group, it asks before completing it, one change at
  a time (ADR-0042): yes completes it, no takes it back out of the
  group document. It does not ask while a topic of the addition has a
  pending rename ("Adding a member", below). Without a terminal it
  exits 2 and names the commands:
  running the command that made the change again completes it, the
  opposite command (`kp group member remove`) takes it back. An
  individual reader's grant `adding` asks nothing: it is reported, and
  only `kp share add` completes it ("Sharing", below; ADR-0054); so does
  a group grant `adding` whose topic's ACL has no block of the group
  yet, completed only by `kp share add --group` ("How an entry is kept,
  for groups"; ADR-0078). Removals are completed without asking.
- With `--json`, a command that fails (exit 1 or 2) prints
  `{"error":{"code":"<code>","message":"<text>"}}`, with further fields
  where the error table names them (`items` for `decision-needed`, or
  `topic` and `readers` for `kp item edit`; for `kp share add`, also
  `stayReleased`, and `notKeptPrivate` on a stop that leaves keep
  private answers of a second look not moved, of `kp share add`,
  `kp share remove`, `kp share cancel` and `kp topic remove`;
  specification 1.5, "A review that stopped", which rests on ADR-0077).
  `code` is the one in the error table. A command that is done in part
  (exit 3) prints its result with `notInEffect`, the changes still
  missing. These are the command line's own forms; the MCP tools have
  theirs (specification 1.4).
- Start values (the owner's WebID and Pod) come from the local
  configuration file, overridden by environment variables (ADR-0039); a missing one is an error that names it.

Exit codes:

| Code | Meaning |
|---|---|
| 0 | Done |
| 1 | Failed; nothing or only part changed, and the output says which |
| 2 | Usage: unknown command, invalid argument, or a decision needed without a terminal |
| 3 | Done in part; the rest is completed on the next run (ADR-0009) |

## Sign-in and setup

| Command | Does |
|---|---|
| `kp setup [--json]` | The first start in one command: the person's sign-in, the setup of the Pod and the default agent, with the account's email and password asked at most once (below) |
| `kp owner login [--manual]` | Signs the person in and stores the credentials in the keychain (ADR-0031). By default it creates them with the account's email and password, asked once (below); with `--manual` it asks for the id and secret of credentials the person created on the account page (the secret hidden, or both from standard input), naming the server they go to, and signs in with them before it stores them. Both ways need the `pod` start value, for the check of step 6 |
| `kp owner logout [--revoke]` | Deletes the keychain entry. With `--revoke` it first deletes the credentials on the Solid server (`DELETE` on `resource`, signed in to the account with its email and password, asked once), so that a copy taken from the keychain stops working (ADR-0031, Option β) |
| `kp config show` | Prints every start value and where it comes from: the file, a variable, or missing (ADR-0039) |
| `kp config set <key> <value>` | Writes a start value into the local configuration file |
| `kp init` | Sets up the Pod in the layout of specification 1.2: app folder, `memory/`, `settings/`, `agents/` and their ACLs, the default topics (ADR-0025), an empty list of shared topics, the `privacy.md` template, the preferences document with the defaults (ADR-0039). Running it again changes nothing that exists (task 2.0) |

`kp setup` (task 2.0d, #165; ADR-0005 sets the default agent up with
the Pod; Lukas, 2026-11-28) runs three steps, each as the command of
the same name does it:

1. The person's sign-in, as `kp owner login`, unless the keychain
   entry for the WebID signs in and passes the check of its step 6;
   then nothing is asked or created.
2. The setup of the Pod, as `kp init`; what exists stays unchanged.
3. The default agent, as `kp agent add --default`, unless its
   credentials file signs in and reads `memory/`.

The account's email and password are asked at most once: the first
step that needs the account signs in to it, and that one account
session serves every later step and ends with the command, also when
it stops with an error; a process that is killed leaves the session to
run out on the server. Step 1 signs in anew only where that can help:
no keychain entry, a broken one, or credentials the server refuses or
that name another WebID. A server that does not answer, a clock that
is off, or a Pod check that fails stops the run with its error, and
the message names `kp setup` as the command to run again (and `kp
owner login` first, should the Solid server have moved); so does a
setup of the Pod that stopped.
Since every step finds what is done and leaves it, a stop in any step
is completed by running `kp setup` again, and a second run on a set-up
machine asks for nothing. Except where the agent does not read
`memory/` although its credentials file signs in: its file was written
but its rights were not entered yet (specification 1.3, steps 7 and
8), its `#agents` block differs from specification 1.2
(`agent-rights-failed`), or the check of step 10 failed
(`agent-check-failed`). Then every run creates its credentials anew,
with the account's password, and deletes the set of the old file,
until the cause is fixed. A credentials file of another agent, as after
a change of the start value `pod`, is replaced, and the owner tool says
so in one sentence that names that agent's WebID; it does not delete
that file's set (specification 1.3). On a second machine the same
command signs in, finds the Pod set up and creates this machine's own
agent set (specification 1.3, step 6). The three commands stay for
repairs; `kp owner login --manual` is the way without the account's
password.

The default way of `kp owner login` (ADR-0031, Option iii), with the
account steps of specification 1.3:

1. Ask for the account's email, shown as it is typed, and its password
   with a hidden prompt (or read both from standard input); keep them in
   memory for this procedure only, never store or log them.
2. Sign in to the account (step 4 of "Creating an agent" in
   specification 1.3). The account interface lies at `<issuer>.account/`,
   with the issuer read from `solid:oidcIssuer` in the person's profile
   (specification 1.3). The person's WebID is the account's own and is
   already linked, so step 5 there is not needed.
3. Take this machine's name from the start value `machine` (below); on
   the first login, choose a random UUID and write it there. List the
   client credentials of the account and delete every set named
   `knowledge-pods owner <machine>`: the set of an earlier login on this
   machine, or one left over from a run that stopped. Sets of other
   machines are never touched, so a second device keeps working
   (ADR-0009).
4. Create client credentials named `knowledge-pods owner <machine>` for
   the person's WebID (step 6 there).
5. Store `webId`, `issuer`, `id`, `secret` and `resource` in the
   keychain entry for the WebID. If this fails, delete the set of step
   4 before stopping.
6. Sign in once with them and check, as the person, that the `pod`
   start value names the person's own Pod: a `HEAD` on it answers 200,
   names it a storage (`Link: <http://www.w3.org/ns/pim/space#Storage>;
   rel="type"`, Solid Protocol) and grants the person `control` in
   `WAC-Allow` (Web Access Control). So a wrong Pod shows at once, not
   at `kp init`: `pod-not-found`, `pod-not-root` (a folder inside a
   Pod), `pod-not-yours`. A server that sends no `WAC-Allow` is judged
   by the first two. The headers are read as their grammars allow (RFC
   8288 for `Link`). The sign-in of step 5 stays stored when the check
   fails, and the message says so. The server sets all three signals,
   so the check catches mistakes on an honest server, not a server that
   lies.

Start values (ADR-0039). The file is
`~/.config/knowledge-pods/config.json` (`%APPDATA%\knowledge-pods\config.json`
on Windows), a JSON object with the keys below; each variable overrides
its key. The memory server reads the same file (specification 1.4).

| Key | Variable | Value | Needed by |
|---|---|---|---|
| `webid` | `KP_WEBID` | The owner's WebID | Every command |
| `pod` | `KP_POD` | The Pod's root, whose app folder is used | Every command |
| `agent` | `KP_AGENT` | Local name of the agent; default `default`. A memory server gets it from the harness's MCP configuration (ADR-0023) | Memory server, memory commands |
| `classification.endpoint` | `KP_CLASSIFICATION_ENDPOINT` | Base URL of the classification, an OpenAI-compatible API (ADR-0013, ADR-0026); the documented setup is Ollama on this machine, `http://localhost:11434/v1` (ADR-0056) | Memory server, `kp remember`, `kp promote` |
| `classification.model` | `KP_CLASSIFICATION_MODEL` | Name of the model; the documented one is `qwen3:14b` (ADR-0056) | As above |
| `machine` | (none) | A random UUID naming this machine's owner credentials and agent credentials on the server (specification 1.3, step 6); written by the first `kp owner login` or `kp agent add`, kept after `logout` | `kp owner login`, `logout --revoke`, `kp agent add` |
| (none) | `KP_CLASSIFICATION_KEY` | The key of the classification; a variable only, never in the file (ADR-0013) | As above |
| `chat.endpoint` (ADR-0062) | `KP_CHAT_ENDPOINT` | Base URL of the chat's model, an OpenAI-compatible API with tool calling (ADR-0062); the documented setup is `http://localhost:11434/v1` | `kp app` (specification of the app) |
| `chat.model` (ADR-0062) | `KP_CHAT_MODEL` | Name of the chat's model; the documented one is `qwen3:14b` (ADR-0062) | As above |
| (none) | `KP_CHAT_KEY` (ADR-0062) | The key of the chat's model; a variable only, never in the file (ADR-0062) | As above |
| `speech.endpoint` (ADR-0066) | `KP_SPEECH_ENDPOINT` | Base URL of the speech recognizer (ADR-0066); the documented setup is whisper.cpp's server on this machine, `http://127.0.0.1:8178` | `kp app` (specification of the app) |

`kp config set` refuses any key not in this table.

- A variable set to nothing counts as not set, so the key of the file
  applies, as MCP configurations often leave a variable empty.
- `pod` is an `https` address, or `http` only on this machine
  (`localhost`, `127.0.0.1`, `[::1]`), as for the issuer of a
  credentials file (specification 1.3): memory and tokens travel to
  it. It holds no user, password, query or fragment, not even an empty
  one (a bare `?` or `#`).
- The folder of the file and of the credentials files must be an
  absolute path (the home folder, or `APPDATA` on Windows); otherwise
  nothing is read, so that a harness started in another folder, such as
  a cloned repository, never reads a file from there. The home folder
  is that of the user account, not the `HOME` variable, for the
  commands and the memory server alike, so that both read the same file
  and a variable in a project's MCP configuration cannot point them at
  another.

These three rules: Lukas, 2026-11-27, from the review of the memory
server.

Every reader of these values, the commands and the memory server,
uses `webid`, `pod` and `classification.endpoint` as the URL parser
writes them (WHATWG URL), the form `kp init` and `kp config set` write
into the Pod's preferences,
before the value is compared, stored or shown: a host in capitals or a
default port names the same address; spaces and control characters at
either end, and a tab or a line break anywhere, are removed; another
control or direction character is percent-encoded in the path and the
fragment, and makes the value unusable in the host. A `webid` with a
user name or a password cannot be used either.

`kp config set classification.endpoint` and `classification.model`
write the value both into the local file and into the preferences
document in the Pod, signed in as the person, since the memory server
holds every item back while the two differ (ADR-0039). A
variable that overrides one of them on a machine has the same effect
there until the owner sets the same value with `kp config set`.
The memory server compares the two only when it starts
(specification 1.4, "User settings"), so after a write of either key
the command says on standard error, also with `--json`: "Restart the
memory server in your harness so that it uses the new value."; while
a variable overrides the key it says instead: "Unset <variable>, then
restart the memory server in your harness so that it uses the new
value." **Assumption** (agent, task 5.2, to confirm): the wording.
`kp config set classification.endpoint` with an address not on this
machine says that what the classification is given will be sent there
(ADR-0056). **Assumption** (agent, to confirm): it says so on
standard error, also with `--json`, and the write goes on.

## Agents (specification 1.3)

| Command | Does |
|---|---|
| `kp agent add --default` | Creates the default agent |
| `kp agent add <name>` | Creates a role agent with the local name `<name>`; asks for the account login once (specification 1.3) |
| `kp agent list` | Agents with local name, WebID and whether their credentials file is valid. In the app (ADR-0063), which reads no credentials file, the last is whether the memory server signed in as the agent (specification of the app) |
| `kp agent remove <name>` | Removes a role agent (specification 1.3); the default agent can only be replaced. Not built yet: it comes with the role agents (#162) |
| `kp agent replace-default` | For a lost machine: deletes the default agent's credentials on every machine and creates new ones on this one; the agent keeps its address (specification 1.3, "Replacing the default agent"). Asks for the account login once. With `--json` `{webId, deletedCredentials}`, the number of sets deleted |

## Topics and `privacy.md`

| Command | Does |
|---|---|
| `kp topic list` | Topics with label, readers (people and groups) and number of items |
| `kp topic add <id> [--label <text>]` | Adds a topic (identifier rules of specification 1.2) |
| `kp topic rename <old> <new>` | Renames in the seven steps of ADR-0041: records the rename as pending (`kp:renamedTo`, specification 1.2) and, if the topic has readers or a review not finished (below), enters the new name with its entry (the readers of ADR-0044) in the list of shared topics; a topic without either stays off the list. Then a new container with the same readers; every item copied with its identifier, content and release state, only `topic` rewritten to the new name; every item in `/memory/private/` that names the old topic rewritten too; grant directories brought in line; the copied items deleted, then the old container; last, the old name and the pending record removed. Every write is conditional. A rename that stopped half-way exits 3; the next run completes it forward and resolves its two copies of an item by keeping the one under the new name. The grants of the sharing record follow the rename (#139): a topic with a grant that is not `granted`, or that owes the second look or holds keep private answers (ADR-0077), is refused with `rename-grant-unfinished` until that grant is completed, cancelled or removed; otherwise, after the rename is recorded as pending and before the new name enters the list of shared topics, every grant of the old topic, of a contact or of a group (ADR-0078), is copied to the new name, with its state and agents, in one write of the record, read back, so that the new name's entry is written from them; after the old container is deleted (its ACL with it), the old name's grants leave the record, before the old name leaves the lists. The old ACL is not copied while a grant of the old name is `removing` ("Removing a reader during a pending rename"). A run that completes the rename forward does the step it reached; until the last step, both names have their grants and their entries, each written from its own grants. **Confirmed** (Lukas Kapferer, 2026-12-19, #139): this place of the two record writes in the seven steps of ADR-0041, the refusal of a grant not `granted`, and that neither name of a pending rename counts as a missing ACL ("A missing ACL"). When it finishes, it says that `tags` and `privacy.md` are not rewritten, names how many tags and lines still hold the old name, and offers to replace them: it shows what would change and writes only after the owner's yes, one yes for the tags and one for `privacy.md`, `privacy.md` only if it is still valid (ADR-0024); without a terminal it only reports. It scans the items of the renamed topic and of `/memory/private/`; a tag is replaced in place, conditional on the version read, not as a new version (ADR-0041, as for `topic`); a replacement that stops is offered again on the next rename report (ADR-0041) |
| `kp topic remove <id>` | Removes an empty topic in the order of ADR-0024 (ADR-0041), its entry in the list of shared topics last, after its ACL was read back. Before the container is removed, every grant of the topic leaves the sharing record as a removal does: a contact's, steps 1 to 5 ("How an entry is kept"; ADR-0054), a group's, steps 1 to 6 of "Taking a group away" ("How an entry is kept, for groups"; ADR-0078); the topic's entry then names no reader. A topic that holds items is refused with exit 1, naming how many; the owner moves them with `kp item move` or deletes them with `kp item delete` first |
| `kp privacy show` | Prints `privacy.md`; with `--json` `{content, version, valid, problem}`, `version` naming the version read (its ETag) and `problem` (`{line, message}`) only when it is not valid |
| `kp privacy edit` | Opens `privacy.md` in `$EDITOR`, validates it (ADR-0024) and writes it only if valid; a file that is not valid is not written, with `privacy-invalid` naming the line. Without a terminal the command line has no editor to open and is refused with `usage`. In the app (ADR-0063) it takes `content`, the whole file, and `version`, as `privacy show` gave it, and writes it only if it is valid and still that version (If-Match); otherwise nothing is written, with `privacy-invalid` naming the line, or `changed-elsewhere` |
| `kp privacy ask add <topic>` / `ask remove <topic>` | Changes `always_ask` (ADR-0024) |
| `kp privacy threshold <number>` | Changes `confidence_threshold`, strictly between 0 and 1 |
| `kp settings show` | Prints the preferences of the Pod (the limits of `recall`, specification 1.4, and the classification endpoint and model), or the defaults and that the document is missing |
| `kp settings set <key> <value>` | Validates the value against specification 1.4 and writes the preferences document, conditional on the version read (ADR-0009, ADR-0039); takes effect at the next start of a memory server |

## Contacts and role views (ADR-0007)

| Command | Does |
|---|---|
| `kp contact add <webid> [--handle <handle>] [--confirm-default-agent <webid> \| --remove-old-agent] [--pod <url> \| --no-pod]` | Loads the profile, shows the name and default agent, and adds the contact after the owner confirms. Without a terminal it needs `--confirm-default-agent <webid>` naming the agent the owner checked; the command it prints for that carries the handle, the proposed one or `<handle>` when none is proposed, as `--handle`, so that the owner sees it before it is written (the **proposed** ADR-0073). Writes the address book with a condition (`If-Match`, or `If-None-Match: *` for a new one) and reads it back; adding a contact touches no ACL and no list, so a contact reads nothing until `kp share add`. Run again for a contact whose profile names another default agent, it asks whether to remove the old agent (preselected) or replace it with the new one; without a terminal `--confirm-default-agent` replaces and `--remove-old-agent` removes ("How an entry is kept"). It then asks (ADR-0055) whether the owner's agents shall read what the contact shares (specification 1.2, "The source list"). On a yes it shows the Pod root the profile names (`pim:storage`), if it names exactly one and that address follows the rule for a default agent's address (the assumption under Open points, asked for by Lukas for the Pod root: `https`, or `http` on this machine when the profile lies on this machine too, only characters no shell reads), and the owner confirms it or gives another; otherwise it proposes none and the owner gives the Pod. After the owner saw the address, it checks without signing in that the address is a Pod root (the `Link` header of "Sign-in and setup"; `contact-pod-invalid`), which catches mistakes on an honest server only. A root that answers 401 or 403 cannot be checked that way: the owner is told that the Pod was not checked, and it is entered on the owner's confirmation (without a terminal, `--pod` is that confirmation, and the report says it was not checked). An entry is refused (`contact-pod-invalid`) when the contact's WebID is the owner's or lies inside the owner's Pod, or when the Pod given lies inside or around the owner's Pod, or when it would be the 21st entry of the source list, which holds at most 20 (specification 1.2); with a full list, no entry for the contact and no `--no-pod`, it asks nothing about the Pod and enters none, and says to remove another contact's Pod first: as an error (`contact-pod-invalid`) when `--pod` asked for one, otherwise as a report and without an error (Lukas, 2026-12-17). Without a terminal `--pod <url>` is the yes and the confirmation, `--no-pod` the no, and for a new contact with neither no Pod is entered, which is reported. The address book is written first, then the source list, each on a condition and read back. The entry carries the contact's handle (`kp:sourceHandle`, the **proposed** ADR-0073), by which the owner's agents name the person; a run again that enters the same Pod writes the entry again when it lacks the handle or holds another. Run again for a contact that exists, it asks the same question again, with the current answer preselected, and so enters, changes or (on a no) removes the contact's entry; that also completes a run that stopped between the two writes. Without a terminal, only `--no-pod` removes an entry: a run with neither flag, for example to confirm a new default agent with `--confirm-default-agent`, leaves the entry as it is and reports it |
| `kp contact list` | Handle, name, WebID, default agent, roles shown, and the Pod the owner's agents read from, or that none is entered (ADR-0055) |
| `kp contact remove <handle>` | Removes the contact; refused while the contact is a member or reader anywhere (Open points). The contact's entry leaves the source list first, read back, then the contact leaves the address book, in the same run (ADR-0055), so that a stop never leaves an entry for a contact that is gone. The memory server reads the list on every `recall`, so the next call does not read that Pod (specification 1.4) |
| `kp contact show-role <handle> <agent>` | Lists the role agent `<agent>` in the role view for that contact, with what the role stands for (`--label`, asked if missing) |
| `kp contact hide-role <handle> <agent>` | Takes it out of the role view |

## Groups (ADR-0003, ADR-0006)

| Command | Does |
|---|---|
| `kp group list` | Groups, their names, members (people) and the topics they read, with each group grant's state; an invalid group is listed with what makes it invalid (specification 1.2, "Group documents") (ADR-0078) |
| `kp group add <id> --name <text>` | Creates an empty group: writes its group document with `If-None-Match: *` and reads it back; an identifier that exists is refused with `group-exists`. The name is required, stored and compared as specification 1.2 says ("Names"; ADR-0044): an empty one is refused with `group-name-empty`, one with a refused character or more than 100 characters with `group-name-invalid`, one that another group holds under the comparison with `group-name-taken`. Says that the group's name is shown to the owner's agents in the confirmation question, so a name like a person's or a diagnosis tells them more than "Team" |
| `kp group rename <id> <name>` | Gives the group another name under the same rules and with the same hint; renaming to its own name in another case or Unicode form is allowed and changes only the stored form. Writes the group document, then the entries of the group's topics ("How an entry is kept, for groups") |
| `kp group remove <id>` | Refused with `group-has-topics` while the sharing record holds a grant of the group or a topic's ACL has its block; `kp share remove --group` first. Otherwise deletes the group document (ADR-0078) |
| `kp group member add <group> <handle> (--every-role \| --role <agent>)` | Adds a person in every role or in one role; nothing is preselected (ADR-0006). Without either option it asks, or exits 2 without a terminal. In the prototype `--role` is refused with `role-agents-later`, as for `kp share add`. Writes the group document, then the block of every topic the group reads, read back ("How an entry is kept, for groups") |
| `kp group member remove <group> <handle>` | Removes the person; writes the group document, then every ACL of the group's topics, and reads them back (ADR-0009; "How an entry is kept, for groups") |

## Sharing (ADR-0009, ADR-0014)

| Command | Does |
|---|---|
| `kp share list [<topic>]` | Readers per topic, unfinished changes, and reviews not finished: a topic on the list of shared topics whose ACL grants no reader yet and for which the record holds no grant `granted` (a topic whose only reader is a group without members has finished its review), with the contact or group whose grant is `adding` in the sharing record; its new items are held back (ADR-0078) |
| `kp share cancel <topic>` | Ends a review that was not finished: a topic on the list of shared topics whose ACL grants no reader and for which the sharing record holds no grant `granted` (under ADR-0078 a group without members grants no one, yet its grant `granted` keeps the topic on the list: such a topic has no review to end), whatever its entry names, or a topic whose grants in the sharing record are all `adding` while its ACL grants nobody, on the list or not. Removes the topic's grants in state `adding` from the sharing record, each once the keep private answers it holds have moved (ADR-0077), and completes those in state `removing` (from their step 2), then takes the topic and its entry off the list ("How an entry is kept"). Refused with `review-has-reader` once an ACL grants the topic a reader, and with `no-review` on a topic that is neither |
| `kp share add <topic> (--group <group> \| --contact <handle> (--every-role \| --role <agent>))` | Gives the topic a reader. If it is the topic's first reader, runs the review below first. In the prototype `--every-role` grants the contact's WebID and confirmed default agent; role agents come after the prototype ("How an entry is kept"). With `--group`, the steps of "Sharing a topic with a group" ("How an entry is kept, for groups"; ADR-0078) |
| `kp share remove <topic> (--group <group> \| --contact <handle>)` | Takes the reader away; the topic leaves the list of shared topics only after the last reader is gone and the ACL was read back (ADR-0014). In a review not finished, the contact's or group's grant leaves the sharing record and the entry; with no grant left, the review ends as with `kp share cancel` ("How an entry is kept"; for a group, "Taking a group away") (ADR-0078) |

Every command that adds or removes a reader, renames a group or changes
its members rewrites the entry of the topics concerned in the list of
shared topics: the names of the reading groups and the number of
individual readers (ADR-0044; specification 1.2). It writes
so that the entry never names fewer readers than read: a reader enters
before the ACL that grants them is written, and leaves only as the
last write of the list in their removal, after the ACL without them
was read back (ADR-0044, invariant 1). The write order for an
individual reader is "How an entry is kept"; for groups, members,
group renames and invalid groups "How an entry is kept, for groups";
for a topic rename the row of `kp topic rename`. The grant then leaves
the sharing record, which is not the list.

How an entry is kept, for individual readers (ADR-0044, ADR-0054; the
part of #139 that
task 4.1 needs; groups, group renames and names follow in "How an
entry is kept, for groups", and how an entry leaves "readers not known"
with task 5.1). The
owner tool records what it grants, and what it is in the middle of
granting or removing, in the sharing record `<kp>owner/sharing.ttl`
(specification 1.2), readable by the owner only. The ACL decides who
reads; the record says whom the owner tool put there, so that a run
can finish what a stopped one began and the entry can be counted.

- **A grant.** For each topic and each contact the owner shares it
  with, the record holds one grant: the contact's WebID, every agent of
  theirs the topic's ACL grants or is about to grant (in the prototype the confirmed
  default agent; role agents come after the prototype, plan "After
  the prototype", so `kp share add --role` is refused with
  `role-agents-later`), and its
  state: `adding`, `granted` or `removing`.
- **The entry.** For a topic without group grants, `kp:individualReaders`
  is the number of grants the record holds for it, in any state, as
  long as the ACL grants nobody the record does not hold (otherwise
  "Readers not known", below); with group grants, the entry is written
  as "How an entry is kept, for groups" says, which leaves out a person
  who also reads through a named group (ADR-0078). Since a grant enters the record before the ACL grants
  it and leaves only after the ACL without it was read back, the entry
  never names fewer people than read.
- **Any run.** Every command that changes access runs the comparison
  of ADR-0009 first, and `kp sync` runs it alone (above); in task 4.1
  it completes the grants as this section says, before the command's
  own change: every grant `removing` first; never a grant the command
  itself removes; and no question in it ever stops a removal. The
  comparison of everything else is task 5.1.
- **A first reader.** A grant is a topic's first reader when the
  topic's ACL granted nobody but the owner and the owner's agents
  before it (ADR-0054); for that grant the review before the first
  reader runs (ADR-0014). Since a hand edit (as under "Readers not
  known": an `acl:agentClass`, an `acl:agentGroup`, an `acl:origin`,
  an agent that is none of the owner's) can make an ACL name others
  while nobody of the record reads, every run, the one that writes the
  ACL and any later one, handles a grant as a first reader unless the
  topic is on the list of shared topics and the record holds another
  grant of the topic that is `granted` and whose WebID the ACL's block
  for individual grants names, or, under ADR-0078, a group
  grant `granted` whose block the ACL holds and names at least one
  WebID ("How an entry is kept, for groups"): the review then runs once too often
  rather than once too seldom (fail closed). A grant that is already
  `adding` when a run begins (an earlier run entered it and stopped)
  and whose WebID the ACL does not grant yet is handled as a first
  reader as well, whatever the list says: that run's own step 1 may
  have entered the topic, so the list no longer tells whether its
  review finished. A block that names that
  WebID without granting it reading is refused at step 3 of "Adding a
  reader" (below, the Assumption there), so it grants the new reader
  nothing either. A
  review that runs only for this reason and stops before its ACL write
  leaves a topic whose ACL grants others: it is an addition not
  finished (`addition-unfinished`), not a review not finished, so
  `kp share cancel` refuses it (`review-has-reader`) and
  `kp share remove` for that contact is its no. Stopped after its ACL
  write, it is a first reader's grant whose review is not finished
  (`review-unfinished`), as below, as long as a run still finds the
  reason for doubt; one that finds the topic on the list and another
  grant read completes it as an addition (Open points, the Limit
  there). **Open point** (#190): this handles
  more grants as first readers than ADR-0054 defines; both students
  accept the deviation until #190 is decided (review of #192,
  2026-11-29).
- **Adding a reader** (`kp share add --contact`): (1) the grant enters
  the record as `adding`, unless another grant of the topic names one
  of the contact's agents: a removal of either person would take that
  agent from both, so the run stops with `agent-of-another-grant` and
  writes nothing (Lukas, review of #193, 2026-11-29); (2) the entry is
  set to the record's count, unless it is "readers not known";
  (3) the ACL is written to grant the contact's WebID and agents, and
  read back; (4) the grant directories are written (task 4.3); (5) the
  grant becomes `granted`, only from `adding`: a grant that a removal
  on another device set `removing` or took away meanwhile gets nothing
  from this run, whose ACL write and grant directories are taken back,
  and the run stops with `review-changed`; one that another run made
  `granted` meanwhile is shared. **Assumption** (agent, to confirm): where
  the topic's ACL exists, step 3 adds the contact only to a block for
  individual grants that grants `acl:Read` on the topic container and
  its items and nothing more (or writes that block, where the ACL has
  none), where no block besides `#owner` grants `acl:Control` and no
  other block names the contact's WebID or agents with `acl:agent`;
  otherwise the run stops with `individual-block-differs` and grants
  nothing. A topic without an ACL of its own, such as one before its
  first reader, gets a new ACL as specification 1.2 writes it. A group
  block is not "another block" for this rule: a contact who is a member
  of a group that reads the topic gets the block for individual grants
  as well, since ADR-0044 lets a person read both ways ("A person who
  reads both ways", in "How an entry is kept, for groups"). For the
  topic's first reader, the review before the first reader (below)
  runs with them: its step 1 is step 2 here, one write of the list of
  shared topics, which enters the topic and its entry together
  (ADR-0044); its step 5 is step 3; and its step 6 follows step 3,
  before steps 4 and 5. A
  grant `adding` whose ACL already grants the contact is completed by
  any run, from step 4, without asking: that adds no reader. For the
  topic's first reader, the reader may already read, so that run first
  runs the review's step 6, which moves away without asking what
  arrived in between, and then the review again from its step 1
  (ADR-0014), which asks only about items not released yet. Where it
  cannot ask (no terminal, or a command that is not `kp share add` for
  that grant), it stops after step 6, reports the grant
  as `review-unfinished` (the reader reads; the review before the first
  reader is not finished), and the command goes on. One whose ACL
  does not grant the contact yet is completed only by `kp share add`
  for the same contact and topic: for the topic's first reader the
  review starts again at its step 1 (ADR-0014), otherwise the run goes
  on from step 2, which sets a number and can be repeated. A grant `adding` for another contact is a review or
  an addition not finished: every run reports it
  (`addition-unfinished`), and `kp share list` and `kp status` name
  that contact, as they name the group of a group grant `adding`.
- **Removing a reader** (`kp share remove --contact`): (1) the grant
  becomes `removing`; (2) every block of the topic's ACL that is not a
  group block (`#owner`, `#agents`, `#individual`) is written without
  the contact's WebID and every agent of theirs, and read back: the agents the grant names, a replaced
  default agent included, the default agent of the address book, and
  any agent the check of specification 1.3 ties to the contact; (3)
  the grant directories are rewritten; (4) the entry is set to the
  record's count less this grant, as the entry's rule above says; when
  this was the topic's last grant and the ACL grants nobody but the
  owner and the owner's agents, the same write takes the topic and its
  entry off the list of shared topics instead (ADR-0014); (5) the
  grant leaves the record. Step 4 sets a number, so running it again
  changes nothing; and since the grant leaves the record only after
  it, any run that finds a grant `removing` goes on from step 2,
  without asking (ADR-0009), whatever step the removal reached. No run
  lowers an entry for a reader it did not itself just take out of the
  ACL (ADR-0044, invariant 1), except a person it leaves out because a
  named group's document and block both name them, who still reads
  through that group (ADR-0078; "How an entry is kept,
  for groups").
- **Removing a reader during a pending rename** (`kp share remove`, of
  a contact or of a group; #302). Either name of the rename
  (`kp:renamedTo`) may have an ACL that grants the reader, so the
  reader leaves both, whichever name the command gives. The reader's
  grants of both names become `removing` in one write of the record,
  before any ACL changes; then the steps of the removal run for the old
  name, and after it for the new one. While a grant of the old name is
  `removing` and its container is still there, the rename copies no ACL
  (`removal-not-finished`), nor while the record cannot be read: it goes
  on in the run after the removal. So a removal that stops once its
  grants are `removing` is completed by a later run, and none gives the
  reader either name back. When the command's own run completes the
  rename, or the name given has no container, the removal runs for the
  other name, and the command names that one; it says when the name
  given has no container. For a contact, a stop at a step after the
  ACL, or a record whose write is refused, does not keep the removal
  from the second ACL, and the command reports the stop afterwards; a
  record that others keep changing (`shared-list-busy`) while the grants
  are marked stops it before any ACL changes.
- **An agent that cannot be checked.** When the check of
  specification 1.3 cannot be run for an agent in the block for
  individual grants, because its agent document cannot be read, the
  removal of a contact: removes it if the contact's grant or the
  address book names it for that contact; keeps it if another grant of
  the topic names it, since it is that contact's; and removes it if no
  grant names it, since a removal errs on the side of removing
  (ADR-0003, ADR-0054). The last two are reported
  (`agent-not-checked`).
- **No grant, or a review not finished.** For a contact the record
  holds no grant for, `kp share remove` still runs steps 2 and 3, says
  that the record held no grant, and leaves the entry as it is. For a
  review not finished (a grant still `adding`, the ACL granting
  nobody), the removal runs steps 1 to 5 as above, steps 2 and 3
  changing nothing; with no grant left, step 4 ends the review as
  `kp share cancel` does.
- **A changed default agent.** Every run that reads the address book
  compares each contact's `kp:defaultAgent` with the contact's profile
  and the agent document, both ways (specification 1.3). A new agent is
  reported (`default-agent-changed`) and gets nothing until the owner
  confirms it; until then no command grants that contact anything new,
  and every other command goes on. In a terminal the run asks: remove
  the old agent (preselected), replace it with the new one, or later
  (ADR-0009); an agent whose document is gone or names someone else,
  a profile with more than one agent and an agent server that does not
  answer are handled as ADR-0086 says (Errors). Without a terminal it reports and changes nothing;
  `kp contact add <webid> --confirm-default-agent <webid>` replaces,
  `kp contact add <webid> --remove-old-agent` removes. Replacing: (1)
  the address book names the new agent; (2) the new agent enters each
  of the contact's grants that is not `removing`; (3) each ACL that grants the contact's
  WebID, for a grant `granted` or `adding`, grants it too, read back;
  a grant whose ACL does not grant the contact's WebID only names it,
  until `kp share add` completes the grant; a grant `removing` gets
  nothing; (4)
  each ACL is written without the old agent, read back; (5) the old
  agent leaves the grants. Removing: steps 1, 4 and 5, with the address
  book naming no default agent for the contact until one is confirmed.
  A grant that names an agent the address book no longer names for the
  contact is a removal of that agent under way: any run completes steps
  4 and 5 for it without asking. A grant `granted` that lacks the
  default agent the address book names, or names that agent while its
  ACL does not grant it, is a replacement not finished:
  every run reports it (`replacement-unfinished`), and only
  `kp contact add --confirm-default-agent` completes it, from step 2;
  nothing gives the new agent access before. After "Removing", the
  address book names no default agent for the contact, and
  `kp share add` for that contact is refused with `no-default-agent`
  until one is confirmed. A profile that cannot be read is reported
  (`contact-profile-unreadable`), and the contact gets nothing new until it can
  be read.
- **The owner's agents** are those whose agent document passes the
  check of specification 1.3 for the owner's WebID, whatever block of
  an ACL names them; they are never counted.
- **Readers not known.** A topic's ACL that grants any mode to anyone
  the record does not hold for that topic, the owner and the owner's
  agents aside (in the block for individual grants a WebID or agent of
  no grant; in `#owner` and `#agents` any `acl:agent` that is neither
  the owner nor one of the owner's agents; in any block an
  `acl:agentClass`, an `acl:agentGroup` that is none of the owner's
  groups, an `acl:origin`), makes the entry "readers not known": the run removes the entry's
  statements, keeps the topic on the list, and reports
  `readers-not-known`. Adding or removing a reader does not give it a
  number again; how it leaves that state follows with task 5.1 (#139).
  Such a topic is never taken off the list while its ACL grants anyone
  but the owner and the owner's agents. For group blocks the rule is
  restated in "How an entry is kept, for groups": a group block is held
  by its group's grant (ADR-0078).
- **A missing ACL.** A topic's ACL is missing when it is absent while
  the record holds a grant `granted` or `removing` for the topic, and
  the topic is in the topic list, not being removed and neither name of
  a pending rename (`kp:renamedTo`), whose completion comes first; a topic never
  shared, or in a review not finished, has none yet (specification
  1.2). The run writes a missing ACL before it completes any grant,
  and a removal's step 2 writes nothing on an absent ACL.
  Then the topic inherits
  the ACL of `memory/`, so only the owner and the owner's agents read
  it. Before the run writes the ACL again, without its block for
  individual grants, it sets each grant `granted` of the topic to
  `adding` in the sharing record, read back (ADR-0042, ADR-0054). Each
  is then an addition not finished: reported as `addition-unfinished`,
  completed only by `kp share add` for that contact, which runs the
  review before the first reader while the ACL grants nobody
  (ADR-0009); `kp share remove` is the no. A grant `removing` is not
  written back. The grant directories are rewritten with the ACL
  (specification 1.2). A stop between the two writes leaves grants
  `adding` and the ACL still missing; the next run goes on with the
  ACL.
- **Conditional writes.** The record and the list of shared topics are
  each read with their ETag and written with `If-Match`. On 412 the
  run reads the document again and applies the same step to what it
  finds; after three refusals it stops with `shared-list-busy`. Every
  write is read back.
- **Stop points** (tests of task 4.1, plan row 4.1): `kp share add`
  stopped after step 1, 2, 3 or 4, then run again, names the reader
  once and grants them, and a stop after step 3 is completed by any
  run, for a topic with readers also one within step 4, between a grant
  directory and its own ACL (specification 1.2, "Grant directories");
  `kp share add` for a
  topic's first reader stopped during the
  review starts the review again at its step 1, and one stopped after
  the ACL write gets the review's step 6 from any run and is
  completed, after step 6 and the review again from its step 1, by a
  run that can ask (`kp share add` for that grant, in a terminal); any
  other run reports it as `review-unfinished`;
  `kp share remove` stopped after step 1, 2, 3 or
  4, then any run, lowers the entry by one (unless it is "readers not
  known"), takes the topic off the
  list if it was the last reader, and leaves the contact no grant and
  no agent in the ACL; `kp share remove` in a review not finished,
  stopped after any step, then run again, ends the review; a removal
  run during a review that cannot ask still removes; `kp share cancel` stopped after removing the
  grants, run again, takes the topic off the list, and one that finds a
  grant `removing` completes it before; a missing ACL, stopped after
  the grants became `adding` or after the ACL was written, leaves
  every grant unread until `kp share add`; a replacement of a default agent stopped
  after each of its steps, then any run and the same command again,
  leaves the old agent only until a run
  completes steps 4 and 5, and the new agent with access only after
  step 3; at every stop the entry names at least the people the ACL
  grants; the second look (ADR-0077) stopped before the
  owner answers, at the write of the answers, or in a move, then
  `kp share add` with or without a terminal, for the same contact or
  the earlier reader, or `kp share remove` of the contact, never
  grants an item whose keep private was recorded, and, in a terminal,
  asks again where it was not; without a terminal those items keep
  their release.

Example: the owner shares `food`, not yet shared, with the contact
`amelia`. The record gets a grant for Amelia as `adding`, the entry
`<#food> kp:individualReaders 1 .` is written, the review runs, the ACL
grants Amelia's WebID and her default agent, the grant directory is
written, and the grant becomes `granted`. If the run stops before the
ACL and `kp share add food --contact amelia` runs again, it finds
Amelia's grant `adding` and goes on: the entry stays at 1. If the
owner later adds Bob, a second grant makes the entry 2 before Bob's
ACL entry is written. `kp share remove food --contact carol`, with no
grant for Carol, still takes Carol's WebID and agents out of every
block of the ACL that is not a group block, if a hand edit put them
there (a group block is rewritten from its group document, ADR-0009),
and says the record held no grant for
Carol. The hand edit had already made the entry "readers not known",
and the removal leaves it so: whether someone else was added by hand
too is not known (task 5.1).

How an entry is kept, for groups (ADR-0003, ADR-0009, ADR-0042,
ADR-0044; the group grants of the sharing record rest on the proposed
ADR-0078, and every rule here that names a group grant holds only once
it is accepted; #139). The group document is the desired state for
membership (ADR-0009). For each topic a group reads or is about to
read, the sharing record holds a group grant with its state
(specification 1.2), so that a stopped share or unshare with a group is
finished as an individual one is.

- **The entry.** Every write of a topic's entry, by a step below or by
  the comparison of every run, writes it from the record:
  `kp:readingGroupName` once for each group with a grant of the topic
  in any state, holding the current `vcard:fn` of its group document;
  `kp:individualReaders` the number of the topic's contact grants in
  any state, less each whose `kp:person` both the group document and
  the topic's block of a group whose grant is `adding` or `granted`
  name. A removal's last write of the list leaves out the grant it
  removes (ADR-0054). The entry is "readers not known" in the cases of
  "Readers not known" (above), where a group block counts as held by
  its group's grant (a WebID in it that the group document does not
  name only while the address book holds it, "Removing a member"), and
  also when a group with a
  grant of the topic is invalid ("Invalid groups") or a group block of
  the topic has no grant of its group. Leaving a person out of the
  count while a named group's document and block both name them
  removes no reader: they read through the group the entry names
  (ADR-0044). A name no grant holds, such as a renamed group's old
  name, leaves the entry at its next write.
- **When the entry is written.** Before every ACL write that takes a
  WebID out of a group block, and after every ACL write that puts one
  into a group block was read back; and by the comparison of every run,
  wherever an entry differs from what the record gives (an entry
  "readers not known" stays so until task 5.1). So at every stop the
  entry names every group whose block grants anyone and counts at least
  the people with a contact grant who read through no named group.
- **Sharing a topic with a group** (`kp share add <topic> --group
  <group>`). Refused, writing nothing, when neither a group document,
  nor a grant, nor a block has that identifier (`group-unknown`), when
  the group is invalid, its document missing included (`group-invalid`),
  when the group's grant of the topic is `removing`
  (`removal-not-finished`), and when a member's profile names another
  default agent not yet confirmed (`default-agent-changed`) or cannot
  be read (`contact-profile-unreadable`), since such a contact gets
  nothing new ("A changed default agent"). When the group's grant of the topic is
  already `granted`, it writes nothing and says so ("team already reads
  food", exit 0): the comparison of every run keeps its block in line
  with the group document.
  1. The grant enters the record as `adding`, unless the record holds
     one for that topic and group; where the topic has a review not
     finished, with the mark of the second look (ADR-0077; "A review
     that stopped", below, holds for a group as for a contact, with the
     group's name where it names the contact).
  2. The entry is written, now naming the group. For the topic's first
     reader this is step 1 of the review before the first reader, one
     write that enters the topic and its entry together (ADR-0044).
  3. For a first reader, steps 2 to 4 of the review.
  4. The checks of step 5 of the review (the topic still on the list,
     the grant still `adding`; otherwise `review-changed`, except for a
     grant another run made `granted` meanwhile, which is shared and
     ends the command); then the ACL
     gets the block `#group-<group>`, with one `acl:agent` per WebID of
     the group document (none for a group without members, ADR-0003)
     and `rdfs:seeAlso` naming it, and is read back. An existing block
     of the group is rewritten from the group document; a topic without
     an ACL of its own gets one as specification 1.2 writes it.
  5. For a first reader, step 6 of the review, with its rule for a
     failure: the block is taken out again and read back, and the grant
     stays `adding`.
  6. The grant directories of every WebID the block names are written.
  7. The entry is written again: a person with a contact grant who now
     reads through the group leaves the count.
  8. The grant becomes `granted`, only from `adding`, as step 5 of
     "Adding a reader" says: one that a removal set `removing` or took
     away meanwhile gets nothing from this run, whose block and grant
     directories are taken back (`review-changed`); one that another
     run made `granted` meanwhile is shared.

  For a topic that had readers before, the command then says how many
  released items the group's members will read and offers the list
  (ADR-0014).
- **Taking a group away** (`kp share remove <topic> --group <group>`):
  (1) the grant becomes `removing`; (2) the entry is written: a person
  with a contact grant who read the topic only through this group is
  counted again; (3) the ACL is written without the group's block,
  read back; (4) the grant directories are rewritten; (5) the entry is
  written without this grant, or, when no grant of the topic is left
  and its ACL grants nobody but the owner and the owner's agents, the
  same write takes the topic and its entry off the list (ADR-0014);
  (6) the grant leaves the record, once its keep private answers have
  moved (ADR-0077). Every step can run again, and any run that finds a
  group grant `removing` goes on from step 2 without asking (ADR-0009).
  It runs for an invalid group too, its document missing included,
  since it needs no member list. For a group the record holds no grant
  of, steps 3 and 4 still run where the ACL has its block, the command says that the record held no
  grant, and the entry stays as it is. In a review not finished (the
  grant `adding`, the ACL without the block), steps 1 to 6 run, 3 and 4
  changing nothing; with no grant left, step 5 ends the review as
  `kp share cancel` does.
- **A group grant `adding`.** One whose topic's ACL has no block of the
  group yet is reported on every run (`addition-unfinished`), asks
  nothing, and is completed only by `kp share add --group` for that
  topic and group, from step 2 of "Sharing a topic with a group" (for
  a first reader, that step is step 1 of the review); `kp share remove --group`, or `kp share cancel`
  for a review not finished, is the no (ADR-0042, as the proposed
  ADR-0078 amends it). One whose ACL has the block is completed by any
  run without asking, with steps 6, 7 and 8; for a first reader the run
  first enters the topic in the list, reads it back and runs step 6 of
  the review, as ADR-0057 completes a contact's grant, without the
  review again. This follows ADR-0057; the text for a contact's grant
  above ("Adding a reader") does not yet, until #205 brings it in
  line.
- **A first reader**, for both kinds of grant: a grant is handled as the
  topic's first reader unless the topic is on the list and the record
  holds another grant of the topic that is `granted` and that the ACL
  still grants: a contact's grant whose WebID the block for individual
  grants names ("A first reader", above), or a group grant whose block
  the ACL holds and names at least one WebID: a group without members
  reads nothing (ADR-0078). A group grant already
  `adding` when a run begins, whose block the ACL does not hold, is
  handled as a first reader, whatever the list says. A review that runs
  only for this reason and stops before its ACL write is an addition
  not finished, as for a contact: `kp share cancel` refuses it while
  the ACL grants others (`review-has-reader`). For `kp share cancel` and
  `review-has-reader`, a group block grants the topic a reader only
  when it names a WebID; the block of a group without members, which
  ADR-0003 keeps, grants no one (ADR-0078).
- **Adding a member** (`kp group member add`). Refused, writing
  nothing, for an invalid group (`group-invalid`), for a contact the
  address book does not hold (`contact-unknown`) or with no confirmed
  default agent (`no-default-agent`), whose profile names another
  default agent not yet confirmed (`default-agent-changed`) or cannot
  be read (`contact-profile-unreadable`), and with `--role`
  (`role-agents-later`). Before step 1 the command says how many
  released items the person will read, in which topics, and offers the
  list (ADR-0014). (1) The group document gets the person's
  WebID and the agent of the chosen way (ADR-0006), with
  `prov:actedOnBehalfOf`, and is read back; (2) every block of the
  group, for a grant `granted` or for one `adding` whose block the ACL
  holds, gets the same WebIDs, read back; (3) their grant directories
  are written; (4) the entries of those topics are written: where the
  person has a contact grant, they leave the count. For every topic of
  the group, the person is the first reader unless the topic is on the
  list and the record holds another grant of it that is `granted` and
  that the ACL still grants ("A first reader", for both kinds of grant:
  a contact's WebID in the block for individual grants, or a group's
  block naming at least one WebID, the person's own group included
  where its block, for a grant `granted`, already names a WebID besides
  the person's, so only the first member runs the review); readers
  added to the ACL by hand do not count (ADR-0009, "A change of membership"; the proposed
  ADR-0078): for that topic, steps 2 to 4 of
  the review run before step 2; just before that topic's block gets the
  person in step 2, the run checks that the topic is still on the list,
  that the group's grant of it is still `granted` (or `adding` with its
  block in the ACL) and that the group document still names the person
  (`review-changed` otherwise, and that topic's block stays as it is);
  after that block is read back, step 6 of the review runs, and if it
  fails, the person's WebIDs are taken out of that block again, read
  back, while the block itself stays (ADR-0003). A review that stops
  leaves that topic's block without the person: a member addition not
  in effect, asked again (ADR-0042). So does a topic that is the old or
  the new name of a pending rename, with or without a terminal
  (`rename-pending`): completing the rename copies items to the new
  name after its review, which would not have shown them. The addition
  is asked about once the rename is completed; until then the
  comparison reports it (`addition-unfinished`) without asking, and
  `kp topic rename` of that same rename goes on. **Assumption** (agent,
  to confirm): this refusal, the question put off, and the rename going
  on. An addition that stopped
  after step 1 is asked again by the next run, one change at a time
  ("Global rules"; ADR-0042): yes completes steps 2 to 4, no runs
  "Removing a member" for that person.
- **Removing a member** (`kp group member remove`): (1) the group
  document without the person's WebID and every agent it ties to them,
  read back, and without each agent that a contact grant or the address
  book names for the person, whomever a document edited by hand ties it
  to (ADR-0087), so that it does not come back with that member
  (**Assumption**, agent, to confirm: it stays in the document, out of
  every block, only where it is tied to a member it is confirmed for too,
  whose addition the next run then asks about; while the address book
  cannot be read, what it alone names is not taken out and not reported,
  #327); (2) the entries of the group's topics are written: where
  the person has a contact grant, they are counted again; (3) every
  block of the group is written without those WebIDs, read back; (4)
  the grant directories are rewritten. A block that names a WebID its
  group document does not name, and that the address book holds as a
  contact or one of a contact's agents, is a removal under way: any run
  goes on from step 2 for it, without asking (ADR-0009). Any other
  WebID in a group block is no known person: the entry becomes
  "readers not known" (ADR-0044, invariant 3), and the run takes it out
  of the block, read back, as a change made by hand (ADR-0009). A removal whose ACL
  write fails is tried again once in the same run; what still fails is
  reported as not in effect (exit 3), for example "removal of amelia
  from team not in effect in 2 of 5 topics".
- **Renaming a group** (`kp group rename`): (1) the group document's
  `vcard:fn` becomes the new stored form, read back; (2) the entries of
  the topics the group has a grant of are written, with the new name.
  A stop after step 1 leaves the old name in those entries until the
  next write of the list; the readers are the same, and the next run
  writes the new name (Lukas, 2026-12-19: no pending record for a group
  rename, since the entry is written from the record).
- **A changed default agent of a member.** The comparison of "A changed
  default agent" (above) also covers group documents. Replacing: (1)
  the address book names the new agent; (2) every group document that
  names the contact gets the new agent, with `prov:actedOnBehalfOf`;
  (3) every block of those groups, for a grant `granted` or for one
  `adding` whose block the ACL holds, gets it, read back; (4) the
  blocks lose the old agent, read back; (5) the group documents lose
  it. Removing: steps 1, 4 and 5. The blocks lose the old agent before
  the group documents do, so that at every stop a block names no agent
  that neither its group document nor the address book holds. The
  entries do not change, since the people are the same. A group
  document naming an agent of a contact that the address book no
  longer holds, or the contact's new agent where a block lacks it, is
  such a change under way: any run completes it in order, from step 2
  (removing: from step 4), without asking, since the owner's
  confirmation of the new agent is the yes for it (ADR-0042). **Confirmed** (Lukas Kapferer, 2026-12-19, #139):
  this order of steps 4 and 5. For a group document edited by hand,
  contact grants and the address book say whose an agent is (ADR-0087).
  **Assumption** (agent, to confirm), what follows from it here: an agent
  the document ties to a contact while
  contact grants or the address book name it for other people only is
  none of that contact's where one of those people is a member of the
  group too: neither a run nor `kp contact add` takes it out of that group
  for that contact, and the run reports it (`person-not-confirmed`,
  "Errors"). The contact's own old agent leaves every block and every
  document, whomever a document ties it to; it stays only in a document
  that ties it to another member it is confirmed for, whose addition the
  next run then asks about. An agent that only a document still ties to
  the contact keeps what a grant `granted` of another contact names it
  for. A contact's own WebID that a document ties to another contact
  leaves that group like an old agent of theirs, and keeps what a grant
  `granted` of its own gives it.
  Not covered: a replacement or removal that stopped after step 1, of an
  agent that no contact grant names for the contact, since nothing then
  says whose it was. Where the document ties the agent to the owner or to
  nobody, only a corrected document ends it, and no run reports it. Where
  it ties the agent to a member who is no contact, or while the address
  book or a contact grant names it for another member of the group, no run
  completes the change, and the runs report the agent only as "Errors"
  says (`person-not-confirmed`): a corrected document ends it, or `kp
  group member remove` for the contact the document ties it to. An agent
  that is itself a contact and is completed by a later run keeps its own
  contact grants and its place in groups of its own; one taken out without
  a stop loses them.
- **A person who reads both ways.** A contact may read a topic through
  a group and through a contact grant: the ACL names them in the
  group's block and in the block for individual grants, and they lose
  access only when they are in neither (ADR-0003). The count leaves
  them out while the group's document and block both name them;
  removing either way keeps the other.
- **Invalid groups.** A run that finds a group invalid (specification
  1.2, "Group documents") reports it (`group-invalid`), makes the entry
  of every topic with a grant of the group or with its block "readers
  not known", and grants that group nothing new: `kp share add
  --group`, `kp group member add` and the answer yes to a member
  addition not in effect are refused, while removals go on, and so does
  the completion of a group grant `adding` whose block the ACL already
  holds, which adds no reader to any ACL. `kp group rename` to a valid,
  unique name, or a corrected group document, makes it valid from the
  next run; the entries stay "readers not known" until task 5.1.
- **A group block without a grant.** A group block whose group the
  record holds no grant of for that topic, or whose `rdfs:seeAlso`
  names an address outside `<kp>owner/groups/`, is a change made by
  hand (a block naming a group document there that is missing, while a
  grant names it, is an invalid group, "Invalid groups"): it
  makes the entry "readers not known", and the run takes the block out
  without asking, reads the ACL back and reports it (ADR-0009: the next
  run overwrites a group block changed by hand; ADR-0078).
  It does so only from a sharing record it read and found valid: with
  the record missing, unreadable or invalid, every block stays and
  every topic with a group block is "readers not known"
  (`record-missing`, `record-invalid`). The entry stays "readers not known" until task 5.1. A group grant `granted` whose block is absent from an ACL
  that exists (a block deleted by hand) becomes `adding`, read back,
  and is reported (`addition-unfinished`); `kp share add --group`
  completes it, from step 2.
- **A missing ACL** ("A missing ACL", above) is also one that is absent
  while the record holds a group grant `granted` or `removing`. The ACL
  is written with the block of every group grant `granted`, in full
  from its group document (ADR-0009), and none for a group grant
  `adding` or `removing` or for an invalid group, whose grant `granted`
  becomes `adding`, read back (`addition-unfinished`); the grant
  directories follow.
- **The comparison of every run**, for groups, before the command's own
  change: (1) it reads every group document and checks it; (2)
  completes a pending topic rename forward, then writes a missing ACL
  (before it completes any grant, as above); (3)
  completes every group grant `removing`, from step 2; (4) completes
  every member removal under way and takes out every group block
  without a grant; (5) sets
  each group grant `granted` whose block is absent to `adding`; (6)
  completes each group grant `adding` whose block the ACL holds,
  reports those without one, and asks about each member addition not
  in effect (ADR-0042), unless one of its topics is the old or the new
  name of a pending rename: nobody is added to either name then
  ("Adding a member"); (7) writes every entry that differs from what
  the record gives; (8) brings the grant directories in line with the
  ACLs. The address book is compared as "A changed default agent" says.
  `kp share add --contact` and `kp topic rename` complete the group
  grants `removing` of (3) before the pending rename of (2), so that it
  copies no block of a group that was taken away. A member removal under
  way in a topic being renamed is completed after the rename.
  No question in it stops a removal.
- **Conditional writes.** The record and the list as above (three tries,
  then `shared-list-busy`); a group document and an ACL with `If-Match`,
  stopping at once on 412 (`changed-elsewhere`); every write is read
  back.
- **Stop points** (tests of task 5.6, plan row 5.6). After each stop,
  the next run (`kp sync`) and the same command again: `kp share add
  --group` stopped after each of its steps 1 to 7, for a first reader
  and for a topic with readers, and within step 6, between a grant
  directory and its own ACL; `kp share remove --group` stopped after
  each of its steps 1 to 5; `kp share cancel` of a review with a group
  grant, stopped after removing the grants; `kp group member add`
  stopped after each of its steps 1 to 3, then a run answered yes and
  one answered no; `kp group member remove` stopped after each of its
  steps 1 to 3; `kp group rename` stopped after step 1; the replacement
  of a member's default agent stopped after each of its steps; a
  missing ACL with a group grant; a group block deleted by hand; a
  `kp topic rename` with grants stopped after each of its record
  writes. At every stop the entry names every group whose block grants
  anyone and counts at least the people with a contact grant who read
  through no named group, and the next run leaves no grant `removing`.
  The repair of two runs at once (below) is tested too.

Example: Lukas shares `project-x` with the group `team` ("Team":
Amelia and Ben) and with the contacts `amelia` and `carol`. The record
holds a group grant for `team` and contact grants for Amelia and
Carol, all `granted`; the entry is
`<#project-x> kp:readingGroupName "Team" ; kp:individualReaders 1 .`,
since Amelia reads through "Team"; the question says
`project-x: "Team" and 1 person`. `kp group member remove team amelia`
writes the group document without Amelia, then the entry with 2, then
the block without her: a stop after the entry shows "Team" and 2
people, one too many, never too few, and the next run finishes the
removal. `kp group rename team Devs` stopped after the group document
shows "Team" until the next run writes "Devs".

The review before the first reader (ADR-0014), as `kp share add` runs
it:

1. Enters the topic in the list of shared topics, together with the
   reader being granted in its entry (ADR-0044), so that a question
   asked during the review already names them.
2. Lists the items that meet a rule and are not released, earlier
   versions included (a `subject` other than the owner's WebID meets
   the rule "about another person", invariant 11 of specification
   1.1), and asks first whether to release them all; if not, it asks
   for each: release, keep private, or release this one and all the
   rest (decided by Lukas and Amelia, 2026-11-29). The question names
   who will read, and per item the rules it met, in this order:
   `always-ask` (its topic is in `always_ask`, or `privacy.md` or the
   topic list cannot be used), `sensitivity` (medium or high),
   `confidence` (below the threshold; not named without a usable
   `privacy.md`, whose threshold is then unknown),
   `uncertain-classification` (the item carries `uncertainty`:
   `remember` did not trust its classification, ADR-0059;
   specification 1.1), `about-other-person` (#150). Only what the
   stored item holds can be named. The list and each question show
   the whole fact, on a line of its own, however long it is, and a procedural
   item with "a rule for your agents" (#308). An answer that is none of
   these is asked again.
   Without a terminal it exits 2 and lists the identifiers; the owner
   then decides each with `kp item release` or `kp item keep-private`
   and runs `kp share add` again, which goes on once nothing is left
   undecided.
3. Moves every item kept private to `/memory/private/`, marks it
   declined, reads the container back.
4. Marks every item released; offers to delete earlier versions
   (ADR-0016). Then removes `prov:wasDerivedFrom` from every item of
   the topic that has it, earlier versions included, each written with
   `If-Match`, so that no source address is readable once the ACL
   grants a reader (ADR-0030; specification 1.1); `content` stays as
   written (ADR-0016).
5. Reads the list of shared topics and the sharing record back: if the
   topic is no longer on the list, its entry names a number below what
   the record gives ("How an entry is kept, for groups"; an entry
   "readers not known" passes), or the
   reader's grant is no longer `adding`, the review stops with exit 1
   (`review-changed`), granting nothing. Otherwise
   writes the ACL (specification 1.2) and reads it back.
6. Searches once more; moves to `/memory/private/`, as waiting, and
   reports any item that arrived in between and meets a rule, and
   removes `prov:wasDerivedFrom` from what stays, as in step 4
   (ADR-0030). If that fails, the contact is taken out of the ACL
   again and read back, the grant stays `adding`, and the run stops
   with the reason of step 6; if taking the contact out fails as
   well, it stops with
   `withdraw-failed`: the contact may read what arrived and was not
   moved. Either way the grant is `adding`, so the next run handles it
   as a first reader ("A first reader", above): step 6 first where the
   ACL still grants the contact, then the review again.

In steps 2 to 6, something in the topic container that is no item, or
a member the listing cannot name, stops the review with `not-an-item`,
granting nothing. The messages and exit codes of `review-changed`,
`individual-block-differs`, `withdraw-failed`, `not-an-item` and
`agent-of-another-grant` enter
the Errors table with the commands of task 4.1 (third part).

The grant directories follow step 6 (step 4 of "Adding a reader"), so
that a reader's agent does not find the topic through its grant
directory before; the ACL grants it reading from step 5. ADR-0054
completes a grant the same way: grant directories, then `granted`.

In the prototype the owner changes access from one device at a time
(ADR-0044, Limits; Lukas, 2026-11-24). Two runs at once, for example a
review on one device and `kp share cancel` on another, can leave a
topic readable while it is off the list, or a reader missing from its
entry. The next run (`kp sync`, or any command that changes access)
repairs it: it enters a topic whose ACL grants a reader, with its
readers, runs step 6 for it, and reports the topic and that items
written meanwhile may have been readable. Plan task 5.6 tests this
repair.

A review that stopped (exit 2, or the owner never came back) leaves the
topic on the list of shared topics, its entry naming the reader, while
its ACL grants no reader yet: nothing is readable, every new item for
it is held back, and a question about it already names the reader. Its
grant is `adding`. A removal of the last reader that stopped after its
ACL write looks the same in the ACL and the list, but its grant is
`removing`: the record tells the two apart, and any run completes the
removal without asking (ADR-0009). The stopped `kp share remove` exits
3. A later `kp share add` that stops before its ACL write is not such a
state: the topic's ACL already grants others. `kp share list` and
`kp status` show a review not finished; `kp share add` again starts it
at its step 1, `kp share cancel` ends it. A `kp share add` run again with a
reader the entry did not name adds them to the entry and lists the
items of the topic that are released (ADR-0077), for example "3 items were
released while the review named amelia" (or "before", when the entry
did not know its readers), each with its whole fact (#308). For each
the owner chooses "stays released"
or "keep private", which moves it to `/memory/private/` as declined
(step 3).
A release covers the topic (ADR-0014), so an item the owner leaves
keeps its release; the list only offers the owner a second look
(Lukas, 2026-11-25). Without a terminal it names the items and goes
on; `kp item keep-private` declines one. With `--json` the answer
names the items that keep their release in `stayReleased`, also when
the review then waits (`decision-needed`) or the run stops after the
look. What follows rests on ADR-0077. The reader's
grant carries the mark "second look owed" from this run's record write
for it until the look is done:
every item kept private has left the topic, the look found nothing
released, or it ran without a terminal. A run that stops before that
keeps the mark, and the next `kp share add` for the contact offers the
look again before the ACL grants them, also when the topic's first
reader was granted in between: in a terminal it asks, without one it
names the items, which keep their release. The items answered keep private enter
the record on the grant (`kp:keepPrivate`) before the first of them
moves. Every later `kp share add` of the topic, for any contact and
with or without a terminal, moves those still in the topic before its
ACL write, and every removal of the grant (`kp share remove`, `kp
share cancel`, a run that completes a removal) before the grant leaves
the record; a stop leaves them recorded. A stop after the answers
names the items not kept private yet in `notKeptPrivate`, and says
whether their answer is recorded; a stop at the write of the answers
records nothing, and only a next run in a terminal asks again. A
removal of the contact before the owner answered takes the mark with
it. **Assumption** (agent, #219, to confirm): the field names
`stayReleased` and `notKeptPrivate`.

## Items (ADR-0014, ADR-0015, ADR-0016, ADR-0029)

Only the owner tool marks an item declined (ADR-0058), for example
`kp item keep-private`, the answer "keep private" in the review before
the first reader (step 3 above) and in `kp item add`, and `kp item
edit` of an item already declined. No answer to the question of the memory
server or of `kp remember` and `kp promote` declines (specification
1.4, "The confirmation question").

| Command | Does |
|---|---|
| `kp item list [--waiting \| --declined \| --invalid \| --topic <id>]` | Items with identifier, topic, type, state, the first 80 characters, `generatedAtTime` and `attributedTo` (the item's `prov:generatedAtTime` and `prov:wasAttributedTo`), newest first; a waiting item for which no topic could be chosen shows "without a topic" (ADR-0045). `--invalid` lists the items that fail a check of specification 1.1, with the error of the first check that fails |
| `kp item show <id>` | One item in full, with its chain of versions: every item it replaces, directly or through another one (ADR-0084), each after the ones it replaces itself, then the item, then the ones that replace it, in one line forward (where several items replace the same one, only the first found is shown); for an invalid item, the document as stored and the check it fails |
| `kp item release <id>` | Confirms an item (ADR-0015). A waiting item in `/memory/private/` moves to its topic; it is marked released only if the topic has readers, and it loses `prov:wasDerivedFrom` there, as it does where the list of shared topics cannot be read (ADR-0030), and a procedural item is in effect either way (ADR-0029; specification 1.4). An item listed in the review before the first reader is marked released where it lies; one in a topic nobody reads and no review lists is not marked (exit 0, said so), since a release covers the topic's readers, and the review before its first reader asks about it then. An item without a topic is refused with `item-without-topic`: `kp item assign-topic` first (ADR-0045) |
| `kp item keep-private <id>` | Declines an item, marked declined: a waiting item stays in `/memory/private/`; an item listed in the review is moved there (step 3 above). An item without a topic is refused with `item-without-topic`: a declined item must have a topic (ADR-0045), so `kp item assign-topic` first |
| `kp item assign-topic <id> <topic> [--move-if-unread]` | Gives an item without topic its topic, written into `topic`; then the rules of ADR-0014 apply. Refused with `item-has-topic` for an item that has one (`kp item move` instead) and with `topic-unknown` for a topic not on the owner's list. Result: `{status: "assigned", identifier, topic}`. With `--move-if-unread` (from the specification of the app; in the app `move-if-unread`) the command then reads who reads the topic, as `kp share list <topic>` does, and if nobody does and no review before a first reader is open for it, it does what `kp item release <id>` does next: the item moves into the topic and is not marked released, and the result is that of `kp item release`. With a reader, an open review, or a list that cannot be read, the item waits as without the option, with the result above. The option adds no rule: it is the two commands in one call, for the owner who chose the topic; no rule of ADR-0014 holds an item back where nobody reads. Limit: a reader added from another machine between that read and the move finds the item marked released, as `kp item release` marks it then |
| `kp item add <topic> --type <semantic\|episodic\|procedural> <text>` | Enters an item by hand, attributed to the person; a procedural item is confirmed by entering it (ADR-0029); `--occurred-at` for an episode. The keys the policy reads (specification 1.1) are asked one by one, unless a flag gives them: `--sensitivity <low\|medium\|high>`, `--onward-sharing <allowed\|ask\|forbidden>`, `--tag <tag>` (repeatable) or `--no-tags`, and one of `--about-me` (`aboutOtherPerson` `false`, `subject` the owner's WebID), `--about-others` (`aboutOtherPerson` `true`, no `subject`) or `--about-no-one` (`aboutOtherPerson` `false`, no `subject`, for things such as a project, ADR-0046). Without a terminal every one of the four must be given by a flag; a missing one exits 2 with `flag-missing`, naming it. `confidence` is 1, since the owner states it. The secret check does not run: the owner chose to store it (ADR-0032, Limits). Into a topic with readers it shows who reads (ADR-0044) and asks before releasing; without a terminal it needs `--release`. Answered with "keep private", the item is written to `/memory/private/`, marked declined, as any declined item (ADR-0014) |
| `kp item edit <id> (<text> \| --file <path>) [--release --reader <name>...]` (ADR-0070) | Writes a new version of a valid item with the new content (ADR-0070), attributed to the person, with the old item's `confidence` (the edit does not classify again); it keeps the old item's topic, type, `occurredAt` and the keys the policy reads, `subject` included. The content is at most 8000 characters (`content-too-long`). A semantic or procedural item gets `supersedes` naming the old one, which is not changed (ADR-0016); where the old one is withdrawn (below), `supersedes` names the version or versions the old one replaced, else the old one, so the chain holds once the new version is released. An episodic item is corrected as ADR-0029 says: the new one is added, then the old one withdrawn. An old item in a topic with readers (ADR-0044), released or stored, makes the new version released at once, with `releasedAt` now, after the owner said yes: in a terminal the command names the topic's readers (handle, else WebID) and asks `Save it? [y/N]`, and a no saves nothing (`{status: "not-saved", identifier}`, exit 1); without a terminal it needs `--release` with `--reader`, else it answers `decision-needed` with `topic` and `readers` and saves nothing (ADR-0070). The yes holds for the readers named: if they changed when the terminal's answer comes, the command names them again and asks again; with `--release`, `--reader`, once for each reader the person was shown (handle, else WebID), binds the yes the same way, on the command line and in the app (`reader`, a list), and a different set answers `decision-needed` with the current readers. `--release` without any `--reader` is refused with `usage` and saves nothing, in a topic without readers too: a yes names its readers. An old item in a topic without readers makes the new version stored there without `releasedAt`, also where the old one carried it from readers the topic had before, so that the review before the topic's next first reader lists it; nothing is asked. An old item that waits or was declined makes the new version wait or be declined in `/memory/private/` as well, and the old one is withdrawn after it, since nothing in `/memory/private/` replaces (ADR-0016, as `recall` applies it). The secret check does not run, as for `kp item add`. A withdrawn or replaced item is refused with `item-not-valid`. Result: `{status: "edited", identifier, replaces, state}`, the new version's identifier and state |
| `kp item move <id> <topic>` | Moves an item into another topic, signed in as the person; writes first, with `topic` set to the target and without `releasedAt` and `confirmation`, since a release covers one topic (ADR-0014), and deletes afterwards (ADR-0016). An item without a topic is refused with `item-without-topic` (`kp item assign-topic` instead). The rules of ADR-0014 apply to the target as for `promote`: into a topic with readers the item waits for release, a procedural item always asks. In a terminal the command shows the whole fact on a line of its own, however long it is, and the question below it names who reads the topic, and says of every procedural item that it becomes a rule for the owner's agents, with readers or without (#308). An item that waits or was declined drops the items it would have replaced in the topic it was meant for, and the result names them in `dropped` (ADR-0084) |
| `kp item withdraw <id>` | Marks it withdrawn (`invalidatedAt`, ADR-0016) |
| `kp item delete <id> [--keep-earlier]` | Also for an invalid item. Deletes it for good; by default with its earlier versions, every item it replaces, directly or through another one, except one that is still valid and what lies behind it (ADR-0084; an item that waits or is withdrawn names items it does not replace, and leaves those an item in effect replaces as well), which `--keep-earlier` withdraws instead (ADR-0016). Asks before deleting; without a terminal it needs `--confirm-delete <id>` repeating the identifier |

`release`, `keep-private`, `assign-topic`, `move` and `withdraw` refuse
an invalid item with `item-invalid`; only `show` and `delete` handle
it. `kp item release` and `kp item keep-private` take exactly one
identifier. There is no form that decides several items at once, and
no option that confirms everything (choice of 2026-11-22); the one
answer that releases them all is the question of the review before
the first reader in a terminal, step 2 above (2026-11-29).

## Memory (ADR-0028)

`kp remember <content>`, `kp recall <query> [--topic <id> ...]
[--limit <n>]`, `kp promote <id> <topic>`, each with `--agent <name>`
(default `default`). They start the memory server as the agent, as
`kp app` does (ADR-0083), call its tools and print their
result: text by default,
the `structuredContent` of specification 1.4 with `--json`. The
confirmation question of `remember` and `promote` is the memory
server's elicitation, asked on the terminal instead of in a form, with
the same table of answers (specification 1.4, "The confirmation
question"; ADR-0058): one item after the other, its fact whole (the
`title`, #308), a choice by its number
or its words; "release" and "adopt as rule" act as there; "keep
private" and Enter on an item leave that item waiting, never declined;
a question broken off (Ctrl-C) or an end of standard input leaves every
item of the question waiting, also one answered before (Lukas,
2026-12-21). A text given
as `-` is read from standard input, and the answers then come from the
terminal itself. Without a terminal (standard input is not a TTY, or,
for a text given as `-`, the terminal itself cannot be opened) the
command declares no elicitation, so the memory server asks nothing.
**Confirmed** (Lukas, 2026-12-21; proposed by an agent): one item
after the other, a choice by its number or its words, Enter leaving
the item waiting, the answers from the terminal itself for a text
given as `-`, and no question without a terminal. The memory server's
limit of 10 minutes for an answer holds on the terminal too (Lukas,
2026-12-20).
The owner then decides a waiting item with `kp item release` or
`kp item keep-private`.

## Other

| Command | Does |
|---|---|
| `kp sync` | The owner tool's run (ADR-0009): compares and corrects group blocks, grant directories, the list of shared topics with its reading groups and counts, entered agents against profiles and role views, and the source list against the address book: an entry without a contact is reported and removed (ADR-0055); reports what it did |
| `kp status` | Signed in as whom, which Pod, unfinished changes, waiting items |
| `kp app [--port <n>] [--no-open]` (ADR-0063) | Starts the local app (ADR-0063); its server, interface and chat are in [the specification of the app](app.md) |

## Errors

Every error names its cause and the next step, never a secret or item
content. Examples:

| Situation | Code | Message | Exit |
|---|---|---|---|
| Not signed in | `not-signed-in` | "Not signed in as the owner. Run `kp owner login`."; `kp agent replace-default` adds that nothing was deleted and that the password belongs only at the person's own Solid server (specification 1.3, Limits) | 1 |
| No keychain (ADR-0031) | `no-keychain` | "No keychain on this machine; your credentials cannot be stored here." | 1 |
| Pod not set up | `pod-not-set-up` | "No /knowledge-pods/ in this Pod. Run `kp init`." | 1 |
| A document `kp init` writes is missing: the topic list or the list of shared topics (`kp share`, `kp item release`) | `pod-not-set-up` | "The Pod is not fully set up. Run `kp init`." | 1 |
| Decision needed without terminal | `decision-needed` (with `items`; for `kp share add` also `stayReleased`, where the second look left items released) | "3 items need your decision: <ids>. Run `kp item release <id>` or `kp item keep-private <id>` for each." | 2 |
| Write refused because the document changed (412) | `changed-elsewhere` | A grant directory is read and compared again once; the sharing record and the list of shared topics are tried three times (`shared-list-busy`); every other write (a topic ACL, an item) stops at once, and the next run goes on. Then "Changed on another device; run the command again." | 1 |
| Part of a removal not in effect | none: a result with `notInEffect` | "Removal of amelia from team not in effect in 2 of 5 topics; completed on the next run." | 3 |
| Unfinished addition, no terminal, or a topic of it has a pending rename; for an individual reader also a grant `adding` whose ACL does not grant the contact yet, or a grant of a topic whose ACL is missing ("How an entry is kept") | `addition-unfinished` | "Addition of amelia to team not in effect in 2 of 5 topics. Run `kp group member add team amelia ...` to complete it, or `kp group member remove team amelia` to take it back." With a pending rename it names the rename and `kp sync`, which completes it, in place of `kp group member add`. For an individual reader: "Sharing food with amelia is not in effect; run `kp share add food --contact amelia`, or `kp share remove`." For a group grant (ADR-0078): "Sharing project-x with team is not in effect; run `kp share add project-x --group team`, or `kp share remove`." | 2; 0 for a grant `adding`, which asks nothing |
| Topic not empty | `topic-not-empty` | "project-x holds 12 items. Move them with `kp item move <id> <topic>` or delete them with `kp item delete <id>` first." | 1 |
| Start value missing | `start-value-missing` | "No WebID of the owner. Run `kp config set webid <WebID>` or set the variable." | 1 |
| A start value that cannot be used (a broken file, a machine that is no UUID, an agent name that is no local name, an empty model, a WebID, Pod, classification, `chat.endpoint` or `speech.endpoint` that is no https address, http only on this machine, or one that holds a user name or a password; a Pod or endpoint with a query or fragment; `kp app` checks `chat.endpoint`, `chat.model` and `speech.endpoint` when it starts, before it signs in, and stops) | `start-value-invalid` | Names the file and the key, or for the WebID and the Pod the key and what is wrong; never the value, which may hold a secret | 1 |
| `kp config set` with a key not in the table of start values | `config-key-unknown` | "Unknown key. Run kp config show to see the keys; the keys of the classification and of the chat are variables only (KP_CLASSIFICATION_KEY, KP_CHAT_KEY)." Names neither the key nor the value typed | 1 |
| `kp config set classification.*` on a Pod without the preferences document | `preferences-missing` | "The Pod has no preferences document. Run kp init first." Nothing is written, neither in the Pod nor in the file | 1 |
| `kp config set classification.*` on a preferences document that is no Turtle | `preferences-invalid` | "The preferences document in the Pod is no Turtle; nothing was changed. Fix or remove it, then run kp init." | 1 |
| `kp config set classification.*` refused by the Pod (401, 403, 404, another status), or the document sent without a version | `preferences-unwritable` | Names the status; nothing was changed | 1 |
| `kp config set classification.*` whose write may have happened but could not be read back | `not-confirmed` | "The preferences may have been written but could not be read back; nothing was written on this machine. Run the command again." | 1 |
| `kp config set classification.*` that wrote the Pod but not the file on this machine | `config-file-unwritten` | Says that the Pod holds the new value, that the memory server here holds items back until the file agrees, and to run the command again | 1 |
| The account refused email and password (`kp owner login`, `kp setup`, `logout --revoke`) | `login-refused` | "The account refused the email and password. Check them and run the command again." | 1 |
| The profile names no single `solid:oidcIssuer` | `no-issuer` | Names the WebID | 1 |
| The profile of the WebID cannot be read (an error or a redirect) | `profile-unreadable` | Names the WebID and the status, and says to check the WebID in the start values | 1 |
| The account interface names an address on another server | `account-foreign-address` | Says that nothing was sent there | 1 |
| `logout --revoke` for credentials entered with `--manual` | `revoke-unavailable` | "These credentials were entered by hand; delete them on your account page, then run `kp owner logout`." | 1 |
| `kp init` stopped at a resource (specification 1.2) | `setup-stopped` | Names the resource and why; running `kp init` again continues | 1 |
| `kp agent add --default`: the agent document holds other triples than specification 1.3 | `agent-document-differs` | Names the agent; says to check or delete the document | 1 |
| The server asks for a registration token to link the agent (specification 1.3, step 5) | `registration-token-required` | Says that the agent cannot be created on this server; the token is never written | 1 |
| The account refuses to link the agent otherwise | `link-refused` | The server's message, without control characters | 1 |
| The agent's credentials file cannot be written (step 7) | `credentials-file-unwritable` | Names the file and says that the new credentials were deleted again | 1 |
| The agent cannot be entered in an ACL (step 8) | `agent-rights-failed` | Names the ACL; running the command again continues | 1 |
| The profile names another default agent (step 9) | `default-agent-exists` | Names it and points to `kp agent replace-default`; for a value that is no default agent's address it says to take it out of the profile instead. `kp agent replace-default` stops with it for such a value too, but only after the deletion, which it announces before it asks for the password | 1 |
| The new agent signs in but cannot read `memory/` (step 10) | `agent-check-failed` | Names the status; running the command again continues | 1 |
| `kp agent replace-default`: the login to the account fails | the code of the failure | Says before the failure's own message that this run deleted nothing and that any of the agent's credentials that are left still sign in | 1 |
| `kp agent replace-default`: no `/knowledge-pods/` in the Pod of the start value `pod` | `pod-not-set-up` | Says that the credentials are deleted and no new ones were created, and to check the start value before `kp init` | 1 |
| `kp agent replace-default`: a set of the agent's credentials could not be read or deleted | `agent-credentials-left` | Says that a set that is left may still sign in, and why it failed; no new set is created, and running the command again continues | 1 |
| `kp agent replace-default`: the profile cannot be read, or does not name the issuer of the person's sign-in on this machine as its only one | `issuer-changed` | Says that the credentials are deleted and no new ones were created, and to check `solid:oidcIssuer` in the profile; the command announces this before it asks for the password | 1 |
| Creating the default agent: the profile names another issuer than the person's sign-in on this machine (step 3) | `issuer-changed` | Names both servers and says that no credentials were created, and to check `solid:oidcIssuer` in the profile, or to run `kp owner login` if the person changed it | 1 |
| Another step of creating the agent failed | `agent-failed` | Names the step and why | 1 |
| The profile names an issuer that is no https address (http only on this machine) | `issuer-unsafe` | Says that nothing was asked, since the password and the secret would go there | 1 |
| The account interface answered with an error | `account-failed` | Names the HTTP status | 1 |
| Signed in, but the Pod refuses the owner (`kp owner login`, step 6) | `login-check-failed` | Names the status; says that the sign-in is stored and to check the WebID and the Pod | 1 |
| The Pod given for a contact in `kp contact add` is no Pod root, does not answer, or breaks the rules of the source list (specification 1.2: among them a 21st entry, a dot segment, a percent escape, a backslash, an empty segment or one of `;`, `:`, `+`, `@` in its path, an entry that names the owner, and on this machine `localhost`, `127.0.0.1` and `[::1]` as one host, for the Pod root and for the contact's WebID against the owner's) | `contact-pod-invalid` | Names the address and what is wrong; a new contact is added without an entry, and running `kp contact add` again enters one, or, when the source list is full, it says to remove another contact's Pod first; on a run again for a contact that has an entry, the existing entry stays as it is | 1 |
| No Pod at the `pod` start value (`kp owner login`, `kp setup`, step 6) | `pod-not-found` | Names the address; says that the sign-in is stored and to check the start values | 1 |
| The `pod` start value is a folder inside a Pod, not its root | `pod-not-root` | Names the address; says that the sign-in is stored and to check the start values | 1 |
| The `pod` start value is a Pod the person does not control | `pod-not-yours` | Names the address; says that the sign-in is stored and to check the start values | 1 |
| The Solid server did not answer | `server-unreachable` | "The Solid server did not answer. Try again later.", followed by what the command did or may have done, or where it stopped, if it was under way ("Stopped at topics."); when signing in already gets no answer, the sign-in module's message (specification 1.3) | 1 |
| The server of the `pod` start value did not answer (`kp owner login`, step 6) | `server-unreachable` | Names the address; says that the sign-in is stored and to check the start values | 1 |
| The credentials in the keychain are refused or broken | `credentials-invalid` | Says to run `kp owner login` again; never the secret | 1 |
| Signing in failed otherwise, or the token names another WebID | `signin-failed`, `webid-mismatch` | The sign-in module's message (specification 1.3), never the secret | 1 |
| Unknown command or option, or an argument the command does not take | `usage` | Names the kind of mistake and points to `--help`; repeats nothing that was typed, since it may hold a secret | 2 |
| Any other failure | `failed` | The cause, never a secret | 1 |
| An item fails a check of specification 1.1 | `item-invalid` | "urn:uuid:… fails the check item-occurred-at. Show it with `kp item show`, or delete it." | 1 |
| A secret in `kp remember` (ADR-0032) | `secret-found` | Names the kind, never the value; if the text was an argument, adds that it may be in the shell history | 1 |
| A flag that `kp item add` needs without a terminal is missing | `flag-missing` (with `flag`) | "No --sensitivity given; without a terminal every value must be set by a flag." | 2 |
| A group name that exists already, or is empty | `group-name-taken`, `group-name-empty` | "A group named Team exists already. Choose another name." | 1 |
| A group name with a refused character (a control or format character that is no white space, `"`) or more than 100 characters, after white space is collapsed (specification 1.2, "Names") | `group-name-invalid` | "A group name may not hold quotation marks or control characters, and has at most 100 characters." | 1 |
| `kp group add` with an identifier that exists | `group-exists` | "A group team exists already; choose another identifier or rename it with `kp group rename`." | 1 |
| `kp share add --group`, `kp share remove --group` or `kp group member ...` naming a group that no group document, no grant and no block has (a group whose document is missing while a grant or block names it is invalid instead) | `group-unknown` | "No group team. Create it with `kp group add`." | 1 |
| A group document missing while a block or a grant names it, unreadable or not valid, or two groups with one name ("Invalid groups") | `group-invalid` | As a report: "The group team is not valid (two groups are named Team); topics it reads show \"shared, readers not known\" and it gets nothing new until it is put right." For `kp share add --group` and `kp group member add` the same, and nothing is written; `kp group member add` ends with `server-unreachable` when the document gets no answer | 0 as a report; 1 for a command it refuses |
| `kp group remove` of a group with a grant or a block (ADR-0078) | `group-has-topics` | "team reads project-x and food; take them away with `kp share remove --group team` first." | 1 |
| A group block whose group has no grant of the topic in the sharing record (ADR-0078) | `readers-not-known` | A report that names the topic and the group, and that the block was taken out | 0 |
| `kp share cancel` on a topic with a granted reader | `review-has-reader` | "project-x has a reader; use `kp share remove`." | 1 |
| The sharing record or the list of shared topics changed three times while a run wrote it | `shared-list-busy` | "The sharing record or the list of shared topics kept changing; run the command again." The run stops at the step it reached; running it again goes on from there | 1 |
| `kp share add --role`, `kp group member add --role` | `role-agents-later` | "Sharing with a role agent comes after the prototype; use --every-role." | 1 |
| A contact's profile names another default agent than the address book (for `kp share add --contact`, `kp share add --group` and `kp group member add`, a refusal, writing nothing) | `default-agent-changed` | A report, not an error: "amelia's profile names another default agent; it gets nothing until you confirm it with `kp contact add`; removing the old one is preselected." Only a command that would grant that contact something new stops, with exit 1 | 0, or 1 for a new grant |
| A topic's ACL grants a mode to someone the sharing record holds no grant for, the owner and the owner's agents aside (or to a class, a foreign group, an origin) | `readers-not-known` | A report: names the topic, and that the question now says "shared, readers not known" | 0 |
| A grant `granted` that lacks the default agent the address book names, or names that agent while its ACL does not grant it | `replacement-unfinished` | A report: "amelia's new default agent is not in effect in 2 topics; run `kp contact add` with `--confirm-default-agent`." | 0 |
| The comparison of every run finds a group document, edited by hand, that ties a member's agent to a person the topic's group block does not name, or whom neither a contact grant nor the address book names for the agent while one of them names someone else (specification 1.2, "Grant directories") | `person-not-confirmed` | A report: "Could not complete a change of team for project-x (person-not-confirmed)." The run does not enter the group's topic in that agent's grant directory until the group document is put right; what does not check this yet is in specification 1.2. While the address book is missing, not valid or cannot be read, the code of the next row stands instead. **Confirmed** (Amelia, 2026-12-28, review of PR #315): the code and its report. **Assumption** (agent, to confirm): the agent keeps its access meanwhile, unless it counts as an old agent of a contact the document ties it to, which the run removes without this report ("A changed default agent of a member") | 0 |
| The comparison of every run passes over a group's agent while the address book is missing, not valid or cannot be read: one that no contact grant names, whose person it cannot check, or one that the row above describes | `address-book-missing`, `address-book-invalid`, `address-book-unreadable` | A report, for each group and topic: "Could not complete a change of team for project-x (address-book-invalid)." The run enters nothing in that agent's grant directory for the group. **Confirmed** (Amelia, 2026-12-28, review of PR #315): the codes and the report | 0 |
| `kp share add --contact` or `kp group member add` for a contact whose default agent was removed and none confirmed since | `no-default-agent` | "amelia has no confirmed default agent; confirm one with `kp contact add --confirm-default-agent`." | 1 |
| A contact's profile cannot be read (for `kp share add --contact`, `kp share add --group` and `kp group member add`, a refusal, writing nothing) | `contact-profile-unreadable` | A report: names the contact; it gets nothing new until the profile can be read | 0, or 1 for a new grant |
| `kp contact add`: the contact's profile cannot be read as Turtle, or answers with a redirect, too slowly or too much | `contact-profile-unreadable` | "The profile cannot be read as Turtle at that address." Nothing is entered | 1 |
| `kp contact add`: the profile names no default agent | `no-default-agent` | "The profile names no default agent; the person creates one with `kp agent add --default`." | 1 |
| `kp contact add`: the profile names more than one default agent, or one whose address is not accepted (Open points) | `default-agent-unclear` | "The profile names more than one default agent, or one whose address is not accepted; nothing is guessed." | 1 |
| `kp contact add`: the default agent's document does not name the person in `prov:actedOnBehalfOf`, or cannot be read (specification 1.3) | `agent-not-theirs` | "The agent ... does not name this WebID as the person it acts for, so it is not theirs." | 1 |
| `kp contact add --confirm-default-agent` naming another agent than the profile's | `default-agent-mismatch` | "The profile names ... as the default agent, not the one given." | 1 |
| `kp contact add` with a handle another contact has | `handle-taken` | "Another contact has the handle amelia; give another with `--handle`." | 1 |
| `kp contact add` or `kp contact list` on an address book not in the form of specification 1.2; how other commands treat it is an Open point, except for entering a topic in the grant directories of a group's agents (above) | `address-book-invalid` | "The address book is not in the form of specification 1.2; nothing is written." Nothing is guessed from it | 1 |
| The comparison of every run (`kp sync`) finds an entry of the source list whose `kp:sourceOwner` is no contact of the address book (ADR-0055) | none: a report | "The source list named <WebID>, who is no contact; the entry was removed." The entry is removed with a condition and read back; an address book that cannot be read, or a source list that is unusable (reported as below), changes nothing; neither does an address book that is missing while the source list has entries ("The address book is missing; the source list stays as it is."). **Assumption** (agent, to confirm): the text, and that the report has no code | 0 |
| The comparison of every run finds a contact for whom the address book names no default agent while the profile names one, whose profile names no default agent while the address book names one, whose profile names more than one or one whose address is not accepted, or whose profile's agent document does not name the contact | `default-agent-changed`, or `contact-profile-unreadable` for the agent document | "amelia's profile names a default agent, and the address book names none; it gets nothing until you confirm it with `kp contact add`." In a terminal the run asks only: confirm it, or later (later preselected). A profile that names no default agent: "amelia's profile names no default agent that can be used; amelia gets nothing new, and removing the old one with `kp contact add` is preselected", and in a terminal the run asks only: remove the old agent, or later (remove preselected). A profile that names more than one default agent, or one whose address is not accepted, is mostly a contact changing agents midway: "amelia's profile names more than one default agent, or one whose address is not accepted; amelia gets nothing new until it names one", without a question (ADR-0086). An agent document whose server does not answer (a timeout, another status than 404 or 410, no Turtle) is reported as a profile that cannot be read ("amelia's default agent cannot be checked (its agent document cannot be read); amelia gets nothing new until it can"), without a question. An agent document that is gone (404, 410) or names someone else means the agent no longer acts for the contact (ADR-0009): "amelia's default agent no longer acts for amelia (its agent document is gone or names someone else); it gets nothing new, and keeping it until you decide is preselected; without a terminal, remove it with `kp contact add --remove-old-agent`", and in a terminal the run asks only: remove it, or later (later preselected, ADR-0086). This holds only for the agent the address book names; a profile that names another agent whose document does not name the contact, also for a contact without an agent in the address book, is reported ("amelia's profile names another default agent, whose agent document does not name amelia; it gets nothing until that is put right") without a question. In these cases a command that would grant the contact something new refuses with `contact-profile-unreadable`. While the sharing record cannot be used, or is missing while a topic's ACL lets someone read, the run asks nothing, and `kp contact add` with either option stops before it writes anything (`record-missing`, `record-invalid`). A change the owner answered in a run that is not in effect everywhere is reported, every other step goes on, and the run exits 3 with `notInEffect` naming the contact (when the run exits 2 with `addition-unfinished`, its error names the contact in `agentsNotInEffect`). `kp contact add <webid> --remove-old-agent` removes also when the profile names no agent that can be used or cannot be read at all, since removing needs only the WebID; it handles `--pod`, `--no-pod` and the source list as every `kp contact add` does, asking nothing. Both options also take out an agent an earlier run left in the grants, and exit 3 with `notInEffect` where they cannot, also where it still reads after the write (`agent-still-reads`), for example through an ACL of `memory/` changed by hand. `--confirm-default-agent` for a contact whose address book names the agent already completes a replacement not finished, and otherwise reports the contact as existing. **Assumption** (agent, to confirm): the texts, the two-way questions, exit 3 for `kp sync`, the stop while the sharing record is missing, and what the two options do with an agent an earlier run left and with `--pod` and `--no-pod` | 0, or 3 |
| `kp contact add` or `kp contact list` on a source list that is unusable (specification 1.2, "The source list") | `sources-invalid` | "The source list is not in the form of specification 1.2; nothing is written to it." Nothing is written over it; `kp contact add` names the contact as added to the address book when it was | 1 |
| `kp contact add` whose write may have happened but could not be read back | `not-confirmed` | "The address book may have been written but could not be read back; run `kp contact list` to see." | 1 |
| An agent the removal of a contact cannot check, since its agent document cannot be read | `agent-not-checked` | A report: names the topic and whether the agent was removed or kept | 0 |
| `kp topic rename` of a topic with a grant that is not `granted`, or that owes the second look or holds keep private answers | `rename-grant-unfinished` | "A change of who reads food is not finished; complete it with `kp share add`, or take it back with `kp share remove` or `kp share cancel`, before renaming it." | 1 |
| A grant `adding` handled as a first reader ("A first reader") whose ACL grants the contact, where the review cannot ask | `review-unfinished` | A report: "amelia reads food; its review before the first reader is not finished. Run `kp share add food --contact amelia` in a terminal." The review's step 6 ran first | 0; 2 for `kp share add` of that grant without a terminal |
| `kp item release` or `keep-private` on an item without a topic | `item-without-topic` | "urn:uuid:… has no topic. Run `kp item assign-topic <id> <topic>` first." | 1 |
| `kp share add`, `kp share remove` or `kp group member add` naming a contact the address book does not hold | `contact-unknown` | "No contact amelia. Enter them with `kp contact add <webid>`." | 1 |
| `kp share add` or `kp share remove` naming a contact whose WebID or default agent is the owner's WebID (a hand edit of the address book; invariant 2 of specification 1.2) | `contact-is-owner` | "The address book names your own WebID for amelia; nothing is shared or removed. Correct the entry in owner/contacts.ttl, or enter the person under another handle with `kp contact add --handle`." | 1 |
| `kp item edit` (ADR-0070, as the four rows below) on an item that is withdrawn or replaced | `item-not-valid` | "urn:uuid:… is no longer valid; edit the version that replaced it." | 1 |
| `kp item edit --file` with a file that cannot be read | `file-unreadable` | "notes.md cannot be read." | 2 |
| `kp item edit` with more than 8000 characters | `content-too-long` | "The new text has more than 8000 characters, more than remember takes; readers would not see it." | 2 |
| `kp item edit` of an item in a topic with readers, without a terminal and without `--release`, or with `--reader` naming other readers than the topic has | `decision-needed`, with `topic` and `readers` | "food is read by amelia; the new text reaches them at once. Run kp item edit urn:uuid:… with --release and --reader <name> for each of them to save it." | 2 |
| `kp item edit --release` without `--reader` | `usage` | "Give --reader <name> for each reader you were shown, with --release." | 2 |
| `kp privacy edit` with a file that is not valid (ADR-0024) | `privacy-invalid`, with `line` | "privacy.md line 4: <what is wrong>; nothing is written." | 1 |
| `kp item release` or `keep-private` on an identifier no item has | `item-not-found` | "No item urn:uuid:…." | 1 |
| The sharing record is not in the form of specification 1.2 (an addition stops; a removal goes on from the ACL; no group block is taken out) (ADR-0078) | `record-invalid` | "The sharing record is not in the form of specification 1.2; nothing is granted." | 1 |
| No sharing record while a topic's ACL grants a reader or has a group block (ADR-0078) | `record-missing` | "The sharing record is missing while topics have readers; nothing is granted until it is put right." | 1 |
| The list of shared topics is not in the form of specification 1.2 | `list-invalid` | "The list of shared topics is not in the form of specification 1.2." | 1 |
| A topic's ACL cannot be read as Turtle (also `memory/.acl`) | `acl-invalid` | "An ACL the command needs (of a topic, or of memory/) cannot be read; nothing is written." | 1 |
| The review before the first reader finds something in the topic that is no item, or a member the listing cannot name | `not-an-item` | "food holds something that is no item; nothing is granted until it is moved or deleted." | 1 |
| An item, or what the review moves, would go where something else lies | `target-exists` | "Something else lies where the item would go; nothing is overwritten." | 1 |
| The review before the first reader finds the list or the grant changed while it asked | `review-changed` | "The topic or the grant changed while the review asked; run `kp share add` again." | 1 |
| An addition to an ACL whose block for individual grants grants more than reading, where a block besides `#owner` grants Control, or another block names the contact already ("Adding a reader", Assumption) | `individual-block-differs` | "The ACL of food grants more than reading where the contact would go; nothing is granted." | 1 |
| Step 6 could not move what arrived, and the contact could not be taken out of the ACL again | `withdraw-failed` | "The reader may read what arrived during the review; run the command again." | 1 |
| `kp share add` for a contact whose agent another grant of the topic names ("Adding a reader", step 1) | `agent-of-another-grant` | "Another contact who reads this topic has the same agent; nothing is granted, since removing either would take that agent from both." | 1 |
| A document to change came without a version (no ETag), so a conditional write or delete is not possible | `no-version` | "A document came without a version, so nothing was changed on it; run the command again." | 1 |
| A change of a topic's ACL would take the owner's WebID out of it (a guard only: a contact who names the owner is refused before, `contact-is-owner`) | `removes-owner` | "The change would take you out of the topic's ACL, and then nobody could change it again; nothing is written." | 1 |
| `kp share add` for a contact or a group whose removal from the topic is not finished (ADR-0078) | `removal-not-finished` | "The removal of amelia from food is not finished; run `kp share remove` first." | 1 |
| A grant in the sharing record names the owner as contact (a hand edit) | `grant-invalid` | A report: names the topic; the run goes on with the other grants | 0 |
| `kp item release` of a waiting item whose topic has no container (specification 1.2); a topic whose rename is pending is `topic-unknown` (ADR-0041) | `topic-folder-missing` | "The item's topic has no container. Run `kp init` to set the Pod up again." Nothing is moved | 1 |
| `kp share cancel` on a topic without a review to end | `no-review` | "project-x has no review that is not finished." | 1 |
| `kp item assign-topic` on an item that has a topic | `item-has-topic` | "urn:uuid:… is in project-x. Use `kp item move`." | 1 |
| A topic not on the owner's list | `topic-unknown` | "No topic project-y. See `kp topic list`." | 1 |

## Examples

The first run on a new machine, in the order that works:

```text
$ kp config set webid https://server.example/lukas/profile/card#me
$ kp config set pod https://server.example/lukas/
$ kp setup                        # sign-in, Pod and default agent; email and password asked once
$ kp status
```

Sharing a topic with a contact for the first time:

```text
$ kp share add project-x --contact amelia --every-role
project-x has no readers yet. 2 items need your decision:
  [1] "Amelia is allergic to nuts." (health-related, high)  release / keep private? keep private
  [2] "We meet on Tuesdays at 10." (low)                     release / keep private? release
Shared project-x with amelia (every role). 1 item kept private.
```

The same in a script:

```text
$ kp share add project-x --contact amelia --every-role --json
exit 2, {"error":{"code":"decision-needed","message":"2 items need your decision: ...","items":["urn:uuid:8c1f...","urn:uuid:b27a..."]}}
$ kp item keep-private urn:uuid:8c1f...
$ kp item release urn:uuid:b27a...
$ kp share add project-x --contact amelia --every-role --json
exit 0, {"topic":"project-x","reader":"amelia","keptPrivate":1,"released":1}
```

## Open points

- **Open point** (#190): "A first reader" in "Sharing" handles a grant
  as a first reader in more cases than ADR-0054 defines (a hand-edited
  ACL, a topic missing from the list, a grant still `adding` from a
  run that stopped before its ACL write). Both students accept this
  stricter rule until #190 decides whether ADR-0054 states it (review
  of #192, 2026-11-29). **Limit:** a review that runs only out of doubt
  and stops after its ACL write is not handled as a first reader by a
  run that finds the topic on the list and another grant read, so its
  step 6 does not run again; what arrived in that window, the other
  reader already reads (no worse than ADR-0054).
- **Limit** (Amelia's second review of #193, 2026-11-29): an item with
  `prov:wasDerivedFrom` that meets no rule and arrives between the
  review's removal of source addresses (step 4) and the ACL write
  (step 5) is readable with its source until step 6 removes it, which
  follows the ACL write at once. ADR-0030 asks for the removal before
  the ACL write; the window is that of one `remember` and only for a
  writer that keeps the source, which `remember` and `promote` do not
  in a topic with readers.
- **Assumption** (agent, to confirm): the refusal of step 3 of "Adding
  a reader" (`individual-block-differs`), where the topic's ACL exists,
  for a block for individual grants that grants more or less than
  reading, for Control outside `#owner`, and for a contact another
  block besides a group block names already with `acl:agent`. A member
  of a group that reads the topic is no longer refused (#139): ADR-0044
  counts a person who reads both ways once.
- **Decided** (Lukas, 2026-12-19, in the session on #139; recorded as
  ADR-0078, which he accepts or rejects): group grants are
  kept in the sharing record with their state, as individual grants
  are (alternatives with their drawbacks in the ADR: no record for
  groups; a mark in the group document). Until it is accepted, every
  rule of "How an entry is kept, for groups" that names a group grant
  is proposed, and task 5.6 is blocked by it.
- **Confirmed** (Lukas, 2026-12-19, in the session on #139): a group
  without members reads nothing, so the first member of a group that
  is a topic's only reader runs the review before the first reader for
  that topic (ADR-0009; recorded in ADR-0078; alternative,
  not taken: the review only when the group gets the topic).
- **Confirmed** (Lukas, 2026-12-19): a group rename has no pending
  record; the entry is written from the record, so a stop leaves the
  old name only until the next write of the list (alternative, not
  taken: a mark "renamed from" in the group document until the rename
  is done, which only made sense without ADR-0078).
- **Confirmed** (Lukas Kapferer, 2026-12-19, #139): the refusal of `kp share add --group` and `kp group member add` for a
  member with a changed default agent or a profile that cannot be read;
  the codes `group-name-invalid`, `group-exists`,
  `group-unknown`, `group-invalid`, `group-has-topics` and
  `rename-grant-unfinished` and their messages; the numbered steps of
  "Sharing a topic with a group", "Taking a group away", "Adding a
  member", "Removing a member", "Renaming a group" and "A changed
  default agent of a member"; the order (1) to (8) of "The comparison
  of every run" for groups; that sharing a topic with a group that
  already reads it writes nothing; and that the command says how many
  released items a new group or member will read (ADR-0014).
- **Assumption** (agent, to confirm): `kp contact add` accepts a
  default agent only at an https address, or at an http address on
  this machine when the profile lies on this machine too, and only
  with characters no shell reads, since the address is printed in a
  command the owner may run (`default-agent-unclear` otherwise). It
  proposes a handle from the letters and digits the profile's name
  begins with, none when they are one of `i`, `me`, `my`, `you`,
  `your`, `user`, `assistant`, `system`, `ich`, `du`, `sie`, `wir`,
  `we`, `nutzer`, `benutzer`, `anwender`, `human`, `owner`, `agent`,
  which `recall` would print as the person's name (the **proposed**
  ADR-0073), and keeps the name on one line, without control
  characters, at most 200 characters.
- **Open point**: how a command other than `kp contact add` and
  `kp contact list` treats an address book not in the form of
  specification 1.2 (removals, the comparison of every run except for
  entering a topic in the grant directories of a group's agents,
  "Errors", and for taking one out, specification 1.2, "Grant
  directories"); it
  follows with the commands that read it (task 4.1, part 2; task 5.1).

- **Confirmed** (Lukas, 2026-11-29, review of the pull request of
  ADR-0055): the flags `--pod` and `--no-pod` of `kp
  contact add`; that the profile is read for `pim:storage`
  (`http://www.w3.org/ns/pim/space#storage`) on the contact's WebID,
  which specification 1.3 does not name yet; that a profile naming
  several storages, or none, proposes nothing and the owner gives the
  Pod; that the Pod check is sent without signing in and only after
  the owner saw the address, with the code `contact-pod-invalid`; that `kp contact add` for
  a contact that exists enters, changes or removes its entry; the order of the
  two writes in `kp contact add` and `kp contact remove`; that `kp
  contact list` shows the Pod. Asked by him in the same review and
  added: a re-run without `--pod` or `--no-pod` keeps the entry and
  reports it, and a terminal preselects the current answer; a root
  that answers 401 or 403 is "not checked" and entered on
  confirmation; an entry that names the owner is refused; a proposed
  Pod root follows the rule for a default agent's address.

- **Decided** (ADR-0054, accepted by both students on 2026-11-28,
  #176): how an entry is kept for individual readers ("Sharing"): a
  sharing record, readable by the owner only, holds each grant and its
  state, and the entry counts its grants; the options weighed and their
  drawbacks are in the ADR.
- **Confirmed** (Lukas and Amelia, 2026-11-28, review of #178): three
  tries of a conditional write; the codes
  `shared-list-busy`, `default-agent-changed`, `readers-not-known`,
  `replacement-unfinished`, `agent-not-checked`, `no-default-agent`,
  `contact-profile-unreadable`, `review-unfinished`, the message of
  `addition-unfinished` for an individual reader and its exit 0, and
  `role-agents-later` and their messages; the flag `--remove-old-agent`
  of `kp contact add`; `If-None-Match: *` for a new
  address book or record.
- **Assumption** (an agent's choice, to confirm in the review of the
  pull request, #164): the codes `config-key-unknown`,
  `preferences-missing`, `preferences-invalid`, `preferences-unwritable`,
  `not-confirmed` and `config-file-unwritten` and their messages;
  that `kp config set` of the classification writes the Pod before the
  file, so that a failed sign-in changes nothing (Lukas, 2026-11-28);
  that it refuses an endpoint that is not https (http only on this
  machine) or holds a user name, a password, a query or a fragment,
  the one rule that `kp init` and `kp config set` apply, since a query could hold a key and the preferences lie where
  every agent reads (ADR-0039); that `kp config show` shows a
  value a reader could not use as `invalid`, without the value; and
  that it warns when a variable overrides the key it set.
- **Confirmed** (Lukas, 2026-11-29): `kp config set
  classification.endpoint` says when the endpoint is not on this
  machine that what the classification is given will be sent there
  (ADR-0056).
- **Open point** (task 5.2, #115): the memory server takes the
  endpoint of the start values as it is and only compares it with the
  preferences; a value the rule refuses cannot stand in the Pod, so it
  holds items back. Once a model classifies, the server checks the
  endpoint with the same rule before it sends anything there.
- **Open point:** what removing a contact does to grants and role
  views (#42); the prototype refuses while the contact is a member or
  reader.
- **Confirmed** (Lukas and Amelia, 2026-11-23): the commands `kp config show/set` and `kp settings
  show/set`, and the keys and variable names in the table of start
  values.
- **Confirmed** (Lukas and Amelia, 2026-11-23): the name `knowledge-pods owner <machine>` for the
  person's credentials with the start value `machine`, the clean-up in
  step 3 limited to this machine's sets, and that `kp owner logout`
  without `--revoke` deletes only the keychain entry (review of PR #101,
  point 1).
- **Confirmed** (Lukas and Amelia, 2026-11-24): `kp share cancel` for
  a review that was not finished; `kp item add` into a topic with
  readers asks before releasing; the error codes and the `--json`
  error form of this specification (review of PR #101, points 4, 6,
  7). That point also confirmed a secret check on `kp item add`, which
  contradicts ADR-0032 (accepted: an item entered by hand is not
  checked); Lukas chose on 2026-11-25 to follow ADR-0032 (alternatives:
  keep the check, or warn and ask, each needing an ADR that amends
  ADR-0032).
- **Confirmed** (Lukas and Amelia, 2026-11-24): `kp item add` answered
  with "keep private" writes the item to `/memory/private/` as
  declined; `kp group rename` exists; the error codes
  `group-name-taken`, `group-name-empty`, `review-has-reader` and
  `item-without-topic`. The sheet also confirmed that step 5 of the
  review enters the topic again after a cancel from another device;
  Lukas replaced that on 2026-11-24 by the limit to one device at a
  time (below).
- **Decided** (ADR-0044, accepted by both students on 2026-11-25): the owner
  changes access from one device at a time in the prototype; the next
  run repairs a topic left readable off the list, runs step 6 of the
  review and reports it.
- **Confirmed by Lukas** (2026-11-25, each with its alternatives laid
  out):
  - a stopped last-reader removal counts as a review not finished and
    is the one removal not completed without asking (alternatives:
    complete it automatically; record which run was under way).
    Replaced by the ADR-0054: the sharing record tells it
    apart, and any run completes it;
  - `kp share cancel` tests only "on the list, no ACL grant"; `kp
    share remove` of a reader not yet granted changes only the entry
    and ends the review when no named reader is left (alternative:
    refuse). Replaced by the ADR-0054: cancel also covers a
    review that is in the record only, and a removal changes the record
    too;
  - a review continued with another reader lists the items released
    while it named other readers, and the owner keeps or declines each
    (alternatives: only say so; ask about all of them again, which
    ADR-0014 rejected and would need an ADR amending it);
  - `kp item add` asks the four keys one by one, flags set them, and
    without a terminal all four flags are required, with
    `flag-missing` (alternatives: cautious defaults, the
    classification, open defaults); about whom offers three choices,
    `--about-me`, `--about-others` and `--about-no-one` (alternative:
    two, with "me" also meaning no one, against ADR-0046);
  - a rename enters the new name in the list only for a topic with
    readers or a review not finished (alternative: always);
  - item text from standard input with `-`, an argument with a
    warning (alternatives: standard input only; argument only);
  - memory commands without a terminal leave items waiting, exit 0
    and name no owner command (alternatives: an error with or without
    the commands);
  - `kp topic rename` reports the tags and lines of `privacy.md` that
    keep the old name and offers to replace them after the owner's
    yes (alternatives: replace without asking; say nothing);
  - `kp topic remove` takes the entry off the list of shared topics
    last (alternative: first).
- **Confirmed by Lukas** (2026-11-25, explained as having no real
  alternative): the error codes `no-review`,
  `item-has-topic` and `topic-unknown`; `--about-me` also sets
  `subject`; `kp item move` sets `topic`, drops `releasedAt` and
  `confirmation` and refuses an item without a topic; the question
  goes to standard error only; `kp group rename` to a case variant of
  the group's own name is allowed (from #139).
- **Decided** (ADR-0041, accepted by both students on 2026-11-25): a rename
  rewrites `topic` in the copies and in the items of
  `/memory/private/` that name the old topic.
- **Confirmed** (Lukas and Amelia, 2026-11-23): `kp item move` as an owner command, so that emptying
  a topic runs signed in as the person rather than through `kp
  promote` as an agent.
- **Confirmed** (Lukas and Amelia, 2026-11-23): an unfinished addition is answered by running the
  command that made it again, or its opposite, instead of a command of
  its own.
- **Confirmed** (Lukas and Amelia, 2026-11-23): every command that changes access runs the
  comparison of ADR-0009 first; it reads every group document and ACL
  each time (ADR-0009, Consequences).

## Not verified

- Hidden prompts and the TTY check on Windows (ADR-0023, untested
  platform).

## Links

- ADR-0002, 0003, 0006, 0007, 0009, 0014, 0015, 0016, 0024, 0028,
  0029, 0031, 0032, 0035, 0039, 0041, 0042, 0044, 0045, 0054, 0077,
  0078
- Specifications 1.1, 1.2, 1.3 and 1.4
- Plan task 5.6 (groups, M4); ADR-0078
- Plan tasks 2.0 (#99), 3.4 (#91), 4.1 (#94)
