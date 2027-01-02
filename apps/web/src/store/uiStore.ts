import {
  type CreateBoardInput,
  EDGE_ROUTINGS,
  type EdgeRouting,
  type EdgeType,
  type NodeCategory,
  type Story,
  type StoryStep,
} from '@flowforge/shared';
import { create } from 'zustand';

import type { FocusState } from '@/lib/highlight';
import { readStoredUserName, writeStoredUserName } from '@/lib/identity';
import { LAYOUT_SPACINGS, type LayoutSpacing } from '@/lib/layout';
import type { CaptureScope, ExportBackground, ExportTheme, ImageFormat } from '@/lib/viewCommands';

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

export const ARCHITECTURE_TABS = [
  'model',
  'perspectives',
  'dependencies',
  'decisions',
  'drafts',
  'code',
  'styles',
] as const;
export type ArchitectureTab = (typeof ARCHITECTURE_TABS)[number];

export interface PendingImport {
  /** Where the data came from, e.g. a file name or "Pasted JSON". */
  source: string;
  sheets: CreateBoardInput[];
  /** Size of the source file, when known. */
  bytes?: number;
}

export type CanvasTool =
  | 'select'
  | 'lasso'
  | 'pan'
  | 'connect'
  | 'laser'
  | 'pen'
  | 'highlighter'
  | 'eraser';
/** Pen, highlighter and eraser share one drawing mode and toolbar. */
export function isDrawingCanvasTool(tool: CanvasTool): boolean {
  return tool === 'pen' || tool === 'highlighter' || tool === 'eraser';
}

/** Whole-stroke eraser, or a paint-style one that removes only the part under the cursor. */
export type EraserMode = 'stroke' | 'partial';

export type CanvasBackground = 'dots' | 'lines' | 'none';
/** Faint page outlines on the canvas, so a diagram can be fitted to a slide or printed page. */
export type PageGuide = 'none' | 'slide' | 'a4' | 'letter';

/**
 * Where comments show: on the canvas (pins and card badges) and in the lists, only in the lists
 * (Comments panel and details panel), or hidden everywhere but the Comments panel.
 */
export const COMMENTS_MODES = ['canvas', 'panel', 'hidden'] as const;
export type CommentsMode = (typeof COMMENTS_MODES)[number];
export const PAGE_GUIDES: readonly PageGuide[] = ['none', 'slide', 'a4', 'letter'];

/** Last-used image export settings; Copy PNG and quick exports reuse them. */
export interface ExportPrefs {
  scope: CaptureScope;
  format: ImageFormat;
  scale: 1 | 2 | 3 | 4;
  transparent: boolean;
  padding: number;
  showGrid: boolean;
  /** Pattern behind the diagram in copied / downloaded images. */
  background: ExportBackground;
  showBadges: boolean;
  theme: ExportTheme;
  embedScene: boolean;
}

export const DEFAULT_EXPORT_PREFS: ExportPrefs = {
  scope: 'diagram',
  format: 'png',
  scale: 3,
  transparent: false,
  padding: 48,
  showGrid: false,
  background: 'plain',
  showBadges: false,
  theme: 'current',
  embedScene: true,
};

/** Visual style copied with Ctrl+Alt+C and applied with Ctrl+Alt+V. */
export interface CopiedStyle {
  color: string | null;
  fillStyle: 'solid' | 'tinted' | 'outline';
  strokeStyle: 'solid' | 'dashed' | 'dotted';
  strokeWidth: number;
  opacity: number;
  fontFamily: 'sans' | 'hand' | 'script' | 'serif' | 'mono';
  fontSize: 'sm' | 'md' | 'lg' | 'xl';
  textAlign: 'left' | 'center' | 'right';
}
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
const AVOID_CARDS_KEY = 'flowforge:avoidCards';
const COMMENTS_KEY = 'flowforge:showComments';
const COMMENTS_MODE_KEY = 'flowforge:commentsMode';
const SKETCH_KEY = 'flowforge:sketchMode';
const LIBRARY_KEY = 'flowforge:libraryOpen';
const EXPORT_PREFS_KEY = 'flowforge:exportPrefs';
const PAGE_GUIDE_KEY = 'flowforge:pageGuide';

function readExportPrefs(): ExportPrefs {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(EXPORT_PREFS_KEY) ?? 'null');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const stored = parsed as Partial<ExportPrefs>;
      // Prefs saved before the background choice existed: "show grid" meant the dot grid.
      const background = stored.background ?? (stored.showGrid ? 'dots' : 'plain');
      return { ...DEFAULT_EXPORT_PREFS, ...stored, background };
    }
  } catch {
    // Ignore unavailable storage or bad JSON.
  }
  return DEFAULT_EXPORT_PREFS;
}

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

