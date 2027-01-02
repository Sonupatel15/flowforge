import { getViewportForBounds, useReactFlow, type Viewport } from '@xyflow/react';
import { type MutableRefObject, type RefObject, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { renderedSizeOf } from '@/lib/actions';
import { carriedNodeIds } from '@/lib/containers';
import { downloadDataUrl } from '@/lib/download';
import { DEFAULT_NODE_SIZE, type NodeSize } from '@/lib/layout';
import { slugify } from '@/lib/utils';
import {
  type CapturedImage,
  type ExportBackground,
  type ImageFormat,
  type PngExportOptions,
  registerViewCommands,
  resolveExportBackground,
} from '@/lib/viewCommands';
import { useGraphStore } from '@/store/graphStore';
import { type CanvasBackground, useUiStore } from '@/store/uiStore';

import { CANVAS_MAX_ZOOM, CANVAS_MIN_ZOOM } from './canvasZoom';
import type { ConnectionFlowEdge, RoleFlowNode } from './flowTypes';

export const SNAP_GRID: [number, number] = [16, 16];
const NEW_NODE_JITTER = 60;
const PRESENTATION_CAPTION_HEIGHT = 260;
const FOCUS_MIN_ZOOM = 0.3;
const FOCUS_MAX_ZOOM = 1.3;

/** Editor chrome that never belongs in an exported image. */
const EXPORT_EXCLUDED_CLASSES = [
  'react-flow__minimap',
  'react-flow__controls',
  'react-flow__panel',
  'react-flow__handle',
  'react-flow__resize-control',
  'react-flow__selection',
  'react-flow__nodesselection',
];

interface ExportFilterOptions {
  showBadges: boolean;
  /** For selection exports: the only nodes / connections to keep. */
  nodeIds: Set<string> | null;
  edgeIds: Set<string> | null;
  /** Keep the version-compare overlay (diff image export). */
  includeDiffOverlay: boolean;
}

function isExportableElement(element: HTMLElement, options: ExportFilterOptions): boolean {
  const classList = element.classList;
  if (!classList) {
    return true;
  }
  if (EXPORT_EXCLUDED_CLASSES.some((className) => classList.contains(className))) {
    return false;
  }
  // The background pattern is painted onto the image itself (see backgroundPatternStyle).
  if (classList.contains('react-flow__background')) {
    return false;
  }
  const data = element.dataset ?? {};
  if (data.exportRole === 'diff') {
    return options.includeDiffOverlay;
  }
  if (data.exportIgnore === 'true') {
    return false;
  }
  if (!options.showBadges && data.exportRole === 'lint') {
    return false;
  }
  if (options.nodeIds && classList.contains('react-flow__node')) {
    return options.nodeIds.has(data.id ?? '');
  }
  if (options.edgeIds) {
    if (classList.contains('react-flow__edge')) {
      return options.edgeIds.has(data.id ?? '');
    }
    if (data.edgeLabel) {
      return options.edgeIds.has(data.edgeLabel);
    }
  }
  return true;
}

/** Browsers refuse canvases past these sizes (they come out blank), so big exports scale down. */
const MAX_CANVAS_SIDE = 16384;
const MAX_CANVAS_AREA = 120_000_000;
const DEFAULT_EXPORT_PADDING = 48;
/** Last camera per sheet, so switching tabs and back keeps zoom and scroll. */
const viewportMemory = new Map<string, Viewport>();

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/** CSS that draws the dot / line pattern, `cell` pixels apart, starting at `offsetX`, `offsetY`. */
function backgroundPatternStyle(
  pattern: ExportBackground,
  color: string,
  cell: number,
  offsetX: number,
  offsetY: number,
): Partial<CSSStyleDeclaration> {
  if (pattern === 'plain') return {};
  const mod = (value: number): number => ((value % cell) + cell) % cell;
  return {
    backgroundImage:
      pattern === 'grid'
        ? `linear-gradient(${color} 1px, transparent 1px), linear-gradient(90deg, ${color} 1px, transparent 1px)`
        : `radial-gradient(${color} 1.2px, transparent 1.2px)`,
    backgroundSize: `${cell}px ${cell}px`,
    backgroundPosition: `${mod(offsetX)}px ${mod(offsetY)}px`,
  };
}

/** Pixel ratio no larger than the browser can render for an image of `width` × `height`. */
function safePixelRatio(width: number, height: number, requested: number): number {
  const bySide = MAX_CANVAS_SIDE / Math.max(width, height, 1);
  const byArea = Math.sqrt(MAX_CANVAS_AREA / Math.max(width * height, 1));
  return Math.max(0.25, Math.min(requested, bySide, byArea));
}

interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

function unionBounds(a: Bounds | null, b: Bounds): Bounds {
  if (!a) return b;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

interface CanvasViewCommands {
  /** True while a diagram export needs the freehand strokes rendered for capture. */
  exportingStrokes: boolean;
  /** Last pointer position over the canvas, in flow coordinates. */
  pointerRef: MutableRefObject<{ x: number; y: number } | null>;
}

/**
 * Registers the 2D canvas view commands (fit, focus, zoom, viewport, new-node position and image
 * capture / export) used by the toolbar, search, presentation and export dialogs.
 */
export function useCanvasViewCommands(
  wrapperRef: RefObject<HTMLDivElement | null>,
  canvasBackground: CanvasBackground,
): CanvasViewCommands {
  const reactFlow = useReactFlow<RoleFlowNode, ConnectionFlowEdge>();
  const [exportingStrokes, setExportingStrokes] = useState(false);
  const pointerRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    function exportFilename(extension: string): string {
      return `${slugify(useGraphStore.getState().boardName)}-2d.${extension}`;
    }
    function flowElement(): HTMLElement {
      const element = wrapperRef.current?.querySelector<HTMLElement>('.react-flow');
      if (!element) {
        throw new Error('The canvas is not ready yet.');
      }
      return element;
    }

    /** Nodes (and the connections between them) an export with these options covers. */
    function exportItems(opts: PngExportOptions | undefined): {
      nodeIds: Set<string> | null;
      edgeIds: Set<string> | null;
    } {
      if (opts?.scope !== 'selection') {
        return { nodeIds: null, edgeIds: null };
      }
      const graph = useGraphStore.getState();
      const picked = opts.nodeIds ?? graph.selection.nodeIds;
      // A selected frame or lane brings the items inside it.
      const ids = new Set([...picked, ...carriedNodeIds(picked, graph.nodes, renderedSizeOf())]);
      const edgeIds = new Set(
        graph.edges
          .filter((edge) => ids.has(edge.source) && ids.has(edge.target))
          .map((edge) => edge.id),
      );
      return { nodeIds: ids, edgeIds };
    }

    /** Diagram area (flow coordinates) an export covers, before padding; null when empty. */
    function contentBounds(opts: PngExportOptions | undefined): Bounds | null {
      const { nodeIds } = exportItems(opts);
      const nodes = reactFlow
        .getNodes()
        .filter((node) => !node.hidden && (!nodeIds || nodeIds.has(node.id)));
      let bounds: Bounds | null = nodes.length > 0 ? reactFlow.getNodesBounds(nodes) : null;
      if (!nodeIds) {
        const graph = useGraphStore.getState();
        for (const stroke of graph.freehandStrokes) {
          const xs = stroke.points.map((point) => point[0]);
          const ys = stroke.points.map((point) => point[1]);
          const half = stroke.width / 2;
          bounds = unionBounds(bounds, {
            x: Math.min(...xs) - half,
            y: Math.min(...ys) - half,
            width: Math.max(...xs) - Math.min(...xs) + stroke.width,
            height: Math.max(...ys) - Math.min(...ys) + stroke.width,
          });
        }
        for (const edge of graph.edges) {
          for (const point of [edge.controlPoint, ...(edge.waypoints ?? [])]) {
            if (point)
              bounds = unionBounds(bounds, {
                x: point.x - 60,
                y: point.y - 20,
                width: 120,
                height: 40,
              });
          }
        }
      }
      return bounds;
    }

    function measureCapture(opts?: PngExportOptions): { width: number; height: number } | null {
      if (opts?.scope === 'viewport') {
        const rect = wrapperRef.current?.querySelector('.react-flow')?.getBoundingClientRect();
        return rect ? { width: Math.round(rect.width), height: Math.round(rect.height) } : null;
      }
      const bounds = contentBounds(opts);
      if (!bounds) return null;
      const padding = opts?.padding ?? DEFAULT_EXPORT_PADDING;
      return {
        width: Math.ceil(bounds.width + padding * 2),
        height: Math.ceil(bounds.height + padding * 2),
      };
    }

    /**
     * Puts the editor in clean export mode (no handles, selection rings, editor-only buttons;
     * optional theme override), runs `task`, and restores everything — selection and camera are
     * never touched.
     */
    async function withCleanExportMode<T>(
      opts: PngExportOptions | undefined,
      needsStrokes: boolean,
      task: () => Promise<T>,
    ): Promise<T> {
      const wrapper = wrapperRef.current;
      if (!wrapper) {
        throw new Error('The canvas is not ready yet.');
      }
      const appIsDark = document.documentElement.classList.contains('dark');
      const classes = ['flowforge-exporting'];
      if (!opts?.showBadges) classes.push('flowforge-export-no-badges');
      if (opts?.theme === 'dark' && !appIsDark) classes.push('dark');
      if (opts?.theme === 'light' && appIsDark) classes.push('flowforge-theme-light');
      wrapper.classList.add(...classes);
      if (needsStrokes) setExportingStrokes(true);
      try {
        // Two frames: one for React to render, one for the browser to apply the styles.
        await nextFrame();
        await nextFrame();
        return await task();
      } finally {
        wrapper.classList.remove(...classes);
        if (needsStrokes) setExportingStrokes(false);
      }
    }

    async function captureImage(
      format: ImageFormat,
      opts?: PngExportOptions,
    ): Promise<CapturedImage> {
      const htmlToImage = await import('html-to-image');
      const scope = opts?.scope ?? 'diagram';
      const { nodeIds, edgeIds } = exportItems(opts);
      if (scope === 'selection' && (!nodeIds || nodeIds.size === 0)) {
        throw new Error('Select one or more items to export the selection.');
      }
      const filterOptions: ExportFilterOptions = {
        showBadges: Boolean(opts?.showBadges),
        nodeIds,
        edgeIds,
        includeDiffOverlay: Boolean(opts?.includeDiffOverlay),
      };
      return withCleanExportMode(opts, scope === 'diagram', async () => {
        const wrapper = wrapperRef.current as HTMLDivElement;
        const canvasColor = `hsl(${getComputedStyle(wrapper).getPropertyValue('--canvas').trim()})`;
        // JPEG has no transparency.
        const transparent = Boolean(opts?.transparent) && format !== 'jpeg';
        const backgroundColor = transparent ? undefined : canvasColor;
        const requestedScale = opts?.scale ?? 3;

        const pattern = resolveExportBackground(opts, canvasBackground);
        const patternColor = `hsl(${getComputedStyle(wrapper).getPropertyValue('--border').trim()})`;

        let element: HTMLElement;
        let width: number;
        let height: number;
        let style: Partial<CSSStyleDeclaration> | undefined;
        if (scope === 'viewport') {
          element = flowElement();
          const rect = element.getBoundingClientRect();
          width = Math.round(rect.width);
          height = Math.round(rect.height);
          const camera = reactFlow.getViewport();
          style = backgroundPatternStyle(
            pattern,
            patternColor,
            SNAP_GRID[0] * camera.zoom,
            camera.x,
            camera.y,
          );
        } else {
          const bounds = contentBounds(opts);
          if (!bounds) {
            throw new Error('There is nothing on this sheet to export yet.');
          }
          const padding = opts?.padding ?? DEFAULT_EXPORT_PADDING;
          element = flowElement().querySelector<HTMLElement>(
            '.react-flow__viewport',
          ) as HTMLElement;
          width = Math.ceil(bounds.width + padding * 2);
          height = Math.ceil(bounds.height + padding * 2);
          const offsetX = Math.round(padding - bounds.x);
          const offsetY = Math.round(padding - bounds.y);
          style = {
            width: `${width}px`,
            height: `${height}px`,
            transform: `translate(${offsetX}px, ${offsetY}px) scale(1)`,
            ...backgroundPatternStyle(pattern, patternColor, SNAP_GRID[0], offsetX, offsetY),
          };
        }
        const pixelRatio = safePixelRatio(width, height, requestedScale);
        const options = {
          backgroundColor,
          width,
          height,
          pixelRatio,
          style,
          filter: (node: HTMLElement) => isExportableElement(node, filterOptions),
        };
        let dataUrl: string;
        if (format === 'svg') {
          dataUrl = await htmlToImage.toSvg(element, options);
        } else if (format === 'jpeg') {
          dataUrl = await htmlToImage.toJpeg(element, { ...options, quality: 0.92 });
        } else if (format === 'webp') {
          const canvas = await htmlToImage.toCanvas(element, options);
          dataUrl = canvas.toDataURL('image/webp', 0.92);
        } else {
          dataUrl = await htmlToImage.toPng(element, options);
        }
        const outputScale = format === 'svg' ? 1 : pixelRatio;
        return {
          dataUrl,
          width: Math.round(width * outputScale),
          height: Math.round(height * outputScale),
          downscaled: pixelRatio < requestedScale - 1e-6,
        };
      });
    }

    return registerViewCommands({
      fitView: () => {
        void reactFlow.fitView({ padding: 0.2, duration: 500 });
      },
      focusNodes: (nodeIds) => {
        const bounds = wrapperRef.current?.getBoundingClientRect();
        if (nodeIds.length === 0 || !bounds) {
          return;
        }
        // While presenting, keep the focused roles above the caption card.
        const reservedBottom = useUiStore.getState().presentation ? PRESENTATION_CAPTION_HEIGHT : 0;
        const viewport = getViewportForBounds(
          reactFlow.getNodesBounds(nodeIds),
          bounds.width,
          Math.max(bounds.height - reservedBottom, 200),
          FOCUS_MIN_ZOOM,
          FOCUS_MAX_ZOOM,
          nodeIds.length === 1 ? 0.6 : 0.3,
        );
        void reactFlow.setViewport(viewport, { duration: 700 });
      },
      getNewNodePosition: () => {
        const bounds = wrapperRef.current?.getBoundingClientRect();
        if (!bounds) {
          return { x: 0, y: 0 };
        }
        const center = reactFlow.screenToFlowPosition({
          x: bounds.left + bounds.width / 2,
          y: bounds.top + bounds.height / 2,
        });
        const jitter = (): number => Math.round((Math.random() - 0.5) * NEW_NODE_JITTER);
        return {
          x: Math.round(center.x - DEFAULT_NODE_SIZE.width / 2 + jitter()),
          y: Math.round(center.y - DEFAULT_NODE_SIZE.height / 2 + jitter()),
        };
      },
      getNodeSizes: () => {
        const sizes = new Map<string, NodeSize>();
        for (const node of reactFlow.getNodes()) {
          if (node.measured?.width && node.measured.height) {
            sizes.set(node.id, { width: node.measured.width, height: node.measured.height });
          }
        }
        return sizes;
      },
      exportPng: async (opts) => {
        const image = await captureImage('png', opts);
        downloadDataUrl(image.dataUrl, exportFilename('png'));
        toast.success(`Exported PNG (${image.width} × ${image.height} px)`);
      },
      capturePngDataUrl: async (opts) => {
        try {
          return (await captureImage('png', opts ?? { scope: 'diagram' })).dataUrl;
        } catch {
          return null;
        }
      },
      captureImage,
      measureCapture,
      getViewport: () => reactFlow.getViewport(),
      setViewport: (viewport) => {
        void reactFlow.setViewport(viewport, { duration: 300 });
      },
      centerOn: (position) => {
        void reactFlow.setCenter(position.x, position.y, {
          zoom: Math.max(1, reactFlow.getViewport().zoom),
          duration: 400,
        });
      },
      zoomTo: (zoom) => {
        void reactFlow.zoomTo(Math.min(CANVAS_MAX_ZOOM, Math.max(CANVAS_MIN_ZOOM, zoom)), {
          duration: 200,
        });
      },
      zoomBy: (factor) => {
        const current = reactFlow.getViewport().zoom;
        void reactFlow.zoomTo(
          Math.min(CANVAS_MAX_ZOOM, Math.max(CANVAS_MIN_ZOOM, current * factor)),
          { duration: 150 },
        );
      },
      getPointerPosition: () => pointerRef.current,
      exportSvg: async (opts) => {
        const image = await captureImage('svg', opts);
        downloadDataUrl(image.dataUrl, exportFilename('svg'));
        toast.success('Exported vector SVG');
      },
    });
  }, [reactFlow, canvasBackground, wrapperRef]);

  return { exportingStrokes, pointerRef };
}

/**
 * The camera this sheet had when the editor was last closed (null the first time, so the view
 * fits the diagram); the current camera is remembered again on unmount.
 */
export function useRememberedViewport(): Viewport | null {
  const reactFlow = useReactFlow();
  useEffect(() => {
    const boardId = useGraphStore.getState().boardId;
    return () => {
      if (boardId) {
        viewportMemory.set(boardId, reactFlow.getViewport());
      }
    };
  }, [reactFlow]);
  const [savedViewport] = useState(() => {
    const boardId = useGraphStore.getState().boardId;
    return boardId ? (viewportMemory.get(boardId) ?? null) : null;
  });
  return savedViewport;
}
