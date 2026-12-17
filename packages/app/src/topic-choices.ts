// The topics as the entries of a dropdown, each saying who reads it
// (specification of the app, "Dropdowns"). Shared by the page.

/** What of a topic the list needs, as `topic list` gives it. */
export interface TopicReaders {
  identifier: string;
  label: string;
  readers: { people: string[]; groups: string[]; individual: number | null };
}

export interface TopicChoice {
  value: string;
  label: string;
  group: "Only you" | "Shared";
  shared: boolean;
  /** Who reads it: up to two names, "+N" for more people, the groups. */
  hint?: string;
}

/**
 * First the topics only the person reads, then the shared ones. A topic
 * counts as shared when a person or group reads it, or when the list of
 * shared topics names individual readers (`individual`), a grant still
 * being added among them: `people` holds only finished grants. A topic
 * on that list without a count (`onList`, as `share list` gives it)
 * has readers not known, such as one added to its ACL by hand.
 */
export function topicChoices(
  topics: TopicReaders[],
  nameOf: (webId: string) => string | null,
  onList: (identifier: string) => boolean = () => false,
): TopicChoice[] {
  const choice = (t: TopicReaders): TopicChoice => {
    const { people, groups } = t.readers;
    const count = Math.max(people.length, t.readers.individual ?? 0);
    const unknown = t.readers.individual === null && onList(t.identifier);
    if (count === 0 && groups.length === 0 && unknown)
      return {
        value: t.identifier,
        label: t.label,
        group: "Shared",
        shared: true,
        hint: "Readers not known",
      };
    if (count === 0 && groups.length === 0)
      return {
        value: t.identifier,
        label: t.label,
        group: "Only you",
        shared: false,
      };
    const names = people.slice(0, 2).map((p) => nameOf(p) ?? p);
    const rest = count - names.length;
    const who =
      names.length > 0
        ? names.join(", ") + (rest > 0 ? ` +${String(rest)}` : "")
        : rest > 0
          ? `${String(rest)} ${rest === 1 ? "person" : "people"}`
          : "";
    const counted =
      groups.length > 0
        ? `${String(groups.length)} ${groups.length === 1 ? "group" : "groups"}`
        : "";
    return {
      value: t.identifier,
      label: t.label,
      group: "Shared",
      shared: true,
      // Readers not known stay named beside the known ones, so the hint
      // never claims fewer readers than the topic has.
      hint: [who, counted, unknown ? "Readers not known" : ""]
        .filter((s) => s !== "")
        .join(" · "),
    };
  };
  const all = topics.map(choice);
  return [...all.filter((c) => !c.shared), ...all.filter((c) => c.shared)];
}
