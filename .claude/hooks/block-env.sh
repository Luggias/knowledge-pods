#!/bin/sh
# PreToolUse hook for Bash: block any shell command that references a .env
# file other than the public template .env.example (see AGENTS.md).
# Reads the hook JSON from stdin; exit 2 blocks the call and shows stderr.
input=$(cat)
stripped=$(printf '%s' "$input" | sed 's/\.env\.example//g')
if printf '%s' "$stripped" | grep -Eq '\.env([^A-Za-z0-9_]|$)|\.env\.[A-Za-z]'; then
  echo "Blocked: commands must not touch .env files (only .env.example). Ask the user to make the change and give them the exact lines." >&2
  exit 2
fi
exit 0
