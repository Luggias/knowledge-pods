---
summary: The run's comparison of a contact's default agent with the profile preselects keeping an agent whose document is gone or names someone else, and only reports a profile with more than one agent or an agent server that does not answer; amends ADR-0009.
read_when:
  - Building or changing the comparison of contacts' default agents with their profiles in the owner tool's run.
  - Writing the questions or reports of a changed default agent.
---

# 0084. An agent that may still be in use is not removed by Return

- Status: proposed
- Date: 2026-12-21
- Deciders: the maintainer who accepts it (`AGENTS.md` section 3)
- Issue: #114

## Context and problem statement

Every run of the owner tool compares the default agent the address book
names for a contact with the contact's profile and the agent document,
both ways (ADR-0009; specification 1.3). ADR-0009 says: "An agent that
no longer exists or was replaced is reported, and the owner confirms
removing or replacing the entry; removing is preselected." Since task
5.1 runs this comparison on every command in a terminal, the
preselection is reached often, and a press of Return takes the agent
out of every grant, ACL and group block of the contact.

The owner tool reads a profile and an agent document without sign-in
and cannot tell every state apart from a lasting change: an agent
document can be missing or name someone else because the contact gave
the agent up, or its server can be down for a moment; a profile can
name two agents because the contact is changing agents and has added
the new one before deleting the old. Removing is the safe direction
for privacy (ADR-0003), but a removal the owner did not mean cuts a
contact off until the owner confirms the agent again.

## Decision drivers

- A removal is the critical direction, and it must stay possible at
  any time (ADR-0003)
- Nothing becomes readable without the owner (ADR-0014): no question
  may grant by Return
- A press of Return should not take access from an agent the contact
  still uses
- The owner can still remove at once, in a terminal and without one

## Considered options

1. Keep ADR-0009: removing preselected in every case
2. Tell the cases apart: keeping preselected where the agent may still
   be in use, only a report where nothing can be confirmed, removing
   preselected where the profile names no agent
3. Never ask: only report, and remove only with `kp contact add
   --remove-old-agent`

## Decision outcome

Chosen option: "Tell the cases apart", because it keeps removing
possible at once and preselected where the contact clearly gave the
agent up, without a Return taking access in the states that are most
often passing.

This replaces, in ADR-0009 ("The run compares"), the rule quoted
above, "removing is preselected", for these cases; the rest of that
rule stays:

- **The agent document of the agent the address book names is gone**
  (the server answers 404 or 410) **or names someone else:** the agent
  no longer acts for the contact. It is reported; in a terminal the
  owner is asked to remove it or decide later, **later preselected**.
  Without a terminal it is only reported, and `kp contact add <webid>
  --remove-old-agent` removes it.
- **The agent document's server does not answer** (a timeout, another
  status, no Turtle): reported as a profile that cannot be read, no
  question.
- **The profile names more than one default agent, or one whose
  address is not accepted:** reported, no question.
- **The profile names another agent whose document does not name the
  contact:** reported, no question; there is nothing to confirm.
- **The profile names no default agent:** ADR-0009 stands: reported,
  and in a terminal remove or later, **removing preselected**.
- **The profile names another agent that passes the check both ways:**
  ADR-0009 stands: remove (preselected), replace, or later.

In every case the contact gets nothing new until the agent is
confirmed or the state is put right (ADR-0009, specification 1.5); a
question grants only on an explicit answer, never by Return.

### Consequences

- Good: a contact changing agents midway, or an agent server down for
  a moment, does not lose access by a press of Return.
- Good: removing stays one answer away in a terminal, and one command
  without one (`--remove-old-agent`, which needs only the WebID).
- Bad: an agent the contact gave up keeps the access it has until the
  owner answers "remove" or runs `--remove-old-agent`; the run reports
  it on every command until then.
- Bad: the owner tool has to tell a server that answered from one that
  did not, so the check of specification 1.3 returns one more detail.

### Limits

- The owner tool still cannot tell a contact who gave an agent up from
  one whose agent document was changed by someone else; the owner
  decides, as before.
- A server that answers 404 by mistake is taken as "gone"; the
  preselection of keeping limits the harm to one more question.

## Pros and cons of the options

### Keep ADR-0009: removing preselected in every case

- Good: one rule for every case; the critical direction is the
  default (ADR-0003).
- Good: no change to ADR-0009 or to the check of specification 1.3.
- Bad: a press of Return takes access from an agent the contact may
  still use (two agents while changing, a server down for a moment),
  and now on every command in a terminal.
- Bad: the owner has to confirm the agent again to undo it.

### Tell the cases apart

- Good: Return removes only where the profile names no agent, which is
  the clearest sign that the contact gave it up.
- Good: removing stays possible at once in every case.
- Bad: more cases, texts and questions to build and to test.
- Bad: an agent given up keeps its access until the owner acts.

### Never ask: only report

- Good: no question can take access by mistake.
- Bad: a removal the owner wants needs a separate command, also in a
  terminal, against ADR-0009's question.
- Bad: reports that repeat on every command are easy to ignore, so an
  agent given up would keep its access longer.

## Links

- Amends ADR-0009 (the owner tool is the only writer of access): the
  preselection of the comparison of entered agents
- ADR-0003 (removal is the critical direction), ADR-0007 (the reader's
  default agent), ADR-0014 (nothing readable without the owner)
- Specification 1.3 (the check of a default agent), specification 1.5
  ("A changed default agent", Errors) in `docs/spec/owner-commands.md`
- Issues #114 (task 5.1), #94 (task 4.1)
