// Who reads a topic, for the Pod view (specification of the app, "The
// views"). Shared by the page.
import type { TopicReaders } from "./topic-choices.ts";

/** What `share list` says about a topic, as far as this needs it. */
export interface TopicSharing {
  /** Every individual grant, a finished one or not. */
  readers: { handle: string | null; person: string }[];
  /** Every group grant, by the group's identifier. */
  groupReaders: { group: string }[];
  /** The topic's ACL grants nobody yet. */
  review: boolean;
}

export interface TopicReader {
  /** In words that fit "read by ..." and "... can read". */
  name: string;
  /** The WebID of a person; a group and unknown readers have none. */
  person?: string;
}

/**
 * Everyone who reads the topic, as far as the sharing record and the
 * list of shared topics tell: the people, one whose grant is not
 * finished among them, the groups, and "others" where the readers are
 * not known or more are counted than named. While the review before the
 * first reader is open, nobody reads it yet.
 */
export function readersOf(
  topic: TopicReaders,
  sharing: TopicSharing | undefined,
  nameOf: (webId: string) => string | null,
): TopicReader[] {
  if (sharing?.review === true) return [];
  const { people, groups, individual } = topic.readers;
  const grants = sharing?.readers ?? [];
  const persons = [...new Set([...people, ...grants.map((g) => g.person)])];
  // The list names no group once it says "readers not known"; the record
  // still does, by identifier.
  const known =
    individual === null
      ? (sharing?.groupReaders ?? []).map((g) => g.group)
      : groups;
  const others =
    individual === null ? sharing !== undefined : individual > persons.length;
  return [
    ...persons.map((person) => ({
      name:
        nameOf(person) ??
        grants.find((g) => g.person === person)?.handle ??
        person,
      person,
    })),
    ...known.map((name) => ({ name: `${name} (group)` })),
    ...(others ? [{ name: "others" }] : []),
  ];
}
