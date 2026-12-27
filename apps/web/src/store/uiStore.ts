import {
  type CreateBoardInput,
  EDGE_ROUTINGS,
  type EdgeRouting,
  type EdgeType,
  type NodeCategory,
  type Story,
} from '@flowforge/shared';
import { create } from 'zustand';

import type { FocusState } from '@/lib/highlight';
import { readStoredUserName, writeStoredUserName } from '@/lib/identity';
import { LAYOUT_SPACINGS, type LayoutSpacing } from '@/lib/layout';

export type ViewMode = '2d' | '3d';
export type ThemePreference = 'light' | 'dark' | 'system';
export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
export type InfraImportFormat =
  | 'compose'
  | 'openapi'
  | 'terraform'
  | 'kubernetes'
  | 'cloudformation'
  | 'structurizr'
  | 'plantuml';

export interface PendingImport {
  /** Where the data came from, e.g. a file name or "Pasted JSON". */
  source: string;
  sheets: CreateBoardInput[];
}

export type CanvasTool = 'select' | 'pan' | 'connect' | 'laser' | 'pen' | 'highlighter' | 'eraser';
/** Pen, highlighter and eraser share one drawing mode and toolbar. */
export function isDrawingCanvasTool(tool: CanvasTool): boolean {
  return tool === 'pen' || tool === 'highlighter' || tool === 'eraser';
}

export type CanvasBackground = 'dots' | 'lines' | 'none';
export type { EdgeRouting };

export interface PresentationState {
  storyId: string;
  stepIndex: number;
  customStory?: Story;
}

const THEME_KEY = 'flowforge:theme';
const SNAP_KEY = 'flowforge:snapToGrid';
const BG_KEY = 'flowforge:canvasBackground';
const ROUTING_KEY = 'flowforge:edgeRouting';
const MY_REACTIONS_KEY = 'flowforge:myReactions';
const SPACING_KEY = 'flowforge:layoutSpacing';
const CARD_IO_KEY = 'flowforge:showCardIO';
const CARD_VALUE_KEY = 'flowforge:showCardValue';
const EDGE_FLOW_KEY = 'flowforge:showEdgeFlow';
const LINE_BRIDGES_KEY = 'flowforge:lineBridges';
const COMMENTS_KEY = 'flowforge:showComments';
const SKETCH_KEY = 'flowforge:sketchMode';
const LIBRARY_KEY = 'flowforge:libraryOpen';

function readStoredString<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const saved = localStorage.getItem(key);
    if (saved && (allowed as readonly string[]).includes(saved)) {
      return saved as T;
    }
  } catch {
    // Ignore unavailable storage.
  }
  return fallback;
}

function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    const saved = localStorage.getItem(key);
    if (saved === 'true') {
      return true;
    }
    if (saved === 'false') {
      return false;
    }
  } catch {
    // Ignore unavailable storage.
  }
  return fallback;
}

/** Node id → emojis this browser added, so a second click can take the reaction back. */
export type MyReactions = Record<string, string[]>;

function readMyReactions(): MyReactions {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(MY_REACTIONS_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const result: MyReactions = {};
    for (const [nodeId, emojis] of Object.entries(parsed)) {
      if (Array.isArray(emojis)) {
        result[nodeId] = emojis.filter((emoji): emoji is string => typeof emoji === 'string');
      }
    }
    return result;
  } catch {
    return {};
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore unavailable storage.
  }
}

interface UiState {
  viewMode: ViewMode;
  theme: ThemePreference;
  detailsOpen: boolean;
  saveStatus: SaveStatus;
  hiddenCategories: NodeCategory[];
  hiddenEdgeTypes: EdgeType[];
  /** Hidden sheet-defined types, keyed `n:<id>` (node types) or `e:<id>` (connection types). */
  hiddenCustomTypes: string[];
  /** Failure what-if: components simulated as down on the current sheet. */
  failedNodeIds: string[];
  customTypesOpen: boolean;
  /** Accessible outline (tree) of the sheet. */
  outlineOpen: boolean;
  focus: FocusState | null;
  presentation: PresentationState | null;
  helpOpen: boolean;
  guideOpen: boolean;
  storyEditorOpen: boolean;
  analysisOpen: boolean;
  createRoleOpen: boolean;
  libraryOpen: boolean;
  commandPaletteOpen: boolean;
  mermaidDialogOpen: boolean;
  jsonImportOpen: boolean;
  /** Parsed sheets waiting for confirmation in the import preview; nothing is created yet. */
  pendingImport: PendingImport | null;
  exportDialogOpen: boolean;
  architectureLintOpen: boolean;
  versionHistoryOpen: boolean;
  infraImportOpen: boolean;
  infraImportFormat: InfraImportFormat;
  zenMode: boolean;
  sketchMode: boolean;
  showMinimap: boolean;
  trafficSimulation: boolean;
  penColor: string;
  penWidth: number;
  userName: string;
  autoRotate: boolean;

