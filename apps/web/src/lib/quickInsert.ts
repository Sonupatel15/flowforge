import type { NodeShape } from '@flowforge/shared';

import { type StencilItem, SYSTEM_DESIGN_STENCILS } from './systemDesignLibrary';

/**
 * The quick-insert (slash) menu: basic shapes, system-design stencils and saved templates, ranked
 * by a small fuzzy matcher with recently used items first.
 */

export type QuickInsertGroup = 'Shape' | 'Component' | 'Template';

interface QuickInsertBase {
  /** Stable id, also used for the recent-items list. */
  id: string;
  label: string;
  hint: string;
  group: QuickInsertGroup;
  /** Extra words that should match (shape name, stencil group…). */
  keywords: string;
}

export type QuickInsertItem =
  | (QuickInsertBase & { kind: 'stencil'; stencil: StencilItem })
  | (QuickInsertBase & { kind: 'template'; templateId: string });

export interface QuickInsertTemplate {
  id: string;
  name: string;
  category: string;
}

/** Basic shapes, reusing the library's stencil where it has one for the shape. */
const BASIC_SHAPES: Array<{
  shape: NodeShape;
  stencilId?: string;
  fallback?: Partial<StencilItem>;
}> = [
  { shape: 'card', stencilId: 'shape-rich-card' },
  { shape: 'rectangle', stencilId: 'shape-rect' },
  { shape: 'circle', stencilId: 'shape-circle' },
  { shape: 'diamond', stencilId: 'shape-diamond' },
  {
    shape: 'hexagon',
    fallback: { label: 'Hexagon', subtitle: 'Service', icon: 'Server', color: '#8b5cf6' },
  },
  {
    shape: 'cylinder',
    fallback: {
      label: 'Cylinder',
      subtitle: 'Database / store',
      icon: 'Database',
      color: '#0ea5e9',
    },
  },
  { shape: 'pill', stencilId: 'shape-pill' },
  { shape: 'sticky', stencilId: 'sticky-yellow' },
  { shape: 'text', stencilId: 'text-label' },
  {
    shape: 'frame',
    fallback: {
      label: 'Frame',
      subtitle: 'Group items in a box',
      icon: 'Layers',
      color: '#64748b',
      width: 460,
      height: 320,
      fillStyle: 'tinted',
      strokeStyle: 'dashed',
    },
  },
  { shape: 'table', stencilId: 'shape-er-table' },
  { shape: 'code', stencilId: 'shape-code-block' },
];

function basicShapeStencil(
  entry: (typeof BASIC_SHAPES)[number],
  stencils: StencilItem[],
): StencilItem | null {
  const fromLibrary = stencils.find((stencil) => stencil.id === entry.stencilId);
  if (fromLibrary) return fromLibrary;
  if (!entry.fallback) return null;
  return {
    id: `basic-${entry.shape}`,
    label: entry.shape,
    subtitle: '',
    group: 'shapes',
    category: 'custom',
    shape: entry.shape,
    icon: 'Box',
    color: '#64748b',
    ...entry.fallback,
  };
}

/** Every insertable item: basic shapes first, then the other stencils, then saved templates. */
export function buildQuickInsertItems(
  templates: QuickInsertTemplate[] = [],
  stencils: StencilItem[] = SYSTEM_DESIGN_STENCILS,
): QuickInsertItem[] {
  const items: QuickInsertItem[] = [];
  const used = new Set<string>();
  for (const entry of BASIC_SHAPES) {
    const stencil = basicShapeStencil(entry, stencils);
    if (!stencil) continue;
    used.add(stencil.id);
    items.push({
      kind: 'stencil',
      id: `shape:${entry.shape}`,
      label: stencil.label,
      hint: stencil.subtitle,
      group: 'Shape',
      keywords: `${entry.shape} shape`,
      stencil,
    });
  }
  for (const stencil of stencils) {
    if (used.has(stencil.id)) continue;
    items.push({
      kind: 'stencil',
      id: `stencil:${stencil.id}`,
      label: stencil.label,
      hint: stencil.subtitle,
      group: 'Component',
      keywords: `${stencil.group} ${stencil.category} ${(stencil.tags ?? []).join(' ')}`,
      stencil,
    });
  }
  for (const template of templates) {
    items.push({
      kind: 'template',
      id: `template:${template.id}`,
      label: template.name,
      hint: `New sheet · ${template.category}`,
      group: 'Template',
      keywords: `template sheet ${template.category}`,
      templateId: template.id,
    });
  }
  return items;
}

