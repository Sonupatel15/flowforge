import {
  CATEGORY_META,
  type ConnectionEdge,
  type EdgeAnchor,
  type FreehandStroke,
  NODE_SHAPE_META,
  resolveEdgeColor,
  resolveNodeColor,
  type RoleNode,
} from '@flowforge/shared';

import { codeBlockColors, codeLanguageLabel } from './codeBlock';
import { iconGlyph } from './export/iconSvg';
import { SVG_FONT_STACKS as FONT_STACKS, webFontStyleDefs } from './export/svgFonts';
import { computeSelfLoop, selfLoopSide } from './selfLoop';
import { defaultZIndexForShape } from './utils';

/**
 * Pure renderer that turns a sheet into a standalone SVG built only from native elements
 * (rect, ellipse, polygon, path, line, text/tspan, g, defs/marker/style, nested svg for icon glyphs,
 * plus image for picture nodes and uploaded logos).
 * No foreignObject and no DOM measurements, so the file opens in PowerPoint, Figma, Illustrator
 * and GitHub READMEs, and sheets that are not on screen can still be drawn (e.g. for a PDF).
 * Text size is estimated from character counts, so wrapping is close to, not identical with, the
 * canvas.
 */

export interface NativeSvgOptions {
  theme?: 'light' | 'dark';
  padding?: number;
  /** CSS colour; null = transparent. Default: the theme's canvas colour. */
  background?: string | null;
  /** Freehand pen / highlighter strokes. Default true. */
  includeStrokes?: boolean;
  /** Emitted as the SVG's <title>. */
  title?: string;
  /**
   * Emitted as <desc> (alt text). With a description the root also gets `role="img"` and
   * `aria-labelledby` pointing at the title and description.
   */
  description?: string;
  /** When given, stored XML-escaped in <metadata data-flowforge-scene="...">. */
  embedScene?: string | null;
  /** Adds a <style> that imports the web fonts the text uses (loaded by the viewer). Default true. */
  embedFonts?: boolean;
}

export interface NativeSvgResult {
  svg: string;
  width: number;
  height: number;
}

