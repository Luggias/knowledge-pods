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

// How MiniSearch splits a text into terms, so that the query is split
// as the items are.
const tokenize = MiniSearch.getDefault("tokenize") as (
  text: string,
) => string[];

/**
 * How many distinct terms a query may hold (specification 1.4). The
 * work grows with the number of terms (a term of 3 or more letters
 * matches by prefix, one of 5 or more fuzzily, ADR-0053); the query
 * comes from the model.
 */
export const maxQueryTerms = 64;

/**
 * The distinct terms of a query, as the search matches them: split as
 * the items are, lower case, diacritics removed, each once.
 */
export function queryTerms(query: string): string[] {
  return [...new Set(tokenize(query).map(term).filter(Boolean))];
}

/**
 * The identifiers of the items that match `query`, best first, at most
 * `limit`; of two that match equally well, the one given first.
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
    // ADR-0053: a term of 3 or more letters also matches words it
    // begins; one of 5 or more also matches words up to 2 letters off
    // (MiniSearch allows round(length * 0.3), at most maxFuzzy).
    // Shorter terms match whole words only, so that neither many short
    // terms nor long ones make the search slow.
    searchOptions: {
      boost: { tags: 2 },
      prefix: (value) => value.length >= 3,
      fuzzy: (value) => (value.length >= 5 ? 0.3 : false),
      maxFuzzy: 2,
      processTerm: term,
    },
  });
  index.addAll(items);
  // By relevance; equal relevance keeps the order the items came in,
  // which for `recall` is by date (ADR-0012).
  const position = new Map(items.map((item, at) => [item.identifier, at]));
  // Each term once: a query that repeats a term costs its matching
  // again for nothing, and the query comes from the model.
  return index
    .search(queryTerms(query).join(" "))
    .map((hit) => ({ id: String(hit.id), score: hit.score }))
    .sort(
      (a, b) => b.score - a.score || position.get(a.id)! - position.get(b.id)!,
    )
    .slice(0, limit)
    .map((hit) => hit.id);
}
