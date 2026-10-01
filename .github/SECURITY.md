# Security Policy

Pods of Knowledge handles personal memory and decides who may see it. A
weakness in sharing or access control can expose data about people who
never chose to share it, so reports are welcome and treated as urgent.

## Reporting a vulnerability

This repository is private, and everyone who can read it is a collaborator.
Report directly to Lukas Kapferer or Amelia Gasser through the channel you
already use with them, not through an issue or pull request: an issue title
alone is visible to everyone with access.

If the repository is ever made public, GitHub private vulnerability
reporting becomes the route and this section changes with it.

## What to include

- What an attacker can do, as an outcome (read memory that was not shared,
  bypass a revocation, impersonate a WebID)
- Steps to reproduce, including the exact request or input
- The affected commit SHA

Please use synthetic data only in reports.

## Scope

In scope: this repository and how it uses Solid servers, identity providers
and LLM providers. Vulnerabilities in those third-party systems themselves
should be reported to their maintainers.

## Known limitations

The project is pre-alpha and not intended for real personal data. Known
limitations are listed here as they arise.
