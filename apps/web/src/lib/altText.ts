/**
 * Short text descriptions of a diagram (or part of it) for screen readers: used as alt text in
 * reports, as <title>/<desc> in SVG files and as a "Description" text chunk in PNG files.
 */
import { CATEGORY_META, type ConnectionEdge, type RoleNode, type Story } from '@flowforge/shared';

export const ALT_TEXT_MAX_LENGTH = 1000;
const MAX_TITLE_LENGTH = 60;
const MAX_CATEGORIES = 5;
const MAX_NODES_PER_CATEGORY = 3;
const MAX_GROUPS = 5;
const MAX_CONNECTIONS = 6;
const MAX_STORIES = 5;

const GROUP_SHAPES = new Set<RoleNode['shape']>(['frame', 'lane']);
const NOTE_SHAPES = new Set<RoleNode['shape']>(['sticky', 'text']);

export interface AltTextInput {
  name: string;
  nodes: RoleNode[];
  edges: ConnectionEdge[];
  stories?: Story[];
  /** Describe only these items (a selection, or a frame and its contents). */
  nodeIds?: Iterable<string>;
}

export interface AltText {
  title: string;
  description: string;
}

function cleanTitle(text: string): string {
  const single = text.replace(/\s+/g, ' ').trim();
  if (!single) return 'Untitled';
  return single.length > MAX_TITLE_LENGTH ? `${single.slice(0, MAX_TITLE_LENGTH - 1)}…` : single;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** "A, B, C (+2 more)" */
function listWithMore(items: string[], max: number): string {
  const shown = items.slice(0, max).join(', ');
  return items.length > max ? `${shown} (+${items.length - max} more)` : shown;
}

function categorySentence(components: RoleNode[], degree: Map<string, number>): string {
  const byCategory = new Map<RoleNode['category'], RoleNode[]>();
  for (const node of components) {
    byCategory.set(node.category, [...(byCategory.get(node.category) ?? []), node]);
  }
  const categories = [...byCategory.entries()].sort(
    (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]),
  );
  const parts = categories.slice(0, MAX_CATEGORIES).map(([category, nodes]) => {
    const ranked = [...nodes]
      .sort(
        (a, b) =>
          (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) || a.title.localeCompare(b.title),
      )
      .map((node) => cleanTitle(node.title));
    return `${CATEGORY_META[category]?.label ?? category}: ${listWithMore(ranked, MAX_NODES_PER_CATEGORY)}`;
  });
  const hidden = categories.length - MAX_CATEGORIES;
  const more = hidden > 0 ? `; ${hidden} more ${hidden === 1 ? 'category' : 'categories'}` : '';
  return `Main components by category: ${parts.join('; ')}${more}.`;
}

function connectionSentence(
  edges: ConnectionEdge[],
  titleById: Map<string, string>,
  degree: Map<string, number>,
): string {
  const weight = (edge: ConnectionEdge): number =>
    (degree.get(edge.source) ?? 0) + (degree.get(edge.target) ?? 0) + (edge.label ? 2 : 0);
  const ranked = [...edges].sort((a, b) => weight(b) - weight(a));
  const shown = ranked.slice(0, MAX_CONNECTIONS).map((edge) => {
    const arrow = edge.direction === 'two-way' ? '↔' : '→';
    const label = (edge.label || edge.whatFlows).trim();
    const from = titleById.get(edge.source) ?? 'Untitled';
    const to = titleById.get(edge.target) ?? 'Untitled';
    return `${from} ${arrow} ${to}${label ? ` (${cleanTitle(label)})` : ''}`;
  });
  const hidden = edges.length - shown.length;
  return `Key connections: ${shown.join('; ')}${hidden > 0 ? `; and ${hidden} more` : ''}.`;
}

/** Adds sentences in order while they fit; the first sentence is always kept (truncated if needed). */
function joinWithinLimit(sentences: string[], maxLength: number): string {
  let result = sentences[0] ?? '';
  for (const sentence of sentences.slice(1)) {
    if (result.length + 1 + sentence.length <= maxLength) {
      result = `${result} ${sentence}`;
    }
  }
  return result.length > maxLength ? `${result.slice(0, maxLength - 1)}…` : result;
}

/**
 * A concise description of a sheet or of some of its items: counts, main components by category,
 * groups, key connections ("A → B (label)") and, for a whole sheet, its stories.
 */
