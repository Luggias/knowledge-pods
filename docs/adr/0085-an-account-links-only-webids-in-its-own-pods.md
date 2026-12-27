---
summary: The Solid servers this project starts let an account link only WebIDs in its own Pods, so nobody can keep credentials for a person's or an agent's WebID in another account; on any other server that stays a stated limit which only the server's operator can end, and a replaced default agent keeps its address; amends ADR-0008 and ADR-0031.
read_when:
  - Configuring or starting a Solid server for tests, development or the stand.
  - Creating, replacing or deleting the credentials of an agent or of the person.
  - Choosing a Solid server to run the project on.
---

# 0085. An account links only WebIDs in its own Pods

- Status: accepted
- Date: 2026-12-27
- Deciders: Amelia Gasser
- Issue: #305

## Context and problem statement

On Community Solid Server (CSS) 7.3.0 an account may link a WebID that
lies outside its own Pods if the WebID's document holds a registration
token the server names. The link then lasts without the token, and the
account can create client credentials for that WebID. Whoever has the
person's own sign-in (ADR-0031), for example from a lost machine, can
write the token into any document of the Pod. They can so keep
credentials in an account of their own, for the default agent and for
the person. The person sees these nowhere, and deleting every set in
their own account does not end them, so ADR-0008's rule that deleting
the credentials ends an agent's access does not hold.

## Decision drivers

- A person can end the access of a lost machine for certain
- Losing only the agent's credentials, the common case, costs nobody
  else any work
- Works with accounts and Pods on servers we do not run
- Effort in the prototype stage

## Considered options

1. The servers we start refuse every link of a WebID outside the
   account's own Pods; elsewhere the limit is stated, in the documents
   and by the command
2. State the limit only
3. A second way to replace the default agent that gives it a new address
4. Take the agent's issuer out of its document, or change it, for a time

## Decision outcome

Chosen option: "Option 1", because it is the only one that prevents the
credentials instead of looking for them afterwards, and it costs our
servers nothing they use.

- Every Solid server this project starts, the spikes excepted, loads
  `test/own-webids-only.json` next to its configuration: the automated
  tests, `pnpm run solid` and the stand. It sets
  `blockedWebIdPatterns` of the server's ownership check to a pattern
  that matches every WebID. A WebID in one of the account's own Pods is
  linked before that check, so persons and agents are linked as before.
- `kp agent replace-default` keeps the agent's address, on every server.
- The command says that credentials made in another account are not
  shown on the account page and do not end with it, and that whoever
  runs the server can remove them.
- The owner tool works with any other server as before; it does not
  test whether that server has this setting.

Replaced rule of ADR-0008 (amended), in "Decision outcome":

> Every agent WebID has its own client credentials. Deleting them on
> the Solid server ends that agent's access.

now: every agent WebID has its own client credentials. Deleting them
ends that agent's access if no other account of the server has linked
the agent's WebID. The servers we start refuse such a link.

Replaced consequence of ADR-0031 (amended), in "Consequences":

> Bad: the secret does not expire. Whoever gets it out of the keychain
> can read every item, grant access to anyone and delete data until
> the person deletes the credentials on the Solid server.

now: the same, and on a server that lets another account link the
person's WebID, whoever had the secret can go on after that deletion,
with credentials of another account.

Every other rule of ADR-0008 and ADR-0031 stays.

### Consequences

- Good: on the servers we start, deleting the credentials in the
  person's account leaves none for their WebIDs in another account. This
  closes one way to keep the access of a lost machine; the others are in
  specification 1.3, Limits.
- Good: nothing changes for a person or an agent whose WebID lies in the
  account's own Pod, which is how the owner tool creates agents
  (specification 1.3).
- Bad: on the servers we start, a person whose WebID lies elsewhere
  cannot link it to an account.
- Bad: the setting belongs to CSS, not to Solid, and has to be made by
  whoever runs a server.

### Limits

- On a server without the setting the person can neither see nor end
  credentials made in another account. Only whoever runs the server can
  remove the link. The hosted server is one: it asked a second account
  for a registration token (spike 8, 2026-11-26), which a server with
  this setting does not.
- The setting refuses new links. One made before stays.
- CSS 7.3.0 takes a spelling with `..` or `%2e` that begins in the
  account's own Pod for the account's own (`<base>mine/../yours/card#me`)
  and links it. To its ACLs that is a different WebID, so it opens
  nothing unless someone with the person's sign-in enters that spelling
  in an ACL. Such an entry is a stranger's, although it looks like the
  person's own.
- Someone at a browser that is still signed in to the person's own
  account needs no link: they can add a login of their own to the
  account, or enter another owner of the Pod (specification 1.3,
  Limits).
- What was changed in the Pod with the person's sign-in stays until the
  person undoes it, on every server (specification 1.3, Limits): an ACL
  that names another WebID, or another issuer in the profile.

## Pros and cons of the options

### Option 1: The servers we start refuse foreign links

- Good: prevents the credentials, for the agent and for the person.
- Good: one small file, loaded next to each configuration.
- Bad: no help on servers others run; WebIDs from elsewhere cannot be
  linked on ours.

### Option 2: State the limit only

- Good: no change to a server.
- Bad: the gap stays open on our own servers too, where one setting
  closes it.

### Option 3: A new address for the agent

- Good: credentials for the old address reach nothing once it is out of
  the ACLs.
- Bad: does not help: the same way gives credentials for the person's own
  WebID, whose holder can give themselves any access again, to the new
  agent too.
- Bad: every owner who shares with the person confirms the new agent
  (ADR-0009).

### Option 4: Another issuer in the agent's document

- Good: no new address.
- Bad: does not help: the other account lies on the same server and so
  has the same issuer. Once the issuer is put back, its credentials work
  again. The server also remembers a WebID's issuers for two minutes.
- Bad: the holder of the person's sign-in can change it back.

## Links

- Issue #305; related #162 (replacing the default agent), #70 (hosted
  server)
- Amends ADR-0008 (sign-in with client credentials) and ADR-0031 (owner
  sign-in from the command line)
- Depends on ADR-0021 (Community Solid Server locally and hosted);
  related ADR-0009 (confirming an agent)
- Tried on CSS 7.3.0 in memory, on 2026-12-27: with the person's sign-in
  the token was written and removed again, and a second account linked
  the WebID and created credentials. After every set in the person's
  account was deleted, the second account's still read a private item, as
  the agent and as the person, and as the person also its ACL. With the
  setting no token was named and the link was refused, on the test
  server and on the configurations of `pnpm run solid` and of the stand;
  without it, `file.json` named a token. Removing a link ended the
  credentials made with it at the next sign-in.
- Spike 8 (`spikes/css/spike8.mjs`): the same for an agent's WebID