  canvasTool: CanvasTool;
  connectSourceId: string | null;
  snapToGrid: boolean;
  canvasBackground: CanvasBackground;
  edgeRouting: EdgeRouting;
  showCardIO: boolean;
  showCardValue: boolean;
  showEdgeFlow: boolean;
  /** Draw a small hop where one connection crosses another. */
  showLineBridges: boolean;
  showComments: boolean;
  myReactions: MyReactions;
  /** Gap size used by auto-layout and packing. */
  layoutSpacing: LayoutSpacing;

  setViewMode: (mode: ViewMode) => void;
  toggleViewMode: () => void;
  setTheme: (theme: ThemePreference) => void;
  setDetailsOpen: (open: boolean) => void;
  setSaveStatus: (status: SaveStatus) => void;
  toggleCategory: (category: NodeCategory) => void;
  toggleEdgeType: (edgeType: EdgeType) => void;
  toggleCustomType: (key: string) => void;
  toggleFailedNode: (nodeId: string) => void;
  clearFailedNodes: () => void;
  setCustomTypesOpen: (open: boolean) => void;
  setOutlineOpen: (open: boolean) => void;
  resetFilters: () => void;
  setFocus: (focus: FocusState | null) => void;
  startPresentation: (storyId: string, customStory?: Story) => void;
  setPresentationStep: (stepIndex: number) => void;
  stopPresentation: () => void;
  setHelpOpen: (open: boolean) => void;
  setGuideOpen: (open: boolean) => void;
  setStoryEditorOpen: (open: boolean) => void;
  setAnalysisOpen: (open: boolean) => void;
  setCreateRoleOpen: (open: boolean) => void;
  setLibraryOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setMermaidDialogOpen: (open: boolean) => void;
  setJsonImportOpen: (open: boolean) => void;
  setPendingImport: (pending: PendingImport | null) => void;
  setExportDialogOpen: (open: boolean) => void;
  setArchitectureLintOpen: (open: boolean) => void;
  setVersionHistoryOpen: (open: boolean) => void;
  setInfraImportOpen: (open: boolean) => void;
  /** Opens the infrastructure import dialog on a specific format. */
  openInfraImport: (format: InfraImportFormat) => void;
  setZenMode: (enabled: boolean) => void;
  setSketchMode: (enabled: boolean) => void;
  setShowMinimap: (show: boolean) => void;
  setTrafficSimulation: (enabled: boolean) => void;
  setPenColor: (color: string) => void;
  setPenWidth: (width: number) => void;
  setUserName: (name: string) => void;
  setAutoRotate: (enabled: boolean) => void;

  setCanvasTool: (tool: CanvasTool) => void;
  startConnectFrom: (nodeId: string) => void;
  setConnectSourceId: (nodeId: string | null) => void;
  setSnapToGrid: (enabled: boolean) => void;
  setCanvasBackground: (bg: CanvasBackground) => void;
  setEdgeRouting: (routing: EdgeRouting) => void;
  setShowCardIO: (show: boolean) => void;
  setShowCardValue: (show: boolean) => void;
  setShowEdgeFlow: (show: boolean) => void;
  setShowLineBridges: (show: boolean) => void;
  setShowComments: (show: boolean) => void;
  setMyReaction: (nodeId: string, emoji: string, mine: boolean) => void;
  clearMyReactions: (nodeId: string) => void;
  setLayoutSpacing: (spacing: LayoutSpacing) => void;
}

