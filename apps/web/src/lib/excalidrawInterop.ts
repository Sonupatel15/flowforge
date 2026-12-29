import {
  type ConnectionEdge,
  type CreateBoardInput,
  type EdgeRouting,
  type FreehandStroke,
  NODE_SHAPE_META,
  type NodeShape,
  type Position,
  resolveEdgeColor,
  resolveNodeColor,
  type RoleNode,
  type TableColumn,
  TableColumnSchema,
} from '@flowforge/shared';

import {
  codeTextOf,
  containerParentIds,
  formatTableColumn,
  isOrthogonalRouting,
  strokeOpacityPercent,
  tableColumnsOf,
} from './drawioExport';
import { computeSelfLoop, selfLoopPolyline, selfLoopSide } from './selfLoop';

/** FlowForge details Excalidraw cannot express, kept so a re-import restores them. */
interface FlowforgeCustomData {
  shape?: 'table' | 'code';
  title?: string;
  codeLang?: string | null;
  tableColumns?: TableColumn[];
  highlighter?: boolean;
}

interface ExcalidrawElement {
  id: string;
  type: 'rectangle' | 'diamond' | 'ellipse' | 'text' | 'arrow' | 'frame' | 'freedraw';
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  strokeColor: string;
  backgroundColor: string;
  fillStyle: 'solid' | 'hachure' | 'cross-hatch';
  strokeWidth: number;
  strokeStyle: 'solid' | 'dashed' | 'dotted';
  roughness: number;
  opacity: number;
  groupIds: string[];
  frameId: string | null;
  roundness: { type: number } | null;
  seed: number;
  version: number;
  versionNonce: number;
  isDeleted: boolean;
  boundElements: Array<{ id: string; type: 'text' | 'arrow' }> | null;
  updated: number;
  link: string | null;
  locked: boolean;
  customData?: { flowforge: FlowforgeCustomData };
  // Text-specific
  text?: string;
  fontSize?: number;
  fontFamily?: number;
  textAlign?: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'middle';
  containerId?: string | null;
  originalText?: string;
  lineHeight?: number;
  // Arrow- and freedraw-specific
  points?: Array<[number, number]>;
  startBinding?: { elementId: string; focus: number; gap: number } | null;
  endBinding?: { elementId: string; focus: number; gap: number } | null;
  startArrowhead?: 'arrow' | null;
  endArrowhead?: 'arrow' | null;
  // Freedraw-specific
  pressures?: number[];
  simulatePressure?: boolean;
  lastCommittedPoint?: [number, number] | null;
  // Frame-specific
  name?: string | null;
}

export interface ExcalidrawFile {
  type: 'excalidraw';
  version: 2;
  source: string;
  elements: ExcalidrawElement[];
  appState: {
    gridSize: number | null;
    viewBackgroundColor: string;
  };
  files: Record<string, unknown>;
}

export interface ExcalidrawExportOptions {
  roughness?: number;
  backgroundColor?: string;
  /** Line shape for connections without their own routing (the canvas-wide connector style). */
  defaultRouting?: EdgeRouting;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ElementContext {
  now: number;
  roughness: number;
}

type ElementInit = Pick<
  ExcalidrawElement,
  'id' | 'type' | 'x' | 'y' | 'width' | 'height' | 'strokeColor'
> &
  Partial<ExcalidrawElement>;

const IMPORT_SHAPES: Record<string, NodeShape> = {
  diamond: 'diamond',
  ellipse: 'circle',
  frame: 'frame',
  text: 'text',
};

const IMPORT_FONTS: Record<number, 'hand' | 'mono'> = { 1: 'hand', 3: 'mono' };

const FRAME_SHAPES: ReadonlySet<NodeShape> = new Set(['frame']);
const MONO_FONT = 3;
const LINE_HEIGHT = 1.25;
const CODE_BACKGROUND = '#0f172a';
const CODE_BORDER = '#334155';
const CODE_TEXT = '#e2e8f0';
const MAX_IMPORT_STROKES = 2000;
const MAX_STROKE_POINTS = 5000;

function backgroundFor(fillStyle: string | undefined, shape: NodeShape, color: string): string {
  if (fillStyle === 'outline') return 'transparent';
  if (shape === 'sticky') return `${color}33`;
  return `${color}1f`;
}

function excalidrawStrokeFor(style: string): 'dotted' | 'dashed' | 'solid' {
  if (style === 'dotted') return 'dotted';
  if (style === 'dashed' || style === 'animated') return 'dashed';
  return 'solid';
}

function hashSeed(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) || 1;
}

