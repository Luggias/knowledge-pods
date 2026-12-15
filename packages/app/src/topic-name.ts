// A new topic's name as the page takes it, in the Pod view's row and
// the Review's: the identifier it gives and what stands in its way.
// Shared by the page.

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
  if (id === "") return "Start the name with a letter";
  if (id === "private") return "private is kept for memories no one reads";
  if (existing.includes(id)) return `${id} exists already`;
  return null;
}
