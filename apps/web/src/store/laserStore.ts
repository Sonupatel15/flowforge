import type { Position } from '@flowforge/shared';
import { create } from 'zustand';

/**
 * What the laser pointer leaves behind: solid lines drawn by click-and-drag, and cards / arrows
 * marked by clicking, circling or drawing over them. Kept until "Clear all" or until the chosen
 * time runs out. Lines are in canvas coordinates so they stay on the diagram while panning.
 */

export interface LaserTarget {
  kind: 'node' | 'edge';
  id: string;
}

export interface LaserMark extends LaserTarget {
  color: string;
  /** Epoch ms when it disappears; null = until cleared. */
  expiresAt: number | null;
}

export interface LaserStroke {
  id: string;
  points: Position[];
  color: string;
  expiresAt: number | null;
}

/** How long marks and lines stay, in minutes; 0 = until cleared. */
export const LASER_KEEP_OPTIONS = [0, 1, 5, 10] as const;
export type LaserKeep = (typeof LASER_KEEP_OPTIONS)[number];

const KEEP_KEY = 'flowforge:laserKeep';

function readKeep(): LaserKeep {
  try {
    const value = Number(localStorage.getItem(KEEP_KEY));
    return (LASER_KEEP_OPTIONS as readonly number[]).includes(value) ? (value as LaserKeep) : 0;
  } catch (error) {
    // Storage unavailable (private mode, tests): marks stay until cleared.
    console.warn('Could not read the laser keep setting', error);
    return 0;
  }
}

function expiry(keep: LaserKeep, now: number): number | null {
  return keep === 0 ? null : now + keep * 60_000;
}

function sameTarget(a: LaserTarget, b: LaserTarget): boolean {
  return a.kind === b.kind && a.id === b.id;
}

interface LaserState {
  marks: LaserMark[];
  strokes: LaserStroke[];
  /** The card or arrow under the laser right now (glows while hovered). */
  hover: LaserTarget | null;
  keep: LaserKeep;
  /** The laser colour picked in the toolbar; new lines, marks and the hover glow use it. */
  color: string;
  setColor: (color: string) => void;
  setHover: (target: LaserTarget | null) => void;
  setKeep: (keep: LaserKeep) => void;
  addStroke: (id: string, points: Position[], color: string) => void;
  /** Adds marks (already marked ones get a fresh timer and the new colour). */
  mark: (targets: LaserTarget[], color: string) => void;
  /** Click on a card or arrow: mark it, or unmark it if it was marked. */
  toggleMark: (target: LaserTarget, color: string) => void;
  clearAll: () => void;
  /** Drops expired marks and lines. */
  prune: (now: number) => void;
}

export const useLaserStore = create<LaserState>()((set, get) => ({
  marks: [],
  strokes: [],
  hover: null,
  keep: readKeep(),
  color: '#ff2a55',
  setColor: (color) => set({ color }),
  setHover: (hover) => {
    const current = get().hover;
    if (current === hover || (current && hover && sameTarget(current, hover))) return;
    set({ hover });
  },
  setKeep: (keep) => {
    try {
      localStorage.setItem(KEEP_KEY, String(keep));
    } catch (error) {
      // The choice then lasts for this session only.
      console.warn('Could not save the laser keep setting', error);
    }
    set({ keep });
  },
  addStroke: (id, points, color) =>
    set((state) => ({
      strokes: [...state.strokes, { id, points, color, expiresAt: expiry(state.keep, Date.now()) }],
    })),
  mark: (targets, color) =>
    set((state) => {
      const expiresAt = expiry(state.keep, Date.now());
      const rest = state.marks.filter(
        (mark) => !targets.some((target) => sameTarget(mark, target)),
      );
      return {
        marks: [
          ...rest,
          ...targets.map((target) => ({ kind: target.kind, id: target.id, color, expiresAt })),
        ],
      };
    }),
  toggleMark: (target, color) => {
    const { marks } = get();
    if (marks.some((mark) => sameTarget(mark, target))) {
      set({ marks: marks.filter((mark) => !sameTarget(mark, target)) });
    } else {
      get().mark([target], color);
    }
  },
  clearAll: () => set({ marks: [], strokes: [] }),
  prune: (now) => {
    const { marks, strokes } = get();
    const alive = (item: { expiresAt: number | null }): boolean =>
      item.expiresAt === null || item.expiresAt > now;
    if (marks.every(alive) && strokes.every(alive)) return;
    set({ marks: marks.filter(alive), strokes: strokes.filter(alive) });
  },
}));
