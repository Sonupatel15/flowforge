import type { Position } from '@flowforge/shared';

import type { NodeSize } from './layout';

export interface CameraViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface PngExportOptions {
  scale?: number;
  transparent?: boolean;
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
  capturePngDataUrl?: () => Promise<string | null>;
  /** Rendered node sizes, used by auto-layout. */
  getNodeSizes: () => Map<string, NodeSize>;
  /** Current 2D camera, so a temporary camera move (e.g. story export) can be undone. */
  getViewport?: () => CameraViewport;
  setViewport?: (viewport: CameraViewport) => void;
  /** `null` when the view cannot export SVG (3D). */
  exportSvg: ((options?: { transparent?: boolean }) => Promise<void>) | null;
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
