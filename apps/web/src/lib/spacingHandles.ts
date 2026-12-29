import type { Position } from '@flowforge/shared';

/** A card's box in flow coordinates. */
export interface SpacingItem {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Cards that sit in one row (axis `x`) or one column (axis `y`), in order along that axis. */
export interface SpacingRun {
  axis: 'x' | 'y';
  items: SpacingItem[];
  /** Gap between items[i] and items[i + 1] along the axis. */
  gaps: number[];
  /** Start and end of the band all items share on the other axis. */
  crossStart: number;
  crossEnd: number;
}

/** A handle drawn in the gap between two neighbours of a run. */
export interface GapHandle {
  /** Index of the gap: between run.items[index] and run.items[index + 1]. */
  index: number;
  /** Centre of the gap. */
  x: number;
  y: number;
  gap: number;
}

export const MIN_SPACING_ITEMS = 3;

function startOf(item: SpacingItem, axis: 'x' | 'y'): number {
  return axis === 'x' ? item.x : item.y;
}

function sizeOf(item: SpacingItem, axis: 'x' | 'y'): number {
  return axis === 'x' ? item.width : item.height;
}

function runAlong(items: SpacingItem[], axis: 'x' | 'y'): SpacingRun | null {
  const cross = axis === 'x' ? 'y' : 'x';
  const sorted = [...items].sort((a, b) => startOf(a, axis) - startOf(b, axis));
  const gaps: number[] = [];
  for (let index = 0; index < sorted.length - 1; index += 1) {
    const gap =
      startOf(sorted[index + 1], axis) -
      (startOf(sorted[index], axis) + sizeOf(sorted[index], axis));
    // Neighbours must not overlap along the axis.
    if (gap < 0) return null;
    gaps.push(gap);
  }
  // Every card must share one band on the other axis.
  const crossStart = Math.max(...sorted.map((item) => startOf(item, cross)));
  const crossEnd = Math.min(...sorted.map((item) => startOf(item, cross) + sizeOf(item, cross)));
  if (crossEnd <= crossStart) return null;
  return { axis, items: sorted, gaps, crossStart, crossEnd };
}

/** The row or column the items form (3+ items, no overlaps along it, one shared band across it), or null. */
export function detectSpacingRun(items: SpacingItem[]): SpacingRun | null {
  if (items.length < MIN_SPACING_ITEMS) return null;
  if (items.some((item) => item.width <= 0 || item.height <= 0)) return null;
  return runAlong(items, 'x') ?? runAlong(items, 'y');
}

/** Where the gap handles of a run sit: the centre of each gap, in the middle of the shared band. */
export function gapHandles(run: SpacingRun): GapHandle[] {
  const crossMid = (run.crossStart + run.crossEnd) / 2;
  return run.gaps.map((gap, index) => {
    const item = run.items[index];
    const along = startOf(item, run.axis) + sizeOf(item, run.axis) + gap / 2;
    return run.axis === 'x'
      ? { index, x: along, y: crossMid, gap }
      : { index, x: crossMid, y: along, gap };
  });
}

/** Smallest change that keeps every gap at zero or more. */
export function clampGapDelta(run: SpacingRun, delta: number): number {
  const smallest = Math.min(...run.gaps);
  return Math.max(delta, -smallest);
}

/**
 * Gap change for a handle dragged `pointerDelta` along the axis, so the handle follows the
 * pointer: the handle of gap `index` moves by (index + ½) gap changes, the first card stays put.
 */
export function gapDeltaForDrag(run: SpacingRun, index: number, pointerDelta: number): number {
  return clampGapDelta(run, pointerDelta / (index + 0.5));
}

/**
 * New positions after every gap of the run changes by the same `delta` (clamped so no gap goes
 * below zero). The first card stays in place; positions are rounded to whole pixels. Cards that
 * do not move are left out.
 */
export function positionsForGapDelta(run: SpacingRun, delta: number): Record<string, Position> {
  const change = clampGapDelta(run, delta);
  const positions: Record<string, Position> = {};
  let shift = 0;
  run.items.forEach((item, index) => {
    if (index > 0) shift += change;
    const offset = Math.round(shift);
    if (offset === 0) return;
    positions[item.id] =
      run.axis === 'x'
        ? { x: Math.round(item.x) + offset, y: Math.round(item.y) }
        : { x: Math.round(item.x), y: Math.round(item.y) + offset };
  });
  return positions;
}