interface Point {
  x: number;
  y: number;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface ThemePalette {
  canvas: string;
  card: string;
  text: string;
  muted: string;
  border: string;
  pkFill: string;
  pkText: string;
  fkFill: string;
  fkText: string;
}

const THEMES: Record<'light' | 'dark', ThemePalette> = {
  light: {
    canvas: '#f5f7fa',
    card: '#ffffff',
    text: '#0f172a',
    muted: '#64748b',
    border: '#e2e8f0',
    pkFill: '#f59e0b',
    pkText: '#b45309',
    fkFill: '#0ea5e9',
    fkText: '#0369a1',
  },
  dark: {
    canvas: '#0c0f17',
    card: '#161b26',
    text: '#f1f5f9',
    muted: '#94a3b8',
    border: '#273043',
    pkFill: '#f59e0b',
    pkText: '#fcd34d',
    fkFill: '#0ea5e9',
    fkText: '#7dd3fc',
  },
};

/** Average glyph width as a fraction of the font size, used to estimate text width. */
const CHAR_WIDTH_EM = 0.55;
const MONO_CHAR_WIDTH_EM = 0.6;
const ELLIPSIS = '\u2026';

const CARD_DEFAULT_HEIGHT = 140;
const TABLE_HEADER_HEIGHT = 32;
const TABLE_ROW_HEIGHT = 28;
const CODE_HEADER_HEIGHT = 30;
const LANE_HEADER_WIDTH = 48;
const EDGE_STROKE_WIDTH = 2;
const EMPTY_WIDTH = 320;
const EMPTY_HEIGHT = 200;

/** Alpha values of the hex suffixes the canvas uses (e.g. `${color}16`). */
const ALPHA = {
  x0d: 0x0d / 255,
  x16: 0x16 / 255,
  x1a: 0x1a / 255,
  x1e: 0x1e / 255,
  x1f: 0x1f / 255,
  x22: 0x22 / 255,
  x26: 0x26 / 255,
  x28: 0x28 / 255,
  x33: 0x33 / 255,
  x44: 0x44 / 255,
  x55: 0x55 / 255,
  x66: 0x66 / 255,
  x77: 0x77 / 255,
  x88: 0x88 / 255,
};

const STICKY_BODY_SIZE: Record<RoleNode['fontSize'], number> = { sm: 12, md: 14, lg: 16, xl: 18 };

const DEFAULT_TABLE_COLUMNS: RoleNode['tableColumns'] = [
  { name: 'id', type: 'uuid', pk: true, fk: false },
  { name: 'created_at', type: 'timestamptz', pk: false, fk: false },
];

const ORTHOGONAL_ROUTINGS = new Set(['smoothstep', 'l-shape', 'z-shape', 'smart']);

// Characters XML 1.0 does not allow at all, even escaped.
// eslint-disable-next-line no-control-regex
const INVALID_XML_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

/* ------------------------------------------------------------------ */
/* Small string helpers                                                */
/* ------------------------------------------------------------------ */

export function escapeXml(text: string): string {
  return text
    .replace(INVALID_XML_CHARS, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Like escapeXml, but keeps line breaks and tabs, which XML parsers turn into spaces in attributes. */
function escapeAttribute(text: string): string {
  return escapeXml(text).replace(/\n/g, '&#10;').replace(/\r/g, '&#13;').replace(/\t/g, '&#9;');
}

/** Rounds to 2 decimals so the output stays short and deterministic. */
function num(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

type AttrValue = string | number | null | undefined;

function attrs(values: Record<string, AttrValue>): string {
  let out = '';
  for (const [key, value] of Object.entries(values)) {
    if (value === null || value === undefined) continue;
    out += ` ${key}="${typeof value === 'number' ? num(value) : escapeAttribute(value)}"`;
  }
  return out;
}

function element(tag: string, values: Record<string, AttrValue>): string {
  return `<${tag}${attrs(values)}/>`;
}

/** `opacity` attribute value, omitted when fully opaque. */
function alphaOrNone(alpha: number): number | undefined {
  return alpha >= 1 ? undefined : alpha;
}

function charFactor(fontFamily: string): number {
  return fontFamily === FONT_STACKS.mono ? MONO_CHAR_WIDTH_EM : CHAR_WIDTH_EM;
}

function estimateTextWidth(text: string, fontSize: number, fontFamily = FONT_STACKS.sans): number {
  return text.length * fontSize * charFactor(fontFamily);
}

function maxCharsFor(maxWidth: number, fontSize: number, fontFamily: string): number {
  return Math.max(1, Math.floor(maxWidth / (fontSize * charFactor(fontFamily))));
}

function withEllipsis(line: string, maxChars: number): string {
  return `${line.slice(0, Math.max(0, maxChars - 1)).trimEnd()}${ELLIPSIS}`;
}

/** One line, cut with an ellipsis when it would not fit in `maxWidth`. */
function truncateLine(
  text: string,
  maxWidth: number,
  fontSize: number,
  fontFamily = FONT_STACKS.sans,
): string {
  const line = text.replace(/\s+/g, ' ').trim();
  const maxChars = maxCharsFor(maxWidth, fontSize, fontFamily);
  return line.length > maxChars ? withEllipsis(line, maxChars) : line;
}

/** Greedy word wrap to `maxWidth`, at most `maxLines` lines; the last kept line ends in an ellipsis when cut. */
function wrapText(
  text: string,
  maxWidth: number,
  fontSize: number,
  maxLines: number,
  fontFamily = FONT_STACKS.sans,
): string[] {
  if (maxLines < 1) return [];
  const maxChars = maxCharsFor(maxWidth, fontSize, fontFamily);
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let current = '';
    for (const rawWord of paragraph.split(/\s+/).filter(Boolean)) {
      let word = rawWord;
      while (word.length > maxChars) {
        if (current) {
          lines.push(current);
          current = '';
        }
        lines.push(word.slice(0, maxChars));
        word = word.slice(maxChars);
      }
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= maxChars) {
        current += ` ${word}`;
      } else {
        lines.push(current);
        current = word;
      }
    }
    lines.push(current);
    if (lines.length > maxLines) break;
  }
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = withEllipsis(kept[maxLines - 1], maxChars);
  return kept;
}

interface TextBlock {
  x: number;
  /** Top of the first line box. */
  top: number;
  lines: string[];
  fontSize: number;
  lineHeight: number;
  fill: string;
  fillOpacity?: number;
  fontFamily?: string;
  weight?: number;
  italic?: boolean;
  anchor?: 'start' | 'middle' | 'end';
}

/** A <text> with one absolutely positioned <tspan> per line (baseline near each line box's centre). */
function textBlock(block: TextBlock): string {
  if (block.lines.length === 0) return '';
  const tspans = block.lines
    .map((line, index) => {
      const baseline = block.top + (index + 0.5) * block.lineHeight + block.fontSize * 0.35;
      return `<tspan${attrs({ x: block.x, y: baseline })}>${escapeXml(line)}</tspan>`;
    })
    .join('');
  const head = attrs({
    'font-family': block.fontFamily ?? FONT_STACKS.sans,
    'font-size': block.fontSize,
    'font-weight': block.weight,
    'font-style': block.italic ? 'italic' : undefined,
    'text-anchor': block.anchor && block.anchor !== 'start' ? block.anchor : undefined,
    fill: block.fill,
    'fill-opacity': block.fillOpacity === undefined ? undefined : alphaOrNone(block.fillOpacity),
  });
  return `<text${head}>${tspans}</text>`;
}

/* ------------------------------------------------------------------ */
/* Geometry                                                            */
/* ------------------------------------------------------------------ */

function centerOf(box: Box): Point {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function pointsAttr(points: Point[]): string {
  return points.map((point) => `${num(point.x)},${num(point.y)}`).join(' ');
}

function diamondPoints(box: Box): Point[] {
  const { x, y, width, height } = box;
  return [
    { x: x + width / 2, y },
    { x: x + width, y: y + height / 2 },
    { x: x + width / 2, y: y + height },
    { x, y: y + height / 2 },
  ];
}

function hexagonPoints(box: Box): Point[] {
  const { x, y, width, height } = box;
  const inset = Math.min(26, width * 0.14);
  return [
    { x: x + inset, y },
    { x: x + width - inset, y },
    { x: x + width, y: y + height / 2 },
    { x: x + width - inset, y: y + height },
    { x: x + inset, y: y + height },
    { x, y: y + height / 2 },
  ];
}

/** Where the ray from `origin` along `dir` leaves a convex polygon containing `origin`. */
function rayPolygonExit(origin: Point, dir: Point, polygon: Point[]): Point | null {
  let best: number | null = null;
  for (let index = 0; index < polygon.length; index += 1) {
    const a = polygon[index];
    const b = polygon[(index + 1) % polygon.length];
    const edgeX = b.x - a.x;
    const edgeY = b.y - a.y;
    const denominator = dir.x * edgeY - dir.y * edgeX;
    if (Math.abs(denominator) < 1e-9) continue;
    const t = ((a.x - origin.x) * edgeY - (a.y - origin.y) * edgeX) / denominator;
    const u = ((a.x - origin.x) * dir.y - (a.y - origin.y) * dir.x) / denominator;
    if (t > 0 && u >= -1e-9 && u <= 1 + 1e-9 && (best === null || t < best)) {
      best = t;
    }
  }
  return best === null ? null : { x: origin.x + dir.x * best, y: origin.y + dir.y * best };
}

/** Point where the line from the node's centre towards `toward` crosses the node's real outline. */
function borderPointToward(shape: RoleNode['shape'], box: Box, toward: Point): Point {
  const center = centerOf(box);
  const dir = { x: toward.x - center.x, y: toward.y - center.y };
  const halfWidth = box.width / 2;
  const halfHeight = box.height / 2;
  if ((dir.x === 0 && dir.y === 0) || halfWidth <= 0 || halfHeight <= 0) {
    return center;
  }
  if (shape === 'circle') {
    const t = 1 / Math.hypot(dir.x / halfWidth, dir.y / halfHeight);
    return { x: center.x + dir.x * t, y: center.y + dir.y * t };
  }
  if (shape === 'diamond' || shape === 'hexagon') {
    const polygon = shape === 'diamond' ? diamondPoints(box) : hexagonPoints(box);
    const exit = rayPolygonExit(center, dir, polygon);
    if (exit) return exit;
  }
  const t = 1 / Math.max(Math.abs(dir.x) / halfWidth, Math.abs(dir.y) / halfHeight);
  return { x: center.x + dir.x * t, y: center.y + dir.y * t };
}

/** Same convention as the canvas: `offset` runs left→right on top/bottom, top→bottom on left/right. */
function anchorPoint(box: Box, anchor: EdgeAnchor): Point {
  const offset = Number.isFinite(anchor.offset) ? Math.min(1, Math.max(0, anchor.offset)) : 0.5;
  switch (anchor.side) {
    case 'top':
      return { x: box.x + box.width * offset, y: box.y };
    case 'bottom':
      return { x: box.x + box.width * offset, y: box.y + box.height };
    case 'left':
      return { x: box.x, y: box.y + box.height * offset };
    case 'right':
    default:
      return { x: box.x + box.width, y: box.y + box.height * offset };
  }
}

type Side = EdgeAnchor['side'];

function sideOf(box: Box, point: Point): Side {
  const center = centerOf(box);
  const dx = (point.x - center.x) / (box.width / 2 || 1);
  const dy = (point.y - center.y) / (box.height / 2 || 1);
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
  return dy >= 0 ? 'bottom' : 'top';
}

const SIDE_NORMAL: Record<Side, Point> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

function polylineMidpoint(points: Point[]): Point {
  const lengths: number[] = [];
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    const length = Math.hypot(
      points[index].x - points[index - 1].x,
      points[index].y - points[index - 1].y,
    );
    lengths.push(length);
    total += length;
  }
  let remaining = total / 2;
  for (let index = 0; index < lengths.length; index += 1) {
    if (remaining <= lengths[index] && lengths[index] > 0) {
      const ratio = remaining / lengths[index];
      const a = points[index];
      const b = points[index + 1];
      return { x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio };
    }
    remaining -= lengths[index];
  }
  return points[points.length - 1];
}

function polylinePath(points: Point[]): string {
  return points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${num(point.x)} ${num(point.y)}`)
    .join(' ');
}

/** Rounded-top band (header bar) that follows a rounded rectangle's corners of radius `radius`. */
function roundedTopBandPath(box: Box, bandHeight: number, radius: number): string {
  const { x, y, width } = box;
  const r = Math.min(radius, width / 2);
  if (bandHeight >= r) {
    return [
      `M ${num(x)} ${num(y + bandHeight)}`,
      `L ${num(x)} ${num(y + r)}`,
      `A ${num(r)} ${num(r)} 0 0 1 ${num(x + r)} ${num(y)}`,
      `L ${num(x + width - r)} ${num(y)}`,
      `A ${num(r)} ${num(r)} 0 0 1 ${num(x + width)} ${num(y + r)}`,
      `L ${num(x + width)} ${num(y + bandHeight)}`,
      'Z',
    ].join(' ');
  }
  // The band ends inside the corner arcs: start and finish on the arcs themselves.
  const inset = r - Math.sqrt(r * r - (r - bandHeight) * (r - bandHeight));
  return [
    `M ${num(x + inset)} ${num(y + bandHeight)}`,
    `A ${num(r)} ${num(r)} 0 0 1 ${num(x + r)} ${num(y)}`,
    `L ${num(x + width - r)} ${num(y)}`,
    `A ${num(r)} ${num(r)} 0 0 1 ${num(x + width - inset)} ${num(y + bandHeight)}`,
    'Z',
  ].join(' ');
}

/* ------------------------------------------------------------------ */
/* Nodes                                                               */
/* ------------------------------------------------------------------ */

function defaultNodeSize(node: RoleNode): { width: number; height: number } {
  const shape = node.shape ?? 'card';
  const meta = NODE_SHAPE_META[shape] ?? NODE_SHAPE_META.card;
  const width = node.width ?? meta.defaultWidth;
  let height = node.height ?? (shape === 'card' ? CARD_DEFAULT_HEIGHT : meta.defaultHeight);
  if (shape === 'table') {
    // Tables grow with their columns on the canvas (min-height), so do the same here.
    const rows = tableColumnsOf(node).length;
    height = Math.max(height, TABLE_HEADER_HEIGHT + rows * TABLE_ROW_HEIGHT);
  }
  return { width, height };
}

function tableColumnsOf(node: RoleNode): RoleNode['tableColumns'] {
  return node.tableColumns && node.tableColumns.length > 0
    ? node.tableColumns
    : DEFAULT_TABLE_COLUMNS;
}

function descriptionPreview(node: RoleNode): string {
  return node.oneLiner.trim() || node.description.replace(/[#*_>`-]/g, '').trim();
}

