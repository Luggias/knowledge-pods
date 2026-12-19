// Group names (specification 1.2, "Names"; ADR-0044) and the line that
// names the readers of a topic in the confirmation question
// (specification 1.4, "Readers in the question"). The owner tool stores
// and compares names with these functions; the memory server renders an
// entry of the list of shared topics with `readersLine`.

const longest = 100;
// Refused: a control, format or separator character other than U+0020
// (Cc, Cf, Zl, Zp), a surrogate, a private-use or unassigned code
// point, and the quotation mark the question quotes names with.
const refused = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Co}\p{Cn}"]/u;

export type GroupNameCheck =
  | { status: "ok"; name: string }
  | { status: "group-name-empty" }
  | { status: "group-name-invalid" };

/**
 * The stored form of a typed name: white space (the Unicode property
 * `White_Space`) removed at both ends, each run inside one space, then
 * NFC; case stays as typed. Refused when empty after that, longer than
 * 100 code points, or holding a refused character.
 */
export function groupName(typed: string): GroupNameCheck {
  const name = typed
    .replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "")
    .replace(/\p{White_Space}+/gu, " ")
    .normalize("NFC");
  if (name === "") return { status: "group-name-empty" };
  if ([...name].length > longest || refused.test(name))
    return { status: "group-name-invalid" };
  return { status: "ok", name };
}

/** Whether a value is a group name in its stored form. */
export function isGroupName(value: string): boolean {
  const checked = groupName(value);
  return checked.status === "ok" && checked.name === value;
}

// Full case folding (statuses C and F of CaseFolding.txt), one code point
// at a time, from the case mappings JavaScript has: the lowercase of the
// uppercase, applied twice (so that ẞ becomes ß, then ss); Cherokee folds
// to its uppercase; the dotless i has no folding of status C or F. For
// every code point assigned in the Unicode version of Node.js 26 (17.0)
// this gives the folding of CaseFolding.txt exactly (checked against the
// file of the Unicode Character Database, all code points); a code point
// it does not assign is refused in a name anyway.
const foldOnce = (text: string) =>
  [...text]
    .map((c) =>
      /\p{Script=Cherokee}/u.test(c)
        ? c.toUpperCase()
        : c === "\u0131"
          ? c
          : c.toUpperCase().toLowerCase(),
    )
    .join("");

/**
 * The caseless form of a name (Unicode Standard, section 3.13, D145):
 * `NFD(toCasefold(NFD(x)))`, with full case folding.
 */
export function caselessName(name: string): string {
  return foldOnce(foldOnce(name.normalize("NFD"))).normalize("NFD");
}

/** Whether two names are the same under the comparison of "Names". */
export function sameGroupName(a: string, b: string): boolean {
  return caselessName(a) === caselessName(b);
}

/** Compares by code point, not by locale. */
const byCodePoint = (a: string, b: string) => {
  const x = [...a].map((c) => c.codePointAt(0) ?? 0);
  const y = [...b].map((c) => c.codePointAt(0) ?? 0);
  for (let i = 0; i < Math.min(x.length, y.length); i += 1)
    if (x[i] !== y[i]) return (x[i] ?? 0) - (y[i] ?? 0);
  return x.length - y.length;
};

/** The names of groups in the order the question shows them. */
export function orderedNames(names: readonly string[]): string[] {
  return [...names].sort(
    (a, b) =>
      byCodePoint(caselessName(a), caselessName(b)) || byCodePoint(a, b),
  );
}

/** An entry of the list of shared topics, as the question reads it. */
export interface ReadersEntry {
  groups: readonly string[];
  /** Individual people; null when the entry does not count them. */
  individual: number | null;
}

/**
 * The line of the confirmation question for one topic (specification
 * 1.4, "Readers in the question"): the group names in quotation marks,
 * then the individual people, the last two parts joined by "and".
 * `"no-entry"`: on the list without an entry, or the list could not be
 * read; `"not-listed"`: not on a list that was read.
 */
export function readersLine(
  topic: string,
  entry: ReadersEntry | "no-entry" | "not-listed",
): string {
  if (entry === "not-listed")
    return `${topic}: no readers on the list of shared topics`;
  const unknown = `${topic}: shared, readers not known`;
  if (entry === "no-entry" || entry.individual === null) return unknown;
  const { groups, individual } = entry;
  const valid =
    Number.isInteger(individual) &&
    individual >= 0 &&
    groups.every(isGroupName) &&
    new Set(groups.map(caselessName)).size === groups.length;
  if (!valid || (groups.length === 0 && individual === 0)) return unknown;
  const parts = [
    ...orderedNames(groups).map((g) => `"${g}"`),
    ...(individual === 0
      ? []
      : [individual === 1 ? "1 person" : `${individual.toString()} people`]),
  ];
  const last = parts.pop() ?? "";
  return `${topic}: ${parts.length === 0 ? last : `${parts.join(", ")} and ${last}`}`;
}
