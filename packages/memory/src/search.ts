// The full-text search of `recall` and of the check before a write
// (specification 1.4, "Search interface"; ADR-0036). MiniSearch is
// imported here and nowhere else, so that it can be replaced in one
// place. The index is built per call and kept nowhere (ADR-0017).
import MiniSearch from "minisearch";

export interface SearchItem {
  identifier: string;
  content: string;
  tags: string[];
}

// Lower case, diacritics removed: "Café" and "cafe" are one term.
const term = (value: string) =>
  value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/**
 * The identifiers of the items that match `query`, best first, at most
 * `limit`.
 */
export function search(
  items: readonly SearchItem[],
  query: string,
  limit: number,
): string[] {
  if (limit <= 0 || items.length === 0) return [];
  const index = new MiniSearch<SearchItem>({
    idField: "identifier",
    fields: ["content", "tags"],
    extractField: (item, field) =>
      field === "tags" ? item.tags.join(" ") : item[field as "content"],
    processTerm: term,
    searchOptions: {
      boost: { tags: 2 },
      prefix: true,
      fuzzy: 0.3,
      processTerm: term,
    },
  });
  index.addAll(items);
  return index
    .search(query)
    .slice(0, limit)
    .map((hit) => String(hit.id));
}