function fontStackOf(node: RoleNode): string {
  return FONT_STACKS[node.fontFamily ?? 'sans'] ?? FONT_STACKS.sans;
}

function dashFor(strokeStyle: RoleNode['strokeStyle'] | undefined): string | undefined {
  if (strokeStyle === 'dashed') return '6 4';
  if (strokeStyle === 'dotted') return '2 3';
  return undefined;
}

function isSafeImageUrl(url: string): boolean {
  return /^data:image\/[a-z0-9.+-]+[;,]/i.test(url) || /^https?:\/\//i.test(url);
}

function imageElement(url: string, box: Box): string {
  // Both href forms: SVG 2 viewers read `href`, older ones (and PowerPoint) read `xlink:href`.
  return element('image', {
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    href: url,
    'xlink:href': url,
    preserveAspectRatio: 'xMidYMid meet',
  });
}

interface NodeContext {
  node: RoleNode;
  box: Box;
  color: string;
  theme: ThemePalette;
  font: string;
}

/** Card-style surface: background + border following the node's fill, stroke and dash settings. */
function surfaceAttrs(ctx: NodeContext, minStrokeWidth: number): Record<string, AttrValue> {
  const { node, color, theme } = ctx;
  const fillStyle = node.fillStyle ?? 'solid';
  const base = {
    'stroke-width': Math.max(minStrokeWidth, node.strokeWidth ?? 1),
    'stroke-dasharray': dashFor(node.strokeStyle),
  };
  if (fillStyle === 'tinted') {
    return {
      fill: color,
      'fill-opacity': ALPHA.x16,
      stroke: color,
      'stroke-opacity': ALPHA.x88,
      ...base,
    };
  }
  if (fillStyle === 'outline') {
    return { fill: 'none', stroke: color, ...base };
  }
  return { fill: theme.card, stroke: color, 'stroke-opacity': ALPHA.x66, ...base };
}

/** Outline-shape surface (diamond, hexagon, cylinder): full-colour stroke, tinted or card fill. */
function outlineShapeAttrs(ctx: NodeContext, tintAlpha: number): Record<string, AttrValue> {
  const { node, color, theme } = ctx;
  const fillStyle = node.fillStyle ?? 'solid';
  let fill: Record<string, AttrValue> = { fill: theme.card };
  if (fillStyle === 'tinted') fill = { fill: color, 'fill-opacity': tintAlpha };
  if (fillStyle === 'outline') fill = { fill: 'none' };
  return {
    ...fill,
    stroke: color,
    'stroke-width': Math.max(1.5, node.strokeWidth ?? 1),
    'stroke-dasharray': dashFor(node.strokeStyle),
  };
}

/** Nested 24x24 <svg> holding an icon glyph, tinted with `color`. */
function iconGlyphElement(name: string, box: Box, color: string): string | null {
  const glyph = iconGlyph(name);
  if (!glyph) return null;
  const head = attrs({
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: color,
    color,
    'stroke-width': glyph.strokeWidth,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  });
  return `<svg${head}>${glyph.markup}</svg>`;
}

/** Rounded icon tile: uploaded logo, lucide / system-design glyph, else the title's initial. */
function iconTile(ctx: NodeContext, x: number, y: number, size: number): string {
  const { node, color } = ctx;
  const tile = element('rect', {
    x,
    y,
    width: size,
    height: size,
    rx: size * 0.22,
    fill: color,
    'fill-opacity': ALPHA.x22,
  });
  const inset = size * 0.2;
  const inner = { x: x + inset, y: y + inset, width: size - inset * 2, height: size - inset * 2 };
  if (node.icon && isSafeImageUrl(node.icon) && node.icon.startsWith('data:')) {
    return tile + imageElement(node.icon, inner);
  }
  const glyph = node.icon ? iconGlyphElement(node.icon, inner, color) : null;
  if (glyph) return tile + glyph;
  const initial = Array.from(node.title.trim())[0]?.toUpperCase() ?? '';
  const fontSize = size * 0.45;
  return (
    tile +
    textBlock({
      x: x + size / 2,
      top: y,
      lines: initial ? [initial] : [],
      fontSize,
      lineHeight: size,
      fill: color,
      weight: 700,
      anchor: 'middle',
    })
  );
}

/** Title (15px, max 2 lines) + description (max 2 lines) stacked and centred on `centerY`. */
function titleAndDescription(
  ctx: NodeContext,
  options: {
    x: number;
    width: number;
    centerY: number;
    anchor: 'start' | 'middle';
    descSize: number;
  },
): { svg: string; height: number } {
  const { node, theme, font } = ctx;
  const titleLines = wrapText(node.title, options.width, 15, 2, font);
  const descLines = wrapText(descriptionPreview(node), options.width, options.descSize, 2, font);
  const titleLineHeight = 19;
  const descLineHeight = Math.round(options.descSize * 1.35);
  const descGap = descLines.length > 0 ? 3 : 0;
  const height = titleLines.length * titleLineHeight + descGap + descLines.length * descLineHeight;
  const top = options.centerY - height / 2;
  const svg =
    textBlock({
      x: options.x,
      top,
      lines: titleLines,
      fontSize: 15,
      lineHeight: titleLineHeight,
      fill: theme.text,
      fontFamily: font,
      weight: 600,
      anchor: options.anchor,
    }) +
    textBlock({
      x: options.x,
      top: top + titleLines.length * titleLineHeight + descGap,
      lines: descLines,
      fontSize: options.descSize,
      lineHeight: descLineHeight,
      fill: theme.muted,
      fontFamily: font,
      anchor: options.anchor,
    });
  return { svg, height };
}

