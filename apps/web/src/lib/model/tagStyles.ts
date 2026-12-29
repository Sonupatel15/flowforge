import type { NodeShape, RoleNode, TagStyle, UpdateNodeInput } from '@flowforge/shared';
import { TagStyleSchema } from '@flowforge/shared';
import { z } from 'zod';

/**
 * Tag-based style themes: a list of "nodes tagged X look like this" rules, kept as data so a
 * theme can be edited as JSON and shared as a file.
 */

export const TAG_STYLE_THEME_VERSION = 1;
export const MAX_TAG_STYLES = 200;

/** Shapes a style may switch between; containers, notes and media keep their shape. */
export const STYLABLE_SHAPES: readonly NodeShape[] = [
  'card',
  'rectangle',
  'diamond',
  'cylinder',
  'pill',
  'hexagon',
  'circle',
];

const TagStyleListSchema = z.array(TagStyleSchema).max(MAX_TAG_STYLES);

export interface TagStylePatch {
  id: string;
  patch: UpdateNodeInput;
}

export interface TagStylePatchResult {
  patches: TagStylePatch[];
  /** Locked nodes that carry a styled tag; they are never changed. */
  skippedLocked: number;
}

function isStylableShape(shape: NodeShape): boolean {
  return STYLABLE_SHAPES.includes(shape);
}

/** The patch that gives `node` the look of `style`, with only the fields that change. */
function patchFor(node: RoleNode, style: TagStyle): UpdateNodeInput {
  const patch: UpdateNodeInput = {};
  if (style.color !== undefined && style.color !== node.color) patch.color = style.color;
  if (style.icon !== undefined && style.icon !== node.icon) patch.icon = style.icon;
  if (style.fillStyle !== undefined && style.fillStyle !== node.fillStyle) {
    patch.fillStyle = style.fillStyle;
  }
  if (style.strokeStyle !== undefined && style.strokeStyle !== node.strokeStyle) {
    patch.strokeStyle = style.strokeStyle;
  }
  const changesShape =
    style.shape !== undefined &&
    style.shape !== node.shape &&
    isStylableShape(style.shape) &&
    isStylableShape(node.shape);
  if (changesShape) patch.shape = style.shape;
  return patch;
}

/**
 * Patches that apply `styles` to the nodes carrying their tags. The first style in list order
 * whose tag a node carries wins; nodes already looking right get no patch.
 */
export function tagStylePatches(nodes: RoleNode[], styles: TagStyle[]): TagStylePatchResult {
  const patches: TagStylePatch[] = [];
  let skippedLocked = 0;
  for (const node of nodes) {
    const tags = new Set(node.tags.map((tag) => tag.trim()));
    const style = styles.find((candidate) => tags.has(candidate.tag.trim()));
    if (!style) continue;
    if (node.locked) {
      skippedLocked += 1;
      continue;
    }
    const patch = patchFor(node, style);
    if (Object.keys(patch).length > 0) patches.push({ id: node.id, patch });
  }
  return { patches, skippedLocked };
}

export type TagStyleParseResult =
  { ok: true; styles: TagStyle[] } | { ok: false; errors: string[] };

function issuePath(path: Array<string | number>): string {
  return path.reduce<string>((text, part) => {
    if (typeof part === 'number') return `${text}[${part}]`;
    return text ? `${text}.${part}` : part;
  }, '');
}

/**
 * Validates a list of styles (already parsed from JSON); zod issues become readable lines such as
 * `[0].color: Colour must be a hex value`. `root` names the list in those lines.
 */
export function validateTagStyles(value: unknown, root = ''): TagStyleParseResult {
  const result = TagStyleListSchema.safeParse(value);
  if (result.success) return { ok: true, styles: result.data };
  return {
    ok: false,
    errors: result.error.issues.map((issue) => {
      const path = issuePath(root ? [root, ...issue.path] : issue.path);
      return path ? `${path}: ${issue.message}` : issue.message;
    }),
  };
}

/**
 * Parses JSON text holding either a theme file (`{ "flowforgeTagStyles": 1, "styles": [...] }`)
 * or a bare array of styles.
 */
export function parseTagStyles(text: string): TagStyleParseResult {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'invalid JSON';
    return { ok: false, errors: [`Not valid JSON: ${detail}`] };
  }
  if (Array.isArray(value)) return validateTagStyles(value);
  if (value && typeof value === 'object' && 'flowforgeTagStyles' in value) {
    const theme = value as { flowforgeTagStyles: unknown; styles?: unknown };
    if (theme.flowforgeTagStyles !== TAG_STYLE_THEME_VERSION) {
      return {
        ok: false,
        errors: [`Unsupported theme version ${String(theme.flowforgeTagStyles)}.`],
      };
    }
    return validateTagStyles(theme.styles, 'styles');
  }
  return {
    ok: false,
    errors: ['Expected a FlowForge tag style theme or a list of tag styles.'],
  };
}

/** Theme file text (pretty-printed JSON). */
export function serializeTagStyleTheme(styles: TagStyle[]): string {
  return `${JSON.stringify({ flowforgeTagStyles: TAG_STYLE_THEME_VERSION, styles }, null, 2)}\n`;
}

/** Plain list for the JSON editor. */
export function serializeTagStyles(styles: TagStyle[]): string {
  return JSON.stringify(styles, null, 2);
}

/** Tags used more than once; only the first of them ever applies. */
export function duplicateTags(styles: TagStyle[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const style of styles) {
    const tag = style.tag.trim();
    if (seen.has(tag)) duplicates.add(tag);
    seen.add(tag);
  }
  return [...duplicates];
}
