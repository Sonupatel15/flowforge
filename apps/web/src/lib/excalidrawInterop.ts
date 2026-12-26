import {
  type ConnectionEdge,
  type CreateBoardInput,
  NODE_SHAPE_META,
  type NodeShape,
  resolveEdgeColor,
  resolveNodeColor,
  type RoleNode,
} from '@flowforge/shared';

interface ExcalidrawElement {
  id: string;
  type: 'rectangle' | 'diamond' | 'ellipse' | 'text' | 'arrow' | 'frame';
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
  // Text-specific
  text?: string;
  fontSize?: number;
  fontFamily?: number;
  textAlign?: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'middle';
  containerId?: string | null;
  originalText?: string;
  lineHeight?: number;
  // Arrow-specific
  points?: Array<[number, number]>;
  startBinding?: { elementId: string; focus: number; gap: number } | null;
  endBinding?: { elementId: string; focus: number; gap: number } | null;
  startArrowhead?: 'arrow' | null;
  endArrowhead?: 'arrow' | null;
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

const IMPORT_SHAPES: Record<string, NodeShape> = {
  diamond: 'diamond',
  ellipse: 'circle',
  frame: 'frame',
  text: 'text',
};

const IMPORT_FONTS: Record<number, 'hand' | 'mono'> = { 1: 'hand', 3: 'mono' };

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
  if (font === 'mono') return 3; // Cascadia / Mono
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

export function buildExcalidrawExport(
  board: { name: string; nodes: RoleNode[]; edges: ConnectionEdge[] },
  options: { roughness?: number; backgroundColor?: string } = {},
): ExcalidrawFile {
  const now = Date.now();
  const roughness = options.roughness ?? 1;
  const elements: ExcalidrawElement[] = [];
  const nodeBounds = new Map<string, { x: number; y: number; w: number; h: number }>();
  const boundArrowsByNode = new Map<string, Array<{ id: string; type: 'arrow' }>>();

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
    const h = node.height ?? meta.defaultHeight;
    nodeBounds.set(node.id, { x: node.position.x, y: node.position.y, w, h });

    const color = resolveNodeColor(node.category, node.color);
    const exType = mapShapeToExcalidrawType(shape);
    const textContent = node.oneLiner ? `${node.title}\n${node.oneLiner}` : node.title;
    const arrows = boundArrowsByNode.get(node.id) ?? [];

    if (exType === 'text') {
      elements.push({
        id: node.id,
        type: 'text',
        x: node.position.x,
        y: node.position.y,
        width: w,
        height: h,
        angle: 0,
        strokeColor: color,
        backgroundColor: 'transparent',
        fillStyle: 'solid',
        strokeWidth: node.strokeWidth ?? 1,
        strokeStyle: node.strokeStyle ?? 'solid',
        roughness,
        opacity: node.opacity ?? 100,
        groupIds: [],
        frameId: null,
        roundness: null,
        seed: hashSeed(node.id),
        version: 1,
        versionNonce: hashSeed(`${node.id}-v`),
        isDeleted: false,
        boundElements: arrows.length > 0 ? arrows : null,
        updated: now,
        link: null,
        locked: Boolean(node.locked),
        text: textContent,
        originalText: textContent,
        fontSize: 18,
        fontFamily: mapFontFamily(node.fontFamily),
        textAlign: 'left',
        verticalAlign: 'top',
        containerId: null,
        lineHeight: 1.25,
      });
      continue;
    }

    const textId = `text-${node.id}`;
    const isFrame = exType === 'frame';
    elements.push({
      id: node.id,
      type: exType,
      x: node.position.x,
      y: node.position.y,
      width: w,
      height: h,
      angle: 0,
      strokeColor: color,
      backgroundColor: backgroundFor(node.fillStyle, shape, color),
      fillStyle: node.fillStyle === 'tinted' ? 'hachure' : 'solid',
      strokeWidth: Math.max(1, node.strokeWidth ?? 2),
      strokeStyle: node.strokeStyle ?? (isFrame ? 'dashed' : 'solid'),
      roughness,
      opacity: node.opacity ?? 100,
      groupIds: [],
      frameId: null,
      roundness: exType === 'rectangle' ? { type: 3 } : null,
      seed: hashSeed(node.id),
      version: 1,
      versionNonce: hashSeed(`${node.id}-v`),
      isDeleted: false,
      boundElements: isFrame ? null : [{ id: textId, type: 'text' }, ...arrows],
      updated: now,
      link: null,
      locked: Boolean(node.locked),
      ...(isFrame ? { name: node.title } : {}),
    });

    if (!isFrame) {
      elements.push({
        id: textId,
        type: 'text',
        x: node.position.x + 10,
        y: node.position.y + h / 2 - 14,
        width: Math.max(40, w - 20),
        height: 28,
        angle: 0,
        strokeColor: '#1e293b',
        backgroundColor: 'transparent',
        fillStyle: 'solid',
        strokeWidth: 1,
        strokeStyle: 'solid',
        roughness,
        opacity: node.opacity ?? 100,
        groupIds: [],
        frameId: null,
        roundness: null,
        seed: hashSeed(textId),
        version: 1,
        versionNonce: hashSeed(`${textId}-v`),
        isDeleted: false,
        boundElements: null,
        updated: now,
        link: null,
        locked: Boolean(node.locked),
        text: textContent,
        originalText: textContent,
        fontSize: 15,
        fontFamily: mapFontFamily(node.fontFamily),
        textAlign: 'center',
        verticalAlign: 'middle',
        containerId: node.id,
        lineHeight: 1.25,
      });
    }
  }