/**
 * Fuzzy match score of `query` in `text` (higher is better), or null when the query's characters
 * do not all appear in order. Prefix, word-start and consecutive matches score higher.
 */
export function fuzzyScore(query: string, text: string): number | null {
  const needle = query.trim().toLowerCase();
  const haystack = text.toLowerCase();
  if (!needle) return 0;
  const exactAt = haystack.indexOf(needle);
  if (exactAt !== -1) {
    const wordStart = exactAt === 0 || !/[a-z0-9]/.test(haystack[exactAt - 1]);
    return 1000 - exactAt + (exactAt === 0 ? 200 : 0) + (wordStart ? 100 : 0);
  }
  let score = 0;
  let previous = -2;
  let from = 0;
  for (const char of needle) {
    if (char === ' ') continue;
    const index = haystack.indexOf(char, from);
    if (index === -1) return null;
    const wordStart = index === 0 || !/[a-z0-9]/.test(haystack[index - 1]);
    score += 10 + (index === previous + 1 ? 15 : 0) + (wordStart ? 20 : 0);
    previous = index;
    from = index + 1;
  }
  // Tighter matches beat matches spread over a long text.
  return score - Math.min(100, haystack.length);
}

/** Best score of an item: its label counts more than its hint and keywords. */
function itemScore(item: QuickInsertItem, query: string): number | null {
  const scores = [
    fuzzyScore(query, item.label),
    ...[item.hint, item.keywords].map((text) => {
      const score = fuzzyScore(query, text);
      return score === null ? null : score / 2;
    }),
  ].filter((score): score is number => score !== null);
  return scores.length > 0 ? Math.max(...scores) : null;
}

const RECENT_BOOST = 150;

/**
 * Items for `query`: with no query, recently used items first (most recent first) then the rest
 * in their usual order; with a query, matching items by score with a boost for recent ones.
 */
export function rankQuickInsertItems(
  items: QuickInsertItem[],
  query: string,
  recentIds: string[] = [],
): QuickInsertItem[] {
  const recentRank = new Map(recentIds.map((id, index) => [id, index]));
  if (!query.trim()) {
    const recent = items
      .filter((item) => recentRank.has(item.id))
      .sort((a, b) => (recentRank.get(a.id) ?? 0) - (recentRank.get(b.id) ?? 0));
    return [...recent, ...items.filter((item) => !recentRank.has(item.id))];
  }
  return items
    .map((item, index) => ({ item, index, score: itemScore(item, query) }))
    .filter(
      (entry): entry is { item: QuickInsertItem; index: number; score: number } =>
        entry.score !== null,
    )
    .map((entry) => ({
      ...entry,
      score: entry.score + (recentRank.has(entry.item.id) ? RECENT_BOOST : 0),
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.item);
}

/* ---------- Recently used items ---------- */

export const QUICK_INSERT_RECENT_KEY = 'flowforge.quickInsert.recent';
const MAX_RECENT = 8;

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export function readRecentInsertIds(storage: StorageLike): string[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(QUICK_INSERT_RECENT_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch (error) {
    console.warn('Ignoring unreadable quick-insert history', error);
    return [];
  }
}

/** Moves `id` to the front of the recent list and returns the new list. */
export function rememberInsertId(storage: StorageLike, id: string): string[] {
  const next = [id, ...readRecentInsertIds(storage).filter((existing) => existing !== id)].slice(
    0,
    MAX_RECENT,
  );
  try {
    storage.setItem(QUICK_INSERT_RECENT_KEY, JSON.stringify(next));
  } catch (error) {
    console.warn('Could not save quick-insert history', error);
  }
  return next;
}
