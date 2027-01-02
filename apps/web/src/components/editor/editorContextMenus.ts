import type { XYPosition } from '@xyflow/react';
import {
  ArrowDownWideNarrow,
  ArrowRightLeft,
  BoxSelect,
  BringToFront,
  ClipboardPaste,
  Component,
  Copy,
  Crosshair,
  ExternalLink,
  Eye,
  EyeOff,
  Grid2x2Check,
  ImageDown,
  Link2,
  Link2Off,
  ListChecks,
  Lock,
  Maximize,
  MessageSquarePlus,
  Orbit,
  Paintbrush,
  Plus,
  Presentation,
  Radar,
  RectangleHorizontal,
  Repeat,
  RotateCcw,
  Rows3,
  Scaling,
  Scissors,
  SendToBack,
  ServerCrash,
  SlidersHorizontal,
  Spline,
  Square as SquareIcon,
  Trash2,
  Type,
  Unlock,
} from 'lucide-react';
import { toast } from 'sonner';

import {
  addNode,
  addSelfLoop,
  addSwimlane,
  copyCanvasPngToClipboard,
  copySelection,
  copyStyle,
  cutSelection,
  deleteSelection,
  detachInstance,
  duplicateSelection,
  exportContainerImage,
  fitSwimlanes,
  makeMaster,
  makeSameSize,
  openLinkedBoard,
  pasteSelection,
  pasteStyle,
  resetInstance,
  runAutoLayout,
  runPackLayout,
  runRadialLayout,
  runSwimlaneLayout,
  runTidyInsideContainer,
  runTidyUp,
  selectContainerWithContents,
  selectInstances,
  startFramePresentation,
  toggleEdgeLock,
  toggleSheetLock,
  unlockAllNodes,
} from '@/lib/actions';
import { DEFAULT_NODE_SIZE } from '@/lib/layout';
import { instancesOf } from '@/lib/masters';
import { modKeyLabel } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import type { ContextMenuItem } from './CanvasContextMenu';

export type ContextMenuTarget =
  | { kind: 'pane'; x: number; y: number }
  | { kind: 'node'; x: number; y: number; id: string }
  | { kind: 'edge'; x: number; y: number; id: string };

/** What the menu builders need from the editor. */
export interface ContextMenuContext {
  readOnly: boolean;
  sheetLocked: boolean;
  /** Comments can be added here (viewers and reviewers too, unless the share link is view-only). */
  canComment: boolean;
  fitView: () => void;
  screenToFlowPosition: (point: XYPosition) => XYPosition;
  /** Opens the inline comment input at a canvas (flow) position. */
  onCommentHere: (position: XYPosition) => void;
}

function undoToast(message: string, description?: string): void {
  toast(message, {
    description,
    action: { label: 'Undo', onClick: () => useGraphStore.getState().undo() },
  });
}

/** Hides nodes from the canvas (they stay in the sheet's data); locked nodes are left alone. */
function hideNodes(nodeIds: string[]): void {
  const graph = useGraphStore.getState();
  const ids = new Set(nodeIds);
  const hideable = graph.nodes.filter((node) => ids.has(node.id) && !node.locked);
  if (hideable.length === 0) {
    toast.info('Locked items cannot be hidden — unlock them first.');
    return;
  }
  graph.bulkUpdateNodes(
    hideable.map((node) => node.id),
    { hidden: true },
  );
  graph.clearSelection();
  undoToast(
    `Hid ${hideable.length} item${hideable.length === 1 ? '' : 's'}`,
    'Right-click the canvas and choose “Show hidden items” to bring them back.',
  );
}

function showHiddenNodes(): void {
  const graph = useGraphStore.getState();
  const hiddenIds = graph.nodes.filter((node) => node.hidden).map((node) => node.id);
  if (hiddenIds.length === 0) {
    return;
  }
  graph.bulkUpdateNodes(hiddenIds, { hidden: false });
  undoToast(`Showing ${hiddenIds.length} hidden item${hiddenIds.length === 1 ? '' : 's'}`);
}

