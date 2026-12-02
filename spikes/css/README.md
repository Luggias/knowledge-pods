# Spikes on Community Solid Server

Throwaway scripts that test assumptions of the ADRs against Community
Solid Server (CSS), locally and on the hosted server of the supervisors
(#12). They first ran on 7.1.9; on 2026-11-17 the local runs were
repeated on 7.3.0, the version of ADR-0021, with the same results (see
below). They are evidence for decisions, not product code, and
do not decide the stack (#5).

| Script | Question | Issue / ADR | Result |
|---|---|---|---|
| `spike.mjs` | Must a group document be public for `acl:agentGroup`? Inheritance, listings, owner lock-out | #9, ADR-0003 | public only; check 1 is the test for switching to Option 1 |
| `spike2.mjs` | Grant directory per reader; group document readable by the owner only | #9, ADR-0003, ADR-0004 | directory works; owner-only group document fails (403) |
| `spike3.mjs` | Members as `acl:agent` lines, no group document | #9, ADR-0003 | 14 of 14 |
| `spike-hosted.mjs` | Same checks as spike and spike3 on the hosted server, latency | #12, #9, #33 | 22 of 22 same as local, see `hosted-result.txt` |
| `spike4.mjs` | Inbox via `acl:Append`, contact agent with its own WebID | #40, ADR-0018 | local 22 of 22, hosted 13 of 13 |
| `spike5.mjs` | `If-Match` on `.acl` and group documents; one block per group with `rdfs:seeAlso`; WebID in several blocks | #9, ADR-0003, ADR-0009 | 25 of 25 local and hosted, see `hosted-result-spike5.txt` |
| `spike6.mjs` | Decisions 2 and 4 from #9 (now in ADR-0009): group document as desired state (interrupted removal, next run, hand edits, second device), check of entered agents against profile and role view. Contains a minimal owner tool; uses `n3`, which comes with CSS | #9, ADR-0003, ADR-0007, ADR-0009 | 26 of 26 local and hosted, see `hosted-result-spike6.txt` |
| `spike7.mjs` | Agent WebID documents inside the person's Pod (`knowledge-pods/agents/default`, `knowledge-pods/agents/<uuid>`, ADR-0035): link to the account, client credentials, sign-in, rights in `/memory/`; `solid:oidcIssuer` required?; deleting credentials. Runs against an in-memory CSS 7.3.0 on port 3200 (`npx community-solid-server -p 3200 -b http://localhost:3200/ -c ./memory-pod.json`: `default.json` with `storage/location/pod.json`), no seed needed | #70, ADR-0008, specification 1.3 | 18 of 18 at the Pod root, 23 of 23 inside the app folder (with `memory-pod.json`; `agents/` not listable without sign-in), local on 7.3.0; with `default.json` (`root.json`) linking needs the registration token, with `memory-pod.json` not; without `solid:oidcIssuer` tokens are refused (401); an issued token stays valid for its 600 s after deletion. Not run on the hosted server |
| `spike8.mjs` | Is the registration token of CSS bound to the account? Can a second account take over an agent WebID while the token is in the document? Does `file.json` need the token at all? | #70, specification 1.3 | In-memory config: yes, the second account links the WebID and writes into `/memory/` as the agent (201). `file.json`: no token needed for a WebID in the account's own Pod. Hosted (`spike8.mjs hosted`, 2026-11-23 and 2026-11-24): no token needed either, see `hosted-result-spike8.txt`; the server links a WebID whose document does not exist. A second account is refused the owner's agent WebID and gets no token for it (hosted, 2026-11-26, 6 of 6) |
| `spike9.mjs` | A memory item with `"@id": ""` (ADR-0037): unchanged on the server, resolved to the address it is read from, in memory and in the file store; a JSON-LD parser without a base address | ADR-0037, specification 1.1 | 20 of 20 in memory and file store (2026-11-23, Node 26, CSS 7.3.0, `jsonld-streaming-parser` 5.0.2); without a base the parser yields no statements at all, silently |
| `spike10.mjs` | Does the Solid server answer a `3xx` in a case our code meets? `GET` and `HEAD`, signed in and anonymous, on a container, a document and a Pod root with the wrong trailing slash; `PUT`, `PATCH` and `DELETE` on a document or container at the wrong address, and `POST` to an inbox without its slash; the account interface without its slash and the token endpoint with one; every request with `redirect: "manual"` | #141, ADR-0048 | Hosted (`spike10.mjs hosted`, 2026-12-02): 51 requests, no `3xx`, see `hosted-result-spike10.txt`. A wrong trailing slash answers `401` anonymous and, signed in, `403` on the Pod root and `404` elsewhere; `PUT` and `PATCH` there `409`; the token endpoint with a slash `400`; `POST` to an inbox without its slash creates the item in the inbox (`201`, no redirect). `http` is refused, not redirected |

## Re-run on 7.3.0

On 2026-11-17 all six local scripts ran against CSS 7.3.0 (Node 24) with
the same results as on 7.1.9: `spike3` 14 of 14, `spike4` 22 of 22,
`spike5` 25 of 25, `spike6` 26 of 26; `spike` and `spike2` report the
same status codes. The three findings still hold: `acl:agentGroup`
needs a public group document, a PUT with `If-Match` on a missing `.acl`
creates it (201), and `acl:Append` with `acl:default` lets a sender
extend a message (205). The hosted server was not re-run; its version is
not visible (ADR-0021).

## Run

Node 20 or later.

```bash
cd spikes/css
npm install
cp seed.example.json seed.json        # local test accounts, choose passwords
npm start                             # local CSS on port 3000, data in ./data
```

In a second terminal:

```bash
node spike5.mjs
```

`spike4.mjs` and `spike5.mjs` also run against the hosted server with
`node spike5.mjs hosted`, `spike-hosted.mjs` only there. They need
`hosted.json` (copy `hosted.example.json`) with one client credentials
token per test account (`owner`, `reader`, `member`), created in the
account page of the hosted server.

`spike8.mjs hosted` needs, in `hosted.json`, the login of the owner
account (`accounts.owner`: email and password) and `tokens.owner`. It
uses the account's Pod whose name ends in `/owner`, otherwise its first
Pod, so `tokens.owner` must be client credentials of that Pod's WebID;
with a token of another Pod every write gets 403. With the login of a
second test account as `accounts.reader` it also checks that this
account is refused the owner's agent WebID (not linked, linked, and a
WebID without a document) and gets no token for it; whatever the
server allowed is removed again. `node spike8.mjs hosted <file>` reads
another configuration, for a dry run on a local server.

`hosted.json` holds an account's email, password and client secret:
never share it, paste it into a chat or an issue, or send it by mail.

`seed.json`, `hosted.json` and `data/` are git-ignored. Every script
creates a fresh root per run and deletes it at the end.