function mapFontFamily(font: 'sans' | 'hand' | 'script' | 'serif' | 'mono' | undefined): number {
  if (font === 'hand' || font === 'script') return 1; // Virgil / Hand-drawn
  if (font === 'mono') return MONO_FONT; // Cascadia / Mono
  return 2; // Helvetica / Sans / Serif
}

function mapShapeToExcalidrawType(shape: NodeShape | undefined): ExcalidrawElement['type'] {
  switch (shape) {
    case 'diamond':
      return 'diamond';
    case 'circle':
      return 'ellipse';
    case 'text':
      return 'text';
    case 'frame':
      return 'frame';
    default:
      return 'rectangle';
  }
}

/** Fills in the fields every Excalidraw element carries. */
function createElement(init: ElementInit, ctx: ElementContext): ExcalidrawElement {
  return {
    angle: 0,
    backgroundColor: 'transparent',
    fillStyle: 'solid',
    strokeWidth: 1,
    strokeStyle: 'solid',
    roughness: ctx.roughness,
    opacity: 100,
    groupIds: [],
    frameId: null,
    roundness: null,
    seed: hashSeed(init.id),
    version: 1,
    versionNonce: hashSeed(`${init.id}-v`),
    isDeleted: false,
    boundElements: null,
    updated: ctx.now,
    link: null,
    locked: false,
    ...init,
  };
}

function textHeight(text: string, fontSize: number): number {
  return text.split('\n').length * fontSize * LINE_HEIGHT;
}

function centerOf(box: Box): Position {
  return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
}

/** Where the line from the box centre toward `toward` leaves the box (the centre if inside). */
function borderPoint(box: Box, toward: Position): Position {
  const center = centerOf(box);
  const dx = toward.x - center.x;
  const dy = toward.y - center.y;
  const scaleX = dx === 0 ? Infinity : box.w / 2 / Math.abs(dx);
  const scaleY = dy === 0 ? Infinity : box.h / 2 / Math.abs(dy);
  const scale = Math.min(scaleX, scaleY);
  if (scale >= 1) return center;
  return { x: center.x + dx * scale, y: center.y + dy * scale };
}

/** Right-angled route between facing sides, bending at the midpoint. */
function orthogonalPath(src: Box, tgt: Box): Position[] {
  const s = centerOf(src);
  const t = centerOf(tgt);
  if (Math.abs(t.x - s.x) >= Math.abs(t.y - s.y)) {
    const dir = Math.sign(t.x - s.x) || 1;
    const start = { x: s.x + (dir * src.w) / 2, y: s.y };
    const end = { x: t.x - (dir * tgt.w) / 2, y: t.y };
    const midX = (start.x + end.x) / 2;
    return [start, { x: midX, y: start.y }, { x: midX, y: end.y }, end];
  }
  const dir = Math.sign(t.y - s.y) || 1;
  const start = { x: s.x, y: s.y + (dir * src.h) / 2 };
  const end = { x: t.x, y: t.y - (dir * tgt.h) / 2 };
  const midY = (start.y + end.y) / 2;
  return [start, { x: start.x, y: midY }, { x: end.x, y: midY }, end];
}

function arrowPath(src: Box, tgt: Box, waypoints: Position[], routing: EdgeRouting | undefined): Position[] {
  if (waypoints.length > 0) {
    return [borderPoint(src, waypoints[0]), ...waypoints, borderPoint(tgt, waypoints[waypoints.length - 1])];
  }
  if (isOrthogonalRouting(routing)) return orthogonalPath(src, tgt);
  return [borderPoint(src, centerOf(tgt)), borderPoint(tgt, centerOf(src))];
}

/** The point halfway along a polyline, where its label sits. */
function midpointOf(path: Position[]): Position {
  const lengths = path.slice(1).map((point, i) => Math.hypot(point.x - path[i].x, point.y - path[i].y));
  let remaining = lengths.reduce((sum, length) => sum + length, 0) / 2;
  for (let i = 0; i < lengths.length; i++) {
    if (remaining <= lengths[i] && lengths[i] > 0) {
      const ratio = remaining / lengths[i];
      return {
        x: path[i].x + (path[i + 1].x - path[i].x) * ratio,
        y: path[i].y + (path[i + 1].y - path[i].y) * ratio,
      };
    }
    remaining -= lengths[i];
  }
  return path[0];
}

