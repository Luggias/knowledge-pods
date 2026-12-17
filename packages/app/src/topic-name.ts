// A new topic's name as the page takes it, in the Pod view's row and
// the Review's, and a new contact's handle in People: the identifier it
// gives and what stands in its way. Shared by the page.

/**
 * The identifier a topic's name gives (the rule of `kp topic add`: a to
 * z, 0 to 9 and -, a letter first, at most 40): umlauts spelled out,
 * also when typed as a letter and its dots, accents dropped,
 * everything else a hyphen.
 */
export function identifierOf(name: string): string {
  return name
    .normalize("NFC")
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^[^a-z]+/, "")
    .slice(0, 40)
    .replace(/-+$/, "");
}

/** Why a name (trimmed) cannot become a topic, or null. */
export function nameProblem(label: string, existing: string[]): string | null {
  if (label === "") return null;
  const id = identifierOf(label);
  // Also for a name in another script: its letters are not a to z.
  if (id === "") return "Use the letters a to z, starting with one";
  if (id === "private") return "private is kept for memories no one reads";
  if (existing.includes(id)) return `${id} exists already`;
  return null;
}

/**
 * Why a handle as typed (trimmed) cannot be used, or null. A handle has
 * the characters of a topic (`kp contact add`), so what is typed becomes
 * one by `identifierOf`; `taken` are the handles of the address book.
 */
export function handleProblem(typed: string, taken: string[]): string | null {
  if (typed === "") return null;
  const id = identifierOf(typed);
  if (id === "") return "Use the letters a to z, starting with one";
  if (id === "private") return "private cannot be a handle";
  if (taken.includes(id)) return `${id} is taken already`;
  return null;
}
