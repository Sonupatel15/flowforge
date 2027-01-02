import { searchTerms } from './boardSearch';

/**
 * Matching for the top search's groups beyond the sheet itself (features, library, templates,
 * sheets): every typed word must appear somewhere in the item's text, and items whose title
 * starts with or contains the words rank first.
 */

export interface SearchableItem {
  /** Main text, e.g. a command label or stencil name. */
  title: string;
  /** Extra words that should also match (hints, descriptions, groups, synonyms). */
  keywords?: string;
}

/** Everyday words people type for features whose labels use other terms. */
const SYNONYMS: Record<string, string> = {
  screenshot: 'png image copy capture',
  picture: 'png image',
  image: 'png svg',
  copy: 'clipboard',
  download: 'export',
  save: 'export json',
  arrange: 'layout tidy align',
  align: 'layout tidy arrange',
  layout: 'arrange tidy',
  present: 'presentation slides story preview',
  slides: 'presentation pptx',
  powerpoint: 'pptx',
  share: 'link invite',
  dark: 'theme',
  light: 'theme',
  draw: 'pen freehand',
  erase: 'eraser',
  lane: 'swimlane',
  history: 'versions undo',
};

/** The query's words, each with its synonyms, so "screenshot" also finds "Copy PNG". */
function expandedTerms(query: string): string[][] {
  return searchTerms(query).map((term) => [term, ...(SYNONYMS[term]?.split(' ') ?? [])]);
}

/**
 * Score of an item for the query (higher is better), or 0 when some word is missing.
 * An empty query matches nothing.
 */
export function scoreItem(item: SearchableItem, query: string): number {
  const groups = expandedTerms(query);
  if (groups.length === 0) return 0;
  const title = item.title.toLowerCase();
  const all = `${title} ${(item.keywords ?? '').toLowerCase()}`;
  let score = 0;
  for (const alternatives of groups) {
    const [term] = alternatives;
    if (title.startsWith(term)) {
      score += 4;
    } else if (title.includes(term)) {
      score += 3;
    } else if (all.includes(term)) {
      score += 2;
    } else if (alternatives.some((alternative) => all.includes(alternative))) {
      score += 1;
    } else {
      return 0;
    }
  }
  return score;
}

/** The best `limit` items for the query, best first (stable for equal scores). */
export function rankItems<T>(
  items: T[],
  query: string,
  toSearchable: (item: T) => SearchableItem,
  limit: number,
): T[] {
  return items
    .map((item, index) => ({ item, index, score: scoreItem(toSearchable(item), query) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.item);
}
