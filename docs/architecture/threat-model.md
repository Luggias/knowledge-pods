---
summary: Who the design protects against whom, which mechanism enforces each protection (Solid server, our code, a model, a person), the three levels on which contextual integrity is supported, and the limits the ADRs accept.
read_when:
  - Making or reviewing any decision about access, sharing, confirmation or agents.
  - Writing the parts of the report about privacy, security or limitations.
  - Claiming that the system prevents something.
---

# Threat model

> **Status:** collects what ADR-0001 to ADR-0019
> decide and accept about protection, and the Project Pod rules of
> ADR-0079 to ADR-0081 (accepted). It adds no decision. Where it names
> a gap that no ADR covers, it marks it as an open point.

## What is protected

| Asset | Why it matters |
|---|---|
| Memory items | Personal facts about the owner and about third parties |
| Who may read what (ACLs) | Deciding this is the owner's right |
| Group membership and roles | Who is in "family", and which areas of life a person keeps apart, is personal information itself (ADR-0003, ADR-0007) |
| The owner's confirmation | It is what makes an item readable by others (ADR-0014, ADR-0015) |
| Credentials of agents | Whoever holds them acts as the agent (ADR-0008) |

## Trust boundaries

1. **Owner's Pod and Solid server.** Trusted to store data and enforce
   ACLs. The owner's Solid server is the only place where access is
   enforced for the owner (ADR-0003).
2. **Owner tool.** Runs as the person. The only component allowed to
   change access (ADR-0009).
3. **Memory server.** Runs as an agent. Receives text written by other
   people, so it is treated as possibly misled: it can read and write
   memory and cannot change access (ADR-0005).
4. **The app's page (ADR-0063).** Runs in the user's
   browser and shows text written by others and by a model next to
   the controls that change access. It holds no Solid token; it reaches
   the app's server only with the token of this start.
5. **Model and harness.** Outside our control. Their output is never
   taken as the owner's decision (ADR-0012, ADR-0015), except an
   `accept` that a harness or a hook gives through elicitation, which
   the memory server cannot tell from a person's (Limit, ADR-0058,
   proposed).
6. **Reader's side.** Software and machine of another person. The owner
   controls nothing there (ADR-0002, ADR-0012).

## Who the design protects against

