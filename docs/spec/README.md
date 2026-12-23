---
summary: The technical specifications layer - what a specification contains, which specifications the ADRs require, their status and what each depends on; a merged specification is accepted as far as its ADRs are.
read_when:
  - Writing a specification, or implementing a format, a tool contract or a document in the Pod.
  - An ADR says a detail "belongs to the specification".
---

# Technical specifications

Specifications define exactly how each part behaves: formats, schemas,
vocabularies, tool contracts, invariants, validation and errors. They
stay inside the boundaries the architecture draws and decide nothing
that an ADR has not decided (`docs/agents/documentation.md`).

## What a specification contains

- The ADRs and architecture documents it rests on.
- The contract: every field, parameter and value, with its type and
  whether it is required.
- Invariants that must always hold.
- Validation and the error for each invalid input.
- Examples that walk through the contract.
- Open points and assumptions, marked as in
  `docs/agents/documentation.md`.

## Required specifications

A merged specification is accepted, as far as the ADRs it rests on
are (`docs/agents/documentation.md`, "Who does what"). The ADRs defer
the following details to them.

| Specification | Covers | Deferred from | Depends on | Status |
|---|---|---|---|---|
| [Pod layout and documents](pod-layout.md) | Paths and formats of topic containers, group documents, the block per group in an ACL and its reference property, grant directories, role views, address book, the sharing record, list of shared topics, topic list, `privacy.md`, the source list | ADR-0002, ADR-0003, ADR-0004, ADR-0007, ADR-0014 | ADR-0004, ADR-0021, ADR-0035, ADR-0054, ADR-0055, ADR-0077, ADR-0078 (accepted); ADR-0073 (proposed) | Accepted; `kp:sourceHandle` rests on ADR-0073 (proposed) |
| [Memory item vocabulary](memory-item.md) | Namespace, JSON-LD context, terms and their types | ADR-0011, ADR-0029, ADR-0030 | ADR-0030, ADR-0037, ADR-0045 to ADR-0047, ADR-0077, ADR-0078 (accepted); ADR-0073, ADR-0084 (proposed) | Accepted; the row of `kp:sourceHandle` rests on ADR-0073 (proposed), a list in `supersedes` on ADR-0084 (proposed) |
| [Profile and agents](profile-and-agents.md) | How a profile names the default agent and the contact agent; properties that link person and agent; agent documents; creating, checking and removing an agent; sign-in | ADR-0005, ADR-0007, ADR-0008, ADR-0023 | ADR-0021, ADR-0030, ADR-0031, ADR-0034, ADR-0035, ADR-0048, ADR-0061 (accepted) | Accepted |
| [MCP tools](mcp-tools.md) | Parameters, results, errors and descriptions of `remember`, `recall`, `promote`; elicitation messages; limits of `recall` as user settings; the search interface | ADR-0012, ADR-0013, ADR-0014, ADR-0015, ADR-0016, ADR-0017, ADR-0029, ADR-0030 | ADR-0032, ADR-0035, ADR-0036, ADR-0039, ADR-0040, ADR-0041, ADR-0044, ADR-0045, ADR-0046, ADR-0048, ADR-0052, ADR-0053, ADR-0056, ADR-0058, ADR-0059, ADR-0061, ADR-0063 (accepted) | Accepted; the chat contexts of ADR-0071 (proposed) are not in it yet; the handle in the text of `recall` and the first person in the description of `remember` rest on ADR-0073 (proposed); which items the check before a write compares with rests on ADR-0074 (proposed), an item that replaces several on ADR-0084 (proposed) |
| [Owner tool](owner-commands.md) | One run: order of comparisons, review before a grant, status of unfinished changes, how an entry is kept for individual readers and for groups (group grants: ADR-0078), CLI commands, sign-in of the person, setup of a Pod | ADR-0009, ADR-0014, ADR-0028, ADR-0031 | ADR-0031, ADR-0035, ADR-0039, ADR-0041, ADR-0042, ADR-0044, ADR-0045, ADR-0046, ADR-0054, ADR-0055, ADR-0058, ADR-0062, ADR-0063, ADR-0066, ADR-0070, ADR-0077, ADR-0078 (accepted); ADR-0073 (proposed) | Accepted; the handle `kp contact add` writes into the source list rests on ADR-0073 (proposed), what `kp item delete` and `kp item move` do with replaced items on ADR-0084 (proposed) |
| [The local app](app.md) | `kp app`, the server on 127.0.0.1 with token and host check, the interface (every action an owner command), the views, the chat loop over MCP, the chat's start values | ADR-0062, ADR-0063 | ADR-0055, ADR-0062, ADR-0063, ADR-0065, ADR-0066, ADR-0067, ADR-0068, ADR-0069, ADR-0070, ADR-0077 (accepted); ADR-0071 (proposed) | Accepted; the chat contexts of ADR-0071 (proposed) are not in it yet |
| [Project Pod and shared groups](project-pod.md) | Layout and ACLs of a Project Pod and of an organisation Pod, members and membership levels, the shared group document and the read grant on it, creating a Project Pod, owners and the last owner, the run that carries removals over and asks before additions, writing into and reading from a Project Pod, a personal topic shared with an organisation's group | ADR-0001, ADR-0013, ADR-0079, ADR-0080, ADR-0081 | ADR-0001, ADR-0013, ADR-0014, ADR-0016, ADR-0078, ADR-0079, ADR-0080, ADR-0081 (accepted); #289, #283, #284, #10, #139 | Accepted once merged, as far as its ADRs are (after the prototype); the parts resting on the open points of #289, #283, #284, #10 and #139 are marked as such |
| Messages between contact agents | Format, vocabulary, reasons for refusal | ADR-0018, ADR-0019 | #42 | Not started, after the prototype |

When a specification is written, it gets its own file in this folder,
with front matter, and this table points to it.