export function describeDiagram(input: AltTextInput, maxLength = ALT_TEXT_MAX_LENGTH): AltText {
  const scope = input.nodeIds ? new Set(input.nodeIds) : null;
  const nodes = scope ? input.nodes.filter((node) => scope.has(node.id)) : input.nodes;
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges = input.edges.filter(
    (edge) => edge.source !== edge.target && nodeIds.has(edge.source) && nodeIds.has(edge.target),
  );
  const name = cleanTitle(input.name);
  const title = scope ? `${name} (selection)` : name;

  if (nodes.length === 0) {
    return { title, description: `Diagram “${name}” is empty.` };
  }

  const groups = nodes.filter((node) => GROUP_SHAPES.has(node.shape));
  const notes = nodes.filter((node) => NOTE_SHAPES.has(node.shape));
  const components = nodes.filter(
    (node) => !GROUP_SHAPES.has(node.shape) && !NOTE_SHAPES.has(node.shape),
  );
  const degree = new Map<string, number>();
  for (const edge of edges) {
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  }
  const titleById = new Map(nodes.map((node) => [node.id, cleanTitle(node.title)]));

  const counts = [plural(components.length, 'component'), plural(edges.length, 'connection')];
  if (groups.length > 0) counts.push(plural(groups.length, 'group'));
  if (notes.length > 0) counts.push(plural(notes.length, 'note'));
  const subject = scope ? `Part of diagram “${name}”` : `Diagram “${name}”`;
  const sentences = [`${subject}: ${counts.join(', ')}.`];
  if (components.length > 0) {
    sentences.push(categorySentence(components, degree));
  }
  if (groups.length > 0) {
    sentences.push(
      `Groups: ${listWithMore(
        groups.map((group) => cleanTitle(group.title)),
        MAX_GROUPS,
      )}.`,
    );
  }
  if (edges.length > 0) {
    sentences.push(connectionSentence(edges, titleById, degree));
  }
  const stories = scope ? [] : (input.stories ?? []);
  if (stories.length > 0) {
    const items = stories.map(
      (story) => `${cleanTitle(story.name)} (${plural(story.steps.length, 'step')})`,
    );
    sentences.push(`Stories: ${listWithMore(items, MAX_STORIES)}.`);
  }
  return { title, description: joinWithinLimit(sentences, maxLength) };
}

export interface DiffCounts {
  added: number;
  removed: number;
  moved: number;
  changed: number;
}

/** Alt text for a version-comparison image. */
export function describeVersionDiff(
  sheetName: string,
  baseName: string,
  targetName: string,
  counts: DiffCounts,
): AltText {
  const title = `${cleanTitle(sheetName)}: ${cleanTitle(baseName)} → ${cleanTitle(targetName)}`;
  const parts = (['added', 'removed', 'moved', 'changed'] as const)
    .filter((kind) => counts[kind] > 0)
    .map((kind) => `${counts[kind]} ${kind}`);
  const summary = parts.length > 0 ? parts.join(', ') : 'no differences';
  return {
    title,
    description:
      `Changes to diagram “${cleanTitle(sheetName)}” from “${cleanTitle(baseName)}” to ` +
      `“${cleanTitle(targetName)}”: ${summary}. Outlines: green added, red removed, amber moved, ` +
      'blue changed.',
  };
}

const ASCII_REPLACEMENTS: Array<[RegExp, string]> = [
  [/→/g, '->'],
  [/↔/g, '<->'],
  [/[“”]/g, '"'],
  [/[‘’]/g, "'"],
  [/[–—]/g, '-'],
  [/…/g, '...'],
];

/** Printable ASCII for PNG tEXt chunks (Latin-1 only, and the chunk writer encodes as UTF-8). */
export function toPngText(text: string): string {
  let result = text;
  for (const [pattern, replacement] of ASCII_REPLACEMENTS) {
    result = result.replace(pattern, replacement);
  }
  return (
    result
      .normalize('NFKD')
      // Accents left over after NFKD.
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\x20-\x7e\n]/g, '?')
  );
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Adds `role="img"`, `aria-labelledby` and leading <title>/<desc> elements to an SVG document.
 * Elements already present are left alone (the SVG is returned unchanged when it has a <title>).
 */
export function addAltTextToSvg(svg: string, alt: AltText, idPrefix = 'ff-alt'): string {
  const start = svg.indexOf('<svg');
  const openEnd = start < 0 ? -1 : svg.indexOf('>', start);
  if (openEnd < 0 || /<title[\s>]/.test(svg.slice(openEnd))) {
    return svg;
  }
  const titleId = `${idPrefix}-title`;
  const descId = `${idPrefix}-desc`;
  const selfClosing = svg[openEnd - 1] === '/';
  const tagEnd = selfClosing ? openEnd - 1 : openEnd;
  let openTag = svg.slice(start, tagEnd);
  if (!/\srole=/.test(openTag)) openTag += ' role="img"';
  if (!/\saria-labelledby=/.test(openTag)) openTag += ` aria-labelledby="${titleId} ${descId}"`;
  const children = `<title id="${titleId}">${escapeXml(alt.title)}</title><desc id="${descId}">${escapeXml(alt.description)}</desc>`;
  if (selfClosing) {
    return `${svg.slice(0, start)}${openTag}>${children}</svg>${svg.slice(openEnd + 1)}`;
  }
  return `${svg.slice(0, start)}${openTag}>${children}${svg.slice(openEnd + 1)}`;
}

/** The same for an SVG data URL (base64 or URL-encoded, as html-to-image returns it). */
export function addAltTextToSvgDataUrl(dataUrl: string, alt: AltText): string {
  const comma = dataUrl.indexOf(',');
  const header = dataUrl.slice(0, comma);
  const body = dataUrl.slice(comma + 1);
  const svg = header.includes(';base64')
    ? new TextDecoder().decode(Uint8Array.from(atob(body), (char) => char.charCodeAt(0)))
    : decodeURIComponent(body);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(addAltTextToSvg(svg, alt))}`;
}