function paneMenuItems(target: ContextMenuTarget, ctx: ContextMenuContext): ContextMenuItem[] {
  const ui = useUiStore.getState();
  const graph = useGraphStore.getState();
  const fitItem: ContextMenuItem = {
    label: 'Fit to view',
    icon: Maximize,
    shortcut: 'F',
    onSelect: ctx.fitView,
  };
  const commentItems: ContextMenuItem[] =
    ctx.canComment && ui.showComments
      ? [
          {
            label: 'Comment here',
            icon: MessageSquarePlus,
            onSelect: () =>
              ctx.onCommentHere(ctx.screenToFlowPosition({ x: target.x, y: target.y })),
          },
        ]
      : [];
  if (ctx.readOnly) {
    return ctx.sheetLocked
      ? [
          ...commentItems,
          fitItem,
          {
            label: 'Unlock sheet',
            icon: Unlock,
            shortcut: `${modKeyLabel}+⇧L`,
            onSelect: () => void toggleSheetLock(),
          },
        ]
      : [...commentItems, fitItem];
  }
  const lockedCount = graph.nodes.filter((n) => n.locked).length;
  const frameCount = graph.nodes.filter((n) => n.shape === 'frame').length;
  const hiddenCount = graph.nodes.filter((n) => n.hidden).length;
  return [
    {
      label: 'Add node here',
      icon: Plus,
      shortcut: 'N',
      onSelect: () => {
        const position = ctx.screenToFlowPosition({ x: target.x, y: target.y });
        addNode({
          x: Math.round(position.x - DEFAULT_NODE_SIZE.width / 2),
          y: Math.round(position.y - DEFAULT_NODE_SIZE.height / 2),
        });
      },
    },
    ...commentItems,
    ...(graph.clipboard
      ? [
          {
            label: 'Paste',
            icon: ClipboardPaste,
            shortcut: `${modKeyLabel}+V`,
            onSelect: () => pasteSelection(),
          },
        ]
      : []),
    ...(graph.nodes.length > 0
      ? [
          {
            label: 'Select all',
            icon: ListChecks,
            shortcut: `${modKeyLabel}+A`,
            onSelect: () => graph.selectAll(),
          },
        ]
      : []),
    ...(ui.copiedStyle && graph.selection.nodeIds.length > 0
      ? [
          {
            label: 'Paste style to selection',
            icon: Paintbrush,
            shortcut: `${modKeyLabel}+Alt+V`,
            onSelect: () => pasteStyle(),
          },
        ]
      : []),
    {
      label: 'Auto-layout sheet top-down',
      icon: ArrowDownWideNarrow,
      shortcut: 'L',
      onSelect: () => runAutoLayout('TB', 'sheet'),
    },
    {
      label: 'Auto-layout sheet left-right',
      icon: ArrowRightLeft,
      shortcut: '⇧L',
      onSelect: () => runAutoLayout('LR', 'sheet'),
    },
    {
      label: 'Fit sheet into rectangle (compact grid)',
      icon: RectangleHorizontal,
      shortcut: 'Alt+L',
      onSelect: () => runPackLayout('screen', 'sheet'),
    },
    {
      label: 'Fit sheet into square (compact grid)',
      icon: SquareIcon,
      shortcut: 'Alt+⇧L',
      onSelect: () => runPackLayout('square', 'sheet'),
    },
    {
      label: 'Tidy entire sheet (grid + even spacing)',
      icon: Grid2x2Check,
      shortcut: 'Alt+⇧T',
      onSelect: () => runTidyUp('sheet'),
    },
    {
      label: 'Radial layout (hub in the middle)',
      icon: Orbit,
      onSelect: () => runRadialLayout('sheet'),
    },
    ...(useGraphStore.getState().nodes.some((n) => n.shape === 'lane')
      ? [
          {
            label: 'Arrange inside swimlanes',
            icon: Rows3,
            onSelect: () => runSwimlaneLayout('LR'),
          },
        ]
      : []),
    ...(frameCount > 0
      ? [
          {
            label: 'Present frames as slides',
            icon: Presentation,
            onSelect: () => startFramePresentation(),
          },
        ]
      : []),
    ...(hiddenCount > 0
      ? [
          {
            label: `Show hidden items (${hiddenCount})`,
            icon: Eye,
            onSelect: () => showHiddenNodes(),
          },
        ]
      : []),
    ...(lockedCount > 0
      ? [
          {
            label: `Unlock all (${lockedCount} locked)`,
            icon: Unlock,
            onSelect: () => unlockAllNodes(),
          },
        ]
      : []),
    {
      label: 'Lock sheet (stop editing)',
      icon: Lock,
      shortcut: `${modKeyLabel}+⇧L`,
      onSelect: () => void toggleSheetLock(),
    },
    fitItem,
  ];
}

