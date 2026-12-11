# The stand

The scripts of the presentation's stand (task A.5, ADR-0064): the Solid
server on the presenting machine, the prepared people, and the reset
between visitors. `prepared.json` holds the prepared state: the people,
their contacts, the topics and the memories with what their
classification is checked for.

Nothing secret is in this folder. The passwords, the certificate and
the record of the stand's own client credentials lie in `.data/stand/`
of the repository's main checkout (git-ignored); the Solid server's
data lies in `~/.kp-stand/` (`KP_STAND_HOME`), outside the repository.

## On the presenting machine

Both laptops are in a network of our own (a hotspot or a travel router
with a password), never the venue's.

1. `pnpm install --frozen-lockfile` and `ppnpm run build`.
2. `pnpm run stand:server`, in a terminal of its own. It runs until it
   is stopped. The first start makes the certificate for this machine's
   name in the local network (`KP_STAND_HOST` gives another name) and
   prints the server's address. macOS asks once whether Node may accept
   incoming connections: allow it.
3. `pnpm run stand:people`. It creates Richard, Jonas and Lea with
   passwords made at random, and ends with the lines to run on each
   laptop.
4. In the terminal that runs `kp`, here and in the one Claude Code is
   started from:
   `export NODE_EXTRA_CA_CERTS=<main checkout>/.data/stand/ca.crt`,
   then the lines `stand:people` printed for Richard, in their order:
   the WebID and the Pod, `kp setup`, the classification and the chat's
   model, `kp app`.

## On the second laptop

1. Copy `.data/stand/ca.crt` over (it is the public half, no secret)
   and `export NODE_EXTRA_CA_CERTS=<where it lies>` in the terminal that
   runs `kp`.
2. The lines `stand:people` printed for Jonas, in their order; `kp setup`
   asks the password, which is in `.data/stand/passwords.json` on the
   presenting machine.
3. If the presenting machine's name does not resolve, enter it with its
   address in `/etc/hosts`.

Each laptop runs Ollama with the model of `prepared.json` (ADR-0056).

## The reset

- Once, after `kp setup` on both laptops: `pnpm run stand:reset -- --adopt`.
  It records the client credentials that exist now as the stand's own.
- Between visitors: `pnpm run stand:reset`. It takes about a minute with
  the local model, restores the prepared state through the owner tool's
  functions and checks it: nobody but the owner and the owner's agents
  reads any topic, and the prepared memories have the topic, type and
  "about another person" of `prepared.json`. A reset whose check fails
  ends with exit code 1 and is run again.

A visitor who logged the person out: `kp owner login`, then `kp app`.

## After the presentation

Stop the server, delete `~/.kp-stand/` and `.data/stand/`, and take
`NODE_EXTRA_CA_CERTS` out of the terminals. Nothing was installed.
