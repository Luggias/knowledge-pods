---
summary: How a person's profile names their default agent, what an agent's WebID document in knowledge-pods/agents/ of the person's Pod contains, how the owner tool creates, checks and removes an agent and its client credentials on Community Solid Server 7.3.0, and how an agent signs in.
read_when:
  - Implementing sign-in (task 2.1), the sign-in module or the agent commands of the owner tool.
  - Creating, checking or removing an agent, or reading another person's profile.
  - Writing tests that set up accounts, Pods and agents.
---

# Profile and agents

Specification 1.3 of the plan. It defines formats and procedures
within the ADRs below and decides nothing of its own
(`docs/agents/documentation.md`).

Rests on: ADR-0005 (agents and roles), ADR-0007 (profile and role
views), ADR-0008 (client credentials, sign-in module), ADR-0021
(Community Solid Server 7.3.0), ADR-0023 (credentials in a file per
agent), ADR-0030 (namespace), ADR-0031 (the person's sign-in),
ADR-0034 (the `signin` package), ADR-0035 (the app folder),
ADR-0048 (Solid access follows no redirect), ADR-0061 (a fetch
outside `core`), ADR-0085 (an account links only WebIDs in its own
Pods) and ADR-0086 (an agent that may still be in use is not removed by
Return), all accepted.

Evidence: `spikes/css/spike7.mjs` and `spike8.mjs`, run against CSS
7.3.0 locally, see "Verified" below.

## Terms and prefixes

| Prefix | IRI |
|---|---|
| `kp:` | `https://knowledge-pods.example/vocab#` (placeholder, ADR-0011, ADR-0030) |
| `prov:` | `http://www.w3.org/ns/prov#` |
| `solid:` | `http://www.w3.org/ns/solid/terms#` |
| `acl:` | `http://www.w3.org/ns/auth/acl#` |
| `foaf:` | `http://xmlns.com/foaf/0.1/` |

Terms of our own defined here (specification 1.1 lists them in the
vocabulary and links here):

| Term | Domain | Range | Meaning |
|---|---|---|---|
| `kp:defaultAgent` | the person's WebID | an agent WebID | The person's default agent (ADR-0005). Exactly one |
| `kp:contactAgent` | the person's WebID | an agent WebID | The person's contact agent (ADR-0018). After the prototype; not written in the prototype |

Reused terms: `prov:SoftwareAgent` (the type of an agent),
`prov:actedOnBehalfOf` (agent to person), `solid:oidcIssuer` (the
identity provider of a WebID).

## Addresses

For a Pod at `<pod>` (for example `https://server.example/lukas/`),
`<kp>` is the app folder `<pod>knowledge-pods/` (ADR-0035).
Paths written as `/memory/...` below are relative to it.

| Identity | WebID | Document |
|---|---|---|
| Person | `<pod>profile/card#me` (created by CSS with the Pod) | `<pod>profile/card` |
| Default agent | `<kp>agents/default#id` | `<kp>agents/default` |
| Role agent | `<kp>agents/<uuid>#id` | `<kp>agents/<uuid>` |
| Contact agent (after the prototype) | `<kp>agents/contact#id` | `<kp>agents/contact` |

- `<uuid>` is a random UUID (version 4), lowercase, chosen when the
  role agent is created and never changed. The address of a role agent
  says nothing about the role (ADR-0007): the document is readable by
  everyone, and its address appears as the author of every item the
  agent writes (ADR-0011).
- The default agent and the contact agent are named in the public
  profile anyway, so their names say nothing new.
- The container `<kp>agents/` holds agent documents only.

## The person's profile

The owner tool adds to the profile document, and changes nothing else
in it:

```turtle
@prefix kp: <https://knowledge-pods.example/vocab#> .

<#me> kp:defaultAgent <https://server.example/lukas/knowledge-pods/agents/default#id> .
```

Invariants:

- The profile names exactly one `kp:defaultAgent`.
- The profile names no role agent and no role (ADR-0007). Role agents
  are listed only in role views (specification 1.2).
- The owner tool writes the triple with an N3 Patch
  (`solid:InsertDeletePatch`), so that triples written by CSS or other
  applications stay untouched.

## The agent document

Every agent document holds exactly these three triples about the
agent, and nothing else:

```turtle
@prefix prov: <http://www.w3.org/ns/prov#> .
@prefix solid: <http://www.w3.org/ns/solid/terms#> .

<#id> a prov:SoftwareAgent ;
  prov:actedOnBehalfOf <https://server.example/lukas/profile/card#me> ;
  solid:oidcIssuer <https://server.example/> .
```

- `prov:actedOnBehalfOf` names the person's WebID.
- `solid:oidcIssuer` names the CSS that issues the agent's tokens, the
  base URL of the server with a trailing slash. It is required: CSS
  refuses the token of an agent whose document lacks it on every
  resource (401, spike 7).
- No name, label or description. What a role stands for is written
  only in role views (ADR-0007).
- Never a registration token of CSS (see "Creating an agent", step 5).

The ACL of `<kp>agents/`:

```turtle
@prefix acl: <http://www.w3.org/ns/auth/acl#> .
@prefix foaf: <http://xmlns.com/foaf/0.1/> .

<#owner> a acl:Authorization ;
  acl:agent <https://server.example/lukas/profile/card#me> ;
  acl:accessTo <./> ; acl:default <./> ;
  acl:mode acl:Read, acl:Write, acl:Control .
<#public> a acl:Authorization ;
  acl:agentClass foaf:Agent ;
  acl:default <./> ;
  acl:mode acl:Read .
```

- Everyone may read agent documents, since a Solid server reads them
  when an agent signs in (ADR-0007, Limits).
- Nobody but the owner may list `<kp>agents/`: the public block has
  `acl:default` and no `acl:accessTo`, so it covers the documents in
  the container, not the container. A listing would show every role
  agent, and ADR-0007 keeps the list of roles hidden. Measured: the
  listing answers 401 without sign-in and 200 for the owner; the agent
  documents answer 200 without sign-in (spike 7).
- Only the person writes them, through the owner tool. No agent can
  change its own document (ADR-0005: agents hold no `acl:Control` and
  no write access outside `/memory/`).

## Checking that an agent belongs to a person

An agent belongs to a person only when both sides say so:

1. the person names the agent: in the profile (`kp:defaultAgent`) or
   in the role view the person showed (ADR-0007, specification 1.2);
2. the agent document names the person in `prov:actedOnBehalfOf`.

The owner tool runs this check when an owner enters a contact
(ADR-0007) and when it compares the agents entered as readers on every
run (ADR-0009). An agent that fails it is treated like an agent that
no longer exists (ADR-0009): reported, removal preselected, except
where ADR-0086 preselects keeping it (its document is gone or names
someone else) or only reports it (its server does not answer).

The memory server reads only the second side, of its own agent: for
`promote`, the owner is the person its document names in
`prov:actedOnBehalfOf`, if the agent lies in `<kp>agents/` of the Pod
(specification 1.4, `promote`; #203).

## Creating an agent

The owner tool creates an agent signed in as the person (ADR-0031)
and, for the account steps, signed in to the person's CSS
account (ADR-0008: "The user creates the client credentials in the
owner tool, signed in to their account"). It asks for the account's
email and password once per creation, with a hidden prompt, keeps them
in memory for this procedure only and never stores or logs them.
ADR-0031 rejects the account password as the way the person signs in
(its Option 4), because storing it, or asking for it on every command,
gives the command line more power than any WebID for as long as it is
kept; here it is asked for a rare, interactive action and dropped
when it ends (Lukas, 2026-11-22). ADR-0031 accepts it for two such
actions: creating an agent, and creating the person's own credentials
at sign-in (Option iii, specification 1.5).

1. Choose the WebID: `default`, or a new `<uuid>` for a role agent.
   The person gives the role a local name (for example `work`); it is
   used for the credentials file and the role view, never in the Pod's
   addresses. A local name is 1 to 40 characters, lower-case `a` to
   `z`, digits and `-`, starting with a letter or a digit, since it
   becomes a file name (the default agent's is `default`), and none of
   the names Windows keeps for devices (`con`, `prn`, `aux`, `nul`,
   `com1` to `com9`, `lpt1` to `lpt9`), on every system, so that a name
   made on one system works on every other. The owner
   tool and the memory server both refuse any other name (Lukas,
   2026-11-27).
2. `<kp>agents/` and its ACL are set up with the Pod (`kp init`,
   specification 1.2); if they are missing the owner tool stops
   (`pod-not-set-up`). A profile that names another default agent
   stops it here too, before anything is written (step 9).
3. Write the agent document (three triples). Before that the owner tool
   compares the issuer the profile names with the one of the person's
   sign-in on this machine, and stops if they differ
   (`issuer-changed`), before anything is written or the password is
   asked: whoever holds the person's sign-in of a lost machine can have
   the profile name a server of their own (#162). A person who moved to
   another server themselves runs `kp owner login` first (Amelia,
   2026-12-27).
4. Sign in to the account: `GET <server>/.account/`, then `POST` to
   `controls.password.login` with email and password; the answer holds
   the account token (`CSS-Account-Token`). Then `GET <server>/.account/`
   again with the token, for the account's controls. If they name no
   client credentials on the issuer's origin, the token is logged out
   at `controls.account.logout` (only on the issuer's origin) and the
   step fails. **Limit, proposed** (#181, for Lukas to confirm; the
   sign-in itself is ADR-0031): CSS names the logout address only in
   that second answer, so when it fails (no answer, a status that is
   not 200, a body that is no JSON), or names no logout address on the
   issuer's origin, the token cannot be logged out. It stays valid
   until CSS lets it expire, 14 days after the sign-in on CSS 7.3.0
   (a later use extends it only when the account has "remember login"
   set). The same holds for a successful sign-in whose answer names no
   logout address: `kp owner logout` and the end of a session cannot
   log it out either. Nobody else holds the token: it was sent only to
   the issuer's origin.
5. Link the WebID to the account: `POST` to `controls.account.webId`
   with `{ "webId": "<agent WebID>" }`. CSS links a WebID inside a Pod
   that the same account created without further proof, when its
   configuration uses `storage/location/pod.json` (see "Server
   configuration"). If CSS instead answers 400 and asks for a
   registration token, the owner tool stops and reports it.
   It never writes the token into the agent document: CSS keeps the
   token per WebID, not per account, so while it stands in the
   document any account on the server can link the agent WebID, create
   client credentials for it and act as the agent (spike 8).
6. Create the client credentials: `POST` to
   `controls.account.clientCredentials` with
   `{ "name": "knowledge-pods <last path segment of the WebID> <machine>",
   "webId": "<agent WebID>" }`, so `default` or the role agent's UUID,
   never the local name of the role, which the server would otherwise
   see, and the start value `machine` (specification 1.5), since the
   credentials file lies on one machine and another machine's set must
   never be taken for a left-over one. The answer holds `id`, `secret`
   and `resource` (the address to delete them).
7. Write the credentials file (ADR-0023) with the content below,
   readable only by the user, and check it. If this fails, the owner
   tool deletes the credentials of step 6 (`DELETE` on `resource`)
   before it stops, so that no set exists whose secret is lost.
8. Grant the agent its rights in the person's own Pod (ADR-0005), by
   the ACL rules of specification 1.2.
9. For the default agent: add `kp:defaultAgent` to the profile.
10. Sign in once as the agent (below) and read `<kp>memory/` as a
    check. Only then does the agent count as created.

A step that fails stops the procedure; the owner tool reports which
step, and a new run starts again at step 1, reusing what exists (an
existing document, an existing link). Before step 6, a new run lists
the client credentials of the account (`GET` on
`controls.account.clientCredentials`) and deletes every set named
for this agent and this machine whose `id` is not in the credentials
file: those are left over from a run that stopped between steps 6
and 7. A credentials file that signs in and reads `<kp>memory/` skips
steps 3 to 7, so nothing is asked and no set is created; steps 8 to 10 always
run, and change nothing when they are done, so that a run after a stop
in one of them goes on there. A stop before the agent can read
`<kp>memory/` leaves a file that does not count as working, so the next
run repeats steps 3 to 7 and asks for the account again. A file that no
longer works is replaced, and its set deleted. A file that names another
agent's WebID (after the start value `pod` changed) is replaced as well,
but the owner tool does not delete its set as the old file's set, since
it may belong to another account; only if it lies in this account and is
named for this agent and this machine is it deleted as a left-over one.
Before step 3 the owner tool says in one sentence that the file belonged
to another agent, named by its WebID, and that it is replaced (#173).
Confirmed by Lukas on 2026-11-27 (task 2.0c): the run that leaves a
working agent alone, and the machine in the name of the set (step 6).

The credentials file (ADR-0023):

```json
{
  "webId": "https://server.example/lukas/knowledge-pods/agents/default#id",
  "issuer": "https://server.example/",
  "id": "<client credentials id>",
  "secret": "<client credentials secret>",
  "resource": "<address of the client credentials in the account>"
}
```

All five fields are strings and required. The file is named after the
local name: `default.json`, `work.json`.

## Signing in as an agent

The contract of the sign-in module (ADR-0008), which lives in the
Node-only package `signin` that `memory-server` and `cli` depend on
(ADR-0034):

- Input: the credentials file of one agent.
- It signs in with `@inrupt/solid-client-authn-node` (ADR-0026):
  `Session.login` with `oidcIssuer` = `issuer`, `clientId` = `id`,
  `clientSecret` = `secret`. Inrupt requests the token
  (`grant_type=client_credentials`); CSS 7.3.0 issues tokens for 600
  seconds (spike 7). Inrupt renews a token only with a refresh token,
  which a client-credentials grant normally does not get (RFC 6749,
  section 4.4.3); read from the code of
  `@inrupt/solid-client-authn-core` 5.0.3 (review of PR #131).
- It checks that `session.info.webId` equals `webId` in the file, and
  refuses to go on otherwise.
- It hands out a fetch, which the libraries receive (ADR-0027). That
  fetch never sends a request without a token:
  - Inrupt marks its session expired about five seconds before the
    token runs out (about 595 seconds on CSS 7.3.0); from then on the
    fetch signs in again before it sends.
  - When a request still gets 401 from the origin (scheme, host and
    port) of the `issuer` or of the `webId`, it signs in once more, checks
    the WebID again and repeats the request. A signed-in agent without
    access gets 403, so a 401 usually means the token is no longer
    accepted.
  - A 401 from any other server, the Pod of someone else on another
    server for example, is returned as it is and signs in nothing. That server decides
    what it answers: it could otherwise make the agent sign in at its
    own issuer once a minute and use up the one attempt of that
    minute, so that a real 401 of the own Pod is not repaired (review
    of PR #184; until then: "from the own server or from any other").
    An expired token is renewed before any request, whatever its
    address (above). What is lost: a token that another server refuses
    before its time, because that server's clock runs ahead or the
    issuer changed its keys, is no longer replaced after a minute but
    at the next renewal, at most about ten minutes later, or with the
    next 401 of an own server. A Pod on another origin than its
    owner's WebID is not covered either: there only the renewal before
    sending helps. The Pod of someone else on the same server as the
    own Pod is an own origin and does renew, rightly: Community Solid
    Server 7.3.0 answers a signed-in agent without access with 403 and
    gives 401 only when the token is missing or refused, so on one
    origin the owner of that Pod cannot choose a 401 (review of PR
    #186).
  - If signing in fails, the caller gets a 401, and a request that
    could not get a token is not sent at all.

  Signing in always goes to the `issuer` of the file. No sign-in is
  tried within 60 seconds of the last attempt, successful or not: an
  expired token is older, and a 401 that a new token does not cure
  (see "Errors"), or credentials deleted in the meantime, cost at most
  one sign-in a minute. The file is read once; the credentials stay in
  memory for the session.
- The connection keeps the error of the last failed renewal
  (`renewalError`) until one succeeds, so that a caller that gets 401
  can say why, for example that the credentials are no longer valid.
- `close` ends the session and waits for a sign-in still on its way;
  after it, nothing is sent and nothing signs in again.
- The credentials file is opened once and checked through that
  handle: it must be a regular file of the user, readable by the user
  only. The `issuer` must be an `https:` address, `http:` only for a
  server on this machine: the secret goes to the token endpoint that
  the issuer's discovery document names, and that endpoint's own
  scheme is not checked. Text from the server in an error message
  loses its control characters.
- No redirect is followed, neither by the signed-in fetch nor by Solid
  access in `core` (`read`, `write`, `remove`, `list`,
  `aclAddress`); a 3xx answer is returned
  as it is, and `core` reports it as the refusal `failed` (in a
  browser, which hides the redirect, with `httpStatus` 0). Inrupt's
  fetch repeats a redirected request at the target, signed in, when
  the target answers 401 or 403, so a foreign server could otherwise
  send the agent to read or overwrite the user's own Pod. Decided by
  Lukas and Amelia on 2026-11-24 (#136): ADR-0048; `remove` and
  `aclAddress`, as Solid access in `core`: ADR-0048, on which
  ADR-0061 relies (Limits).
- `noRedirect(fetch)` in `core` returns a fetch that sends every
  request with `redirect: "manual"`, whatever the caller asks. Outside
  Solid access in `core` (`solid.ts`), the source of a package under
  `packages/`, its tests and the app's page aside, calls a fetch only
  through it or with `redirect: "manual"` in the options object of the
  call, and wraps a fetch with it before handing it to a library
  outside this repository; a lint rule refuses any other direct call
  of a fetch it knows by name, and the other ways of reaching one that
  ADR-0061 lists, except on the line where the sign-in module creates
  its raw connection, which leaves the module only inside the
  connection that sets the flag (ADR-0061). The app's page and the
  stand are left out of both, among the Limits ADR-0061 names (#141).
- Every request of Solid access in `core` (`read`, `write`, `remove`,
  `list`, `aclAddress`) has a time limit of 30 seconds, its body
  included; past it the result is the refusal `unreachable`. A body
  that `read` or `list` reads may hold at most 10 MiB; one that
  announces more, or turns out longer, is cancelled and the result is
  the refusal `failed`, never a body in part. The limit holds per
  request, also while the signed-in fetch signs in again, which does
  not watch the signal (the call ends; the sign-in goes on); a call of
  several requests may take several times that. A caller may name
  smaller limits; `recall` bounds the Pods of others more tightly
  (specification 1.4). **Proposed** (#137), the values for Lukas to
  confirm: a Pod's own documents are far smaller, and the largest
  answer is the listing of a topic container, about 100 bytes per item
  (alternatives: 1 MiB, as `recall` for the Pods of others, which a
  topic of about 10,000 items would pass; no size limit for the own
  Pod).
- `list` returns only members directly inside the container, written
  without dot segments. Confirmed by Lukas on 2026-11-25 (alternatives:
  only the same origin; trust the server's list).
- The person signs in to the owner commands the same way, with the
  credentials from the keychain instead of a file (ADR-0031).

## Removing an agent

The owner tool, signed in as the person and to the account:

1. deletes every set of client credentials of the agent, on whichever
   machine it was made ("Deleting an agent's credentials" below);
2. removes the agent from the ACLs of the person's own Pod
   (specification 1.2), and, for a role agent, from every role view;
3. unlinks the WebID from the account: `DELETE` on the link's
   address, which `GET` on `controls.account.webId` lists in
   `webIdLinks` under the WebID;
4. deletes the agent document;
5. deletes the credentials file.

Grants that other owners made to the agent stay until those owners
remove them (ADR-0007, Limits); their owner tool reports the agent as
gone, since its document no longer exists (ADR-0009).

`kp agent remove` is not built yet (#162 stays open for it): it removes
a role agent, and role agents come after the prototype. The default agent cannot be removed,
only replaced (below), since every user has exactly one (ADR-0005).

### Deleting an agent's credentials

An agent has one set of client credentials per machine ("Creating an
agent", step 6), and a set stays valid until it is deleted, also when
the machine is lost. The owner tool therefore lists all sets of the
account (`GET` on `controls.account.clientCredentials`), reads each
one's WebID (`GET` on its address) and deletes (`DELETE`) every set of
the agent's WebID (#162). The name does not choose them: the default
agents of two Pods of one account have the same one. A set made by hand
for the agent's WebID is deleted too. The person's own sets carry the
person's WebID and stay. It then looks again, until none of the agent's
is listed (at most three times). A set that cannot be read or deleted
does not stop the others; the command then stops with
`agent-credentials-left`, and the next run deletes what is left.

## Replacing the default agent

`kp agent replace-default` is for a machine that was lost, sold or
broken into. The default agent keeps its address `<kp>agents/default#id`
and gets new credentials: what others shared with it stays shared, and
nobody has to confirm a new agent. Decided by Amelia on 2026-12-24
(#162); the alternative, a new agent under a new address, would have
made every owner who shares with the person confirm it (ADR-0009),
although only the secret is lost and not the address.

Signed in as the person and to the account, the owner tool:

1. reads the default agent the profile names, without signing in;
2. asks for the account login at the issuer of the person's sign-in on
   this machine (ADR-0031), not at the one the profile names now, since
   whoever holds a lost machine may have changed the profile; then
   deletes every set of credentials of the default agent (above). If the
   profile names another default agent, for example after the start value
   `pod` changed, it says so before it asks for the password and deletes
   that agent's sets in this account as well. This needs the account
   and the entry of the person's sign-in on this machine, but not the
   Pod, so it also works when the Pod no longer accepts that
   sign-in. If the profile cannot be read, or does not name the issuer
   of the sign-in as its only one, it stops here (`issuer-changed`),
   which it also announces before it asks for the password. It
   also stops here if the profile names a default agent whose value is no
   such address (`.../knowledge-pods/agents/default#id`), the person's
   own WebID for example; no credentials are looked up for that value,
   and the command says before it asks for the password that it will
   create no new ones;
3. checks that `<kp>agents/` exists and goes through steps 3 to 10 of
   "Creating an agent", with a new set for this machine. In step 9 the
   profile names this agent in place of another one, in one patch, but
   only of one whose credentials step 2 deleted.

The credentials are deleted before new ones are made, so that a run that
stops never leaves the lost machine's in effect; and another default
agent the profile names loses its credentials too, also when its Pod is
still in use (Amelia, 2026-12-27). In that case the address in the profile changes, so anyone who
shares with the person and has confirmed the other agent has to confirm
this one (ADR-0009); the command says so before it asks for the
password. A run that stops after step 2 leaves the person without a
working agent until the command runs again. On every other machine still
in use the person runs `kp agent add --default`, which gives it a set of
its own; the command names this last, after deleting the person's own
sign-in and checking the profile.

## Errors

| Situation | Behaviour |
|---|---|
| Wrong account email or password | Stop at step 4; nothing changed in the account; the agent document from step 3 stays and is reused on the next run |
| WebID already linked to this account (400) | Treated as done; go on with step 6. Told apart by `webIdLinks` of `GET controls.account.webId`, which lists the WebID, not by the text of the 400 |
| CSS asks for a registration token (400) | Stop; report that this server does not recognise the Pod as the account's own; write no token. Told apart by the error message, which names `oidcIssuerRegistrationToken` (CSS 7.3.0, spike 8); whether CSS also returns it as a structured field is not verified |
| Any other 400 on the link | Stop; report CSS's message. Whether a WebID linked to another account answers differently is not verified |
| No credentials file | The sign-in module stops and names the command that creates the agent |
| Credentials file exists but cannot be read (permissions of the file or a folder), or is no regular file | The sign-in module stops and names the system's reason; it does not call the file missing |
| Credentials file of another user, or `issuer` neither `https:` nor on this machine | The sign-in module refuses |
| Windows | The sign-in module refuses every credentials file (`credentials-file-unprotected`) until the access-control-list check of ADR-0023 is built, and says so |
| Credentials file readable by others | The sign-in module refuses (ADR-0023) |
| The Solid server does not answer, answers too late, or reports a fault of its own (`server_error`, `temporarily_unavailable`) | The sign-in module stops and says that the server may be down or its address wrong; the credentials are not called invalid. Only `invalid_client`, `unauthorized_client` and `invalid_grant` count as refused credentials |
| The server answers, but signing in fails otherwise (no identity provider at the address, a token that cannot be checked, for example because of a wrong clock) | The sign-in module stops with the library's reason, never the secret |
| `webid` claim differs from the file | The sign-in module refuses and names both WebIDs, never the secret |
| Token request refused (credentials deleted) | The sign-in module stops and says that the agent's credentials are no longer valid |
| Agent document without `solid:oidcIssuer` | Every request is refused with 401; the owner tool rewrites the document |
| Check of person and agent fails | The agent counts as gone (ADR-0009), and the run preselects keeping it; one whose server does not answer is only reported (ADR-0086) |

## Limits

- Deleting client credentials refuses new sign-ins at once, but an
  access token issued before stays valid until it expires, up to 600
  seconds on CSS 7.3.0 (spike 7). Ending an agent's access therefore
  takes effect within ten minutes, not at once (ADR-0008).
- Replacing the default agent does not end the person's own sign-in on
  a lost machine (ADR-0031), which holds full control of the Pod. The
  person deletes that set on the account page; the command says so, and
  names the set of this machine, since the page lists ids only. An id
  proves nothing: one made by hand (`kp owner login --manual`) holds the
  name someone gave it, so a person who cannot tell them apart deletes
  all sets. What was changed with the sign-in stays until the person
  undoes it: the profile, an added issuer among it, agent documents and
  ACLs.
- A browser on that machine that is signed in to the account needs no
  password for the account. Until that session ends (14 days on CSS
  7.3.0; with "remember login" every use starts them anew) it can create
  new sets, add a login with an email and password of its own, and enter
  another owner of the Pod, who then controls every ACL although none
  names them (tried on the local server). The last two stay after the
  session ends and after every set is deleted, until the person removes
  them on the account page; the command says so, and to look there again.
- An app that was signed in from such a browser, as the agent or as the
  person, has tokens of its own, not client credentials. Neither this
  command nor deleting a set on the account page ends them: on CSS 7.3.0
  the app can renew them for up to 14 days after that sign-in, and the
  last one stays valid for an hour (tried for the agent on the local
  server, also after the account session had ended; the durations are
  read from the code and configuration of CSS 7.3.0). As the agent the app
  reads and writes `memory/`, as the person it controls the whole Pod.
- Whoever holds the person's sign-in can also link the agent's WebID, or
  the person's own, to an account of their own, by writing a registration
  token into its document, and create credentials there, unless the
  server refuses such links ("Server configuration"). The account page
  does not show them, and neither this command nor deleting the person's
  sets ends them; only whoever runs the server can remove the link. The
  command says so (ADR-0085).
- The command needs the person's sign-in on this machine to know the
  account's server. If the person has none, `kp owner login` makes one, but
  at the issuer the profile names. Whoever holds a lost machine may have
  changed it: to their own server, which would then receive the account
  password, or so that the login fails. The command therefore says to
  enter the password only if the address shown is the person's own Solid
  server, also at its end, where it sends the person to that login on the
  other machines; otherwise the person deletes the credentials on the account page.
- A set made after the owner tool last looked at the account's sets, by a
  command running on another machine at the same time, stays.
- A subscription to notifications, where the Solid server offers them,
  is checked only when it is made (read from the code of CSS 7.3.0): one
  made with an agent's credentials can go on for up to 14 days after
  they are deleted, and tells which items change and when, not what they
  say.
- When the profile named another default agent, its sets in another
  account, its document and an entry made for it by hand in an ACL of
  this Pod stay; `kp agent add` enters only `<kp>agents/default#id`.
- The account steps (link, client credentials) are an interface of
  CSS, not of Solid; on another Solid server this procedure does not
  apply (ADR-0008, ADR-0021).
- The protection of the credentials file is checked by its mode, as
  ADR-0023 says. On macOS an access control list on the file
  (`chmod +a`) can let others read it while the mode stays 600; that
  is not checked.
- The owner tool handles the account password during creation; it is
  in memory for that procedure only.
- Writes on CSS 7.3.0, found by the tests of task 2.1 (review of PR
  #131): a `PUT` returns no ETag, so a caller reads before it writes
  again; a `PUT` with `If-Match` on a missing address creates it
  instead of answering 412, so a conditional write cannot notice a
  document deleted elsewhere; `If-None-Match: *` is honoured. These
  are observations of the server, not decisions; how ADR-0009's
  comparison deals with them belongs to the owner tool specification.

## Server configuration

The procedure of "Creating an agent" needs a Community Solid Server
whose configuration imports `css:config/storage/location/pod.json`.
With `css:config/storage/location/root.json`, which `default.json`
imports, the server root is the storage of every resource, so CSS does
not see the Pod as the account's own and asks for a registration token
(spike 8), at which step 5 stops.

The servers this project starts also load `test/own-webids-only.json`,
which lets an account link only WebIDs in its own Pods (ADR-0085).
Whoever runs another server for real data should set the same
(`blockedWebIdPatterns` of `TokenOwnershipValidator`, CSS 7.3.0).

| Where | Configuration | Agents can be created |
|---|---|---|
| Automated tests (ADR-0021) | `test/memory-pod.json` (a copy of `spikes/css/memory-pod.json` that logs nothing, for speed): `default.json` with `pod.json`, in memory, nothing on disk, and `test/own-webids-only.json`; the test harness (`test/solid-server.ts`) starts CSS with both (task 2.1) | Yes (spike 7, 23 of 23) |
| Development (`pnpm run solid`) | `@css:config/file.json`, which imports `pod.json`, and `test/own-webids-only.json` | Yes (spike 8; with the second file 2026-12-27) |
| Stand (ADR-0064) | `@css:config/https-file-cli.json`, which imports `pod.json`, and `test/own-webids-only.json` | Yes (2026-12-27) |
| Hosted server (ADR-0021) | Not visible; links without a token, as with `pod.json` | Linking works: it links an agent WebID in the account's own Pod without a token (spike 8, 2026-11-23 and 2026-11-24). A second account is refused that WebID and gets no token for it (spike 8, 2026-11-26, 6 of 6) |

## Verified

`spikes/css/spike7.mjs` against CSS 7.3.0 in memory, locally,
2026-11-22: 18 of 18 checks with `agents/` and `memory/` at the root
of the Pod, then 23 of 23 inside the app folder of ADR-0035 (owner-only
folder ACL, `agents/` public to read below it, not listable), with
`memory-pod.json`:

- an agent document at `<kp>agents/default` and at
  `<kp>agents/<uuid>`, public to read, can be linked to the account
  and gets client credentials (with the default configuration only
  through the registration token, see spike 8; with `pod.json` without
  it);
- the agent signs in as its own WebID, writes and reads in `/memory/`
  with `acl:Read` and `acl:Write`, and can neither read nor write the
  ACL (403);
- without `solid:oidcIssuer` the agent can be linked and signs in, but
  its token is refused on every resource (401);
- deleting client credentials refuses new sign-ins; a token issued
  before still reads (valid for 600 seconds);
- `<kp>agents/` answers 401 to a listing without sign-in and 200 to
  the owner; the agent documents in it answer 200 without sign-in.

`spikes/css/spike8.mjs`, same day, two configurations:

- with the in-memory default configuration CSS asks for a registration
  token even for a WebID in the account's own Pod (spike 7 linked that
  way). The token is stored per WebID: a second account is told the
  same token, links the agent WebID while the token stands in the
  document (200), gets client credentials for it and writes into the
  first person's `/memory/` as the agent (201). Hence step 5 never
  writes the token;
- with `pod.json` (`file.json`, or `memory-pod.json` in memory) the
  owner's link succeeds at once without a token; a second account is
  refused, is asked for a token it cannot place in the document, and
  gets no client credentials that sign in as the agent (3 of 3).

`spikes/css/spike8.mjs hosted`, against the hosted server, by Amelia
on 2026-11-23 with the owner test account (#70) and repeated by Lukas
on 2026-11-24 (`spikes/css/hosted-result-spike8.txt`): an agent
document written into the account's own Pod is linked to the account
at once, without a registration token (200), and unlinked again. Two
runs on 2026-11-24 whose
token did not match that Pod wrote no document and were still linked
(200): the server does not check that the WebID document exists when
it links a WebID.

`spikes/css/spike8.mjs hosted` with a second test account, by Amelia
on 2026-11-26 (`spikes/css/hosted-result-spike8.txt`): the second
account asks for the owner's agent WebID before the owner linked it,
after, and for a WebID in the owner's Pod without a document, with the
agent document public to read as in `agents/`. Each time the server
answers 400 and asks for a registration token in the document, which
only the owner can write, and the second account gets no client
credentials that sign in as the agent (6 of 6).

### Not verified

- On the hosted server, whose version and configuration are still not
  visible: the rest of spike 7 (#70).
- The N3 Patch on the profile document that CSS created (task 2.1).
- The error answers of CSS for a WebID linked to another account, and
  for a wrong account password (task 2.1).
- The Windows path of the credentials file (ADR-0023).

## Examples

Lukas creates his default agent:

```text
$ kp agent add --default
Email of your account at https://server.example: lukas@example.org
Password: ••••
Created agent default: https://server.example/lukas/knowledge-pods/agents/default#id
```

Lukas creates a role agent for work:

```text
$ kp agent add work
Account email: ••••
Account password: ••••
Created agent work: https://server.example/lukas/knowledge-pods/agents/0b7f3c2e-5a41-4d8e-9c16-2e8f7a4b9d03#id
Credentials stored for "work"; signed in and read knowledge-pods/memory/: ok
Shown to nobody yet; choose who sees it with "kp contact show-role"
```

The command names stand for specification 1.5 (owner tool commands),
which fixes them.

## Links

- ADR-0005, ADR-0007, ADR-0008, ADR-0021, ADR-0023; ADR-0030 and
  ADR-0031
- Specification 1.2 (Pod layout: ACLs of `/memory/`, role views) and
  1.5 (owner tool commands), not written yet
- Solid-OIDC: https://solidproject.org/TR/oidc
- CSS account API:
  https://communitysolidserver.github.io/CommunitySolidServer/latest/usage/account/json-api/
- CSS client credentials:
  https://communitysolidserver.github.io/CommunitySolidServer/latest/usage/client-credentials/
- PROV-O: https://www.w3.org/TR/prov-o/