function nodeMenuItems(nodeId: string, ctx: ContextMenuContext): ContextMenuItem[] {
  const ui = useUiStore.getState();
  const graph = useGraphStore.getState();
  const nodeObj = graph.nodes.find((n) => n.id === nodeId);
  const focusItems: ContextMenuItem[] = [
    {
      label: 'Focus on this node',
      icon: Crosshair,
      onSelect: () => ui.setFocus({ mode: 'neighbors', nodeId }),
    },
    {
      label: 'What reaches this node?',
      icon: Radar,
      onSelect: () => ui.setFocus({ mode: 'upstream', nodeId }),
    },
    {
      label: ui.failedNodeIds.includes(nodeId)
        ? 'Bring back up (what-if)'
        : 'Simulate failure (what-if)',
      icon: ServerCrash,
      onSelect: () => ui.toggleFailedNode(nodeId),
    },
  ];
  if (ctx.readOnly) {
    return focusItems;
  }
  const selectTarget = (): void => {
    if (!graph.selection.nodeIds.includes(nodeId)) {
      graph.selectNode(nodeId);
    }
  };
  const multiSelected =
    graph.selection.nodeIds.length >= 2 && graph.selection.nodeIds.includes(nodeId);
  const isContainer = nodeObj?.shape === 'frame' || nodeObj?.shape === 'lane';
  const arrangeItems: ContextMenuItem[] = multiSelected
    ? [
        {
          label: 'Tidy selection',
          icon: Grid2x2Check,
          shortcut: 'Alt+T',
          onSelect: () => runTidyUp('selection'),
        },
        {
          label: 'Auto-layout selection',
          icon: ArrowDownWideNarrow,
          onSelect: () => runAutoLayout('TB', 'selection'),
        },
      ]
    : [];
  const containerNoun = nodeObj?.shape === 'lane' ? 'lane' : 'frame';
  const containerItems: ContextMenuItem[] = isContainer
    ? [
        {
          label: `Select ${containerNoun} with everything inside`,
          icon: BoxSelect,
          onSelect: () => selectContainerWithContents(nodeId),
        },
        {
          label: `Select only what is inside the ${containerNoun}`,
          icon: ListChecks,
          onSelect: () => selectContainerWithContents(nodeId, false),
        },
        ...(nodeObj?.shape === 'lane'
          ? [
              {
                label: 'Fit lanes to their contents',
                icon: Scaling,
                onSelect: () => fitSwimlanes({ shrink: true }),
              },
              {
                label: 'Add lane below the stack',
                icon: Rows3,
                onSelect: () => addSwimlane(),
              },
            ]
          : []),
        {
          label: `Tidy inside ${nodeObj?.shape === 'lane' ? 'lane' : 'frame'}`,
          icon: Grid2x2Check,
          onSelect: () => runTidyInsideContainer(nodeId),
        },
        {
          label: `Export ${nodeObj?.shape === 'lane' ? 'lane' : 'frame'} as PNG`,
          icon: ImageDown,
          onSelect: () => void exportContainerImage(nodeId, 'png'),
        },
        {
          label: `Export ${nodeObj?.shape === 'lane' ? 'lane' : 'frame'} as SVG`,
          icon: ImageDown,
          onSelect: () => void exportContainerImage(nodeId, 'svg'),
        },
      ]
    : [];
  const isInstance = Boolean(
    nodeObj?.masterId && graph.nodes.some((n) => n.id === nodeObj.masterId),
  );
  const hasInstances = nodeObj ? instancesOf(graph.nodes, nodeObj.id).length > 0 : false;
  const isLinkedComponent = isInstance || hasInstances;
  const masterItems: ContextMenuItem[] =
    nodeObj && nodeObj.shape !== 'lane'
      ? [
          {
            label: isLinkedComponent ? 'Create another instance' : 'Make instance (linked copy)',
            icon: Component,
            onSelect: () => makeMaster(nodeId),
          },
          ...(isLinkedComponent
            ? [{ label: 'Select instances', icon: ListChecks, onSelect: () => selectInstances(nodeId) }]
            : []),
          ...(isInstance
            ? [
                { label: 'Reset to master', icon: RotateCcw, onSelect: () => resetInstance(nodeId) },
                { label: 'Detach from master', icon: Link2Off, onSelect: () => detachInstance(nodeId) },
              ]
            : []),
        ]
      : [];
  const linkItems: ContextMenuItem[] = nodeObj?.linkedBoardId
    ? [
        {
          label: 'Open linked sheet',
          icon: ExternalLink,
          onSelect: () => void openLinkedBoard(nodeObj.linkedBoardId ?? ''),
        },
      ]
    : [];
  return [
    ...linkItems,
    {
      label: 'Edit details',
      icon: SlidersHorizontal,
      onSelect: () => {
        graph.selectNode(nodeId);
        ui.setDetailsOpen(true);
      },
    },
    {
      label: 'Connect to another node…',
      icon: Link2,
      shortcut: 'C',
      onSelect: () => ui.startConnectFrom(nodeId),
    },
    {
      label: 'Connect to itself (loop)',
      icon: Repeat,
      onSelect: () => addSelfLoop(nodeId),
    },
    ...focusItems,
    {
      label: 'Copy',
      icon: Copy,
      shortcut: `${modKeyLabel}+C`,
      onSelect: () => {
        selectTarget();
        copySelection();
      },
    },
    {
      label: 'Cut',
      icon: Scissors,
      shortcut: `${modKeyLabel}+X`,
      onSelect: () => {
        selectTarget();
        cutSelection();
      },
    },
    {
      label: 'Duplicate',
      icon: Copy,
      shortcut: `${modKeyLabel}+D`,
      onSelect: () => {
        selectTarget();
        duplicateSelection();
      },
    },
    ...(multiSelected
      ? [
          {
            label: 'Make same size',
            icon: Scaling,
            onSelect: () => makeSameSize('both'),
          },
        ]
      : []),
    ...arrangeItems,
    ...containerItems,
    ...masterItems,
    {
      label: 'Copy style',
      icon: Paintbrush,
      shortcut: `${modKeyLabel}+Alt+C`,
      onSelect: () => {
        graph.selectNode(nodeId);
        copyStyle();
      },
    },
    ...(ui.copiedStyle
      ? [
          {
            label: 'Paste style',
            icon: Paintbrush,
            shortcut: `${modKeyLabel}+Alt+V`,
            onSelect: () => {
              selectTarget();
              pasteStyle();
            },
          },
        ]
      : []),
    {
      label: 'Copy as PNG',
      icon: ImageDown,
      onSelect: () => {
        selectTarget();
        void copyCanvasPngToClipboard({
          scope: 'selection',
          nodeIds: useGraphStore.getState().selection.nodeIds,
        });
      },
    },
    {
      label: 'Bring to front',
      icon: BringToFront,
      onSelect: () => graph.bringToFront([nodeId]),
    },
    {
      label: 'Send to back',
      icon: SendToBack,
      onSelect: () => graph.sendToBack([nodeId]),
    },
    {
      label: nodeObj?.locked ? 'Unlock' : 'Lock',
      icon: nodeObj?.locked ? Unlock : Lock,
      onSelect: () => graph.toggleLockNodes(multiSelected ? graph.selection.nodeIds : [nodeId]),
    },
    {
      label: multiSelected ? 'Hide selected' : 'Hide',
      icon: EyeOff,
      onSelect: () => hideNodes(multiSelected ? graph.selection.nodeIds : [nodeId]),
    },
    {
      label: 'Delete',
      icon: Trash2,
      shortcut: 'Del',
      destructive: true,
      onSelect: () => {
        selectTarget();
        deleteSelection();
      },
    },
  ];
}

