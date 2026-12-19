---
summary: Outside core, a fetch is called only through noRedirect from core or with redirect "manual" written in the call, and a lint rule fails the build on any other direct call; core offering every Solid method and forbidding fetch outside it is a later step.
read_when:
  - Calling a fetch outside Solid access in core (read, write, remove, list, aclAddress), in any package.
  - Handing a fetch to a library outside this repository.
  - Changing the lint rules in eslint.config.js.
---

# 0061. A fetch outside core follows no redirect either

- Status: accepted
- Date: 2026-12-05
- Deciders: Lukas Kapferer
- Issue: #141

## Context and problem statement

ADR-0048 has Solid access follow no redirect: the connection of the
sign-in module and Solid access in `core` (`read`, `write`, `remove`,
`list`, `aclAddress`, specification 1.3) send every request with
`redirect: "manual"`. A request that a package sends
with a `fetch` directly, outside `core`, follows redirects unless it
sets the flag itself, and a `fetch` the module did not hand out (a
browser sign-in, `globalThis.fetch`) does not set it. Today every such
request sets it (#141 lists them), but nothing keeps a new one from
forgetting it, and the next tasks add requests to Pods of others
(#204, task 5.1). ADR-0048 leaves this as an Open point.

## Decision drivers

- A foreign server must not send an agent's signed-in request to the
  user's own Pod (ADR-0048, `docs/architecture/threat-model.md`)
- A rule a machine checks, rather than one every author and reviewer
  has to remember
- Effort before M4

## Considered options

1. A lint rule against a `fetch` call without `redirect: "manual"`
2. A wrapper in `core` around every `fetch` a package receives
3. `core` offers every Solid method, and no `fetch` outside `core` and
   the sign-in module
4. Leave it to review
5. Options 1 and 2 together, with the wrapper at each direct call of
   a `fetch` outside `core`
6. Options 1 and 2 together, with the wrapper at every entry point of
   a library that receives a `fetch`

## Decision outcome

Chosen option: "Option 5", because the lint rule fails the build on a
direct call that forgets the flag, so no author or reviewer has to
remember it; because the wrapper covers a call whose options come
from elsewhere, which the rule cannot read; because a `fetch` that
reaches the network through `core` needs neither, as `core` sets the
flag itself; and because it is little work (Lukas, 2026-12-05,
choosing options 2 and 1 as Amelia proposed in #141, and the wrapper
at each direct call).

- `core` exports `noRedirect(fetch)`, which returns a `fetch` that
  sends every request with `redirect: "manual"`, whatever the caller
  asks.
- Outside Solid access in `core`, a package calls a `fetch` it holds only through
  `noRedirect(fetch)(…)`, or with `redirect: "manual"` written in the
  options object of the call. This holds in the source of every
  package under `packages/`, the sign-in module and the libraries
  alike; the app's page and the stand are left out (Limits).
- A package that hands a `fetch` to a library outside this repository
  wraps it with `noRedirect` first. Handing it to `core` or to another
  package of ours needs no wrapper: their direct calls follow these
  rules too.
- A lint rule (`no-restricted-syntax` in `eslint.config.js`) knows a
  fetch by its name: any name that contains "fetch" (`fetchFn`,
  `session.fetch`, `globalThis.fetch`). Outside Solid access in
  `core` it refuses a call of a fetch by its plain name unless the
  call has no spread argument and its second argument is an object
  written in the call that holds `redirect: "manual"` itself, with no
  spread, computed key or other `redirect` after it. It refuses
  outright these other ways of reaching a fetch: behind `!`, `as`,
  `satisfies` or a type assertion, through a computed key on a fetch
  or one that names a fetch, `call`, `apply`, `bind` or `Reflect`,
  as the tag of a template, and as part of a callee or a tag that is
  neither a name, a member, a call nor a function written in place
  (`??`, `||`, `?:`, `await`, a comma). A call through
  `noRedirect(…)` is not a call of a fetch by its name, and neither is
  a function called where it is written; the calls inside it are
  checked as any other. The rule covers the source of the packages
  under `packages/` (`packages/*/src`), not their tests (which reach
  only the local test server), the app's page or the stand (Limits).
- The one exception is where the sign-in module creates its raw
  connection, which leaves the module only inside the connection that
  sets the flag on every request (ADR-0048); the line says so.
- This adds a rule to ADR-0048 and replaces none; ADR-0048's Open
  point has a note pointing here.

### Consequences

- Good: a direct call that forgets the flag fails `pnpm run lint`, the
  pre-commit hook and CI.
- Good: a call whose options come from elsewhere, such as a `fetch`
  that only passes a request on, is safe through the wrapper.
- Good: no package gains a dependency. The direct calls in the
  packages, those of `kp` and the owner tool to Solid servers and
  accounts and those of `memory` and the app to a model or the speech
  recognizer (ADR-0056, ADR-0062, ADR-0066), carry the flag already and are now
  checked.
- Bad: the rule knows a `fetch` only by its name and refuses only the
  ways listed above. A `fetch` under another name
  (`const get = fetchFn; get(url)`, `const { fetch: get } = session`),
  one reached through `Reflect` under another name (`const R = Reflect`),
  one reached through a key held in a variable (`globalThis[key](url)`)
  or computed from an expression (`globalThis["fe" + "tch"](url)`),
  one put in an array or object and called from there
  (`const fs = [fetchFn]; fs[0](url)`, `({ f: fetchFn }).f(url)`), one
  reached through `Function.prototype.call.call` or passed on as a
  callback (`.then(fetchFn)`), one returned by a call that takes a
  fetch or by a function written in place (`wrap(fetchFn)(url)`,
  `(() => fetchFn)()(url)`), and a `fetch` handed to a library outside
  this repository are not seen; they rely on the rules above and on
  review.
- Bad: the rule fails closed rather than open. It also refuses a
  function or value that only has "fetch" in its name and sends no
  request (`prefetch(…)`, `fetched!.ok`), a call of `Reflect` that only names a fetch
  (`Reflect.has(options, "fetch")`), a fetch behind `!` or `as` even
  with the flag, and
  the flag written as a string key or with `as const`; such code needs
  another name or the plain form.

### Limits

- In `core`, only `solid.ts` is left out of the rule, since Solid
  access there sets the flag itself; a new call of a fetch in another
  file of `core` is checked.
- The rule does not cover the app's page (`packages/app/page`,
  ADR-0063). It runs in the browser and calls only the app's own
  server at its own origin, holds no Solid token, and its calls carry
  no flag. A request of the page to any other server would need the
  flag and the rule extended to the page, whose own entry for
  `no-restricted-syntax` would otherwise replace it.
- The rule does not cover the stand (`stand/`, ADR-0064), which
  prepares the accounts of the presentation. Its signed-in requests
  use the sign-in module's connection, which sets the flag, and its
  account calls send `redirect: "error"`, which follows no redirect
  either.
- Tests send requests without the flag; they reach only the local
  test server.
- Signing in (discovery of the issuer, the token request) stays inside
  Inrupt's library, the accepted Limit of ADR-0048.

### Later steps

- Option 3: `core` offers the Solid methods that packages now send
  themselves (`HEAD`, `POST`, the delete of an ACL), and a lint rule
  forbids any `fetch` outside `core` and the sign-in module. Cost: the
  most work of all options, and the account interface of the owner
  tool, which is not Solid access, needs an exception or methods of
  its own. Condition: a request outside `core` is found that follows a
  redirect despite the wrapper and the rule, or the owner tool needs
  more Solid methods than `core` offers anyway (task 5.1).

## Pros and cons of the options

### Option 1: a lint rule only

- Good: cheap; a new direct call that forgets the flag fails the
  build.
- Bad: misses a `fetch` passed on as a value whose options come from
  elsewhere, as in `recall`, which passes each request of `core` on.

### Option 2: a wrapper only

- Good: covers a `fetch` passed on as a value.
- Bad: a new call site can skip the wrapper, and nothing notices.

### Option 3: `core` offers every Solid method

- Good: the strongest; no `fetch` outside `core` and the sign-in
  module at all.
- Bad: the most work; the account interface is not Solid access and
  needs an exception or methods of its own.

### Option 4: leave it to review

- Good: no work.
- Bad: relies on every author and reviewer; the gap of ADR-0048 opens
  again with the first call that forgets the flag.

### Option 5: lint rule and wrapper at each direct call

- Good: every direct call is checked by the build; the wrapper covers
  options from elsewhere; about fifteen direct calls are checked, and
  six had to change.
- Bad: a `fetch` under another name, or handed to another library, is
  not checked by the rule.

### Option 6: lint rule and wrapper at every entry point

- Good: everything a library function does with its `fetch` after the
  first line is covered, a hand-over to another library included.
- Bad: 39 exported functions of `memory` and the owner tool take a
  `fetch` today; a new one can forget the line, and nothing notices,
  which is the weakness this ADR removes. Letting `kp` and the memory
  server wrap their own `fetch` as well gains nothing, since theirs
  comes from the sign-in module, which sets the flag already.

## Links

- ADR-0048 (Solid access follows no redirect), given a rule; ADR-0027
  (packages and lint rules); ADR-0008 and ADR-0034 (the sign-in
  module and its `fetch`); ADR-0063 (the local app and its page);
  ADR-0064 (the stand); ADR-0056, ADR-0062 and ADR-0066 (the models
  and the speech recognizer); ADR-0075 (pnpm)
- Issue #141 (the list of requests outside `core`, the options, the
  choice); issue #70 (the hosted server after an update)
- Fetch standard, `redirect` mode:
  https://fetch.spec.whatwg.org/#concept-request-redirect-mode
