import { useEffect } from 'react';

import { SEARCH_INPUT_ID } from '@/components/layout/SearchBox';
import {
  addImageNodeFromFile,
  copySelection,
  cutSelection,
  deleteSelection,
  duplicateSelection,
  pasteSelection,
  runAutoLayout,
  runPackLayout,
  runTidyUp,
  selectNodeInDirection,
  startPresentation,
} from '@/lib/actions';
import type { NavDirection } from '@/lib/keyboardNav';
import { isTypingTarget } from '@/lib/utils';
import { getViewCommands } from '@/lib/viewCommands';
import { useGraphStore } from '@/store/graphStore';
import { isDrawingCanvasTool, useUiStore } from '@/store/uiStore';

const NAV_KEYS: Record<string, NavDirection | undefined> = {
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
};

function isCanvasOrBody(target: EventTarget | null): boolean {
  return (
    target === document.body ||
    (target instanceof HTMLElement && target.closest('.react-flow') !== null)
  );
}

function hasOpenDialog(): boolean {
  return document.querySelector('[role="dialog"][data-state="open"]') !== null;
}

/** Clipboard events belong to the canvas only when nothing else (a field, selected text, a dialog) owns them. */
function canvasOwnsClipboard(event: ClipboardEvent): boolean {
  if (useUiStore.getState().presentation || hasOpenDialog() || isTypingTarget(event.target)) {
    return false;
  }
  const textSelection = window.getSelection();
  return !textSelection || textSelection.isCollapsed;
}

function selectedNodeTitles(): string {
  const { nodes, selection } = useGraphStore.getState();
  const selected = new Set(selection.nodeIds);
  return nodes
    .filter((node) => selected.has(node.id))
    .map((node) => node.title)
    .join('\n');
}

/** Context menus and popovers handle Escape themselves; don't also clear the selection. */
function hasOpenFloatingMenu(): boolean {
  return document.querySelector('[role="menu"]') !== null;
}