function extent(values: number[]): number {
  return Math.max(...values) - Math.min(...values);
}

/** Text shown inside a node's container element, plus how it is laid out. */
function nodeTextLayout(node: RoleNode, shape: NodeShape) {
  if (shape === 'table') {
    const text = [node.title, ...tableColumnsOf(node).map(formatTableColumn)].join('\n');
    return { text, fontSize: 14, fontFamily: MONO_FONT, align: 'left', strokeColor: '#1e293b' } as const;
  }
  if (shape === 'code') {
    return { text: codeTextOf(node), fontSize: 13, fontFamily: MONO_FONT, align: 'left', strokeColor: CODE_TEXT } as const;
  }
  const text = node.oneLiner ? `${node.title}\n${node.oneLiner}` : node.title;
  return { text, fontSize: 15, fontFamily: mapFontFamily(node.fontFamily), align: 'center', strokeColor: '#1e293b' } as const;
}

function customDataFor(node: RoleNode, shape: NodeShape): FlowforgeCustomData | null {
  if (shape === 'table') return { shape, title: node.title, tableColumns: tableColumnsOf(node) };
  if (shape === 'code') return { shape, title: node.title, codeLang: node.codeLang ?? null };
  return null;
}

export function buildExcalidrawExport(
  board: { name: string; nodes: RoleNode[]; edges: ConnectionEdge[]; freehandStrokes?: FreehandStroke[] },
  options: ExcalidrawExportOptions = {},
): ExcalidrawFile {
  const ctx: ElementContext = { now: Date.now(), roughness: options.roughness ?? 1 };
  const elements: ExcalidrawElement[] = [];
  const nodeBounds = new Map<string, Box>();
  const boundArrowsByNode = new Map<string, Array<{ id: string; type: 'arrow' }>>();
  const frameOf = containerParentIds(board.nodes, FRAME_SHAPES);

  for (const edge of board.edges) {
    const arr = boundArrowsByNode.get(edge.source) ?? [];
    arr.push({ id: `arrow-${edge.id}`, type: 'arrow' });
    boundArrowsByNode.set(edge.source, arr);

    const arr2 = boundArrowsByNode.get(edge.target) ?? [];
    arr2.push({ id: `arrow-${edge.id}`, type: 'arrow' });
    boundArrowsByNode.set(edge.target, arr2);
  }

  for (const node of board.nodes) {
    const shape = node.shape ?? 'card';
    const meta = NODE_SHAPE_META[shape];
    const w = node.width ?? meta.defaultWidth;
    let h = node.height ?? meta.defaultHeight;

    const color = resolveNodeColor(node.category, node.color);
    const exType = mapShapeToExcalidrawType(shape);
    const arrows = boundArrowsByNode.get(node.id) ?? [];
    const frameId = frameOf.get(node.id) ?? null;
    const locked = Boolean(node.locked);
    const opacity = node.opacity ?? 100;

    if (exType === 'text') {
      const textContent = node.oneLiner ? `${node.title}\n${node.oneLiner}` : node.title;
      nodeBounds.set(node.id, { x: node.position.x, y: node.position.y, w, h });
      elements.push(
        createElement(
          {
            id: node.id,
            type: 'text',
            x: node.position.x,
            y: node.position.y,
            width: w,
            height: h,
            strokeColor: color,
            strokeWidth: node.strokeWidth ?? 1,
            strokeStyle: node.strokeStyle ?? 'solid',
            opacity,
            frameId,
            boundElements: arrows.length > 0 ? arrows : null,
            locked,
            text: textContent,
            originalText: textContent,
            fontSize: 18,
            fontFamily: mapFontFamily(node.fontFamily),
            textAlign: 'left',
            verticalAlign: 'top',
            containerId: null,
            lineHeight: LINE_HEIGHT,
          },
          ctx,
        ),
      );
      continue;
    }

    const isFrame = exType === 'frame';
    const isCode = shape === 'code';
    const layout = nodeTextLayout(node, shape);
    const topAligned = layout.align === 'left';
    if (topAligned) {
      // Tables and code list every line, so the box grows to fit them.
      h = Math.max(h, textHeight(layout.text, layout.fontSize) + 20);
    }
    nodeBounds.set(node.id, { x: node.position.x, y: node.position.y, w, h });

    const textId = `text-${node.id}`;
    const customData = customDataFor(node, shape);
    elements.push(
      createElement(
        {
          id: node.id,
          type: exType,
          x: node.position.x,
          y: node.position.y,
          width: w,
          height: h,
          strokeColor: isCode ? CODE_BORDER : color,
          backgroundColor: isCode ? CODE_BACKGROUND : backgroundFor(node.fillStyle, shape, color),
          fillStyle: node.fillStyle === 'tinted' && !isCode ? 'hachure' : 'solid',
          strokeWidth: Math.max(1, node.strokeWidth ?? 2),
          strokeStyle: node.strokeStyle ?? (isFrame ? 'dashed' : 'solid'),
          opacity,
          frameId,
          roundness: exType === 'rectangle' ? { type: 3 } : null,
          boundElements: isFrame ? null : [{ id: textId, type: 'text' }, ...arrows],
          locked,
          ...(isFrame ? { name: node.title } : {}),
          ...(customData ? { customData: { flowforge: customData } } : {}),
        },
        ctx,
      ),
    );

    if (!isFrame) {
      const height = topAligned ? h - 20 : 28;
      elements.push(
        createElement(
          {
            id: textId,
            type: 'text',
            x: node.position.x + 10,
            y: topAligned ? node.position.y + 10 : node.position.y + h / 2 - 14,
            width: Math.max(40, w - 20),
            height,
            strokeColor: layout.strokeColor,
            opacity,
            frameId,
            locked,
            text: layout.text,
            originalText: layout.text,
            fontSize: layout.fontSize,
            fontFamily: layout.fontFamily,
            textAlign: layout.align,
            verticalAlign: topAligned ? 'top' : 'middle',
            containerId: node.id,
            lineHeight: LINE_HEIGHT,
          },
          ctx,
        ),
      );
    }
  }

  for (const edge of board.edges) {
    const src = nodeBounds.get(edge.source);
    const tgt = nodeBounds.get(edge.target);
    if (!src || !tgt) continue;

    const routing = edge.routing ?? options.defaultRouting;
    const path =
      edge.source === edge.target
        ? selfLoopPolyline(
            computeSelfLoop(
              { x: src.x, y: src.y, width: src.w, height: src.h },
              selfLoopSide(edge.sourceAnchor, edge.targetAnchor),
            ),
          )
        : arrowPath(src, tgt, edge.waypoints ?? [], routing);
    const start = path[0];
    const points = path.map((point): [number, number] => [point.x - start.x, point.y - start.y]);
    const arrowId = `arrow-${edge.id}`;
    const labelText = edge.label || edge.whatFlows;
    const labelId = `arrow-label-${edge.id}`;
    const color = resolveEdgeColor(edge.type, edge.color);
    const curved = routing === undefined || routing === 'bezier';

    elements.push(
      createElement(
        {
          id: arrowId,
          type: 'arrow',
          x: start.x,
          y: start.y,
          width: extent(points.map(([x]) => x)),
          height: extent(points.map(([, y]) => y)),
          strokeColor: color,
          strokeWidth: 2,
          strokeStyle: excalidrawStrokeFor(edge.style),
          roundness: curved ? { type: 2 } : null,
          boundElements: labelText ? [{ id: labelId, type: 'text' }] : null,
          points,
          startBinding: { elementId: edge.source, focus: 0, gap: 6 },
          endBinding: { elementId: edge.target, focus: 0, gap: 6 },
          startArrowhead: edge.direction === 'two-way' ? 'arrow' : null,
          endArrowhead: 'arrow',
        },
        ctx,
      ),
    );

    if (labelText) {
      const mid = midpointOf(path);
      elements.push(
        createElement(
          {
            id: labelId,
            type: 'text',
            x: mid.x - 40,
            y: mid.y - 10,
            width: 80,
            height: 20,
            strokeColor: color,
            text: labelText,
            originalText: labelText,
            fontSize: 13,
            fontFamily: 2,
            textAlign: 'center',
            verticalAlign: 'middle',
            containerId: arrowId,
            lineHeight: 1.2,
          },
          ctx,
        ),
      );
    }
  }

  for (const stroke of board.freehandStrokes ?? []) {
    const [originX, originY] = stroke.points[0];
    const points = stroke.points.map(([x, y]): [number, number] => [x - originX, y - originY]);
    elements.push(
      createElement(
        {
          id: `stroke-${stroke.id}`,
          type: 'freedraw',
          x: originX,
          y: originY,
          width: extent(points.map(([x]) => x)),
          height: extent(points.map(([, y]) => y)),
          strokeColor: stroke.color,
          strokeWidth: stroke.width,
          opacity: strokeOpacityPercent(stroke),
          points,
          pressures: [],
          simulatePressure: true,
          lastCommittedPoint: null,
          ...(stroke.highlighter ? { customData: { flowforge: { highlighter: true } } } : {}),
        },
        ctx,
      ),
    );
  }

  return {
    type: 'excalidraw',
    version: 2,
    source: 'https://flowforge.app',
    elements,
    appState: {
      gridSize: 16,
      viewBackgroundColor: options.backgroundColor ?? '#f8fafc',
    },
    files: {},
  };
}

