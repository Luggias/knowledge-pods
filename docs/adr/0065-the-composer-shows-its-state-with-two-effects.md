---
summary: The chat's composer shows that the agent works with a beam along its border and that the microphone listens with a glow that follows the voice, as the project film showed them; the two React packages of the film, `border-beam` and `voice-glow`, build them; both write `<style>` elements with names per instance, so the app's Content-Security-Policy allows inline styles (`style-src 'self' 'unsafe-inline'`) while scripts stay limited to the page's own files; adds an exception to the policy of ADR-0063, which is proposed with it.
read_when:
  - Changing the composer, its effects or the page's dependencies.
  - Changing the app's Content-Security-Policy.
---

# 0065. The composer shows its state with two effects

- Status: proposed
- Date: 2026-12-06
- Deciders: Lukas Kapferer, Amelia Gasser
- Issue: #149

## Context and problem statement

The project film shows the chat's composer with two effects: a beam
that runs along the field's border while the agent works, and a glow
under the field that rises with the voice while the microphone listens
(ADR-0066). The film built them with two React packages. The app's
page runs under a Content-Security-Policy that ADR-0063 limits to the
page's own files; both packages write `<style>` elements whose rules
carry a name made per instance, so no hash of them can be known in
advance. Whether the app shows the effects, with what, and what the
policy allows have to be decided.

## Decision drivers

- The app looks and behaves as the film showed it.
- The page runs no script but its own (ADR-0063); foreign text never
  becomes markup.
- Few and healthy dependencies (AGENTS.md, section 6).

## Considered options

1. The film's packages, and the policy allows inline styles.
2. The film's packages, each style allowed by its hash.
3. The film's packages, each style allowed by a nonce of this start.
4. Effects of our own in the page's stylesheet.
5. No effects.

## Decision outcome

Chosen: "Option 1", because it gives the film's effects at once, and
allowing inline styles leaves the rules that keep foreign text from
running untouched: scripts stay limited to the page's own files, and
the page still writes no HTML.

- `border-beam` (1.4.1) draws a beam along the composer's border while
  a reply is under way, from the message sent until `done`, `error` or
  Stop.
- `voice-glow` (0.5.0) draws a glow along the composer's lower edge
  while the microphone records; it reads the level from the recording's
  own stream, in the page, and sends nothing anywhere.
- Both are development dependencies of `app`, at exact versions, as
  React is: Vite builds them into the page, and Node never loads them.
- The app's Content-Security-Policy gains `style-src 'self'
  'unsafe-inline'`. Everything else of the policy stays: ADR-0063's
  rule, no inline script and no `eval` (`default-src 'self'`), and the
  directives the specification of the app adds (`img-src 'self'
  data:`, `frame-ancestors 'none'`, `base-uri 'none'`, `form-action
  'none'`).
- Under `prefers-reduced-motion` the page's own animations stop; the
  packages follow it as they document.

### Consequences

- Good: the composer shows the two states the film showed, with the
  code that drew them there.
- Good: no script rule changes; the lint rule and the markup test of
  ADR-0063 still guard the same thing.
- Bad: two more dependencies of one maintainer, with their upkeep.
- Bad: a style injected into the page would now apply. It needs a place
  that writes markup, which the lint rule forbids; and with
  `default-src 'self'` such a style can load nothing from another
  host, so it can change how the page looks but send nothing away.

### Limits

- The policy no longer tells a reviewer that no inline style exists;
  that the page writes no markup rests on the lint rule and the test
  alone.

## Pros and cons of the options

### Option 1: The film's packages, inline styles allowed

- Health (AGENTS.md, section 6; checked 2026-12-06): both MIT, both at
  their latest version, from one maintainer's repository.
  `border-beam` 1.4.1, released September 2026, about 690,000
  downloads a week; `voice-glow` 0.5.0, released November 2026, about
  240,000 a week, still before 1.0, so a minor release may break it.

- Good: the effects as filmed, at once; scripts stay limited.
- Bad: inline styles allowed for the whole page, as above.

### Option 2: Each style allowed by its hash

- Good: the policy would name each allowed style.
- Bad: not possible: the packages make the rules' names per instance,
  so the text, and its hash, is not known before the page runs.

### Option 3: A nonce per start

- Good: only styles that carry the nonce of this start would apply.
- Bad: the server would have to write the nonce into the page, and the
  packages take none; it needs a fork of both.

### Option 4: Effects of our own

- Good: no dependency; the policy stays as it is.
- Bad: the film's effects rebuilt by hand in CSS, more code to review,
  and still not the same look.

### Option 5: No effects

- Good: nothing to add.
- Bad: the composer gives no sign that the agent works or that the
  microphone listens, beyond the Stop button; not the app of the film.

## Links

- ADR-0063 (the local app and its policy), proposed with this ADR,
  whose policy this ADR adds an exception to;
  ADR-0066 (the microphone); ADR-0062 (the chat).
- `border-beam` and `voice-glow` on npm, MIT, source in
  github.com/Jakubantalik/Libraries.dev.
- Issue #149.
