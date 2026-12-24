---
summary: One definition per term used across the repository, each pointing to the ADR that decides it.
read_when:
  - Writing or reviewing any document, issue or pull request.
  - A term seems to be used in two ways.
---

# Glossary

Use these terms, with these meanings, in every document. A definition
points to the ADR that decides the concept; the ADR is authoritative.
Terms are in alphabetical order.

| Term | Meaning | Decided in |
|---|---|---|
| ACL | An access control list of Web Access Control. It states who may read or write a container or resource, and the Solid server enforces it on every request | ADR-0003 |
| Agent | Software that acts for a person under a WebID of its own. Here: the default agent, the role agents and the contact agent of a user | ADR-0005 |
| App | The owner tool's local app with the product's chat, started by `kp app`: a server of ours on 127.0.0.1 that signs in as the person and starts the memory server for the chat; the page in the browser holds no Solid token | ADR-0062, ADR-0063 |
| App folder | The folder `/knowledge-pods/` in a Pod that holds everything the framework keeps there, grouped by who may read it. Paths such as `/memory/` are relative to it | ADR-0035 |
| Author (of a change) | The person responsible for a change to the repository, who has reviewed it, also when an agent wrote it; never an agent. Not the author of an item (see Author (of an item)) | `AGENTS.md` section 3 |
| Author (of an item) | In a Project Pod's write rules, the person whose agent or own WebID wrote an item; the item itself names the agent or the person's own WebID (ADR-0011, ADR-0030) | ADR-0081 |
| Chat | The app's harness: a loop in which a model chooses the memory server's tools; it reaches memory only through the memory server over MCP and keeps nothing beyond the open window | ADR-0062 |
| Chat context | A named set of the owner's topics, such as "Founder at Merrin" or "Private", that a session of the memory server works in, set by the app's chat or a harness when the session starts: it recalls from and remembers into those topics only. Kept in the owner's Pod. Applies the idea of contextual integrity to the chat; not to be confused with context boundaries. Proposed | ADR-0071 |
| Contact agent | The agent that exchanges requests with other users' contact agents through the inbox. Reads no memory; only proposes. After the prototype | ADR-0018 |
| Context boundaries | The engineering principle that every component owns its responsibility and its data and talks to others only through explicit interfaces. Not to be confused with contextual integrity | `docs/architecture/overview.md` |
| Contextual integrity | Nissenbaum's theory of privacy: whether a flow of information is appropriate depends on the context, the roles and the recipients. The project supports it on three levels | ADR-0006, `docs/architecture/threat-model.md` |
| Default agent | The agent every user has. Every session signs in as it. Sharing "in every role" names it | ADR-0005, ADR-0006 |
| First reader | A grant handled as a topic's first: the review before the first reader runs for it before its ACL is written. ADR-0054 counted a grant so when the topic's ACL granted nobody but the owner and the owner's agents before it; under ADR-0057, which amends it, every grant is, unless the owner tool can rule it out | ADR-0014, ADR-0054, ADR-0057 |
| Grant directory | A document in the owner's Pod, one per reading agent, that lists the containers granted to that agent. Derived from the ACLs; decides nothing | ADR-0004 |
| Group document | A document that states who is a member of a group. A personal group's lies in the owner's Pod, readable by the owner only; the Solid server never reads it. A shared group's lies in an organisation Pod or a Project Pod, readable by its owners, the owners of the Pod it lies in and the people they granted it to (ADR-0079) | ADR-0003 |
| Harness | The agent application a user works in, for example Claude Code, Codex or the app's chat. It calls the memory server's tools | ADR-0012, ADR-0062 |
| Item | One memory item: one JSON-LD resource with natural-language content and metadata | ADR-0011 |
| List of shared topics | A document in the owner's Pod that names the topics with readers. Tells the memory server what to hold back | ADR-0014 |
| Maintainer | A person listed for `*` in `.github/CODEOWNERS` on `main`; maintainers decide, accept ADRs and merge. Not the owner of a Pod | `AGENTS.md` section 3 |
| Membership level | What a member of a Project Pod may do there: owner, contributor or reader; there is no admin level. Owners are people; a shared group is a contributor or a reader. Not a role (ADR-0005). In German "Verwaltungsrecht" | ADR-0079 |
| Memory type | The CoALA kind of an item: semantic (a fact), episodic (an event at a time, only ever added) or procedural (a rule the agent follows, in effect only once the owner confirmed it) | ADR-0011, ADR-0029 |
| Memory server | Our MCP server. Runs once per session of a harness, acts for one user, signs in as that user's agents | ADR-0005, ADR-0012 |
| Organisation Pod | A Pod of its own that holds shared groups reused by several Project Pods, and no memory; managed by its owners. After the prototype | ADR-0079 |
| Owner | The person whose Pod an item lies in. In a Project Pod, a shared group or an organisation Pod: a person who manages it and holds `acl:Control`; there can be several, and the last cannot leave (ADR-0079). In a Project Pod, "the owner's own items" of ADR-0016 are the author's (ADR-0081) | ADR-0001 |
| Owner tool | The person's tool for everything that changes access: the command line, the local app (the app, ADR-0063) and, after the prototype, a web app. Signed in as the user; the only writer of access | ADR-0009, ADR-0028, ADR-0063 |
| Pod | A user's personal data store on a Solid server. Memory lives in the owner's Pod | ADR-0001 |
| Preferences | The user's settings that bound what a tool does, such as the limits of `recall`. They lie in the Pod, in `settings/`; the agents read them and cannot change them. Not to be confused with start values | ADR-0039 |
| `privacy.md` | The owner's policy in their own words. Never an access rule; can only lead to proposals. Front matter with the confidence threshold and the topics that always ask, four sections of free text | ADR-0010, ADR-0024 |
| Project Pod | A Pod of its own for a team's shared memory, append-only. After the prototype | ADR-0001 |
| Release | The owner's confirmation that the readers of a topic may read an item (`releasedAt`) | ADR-0014 |
| Replace | An item names one or several earlier ones in `supersedes`, which are then no longer valid. Content is never overwritten | ADR-0016, ADR-0084 (proposed) |
| Review not finished | A first reader's grant still `adding` whose review has not finished (ADR-0054, specification 1.5); a review that runs only out of doubt and stops before its ACL write is an addition not finished instead (specification 1.5). Stopped after its ACL write where the review cannot ask again (no terminal, or a command that is not `kp share add` for that grant), it is reported as `review-unfinished` (specification 1.5) until the owner runs `kp share add` in a terminal; ADR-0057 ends that case for a grant whose ACL grants the WebID and every agent of the grant: any run completes it | ADR-0054, ADR-0057 |
| Role | An area of life a person acts in, for example work or family. A role is a role agent | ADR-0005 |
| Role agent | An agent that stands for one role of a user. A session in a role signs in as it | ADR-0005 |
| Role view | A document in the owner's Pod, one per contact, that shows that contact which role agents exist | ADR-0007 |
| Second look | When a review before the first reader that stopped goes on with a reader it did not name, the owner's look at the items released while it named others: each stays released or is kept private. The reader's grant owes it, marked in the sharing record, until it is done, and the record holds each keep private until the item has moved (ADR-0077) | Specification 1.5, ADR-0077 |
| Session | One run of a harness with one memory server, signed in as the default agent and at most one role agent; in the app, one run of the chat's memory server, from its start to its stop or restart (ADR-0062) | ADR-0005, ADR-0062 |
| Sharing record | A document in the owner's Pod, readable by the owner only, that holds each individual grant the owner tool made or is making: topic, contact, their agents, and the state adding, granted or removing (and, by ADR-0078, each group grant: topic, group and state, no members), and for a grant adding whether it owes the second look, and, on a grant in any state, the keep private answers on that look not moved yet (ADR-0077). The list of shared topics counts its grants. Decides no access; the ACL does | ADR-0054, ADR-0078 |
| Shared group | A group kept in an organisation Pod, managed by its own owners, or in a Project Pod, managed by the Project Pod's owners; a member of a Project Pod. A personal Pod may give a topic to one of an organisation Pod; a new member reads only after the owner confirms (ADR-0080). Not a personal group of ADR-0003 | ADR-0079 |
| Solid | The protocol for decentralised data in Pods. Solid server, Solid Pod, Solid-OIDC | ADR-0001 |
| Solid server | The server that hosts Pods and enforces their ACLs. Not ours | ADR-0012 |
| Source list | A document in a user's own Pod that names the Pods of the contacts the user chose to read from, each with its owner's WebID and, optionally, the handle the user gave that person (ADR-0073, proposed). Written by the owner tool; decides nothing about access. Proposed | ADR-0055 |
| Start values | What the memory server and the command line need before they can reach the Pod: the owner's WebID and Pod, the classification endpoint and model, the name of the default agent, the name of this machine's owner credentials. Kept on the machine, never a secret; the agent of a memory server is named when it starts | ADR-0039 |
| Topic | A subject such as health or a project. One container per topic; an item has exactly one | ADR-0002 |
| Topic list | The owner's list of topics, kept by the owner tool and read by the memory server, which chooses a topic only from it. Starts from the default list | ADR-0002, ADR-0025 |
| Uncertain classification | A classification `remember` cannot trust: its confidence is below the threshold, or its result did not pass validation (a close call between two topics among them). Rule 3 of the hold-back rules. While the classifier differs from the one the Pod names, `remember` calls no model and stores the whole content with the reason `classifier-mismatch` in `uncertainty` (rule 3, ADR-0059), and `promote` counts every topic as in `always_ask` (rule 1, ADR-0039) | ADR-0013, ADR-0014, ADR-0039, ADR-0059 |
| WebID | An identifier for a person or an agent, a URL that leads to a profile | ADR-0005 |
| Withdraw | Marking an item as no longer valid (`invalidatedAt`). Deleting for good is separate | ADR-0016 |