/** Saved comments mode; older saves only had the on/off "show comments" switch. */
function readCommentsMode(): CommentsMode {
  const legacy: CommentsMode = readStoredBool(COMMENTS_KEY, true) ? 'canvas' : 'hidden';
  return readStoredString(COMMENTS_MODE_KEY, COMMENTS_MODES, legacy);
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
  jsonExportOpen: boolean;
  findReplaceOpen: boolean;
  /** Architecture side panel (model, perspectives, dependencies, decisions, drafts, code, styles). */
  architecturePanelOpen: boolean;
  architectureTab: ArchitectureTab;
  layersPanelOpen: boolean;
  quickInsertOpen: boolean;
  exportPrefs: ExportPrefs;
  /** Connection whose label is being typed on the canvas. */
  editingEdgeId: string | null;
  /** Node whose title is being renamed inline (F2). */
  renamingNodeId: string | null;
  /** Keep the connect tool active after each connection (Excalidraw "tool lock"). */
  toolLock: boolean;
  pageGuide: PageGuide;
  copiedStyle: CopiedStyle | null;
  /** Sheets visited through drill-down links, outermost first (shown as a breadcrumb bar). */
  breadcrumbs: Array<{ boardId: string; name: string }>;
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
  eraserMode: EraserMode;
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
  /** Curved and straight connections that would cross a card are routed around it instead. */
  avoidCards: boolean;
  /**
   * A story drawn on the canvas as a numbered path (set while the story editor's "Show on
   * canvas" is on); null hides it.
   */
  storyPath: { name: string; steps: StoryStep[] } | null;
  commentsMode: CommentsMode;
  /** Comments on the canvas (pins and card badges): commentsMode === 'canvas'. */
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
  setJsonExportOpen: (open: boolean) => void;
  setFindReplaceOpen: (open: boolean) => void;
  /** Opens the panel on `tab` (keeps the current tab when omitted); false closes it. */
  openArchitecturePanel: (tab?: ArchitectureTab) => void;
  setArchitecturePanelOpen: (open: boolean) => void;
  setLayersPanelOpen: (open: boolean) => void;
  setQuickInsertOpen: (open: boolean) => void;
  setExportPrefs: (prefs: Partial<ExportPrefs>) => void;
  setEditingEdgeId: (edgeId: string | null) => void;
  setRenamingNodeId: (nodeId: string | null) => void;
  setToolLock: (locked: boolean) => void;
  setPageGuide: (guide: PageGuide) => void;
  setCopiedStyle: (style: CopiedStyle | null) => void;
  pushBreadcrumb: (crumb: { boardId: string; name: string }) => void;
  /** Keeps the crumbs before `index` (going back to that crumb's sheet). */
  truncateBreadcrumbs: (index: number) => void;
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
  setEraserMode: (mode: EraserMode) => void;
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
  setAvoidCards: (avoid: boolean) => void;
  setStoryPath: (path: { name: string; steps: StoryStep[] } | null) => void;
  setCommentsMode: (mode: CommentsMode) => void;
  /** On = 'canvas', off = 'hidden' (kept for the single on/off toggles). */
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
  jsonExportOpen: false,
  findReplaceOpen: false,
  architecturePanelOpen: false,
  architectureTab: 'model',
  layersPanelOpen: false,
  quickInsertOpen: false,
  exportPrefs: readExportPrefs(),
  editingEdgeId: null,
  renamingNodeId: null,
  toolLock: false,
  pageGuide: readStoredString(PAGE_GUIDE_KEY, PAGE_GUIDES, 'none'),
  copiedStyle: null,
  breadcrumbs: [],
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
  eraserMode: 'stroke',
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
  avoidCards: readStoredBool(AVOID_CARDS_KEY, false),
  storyPath: null,
  commentsMode: readCommentsMode(),
  showComments: readCommentsMode() === 'canvas',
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
  setJsonExportOpen: (jsonExportOpen) => set({ jsonExportOpen }),
  setFindReplaceOpen: (findReplaceOpen) => set({ findReplaceOpen }),
  openArchitecturePanel: (tab) =>
    // The outline sits in the same place on the left, so it closes.
    set((state) => ({
      architecturePanelOpen: true,
      architectureTab: tab ?? state.architectureTab,
      outlineOpen: false,
    })),
  setArchitecturePanelOpen: (architecturePanelOpen) => set({ architecturePanelOpen }),
  setLayersPanelOpen: (layersPanelOpen) => set({ layersPanelOpen }),
  setQuickInsertOpen: (quickInsertOpen) => set({ quickInsertOpen }),
  setExportPrefs: (prefs) => {
    const exportPrefs = { ...get().exportPrefs, ...prefs };
    writeStorage(EXPORT_PREFS_KEY, JSON.stringify(exportPrefs));
    set({ exportPrefs });
  },
  setEditingEdgeId: (editingEdgeId) => set({ editingEdgeId }),
  setRenamingNodeId: (renamingNodeId) => set({ renamingNodeId }),
  setToolLock: (toolLock) => set({ toolLock }),
  setPageGuide: (pageGuide) => {
    writeStorage(PAGE_GUIDE_KEY, pageGuide);
    set({ pageGuide });
  },
  setCopiedStyle: (copiedStyle) => set({ copiedStyle }),
  pushBreadcrumb: (crumb) =>
    set((state) => ({
      breadcrumbs: [...state.breadcrumbs.filter((item) => item.boardId !== crumb.boardId), crumb].slice(-8),
    })),
  truncateBreadcrumbs: (index) => set((state) => ({ breadcrumbs: state.breadcrumbs.slice(0, index) })),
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
  setEraserMode: (eraserMode) => set({ eraserMode }),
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
  setAvoidCards: (avoidCards) => {
    writeStorage(AVOID_CARDS_KEY, String(avoidCards));
    set({ avoidCards });
  },
  setStoryPath: (storyPath) => set({ storyPath }),
  setCommentsMode: (commentsMode) => {
    writeStorage(COMMENTS_MODE_KEY, commentsMode);
    writeStorage(COMMENTS_KEY, String(commentsMode !== 'hidden'));
    set({ commentsMode, showComments: commentsMode === 'canvas' });
  },
  setShowComments: (showComments) => get().setCommentsMode(showComments ? 'canvas' : 'hidden'),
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
