// Who reads a topic, in words, for the Pod view (specification of the
// app, "The views"). Shared by the page.
import type { TopicReaders } from "./topic-choices.ts";

/** What of `share list` this needs: the topic is on the list or in the record. */
export interface TopicSharing {
  /** The topic's ACL grants nobody yet. */
  review: boolean;
}

/** A group among the readers, told apart from a person by the word. */
export const groupReader = (name: string) => `${name} (group)`;

/**
 * Everyone who reads the topic, each in words that fit "read by ..." and
 * "... can read"; empty only when nobody does. Counted as in the list of
 * topics (`topicChoices`): the groups, readers whose grant is not
 * finished, and "others" where the readers are not known, so that a
 * topic others read is never shown as private. While the review before
 * the first reader is open, nobody reads it yet.
 */
export function readersOf(
  topic: TopicReaders,
  sharing: TopicSharing | undefined,
  nameOf: (webId: string) => string | null,
): string[] {
  const { people, groups, individual } = topic.readers;
  if (sharing?.review === true) return [];
  const more = (individual ?? 0) - people.length;
  const word = people.length > 0 ? "more " : "";
  return [
    ...people.map((p) => nameOf(p) ?? p),
    ...(more > 0
      ? [`${String(more)} ${word}${more === 1 ? "person" : "people"}`]
      : []),
    ...groups.map(groupReader),
    ...(individual === null && sharing !== undefined ? ["others"] : []),
  ];
}