/** Global keyboard shortcuts. Presentation keys are handled by the presentation overlay. */
export function useKeyboardShortcuts(readOnly: boolean): void {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      const ui = useUiStore.getState();
      if (ui.presentation || hasOpenDialog()) {
        return;
      }
      const graph = useGraphStore.getState();
      const isModifierPressed = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();

      if (isModifierPressed && key === 'k') {
        event.preventDefault();
        ui.setCommandPaletteOpen(!ui.commandPaletteOpen);
        return;
      }
      if (isTypingTarget(event.target)) {
        return;
      }

      if (event.altKey && key === 'z') {
        event.preventDefault();
        ui.setZenMode(!ui.zenMode);
        return;
      }
      if (event.altKey && key === 'd') {
        event.preventDefault();
        ui.setDetailsOpen(!ui.detailsOpen);
        return;
      }
      if (event.altKey && key === 'o') {
        event.preventDefault();
        ui.setOutlineOpen(!ui.outlineOpen);
        return;
      }
      // Alt+L packs to the screen shape, Alt+Shift+L into a square (code: macOS Alt changes `key`).
      if (event.altKey && !isModifierPressed && event.code === 'KeyL') {
        event.preventDefault();
        if (!readOnly && ui.viewMode === '2d') {
          runPackLayout(event.shiftKey ? 'square' : 'screen');
        }
        return;
      }
      if (event.altKey && !isModifierPressed && !event.shiftKey && event.code === 'KeyT') {
        event.preventDefault();
        if (!readOnly && ui.viewMode === '2d') {
          runTidyUp();
        }
        return;
      }
      // Alt + arrows: move the selection to the nearest node in that direction.
      const navDirection = NAV_KEYS[key];
      if (event.altKey && !isModifierPressed && navDirection && ui.viewMode === '2d') {
        event.preventDefault();
        selectNodeInDirection(navDirection);
        return;
      }

      if (isModifierPressed) {
        if (key === 'a') {
          event.preventDefault();
          graph.selectAll();
          return;
        }
        if (readOnly) {
          return;
        }
        if (key === 'z' && !event.shiftKey) {
          event.preventDefault();
          graph.undo();
        } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
          event.preventDefault();
          graph.redo();
        } else if (key === 'd') {
          event.preventDefault();
          duplicateSelection();
        } else if (key === 'g' && !event.shiftKey) {
          event.preventDefault();
          graph.groupSelection();
        } else if (key === 'g' && event.shiftKey) {
          event.preventDefault();
          graph.ungroupSelection();
        }
        return;
      }
      if (event.altKey) {
        return;
      }

      // Arrow-key pixel nudge
      if (!readOnly && graph.selection.nodeIds.length > 0) {
        const step = event.shiftKey ? 16 : 2;
        if (key === 'arrowup') {
          event.preventDefault();
          graph.nudgeSelection(0, -step);
          return;
        }
        if (key === 'arrowdown') {
          event.preventDefault();
          graph.nudgeSelection(0, step);
          return;
        }
        if (key === 'arrowleft') {
          event.preventDefault();
          graph.nudgeSelection(-step, 0);
          return;
        }
        if (key === 'arrowright') {
          event.preventDefault();
          graph.nudgeSelection(step, 0);
          return;
        }
      }

      switch (key) {
        case '?':
          ui.setHelpOpen(true);
          return;
        case '/':
          event.preventDefault();
          document.getElementById(SEARCH_INPUT_ID)?.focus();
          return;
        case 'escape':
          if (hasOpenFloatingMenu()) {
            return;
          }
          if (ui.zenMode) {
            ui.setZenMode(false);
          } else if (ui.canvasTool !== 'select') {
            ui.setCanvasTool('select');
          } else {
            graph.clearSelection();
            ui.setFocus(null);
          }
          return;
        case 'v':
          if (ui.viewMode === '2d') {
            ui.setCanvasTool('select');
          }
          return;
        case 'h':
          if (ui.viewMode === '2d') {
            ui.setCanvasTool('pan');
          }
          return;
        case 'f':
          getViewCommands().fitView();
          return;
        case 'enter':
          // Only from the canvas or page body, so focused buttons and links keep their own Enter.
          if (
            isCanvasOrBody(event.target) &&
            graph.selection.nodeIds.length + graph.selection.edgeIds.length > 0
          ) {
            event.preventDefault();
            ui.setDetailsOpen(true);
          }
          return;
        case 'g':
          ui.toggleViewMode();
          return;
        case 'p':
          startPresentation();
          return;
        case 'k':
          if (ui.viewMode === '2d') {
            ui.setCanvasTool(ui.canvasTool === 'laser' ? 'select' : 'laser');
          }
          return;
      }

      if (readOnly) {
        return;
      }
      switch (key) {
        case 'c':
          if (ui.viewMode === '2d') {
            ui.setCanvasTool(ui.canvasTool === 'connect' ? 'select' : 'connect');
          }
          return;
        case 'd':
          if (ui.viewMode === '2d') {
            ui.setCanvasTool(isDrawingCanvasTool(ui.canvasTool) ? 'select' : 'pen');
          }
          return;
        case 'e':
          if (ui.viewMode === '2d') {
            ui.setCanvasTool(ui.canvasTool === 'eraser' ? 'pen' : 'eraser');
          }
          return;
        case 'delete':
        case 'backspace':
          event.preventDefault();
          deleteSelection();
          return;
        case 'n':
          event.preventDefault();
          ui.setCreateRoleOpen(true);
          return;
        case 'l':
          if (ui.viewMode === '2d') {
            runAutoLayout(event.shiftKey ? 'LR' : 'TB');
          }
          return;
      }
    }

    // Copy / cut / paste use the real clipboard events (not keydown), so pasting a screenshot works
    // and copying roles replaces whatever was on the system clipboard before.
    function handleCopy(event: ClipboardEvent, cut: boolean): void {
      if (readOnly || !canvasOwnsClipboard(event)) {
        return;
      }
      const titles = selectedNodeTitles();
      if (!titles) {
        return;
      }
      event.preventDefault();
      event.clipboardData?.setData('text/plain', titles);
      if (cut) {
        cutSelection();
      } else {
        copySelection();
      }
    }
    const onCopy = (event: ClipboardEvent): void => handleCopy(event, false);
    const onCut = (event: ClipboardEvent): void => handleCopy(event, true);

    function handlePaste(event: ClipboardEvent): void {
      if (readOnly || !canvasOwnsClipboard(event)) {
        return;
      }
      const imageItem = Array.from(event.clipboardData?.items ?? []).find((item) =>
        item.type.startsWith('image/'),
      );
      const imageFile = imageItem?.getAsFile();
      if (imageFile && useUiStore.getState().viewMode === '2d') {
        event.preventDefault();
        void addImageNodeFromFile(imageFile);
        return;
      }
      if (useGraphStore.getState().clipboard) {
        event.preventDefault();
        pasteSelection();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('copy', onCopy);
    window.addEventListener('cut', onCut);
    window.addEventListener('paste', handlePaste);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('copy', onCopy);
      window.removeEventListener('cut', onCut);
      window.removeEventListener('paste', handlePaste);
    };
  }, [readOnly]);
}
