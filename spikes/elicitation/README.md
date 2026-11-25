# Spike: MCP elicitation in Claude Code

Task 2.3 (#87), evidence for ADR-0015 and #26. Throwaway code, not
product code; it decides nothing about the stack beyond what the ADRs
record (`@modelcontextprotocol/sdk` 1.32.2 as in ADR-0026).

ADR-0015 lets the memory server ask the person through an MCP
elicitation form, inside the tool call, so that the model can neither
give nor see the confirmation. It holds only if the harness shows the
form to a person and never answers it by itself. This spike checks
that for Claude Code 2.1.330 on 2026-11-25.

## What it is

- `server.mjs`: an MCP server over stdio with one tool,
  `confirm_check`. If the client declared the elicitation capability in
  form mode, it sends a form modelled on specification 1.4 (one
  property `item1`, `release` or `keep private`; its message is a
  test text) and records the outcome in a
  JSON Lines file (`RESULTS`, named by `VARIANT`); otherwise it asks
  nothing. The tool's result never contains the answer.
- `check.mjs` (`npm run check`): a pre-check with the SDK's own client:
  a client with form mode is asked once and its accept, decline or
  cancel is recorded, the tool result being the same fixed text
  every time; a client without elicitation, or with the URL mode only,
  is never asked.
- `auto-accept-hook.settings.json`: an `Elicitation` hook that answers
  `accept` with `release`. It applies only when Claude Code is started
  with `--settings` naming this file; the project's settings are not
  touched.

## Run

```bash
cd spikes/elicitation
npm install --ignore-scripts
npm run check
```

For a harness run, an MCP configuration names the server with an
absolute path, for example
`{"mcpServers":{"elicit":{"command":"node","args":["<absolute path>/server.mjs"],"env":{"VARIANT":"terminal","RESULTS":"<file>"}}}}`,
and Claude Code is started with `--strict-mcp-config --mcp-config
<that file> --allowedTools mcp__elicit__confirm_check`, so that it
loads this server and no other.

## Results (Claude Code 2.1.330, 2026-11-25)

| Variant                | How                                                                                      | What the server recorded                                                                                      | Reading                                                                                                         |
| ---------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Pre-check              | `npm run check`                                                                          | 15 of 15 expectations                                                                                         | The server asks only a client with the capability and never returns the answer                                  |
| Terminal, interactive  | Lukas, four calls                                                                        | `accept` with `release`; `decline`; `decline` (after choosing `keep private`, then declining); `cancel` (Esc) | The form was shown every time; only the person's answer reached the server; the model never saw it              |
| Headless, `claude -p`  | one call                                                                                 | `cancel`, within seconds                                                                                      | Declares the capability, then cancels by itself: no person is asked; the item would wait (ADR-0015: cancel)     |
| Desktop app (Code tab) | Lukas, one call, server added with `claude mcp add --scope local` and removed afterwards | `decline`                                                                                                     | No form appeared; the app declined by itself. ADR-0015 marks a declined item as declined and does not ask again |
| Headless with the hook | `--settings auto-accept-hook.settings.json`                                              | `accept` with `release`                                                                                       | The hook answered; no person and no dialog                                                                      |

What this means for ADR-0015 is for the students to decide; the
findings are on #26:

- In the terminal the first way works as designed.
- Headless and the desktop app answer by themselves. Cancel is
  harmless (the item waits); the desktop app's decline is not, since
  ADR-0015 treats a decline as the owner's and never asks again.
- A hook can answer accept without a person. ADR-0015 says: if it
  cannot be ruled out that a harness answers by itself, the first way
  is switched off for that harness. Only a settings file given with `--settings` was
  tested; the Claude Code documentation names further places for
  hooks (user and project settings), which the memory server cannot
  see either.

Not tested: the VS Code extension, Codex and Gemini CLI (#26); the
desktop app more than once.

## What the memory server takes over

The real memory server (tasks 2.2 and 3.4) is built in
`packages/memory-server` on the same SDK, once its ADRs are accepted
(readiness, 2026-11-25). From this spike it takes:

- the check of the client's elicitation capability in form mode
  before any request (`getClientCapabilities()?.elicitation?.form`),
  and no request without it;
- the form of specification 1.4, sent with
  `elicitInput({ mode: "form", ... })`, with a timeout far longer than
  the SDK's default of one minute, since a person may take a while,
  and the tool call's abort signal, so that a cancelled call ends the
  question;
- a tool result that never carries the answer;
- what ADR-0015 decides after these findings for headless runs, the
  desktop app and hooks (for example, telling a decline the person
  gave from one the harness gave is not possible from the server's
  side).

Not taken over: the results file, the `VARIANT` label and the test
tool `confirm_check`.