function edgeMenuItems(edgeId: string): ContextMenuItem[] {
  const ui = useUiStore.getState();
  const graph = useGraphStore.getState();
  const edgeObj = graph.edges.find((e) => e.id === edgeId);
  return [
    {
      label: edgeObj?.label ? 'Edit label' : 'Add label',
      icon: Type,
      onSelect: () => {
        graph.selectEdge(edgeId);
        ui.setEditingEdgeId(edgeId);
      },
    },
    {
      label: 'Edit connection',
      icon: SlidersHorizontal,
      onSelect: () => {
        graph.selectEdge(edgeId);
        ui.setDetailsOpen(true);
      },
    },
    {
      label: edgeObj?.locked ? 'Unlock connection' : 'Lock connection',
      icon: edgeObj?.locked ? Unlock : Lock,
      onSelect: () => toggleEdgeLock([edgeId]),
    },
    ...(edgeObj?.controlPoint && !edgeObj.locked
      ? [
          {
            label: 'Reset curve',
            icon: Spline,
            onSelect: () => graph.updateEdge(edgeId, { controlPoint: null }),
          },
        ]
      : []),
    {
      label: 'Delete connection',
      icon: Trash2,
      shortcut: 'Del',
      destructive: true,
      onSelect: () => {
        graph.selectEdge(edgeId);
        deleteSelection();
      },
    },
  ];
}

/** Items of the canvas right-click menu for a pane, node or connection target. */
export function buildContextMenuItems(
  target: ContextMenuTarget,
  ctx: ContextMenuContext,
): ContextMenuItem[] {
  switch (target.kind) {
    case 'pane':
      return paneMenuItems(target, ctx);
    case 'node':
      return nodeMenuItems(target.id, ctx);
    case 'edge':
      return edgeMenuItems(target.id);
  }
}
