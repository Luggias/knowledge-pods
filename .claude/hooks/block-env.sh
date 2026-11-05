#!/bin/sh
# PreToolUse hook: block access to .env files, except the public template
# .env.example (see AGENTS.md). Covers Bash commands and the file tools
# (Read/Edit/Write/Grep/Glob), matching the actual tool input instead of the
# whole hook JSON envelope. Pattern-based best effort; the permission denies
# and PR review remain on top.
# Reads the hook JSON from stdin; exit 2 blocks the call and shows stderr.
input=$(cat)
if command -v jq >/dev/null 2>&1; then
  target=$(printf '%s' "$input" | jq -r \
    '.tool_input // {} | (.command // ""), (.file_path // ""), (.path // ""), (.pattern // ""), (.notebook_path // "")' \
    2>/dev/null) || target=$input
else
  # Without jq, fall back to the whole payload (over-blocks, never under-blocks).
  target=$input
fi
stripped=$(printf '%s' "$target" | sed 's/\.env\.example//g')
# ".env" as its own token: at the start or after a separator, not followed by
# a word character. Matches ".env" and ".env.staging"; does not match
# "process.env.X" or "import.meta.env".
if printf '%s' "$stripped" | grep -Eq '(^|[^A-Za-z0-9_])\.env([^A-Za-z0-9_]|$)'; then
  echo "Blocked: commands must not touch .env files (only .env.example). Ask the user to make the change and give them the exact lines." >&2
  exit 2
fi
exit 0