| Threat | Protection | Enforced by | Decided in |
|---|---|---|---|
| A reader reads a topic not shared with them | ACL per topic | Solid server | ADR-0003 |
| A session in one role reads what was shared for another role | Grant to the agent of that role; the session holds no credentials for it | Solid server | ADR-0005, ADR-0006 |
| A misled model changes who reads what | Agents hold no `acl:Control`; access is changed only by the owner tool | Solid server | ADR-0005, ADR-0009 |
| The owners of an organisation's group add someone who then reads a Project Pod or a personal topic | A new WebID in the group gets no access until a Project Pod owner says yes, or the personal Pod's owner confirms in a review | Our code (owner tool) | ADR-0079, ADR-0080 |
| Two owners of a Project Pod remove each other at once | The removal is a write of the root ACL conditional on the version that counted more than one owner; the containers follow only after it succeeded | Solid server (conditional write), our code | ADR-0079 |
| A misled model claims the user agreed | No tool parameter for a confirmation; the answer comes through the protocol or the owner tool | Our code | ADR-0015 |
| A harness answers a question to the user by itself | The question in the conversation is switched off for a harness that may answer `accept` by itself (#26); a no from the form is never final, and only the owner tool declines for good (an agent with a shell can still run `kp item release` or `kp item keep-private`, Limits below); agents may not write the project's Claude Code settings files and `.mcp.json`, so they cannot add a hook or change the memory server's launch command there with their file tools, once the permission rule is in place (ADR-0058) | Our code; Claude Code's permission rules in this repository (after ADR-0058) | ADR-0015, ADR-0058 |
| A misled model writes a sensitive item into a shared topic | Hold-back rule; list of shared topics; fails closed | Our code | ADR-0014 |
| An item becomes readable through a later grant without the owner seeing it | Review before a topic gets its first readers; run whenever the owner tool cannot rule out that a grant is a first reader (ADR-0057); it also lists an item whose classification `remember` saw as uncertain, stored with the item in `uncertainty` and read by rule 3 (specification 1.1) | Our code (owner tool) | ADR-0014, ADR-0057, ADR-0059 |
| A model overwrites or deletes memory by mistake or under influence | Items are replaced, never overwritten; the check never withdraws or deletes; deleting only in the owner tool; a fact never replaces a rule, whoever wrote the link, so no fact takes a rule out of effect (a writer with the agent's rights can still place an unconfirmed rule, #168) | Our code | ADR-0016, ADR-0052 |
| Text from another person's memory steers the reader's agent (memory poisoning) | Items of others returned apart and marked as data; procedural memory only after adoption | Our code (marking), model (respecting it) | ADR-0012 |
| One contact's Pod pushes another contact's items out of the reader's `recall`, with many items, long items, words that match the query better or dates in the future | One cap per call over the items of all Pods of others; the Pods take turns for the cap and for `limit`, each ranked on its own; whether a Pod is searched depends on its own number of items against an equal part of `returnAllUpTo`; the characters the own items left are shared, each Pod first an equal part; both parts divide by the Pods the reader gave, so no contact's items change another's part; and an item of others is never cut. The cap still ends at the first item that does not fit it, for every Pod, and once one Pod is above its part `limit` holds for every Pod, so one contact adding an item can cut another's items to their turns of `limit` (report notes, limitations) | Our code (`memory`) | Specification 1.4 (#220) |
| The servers of the reader's contacts, or many contacts, take up the memory or the time of the reader's memory server | What `recall` reads from a Pod of someone else is bounded (specification 1.4: among them 10 seconds, 1000 items per container, 1,000,000 bytes per answer and 10,000,000 per Pod), and a source list holds at most 20 entries: one with more is unusable as a whole, and no Pod of it is read. One call may still read about 200 MB, all at once (report notes, limitations) | Our code (`memory`) | Specifications 1.2 and 1.4 (#97) |
| A reader passes an item on | `onwardSharing` returned with every item | Model; not enforceable | ADR-0011, ADR-0012 |
| A copy of another owner's memory outlives a revocation | Nothing is kept between requests | Our code | ADR-0017 |
| Group membership becomes public | A personal group's document readable by the owner only; a shared group's by its owners, the owners of its Pod and the people they granted it to; groups written out in ACLs | Solid server | ADR-0003, ADR-0079 |
| Others learn which roles a person has | Role views per contact; profile names the default agent only; a shared group's document shows the agents listed for each member to everyone it is granted to | Solid server | ADR-0007, ADR-0079 |
| A contact sends a message in the name of another | One inbox container per contact | Solid server | ADR-0018 |
| A sender changes a message already in the inbox, or a team member adds to another's item | `acl:Append` on the container only, never inherited | Solid server | ADR-0018, ADR-0001 |
| A model moves a private or declined item into a shared topic | `promote` out of `/memory/private/` always asks; a declined item cannot be promoted | Our code | ADR-0013 |
| A contact's message steers what is sent back | Outgoing messages put together by code from confirmed fields | Our code | ADR-0018 |
| A stopped change leaves access half-done unnoticed | Desired state, read-back, status shown; on the next run a removal is completed and a change that gives access is asked again, except an individual grant stopped before its ACL write, which only `kp share add` completes; an individual grant is recorded with its state in the sharing record before the ACL changes; a grant that owes the owner the second look is marked so before anything is asked, so that after a stop the next `kp share add` for the contact asks again in a terminal before the ACL grants them (without a terminal the items keep their release), and the owner's keep private answers enter the record before anything moves, so that every later addition of the topic, with or without a terminal, and every removal of the grant moves them first; this holds only while the ACL does not grant the contact and the record is not lost, and a stop at the write of the answers records nothing (ADR-0077); under ADR-0078 a group's grant is recorded in the same way, so that a stopped removal from a group is completed by the next run and an addition stopped before its ACL write is completed only by `kp share add --group` | Our code (owner tool) | ADR-0009, ADR-0042, ADR-0054, ADR-0077, ADR-0078 |
| The owner's agents, and whatever sees what they see (the client that shows the question, the model and its provider if the client passes the question on, a process holding an agent's credentials), learn the names of the owner's groups and which topics each reads | The list of shared topics names groups by name and individual people only as a number, never a member or a contact; the owner tool warns when a group is named; the entries stay out of tool results, errors and logs | Our code (owner tool, memory server); the owner (choice of names) | ADR-0044 |
| A model that saw the question writes group names into an item that others read, so that readers learn the owner's groups | The hold-back rules of ADR-0014; nothing beyond them | Model; not enforceable | ADR-0044 (Limits), ADR-0014 |
| Another web page or a rebound host name calls the app's local interface, which runs owner commands as the person | The server listens on 127.0.0.1 only, refuses a request without the token of this start or with a foreign `Host`, and sends no CORS headers | Our code (`app`) | ADR-0063 |
| Text from another person's memory, or from a model, runs as script in the app's page and changes access through its interface | The page writes text, never HTML; a Content-Security-Policy without inline scripts or `eval`; a lint rule and a test with markup in every view | Our code (`app`), the browser | ADR-0063 |
| The chat's model is steered by another person's memory into an owner action | The chat has only the memory server's tools; what the person reads in the app is never passed to the model | Our code (`app`, memory server) | ADR-0062, ADR-0005 |
| Two devices of the owner overwrite each other | Conditional writes | Solid server (tested on CSS 7.1.9 and 7.3.0) | ADR-0009 |
| An expired or ended session sends the agent's requests without a token, unnoticed: it reads only what is public and takes a peer for empty, or writes anonymously where anyone may write | The signed-in fetch renews before it sends and sends nothing when it cannot | Our code (`signin`) | ADR-0008; specification 1.3 |
| A variable or a project's configuration on the machine names a foreign Pod as a contact's, so that its items come back as that contact's data and it receives the agent's signed-in requests, and the person's own from the app, which reads "Shared with me" signed in as the person (ADR-0063) | The Pods of others are named only in the source list of the own Pod, which the owner tool writes after the owner confirmed each Pod (`kp contact add`); no start value or variable names one. The agents can read the list and cannot write it. Code that the project's configuration runs inside a server (`NODE_OPTIONS`) can use the person's keychain entry and write the list: there the boundary is the harness (below) | The Solid server (the ACL of `settings/`); our code (owner tool, memory server) | ADR-0055 |
| An entry of the source list names the owner, or a Pod root or a container in a grant directory hides a path in dot segments or percent escapes, so that a foreign Pod's items come back as the owner's own, or a third Pod's containers are read as the contact's | `kp contact add` refuses an entry that names the owner and a Pod root or WebID with dot segments, percent escapes, backslashes, empty segments or the characters `;`, `:`, `+`, `@`; such an entry makes the whole list unusable; roots and WebIDs are compared after parsing with the parser that fetches, and `localhost`, `127.0.0.1` and `[::1]` as one host; a listed container is read only at an address built from a topic identifier | Our code (owner tool, memory server) | ADR-0055; specification 1.2 |
| A foreign server (a peer Pod) answers 401 to make the agent sign in at the user's issuer whenever it likes, and to use up the one sign-in a minute, so that a real 401 of the own Pod is not repaired | The signed-in fetch signs in again only for a 401 from the origin of its issuer or of its WebID; any other 401 is returned as it is | Our code (`signin`) | Specification 1.3 (review of PR #184) |
| A foreign server (a peer Pod, the host of a Project Pod) redirects a request of the agent to the user's own Pod, where the signed-in fetch repeats it: the agent reads the user's data as the peer's, or overwrites an item | The signed-in fetch and Solid access follow no redirect, and in the packages' source outside Solid access in `core` a `fetch` is called only through `noRedirect` or with the flag in the call, checked by a lint rule; `list` returns only members inside the container | Our code (`signin`, `core`, the lint rules) | No redirect: ADR-0048 (#136); outside `core`: ADR-0061 (#141); the `list` filter: confirmed by Lukas, to confirm by Amelia (specification 1.3) |

## Who the design does not protect against

These are accepted limits. Each is stated in the ADR named.

| Not protected | Why | ADR |
|---|---|---|
| A reader who wants to use what they read in another role | The reader holds the credentials of all their roles and can read as themselves | ADR-0005, ADR-0006 |
| A reader who passes an item on | `onwardSharing` is a soft guardrail | ADR-0012 |
| What a reader already read, after a revocation | It stays in their model's context and memory | ADR-0017 |
| The model provider of the reader | What a reader recalls is sent to the provider of the reader's harness | ADR-0012 |
| A hosted classification provider the user chooses | It receives what the classification is given (memory content, similar items, the topic list) and may keep it; the documented setup is local | ADR-0056 |
| The check before a write sends stored items to the model of the classification | It receives the content of up to five own items per fact, and of the item `promote` moves with up to five of the target, valid or waiting (ADR-0074, proposed), also items no model saw before: entered or edited by hand, held back under a mismatch, or stored before the endpoint was changed; an item the secret check flags is never sent | ADR-0016, ADR-0056 |
| A stored item steers the check before a write | Text in an item can make the model answer `nothing`, so facts of that topic are not stored and items are not moved into it, or `replace`, so that an older fact of the same topic goes out of effect; the agent is told which item holds the fact or was replaced, and withdrawing the new item undoes it. Replacing a rule, an episode or another topic's item is refused in code. A waiting item that `promote` files can take an item it named before out of effect; the agent is told only if the check finds that item (ADR-0084, Limits) | ADR-0016, ADR-0074 (proposed, Limits); specification 1.4 |
| Third parties an owner writes about | Rule 4 asks the owner; the third party's own rules never apply | ADR-0014 |
| An owner who changes access with another Solid client | No review, derived documents wrong until the owner tool runs | ADR-0009, ADR-0014 |
| Anyone who copies an agent's secret | It does not expire until deleted; it cannot change access. `kp agent replace-default` deletes the default agent's credentials of every machine; a token already issued for them lasts up to ten minutes more | ADR-0008, ADR-0085; specification 1.3, Limits |
| Anyone who has a lost machine of the person | It holds the agent's secret (above) and may hold the person's own, with full control of the Pod, and a browser signed in to the account, which until that session ends can create new credentials, add a login of its own to the account and enter another owner of the Pod; the last two stay until the person removes them on the account page, as the command says. `kp agent replace-default` ends the agent's only; the person deletes their own on the account page and undoes what was changed with it. An app signed in from that browser, as the agent or as the person, keeps its access for up to 14 days; neither step ends it. If the profile was changed to name another server, `kp owner login` on a new machine would ask for the account password there; `kp agent replace-default` warns of it when it sends the person to that login. On a machine with a sign-in, the agent commands ask for the password only at the server of that sign-in. With the person's own secret, credentials for the agent and for the person can also be made in another account of the same server. The person does not see those, and nothing the person deletes ends them; only whoever runs the server can. The servers this project starts refuse this; the hosted one does not | ADR-0031, ADR-0085; specification 1.3, Limits |
| A process of the user that reads the person's secret from the keychain, for example a coding agent with a shell or an npm install script | Only macOS limits the entry, and only to Node.js programs: any Node.js script of the user reads it; the secret holds full control of the Pod until the person revokes it on signing out or on the server, and can outlast that through another account (the row above on a lost machine) | ADR-0031, ADR-0085 |
| An entry of the source list names a Pod that is not the contact's, entered by the owner in error, from a profile that names someone else's Pod, or by a session with a shell that runs `kp contact add` with the person's keychain entry | Nothing ties a WebID to a Pod beyond the owner's confirmation. That server's items come back as the contact's, marked as data of someone else; it receives the agent's signed-in requests, whose token it cannot use elsewhere | ADR-0055, ADR-0012, ADR-0008, ADR-0039 |
| The server of every contact in the source list learns the WebID of the agent the session runs as, a role agent's too that the contact was never shown, and when the user recalls | The agent must ask that server; role views decide what a contact is shown, not whom the agent asks | ADR-0055, ADR-0007 |
| Every agent of the owner, and the model and its provider behind it, learn the contacts the owner reads from: their WebIDs and Pods in the source list, and in the result of `recall` when such a Pod cannot be read; with the proposed ADR-0073 also the handle the owner gave each of them, in the list and on every line of theirs in `recall` | The agent must know where to ask, and whose an item is; only contacts the owner chose to read from have an entry. Against the driver of ADR-0044, which keeps contacts from the agents | ADR-0055, ADR-0044, ADR-0073 (proposed) |
| The handle the owner gave a contact misleads the reader's model, for example "you" typed by hand, or a word the list of words that get no proposal misses, proposed from the first word of the contact's profile name (the proposed ADR-0073) | No handle is proposed from a word that names the reader, the writer or a role; the owner sees the handle before it is written, in the terminal's question or in the command printed without a terminal, and can give another, but `--confirm-default-agent` without `--handle` takes the proposal as it stands; it is unique in the address book and holds only small letters, digits and hyphens, so it cannot read as a sentence or a quote, and the WebID stays in the head of the contact's items. It decides nothing about access | ADR-0073 (proposed); specification 1.2 |
| A session or a variable that changes the start values on the machine, a project's MCP configuration among them | The classification endpoint and model are compared with the preferences document in the Pod; on a difference no model is called: `remember` holds the whole content back without a topic, marked `classifier-mismatch` in `uncertainty`, so neither the content nor the key leaves the machine; once the owner gives the item a topic, the review before that topic's first reader lists it, and `promote` counts every topic as in `always_ask` (specification 1.4, option A; ADR-0059). The memory server starts only if the agent's WebID, from the token of its credentials file, lies in the Pod that `pod` names (specification 1.4), so a changed `pod` alone stops it. A changed credentials file as well points it at another Pod, which then receives every fact and can give its items as the owner's rules. The server takes its home folder from the user account, not from `HOME`, so a plain variable no longer points it at another file; on Windows `APPDATA` still decides. Whoever sets the variables or the command of an MCP server, for example through `NODE_OPTIONS`, can still run code inside it: the boundary is the harness, which asks before it starts a server from a project's configuration. The memory server does not read `webid` | ADR-0039, ADR-0005, ADR-0059 |
| An agent, or anyone with its credentials file, that changes the stored values of an item in the owner's Pod | The owner's agents have Write on `memory/`, so they can lower `confidence`, set `releasedAt`, or remove the mark of an uncertain classification, and the item then passes the review before the first reader on that account | ADR-0059, Limits; #191 (open); the Write right: ADR-0005 |
| Two runs of the owner tool that change access at once, for example on two devices | A topic can be readable while it is off the list of shared topics, or a reader missing from its entry, until the next run repairs it; items written in between may have been readable without a question. In the prototype the owner changes access from one device at a time | ADR-0044 |
| Another program of the user that reads the app's token from the arguments `kp app` passed to the browser | It can call the interface as the person while the app runs; such a program can read the keychain entry anyway. The page takes the token out of its address on load, so it stays in no history | ADR-0063, ADR-0031 |
| Another account of the same machine that lists processes (`ps`) while the browser started by `kp app` runs | It sees the token in that browser's arguments and can call the interface as the person. Not addressed: the prototype runs on a machine of one person | ADR-0063 |
| Whoever reads the terminal `kp app` ran in, or its scrollback | The page's address with the token is printed on standard error; with it the interface can be called as the person while the app runs | ADR-0063 |
| `POST /api/logout` in the app | It deletes the sign-in from this machine only, as `kp owner logout` without `--revoke`; a copy of the secret taken before stays valid until the person revokes it | ADR-0063, ADR-0031 |
| Text that becomes HTML in the app's page despite the rendering rules | Scripts stay blocked by the policy, but inline styles are allowed for the composer's effects, so such text could restyle the page, for example hide or imitate a control | ADR-0065, ADR-0063 |
| A speech endpoint on the network that the user sets | It receives every recording the person makes with the microphone; the documented setup is local | ADR-0066 |
| A link in a memory written by an agent or shared by someone else | Its text can name one place and lead to another; the page shows the host beside the text and opens it in a new tab without access to the app's page | ADR-0069 |
| A fact said in a chat context, fitted by the classification into one of its topics that others read | The chat context offers only its topics, so the classification may choose a shared one instead of none; only the rules of ADR-0014 hold it back | ADR-0071 (proposed), ADR-0014 |
| The owner's own edit of an item in a topic with readers | The rules of ADR-0014 do not run over it: once the owner says yes to the named readers (a yes that names none is refused), they see the new text, also a detail the rules would have held back. The new version keeps the old keys the policy reads, so a reader added later gets it without a question too | ADR-0070, #191 |
| A hosted chat model the user chooses | It receives the conversation and every memory `recall` returns, others' memories included, and the time zone and local time of the computer (specification of the app, "The chat loop"; the server takes that time, or the part of it that names the time zone, out of a `remember`; a clock time the model leaves in or words anew reaches the Pod and the topic's readers, and with the time the Pod saves gives the offset; copies with other capitals or apostrophes, and an earlier line's offset from before a change to summer or winter time, are not caught either); the app names its host before the first message and sends nothing until the person confirmed it; the page shows that notice, the server does not refuse a request made without it; the documented setup is local | ADR-0062 |
| A defect in the app's server | The chat's loop runs in the process that is signed in as the person. That it reaches memory only through the memory server is kept by our code (the loop is given the MCP client and the model's endpoint only), not by the Solid server | ADR-0062, ADR-0063 |
| Whoever uses the browser profile the app's page ran in, or a page later served at the app's address (`http://127.0.0.1:<port>`) | The list of shared memories the person has seen stays in that browser's `localStorage` after the app stopped: item identifiers under the person's WebID, no content | ADR-0063; specification of the app |
| A visitor at the presentation's stand | Can log the stand's person out in the app; the sign-in is gone from that laptop until one of us signs in again. The Pod is not changed | ADR-0064 |
| Whoever takes the stand's server key from the presenting machine | The stand's Solid server shows a certificate from an authority made for the stand, which both laptops give Node (`NODE_EXTRA_CA_CERTS`); the authority's key is deleted once the certificate is signed, but with the server's key someone can pose as the stand's Solid server to the Node processes given the authority (on both laptops) until the certificate ends (14 days) | ADR-0064 |
| A chat context, against a defect in the memory server or another program with the agent's credentials | The chat context is enforced by the memory server's code alone; the agent's access in the Pod covers every topic in every chat context | ADR-0071 (proposed), ADR-0005 |
| A secret without a recognisable form | The pattern check of `remember` and `promote` finds only known forms; a card number or an IBAN in a form it does not know (dots or slashes between its groups, for an IBAN also hyphens or lower case) is stored with its sentence, also when the model splits it into several tags, since the tags joined are not checked for numbers (a card number kept as one tag, `remember` rebuilds with hyphens and refuses; an IBAN it does not). In an item entered by hand, `promote` also misses a card number or an IBAN in any form that is spread over several tags, entries of another list or fields of an object, one in such an unknown form in a single tag, which it checks as it stands, digits written in the form of an item identifier (`urn:uuid:` and a UUID) or, as its author, of the WebID of a role agent of the own Pod, which it leaves out, a number with a fraction, most card numbers of more than 16 digits stored as a JSON number, which is rounded when read, and a password whose first word has fewer than 4 characters, whose name is a value itself or a key the pattern does not know, or which is itself a key name (specification 1.4, "The secret check" and "`promote`") | ADR-0032 |
| A misled model that re-stores private content | It can `recall` a private item and `remember` its content as a new fact | ADR-0014 |
| A hook that answers the question by itself (`Elicitation`) or rewrites a person's real answer before it reaches the server (`ElicitationResult`), in the user's own settings (`~/.claude/settings.json`) or set up by the user; another harness or a process the agent starts | Its `accept` releases an item without a person, in every topic, also in a topic in `always_ask`, and the memory server cannot tell; the permission rule binds Claude Code in this repository only. An agent with a shell can also run `kp item release` or `kp item keep-private` with the person's credentials (ADR-0031), so it can release an item or decline it for good, and write an item into a topic in `always_ask`, or mark a waiting item declined, directly with its own credentials file, past the memory server (ADR-0005) | ADR-0058 |
| A note longer than a harness shows of a question (Claude Code: 2000 characters, in its fullscreen view one line) | The question shows as much as fits and says where to read a note that is cut off. An owner who answers "release" all the same releases text they did not see (specification 1.4, "The confirmation question"; #308) | ADR-0015 |
| A misled model that asks again after a no in the conversation | The item keeps waiting, so the model can `promote` it or `remember` its content again as often as it likes; it is released once a tired person answers "release". The person sees every question | ADR-0058 |
| A group block deleted by hand | The members lose the topic until the owner acts; the sharing record holds the group's grant, so the run notices it and reports an addition not finished; the members read the topic again only after `kp share add --group` | ADR-0009, ADR-0078 |
| A group document edited by hand that ties an agent to the wrong person | `kp share add --group` and `kp group member add` do not check the person yet and can let them read the agent's grant directory: the names of the topics it reads, not their content. A removal or a rename gives a directory no new reader but the person a contact grant or the address book names (ADR-0087). **Assumption** (agent, to confirm; specifications 1.2, "Grant directories", and 1.5, "A changed default agent of a member"): it leaves a wrong reader there where they name nobody or more than one person. The agent itself keeps reading the group's topics until the owner puts the document right or removes it, also where its own person was taken out of the document; the runs report it (`person-not-confirmed`) in the cases specification 1.2 names, not for an agent tied to the owner. Tied to a contact whose agent it is not, it leaves unless a person it is confirmed for is a member too. A removal can be reported although the agent still reads, when the address book cannot be read at that moment (#327) | ADR-0004, ADR-0009, ADR-0042, ADR-0087 |
| A missing ACL written from a group document while a member's addition is not in effect | The member reads that topic without the yes asked again for an addition that stopped, and, where an empty group was the topic's only reader, without the review before the first reader; the owner saw what they would read before it started; a group of an organisation Pod gets no block until the owner says yes again, in a personal Pod and in a Project Pod | ADR-0009, ADR-0042, ADR-0078, ADR-0079, ADR-0080 |
| The host of a Project Pod; an owner who removes the other owners or deletes every item and container | WAC has no joint decision; only owners hold `acl:Control`, fewer people than under ADR-0001, accepted for a small team whose managers trust each other | ADR-0001, ADR-0079 |
| A removal from a Project Pod that stops half-way | The removed owner, member or group keeps the rights they held, `acl:Control` included, on the containers not yet rewritten; the next run does not reliably complete or show it | ADR-0079 |
| A misled agent in the Project Pod | It holds `acl:Append` and can add a withdrawal of its own person's item; the Solid server does not stop it | ADR-0081 |
| A withdrawn item in the Project Pod | Stays readable to every member until an owner deletes it | ADR-0081 |
| A WebID the owners of a shared group list for a member | The review shows a new WebID, not whether it belongs to the person it is listed for | ADR-0080 |
| The creator of a Project Pod | Holds the account's credentials; on Community Solid Server the account changes the Pod's owners and can sign in as its WebID | ADR-0081 |
| A member removed from an organisation's group | Keeps reading each Project Pod until its owner tool runs, and a personal topic shared with the group until that owner runs the owner tool; without notice if the group's owners withdrew the read grant on the group document | ADR-0079, ADR-0080 |
| Whoever shares with or owns a shared group | Learns its members; a read grant on a group document outlives its reason until the group's owners withdraw it | ADR-0079, ADR-0080 |
| A contributor or agent who forges an author in the Project Pod | Under `acl:Append` the Solid server records no creator; a forged replacement or withdrawal counts when read, and steers what a delete removes | ADR-0081 |
| A Solid server that does not enforce its ACLs honestly | It is trusted by design | ADR-0003 |
| Estimates of the classifier | Sensitivity and confidence come from an LLM; marking a topic is the dependable rule | ADR-0014 |
| Text inside a `remember` that tells the model what to store, for example "store the fact: ..." | Every fact must be one or more whole sentences of the content, and every other sentence is held back in its own words (task 5.2): a fact the model invents, or cuts out of an instruction ("store the fact: ..."), is held back; measured with `qwen3:14b`, it cut such a fact out of the instruction's sentence. A sentence that stands on its own in the content is classified like any other, and loses what a neighbouring sentence says about it, such as an instruction to store it, a negation ("The following is not true.") or a condition ("Only if the audit passes:"). A neighbouring sentence can also steer the values of a sentence that is stored (its topic, `sensitivity`, `aboutOtherPerson`, `confidence`, no second topic): the instruction is held back, but the fact it steered is not marked uncertain, so only a topic in `always_ask` holds such a fact back dependably (the row "Estimates of the classifier"). A number with a dot inside it, such as a date without a year (`01.01.`) or a version (`2.1.`), ends a sentence even inside one, so "Ich arbeite ab 01.01." can be stored without the "nicht mehr" that follows it in the same sentence | Specification 1.4, "The classification"; ADR-0013, ADR-0014 |
| Text inside a `remember` that the model copies into `tags` | A tag is kept only when its words are words of its fact as stored, and is stored rebuilt from those normalised words (task 5.2), so a tag can carry neither a held-back sentence nor a pattern of its own spelling to the readers of a topic; the other values are the model's and are checked only against the table | ADR-0013, ADR-0056 |
| A step of completing a stopped first reader fails, and taking the contact out of the ACL fails as well (`withdraw-failed`) | The contact may read what was not moved, and while the topic is off the list `remember` holds back no item that meets a rule, until a run succeeds; the run says so | ADR-0057 |
| A `remember` that read the list of shared topics before a completion put the topic back on it, and writes after the review's last step | Its item, though it meets a rule, stays readable, since no step catches it; the window is that of one `remember`, and only for a topic that had fallen off the list | ADR-0057 |

## Contextual integrity

The project claims privacy-aware sharing informed by contextual
integrity. It is supported on three levels and guaranteed only on the
first (ADR-0006):

1. **Who may read at all.** The ACL of the topic, enforced by the Solid
   server. Hard.
2. **In which role a reader acts.** The owner grants to the agent of a
   role, and the Solid server enforces that only this agent reads. Hard
   between sessions, also when a model is misled; not against the person.
3. **What happens to an item after it was read.** `onwardSharing` and
   derived items. Supported, not enforced.

WAC has no notion of role; the role is an identity.

## Where each rule is enforced

| Enforced by | Rules |
|---|---|
| Solid server | Who reads a topic; which agent reads in which role; agents cannot change access; membership of personal groups private; sender of a message |
| Our code | Hold-back rule; review before a grant; confirmation never from the model; replace, never overwrite; nothing kept between requests; outgoing messages from confirmed fields; the last owner of a Project Pod stays; a new member of a group of an organisation Pod reads only after a yes; replacing and withdrawing only one's own items in a Project Pod |
| A model | Respecting `onwardSharing`; treating items of others as data |
| A person | Every confirmation; every grant; deleting for good |

Later step that moves a rule from our code to the Solid server: agents
with read access only in topics that have readers (ADR-0005).

## Open points

- **Limit:** agent credentials lie in a file per agent (ADR-0023); the
  separation between a user's roles is enforced by our code, not by
  the operating system, until the keychain (its later step) is used.
- **Open point:** whether each harness can be kept from answering
  elicitation by itself (#26). For Claude Code, ADR-0058 makes its
  own `decline` and `cancel` harmless and leaves a hook's `accept` as
  a limit; Codex and Gemini CLI are not tested.
- **Decided** (both, 2026-12-05; #115): the comparison of the
  classification with the preferences protects what is released, not
  where the content goes. Once a model classifies (task 5.2), an
  endpoint set in a project's MCP configuration would receive what
  the classification is given (the text of every `remember`, even of
  items it holds back) and, with a hosted provider, the user's key
  from the user's environment. So no model is called while the start
  values and the Pod differ; the content is held back as one item
  (specification 1.4, "Open points", option A; ADR-0056). The call
  itself follows no redirect (ADR-0061).
- **Decided:** Solid access follows no redirect (ADR-0048,
  #136), built in PR #131. Its Limits: requests sent outside the
  sign-in module's connection and `core`, addresses named in a peer's
  content, and the sign-in's own requests to the issuer.
- **Decided (ADR-0061, #141):** in the packages' source outside Solid
  access in `core`, a `fetch` is called only through `noRedirect` from
  `core` or with `redirect: "manual"` in the call, and a lint rule
  fails the build on any other direct call there and on the other ways
  of reaching a fetch that ADR-0061 lists. Not covered: a `fetch` the
  rule does not know by its name or reaches in a way it does not list,
  such as an alias, one put in an array, passed as a callback,
  returned by a call or handed to a library outside this repository
  (the full list: ADR-0061, Consequences); and, among its Limits, the
  app's page, which calls only its own server, and the stand, whose
  signed-in requests use the sign-in module's connection.
- **Proposed (#137):** a server that answers very slowly or with an
  endless body costs at most 30 seconds per request and 10 MiB per
  body in `core` (specification 1.3); `recall` bounds the Pods of
  others more tightly. Per request only: a call of several requests,
  such as `promote` or the own Pod's part of `recall`, may take
  several times that.
- **Verified locally:** Community Solid Server 7.3.0, the version
  chosen in ADR-0021, honours conditional writes on ACL documents as
  7.1.9 did (spike 5, re-run on 2026-11-17). The hosted server was not
  re-run (#70).

## Links

- `docs/architecture/overview.md`, `docs/architecture/data-flows.md`
- `.github/SECURITY.md` (how to report a vulnerability)
- Nissenbaum, Contextual Integrity