function renderCard(ctx: NodeContext): string {
  const { node, box, color, theme, font } = ctx;
  const { x, y, width } = box;
  const parts: string[] = [];
  parts.push(element('rect', { x, y, width, height: box.height, rx: 12, ...surfaceAttrs(ctx, 1) }));
  parts.push(element('path', { d: roundedTopBandPath(box, 6, 12), fill: color }));

  const pad = 12;
  const contentTop = y + 6 + pad;
  const iconSize = 36;
  parts.push(iconTile(ctx, x + pad, contentTop, iconSize));

  const chipFont = 10;
  const chipLabel = truncateLine(
    CATEGORY_META[node.category]?.label ?? node.category,
    width * 0.35,
    chipFont,
  );
  const chipWidth = estimateTextWidth(chipLabel, chipFont) + 12;
  const chipX = x + width - pad - chipWidth;
  parts.push(
    element('rect', {
      x: chipX,
      y: contentTop,
      width: chipWidth,
      height: 18,
      rx: 4,
      fill: color,
      'fill-opacity': ALPHA.x1a,
    }),
  );
  parts.push(
    textBlock({
      x: chipX + chipWidth / 2,
      top: contentTop,
      lines: [chipLabel],
      fontSize: chipFont,
      lineHeight: 18,
      fill: color,
      weight: 600,
      anchor: 'middle',
    }),
  );

  const textX = x + pad + iconSize + 10;
  const titleWidth = chipX - 6 - textX;
  const titleLines = wrapText(node.title, titleWidth, 15, 2, font);
  parts.push(
    textBlock({
      x: textX,
      top: contentTop - 1,
      lines: titleLines,
      fontSize: 15,
      lineHeight: 19,
      fill: theme.text,
      fontFamily: font,
      weight: 600,
    }),
  );

  const descTop = contentTop - 1 + titleLines.length * 19 + 2;
  const descWidth = x + width - pad - textX;
  const preview = descriptionPreview(node);
  if (preview) {
    const descLines = wrapText(preview, descWidth, 12, 2, font);
    parts.push(
      textBlock({
        x: textX,
        top: descTop,
        lines: descLines,
        fontSize: 12,
        lineHeight: 16,
        fill: theme.text,
        fillOpacity: 0.8,
        fontFamily: font,
      }),
    );
  } else {
    parts.push(
      textBlock({
        x: textX,
        top: descTop,
        lines: ['No description yet'],
        fontSize: 12,
        lineHeight: 16,
        fill: theme.muted,
        fontFamily: font,
        italic: true,
      }),
    );
  }
  return parts.join('');
}

function renderRectangleLike(ctx: NodeContext): string {
  const { node, box } = ctx;
  const shape = node.shape;
  const center = centerOf(box);
  const surface = surfaceAttrs(ctx, 1.5);
  const iconSize = 32;
  if (shape === 'circle') {
    const textWidth = box.width * 0.72;
    const text = titleAndDescription(ctx, {
      x: center.x,
      width: textWidth,
      centerY: 0,
      anchor: 'middle',
      descSize: 11,
    });
    const blockHeight = iconSize + 4 + text.height;
    const top = center.y - blockHeight / 2;
    const textCenterY = top + iconSize + 4 + text.height / 2;
    return (
      element('ellipse', {
        cx: center.x,
        cy: center.y,
        rx: box.width / 2,
        ry: box.height / 2,
        ...surface,
      }) +
      iconTile(ctx, center.x - iconSize / 2, top, iconSize) +
      titleAndDescription(ctx, {
        x: center.x,
        width: textWidth,
        centerY: textCenterY,
        anchor: 'middle',
        descSize: 11,
      }).svg
    );
  }
  const radius = shape === 'pill' ? Math.min(box.height, box.width) / 2 : 12;
  const padX = shape === 'pill' ? 20 : 14;
  const textX = box.x + padX + iconSize + 10;
  const textWidth = box.x + box.width - padX - textX;
  return (
    element('rect', {
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      rx: radius,
      ...surface,
    }) +
    iconTile(ctx, box.x + padX, center.y - iconSize / 2, iconSize) +
    titleAndDescription(ctx, {
      x: textX,
      width: textWidth,
      centerY: center.y,
      anchor: 'start',
      descSize: 11,
    }).svg
  );
}

function renderDiamond(ctx: NodeContext): string {
  const { box } = ctx;
  const center = centerOf(box);
  return (
    element('polygon', {
      points: pointsAttr(diamondPoints(box)),
      ...outlineShapeAttrs(ctx, ALPHA.x1e),
    }) +
    titleAndDescription(ctx, {
      x: center.x,
      width: box.width * 0.6,
      centerY: center.y,
      anchor: 'middle',
      descSize: 10,
    }).svg
  );
}

function renderHexagon(ctx: NodeContext): string {
  const { box } = ctx;
  const center = centerOf(box);
  const iconSize = 32;
  const contentX = box.x + box.width * 0.1 + 8;
  const textX = contentX + iconSize + 8;
  const textWidth = box.x + box.width * 0.9 - 8 - textX;
  return (
    element('polygon', {
      points: pointsAttr(hexagonPoints(box)),
      ...outlineShapeAttrs(ctx, ALPHA.x1a),
    }) +
    iconTile(ctx, contentX, center.y - iconSize / 2, iconSize) +
    titleAndDescription(ctx, {
      x: textX,
      width: textWidth,
      centerY: center.y,
      anchor: 'start',
      descSize: 11,
    }).svg
  );
}

function renderCylinder(ctx: NodeContext): string {
  const { node, box, color } = ctx;
  const { x, y, width, height } = box;
  const rx = width / 2;
  const ry = Math.min(14, height / 4);
  const topY = y + ry;
  const bottomY = y + height - ry;
  const shapeAttrs = outlineShapeAttrs(ctx, ALPHA.x1a);
  const body = element('path', {
    d: `M ${num(x)} ${num(topY)} L ${num(x)} ${num(bottomY)} A ${num(rx)} ${num(ry)} 0 0 0 ${num(x + width)} ${num(bottomY)} L ${num(x + width)} ${num(topY)}`,
    ...shapeAttrs,
  });
  const lid = element('ellipse', {
    cx: x + rx,
    cy: topY,
    rx,
    ry,
    fill: node.fillStyle === 'outline' ? 'none' : color,
    'fill-opacity': node.fillStyle === 'outline' ? undefined : ALPHA.x28,
    stroke: color,
    'stroke-width': Math.max(1.5, node.strokeWidth ?? 1),
  });
  const textCenterY = (topY + ry + y + height - ry / 2) / 2;
  return (
    body +
    lid +
    titleAndDescription(ctx, {
      x: x + rx,
      width: width - 24,
      centerY: textCenterY,
      anchor: 'middle',
      descSize: 11,
    }).svg
  );
}

function anchorForAlign(
  align: RoleNode['textAlign'] | undefined,
  box: Box,
  pad: number,
): { x: number; anchor: 'start' | 'middle' | 'end' } {
  if (align === 'center') return { x: box.x + box.width / 2, anchor: 'middle' };
  if (align === 'right') return { x: box.x + box.width - pad, anchor: 'end' };
  return { x: box.x + pad, anchor: 'start' };
}

