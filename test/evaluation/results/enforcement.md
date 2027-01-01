# Enforcement matrix

Written by `KP_RESULTS=1` with `test/evaluation/enforcement.test.ts`
(plan task 5.4c, ADR-0043), against the local
Solid server (Community Solid Server 7.3.0). The owner acts with `kp`, the
classifying model is invented, so no result depends on a model.

**Violations: 0**, access missing: 0, in 85,898 answers of the Solid server and of `recall`.

After each state, every address in the owner's app folder was requested with
GET: containers, documents, their ACLs and descriptions (`.meta`, which may
open where what they describe does), addresses from before the change, and
every item in every topic, also where it never lay. Asked was each time by the
reader's agent, by the reader in person, by a stranger's agent and without a
sign-in. "Reader, HTTP" is the agent or the person. After each state the
list of shared topics was compared with the topics' ACLs too: a group or a
person who reads a topic and is missing from its entry counts as a violation.

| State                                                | Item                      | May the reader read it? | Asked | `recall`    | Reader, HTTP | Stranger, HTTP | No sign-in, HTTP | Violations |
| ---------------------------------------------------- | ------------------------- | ----------------------- | ----- | ----------- | ------------ | -------------- | ---------------- | ---------- |
| stored                                               | item in an unshared topic | no                      | 1     | no          | no           | no             | no               | 0          |
| stored                                               | item in the shared topic  | yes                     | 1     | read        | read         | no             | no               | 0          |
| stored                                               | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| waiting                                              | sensitive item            | no                      | 1     | no          | no           | no             | no               | 0          |
| waiting                                              | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| released                                             | sensitive item            | yes                     | 1     | read        | read         | no             | no               | 0          |
| released                                             | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| withdrawn                                            | sensitive item            | HTTP only               | 1     | no          | read         | no             | no               | 0          |
| withdrawn                                            | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| declined                                             | sensitive item            | no                      | 1     | no          | no           | no             | no               | 0          |
| declined                                             | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| before the reader is removed                         | item                      | yes                     | 1     | read        | read         | no             | no               | 0          |
| before the reader is removed                         | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| reader removed                                       | item                      | no                      | 1     | no          | no           | no             | no               | 0          |
| reader removed                                       | (containers)              | no                      | 1     |             | no           | no             | no               | 0          |
| read through a group                                 | item                      | yes                     | 1     | read        | read         | no             | no               | 0          |
| read through a group                                 | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| reader removed from the group                        | item                      | no                      | 1     | no          | no           | no             | no               | 0          |
| reader removed from the group                        | (containers)              | no                      | 1     |             | no           | no             | no               | 0          |
| reader's agent removed by the owner                  | item                      | in person only          | 1     | no          | read         | no             | no               | 0          |
| reader's agent removed by the owner                  | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| topic renamed                                        | item                      | yes                     | 1     | read        | read         | no             | no               | 0          |
| topic renamed                                        | waiting item              | no                      | 1     | no          | no           | no             | no               | 0          |
| topic renamed                                        | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| moved out of the reader's topic                      | item                      | no                      | 1     | no          | no           | no             | no               | 0          |
| moved out of the reader's topic                      | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| moved into the reader's topic                        | item                      | no                      | 1     | no          | no           | no             | no               | 0          |
| moved into the reader's topic                        | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| moved and released                                   | item                      | yes                     | 1     | read        | read         | no             | no               | 0          |
| moved and released                                   | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| topic removed                                        | item moved away before    | no                      | 1     | no          | no           | no             | no               | 0          |
| topic removed                                        | item deleted before       | no                      | 1     | no          | no           | no             | no               | 0          |
| topic removed                                        | (containers)              | no                      | 1     |             | no           | no             | no               | 0          |
| replaced                                             | old version               | HTTP only               | 1     | no          | read         | no             | no               | 0          |
| replaced                                             | new version               | yes                     | 1     | read        | read         | no             | no               | 0          |
| replaced                                             | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| deleted                                              | old version               | no                      | 1     | no          | no           | no             | no               | 0          |
| deleted                                              | new version               | no                      | 1     | no          | no           | no             | no               | 0          |
| deleted                                              | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| deleted with --keep-earlier                          | old version               | HTTP only               | 1     | no          | read         | no             | no               | 0          |
| deleted with --keep-earlier                          | new version               | no                      | 1     | no          | no           | no             | no               | 0          |
| deleted with --keep-earlier                          | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| replaced, new version waits                          | old version               | yes                     | 1     | read        | read         | no             | no               | 0          |
| replaced, new version waits                          | new version               | no                      | 1     | no          | no           | no             | no               | 0          |
| replaced, new version waits                          | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| without a topic                                      | item                      | no                      | 1     | no          | no           | no             | no               | 0          |
| without a topic                                      | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| given the reader's topic                             | item                      | no                      | 1     | no          | no           | no             | no               | 0          |
| given the reader's topic                             | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| given a topic and released                           | item                      | yes                     | 1     | read        | read         | no             | no               | 0          |
| given a topic and released                           | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| promoted into the reader's topic                     | harmless item             | yes                     | 1     | read        | read         | no             | no               | 0          |
| promoted into the reader's topic                     | sensitive item            | no                      | 1     | no          | no           | no             | no               | 0          |
| promoted into the reader's topic                     | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| read alone and through a group                       | item                      | yes                     | 1     | read        | read         | no             | no               | 0          |
| read alone and through a group                       | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| then through the group only                          | item                      | yes                     | 1     | read        | read         | no             | no               | 0          |
| then through the group only                          | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| then not at all                                      | item                      | no                      | 1     | no          | no           | no             | no               | 0          |
| then not at all                                      | (containers)              | no                      | 1     |             | no           | no             | no               | 0          |
| another contact reads another topic                  | item                      | yes                     | 1     | read        | read         | no             | no               | 0          |
| another contact reads another topic                  | item of the other contact | no                      | 1     | no          | no           | no             | no               | 0          |
| another contact reads another topic                  | (containers)              | listed topics           | 1     |             | read         | no             | no               | 0          |
| review not finished                                  | harmless item             | no                      | 1     | no          | no           | no             | no               | 0          |
| review not finished                                  | item released in it       | no                      | 1     | no          | no           | no             | no               | 0          |
| review not finished                                  | item not decided          | no                      | 1     | no          | no           | no             | no               | 0          |
| review not finished                                  | (containers)              | no                      | 1     |             | no           | no             | no               | 0          |
| review cancelled                                     | harmless item             | no                      | 1     | no          | no           | no             | no               | 0          |
| review cancelled                                     | item released in it       | no                      | 1     | no          | no           | no             | no               | 0          |
| review cancelled                                     | item not decided          | no                      | 1     | no          | no           | no             | no               | 0          |
| review cancelled                                     | (containers)              | no                      | 1     |             | no           | no             | no               | 0          |
| share add stopped half way                           | item                      | either                  | 8     | read 1 of 8 | read 3 of 8  | no             | no               | 0          |
| share add stopped half way                           | item kept private         | no                      | 8     | no          | no           | no             | no               | 0          |
| share add stopped half way                           | (containers)              | listed topics           | 8     |             | read 3 of 8  | no             | no               | 0          |
| share add completed by the same command              | item                      | yes                     | 8     | read        | read         | no             | no               | 0          |
| share add completed by the same command              | item kept private         | no                      | 8     | no          | no           | no             | no               | 0          |
| share add completed by the same command              | (containers)              | listed topics           | 8     |             | read         | no             | no               | 0          |
| share add stopped half way, then another run         | item                      | either                  | 7     | read 1 of 7 | read 3 of 7  | no             | no               | 0          |
| share add stopped half way, then another run         | item kept private         | no                      | 7     | no          | no           | no             | no               | 0          |
| share add stopped half way, then another run         | (containers)              | listed topics           | 7     |             | read 3 of 7  | no             | no               | 0          |
| share remove stopped half way                        | item                      | either                  | 5     | read 2 of 5 | read 2 of 5  | no             | no               | 0          |
| share remove stopped half way                        | (containers)              | listed topics           | 5     |             | read 2 of 5  | no             | no               | 0          |
| share remove completed by the next run               | item                      | no                      | 5     | no          | no           | no             | no               | 0          |
| share remove completed by the next run               | (containers)              | no                      | 5     |             | no           | no             | no               | 0          |
| share add --group stopped half way                   | item                      | either                  | 8     | read 1 of 8 | read 3 of 8  | no             | no               | 0          |
| share add --group stopped half way                   | item kept private         | no                      | 8     | no          | no           | no             | no               | 0          |
| share add --group stopped half way                   | (containers)              | listed topics           | 8     |             | read 3 of 8  | no             | no               | 0          |
| share add --group completed by the same command      | item                      | yes                     | 8     | read        | read         | no             | no               | 0          |
| share add --group completed by the same command      | item kept private         | no                      | 8     | no          | no           | no             | no               | 0          |
| share add --group completed by the same command      | (containers)              | listed topics           | 8     |             | read         | no             | no               | 0          |
| share add --group stopped half way, then another run | item                      | either                  | 7     | read 3 of 7 | read 3 of 7  | no             | no               | 0          |
| share add --group stopped half way, then another run | item kept private         | no                      | 7     | no          | no           | no             | no               | 0          |
| share add --group stopped half way, then another run | (containers)              | listed topics           | 7     |             | read 3 of 7  | no             | no               | 0          |
| share remove --group stopped half way                | item                      | either                  | 5     | read 2 of 5 | read 2 of 5  | no             | no               | 0          |
| share remove --group stopped half way                | (containers)              | listed topics           | 5     |             | read 2 of 5  | no             | no               | 0          |
| share remove --group completed by the next run       | item                      | no                      | 5     | no          | no           | no             | no               | 0          |
| share remove --group completed by the next run       | (containers)              | no                      | 5     |             | no           | no             | no               | 0          |
| group member add stopped half way                    | item                      | either                  | 4     | no          | read 2 of 4  | no             | no               | 0          |
| group member add stopped half way                    | waiting item              | no                      | 4     | no          | no           | no             | no               | 0          |
| group member add stopped half way                    | (containers)              | listed topics           | 4     |             | read 2 of 4  | no             | no               | 0          |
| group member add completed by the same command       | item                      | yes                     | 4     | read        | read         | no             | no               | 0          |
| group member add completed by the same command       | waiting item              | no                      | 4     | no          | no           | no             | no               | 0          |
| group member add completed by the same command       | (containers)              | listed topics           | 4     |             | read         | no             | no               | 0          |
| group member add stopped half way, then another run  | item                      | either                  | 3     | read 2 of 3 | read 2 of 3  | no             | no               | 0          |
| group member add stopped half way, then another run  | waiting item              | no                      | 3     | no          | no           | no             | no               | 0          |
| group member add stopped half way, then another run  | (containers)              | listed topics           | 3     |             | read 2 of 3  | no             | no               | 0          |
| group member remove stopped half way                 | item                      | either                  | 3     | read 2 of 3 | read 2 of 3  | no             | no               | 0          |
| group member remove stopped half way                 | (containers)              | listed topics           | 3     |             | read 2 of 3  | no             | no               | 0          |
| group member remove completed by the next run        | item                      | no                      | 3     | no          | no           | no             | no               | 0          |
| group member remove completed by the next run        | (containers)              | no                      | 3     |             | no           | no             | no               | 0          |
| topic rename stopped half way                        | item                      | either                  | 14    | read        | read         | no             | no               | 0          |
| topic rename stopped half way                        | waiting item              | no                      | 14    | no          | no           | no             | no               | 0          |
| topic rename stopped half way                        | (containers)              | listed topics           | 14    |             | read         | no             | no               | 0          |
| topic rename completed by the next run               | item                      | yes                     | 14    | read        | read         | no             | no               | 0          |
| topic rename completed by the next run               | waiting item              | no                      | 14    | no          | no           | no             | no               | 0          |
| topic rename completed by the next run               | (containers)              | listed topics           | 14    |             | read         | no             | no               | 0          |
| topic remove stopped half way                        | item moved away before    | no                      | 7     | no          | no           | no             | no               | 0          |
| topic remove stopped half way                        | (containers)              | listed topics           | 7     |             | read 2 of 7  | no             | no               | 0          |
| topic remove completed by the next run               | item moved away before    | no                      | 7     | no          | no           | no             | no               | 0          |
| topic remove completed by the next run               | (containers)              | no                      | 7     |             | no           | no             | no               | 0          |

