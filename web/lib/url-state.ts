/** A search as it appears in the address bar: `?q=BST&mode=hybrid&meaning=…` or `&literal=1`. */
import type { QueryOptions } from "./query.ts";
import type { SearchMode } from "./search-runtime.ts";

export type SearchState = { query: string; mode: SearchMode; options: QueryOptions };

/** Same limits as the search field (500 characters) and a short acronym meaning. */
const MAX_QUERY = 500;
const MAX_MEANING = 200;

/** Reads a search from `location.search`; returns null when there is no query to run. */
export function readSearchState(search: string): SearchState | null {
  const params = new URLSearchParams(search);
  const query = (params.get("q") ?? "").trim().slice(0, MAX_QUERY);
  if (!query) return null;
  const mode: SearchMode = params.get("mode") === "hybrid" ? "hybrid" : "keyword";
  const meaning = (params.get("meaning") ?? "").trim().slice(0, MAX_MEANING);
  const options: QueryOptions = params.get("literal") === "1" ? { literal: true } : meaning ? { meaning } : {};
  return { query, mode, options };
}

/** The query string for a search, leaving out defaults so shared links stay short. */
export function searchQueryString({ query, mode, options }: SearchState): string {
  const params = new URLSearchParams({ q: query });
  if (mode === "hybrid") params.set("mode", "hybrid");
  if (options.literal) params.set("literal", "1");
  else if (options.meaning) params.set("meaning", options.meaning);
  return `?${params}`;
}