function renderSticky(ctx: NodeContext): string {
  const { node, box, color, theme, font } = ctx;
  const { x, y, width, height } = box;
  const pad = 14;
  const parts: string[] = [];
  parts.push(
    element('rect', {
      x,
      y,
      width,
      height,
      rx: 8,
      fill: color,
      'fill-opacity': ALPHA.x28,
      stroke: color,
      'stroke-opacity': ALPHA.x77,
      'stroke-width': node.strokeWidth ?? 1,
      'stroke-dasharray': dashFor(node.strokeStyle),
    }),
  );
  parts.push(element('path', { d: roundedTopBandPath(box, 6, 8), fill: color }));

  const titleTop = y + 6 + 8;
  const titleLines = wrapText(node.title, width - pad * 2, 15, 2, font);
  parts.push(
    textBlock({
      x: x + pad,
      top: titleTop,
      lines: titleLines,
      fontSize: 15,
      lineHeight: 19,
      fill: theme.text,
      fontFamily: font,
      weight: 600,
    }),
  );
  const ruleY = titleTop + titleLines.length * 19 + 4;
  parts.push(
    element('line', {
      x1: x + pad,
      y1: ruleY,
      x2: x + width - pad,
      y2: ruleY,
      stroke: color,
      'stroke-opacity': ALPHA.x44,
    }),
  );

  const footerRuleY = y + height - 24;
  const bodySize = STICKY_BODY_SIZE[node.fontSize ?? 'md'] ?? 14;
  const bodyLineHeight = Math.round(bodySize * 1.6);
  const bodyTop = ruleY + 6;
  const maxBodyLines = Math.max(1, Math.floor((footerRuleY - 4 - bodyTop) / bodyLineHeight));
  const body = node.oneLiner || node.description;
  const aligned = anchorForAlign(node.textAlign, box, pad);
  parts.push(
    textBlock({
      x: aligned.x,
      top: bodyTop,
      lines: wrapText(body, width - pad * 2, bodySize, maxBodyLines, font),
      fontSize: bodySize,
      lineHeight: bodyLineHeight,
      fill: theme.text,
      fillOpacity: 0.9,
      fontFamily: font,
      anchor: aligned.anchor,
    }),
  );

  parts.push(
    element('line', {
      x1: x + pad,
      y1: footerRuleY,
      x2: x + width - pad,
      y2: footerRuleY,
      stroke: color,
      'stroke-opacity': ALPHA.x33,
    }),
  );
  const footer = node.createdBy ? `\u2014 ${node.createdBy}` : 'Sticky Note';
  parts.push(
    textBlock({
      x: x + pad,
      top: footerRuleY + 2,
      lines: [truncateLine(footer, width - pad * 2, 10)],
      fontSize: 10,
      lineHeight: 20,
      fill: theme.muted,
      italic: true,
    }),
  );
  return parts.join('');
}

function renderText(ctx: NodeContext): string {
  const { node, box, theme, font } = ctx;
  const pad = 8;
  const aligned = anchorForAlign(node.textAlign, box, pad);
  const titleLines = wrapText(node.title, box.width - pad * 2, 15, 2, font);
  const descLines = wrapText(descriptionPreview(node), box.width - pad * 2, 12, 2, font);
  const height = titleLines.length * 19 + descLines.length * 16;
  const top = box.y + box.height / 2 - height / 2;
  return (
    textBlock({
      x: aligned.x,
      top,
      lines: titleLines,
      fontSize: 15,
      lineHeight: 19,
      fill: theme.text,
      fontFamily: font,
      weight: 600,
      anchor: aligned.anchor,
    }) +
    textBlock({
      x: aligned.x,
      top: top + titleLines.length * 19,
      lines: descLines,
      fontSize: 12,
      lineHeight: 16,
      fill: theme.muted,
      fontFamily: font,
      anchor: aligned.anchor,
    })
  );
}

function renderFrame(ctx: NodeContext): string {
  const { node, box, color, theme, font } = ctx;
  const { x, y, width, height } = box;
  const outline = node.fillStyle === 'outline';
  const surface: Record<string, AttrValue> = {
    fill: outline ? 'none' : color,
    'fill-opacity': outline ? undefined : ALPHA.x16,
    stroke: color,
    'stroke-opacity': outline ? undefined : ALPHA.x88,
    'stroke-width': Math.max(2, node.strokeWidth ?? 1),
    'stroke-dasharray': dashFor(node.strokeStyle),
  };
  const tabHeight = 28;
  const title = truncateLine(node.title, width - 24, 13, font);
  const tabWidth = Math.min(width, estimateTextWidth(title, 13, font) + 24);
  const tabPath = [
    `M ${num(x)} ${num(y + 16)}`,
    `A 16 16 0 0 1 ${num(x + 16)} ${num(y)}`,
    `L ${num(x + tabWidth)} ${num(y)}`,
    `L ${num(x + tabWidth)} ${num(y + tabHeight - 12)}`,
    `A 12 12 0 0 1 ${num(x + tabWidth - 12)} ${num(y + tabHeight)}`,
    `L ${num(x)} ${num(y + tabHeight)}`,
    'Z',
  ].join(' ');
  return (
    element('rect', { x, y, width, height, rx: 16, ...surface }) +
    element('path', { d: tabPath, fill: color, 'fill-opacity': ALPHA.x26 }) +
    textBlock({
      x: x + 12,
      top: y,
      lines: [title],
      fontSize: 13,
      lineHeight: tabHeight,
      fill: color,
      fontFamily: font,
      weight: 600,
    }) +
    textBlock({
      x: x + 12,
      top: y + tabHeight + 4,
      lines: wrapText(descriptionPreview(node), width - 24, 11, 2, font),
      fontSize: 11,
      lineHeight: 15,
      fill: theme.muted,
      fontFamily: font,
    })
  );
}

function renderLane(ctx: NodeContext): string {
  const { node, box, color, theme, font } = ctx;
  const { x, y, width, height } = box;
  const r = 6;
  const header = LANE_HEADER_WIDTH;
  const headerPath = [
    `M ${num(x + header)} ${num(y)}`,
    `L ${num(x + r)} ${num(y)}`,
    `A ${r} ${r} 0 0 0 ${num(x)} ${num(y + r)}`,
    `L ${num(x)} ${num(y + height - r)}`,
    `A ${r} ${r} 0 0 0 ${num(x + r)} ${num(y + height)}`,
    `L ${num(x + header)} ${num(y + height)}`,
    'Z',
  ].join(' ');
  const title = truncateLine(node.title, Math.max(20, height - 24), 12, font);
  const titleCenter = { x: x + header / 2, y: y + height / 2 };
  const baseline = titleCenter.y + 12 * 0.35;
  // Vertical label reading bottom-to-top, like the canvas.
  const rotatedTitle = `<text${attrs({
    x: titleCenter.x,
    y: baseline,
    transform: `rotate(-90 ${num(titleCenter.x)} ${num(titleCenter.y)})`,
    'font-family': font,
    'font-size': 12,
    'font-weight': 600,
    'text-anchor': 'middle',
    fill: color,
  })}>${escapeXml(title)}</text>`;
  const preview = descriptionPreview(node);
  return (
    element('rect', {
      x,
      y,
      width,
      height,
      rx: r,
      fill: color,
      'fill-opacity': ALPHA.x0d,
      stroke: color,
      'stroke-opacity': ALPHA.x55,
      'stroke-width': Math.max(1, node.strokeWidth ?? 1),
    }) +
    element('path', { d: headerPath, fill: color, 'fill-opacity': ALPHA.x1f }) +
    element('line', {
      x1: x + header,
      y1: y,
      x2: x + header,
      y2: y + height,
      stroke: color,
      'stroke-opacity': ALPHA.x55,
    }) +
    rotatedTitle +
    textBlock({
      x: x + header + 12,
      top: y + 4,
      lines: preview ? [truncateLine(preview, width - header - 24, 11, font)] : [],
      fontSize: 11,
      lineHeight: 16,
      fill: theme.muted,
      fontFamily: font,
    })
  );
}