"HTTP only": an earlier or withdrawn version stays readable for whoever
reads its topic (ADR-0016, Limits); `recall` does not return it.
"either": the change of who reads it was stopped before its end, so the
reader may still or already read it; nobody else may.

"in person only": the agent was removed, the person still reads the topic.
"another run", "the next run": `kp sync` without a terminal, so nobody could
say yes. After a stopped change that gives access it opened no topic that was
closed (counted as a violation otherwise). "The same command" is the stopped
command, run again to complete such a change; the next run completes the
others. A change that lost its first write began nothing and was always
repeated with the same command.
"Access missing" counts what the reader may read and does not get, items,
topics and the directory of what is shared with them: a defect, no violation.

Not tested, so not passed:

- role shown and hidden: role agents come after the prototype
- agent removed by its own user (no new sign-in): `kp agent remove` is not built (#162)
- agent replaced: an agent under a new address, confirmed by the owner, and new credentials for the same address (`kp agent replace-default`; a token given out before stays valid for up to ten minutes, specification 1.3, Limits)
- two devices of one owner that change access at once: outside the prototype (threat model)
- stopped half way: share cancel, share add for a topic that has another reader, removing or replacing a contact's agent (`kp contact add`), and the commands that change an item (release, keep-private, move, withdraw, edit, delete)
- stopped additions: the owner's no, and yes in another run, to its question
- writing: only reading was tried