  for (const edge of board.edges) {
    const src = nodeBounds.get(edge.source);
    const tgt = nodeBounds.get(edge.target);
    if (!src || !tgt) continue;

    const sx = src.x + src.w / 2;
    const sy = src.y + src.h / 2;
    const tx = tgt.x + tgt.w / 2;
    const ty = tgt.y + tgt.h / 2;
    const dx = tx - sx;
    const dy = ty - sy;
    const arrowId = `arrow-${edge.id}`;
    const labelText = edge.label || edge.whatFlows;
    const labelId = `arrow-label-${edge.id}`;
    const color = resolveEdgeColor(edge.type, edge.color);

    elements.push({
      id: arrowId,
      type: 'arrow',
      x: sx,
      y: sy,
      width: Math.abs(dx),
      height: Math.abs(dy),
      angle: 0,
      strokeColor: color,
      backgroundColor: 'transparent',
      fillStyle: 'solid',
      strokeWidth: 2,
      strokeStyle: excalidrawStrokeFor(edge.style),
      roughness,
      opacity: 100,
      groupIds: [],
      frameId: null,
      roundness: { type: 2 },
      seed: hashSeed(arrowId),
      version: 1,
      versionNonce: hashSeed(`${arrowId}-v`),
      isDeleted: false,
      boundElements: labelText ? [{ id: labelId, type: 'text' }] : null,
      updated: now,
      link: null,
      locked: false,
      points: [
        [0, 0],
        [dx, dy],
      ],
      startBinding: { elementId: edge.source, focus: 0, gap: 6 },
      endBinding: { elementId: edge.target, focus: 0, gap: 6 },
      startArrowhead: edge.direction === 'two-way' ? 'arrow' : null,
      endArrowhead: 'arrow',
    });

    if (labelText) {
      elements.push({
        id: labelId,
        type: 'text',
        x: sx + dx / 2 - 40,
        y: sy + dy / 2 - 10,
        width: 80,
        height: 20,
        angle: 0,
        strokeColor: color,
        backgroundColor: 'transparent',
        fillStyle: 'solid',
        strokeWidth: 1,
        strokeStyle: 'solid',
        roughness,
        opacity: 100,
        groupIds: [],
        frameId: null,
        roundness: null,
        seed: hashSeed(labelId),
        version: 1,
        versionNonce: hashSeed(`${labelId}-v`),
        isDeleted: false,
        boundElements: null,
        updated: now,
        link: null,
        locked: false,
        text: labelText,
        originalText: labelText,
        fontSize: 13,
        fontFamily: 2,
        textAlign: 'center',
        verticalAlign: 'middle',
        containerId: arrowId,
        lineHeight: 1.2,
      });
    }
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

  for (const el of live) {
    const type = el.type;
    const id = typeof el.id === 'string' ? el.id : '';
    if (!id) continue;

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
  };
}