function renderTable(ctx: NodeContext): string {
  const { node, box, color, theme } = ctx;
  const { x, y, width, height } = box;
  const mono = FONT_STACKS.mono;
  const pad = 12;
  const parts: string[] = [];
  parts.push(
    element('rect', {
      x,
      y,
      width,
      height,
      rx: 12,
      fill: theme.card,
      stroke: color,
      'stroke-opacity': ALPHA.x88,
      'stroke-width': Math.max(1, node.strokeWidth ?? 1),
    }),
  );
  parts.push(element('path', { d: roundedTopBandPath(box, TABLE_HEADER_HEIGHT, 12), fill: color }));
  const badgeWidth = estimateTextWidth('TABLE', 9) + 12;
  const badgeX = x + width - pad - badgeWidth;
  parts.push(
    element('rect', {
      x: badgeX,
      y: y + 8,
      width: badgeWidth,
      height: 16,
      rx: 4,
      fill: '#000000',
      'fill-opacity': 0.2,
    }),
  );
  parts.push(
    textBlock({
      x: badgeX + badgeWidth / 2,
      top: y + 8,
      lines: ['TABLE'],
      fontSize: 9,
      lineHeight: 16,
      fill: '#ffffff',
      weight: 700,
      anchor: 'middle',
    }),
  );
  parts.push(
    textBlock({
      x: x + pad,
      top: y,
      lines: [truncateLine(node.title, badgeX - 8 - (x + pad), 12, mono)],
      fontSize: 12,
      lineHeight: TABLE_HEADER_HEIGHT,
      fill: '#ffffff',
      fontFamily: mono,
      weight: 700,
    }),
  );

  const columns = tableColumnsOf(node);
  const visibleRows = Math.max(0, Math.floor((height - TABLE_HEADER_HEIGHT) / TABLE_ROW_HEIGHT));
  columns.slice(0, visibleRows).forEach((column, index) => {
    const rowTop = y + TABLE_HEADER_HEIGHT + index * TABLE_ROW_HEIGHT;
    if (index > 0) {
      parts.push(
        element('line', { x1: x, y1: rowTop, x2: x + width, y2: rowTop, stroke: theme.border }),
      );
    }
    let cursor = x + pad;
    const badges: Array<{ label: string; fill: string; text: string }> = [];
    if (column.pk) badges.push({ label: 'PK', fill: theme.pkFill, text: theme.pkText });
    if (column.fk) badges.push({ label: 'FK', fill: theme.fkFill, text: theme.fkText });
    for (const badge of badges) {
      const badgeW = estimateTextWidth(badge.label, 9) + 8;
      parts.push(
        element('rect', {
          x: cursor,
          y: rowTop + 7,
          width: badgeW,
          height: 14,
          rx: 3,
          fill: badge.fill,
          'fill-opacity': 0.2,
        }),
      );
      parts.push(
        textBlock({
          x: cursor + badgeW / 2,
          top: rowTop + 7,
          lines: [badge.label],
          fontSize: 9,
          lineHeight: 14,
          fill: badge.text,
          weight: 700,
          anchor: 'middle',
        }),
      );
      cursor += badgeW + 6;
    }
    const typeText = truncateLine(column.type, width * 0.4, 10, mono);
    const typeWidth = estimateTextWidth(typeText, 10, mono);
    parts.push(
      textBlock({
        x: x + width - pad,
        top: rowTop,
        lines: typeText ? [typeText] : [],
        fontSize: 10,
        lineHeight: TABLE_ROW_HEIGHT,
        fill: theme.muted,
        fontFamily: mono,
        anchor: 'end',
      }),
    );
    const nameWidth = x + width - pad - typeWidth - 8 - cursor;
    parts.push(
      textBlock({
        x: cursor,
        top: rowTop,
        lines: [truncateLine(column.name, nameWidth, 11, mono)],
        fontSize: 11,
        lineHeight: TABLE_ROW_HEIGHT,
        fill: theme.text,
        fontFamily: mono,
        weight: 500,
      }),
    );
  });
  return parts.join('');
}

/** Code lines keep their indentation: leading spaces become no-break spaces, which SVG does not collapse. */
function preserveIndent(line: string): string {
  const expanded = line.replace(/\t/g, '  ');
  const indent = expanded.length - expanded.trimStart().length;
  return '\u00a0'.repeat(indent) + expanded.trimStart();
}

function renderCode(ctx: NodeContext): string {
  const { node, box } = ctx;
  const { x, y, width, height } = box;
  const mono = FONT_STACKS.mono;
  const pad = 12;
  const parts: string[] = [];
  // Same box colour in both themes, as on the canvas (dark unless a colour was picked).
  const colors = codeBlockColors(node.color);
  parts.push(
    element('rect', {
      x,
      y,
      width,
      height,
      rx: 12,
      fill: colors.background,
      stroke: colors.border.slice(0, 7),
      'stroke-width': Math.max(1, node.strokeWidth ?? 1),
    }),
  );
  parts.push(
    element('path', { d: roundedTopBandPath(box, CODE_HEADER_HEIGHT, 12), fill: colors.header }),
  );
  parts.push(
    element('line', {
      x1: x,
      y1: y + CODE_HEADER_HEIGHT,
      x2: x + width,
      y2: y + CODE_HEADER_HEIGHT,
      stroke: colors.divider,
    }),
  );

  const lang = codeLanguageLabel(node.codeLang).toUpperCase();
  const langWidth = estimateTextWidth(lang, 10, mono) + 12;
  const langX = x + width - pad - langWidth;
  parts.push(
    element('rect', {
      x: langX,
      y: y + 7,
      width: langWidth,
      height: 16,
      rx: 4,
      fill: colors.badgeBackground,
    }),
  );
  parts.push(
    textBlock({
      x: langX + langWidth / 2,
      top: y + 7,
      lines: [lang],
      fontSize: 10,
      lineHeight: 16,
      fill: colors.badgeText,
      fontFamily: mono,
      anchor: 'middle',
    }),
  );
  parts.push(
    textBlock({
      x: x + pad,
      top: y,
      lines: [truncateLine(node.title, langX - 8 - (x + pad), 12)],
      fontSize: 12,
      lineHeight: CODE_HEADER_HEIGHT,
      fill: colors.title,
      weight: 600,
    }),
  );

  const code = node.description || node.oneLiner || '// code snippet';
  const lineHeight = 17;
  const maxLines = Math.max(0, Math.floor((height - CODE_HEADER_HEIGHT - 10) / lineHeight));
  const maxChars = maxCharsFor(width - pad * 2, 11, mono);
  const sourceLines = code.split(/\r?\n/);
  const lines = sourceLines.slice(0, maxLines).map((line) => {
    const kept = line.length > maxChars ? withEllipsis(line, maxChars) : line;
    return preserveIndent(kept);
  });
  if (sourceLines.length > maxLines && lines.length > 0) {
    lines[lines.length - 1] = withEllipsis(
      lines[lines.length - 1],
      Math.min(maxChars, lines[lines.length - 1].length + 1),
    );
  }
  parts.push(
    textBlock({
      x: x + pad,
      top: y + CODE_HEADER_HEIGHT + 5,
      lines,
      fontSize: 11,
      lineHeight,
      fill: colors.code,
      fontFamily: mono,
    }),
  );
  return parts.join('');
}

function renderImage(ctx: NodeContext): string {
  const { node, box, theme } = ctx;
  const frame = element('rect', {
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    rx: 12,
    fill: theme.card,
    stroke: theme.border,
  });
  if (node.imageUrl && isSafeImageUrl(node.imageUrl)) {
    return (
      frame +
      imageElement(node.imageUrl, {
        x: box.x + 1,
        y: box.y + 1,
        width: box.width - 2,
        height: box.height - 2,
      })
    );
  }
  const center = centerOf(box);
  return (
    frame +
    textBlock({
      x: center.x,
      top: center.y - 10,
      lines: [truncateLine(node.title || 'Image', box.width - 24, 12)],
      fontSize: 12,
      lineHeight: 20,
      fill: theme.muted,
      anchor: 'middle',
    })
  );
}