function toggleInList<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export const useUiStore = create<UiState>()((set, get) => ({
  viewMode: '2d',
  theme: readStoredString(THEME_KEY, ['light', 'dark', 'system'] as const, 'system'),
  detailsOpen: false,
  saveStatus: 'idle',
  hiddenCategories: [],
  hiddenEdgeTypes: [],
  hiddenCustomTypes: [],
  failedNodeIds: [],
  customTypesOpen: false,
  outlineOpen: false,
  focus: null,
  presentation: null,
  helpOpen: false,
  guideOpen: false,
  storyEditorOpen: false,
  analysisOpen: false,
  createRoleOpen: false,
  libraryOpen: false,
  commandPaletteOpen: false,
  mermaidDialogOpen: false,
  jsonImportOpen: false,
  pendingImport: null,
  exportDialogOpen: false,
  architectureLintOpen: false,
  versionHistoryOpen: false,
  infraImportOpen: false,
  infraImportFormat: 'compose',
  zenMode: false,
  sketchMode: readStoredBool(SKETCH_KEY, false),
  showMinimap: true,
  trafficSimulation: false,
  penColor: '#6366f1',
  penWidth: 4,
  userName: readStoredUserName(),
  autoRotate: false,

  canvasTool: 'select',
  connectSourceId: null,
  snapToGrid: readStoredBool(SNAP_KEY, false),
  canvasBackground: readStoredString(BG_KEY, ['dots', 'lines', 'none'] as const, 'dots'),
  edgeRouting: readStoredString(ROUTING_KEY, EDGE_ROUTINGS, 'bezier'),
  showCardIO: readStoredBool(CARD_IO_KEY, true),
  showCardValue: readStoredBool(CARD_VALUE_KEY, true),
  showEdgeFlow: readStoredBool(EDGE_FLOW_KEY, true),
  showLineBridges: readStoredBool(LINE_BRIDGES_KEY, true),
  showComments: readStoredBool(COMMENTS_KEY, true),
  myReactions: readMyReactions(),
  layoutSpacing: readStoredString(SPACING_KEY, LAYOUT_SPACINGS, 'normal'),

  setViewMode: (viewMode) => set({ viewMode }),
  toggleViewMode: () => set((state) => ({ viewMode: state.viewMode === '2d' ? '3d' : '2d' })),
  setTheme: (theme) => {
    writeStorage(THEME_KEY, theme);
    set({ theme });
  },
  setDetailsOpen: (detailsOpen) => set({ detailsOpen }),
  setSaveStatus: (saveStatus) => set({ saveStatus }),
  toggleCategory: (category) =>
    set((state) => ({ hiddenCategories: toggleInList(state.hiddenCategories, category) })),
  toggleEdgeType: (edgeType) =>
    set((state) => ({ hiddenEdgeTypes: toggleInList(state.hiddenEdgeTypes, edgeType) })),
  toggleCustomType: (key) =>
    set((state) => ({ hiddenCustomTypes: toggleInList(state.hiddenCustomTypes, key) })),
  setCustomTypesOpen: (customTypesOpen) => set({ customTypesOpen }),
  setOutlineOpen: (outlineOpen) => set({ outlineOpen }),
  toggleFailedNode: (nodeId) =>
    set((state) => ({ failedNodeIds: toggleInList(state.failedNodeIds, nodeId) })),
  clearFailedNodes: () => set({ failedNodeIds: [] }),
  resetFilters: () => set({ hiddenCategories: [], hiddenEdgeTypes: [], hiddenCustomTypes: [] }),
  setFocus: (focus) => set({ focus }),
  startPresentation: (storyId, customStory) =>
    set({
      presentation: { storyId, stepIndex: 0, customStory },
      focus: null,
      storyEditorOpen: false,
    }),
  setPresentationStep: (stepIndex) =>
    set((state) =>
      state.presentation ? { presentation: { ...state.presentation, stepIndex } } : {},
    ),
  stopPresentation: () => set({ presentation: null }),
  setHelpOpen: (helpOpen) => set({ helpOpen }),
  setGuideOpen: (guideOpen) => set({ guideOpen }),
  setStoryEditorOpen: (storyEditorOpen) => set({ storyEditorOpen }),
  setAnalysisOpen: (analysisOpen) => set({ analysisOpen }),
  setCreateRoleOpen: (createRoleOpen) => set({ createRoleOpen }),
  setLibraryOpen: (libraryOpen) => {
    writeStorage(LIBRARY_KEY, String(libraryOpen));
    set({ libraryOpen });
  },
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setMermaidDialogOpen: (mermaidDialogOpen) => set({ mermaidDialogOpen }),
  setJsonImportOpen: (jsonImportOpen) => set({ jsonImportOpen }),
  setPendingImport: (pendingImport) => set({ pendingImport }),
  setExportDialogOpen: (exportDialogOpen) => set({ exportDialogOpen }),
  setArchitectureLintOpen: (architectureLintOpen) => set({ architectureLintOpen }),
  setVersionHistoryOpen: (versionHistoryOpen) => set({ versionHistoryOpen }),
  setInfraImportOpen: (infraImportOpen) => set({ infraImportOpen }),
  openInfraImport: (infraImportFormat) => set({ infraImportFormat, infraImportOpen: true }),
  setZenMode: (zenMode) => set({ zenMode }),
  setSketchMode: (sketchMode) => {
    writeStorage(SKETCH_KEY, String(sketchMode));
    set({ sketchMode });
  },
  setShowMinimap: (showMinimap) => set({ showMinimap }),
  setTrafficSimulation: (trafficSimulation) => set({ trafficSimulation }),
  setPenColor: (penColor) => set({ penColor }),
  setPenWidth: (penWidth) => set({ penWidth }),
  setUserName: (userName) => {
    writeStoredUserName(userName);
    set({ userName });
  },
  setAutoRotate: (autoRotate) => set({ autoRotate }),

  setCanvasTool: (canvasTool) => set({ canvasTool, connectSourceId: null }),
  startConnectFrom: (nodeId) => set({ canvasTool: 'connect', connectSourceId: nodeId }),
  setConnectSourceId: (connectSourceId) => set({ connectSourceId }),
  setSnapToGrid: (snapToGrid) => {
    writeStorage(SNAP_KEY, String(snapToGrid));
    set({ snapToGrid });
  },
  setCanvasBackground: (canvasBackground) => {
    writeStorage(BG_KEY, canvasBackground);
    set({ canvasBackground });
  },
  setEdgeRouting: (edgeRouting) => {
    writeStorage(ROUTING_KEY, edgeRouting);
    set({ edgeRouting });
  },
  setShowCardIO: (showCardIO) => {
    writeStorage(CARD_IO_KEY, String(showCardIO));
    set({ showCardIO });
  },
  setShowCardValue: (showCardValue) => {
    writeStorage(CARD_VALUE_KEY, String(showCardValue));
    set({ showCardValue });
  },
  setShowEdgeFlow: (showEdgeFlow) => {
    writeStorage(EDGE_FLOW_KEY, String(showEdgeFlow));
    set({ showEdgeFlow });
  },
  setShowLineBridges: (showLineBridges) => {
    writeStorage(LINE_BRIDGES_KEY, String(showLineBridges));
    set({ showLineBridges });
  },
  setShowComments: (showComments) => {
    writeStorage(COMMENTS_KEY, String(showComments));
    set({ showComments });
  },
  setMyReaction: (nodeId, emoji, mine) => {
    const current = get().myReactions[nodeId] ?? [];
    const nextForNode = mine
      ? [...current.filter((candidate) => candidate !== emoji), emoji]
      : current.filter((candidate) => candidate !== emoji);
    const myReactions = { ...get().myReactions, [nodeId]: nextForNode };
    if (nextForNode.length === 0) {
      delete myReactions[nodeId];
    }
    writeStorage(MY_REACTIONS_KEY, JSON.stringify(myReactions));
    set({ myReactions });
  },
  setLayoutSpacing: (layoutSpacing) => {
    writeStorage(SPACING_KEY, layoutSpacing);
    set({ layoutSpacing });
  },
  clearMyReactions: (nodeId) => {
    if (!get().myReactions[nodeId]) {
      return;
    }
    const myReactions = { ...get().myReactions };
    delete myReactions[nodeId];
    writeStorage(MY_REACTIONS_KEY, JSON.stringify(myReactions));
    set({ myReactions });
  },
}));