function normalizeHex(color: unknown): string | null {
  if (typeof color !== 'string') return null;
  if (/^#[0-9a-fA-F]{6}$/.test(color)) return color;
  if (/^#[0-9a-fA-F]{3}$/.test(color)) {
    return `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}`;
  }
  return null;
}

function finiteOr(value: unknown, fallback: number): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function flowforgeDataOf(el: Record<string, unknown>): FlowforgeCustomData | null {
  const customData = el.customData as { flowforge?: unknown } | null | undefined;
  const data = customData?.flowforge;
  return typeof data === 'object' && data !== null ? (data as FlowforgeCustomData) : null;
}

/** Table / code fields stored by FlowForge's own export, restored on import. */
function restoredNodeFields(
  data: FlowforgeCustomData | null,
  rawText: string,
): Partial<NonNullable<CreateBoardInput['nodes']>[number]> {
  if (data?.shape !== 'table' && data?.shape !== 'code') return {};
  const title = typeof data.title === 'string' && data.title.trim() ? { title: data.title.slice(0, 200) } : {};
  if (data.shape === 'table') {
    const columns = TableColumnSchema.array().max(60).safeParse(data.tableColumns);
    return { shape: 'table', ...title, oneLiner: '', ...(columns.success ? { tableColumns: columns.data } : {}) };
  }
  const codeLang = typeof data.codeLang === 'string' ? data.codeLang.slice(0, 32) : null;
  return { shape: 'code', ...title, oneLiner: '', codeLang, description: rawText.slice(0, 20_000) };
}

function isPointTuple(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    Number.isFinite(value[0]) &&
    Number.isFinite(value[1])
  );
}