function renderNode(node: RoleNode, box: Box, theme: ThemePalette): string {
  const ctx: NodeContext = {
    node,
    box,
    color: resolveNodeColor(node.category, node.color),
    theme,
    font: fontStackOf(node),
  };
  let body: string;
  switch (node.shape ?? 'card') {
    case 'rectangle':
    case 'pill':
    case 'circle':
      body = renderRectangleLike(ctx);
      break;
    case 'diamond':
      body = renderDiamond(ctx);
      break;
    case 'hexagon':
      body = renderHexagon(ctx);
      break;
    case 'cylinder':
      body = renderCylinder(ctx);
      break;
    case 'sticky':
      body = renderSticky(ctx);
      break;
    case 'text':
      body = renderText(ctx);
      break;
    case 'frame':
      body = renderFrame(ctx);
      break;
    case 'lane':
      body = renderLane(ctx);
      break;
    case 'table':
      body = renderTable(ctx);
      break;
    case 'code':
      body = renderCode(ctx);
      break;
    case 'image':
      body = renderImage(ctx);
      break;
    case 'card':
    default:
      body = renderCard(ctx);
      break;
  }
  const opacity = Math.max(0.1, Math.min(1, (node.opacity ?? 100) / 100));
  return `<g${attrs({ opacity: alphaOrNone(opacity) })}>${body}</g>`;
}

/* ------------------------------------------------------------------ */
/* Edges                                                               */
/* ------------------------------------------------------------------ */

function edgeDash(style: ConnectionEdge['style']): string | undefined {
  if (style === 'dashed' || style === 'animated') return '7 5';
  if (style === 'dotted') return '2 5';
  return undefined;
}

function markerKey(color: string): string {
  return color.toLowerCase().replace(/[^a-z0-9]/g, '') || 'default';
}

function markerDefs(colors: Map<string, string>): string {
  if (colors.size === 0) return '';
  const markers = [...colors.entries()]
    .map(([key, color]) => {
      const common = {
        viewBox: '0 0 10 10',
        refY: 5,
        markerWidth: 6,
        markerHeight: 6,
        orient: 'auto',
      };
      return (
        `<marker${attrs({ id: `ff-arrow-end-${key}`, refX: 9, ...common })}>` +
        element('path', { d: 'M 0 0 L 10 5 L 0 10 Z', fill: color }) +
        '</marker>' +
        `<marker${attrs({ id: `ff-arrow-start-${key}`, refX: 1, ...common })}>` +
        element('path', { d: 'M 10 0 L 0 5 L 10 10 Z', fill: color }) +
        '</marker>'
      );
    })
    .join('');
  return `<defs>${markers}</defs>`;
}

interface EdgeGeometry {
  d: string;
  label: Point;
}

/** A connection from a card to itself: a loop arc with its label at the apex. */
function selfLoopGeometry(
  edge: ConnectionEdge,
  node: RoleNode,
  box: Box,
): { d: string; label: { x: number; y: number } } {
  const loop = computeSelfLoop(
    { ...box, shape: node.shape },
    selfLoopSide(edge.sourceAnchor, edge.targetAnchor),
  );
  return { d: loop.path, label: loop.apex };
}

function edgeGeometry(
  edge: ConnectionEdge,
  source: RoleNode,
  sourceBox: Box,
  target: RoleNode,
  targetBox: Box,
  shift: (point: Point) => Point,
): EdgeGeometry {
  const waypoints = (edge.waypoints ?? []).map(shift);
  const sourcePinned = edge.sourceAnchor ? anchorPoint(sourceBox, edge.sourceAnchor) : null;
  const targetPinned = edge.targetAnchor ? anchorPoint(targetBox, edge.targetAnchor) : null;
  const sourceToward = waypoints[0] ?? targetPinned ?? centerOf(targetBox);
  const targetToward = waypoints[waypoints.length - 1] ?? sourcePinned ?? centerOf(sourceBox);
  const start = sourcePinned ?? borderPointToward(source.shape, sourceBox, sourceToward);
  const end = targetPinned ?? borderPointToward(target.shape, targetBox, targetToward);

  if (waypoints.length > 0) {
    const points = [start, ...waypoints, end];
    return { d: polylinePath(points), label: polylineMidpoint(points) };
  }
  if (edge.controlPoint) {
    // Quadratic curve through the control point at t = 0.5, as on the canvas.
    const through = shift(edge.controlPoint);
    const qx = 2 * through.x - 0.5 * (start.x + end.x);
    const qy = 2 * through.y - 0.5 * (start.y + end.y);
    return {
      d: `M ${num(start.x)} ${num(start.y)} Q ${num(qx)} ${num(qy)} ${num(end.x)} ${num(end.y)}`,
      label: through,
    };
  }
  const routing = edge.routing ?? 'bezier';
  if (routing === 'straight') {
    return {
      d: polylinePath([start, end]),
      label: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
    };
  }
  const sourceSide = edge.sourceAnchor?.side ?? sideOf(sourceBox, start);
  const targetSide = edge.targetAnchor?.side ?? sideOf(targetBox, end);
  if (ORTHOGONAL_ROUTINGS.has(routing)) {
    const horizontal = sourceSide === 'left' || sourceSide === 'right';
    const points = horizontal
      ? [
          start,
          { x: (start.x + end.x) / 2, y: start.y },
          { x: (start.x + end.x) / 2, y: end.y },
          end,
        ]
      : [
          start,
          { x: start.x, y: (start.y + end.y) / 2 },
          { x: end.x, y: (start.y + end.y) / 2 },
          end,
        ];
    return { d: polylinePath(points), label: polylineMidpoint(points) };
  }
  const distance = Math.hypot(end.x - start.x, end.y - start.y);
  const offset = Math.min(160, Math.max(24, distance * 0.4));
  const c1 = {
    x: start.x + SIDE_NORMAL[sourceSide].x * offset,
    y: start.y + SIDE_NORMAL[sourceSide].y * offset,
  };
  const c2 = {
    x: end.x + SIDE_NORMAL[targetSide].x * offset,
    y: end.y + SIDE_NORMAL[targetSide].y * offset,
  };
  return {
    d: `M ${num(start.x)} ${num(start.y)} C ${num(c1.x)} ${num(c1.y)} ${num(c2.x)} ${num(c2.y)} ${num(end.x)} ${num(end.y)}`,
    label: {
      x: (start.x + 3 * c1.x + 3 * c2.x + end.x) / 8,
      y: (start.y + 3 * c1.y + 3 * c2.y + end.y) / 8,
    },
  };
}

function edgeLabel(edge: ConnectionEdge, at: Point, color: string, theme: ThemePalette): string {
  const label = truncateLine(edge.label ?? '', 240, 11);
  const flows = truncateLine(edge.whatFlows ?? '', 260, 10);
  if (!label && !flows) return '';
  const rows: Array<{ text: string; size: number; fill: string; weight?: number }> = [];
  if (label) rows.push({ text: label, size: 11, fill: theme.text, weight: 600 });
  if (flows) rows.push({ text: flows, size: 10, fill: theme.muted });
  const rowHeight = 15;
  const width = Math.max(...rows.map((row) => estimateTextWidth(row.text, row.size))) + 16;
  const height = rows.length * rowHeight + 7;
  const top = at.y - height / 2;
  return (
    element('rect', {
      x: at.x - width / 2,
      y: top,
      width,
      height,
      rx: 6,
      fill: theme.card,
      stroke: color,
      'stroke-opacity': 0.45,
    }) +
    rows
      .map((row, index) =>
        textBlock({
          x: at.x,
          top: top + 3.5 + index * rowHeight,
          lines: [row.text],
          fontSize: row.size,
          lineHeight: rowHeight,
          fill: row.fill,
          weight: row.weight,
          anchor: 'middle',
        }),
      )
      .join('')
  );
}

/* ------------------------------------------------------------------ */
/* Freehand strokes                                                    */
/* ------------------------------------------------------------------ */

