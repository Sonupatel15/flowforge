import type { EdgeType } from '@flowforge/shared';
import { useCallback } from 'react';
import { create } from 'zustand';

import { displayEdgeColor } from '@/lib/edgePalette';

/**
 * Review and accessibility aids for the canvas: version compare, lint badges, high contrast and
 * colour-blind-safe connection colours. Display options are remembered per browser.
 */

const LINT_BADGES_KEY = 'flowforge:showLintBadges';
const DETECT_CYCLES_KEY = 'flowforge:detectCycles';
const HIGH_CONTRAST_KEY = 'flowforge:highContrast';
const COLOR_BLIND_KEY = 'flowforge:colorBlindSafe';
const HIGH_CONTRAST_CLASS = 'high-contrast';

/** `current` compares against the live sheet. */
export type CompareTarget = 'current' | string;

export interface CompareState {
  boardId: string;
  baseVersionId: string;
  target: CompareTarget;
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
    // Storage can be unavailable (private mode, sandboxed frames): use the default.
  }
  return fallback;
}

function writeStoredBool(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Storage can be unavailable: the option then lasts for this session only.
  }
}

function applyHighContrastClass(enabled: boolean): void {
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle(HIGH_CONTRAST_CLASS, enabled);
  }
}

interface ViewAidsState {
  compare: CompareState | null;
  /** Card or connection the lint dialog should focus on when it opens. */
  lintFocusId: string | null;
  showLintBadges: boolean;
  /** Circular-dependency check for system-design sheets (off by default). */
  detectCycles: boolean;
  highContrast: boolean;
  colorBlindSafe: boolean;

  startCompare: (compare: CompareState) => void;
  stopCompare: () => void;
  setLintFocusId: (id: string | null) => void;
  setShowLintBadges: (show: boolean) => void;
  setDetectCycles: (enabled: boolean) => void;
  setHighContrast: (enabled: boolean) => void;
  setColorBlindSafe: (enabled: boolean) => void;
}

const initialHighContrast = readStoredBool(HIGH_CONTRAST_KEY, false);
applyHighContrastClass(initialHighContrast);

export const useViewAidsStore = create<ViewAidsState>()((set) => ({
  compare: null,
  lintFocusId: null,
  showLintBadges: readStoredBool(LINT_BADGES_KEY, true),
  detectCycles: readStoredBool(DETECT_CYCLES_KEY, false),
  highContrast: initialHighContrast,
  colorBlindSafe: readStoredBool(COLOR_BLIND_KEY, false),

  startCompare: (compare) => set({ compare }),
  stopCompare: () => set({ compare: null }),
  setLintFocusId: (lintFocusId) => set({ lintFocusId }),
  setShowLintBadges: (showLintBadges) => {
    writeStoredBool(LINT_BADGES_KEY, showLintBadges);
    set({ showLintBadges });
  },
  setDetectCycles: (detectCycles) => {
    writeStoredBool(DETECT_CYCLES_KEY, detectCycles);
    set({ detectCycles });
  },
  setHighContrast: (highContrast) => {
    writeStoredBool(HIGH_CONTRAST_KEY, highContrast);
    applyHighContrastClass(highContrast);
    set({ highContrast });
  },
  setColorBlindSafe: (colorBlindSafe) => {
    writeStoredBool(COLOR_BLIND_KEY, colorBlindSafe);
    set({ colorBlindSafe });
  },
}));

/** Resolves connection colours with the current palette; re-renders when the palette changes. */
export function useEdgeColorResolver(): (type: EdgeType, override?: string | null) => string {
  const colorBlindSafe = useViewAidsStore((state) => state.colorBlindSafe);
  return useCallback(
    (type: EdgeType, override?: string | null) => displayEdgeColor(type, override, colorBlindSafe),
    [colorBlindSafe],
  );
}