function strokeFromFreedraw(el: Record<string, unknown>, id: string): FreehandStroke | null {
  if (!Array.isArray(el.points)) return null;
  const originX = finiteOr(el.x, 0);
  const originY = finiteOr(el.y, 0);
  const points = el.points
    .filter(isPointTuple)
    .slice(0, MAX_STROKE_POINTS)
    .map(([x, y]): [number, number] => [originX + x, originY + y]);
  if (points.length === 0) return null;
  // A single tap leaves a dot, as on the canvas.
  if (points.length === 1) points.push([points[0][0] + 0.1, points[0][1]]);
  return {
    id,
    color: normalizeHex(el.strokeColor) ?? '#1e293b',
    width: clamp(finiteOr(el.strokeWidth, 2), 1, 40),
    opacity: clamp(finiteOr(el.opacity, 100) / 100, 0.05, 1),
    highlighter: flowforgeDataOf(el)?.highlighter === true,
    points,
  };
}

export function isExcalidrawFile(raw: unknown): boolean {
  return (
    typeof raw === 'object' &&
    raw !== null &&
    (raw as { type?: unknown }).type === 'excalidraw' &&
    Array.isArray((raw as { elements?: unknown }).elements)
  );
}

export function parseExcalidrawFile(text: string, fallbackName = 'Imported Excalidraw'): CreateBoardInput {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This Excalidraw file is not valid JSON.');
  }
  if (!isExcalidrawFile(raw)) {
    throw new Error('This file is not a valid .excalidraw document.');
  }

  const file = raw as { elements: Array<Record<string, unknown>> };
  const live = file.elements.filter((el) => !el.isDeleted);
  const textByContainer = new Map<string, string>();

  for (const el of live) {
    if (el.type === 'text' && typeof el.containerId === 'string' && typeof el.text === 'string') {
      textByContainer.set(el.containerId, el.text);
    }
  }

  const nodes: NonNullable<CreateBoardInput['nodes']> = [];
  const nodeIdSet = new Set<string>();
  const freehandStrokes: FreehandStroke[] = [];

  for (const el of live) {
    const type = el.type;
    const id = typeof el.id === 'string' ? el.id : '';
    if (!id) continue;

    if (type === 'freedraw') {
      const stroke = freehandStrokes.length < MAX_IMPORT_STROKES ? strokeFromFreedraw(el, id) : null;
      if (stroke) freehandStrokes.push(stroke);
      continue;
    }

    if (
      type === 'rectangle' ||
      type === 'diamond' ||
      type === 'ellipse' ||
      type === 'frame' ||
      (type === 'text' && !el.containerId)
    ) {
      const shape: NodeShape = IMPORT_SHAPES[type] ?? 'rectangle';

      let rawText = textByContainer.get(id) ?? 'Box';
      if (type === 'frame') {
        rawText = String(el.name ?? 'Frame');
      } else if (type === 'text') {
        rawText = String(el.text ?? 'Text');
      }
      const [firstLine, ...restLines] = rawText.split(/\r?\n/);
      const restored = restoredNodeFields(flowforgeDataOf(el), rawText);

      nodes.push({
        id,
        title: (firstLine || 'Node').slice(0, 200),
        oneLiner: restLines.join(' ').slice(0, 200),
        category: shape === 'frame' ? 'cloud' : 'custom',
        shape,
        color: normalizeHex(el.strokeColor),
        icon: shape === 'frame' ? 'sd:cloud-vpc' : 'Box',
        position: {
          x: Math.round(Number(el.x ?? 0)),
          y: Math.round(Number(el.y ?? 0)),
        },
        width: Math.max(80, Math.min(4000, Math.round(Number(el.width ?? 180)))),
        height: Math.max(44, Math.min(4000, Math.round(Number(el.height ?? 90)))),
        fillStyle: el.backgroundColor === 'transparent' ? 'outline' : 'tinted',
        strokeStyle:
          el.strokeStyle === 'dashed' || el.strokeStyle === 'dotted' ? el.strokeStyle : 'solid',
        strokeWidth: Math.max(1, Math.min(6, Math.round(Number(el.strokeWidth ?? 2)))),
        opacity: Math.max(10, Math.min(100, Math.round(Number(el.opacity ?? 100)))),
        fontFamily: IMPORT_FONTS[Number(el.fontFamily)] ?? 'sans',
        zIndex: shape === 'frame' ? -10 : 0,
        locked: Boolean(el.locked),
        ...restored,
      });
      nodeIdSet.add(id);
    }
  }

  const edges: NonNullable<CreateBoardInput['edges']> = [];
  for (const el of live) {
    if (el.type !== 'arrow' && el.type !== 'line') continue;
    const startBinding = el.startBinding as { elementId?: string } | null | undefined;
    const endBinding = el.endBinding as { elementId?: string } | null | undefined;
    const source = startBinding?.elementId;
    const target = endBinding?.elementId;
    if (!source || !target || source === target || !nodeIdSet.has(source) || !nodeIdSet.has(target)) {
      continue;
    }
    const id = typeof el.id === 'string' ? el.id : undefined;
    const label = id ? (textByContainer.get(id) ?? '') : '';
    edges.push({
      id,
      source,
      target,
      label: label.slice(0, 200),
      whatFlows: label.slice(0, 200),
      type: 'custom',
      direction: el.startArrowhead ? 'two-way' : 'one-way',
      style: el.strokeStyle === 'dotted' || el.strokeStyle === 'dashed' ? el.strokeStyle : 'solid',
      color: normalizeHex(el.strokeColor),
    });
  }

  return {
    name: fallbackName,
    description: `Imported from Excalidraw (${nodes.length} elements, ${edges.length} connections).`,
    nodes,
    edges,
    ...(freehandStrokes.length > 0 ? { freehandStrokes } : {}),
  };
}