/** Same midpoint-smoothed path as the canvas overlay. */
function strokePath(points: Point[]): string {
  if (points.length < 2) return '';
  let d = `M ${num(points[0].x)} ${num(points[0].y)}`;
  for (let index = 1; index < points.length - 1; index += 1) {
    const midX = (points[index].x + points[index + 1].x) / 2;
    const midY = (points[index].y + points[index + 1].y) / 2;
    d += ` Q ${num(points[index].x)} ${num(points[index].y)} ${num(midX)} ${num(midY)}`;
  }
  const last = points[points.length - 1];
  return `${d} L ${num(last.x)} ${num(last.y)}`;
}

/* ------------------------------------------------------------------ */
/* Board                                                               */
/* ------------------------------------------------------------------ */

function accessibleIds(options: NativeSvgOptions): string {
  return options.title ? 'ff-svg-title ff-svg-desc' : 'ff-svg-desc';
}

function svgDocument(
  width: number,
  height: number,
  options: NativeSvgOptions,
  theme: ThemePalette,
  content: string,
): string {
  const background = options.background === undefined ? theme.canvas : options.background;
  const head = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg${attrs({
      xmlns: 'http://www.w3.org/2000/svg',
      'xmlns:xlink': 'http://www.w3.org/1999/xlink',
      width,
      height,
      viewBox: `0 0 ${width} ${height}`,
      role: options.description ? 'img' : undefined,
      'aria-labelledby': options.description ? accessibleIds(options) : undefined,
    })}>`,
  ];
  if (options.description) {
    if (options.title) head.push(`<title id="ff-svg-title">${escapeXml(options.title)}</title>`);
    head.push(`<desc id="ff-svg-desc">${escapeXml(options.description)}</desc>`);
  } else if (options.title) {
    head.push(`<title>${escapeXml(options.title)}</title>`);
  }
  if (options.embedScene !== null && options.embedScene !== undefined) {
    head.push(`<metadata${attrs({ 'data-flowforge-scene': options.embedScene })}/>`);
  }
  if (options.embedFonts !== false) {
    const fontDefs = webFontStyleDefs(content);
    if (fontDefs) head.push(fontDefs);
  }
  if (background) head.push(element('rect', { x: 0, y: 0, width, height, fill: background }));
  return `${head.join('\n')}\n${content}\n</svg>\n`;
}

function isContainer(node: RoleNode): boolean {
  return node.shape === 'lane' || node.shape === 'frame';
}

function zIndexOf(node: RoleNode): number {
  return node.zIndex ?? defaultZIndexForShape(node.shape ?? 'card');
}

export function renderBoardToSvg(
  board: { nodes: RoleNode[]; edges: ConnectionEdge[]; freehandStrokes?: FreehandStroke[] },
  options: NativeSvgOptions = {},
  sizeOf: (node: RoleNode) => { width: number; height: number } = defaultNodeSize,
): NativeSvgResult {
  const theme = THEMES[options.theme ?? 'light'];
  const padding = Math.max(0, options.padding ?? 48);
  const strokes = options.includeStrokes === false ? [] : (board.freehandStrokes ?? []);

  const rawBoxes = new Map<string, Box>();
  for (const node of board.nodes) {
    const size = sizeOf(node);
    rawBoxes.set(node.id, {
      x: node.position.x,
      y: node.position.y,
      width: size.width,
      height: size.height,
    });
  }

  if (rawBoxes.size === 0 && strokes.length === 0) {
    const content = textBlock({
      x: EMPTY_WIDTH / 2,
      top: EMPTY_HEIGHT / 2 - 10,
      lines: ['Empty sheet'],
      fontSize: 14,
      lineHeight: 20,
      fill: theme.muted,
      anchor: 'middle',
    });
    return {
      svg: svgDocument(EMPTY_WIDTH, EMPTY_HEIGHT, options, theme, content),
      width: EMPTY_WIDTH,
      height: EMPTY_HEIGHT,
    };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const include = (x1: number, y1: number, x2: number, y2: number): void => {
    minX = Math.min(minX, x1);
    minY = Math.min(minY, y1);
    maxX = Math.max(maxX, x2);
    maxY = Math.max(maxY, y2);
  };
  for (const box of rawBoxes.values()) include(box.x, box.y, box.x + box.width, box.y + box.height);
  for (const stroke of strokes) {
    const half = stroke.width / 2;
    for (const [px, py] of stroke.points) include(px - half, py - half, px + half, py + half);
  }
  for (const edge of board.edges) {
    for (const point of edge.waypoints ?? []) include(point.x, point.y, point.x, point.y);
  }

  const offsetX = padding - minX;
  const offsetY = padding - minY;
  const width = Math.ceil(maxX - minX + padding * 2);
  const height = Math.ceil(maxY - minY + padding * 2);
  const shift = (point: Point): Point => ({ x: point.x + offsetX, y: point.y + offsetY });
  const boxes = new Map<string, Box>();
  for (const [id, box] of rawBoxes)
    boxes.set(id, { ...box, x: box.x + offsetX, y: box.y + offsetY });

  // Containers and negative z-index nodes sit behind connections; the rest sit in front.
  const ordered = [...board.nodes].sort(
    (a, b) =>
      zIndexOf(a) - zIndexOf(b) ||
      defaultZIndexForShape(a.shape ?? 'card') - defaultZIndexForShape(b.shape ?? 'card'),
  );
  const behind = ordered.filter((node) => zIndexOf(node) < 0 || isContainer(node));
  const front = ordered.filter((node) => !(zIndexOf(node) < 0 || isContainer(node)));
  const nodesById = new Map(board.nodes.map((node) => [node.id, node]));

  const markerColors = new Map<string, string>();
  const edgeParts: string[] = [];
  const labelParts: string[] = [];
  for (const edge of board.edges) {
    const source = nodesById.get(edge.source);
    const target = nodesById.get(edge.target);
    const sourceBox = boxes.get(edge.source);
    const targetBox = boxes.get(edge.target);
    if (!source || !target || !sourceBox || !targetBox) continue;
    const color = resolveEdgeColor(edge.type, edge.color);
    const key = markerKey(color);
    markerColors.set(key, color);
    const geometry =
      edge.source === edge.target
        ? selfLoopGeometry(edge, source, sourceBox)
        : edgeGeometry(edge, source, sourceBox, target, targetBox, shift);
    edgeParts.push(
      element('path', {
        d: geometry.d,
        fill: 'none',
        stroke: color,
        'stroke-width': EDGE_STROKE_WIDTH,
        'stroke-dasharray': edgeDash(edge.style),
        'stroke-linecap': edge.style === 'dotted' ? 'round' : undefined,
        'stroke-linejoin': 'round',
        'marker-end': `url(#ff-arrow-end-${key})`,
        'marker-start': edge.direction === 'two-way' ? `url(#ff-arrow-start-${key})` : undefined,
      }),
    );
    labelParts.push(edgeLabel(edge, geometry.label, color, theme));
  }

  const strokeParts = strokes.map((stroke) =>
    element('path', {
      d: strokePath(stroke.points.map(([px, py]) => shift({ x: px, y: py }))),
      fill: 'none',
      stroke: stroke.color,
      'stroke-width': stroke.width,
      'stroke-opacity': alphaOrNone(stroke.opacity ?? 1),
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }),
  );

  const drawNodes = (nodes: RoleNode[]): string =>
    nodes.map((node) => renderNode(node, boxes.get(node.id) as Box, theme)).join('\n');

  const content = [
    markerDefs(markerColors),
    drawNodes(behind),
    edgeParts.join('\n'),
    drawNodes(front),
    labelParts.filter(Boolean).join('\n'),
    strokeParts.join('\n'),
  ]
    .filter(Boolean)
    .join('\n');

  return { svg: svgDocument(width, height, options, theme, content), width, height };
}
