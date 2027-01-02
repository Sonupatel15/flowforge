import type { Position } from '@flowforge/shared';

import type { CanvasBackground } from '@/store/uiStore';

import type { NodeSize } from './layout';

export interface CameraViewport {
  x: number;
  y: number;
  zoom: number;
}

/** What an image export covers: the whole diagram, what is on screen, or the selected items. */
export type CaptureScope = 'diagram' | 'viewport' | 'selection';
export type ImageFormat = 'png' | 'svg' | 'jpeg' | 'webp';
/** Theme the image is rendered in; `current` follows the app. */
export type ExportTheme = 'current' | 'light' | 'dark';
/** Pattern behind the diagram in an image: none, the dot grid, or grid lines. */
export type ExportBackground = 'plain' | 'dots' | 'grid';
export const EXPORT_BACKGROUNDS: readonly ExportBackground[] = ['plain', 'dots', 'grid'];
export const EXPORT_BACKGROUND_LABELS: Record<ExportBackground, string> = {
  plain: 'No dots',
  dots: 'Dots',
  grid: 'Grid',
};

export interface PngExportOptions {
  scale?: number;
  transparent?: boolean;
  /** Default `diagram` (full canvas, independent of zoom and scroll). */
  scope?: CaptureScope;
  /** Margin around the diagram / selection, in canvas pixels. Default 48. */
  padding?: number;
  /** Include the canvas's own dot / line grid. Default false. Ignored when `background` is set. */
  showGrid?: boolean;
  /** Pattern behind the diagram, independent of the canvas setting. Default: see `showGrid`. */
  background?: ExportBackground;
  /** Include reviewer-comment and health-warning badges. Default false. */
  showBadges?: boolean;
  theme?: ExportTheme;
  /** Explicit items for `selection` scope (e.g. a frame and its contents); defaults to the selection. */
  nodeIds?: string[];
  /** Store the sheet as editable FlowForge JSON inside the PNG / SVG file. */
  embedScene?: boolean;
  /** Keep the version-compare overlay in the picture (Version History → Export diff image). */
  includeDiffOverlay?: boolean;
}

export interface CapturedImage {
  dataUrl: string;
  /** Output size in pixels (after scaling). */
  width: number;
  height: number;
  /** True when the requested scale was lowered to stay inside the browser's canvas limits. */
  downscaled: boolean;
}

/**
 * Commands that depend on whichever view (2D or 3D) is currently mounted.
 * The active view registers its implementation; toolbars and shortcuts call these.
 */
export interface ViewCommands {
  fitView: () => void;
  focusNodes: (nodeIds: string[]) => void;
  /** Where a new node should be placed (2D flow coordinates). */
  getNewNodePosition: () => Position;
  exportPng: (options?: PngExportOptions) => Promise<void>;
  /** Captures a high-resolution PNG data URL of the current diagram for HTML/PDF reports. */
  capturePngDataUrl?: (options?: PngExportOptions) => Promise<string | null>;
  /** Renders the diagram as an image in any supported format (2D view only). */
  captureImage?: (format: ImageFormat, options?: PngExportOptions) => Promise<CapturedImage>;
  /** Size in canvas pixels an export with these options would cover, or null when nothing to export. */
  measureCapture?: (options?: PngExportOptions) => { width: number; height: number } | null;
  /** Rendered node sizes, used by auto-layout. */
  getNodeSizes: () => Map<string, NodeSize>;
  /** Current 2D camera, so a temporary camera move (e.g. story export) can be undone. */
  getViewport?: () => CameraViewport;
  setViewport?: (viewport: CameraViewport) => void;
  /** Sets the zoom level (1 = 100%), keeping the centre of the view in place. */
  zoomTo?: (zoom: number) => void;
  /** Zooms in (factor > 1) or out (factor < 1) around the centre of the view. */
  zoomBy?: (factor: number) => void;
  /** Flow coordinates of the last pointer position over the canvas, if known. */
  getPointerPosition?: () => Position | null;
  /** Pans (keeping the zoom, at least 100%) so this canvas point is in the middle of the view. */
  centerOn?: (position: Position) => void;
  /** `null` when the view cannot export SVG (3D). */
  exportSvg: ((options?: PngExportOptions) => Promise<void>) | null;
}

const fallbackCommands: ViewCommands = {
  fitView: () => undefined,
  focusNodes: () => undefined,
  getNewNodePosition: () => ({ x: 0, y: 0 }),
  getNodeSizes: () => new Map(),
  exportPng: async () => undefined,
  exportSvg: null,
};

let activeCommands: ViewCommands = fallbackCommands;

export function registerViewCommands(commands: ViewCommands): () => void {
  activeCommands = commands;
  return () => {
    if (activeCommands === commands) {
      activeCommands = fallbackCommands;
    }
  };
}

export function getViewCommands(): ViewCommands {
  return activeCommands;
}

/**
 * Which pattern an export shows: the explicit choice, or (older callers) the canvas's own grid
 * when `showGrid` is on.
 */
export function resolveExportBackground(
  opts: Pick<PngExportOptions, 'background' | 'showGrid'> | undefined,
  canvasBackground: CanvasBackground,
): ExportBackground {
  if (opts?.background) return opts.background;
  if (!opts?.showGrid || canvasBackground === 'none') return 'plain';
  return canvasBackground === 'lines' ? 'grid' : 'dots';
}
